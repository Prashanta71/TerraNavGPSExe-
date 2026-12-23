import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  ChevronDown,
  Crosshair,
  Edit3,
  FileArchive,
  FileCode2,
  LocateFixed,
  MapPin,
  Palette,
  Pentagon,
  Plus,
  Search,
  Table2,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import {
  WAYPOINT_SYMBOLS,
  type GpsTelemetry,
  type MapInteractionMode,
  type Waypoint,
  type WaypointSymbol,
} from '../../types/gis';
import { generateDocId, generateNextWaypointCode } from '../../utils/gisMath';
import { resolveWaypointStyleFromRule, type LayerSymbologyRule } from '../../utils/layerSymbology';
import {
  bindLongPressProps,
  checkDoubleTap,
  createLongPressTracker,
  createTapTracker,
  shouldSuppressClickAfterLongPress,
} from '../../utils/doubleTap';
import { WaypointSymbolIcon } from '../WaypointSymbolIcon';

interface WaypointsPanelProps {
  waypoints: Waypoint[];
  telemetry: GpsTelemetry;
  mode: MapInteractionMode;
  selectedWaypointId: string | null;
  onChangeMode: (mode: MapInteractionMode) => void;
  onSelectWaypoint: (wp: Waypoint) => void;
  onZoomTo: (lat: number, lng: number) => void;
  onAddWaypoint: (
    wp: Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>
  ) => Promise<Waypoint>;
  onUpdateWaypoint: (
    id: string,
    updates: Partial<
      Pick<
        Waypoint,
        | 'code'
        | 'name'
        | 'description'
        | 'symbol'
        | 'latitude'
        | 'longitude'
        | 'elevation'
        | 'temperatureC'
      >
    >
  ) => Promise<void>;
  onDeleteWaypoint: (id: string) => Promise<void>;
  onOpenKmlImport?: () => void;
  onOpenArcGisImport?: () => void;
  onOpenAttributeTable?: () => void;
  onOpenSpatialAnalyst?: () => void;
  onOpenPointsToPolygon?: () => void;
  onOpenSymbology?: (mode?: 'categorized' | 'graduated', featureId?: string | null) => void;
  onExportSingleShapefile?: (waypointId: string) => Promise<void> | void;
  waypointSymbologyRule?: LayerSymbologyRule | null;
  activeSymbologyMode?: 'single' | 'categorized' | 'graduated';
}

