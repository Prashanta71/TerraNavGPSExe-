import React, { useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Download,
  FileArchive,
  FileCode2,
  FileSpreadsheet,
  FolderPlus,
  Globe,
  HardDrive,
  LayoutTemplate,
  Navigation,
  Trash2,
  Upload,
} from 'lucide-react';
import type { SurveyPolygon, SurveyTrack, Waypoint } from '../../types/gis';
import {
  buildSingleShapefilePackage,
  exportCSV,
  exportGeoJSON,
  exportGPX,
  exportKML,
  exportShapefileZip,
  exportSingleShapefileLooseFiles,
  sanitizeShapefileStem,
  triggerDownload,
  type GeneratedShapefilePackage,
  type SingleShapefileTarget,
} from '../../utils/gisExport';
import type { SavedShapefileRecord } from '../../utils/savedShapefileCache';

interface ExportPanelProps {
  waypoints: Waypoint[];
  polygons: SurveyPolygon[];
  tracks: SurveyTrack[];
  savedShapefiles?: SavedShapefileRecord[];
  onSaveSingleShapefile?: (pkg: GeneratedShapefilePackage) => Promise<SavedShapefileRecord>;
  onLoadSavedShapefileToSurvey?: (record: SavedShapefileRecord) => Promise<void>;
  onDeleteSavedShapefile?: (id: string) => Promise<void>;
  selectedWaypointId?: string | null;
  selectedPolygonId?: string | null;
  onOpenKmlImport?: () => void;
  onOpenArcGisImport?: () => void;
  onOpenMapLayout?: () => void;
}

