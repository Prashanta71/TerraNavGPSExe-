import React, { useEffect, useRef, useState } from 'react';
import type L from 'leaflet';
import {
  Cloud,
  CloudOff,
  Crosshair,
  Download,
  HardDrive,
  LogIn,
  LogOut,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { CloudSyncState } from '../../hooks/useSurveyStore';
import type { GpsTelemetry, MapLayerId } from '../../types/gis';
import {
  clearTileCache,
  downloadBoundingBoxTiles,
  estimateTileCountForBounds,
  getTileCacheStats,
  MAP_LAYERS,
} from '../../utils/offlineTileCache';

interface OfflinePanelProps {
  mapInstance: L.Map | null;
  mapEngine: 'google' | 'offline';
  onSwitchToOfflineMap: () => void;
  activeLayer: MapLayerId;
  telemetry: GpsTelemetry;
  onSetManualPosition: (lat: number, lng: number, alt: number | null) => void;
  onResumeLiveGps: () => void;
  onZoomTo: (lat: number, lng: number, zoom?: number) => void;
  user: User | null;
  syncState: CloudSyncState;
  authError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
}

export const OfflinePanel: React.FC<OfflinePanelProps> = ({
  mapInstance,
  mapEngine,
  onSwitchToOfflineMap,
  activeLayer,
  telemetry,
  onSetManualPosition,
  onResumeLiveGps,
  onZoomTo,
  user,
  syncState,
  authError,
  onSignIn,
  onSignOut,
}) => {
  const [cacheStats, setCacheStats] = useState({ count: 0, totalBytes: 0 });
  const [downloadLayer, setDownloadLayer] = useState<MapLayerId>(activeLayer);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [cacheMsg, setCacheMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [manLat, setManLat] = useState(() =>
    telemetry.latitude !== null ? telemetry.latitude.toFixed(6) : '37.774929'
  );
  const [manLng, setManLng] = useState(() =>
    telemetry.longitude !== null ? telemetry.longitude.toFixed(6) : '-122.419416'
  );
  const [manEle, setManEle] = useState(() =>
    telemetry.altitude !== null ? telemetry.altitude.toFixed(1) : ''
  );
  const [manError, setManError] = useState<string | null>(null);

  const refreshStats = async () => {
    const stats = await getTileCacheStats();
    setCacheStats(stats);
  };

  useEffect(() => {
    void refreshStats();
  }, []);

  const handleDownloadArea = async () => {
    if (mapEngine !== 'offline' || !mapInstance) {
      onSwitchToOfflineMap();
      setCacheMsg(
        'Switched to Offline Map Engine (OSM/Topo/Esri). Pan to your area and click "Cache Current Area" again.'
      );
      return;
    }
    const bounds = mapInstance.getBounds();
    const currentZ = Math.max(2, Math.min(16, mapInstance.getZoom()));
    const maxZ = Math.min(MAP_LAYERS[downloadLayer].maxZoom, currentZ + 2);
    const est = estimateTileCountForBounds(bounds, currentZ, maxZ);

    if (est > 600) {
      setCacheMsg(
        `Current map view covers ~${est} tiles across Z${currentZ}–Z${maxZ}. Zoom in closer before caching.`
      );
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setDownloading(true);
    setCacheMsg(null);
    setProgress({ done: 0, total: est });

    try {
      const result = await downloadBoundingBoxTiles(
        downloadLayer,
        bounds,
        currentZ,
        maxZ,
        (done, total) => setProgress({ done, total }),
        controller.signal
      );
      setCacheMsg(
        `Cached ${result.cached} tiles (${result.failed} skipped) for ${MAP_LAYERS[downloadLayer].name}.`
      );
      await refreshStats();
    } finally {
      setDownloading(false);
      abortRef.current = null;
    }
  };

  const handleClearCache = async () => {
    await clearTileCache();
    await refreshStats();
    setCacheMsg('Offline tile cache cleared.');
  };

  const handleApplyManual = (e: React.FormEvent) => {
    e.preventDefault();
    const lat = parseFloat(manLat);
    const lng = parseFloat(manLng);
    const ele = manEle.trim() === '' ? null : parseFloat(manEle);
    if (Number.isNaN(lat) || lat < -90 || lat > 90) {
      setManError('Latitude must be between -90 and 90.');
      return;
    }
    if (Number.isNaN(lng) || lng < -180 || lng > 180) {
      setManError('Longitude must be between -180 and 180.');
      return;
    }
    if (ele !== null && Number.isNaN(ele)) {
      setManError('Elevation must be a valid number.');
      return;
    }
    setManError(null);
    onSetManualPosition(lat, lng, ele);
    onZoomTo(lat, lng, 16);
  };

  return (
    <div className="p-3 space-y-3 overflow-y-auto h-full">
      {/* Cloud Database Synchronization */}
      <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {user ? (
              <Cloud className="w-4 h-4 text-emerald-400" />
            ) : (
              <CloudOff className="w-4 h-4 text-slate-400" />
            )}
            <span className="font-display text-xs font-semibold text-slate-100">
              Cloud Synchronization
            </span>
          </div>
          <span className="text-[11px] font-mono-tabular text-slate-400">
            {syncState === 'synced' && 'Synced'}
            {syncState === 'syncing' && 'Syncing...'}
            {syncState === 'offline' && 'Offline Queue'}
            {syncState === 'local' && 'Local Only'}
            {syncState === 'error' && 'Sync Error'}
          </span>
        </div>

        {user ? (
          <div className="space-y-2">
            <div className="text-xs text-slate-300 truncate">
              Signed in as <span className="font-medium text-white">{user.email || user.displayName}</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Waypoints, polygons, and tracks sync in real time with Cloud Firestore and persist offline automatically.
            </p>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Survey data is saved locally on this device. Sign in with Google to synchronize in real time across devices.
            </p>
            {authError && (
              <div className="text-[11px] text-rose-300 bg-rose-950/40 border border-rose-500/40 rounded px-2 py-1">
                {authError}
              </div>
            )}
            <button
              type="button"
              onClick={onSignIn}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In with Google to Sync</span>
            </button>
          </div>
        )}
      </div>

      {/* Offline Map Tile Cache */}
      <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-sky-400" />
            <span className="font-display text-xs font-semibold text-slate-100">
              Offline Map Tiles
            </span>
          </div>
          <span className="font-mono-tabular text-[11px] text-slate-300">
            {cacheStats.count} tiles ({(cacheStats.totalBytes / (1024 * 1024)).toFixed(2)} MB)
          </span>
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          Viewed tiles are cached automatically in IndexedDB. Pre-download the current map viewport for offline fieldwork:
        </p>

        <select
          value={downloadLayer}
          onChange={(e) => setDownloadLayer(e.target.value as MapLayerId)}
          className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
        >
          {(Object.keys(MAP_LAYERS) as MapLayerId[]).map((id) => (
            <option key={id} value={id}>
              {MAP_LAYERS[id].name}
            </option>
          ))}
        </select>

        {progress && downloading && (
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] font-mono-tabular text-sky-300">
              <span>Caching map tiles...</span>
              <span>
                {progress.done} / {progress.total}
              </span>
            </div>
            <div className="w-full h-1.5 rounded bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-sky-500 transition-all"
                style={{
                  width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
                }}
              />
            </div>
          </div>
        )}

        {cacheMsg && (
          <div className="text-[11px] text-sky-300 bg-sky-950/40 border border-sky-500/30 rounded px-2.5 py-1.5">
            {cacheMsg}
          </div>
        )}

        <div className="flex items-center gap-2">
          {downloading ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="flex-1 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer"
            >
              Cancel Download
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleDownloadArea()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Cache Current Area</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleClearCache()}
            title="Clear Offline Tile Cache"
            className="p-1.5 rounded bg-slate-800 hover:bg-rose-950/60 text-slate-300 hover:text-rose-300 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Manual Coordinate Entry (when GPS unavailable) */}
      <form
        onSubmit={handleApplyManual}
        className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2.5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Crosshair className="w-4 h-4 text-amber-400" />
            <span className="font-display text-xs font-semibold text-slate-100">
              Manual Coordinate Entry
            </span>
          </div>
          {telemetry.status === 'manual' && (
            <button
              type="button"
              onClick={onResumeLiveGps}
              className="inline-flex items-center gap-1 text-[11px] text-emerald-400 hover:text-emerald-300 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Use Live GPS</span>
            </button>
          )}
        </div>

        <p className="text-[11px] text-slate-400">
          Set receiver position manually when hardware GPS is unavailable or indoors.
        </p>

        {manError && (
          <div className="text-[11px] text-rose-300 bg-rose-950/40 border border-rose-500/40 rounded px-2 py-1">
            {manError}
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">Latitude</label>
            <input
              type="number"
              step="any"
              value={manLat}
              onChange={(e) => setManLat(e.target.value)}
              required
              className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs font-mono-tabular text-white focus:outline-none focus:border-sky-500"
            />
          </div>
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">Longitude</label>
            <input
              type="number"
              step="any"
              value={manLng}
              onChange={(e) => setManLng(e.target.value)}
              required
              className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs font-mono-tabular text-white focus:outline-none focus:border-sky-500"
            />
          </div>
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">Elev (m)</label>
            <input
              type="number"
              step="any"
              value={manEle}
              onChange={(e) => setManEle(e.target.value)}
              placeholder="Opt"
              className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs font-mono-tabular text-white focus:outline-none focus:border-sky-500"
            />
          </div>
        </div>

        <button
          type="submit"
          className="w-full py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-100 transition-colors cursor-pointer"
        >
          Set Manual Position
        </button>
      </form>
    </div>
  );
};