export const WaypointsPanel: React.FC<WaypointsPanelProps> = ({
  waypoints,
  telemetry,
  mode,
  selectedWaypointId,
  onChangeMode,
  onSelectWaypoint,
  onZoomTo,
  onAddWaypoint,
  onUpdateWaypoint,
  onDeleteWaypoint,
  onOpenKmlImport,
  onOpenArcGisImport,
  onOpenAttributeTable,
  onOpenSpatialAnalyst,
  onOpenPointsToPolygon,
  onOpenSymbology,
  onExportSingleShapefile,
  waypointSymbologyRule = null,
  activeSymbologyMode = 'single',
}) => {
  const tapTrackerRef = useRef(createTapTracker());
  const longPressTrackerRef = useRef(createLongPressTracker());
  const toolsContainerRef = useRef<HTMLDivElement | null>(null);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);

  useEffect(() => {
    if (!toolsOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (toolsContainerRef.current && !toolsContainerRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolsOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [toolsOpen]);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [symbol, setSymbol] = useState<WaypointSymbol>('survey_point');
  const [latStr, setLatStr] = useState('');
  const [lngStr, setLngStr] = useState('');
  const [eleStr, setEleStr] = useState('');
  const [tempStr, setTempStr] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const hasPosition = telemetry.latitude !== null && telemetry.longitude !== null;

  const handleRecordCurrentGps = async () => {
    if (telemetry.latitude === null || telemetry.longitude === null) return;
    const nextCode = generateNextWaypointCode(waypoints);
    const created = await onAddWaypoint({
      id: generateDocId('wp'),
      code: nextCode,
      name: `Survey ${nextCode}`,
      description:
        telemetry.status === 'manual'
          ? 'Recorded from manual coordinate position'
          : 'Recorded from live GPS fix',
      symbol: 'survey_point',
      latitude: telemetry.latitude,
      longitude: telemetry.longitude,
      elevation: telemetry.altitude,
      temperatureC: null,
      accuracy: telemetry.accuracy,
      source: telemetry.status === 'manual' ? 'manual' : 'gps',
    });
    onSelectWaypoint(created);
    onZoomTo(created.latitude, created.longitude);
  };

  const openNewManualForm = () => {
    const nextCode = generateNextWaypointCode(waypoints);
    setEditingId(null);
    setCode(nextCode);
    setName(`Point ${nextCode}`);
    setDescription('');
    setSymbol('survey_point');
    setLatStr(telemetry.latitude !== null ? telemetry.latitude.toFixed(6) : '');
    setLngStr(telemetry.longitude !== null ? telemetry.longitude.toFixed(6) : '');
    setEleStr(telemetry.altitude !== null ? telemetry.altitude.toFixed(1) : '');
    setTempStr('');
    setFormError(null);
    setShowForm(true);
  };

  const openEditForm = (wp: Waypoint) => {
    setEditingId(wp.id);
    setCode(wp.code);
    setName(wp.name);
    setDescription(wp.description);
    setSymbol(wp.symbol);
    setLatStr(wp.latitude.toFixed(6));
    setLngStr(wp.longitude.toFixed(6));
    setEleStr(wp.elevation !== null ? wp.elevation.toFixed(1) : '');
    setTempStr(
      wp.temperatureC !== null && wp.temperatureC !== undefined ? wp.temperatureC.toFixed(1) : ''
    );
    setFormError(null);
    setShowForm(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const lat = parseFloat(latStr);
    const lng = parseFloat(lngStr);
    const ele = eleStr.trim() === '' ? null : parseFloat(eleStr);
    const tempC = tempStr.trim() === '' ? null : parseFloat(tempStr);

    if (Number.isNaN(lat) || lat < -90 || lat > 90) {
      setFormError('Latitude must be between -90 and 90 degrees.');
      return;
    }
    if (Number.isNaN(lng) || lng < -180 || lng > 180) {
      setFormError('Longitude must be between -180 and 180 degrees.');
      return;
    }
    if (ele !== null && (!Number.isFinite(ele) || ele < -12000 || ele > 100000)) {
      setFormError('MSL / Elevation must be a valid number between -12,000 and 100,000 m.');
      return;
    }
    if (tempC !== null && (!Number.isFinite(tempC) || tempC < -120 || tempC > 120)) {
      setFormError('Temperature must be a valid number between -120 and 120 °C.');
      return;
    }

    const cleanCode =
      code.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) ||
      generateNextWaypointCode(waypoints);
    const cleanName = name.trim().slice(0, 120) || cleanCode;

    if (editingId) {
      await onUpdateWaypoint(editingId, {
        code: cleanCode,
        name: cleanName,
        description: description.trim().slice(0, 1000),
        symbol,
        latitude: lat,
        longitude: lng,
        elevation: ele,
        temperatureC: tempC,
      });
    } else {
      const created = await onAddWaypoint({
        id: generateDocId('wp'),
        code: cleanCode,
        name: cleanName,
        description: description.trim().slice(0, 1000),
        symbol,
        latitude: lat,
        longitude: lng,
        elevation: ele,
        temperatureC: tempC,
        accuracy: null,
        source: 'manual',
      });
      onSelectWaypoint(created);
      onZoomTo(created.latitude, created.longitude);
    }

    setShowForm(false);
    setEditingId(null);
  };

  const filtered = waypoints.filter((w) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (w.code || '').toLowerCase().includes(q) ||
      (w.name || '').toLowerCase().includes(q) ||
      (w.symbol || '').toLowerCase().includes(q) ||
      (w.description || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex flex-col h-full">
      {/* Quick Capture & Collapsible Tools — single compact line with auto-hide */}
      <div ref={toolsContainerRef} className="p-2 border-b border-slate-800 space-y-1.5 relative">
        {/* Line 1: Primary Capture (Mark GPS | Click Map | Manual | Tools) */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setToolsOpen(false);
              void handleRecordCurrentGps();
            }}
            disabled={!hasPosition}
            title="Capture Waypoint at Live GPS Position"
            className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <LocateFixed className="w-3 h-3 shrink-0" />
            <span className="truncate">Mark GPS</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setToolsOpen(false);
              onChangeMode(mode === 'add_waypoint' ? 'navigate' : 'add_waypoint');
            }}
            title="Click Map to Add Waypoints"
            className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'add_waypoint'
                ? 'bg-rose-950/60 border-rose-500 text-rose-200'
                : 'bg-[#111722] border-slate-700 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <MapPin className="w-3 h-3 shrink-0" />
            <span className="truncate">{mode === 'add_waypoint' ? 'Click On' : 'Click Map'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setToolsOpen(false);
              openNewManualForm();
            }}
            title="Add Waypoint by Coordinates"
            className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded bg-[#111722] border border-slate-700 hover:bg-slate-800 text-[11px] font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3 h-3 shrink-0" />
            <span className="truncate">Manual</span>
          </button>
          {(onOpenKmlImport ||
            onOpenArcGisImport ||
            onOpenAttributeTable ||
            onOpenSpatialAnalyst ||
            onOpenSymbology ||
            onOpenPointsToPolygon) && (
            <button
              type="button"
              onClick={() => setToolsOpen((v) => !v)}
              aria-expanded={toolsOpen}
              title="Toggle Waypoint Import, Analysis, Symbology & Conversion Tools"
              className={`shrink-0 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                toolsOpen || activeSymbologyMode !== 'single'
                  ? 'bg-sky-600/20 border-sky-500/60 text-sky-200 hover:bg-sky-600/30'
                  : 'bg-[#111722] border-slate-700 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Wrench className="w-3 h-3 shrink-0" />
              <span>Tools</span>
              <ChevronDown
                className={`w-3 h-3 shrink-0 transition-transform ${toolsOpen ? 'rotate-180' : ''}`}
              />
            </button>
          )}
        </div>

        {/* Auto-Hiding Collapsed Tools Strip */}
        {toolsOpen &&
          (onOpenKmlImport ||
            onOpenArcGisImport ||
            onOpenAttributeTable ||
            onOpenSpatialAnalyst ||
            onOpenSymbology ||
            onOpenPointsToPolygon) && (
            <div className="flex items-center gap-1 overflow-x-auto pt-0.5">
              {onOpenKmlImport && (
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    onOpenKmlImport();
                  }}
                  title="Import Google Earth KML / KMZ (.kml / .kmz) into Waypoints"
                  className="flex-1 min-w-[44px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-emerald-950/40 border border-emerald-500/45 hover:bg-emerald-950/65 text-[10px] font-medium text-emerald-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileCode2 className="w-3 h-3 text-emerald-300 shrink-0" />
                  <span>KML</span>
                </button>
              )}
              {onOpenArcGisImport && (
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    onOpenArcGisImport();
                  }}
                  title="Import ArcGIS Shapefile (.shp / .zip)"
                  className="flex-1 min-w-[44px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-purple-950/40 border border-purple-500/45 hover:bg-purple-950/60 text-[10px] font-medium text-purple-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3 h-3 text-purple-300 shrink-0" />
                  <span>SHP</span>
                </button>
              )}
              {onOpenAttributeTable && (
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    onOpenAttributeTable();
                  }}
                  title="Open Waypoints Attribute Table"
                  className="flex-1 min-w-[44px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-[#111722] hover:bg-slate-800 border border-slate-700 text-[10px] font-medium text-sky-300 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Table2 className="w-3 h-3 text-sky-400 shrink-0" />
                  <span>Attr</span>
                </button>
              )}
              {onOpenSpatialAnalyst && (
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    onOpenSpatialAnalyst();
                  }}
                  title="Run IDW, Ordinary Kriging, or Kernel Density on Waypoints"
                  className="flex-1 min-w-[44px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-emerald-950/40 hover:bg-emerald-950/65 border border-emerald-500/45 text-[10px] font-medium text-emerald-300 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Activity className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span>Stat</span>
                </button>
              )}
              {onOpenSymbology && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setToolsOpen(false);
                      onOpenSymbology('categorized');
                    }}
                    title="Layer Symbology (Categories & Pin Symbols)"
                    className={`flex-1 min-w-[44px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded border text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      activeSymbologyMode === 'categorized'
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-[#111722] hover:bg-slate-800 border-slate-700 text-amber-300'
                    }`}
                  >
                    <Palette className="w-3 h-3 text-amber-400 shrink-0" />
                    <span>Sym</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setToolsOpen(false);
                      onOpenSymbology('graduated');
                    }}
                    title="Graduated Waypoint Colors by MSL Elevation or Temperature"
                    className={`flex-1 min-w-[44px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded border text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      activeSymbologyMode === 'graduated'
                        ? 'bg-teal-500/25 border-teal-400 text-teal-100'
                        : 'bg-teal-950/40 hover:bg-teal-950/65 border-teal-500/45 text-teal-300'
                    }`}
                  >
                    <BarChart3 className="w-3 h-3 text-teal-400 shrink-0" />
                    <span>Grad</span>
                  </button>
                </>
              )}
              {onOpenPointsToPolygon && (
                <button
                  type="button"
                  disabled={waypoints.length < 3}
                  onClick={() => {
                    setToolsOpen(false);
                    onOpenPointsToPolygon();
                  }}
                  title="Convert Waypoints into a Survey Polygon"
                  className="flex-1 min-w-[46px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-amber-950/35 hover:bg-amber-950/55 border border-amber-500/45 disabled:opacity-40 text-[10px] font-medium text-amber-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Pentagon className="w-3 h-3 text-amber-400 shrink-0" />
                  <span>Poly</span>
                </button>
              )}
            </div>
          )}

        {/* Line 3: Compact Filter */}
        <div className="relative">
          <Search className="w-3 h-3 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter waypoints by code, name, notes..."
            className="w-full pl-7 pr-3 py-1 rounded bg-[#07090E] border border-slate-800 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
          />
        </div>
      </div>

      {/* Waypoint Editor Form */}
      {showForm && (
        <form
          onSubmit={handleSaveForm}
          className="p-3 border-b border-slate-800 bg-[#111722] space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <h4 className="font-display text-xs font-semibold text-sky-300">
              {editingId ? 'Edit Waypoint' : 'New Manual Waypoint'}
            </h4>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {formError && (
            <div className="text-[11px] text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded px-2 py-1">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">ID Code</label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                maxLength={24}
                required
                className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs font-mono-tabular text-white focus:outline-none focus:border-sky-500"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-[10px] text-slate-400 mb-1">Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                required
                className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] text-slate-400 mb-1">Waypoint Symbol</label>
            <div className="grid grid-cols-4 gap-1">
              {WAYPOINT_SYMBOLS.map((sym) => (
                <button
                  key={sym.id}
                  type="button"
                  onClick={() => setSymbol(sym.id)}
                  className={`flex flex-col items-center justify-center py-1.5 px-1 rounded border text-[10px] transition-colors cursor-pointer ${
                    symbol === sym.id
                      ? 'bg-rose-600/25 border-rose-500 text-white'
                      : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                  title={sym.label}
                >
                  <WaypointSymbolIcon symbol={sym.id} className="w-3.5 h-3.5 mb-0.5" />
                  <span className="truncate w-full text-center">{sym.shortCode}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Latitude (°)</label>
              <input
                type="number"
                step="any"
                value={latStr}
                onChange={(e) => setLatStr(e.target.value)}
                required
                className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs font-mono-tabular text-white focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Longitude (°)</label>
              <input
                type="number"
                step="any"
                value={lngStr}
                onChange={(e) => setLngStr(e.target.value)}
                required
                className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs font-mono-tabular text-white focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">MSL / Elev (m)</label>
              <input
                type="number"
                step="any"
                value={eleStr}
                onChange={(e) => setEleStr(e.target.value)}
                placeholder="e.g. 142.5"
                className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs font-mono-tabular text-emerald-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Temperature (°C)</label>
              <input
                type="number"
                step="any"
                value={tempStr}
                onChange={(e) => setTempStr(e.target.value)}
                placeholder="e.g. 24.5"
                className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs font-mono-tabular text-amber-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] text-slate-400 mb-1">Field Notes</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={1000}
              placeholder="Observations, substrate, site notes..."
              className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white focus:outline-none focus:border-sky-500 resize-none"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-3 py-1.5 rounded bg-slate-800 text-xs text-slate-300 hover:bg-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 rounded bg-sky-600 text-xs font-semibold text-white hover:bg-sky-500 cursor-pointer"
            >
              Save Waypoint
            </button>
          </div>
        </form>
      )}

      {/* Waypoints List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/80">
        {filtered.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            {waypoints.length === 0
              ? 'No waypoints recorded yet. Click "Mark GPS", use "Click Map", or add coordinates manually.'
              : 'No waypoints match your filter.'}
          </div>
        ) : (
          filtered.map((wp) => {
            const wpStyle = resolveWaypointStyleFromRule(wp, waypointSymbologyRule);
            const symMeta = WAYPOINT_SYMBOLS.find((s) => s.id === wpStyle.symbol);
            const isSelected = wp.id === selectedWaypointId;
            const longPressHandlers = bindLongPressProps(
              longPressTrackerRef.current,
              () => {
                onOpenSymbology?.(undefined, wp.id);
              },
              { ignoreInteractiveChildren: true }
            );
            return (
              <div
                key={wp.id}
                {...longPressHandlers}
                onClick={() => {
                  if (shouldSuppressClickAfterLongPress(longPressTrackerRef.current)) return;
                  if (onOpenSymbology && checkDoubleTap(tapTrackerRef.current, wp.id)) {
                    onOpenSymbology(undefined, wp.id);
                    return;
                  }
                  onSelectWaypoint(wp);
                  onZoomTo(wp.latitude, wp.longitude);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onOpenSymbology?.(undefined, wp.id);
                }}
                title="Click to zoom · Long-press or double-tap to edit symbology"
                style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
                className={`p-3 transition-colors cursor-pointer select-none ${
                  isSelected ? 'bg-slate-800/60' : 'hover:bg-slate-800/30'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className="w-7 h-7 rounded-full border-2 border-white text-white flex items-center justify-center shrink-0 mt-0.5 shadow"
                      style={{ backgroundColor: wpStyle.color }}
                    >
                      <WaypointSymbolIcon symbol={wpStyle.symbol} className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono-tabular text-xs font-bold text-rose-400">
                          {wp.code}
                        </span>
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {wp.name}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                        <span>{symMeta?.label || wpStyle.symbol}</span>
                        {wp.elevation !== null && Number.isFinite(wp.elevation) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular text-emerald-300">
                              MSL {wp.elevation.toFixed(1)} m
                            </span>
                          </>
                        )}
                        {wp.temperatureC !== null &&
                          wp.temperatureC !== undefined &&
                          Number.isFinite(wp.temperatureC) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-tabular text-amber-300">
                                {wp.temperatureC.toFixed(1)} °C
                              </span>
                            </>
                          )}
                      </div>
                      <div className="font-mono-tabular text-[11px] text-sky-300/90 mt-1">
                        {Number.isFinite(wp.latitude) ? wp.latitude.toFixed(6) : '0.000000'},{' '}
                        {Number.isFinite(wp.longitude) ? wp.longitude.toFixed(6) : '0.000000'}
                      </div>
                      {wp.description && (
                        <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                          {wp.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    {onExportSingleShapefile && (
                      <button
                        type="button"
                        onClick={() => void onExportSingleShapefile(wp.id)}
                        title="Export Single Shapefile (.zip) & Save in Survey"
                        className="p-1.5 rounded text-slate-400 hover:text-purple-300 hover:bg-slate-800 cursor-pointer"
                      >
                        <FileArchive className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onOpenSymbology && (
                      <button
                        type="button"
                        onClick={() => onOpenSymbology(undefined, wp.id)}
                        title="Edit Waypoint Symbology"
                        className="p-1.5 rounded text-slate-400 hover:text-amber-300 hover:bg-slate-800 cursor-pointer"
                      >
                        <Palette className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onZoomTo(wp.latitude, wp.longitude)}
                      title="Center on Map"
                      className="p-1.5 rounded text-slate-400 hover:text-sky-400 hover:bg-slate-800 cursor-pointer"
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(wp)}
                      title="Edit Waypoint"
                      className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteWaypoint(wp.id)}
                      title="Delete Waypoint"
                      className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