type SingleScopeMode =
  | 'polygon'
  | 'track'
  | 'waypoint'
  | 'layer_polygons'
  | 'layer_tracks'
  | 'layer_waypoints';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ExportPanel: React.FC<ExportPanelProps> = ({
  waypoints,
  polygons,
  tracks,
  savedShapefiles = [],
  onSaveSingleShapefile,
  onLoadSavedShapefileToSurvey,
  onDeleteSavedShapefile,
  selectedWaypointId,
  selectedPolygonId,
  onOpenKmlImport,
  onOpenArcGisImport,
  onOpenMapLayout,
}) => {
  const [busyFormat, setBusyFormat] = useState<string | null>(null);
  const [lastExported, setLastExported] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadingSavedId, setLoadingSavedId] = useState<string | null>(null);

  const validPolygons = useMemo(
    () => polygons.filter((p) => p.vertices.length >= 3),
    [polygons]
  );
  const validTracks = useMemo(
    () => tracks.filter((t) => t.points.length >= 2),
    [tracks]
  );

  const initialScope: SingleScopeMode =
    validPolygons.length > 0
      ? 'polygon'
      : validTracks.length > 0
        ? 'track'
        : waypoints.length > 0
          ? 'waypoint'
          : 'layer_polygons';

  const [scopeMode, setScopeMode] = useState<SingleScopeMode>(initialScope);
  const [pickedPolygonId, setPickedPolygonId] = useState<string>('');
  const [pickedTrackId, setPickedTrackId] = useState<string>('');
  const [pickedWaypointId, setPickedWaypointId] = useState<string>('');
  const [customFileName, setCustomFileName] = useState<string>('');
  const [nameEdited, setNameEdited] = useState(false);

  useEffect(() => {
    if (selectedPolygonId && validPolygons.some((p) => p.id === selectedPolygonId)) {
      setPickedPolygonId(selectedPolygonId);
    } else if (!validPolygons.some((p) => p.id === pickedPolygonId)) {
      setPickedPolygonId(validPolygons[0]?.id ?? '');
    }
  }, [selectedPolygonId, validPolygons, pickedPolygonId]);

  useEffect(() => {
    if (!validTracks.some((t) => t.id === pickedTrackId)) {
      setPickedTrackId(validTracks[0]?.id ?? '');
    }
  }, [validTracks, pickedTrackId]);

  useEffect(() => {
    if (selectedWaypointId && waypoints.some((w) => w.id === selectedWaypointId)) {
      setPickedWaypointId(selectedWaypointId);
    } else if (!waypoints.some((w) => w.id === pickedWaypointId)) {
      setPickedWaypointId(waypoints[0]?.id ?? '');
    }
  }, [selectedWaypointId, waypoints, pickedWaypointId]);

  // Auto-switch away from empty single scope if user hasn't explicitly chosen an empty layer
  useEffect(() => {
    if (scopeMode === 'polygon' && validPolygons.length === 0) {
      if (validTracks.length > 0) setScopeMode('track');
      else if (waypoints.length > 0) setScopeMode('waypoint');
    } else if (scopeMode === 'track' && validTracks.length === 0) {
      if (validPolygons.length > 0) setScopeMode('polygon');
      else if (waypoints.length > 0) setScopeMode('waypoint');
    } else if (scopeMode === 'waypoint' && waypoints.length === 0) {
      if (validPolygons.length > 0) setScopeMode('polygon');
      else if (validTracks.length > 0) setScopeMode('track');
    }
  }, [scopeMode, validPolygons.length, validTracks.length, waypoints.length]);

  const suggestedName = useMemo(() => {
    if (scopeMode === 'polygon') {
      const poly = validPolygons.find((p) => p.id === pickedPolygonId);
      return poly ? sanitizeShapefileStem(poly.name, 'polygon') : 'polygon';
    }
    if (scopeMode === 'track') {
      const trk = validTracks.find((t) => t.id === pickedTrackId);
      return trk ? sanitizeShapefileStem(trk.name, 'line') : 'line';
    }
    if (scopeMode === 'waypoint') {
      const wp = waypoints.find((w) => w.id === pickedWaypointId);
      return wp ? sanitizeShapefileStem(`${wp.code}_${wp.name}`, 'waypoint') : 'waypoint';
    }
    if (scopeMode === 'layer_polygons') return 'polygons';
    if (scopeMode === 'layer_tracks') return 'tracks_lines';
    return 'waypoints';
  }, [
    scopeMode,
    validPolygons,
    pickedPolygonId,
    validTracks,
    pickedTrackId,
    waypoints,
    pickedWaypointId,
  ]);

  useEffect(() => {
    if (!nameEdited) {
      setCustomFileName(suggestedName);
    }
  }, [suggestedName, nameEdited]);

  const activeSingleTarget: SingleShapefileTarget | null = useMemo(() => {
    if (scopeMode === 'polygon') {
      return pickedPolygonId ? { kind: 'polygon', id: pickedPolygonId } : null;
    }
    if (scopeMode === 'track') {
      return pickedTrackId ? { kind: 'track', id: pickedTrackId } : null;
    }
    if (scopeMode === 'waypoint') {
      return pickedWaypointId ? { kind: 'waypoint', id: pickedWaypointId } : null;
    }
    if (scopeMode === 'layer_polygons') {
      return validPolygons.length > 0 ? { kind: 'layer_polygons' } : null;
    }
    if (scopeMode === 'layer_tracks') {
      return validTracks.length > 0 ? { kind: 'layer_tracks' } : null;
    }
    return waypoints.length > 0 ? { kind: 'layer_waypoints' } : null;
  }, [
    scopeMode,
    pickedPolygonId,
    pickedTrackId,
    pickedWaypointId,
    validPolygons.length,
    validTracks.length,
    waypoints.length,
  ]);

  const totalFeatures = waypoints.length + polygons.length + tracks.length;

  const handleExport = async (label: string, fn: () => void | Promise<void>) => {
    setBusyFormat(label);
    setErrorMsg(null);
    try {
      await fn();
      setLastExported(`${label} exported at ${new Date().toLocaleTimeString()}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Failed to export ${label}.`);
    } finally {
      setBusyFormat(null);
    }
  };

  const handleSingleShapefileAction = async (
    actionMode: 'save_only' | 'export_and_save' | 'raw_files'
  ) => {
    if (!activeSingleTarget) return;
    setBusyFormat(`single_${actionMode}`);
    setErrorMsg(null);
    try {
      const pkg = await buildSingleShapefilePackage({
        target: activeSingleTarget,
        waypoints,
        polygons,
        tracks,
        customName: customFileName.trim() || suggestedName,
      });

      if (actionMode === 'save_only') {
        if (onSaveSingleShapefile) {
          await onSaveSingleShapefile(pkg);
          setLastExported(`Saved "${pkg.filename}" (${pkg.geometryType}) in Survey.`);
        } else {
          triggerDownload(pkg.blob, pkg.filename);
          setLastExported(`Exported "${pkg.filename}".`);
        }
      } else if (actionMode === 'export_and_save') {
        triggerDownload(pkg.blob, pkg.filename);
        if (onSaveSingleShapefile) {
          await onSaveSingleShapefile(pkg);
          setLastExported(`Exported "${pkg.filename}" & saved in Survey.`);
        } else {
          setLastExported(`Exported "${pkg.filename}".`);
        }
      } else {
        exportSingleShapefileLooseFiles(pkg);
        setLastExported(`Exported raw ${pkg.layerBaseName}.shp/.shx/.dbf/.prj files.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to build single shapefile.');
    } finally {
      setBusyFormat(null);
    }
  };

  const handleLoadSaved = async (record: SavedShapefileRecord) => {
    if (!onLoadSavedShapefileToSurvey) return;
    setLoadingSavedId(record.id);
    setErrorMsg(null);
    try {
      await onLoadSavedShapefileToSurvey(record);
      setLastExported(`Added "${record.name}" (${record.featureCount} feature${record.featureCount > 1 ? 's' : ''}) into Survey.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load shapefile into Survey.');
    } finally {
      setLoadingSavedId(null);
    }
  };

  return (
    <div className="p-3 space-y-3 overflow-y-auto h-full">
      <div className="p-3 rounded bg-[#111722] border border-slate-800">
        <div className="font-display text-xs font-semibold text-slate-200">
          Survey Dataset Summary
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2 font-mono-tabular text-xs">
          <div className="p-2 rounded bg-[#07090E] border border-slate-800">
            <div className="text-[10px] text-slate-500">Waypoints</div>
            <div className="text-sm font-semibold text-rose-400">{waypoints.length}</div>
          </div>
          <div className="p-2 rounded bg-[#07090E] border border-slate-800">
            <div className="text-[10px] text-slate-500">Polygons</div>
            <div className="text-sm font-semibold text-emerald-400">{polygons.length}</div>
          </div>
          <div className="p-2 rounded bg-[#07090E] border border-slate-800">
            <div className="text-[10px] text-slate-500">Tracks</div>
            <div className="text-sm font-semibold text-orange-400">{tracks.length}</div>
          </div>
        </div>
        <div className="mt-2 text-[11px] text-slate-400">
          Datum / Projection: <span className="font-mono-tabular text-slate-200">WGS84 (EPSG:4326)</span>
        </div>
      </div>

      {lastExported && (
        <div className="px-3 py-2 rounded bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-300">
          {lastExported}
        </div>
      )}

      {errorMsg && (
        <div className="px-3 py-2 rounded bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {(onOpenMapLayout || onOpenKmlImport || onOpenArcGisImport) && (
        <div className="flex items-center gap-1.5">
          {onOpenMapLayout && (
            <button
              type="button"
              onClick={onOpenMapLayout}
              title="Final Map Layout View (PDF / JPEG / SVG)"
              className="flex-[1.3] min-w-0 inline-flex items-center justify-center gap-1 px-2 py-2 rounded bg-sky-950/45 border border-sky-500/60 hover:border-sky-400 hover:bg-sky-950/70 text-[11px] font-semibold text-sky-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <LayoutTemplate className="w-3.5 h-3.5 text-sky-300 shrink-0" />
              <span className="truncate">Map Layout</span>
            </button>
          )}
          {onOpenKmlImport && (
            <button
              type="button"
              onClick={onOpenKmlImport}
              title="Import Google Earth KML / KMZ directly into Waypoints"
              className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-2 py-2 rounded bg-emerald-950/35 border border-emerald-500/50 hover:border-emerald-400 hover:bg-emerald-950/55 text-[11px] font-semibold text-emerald-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3 h-3 text-emerald-300 shrink-0" />
              <span className="truncate">Import KML</span>
            </button>
          )}
          {onOpenArcGisImport && (
            <button
              type="button"
              onClick={onOpenArcGisImport}
              title="Import Shapefile (.shp / .dbf / .prj / .cpg / .zip) or ArcGIS URL"
              className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-2 py-2 rounded bg-purple-950/35 border border-purple-500/50 hover:border-purple-400 hover:bg-purple-950/55 text-[11px] font-semibold text-purple-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileArchive className="w-3 h-3 text-purple-300 shrink-0" />
              <span className="truncate">Import SHP</span>
            </button>
          )}
        </div>
      )}

      {/* Single Shapefile Export & Save in Survey */}
      <div className="p-3 rounded bg-[#111722] border border-purple-500/40 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <FileArchive className="w-3.5 h-3.5 text-purple-400 shrink-0" />
            <span className="font-display text-xs font-semibold text-purple-100 truncate">
              Single Shapefile Export &amp; Save
            </span>
          </div>
          <span className="text-[10px] font-mono-tabular text-purple-300/80 shrink-0">
            .shp + .dbf + .prj
          </span>
        </div>

        <div className="grid grid-cols-1 gap-1.5">
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">Select Data Scope</label>
            <select
              value={scopeMode}
              onChange={(e) => {
                setScopeMode(e.target.value as SingleScopeMode);
                setNameEdited(false);
              }}
              className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-purple-500"
            >
              <option value="polygon" disabled={validPolygons.length === 0}>
                Single Polygon ({validPolygons.length})
              </option>
              <option value="track" disabled={validTracks.length === 0}>
                Single Line / Track ({validTracks.length})
              </option>
              <option value="waypoint" disabled={waypoints.length === 0}>
                Single Waypoint ({waypoints.length})
              </option>
              <option value="layer_polygons" disabled={validPolygons.length === 0}>
                Polygons Layer Only ({validPolygons.length})
              </option>
              <option value="layer_tracks" disabled={validTracks.length === 0}>
                Tracks &amp; Lines Layer Only ({validTracks.length})
              </option>
              <option value="layer_waypoints" disabled={waypoints.length === 0}>
                Waypoints Layer Only ({waypoints.length})
              </option>
            </select>
          </div>

          {scopeMode === 'polygon' && (
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Polygon Feature</label>
              <select
                value={pickedPolygonId}
                onChange={(e) => {
                  setPickedPolygonId(e.target.value);
                  setNameEdited(false);
                }}
                disabled={validPolygons.length === 0}
                className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-emerald-200 focus:outline-none focus:border-purple-500"
              >
                {validPolygons.length === 0 ? (
                  <option value="">No polygons yet</option>
                ) : (
                  validPolygons.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({(p.areaSqMeters / 10000).toFixed(3)} ha)
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          {scopeMode === 'track' && (
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Line / Track Feature</label>
              <select
                value={pickedTrackId}
                onChange={(e) => {
                  setPickedTrackId(e.target.value);
                  setNameEdited(false);
                }}
                disabled={validTracks.length === 0}
                className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-orange-200 focus:outline-none focus:border-purple-500"
              >
                {validTracks.length === 0 ? (
                  <option value="">No lines or tracks yet</option>
                ) : (
                  validTracks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({(t.distanceMeters / 1000).toFixed(2)} km)
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          {scopeMode === 'waypoint' && (
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Waypoint Feature</label>
              <select
                value={pickedWaypointId}
                onChange={(e) => {
                  setPickedWaypointId(e.target.value);
                  setNameEdited(false);
                }}
                disabled={waypoints.length === 0}
                className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-rose-200 focus:outline-none focus:border-purple-500"
              >
                {waypoints.length === 0 ? (
                  <option value="">No waypoints yet</option>
                ) : (
                  waypoints.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          <div>
            <label className="block text-[10px] text-slate-400 mb-1">
              Shapefile Name (.shp / .zip)
            </label>
            <input
              type="text"
              value={customFileName}
              onChange={(e) => {
                setCustomFileName(e.target.value);
                setNameEdited(true);
              }}
              placeholder={suggestedName}
              maxLength={48}
              className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-purple-500"
            />
          </div>
        </div>

        <div className="flex items-center gap-1 pt-0.5">
          {onSaveSingleShapefile && (
            <button
              type="button"
              disabled={!activeSingleTarget || busyFormat !== null}
              onClick={() => void handleSingleShapefileAction('save_only')}
              title="Save this single shapefile inside the Survey archive"
              className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[10px] font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <BookmarkPlus className="w-3 h-3 shrink-0" />
              <span className="truncate">Save in Survey</span>
            </button>
          )}
          <button
            type="button"
            disabled={!activeSingleTarget || busyFormat !== null}
            onClick={() => void handleSingleShapefileAction('export_and_save')}
            title="Download single shapefile .zip and save a copy in Survey"
            className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-[10px] font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3 h-3 shrink-0" />
            <span className="truncate">Export .zip</span>
          </button>
          <button
            type="button"
            disabled={!activeSingleTarget || busyFormat !== null}
            onClick={() => void handleSingleShapefileAction('raw_files')}
            title="Download individual .shp, .shx, .dbf, and .prj files"
            className="px-2 py-1.5 rounded bg-[#07090E] hover:bg-slate-800 border border-slate-700 disabled:opacity-40 text-[10px] font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            .shp
          </button>
        </div>
      </div>

      {/* Saved Survey Shapefiles Vault */}
      <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <HardDrive className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="font-display text-xs font-semibold text-slate-200 truncate">
              Saved Survey Shapefiles
            </span>
          </div>
          <span className="px-1.5 py-0.5 rounded bg-[#07090E] border border-slate-800 text-[10px] font-mono-tabular text-sky-300">
            {savedShapefiles.length}
          </span>
        </div>

        {savedShapefiles.length === 0 ? (
          <p className="text-[11px] text-slate-400">
            No single shapefiles saved in this Survey yet. Pick any Polygon, Line, Waypoint, or single Layer above and click Save in Survey.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
            {savedShapefiles.map((rec) => {
              const geomBadgeClass =
                rec.geometryType === 'Polygon'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : rec.geometryType === 'Polyline'
                    ? 'bg-orange-500/15 border-orange-500/40 text-orange-300'
                    : 'bg-rose-500/15 border-rose-500/40 text-rose-300';
              return (
                <div
                  key={rec.id}
                  className="p-2 rounded bg-[#07090E] border border-slate-800 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`px-1 py-0.5 rounded border text-[9px] font-semibold shrink-0 ${geomBadgeClass}`}
                      >
                        {rec.geometryType}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-100 truncate">
                        {rec.filename}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono-tabular text-slate-400 mt-0.5 truncate">
                      {rec.featureCount} feat · {formatBytes(rec.sizeBytes)} ·{' '}
                      {new Date(rec.createdAtMs).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {onLoadSavedShapefileToSurvey && (
                      <button
                        type="button"
                        disabled={loadingSavedId === rec.id}
                        onClick={() => void handleLoadSaved(rec)}
                        title="Add features from this shapefile back onto Survey map & layers"
                        className="p-1.5 rounded bg-sky-950/50 border border-sky-500/40 text-sky-300 hover:bg-sky-900/60 disabled:opacity-40 cursor-pointer"
                      >
                        <FolderPlus className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => triggerDownload(rec.blob, rec.filename)}
                      title={`Download ${rec.filename}`}
                      className="p-1.5 rounded bg-slate-800 text-purple-300 hover:text-white hover:bg-slate-700 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                    </button>
                    {onDeleteSavedShapefile && (
                      <button
                        type="button"
                        onClick={() => void onDeleteSavedShapefile(rec.id)}
                        title="Remove saved shapefile"
                        className="p-1.5 rounded bg-slate-800 text-slate-400 hover:text-rose-400 hover:bg-slate-700 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 px-0.5">
          Full Survey Export
        </div>

        <button
          type="button"
          disabled={totalFeatures === 0 || busyFormat !== null}
          onClick={() => void handleExport('GPX 1.1', () => exportGPX(waypoints, polygons, tracks))}
          className="w-full flex items-center justify-between p-3 rounded bg-[#111722] border border-slate-800 hover:border-sky-500/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-left cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <Navigation className="w-4 h-4 text-sky-400 shrink-0" />
            <div>
              <div className="text-xs font-semibold text-slate-100">GPX (.gpx)</div>
              <div className="text-[11px] text-slate-400">
                GPS waypoints, routes & recorded tracks
              </div>
            </div>
          </div>
          <Download className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          disabled={totalFeatures === 0 || busyFormat !== null}
          onClick={() => void handleExport('KML 2.2', () => exportKML(waypoints, polygons, tracks))}
          className="w-full flex items-center justify-between p-3 rounded bg-[#111722] border border-slate-800 hover:border-sky-500/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-left cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <Globe className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <div className="text-xs font-semibold text-slate-100">KML (.kml)</div>
              <div className="text-[11px] text-slate-400">
                Google Earth placemarks, polygons & tracks
              </div>
            </div>
          </div>
          <Download className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          disabled={totalFeatures === 0 || busyFormat !== null}
          onClick={() =>
            void handleExport('GeoJSON', () => exportGeoJSON(waypoints, polygons, tracks))
          }
          className="w-full flex items-center justify-between p-3 rounded bg-[#111722] border border-slate-800 hover:border-sky-500/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-left cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <FileCode2 className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <div className="text-xs font-semibold text-slate-100">GeoJSON (.geojson)</div>
              <div className="text-[11px] text-slate-400">
                RFC 7946 GIS features for QGIS & ArcGIS
              </div>
            </div>
          </div>
          <Download className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          disabled={waypoints.length === 0 || busyFormat !== null}
          onClick={() => void handleExport('CSV', () => exportCSV(waypoints))}
          className="w-full flex items-center justify-between p-3 rounded bg-[#111722] border border-slate-800 hover:border-sky-500/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-left cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <FileSpreadsheet className="w-4 h-4 text-rose-400 shrink-0" />
            <div>
              <div className="text-xs font-semibold text-slate-100">CSV (.csv)</div>
              <div className="text-[11px] text-slate-400">
                Waypoint coordinates, symbols & field notes
              </div>
            </div>
          </div>
          <Download className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          disabled={totalFeatures === 0 || busyFormat !== null}
          onClick={() =>
            void handleExport('ESRI Shapefile', () =>
              exportShapefileZip(waypoints, polygons, tracks)
            )
          }
          className="w-full flex items-center justify-between p-3 rounded bg-[#111722] border border-slate-800 hover:border-sky-500/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-left cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <FileArchive className="w-4 h-4 text-purple-400 shrink-0" />
            <div>
              <div className="text-xs font-semibold text-slate-100">
                All ESRI Shapefiles (.zip)
              </div>
              <div className="text-[11px] text-slate-400">
                All layers (.shp, .shx, .dbf & WGS84 .prj)
              </div>
            </div>
          </div>
          <Download className="w-4 h-4 text-slate-400 shrink-0" />
        </button>
      </div>
    </div>
  );
};
