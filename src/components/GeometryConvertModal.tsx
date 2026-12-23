import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  CheckSquare,
  Pentagon,
  Route as RouteIcon,
  Search,
  Square,
  X,
} from 'lucide-react';
import type {
  CustomAttributeField,
  ImageOverlayBounds,
  SurveyPolygon,
  SurveyTrack,
  Waypoint,
} from '../types/gis';
import { formatCompactArea, formatDistance } from '../utils/gisMath';
import {
  convertPolygonsToPolylines,
  convertTracksToPolygons,
  convertWaypointsToPolygons,
  discoverWaypointGroupFields,
  type PointsToPolygonOrderMode,
} from '../utils/geometryConversion';

export type GeometryConvertMode =
  | 'points_to_polygon'
  | 'polygon_to_polyline'
  | 'polyline_to_polygon';

interface GeometryConvertModalProps {
  open: boolean;
  onClose: () => void;
  initialMode?: GeometryConvertMode;
  initialPolygonId?: string | null;
  initialTrackId?: string | null;
  waypoints: Waypoint[];
  polygons: SurveyPolygon[];
  tracks?: SurveyTrack[];
  waypointSchema: CustomAttributeField[];
  onConvertPointsToPolygons: (
    newPolygons: Array<Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>>,
    removeWaypointIds: string[]
  ) => Promise<void>;
  onConvertPolygonsToPolylines: (
    newTracks: Array<Omit<SurveyTrack, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>>,
    removePolygonIds: string[]
  ) => Promise<void>;
  onConvertTracksToPolygons?: (
    newPolygons: Array<Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>>,
    removeTrackIds: string[]
  ) => Promise<void>;
  onZoomToBounds?: (bounds: ImageOverlayBounds) => void;
}

const STROKE_PRESETS = ['#FACC15', '#38BDF8', '#F97316', '#EF4444', '#A855F7', '#22C55E'];
const FILL_PRESETS = ['#22C55E', '#0EA5E9', '#FACC15', '#F97316', '#EC4899', '#A855F7'];
const LINE_PRESETS = ['#F97316', '#38BDF8', '#FACC15', '#EC4899', '#A855F7', '#22C55E'];

export const GeometryConvertModal: React.FC<GeometryConvertModalProps> = ({
  open,
  onClose,
  initialMode = 'points_to_polygon',
  initialPolygonId = null,
  initialTrackId = null,
  waypoints,
  polygons,
  tracks = [],
  waypointSchema,
  onConvertPointsToPolygons,
  onConvertPolygonsToPolylines,
  onConvertTracksToPolygons,
  onZoomToBounds,
}) => {
  const [mode, setMode] = useState<GeometryConvertMode>(initialMode);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Points -> Polygon state
  const [wpSearch, setWpSearch] = useState('');
  const [selectedWpIds, setSelectedWpIds] = useState<string[]>([]);
  const [orderMode, setOrderMode] = useState<PointsToPolygonOrderMode>('convex_hull');
  const [groupByField, setGroupByField] = useState<string>('');
  const [polyName, setPolyName] = useState('Points Polygon');
  const [strokeColor, setStrokeColor] = useState('#FACC15');
  const [fillColor, setFillColor] = useState('#22C55E');
  const [fillOpacity, setFillOpacity] = useState(0.28);
  const [removeSourceWps, setRemoveSourceWps] = useState(false);

  // Polygon -> Polyline state
  const [polySearch, setPolySearch] = useState('');
  const [selectedPolyIds, setSelectedPolyIds] = useState<string[]>([]);
  const [closeLoop, setCloseLoop] = useState(true);
  const [singleLineName, setSingleLineName] = useState('');
  const [batchSuffix, setBatchSuffix] = useState('Boundary');
  const [lineColorMode, setLineColorMode] = useState<'preserve' | 'custom'>('preserve');
  const [customLineColor, setCustomLineColor] = useState('#38BDF8');
  const [removeSourcePolys, setRemoveSourcePolys] = useState(false);

  // Polyline/Path -> Polygon state
  const [trkSearch, setTrkSearch] = useState('');
  const [selectedTrkIds, setSelectedTrkIds] = useState<string[]>([]);
  const [trkPolySuffix, setTrkPolySuffix] = useState('Area');
  const [trkSinglePolyName, setTrkSinglePolyName] = useState('');
  const [trkStrokeMode, setTrkStrokeMode] = useState<'preserve' | 'custom'>('preserve');
  const [removeSourceTrks, setRemoveSourceTrks] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setErrorMsg(null);
    setWpSearch('');
    setPolySearch('');
    setTrkSearch('');
    setSelectedWpIds(waypoints.map((w) => w.id));
    setRemoveSourceWps(false);
    setRemoveSourcePolys(false);
    setRemoveSourceTrks(false);

    if (initialPolygonId && polygons.some((p) => p.id === initialPolygonId)) {
      const target = polygons.find((p) => p.id === initialPolygonId)!;
      setSelectedPolyIds([target.id]);
      setSingleLineName(`${target.name} Boundary`);
    } else {
      setSelectedPolyIds(polygons.map((p) => p.id));
      if (polygons.length === 1) {
        setSingleLineName(`${polygons[0].name} Boundary`);
      } else {
        setSingleLineName('');
      }
    }

    const closableTracks = tracks.filter((t) => t.points.length >= 3);
    if (initialTrackId && closableTracks.some((t) => t.id === initialTrackId)) {
      const target = closableTracks.find((t) => t.id === initialTrackId)!;
      setSelectedTrkIds([target.id]);
      setTrkSinglePolyName(`${target.name} Area`);
    } else {
      setSelectedTrkIds(closableTracks.map((t) => t.id));
      if (closableTracks.length === 1) {
        setTrkSinglePolyName(`${closableTracks[0].name} Area`);
      } else {
        setTrkSinglePolyName('');
      }
    }
  }, [open, initialMode, initialPolygonId, initialTrackId, waypoints, polygons, tracks]);

  const groupOptions = useMemo(
    () => discoverWaypointGroupFields(waypoints, waypointSchema),
    [waypoints, waypointSchema]
  );

  const filteredWaypoints = useMemo(() => {
    const q = wpSearch.trim().toLowerCase();
    if (!q) return waypoints;
    return waypoints.filter(
      (w) =>
        w.code.toLowerCase().includes(q) ||
        w.name.toLowerCase().includes(q) ||
        w.symbol.toLowerCase().includes(q)
    );
  }, [waypoints, wpSearch]);

  const filteredPolygons = useMemo(() => {
    const q = polySearch.trim().toLowerCase();
    if (!q) return polygons;
    return polygons.filter((p) => p.name.toLowerCase().includes(q));
  }, [polygons, polySearch]);

  const selectedWaypoints = useMemo(() => {
    const idSet = new Set(selectedWpIds);
    return waypoints.filter((w) => idSet.has(w.id));
  }, [waypoints, selectedWpIds]);

  const selectedPolygons = useMemo(() => {
    const idSet = new Set(selectedPolyIds);
    return polygons.filter((p) => idSet.has(p.id));
  }, [polygons, selectedPolyIds]);

  const previewPolygons = useMemo(() => {
    if (mode !== 'points_to_polygon' || selectedWaypoints.length < 3) return [];
    return convertWaypointsToPolygons({
      waypoints: selectedWaypoints,
      orderMode,
      groupByField,
      polygonName: polyName,
      strokeColor,
      fillColor,
      fillOpacity,
    });
  }, [
    mode,
    selectedWaypoints,
    orderMode,
    groupByField,
    polyName,
    strokeColor,
    fillColor,
    fillOpacity,
  ]);

  const previewPolylines = useMemo(() => {
    if (mode !== 'polygon_to_polyline' || selectedPolygons.length === 0) return [];
    return convertPolygonsToPolylines({
      polygons: selectedPolygons,
      closeLoop,
      nameSuffix: batchSuffix,
      customSingleName: selectedPolygons.length === 1 ? singleLineName : undefined,
      colorMode: lineColorMode,
      customColor: customLineColor,
    });
  }, [
    mode,
    selectedPolygons,
    closeLoop,
    batchSuffix,
    singleLineName,
    lineColorMode,
    customLineColor,
  ]);

  const filteredTracks = useMemo(() => {
    const q = trkSearch.trim().toLowerCase();
    const base = tracks.filter((t) => t.points.length >= 3);
    if (!q) return base;
    return base.filter((t) => t.name.toLowerCase().includes(q));
  }, [tracks, trkSearch]);

  const selectedTracks = useMemo(() => {
    const idSet = new Set(selectedTrkIds);
    return tracks.filter((t) => idSet.has(t.id));
  }, [tracks, selectedTrkIds]);

  const previewClosedPolygons = useMemo(() => {
    if (mode !== 'polyline_to_polygon' || selectedTracks.length === 0) return [];
    return convertTracksToPolygons({
      tracks: selectedTracks,
      nameSuffix: trkPolySuffix,
      customSingleName: selectedTracks.length === 1 ? trkSinglePolyName : undefined,
      strokeColorMode: trkStrokeMode,
      customStrokeColor: strokeColor,
      fillColor,
      fillOpacity,
    });
  }, [
    mode,
    selectedTracks,
    trkPolySuffix,
    trkSinglePolyName,
    trkStrokeMode,
    strokeColor,
    fillColor,
    fillOpacity,
  ]);

  if (!open) return null;

  const zoomToPoints = (pts: Array<{ lat: number; lng: number }>) => {
    if (!onZoomToBounds || pts.length === 0) return;
    let north = -90;
    let south = 90;
    let east = -180;
    let west = 180;
    for (const pt of pts) {
      if (pt.lat > north) north = pt.lat;
      if (pt.lat < south) south = pt.lat;
      if (pt.lng > east) east = pt.lng;
      if (pt.lng < west) west = pt.lng;
    }
    const padLat = Math.max(0.0004, (north - south) * 0.12);
    const padLng = Math.max(0.0004, (east - west) * 0.12);
    onZoomToBounds({
      north: Math.min(85, north + padLat),
      south: Math.max(-85, south - padLat),
      east: Math.min(180, east + padLng),
      west: Math.max(-180, west - padLng),
    });
  };

  const handleApplyPointsToPolygon = async () => {
    if (previewPolygons.length === 0) {
      setErrorMsg('Select at least 3 non-collinear waypoints to generate a polygon.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await onConvertPointsToPolygons(
        previewPolygons,
        removeSourceWps ? selectedWaypoints.map((w) => w.id) : []
      );
      zoomToPoints(previewPolygons.flatMap((p) => p.vertices));
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to convert points to polygon.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyPolygonToPolyline = async () => {
    if (previewPolylines.length === 0) {
      setErrorMsg('Select at least 1 polygon to convert to a polyline.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await onConvertPolygonsToPolylines(
        previewPolylines,
        removeSourcePolys ? selectedPolygons.map((p) => p.id) : []
      );
      zoomToPoints(previewPolylines.flatMap((t) => t.points));
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to convert polygon to polyline.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyTracksToPolygon = async () => {
    if (!onConvertTracksToPolygons || previewClosedPolygons.length === 0) {
      setErrorMsg('Select at least 1 path/track with 3+ vertices to close into a polygon.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await onConvertTracksToPolygons(
        previewClosedPolygons,
        removeSourceTrks ? selectedTracks.map((t) => t.id) : []
      );
      zoomToPoints(previewClosedPolygons.flatMap((p) => p.vertices));
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to close path to polygon.');
    } finally {
      setBusy(false);
    }
  };

  const totalPreviewArea = previewPolygons.reduce((s, p) => s + p.areaSqMeters, 0);
  const totalPreviewPerim = previewPolygons.reduce((s, p) => s + p.perimeterMeters, 0);
  const totalLineDist = previewPolylines.reduce((s, t) => s + t.distanceMeters, 0);
  const totalLinePts = previewPolylines.reduce((s, t) => s + t.points.length, 0);
  const totalClosedArea = previewClosedPolygons.reduce((s, p) => s + p.areaSqMeters, 0);
  const totalClosedPerim = previewClosedPolygons.reduce((s, p) => s + p.perimeterMeters, 0);

  return (
    <div
      className="fixed inset-0 z-[1300] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Vector Geometry Converter"
    >
      <div className="w-full max-w-3xl max-h-[90dvh] bg-[#0B0E17] border border-slate-700 rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <header className="px-4 py-3 border-b border-slate-800 bg-[#0E131D] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-300 shrink-0">
              <ArrowRightLeft className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-white truncate">
                Geometry Converter
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Convert Waypoints to Polygon &amp; Survey Polygons to Polyline Tracks
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Geometry Converter"
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Mode Switcher Tabs */}
        <div className="grid grid-cols-3 border-b border-slate-800 bg-[#111722] shrink-0">
          <button
            type="button"
            onClick={() => {
              setMode('points_to_polygon');
              setErrorMsg(null);
            }}
            className={`py-2.5 px-2 flex items-center justify-center gap-1.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              mode === 'points_to_polygon'
                ? 'border-amber-400 text-amber-200 bg-amber-500/10'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Pentagon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Points → Polygon ({waypoints.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('polygon_to_polyline');
              setErrorMsg(null);
            }}
            className={`py-2.5 px-2 flex items-center justify-center gap-1.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              mode === 'polygon_to_polyline'
                ? 'border-sky-400 text-sky-200 bg-sky-500/10'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <RouteIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Polygon → Polyline ({polygons.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('polyline_to_polygon');
              setErrorMsg(null);
            }}
            className={`py-2.5 px-2 flex items-center justify-center gap-1.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              mode === 'polyline_to_polygon'
                ? 'border-emerald-400 text-emerald-200 bg-emerald-500/10'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Pentagon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              Path → Polygon ({tracks.filter((t) => t.points.length >= 3).length})
            </span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {mode === 'points_to_polygon' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Left: Waypoint Checklist */}
              <div className="p-3 rounded bg-[#111722] border border-slate-800 flex flex-col space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-200">
                    1. Select Input Waypoints ({selectedWpIds.length}/{waypoints.length})
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setSelectedWpIds(waypoints.map((w) => w.id))}
                      className="text-sky-400 hover:underline cursor-pointer"
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedWpIds([])}
                      className="text-slate-400 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={wpSearch}
                    onChange={(e) => setWpSearch(e.target.value)}
                    placeholder="Filter waypoints..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                  />
                </div>

                {waypoints.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">
                    No waypoints recorded yet. Mark or import 3+ waypoints first.
                  </p>
                ) : (
                  <div className="max-h-60 overflow-y-auto divide-y divide-slate-800/70 border border-slate-800 rounded bg-[#07090E]">
                    {filteredWaypoints.map((wp) => {
                      const checked = selectedWpIds.includes(wp.id);
                      return (
                        <button
                          key={wp.id}
                          type="button"
                          onClick={() =>
                            setSelectedWpIds((prev) =>
                              prev.includes(wp.id)
                                ? prev.filter((id) => id !== wp.id)
                                : [...prev, wp.id]
                            )
                          }
                          className="w-full px-2.5 py-1.5 flex items-center gap-2 text-left hover:bg-slate-800/60 cursor-pointer"
                        >
                          {checked ? (
                            <CheckSquare className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          ) : (
                            <Square className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          )}
                          <span className="font-mono-tabular text-[11px] font-bold text-rose-400 shrink-0">
                            {wp.code}
                          </span>
                          <span className="text-xs text-slate-200 truncate flex-1">
                            {wp.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right: Ordering, Grouping, Styling */}
              <div className="space-y-3">
                <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-200">
                    2. Boundary Method &amp; Grouping
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'convex_hull', label: 'Convex Hull', hint: 'Outer shell' },
                        { id: 'radial_ccw', label: 'All Points', hint: 'Radial order' },
                        { id: 'recorded_order', label: 'Sequence', hint: 'List order' },
                      ] as { id: PointsToPolygonOrderMode; label: string; hint: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setOrderMode(m.id)}
                        className={`px-2 py-1.5 rounded border text-center cursor-pointer transition-colors ${
                          orderMode === m.id
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : 'bg-[#07090E] border-slate-800 text-slate-300 hover:text-white'
                        }`}
                      >
                        <div className="text-[11px] font-semibold">{m.label}</div>
                        <div className="text-[9px] text-slate-400">{m.hint}</div>
                      </button>
                    ))}
                  </div>

                  <label className="block">
                    <span className="text-[10px] text-slate-400 block mb-1">
                      Group By Field (Optional)
                    </span>
                    <select
                      value={groupByField}
                      onChange={(e) => setGroupByField(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                    >
                      <option value="">Single Polygon (All selected points)</option>
                      {groupOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          Group by {opt.label} ({opt.groupCount} polygon
                          {opt.groupCount === 1 ? '' : 's'})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-[10px] text-slate-400 block mb-1">
                      {groupByField ? 'Polygon Name Prefix (Optional)' : 'New Polygon Name'}
                    </span>
                    <input
                      type="text"
                      value={polyName}
                      onChange={(e) => setPolyName(e.target.value)}
                      placeholder={groupByField ? 'Auto by group value' : 'Points Polygon'}
                      maxLength={120}
                      className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                    />
                  </label>
                </div>

                <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[10px] text-slate-400 block mb-1">Border Color</span>
                      <div className="flex items-center gap-1 flex-wrap">
                        {STROKE_PRESETS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setStrokeColor(c)}
                            style={{ backgroundColor: c }}
                            className={`w-5 h-5 rounded border cursor-pointer ${
                              strokeColor === c ? 'border-white scale-110' : 'border-slate-700'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block mb-1">Fill Color</span>
                      <div className="flex items-center gap-1 flex-wrap">
                        {FILL_PRESETS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setFillColor(c)}
                            style={{ backgroundColor: c }}
                            className={`w-5 h-5 rounded border cursor-pointer ${
                              fillColor === c ? 'border-white scale-110' : 'border-slate-700'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                      <span>Fill Opacity</span>
                      <span className="font-mono-tabular">{Math.round(fillOpacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.85}
                      step={0.05}
                      value={fillOpacity}
                      onChange={(e) => setFillOpacity(parseFloat(e.target.value))}
                      className="w-full accent-amber-400"
                    />
                  </div>

                  <label className="flex items-center gap-2 pt-1 border-t border-slate-800 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={removeSourceWps}
                      onChange={(e) => setRemoveSourceWps(e.target.checked)}
                      className="accent-rose-500"
                    />
                    <span>Remove converted source waypoints</span>
                  </label>
                </div>
              </div>
            </div>
          ) : mode === 'polygon_to_polyline' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Left: Polygon Checklist */}
              <div className="p-3 rounded bg-[#111722] border border-slate-800 flex flex-col space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-200">
                    1. Select Source Polygons ({selectedPolyIds.length}/{polygons.length})
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setSelectedPolyIds(polygons.map((p) => p.id))}
                      className="text-sky-400 hover:underline cursor-pointer"
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedPolyIds([])}
                      className="text-slate-400 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={polySearch}
                    onChange={(e) => setPolySearch(e.target.value)}
                    placeholder="Filter polygons..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-400"
                  />
                </div>

                {polygons.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">
                    No polygons saved yet. Draw, import, or convert points into a polygon first.
                  </p>
                ) : (
                  <div className="max-h-60 overflow-y-auto divide-y divide-slate-800/70 border border-slate-800 rounded bg-[#07090E]">
                    {filteredPolygons.map((poly) => {
                      const checked = selectedPolyIds.includes(poly.id);
                      return (
                        <button
                          key={poly.id}
                          type="button"
                          onClick={() => {
                            setSelectedPolyIds((prev) => {
                              const next = prev.includes(poly.id)
                                ? prev.filter((id) => id !== poly.id)
                                : [...prev, poly.id];
                              if (next.length === 1) {
                                const only = polygons.find((item) => item.id === next[0]);
                                if (only) setSingleLineName(`${only.name} Boundary`);
                              }
                              return next;
                            });
                          }}
                          className="w-full px-2.5 py-2 flex items-center gap-2 text-left hover:bg-slate-800/60 cursor-pointer"
                        >
                          {checked ? (
                            <CheckSquare className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          ) : (
                            <Square className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          )}
                          <span
                            className="w-2.5 h-2.5 rounded-sm border shrink-0"
                            style={{
                              backgroundColor: poly.fillColor,
                              borderColor: poly.strokeColor,
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs text-slate-200 truncate">{poly.name}</div>
                            <div className="text-[10px] font-mono-tabular text-slate-400">
                              Perim {formatDistance(poly.perimeterMeters)} · {poly.vertices.length} vtx
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right: Polyline Options */}
              <div className="space-y-3">
                <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-200">
                    2. Polyline Output Settings
                  </div>

                  <label className="flex items-start gap-2 text-xs text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={closeLoop}
                      onChange={(e) => setCloseLoop(e.target.checked)}
                      className="accent-sky-400 mt-0.5"
                    />
                    <div>
                      <div className="font-medium">Close Boundary Loop (Vₙ → V₁)</div>
                      <p className="text-[10px] text-slate-400 leading-snug">
                        Connects the final vertex back to the starting vertex so total polyline length equals the full polygon perimeter.
                      </p>
                    </div>
                  </label>

                  {selectedPolygons.length <= 1 ? (
                    <label className="block">
                      <span className="text-[10px] text-slate-400 block mb-1">
                        Output Polyline Name
                      </span>
                      <input
                        type="text"
                        value={singleLineName}
                        onChange={(e) => setSingleLineName(e.target.value)}
                        placeholder={
                          selectedPolygons[0]
                            ? `${selectedPolygons[0].name} Boundary`
                            : 'Polygon Boundary'
                        }
                        maxLength={120}
                        className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-400"
                      />
                    </label>
                  ) : (
                    <label className="block">
                      <span className="text-[10px] text-slate-400 block mb-1">
                        Batch Name Suffix
                      </span>
                      <input
                        type="text"
                        value={batchSuffix}
                        onChange={(e) => setBatchSuffix(e.target.value)}
                        placeholder="Boundary"
                        maxLength={40}
                        className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-400"
                      />
                    </label>
                  )}
                </div>

                <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2.5">
                  <span className="text-[10px] font-semibold text-slate-300 block">
                    Polyline Color &amp; Source Retention
                  </span>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setLineColorMode('preserve')}
                      className={`py-1.5 px-2 rounded border text-[11px] font-medium cursor-pointer ${
                        lineColorMode === 'preserve'
                          ? 'bg-sky-600/25 border-sky-400 text-sky-200'
                          : 'bg-[#07090E] border-slate-800 text-slate-300'
                      }`}
                    >
                      Match Polygon Border
                    </button>
                    <button
                      type="button"
                      onClick={() => setLineColorMode('custom')}
                      className={`py-1.5 px-2 rounded border text-[11px] font-medium cursor-pointer ${
                        lineColorMode === 'custom'
                          ? 'bg-sky-600/25 border-sky-400 text-sky-200'
                          : 'bg-[#07090E] border-slate-800 text-slate-300'
                      }`}
                    >
                      Custom Color
                    </button>
                  </div>

                  {lineColorMode === 'custom' && (
                    <div className="flex items-center gap-1.5 pt-0.5">
                      {LINE_PRESETS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setCustomLineColor(c)}
                          style={{ backgroundColor: c }}
                          className={`w-5 h-5 rounded border cursor-pointer ${
                            customLineColor === c ? 'border-white scale-110' : 'border-slate-700'
                          }`}
                        />
                      ))}
                    </div>
                  )}

                  <label className="flex items-center gap-2 pt-1.5 border-t border-slate-800 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={removeSourcePolys}
                      onChange={(e) => setRemoveSourcePolys(e.target.checked)}
                      className="accent-rose-500"
                    />
                    <span>Remove converted source polygon(s)</span>
                  </label>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Left: Track / Path Checklist */}
              <div className="p-3 rounded bg-[#111722] border border-slate-800 flex flex-col space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-200">
                    1. Select Path / Track ({selectedTrkIds.length}/
                    {tracks.filter((t) => t.points.length >= 3).length})
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedTrkIds(
                          tracks.filter((t) => t.points.length >= 3).map((t) => t.id)
                        )
                      }
                      className="text-sky-400 hover:underline cursor-pointer"
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedTrkIds([])}
                      className="text-slate-400 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={trkSearch}
                    onChange={(e) => setTrkSearch(e.target.value)}
                    placeholder="Filter paths or tracks..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/70 border border-slate-800/80 rounded bg-[#07090E]">
                  {filteredTracks.length === 0 ? (
                    <div className="p-4 text-center text-[11px] text-slate-500">
                      No tracks or paths with at least 3 vertices yet. Trace or draw a path first.
                    </div>
                  ) : (
                    filteredTracks.map((trk) => {
                      const checked = selectedTrkIds.includes(trk.id);
                      return (
                        <label
                          key={trk.id}
                          className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-slate-800/40 cursor-pointer text-xs"
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              setSelectedTrkIds((prev) =>
                                prev.includes(trk.id)
                                  ? prev.filter((id) => id !== trk.id)
                                  : [...prev, trk.id]
                              );
                            }}
                            className="text-emerald-400 shrink-0 cursor-pointer"
                          >
                            {checked ? (
                              <CheckSquare className="w-3.5 h-3.5" />
                            ) : (
                              <Square className="w-3.5 h-3.5 text-slate-600" />
                            )}
                          </button>
                          <span
                            className="w-3 h-0.5 shrink-0"
                            style={{ backgroundColor: trk.color }}
                          />
                          <span className="text-slate-100 truncate flex-1">{trk.name}</span>
                          <span className="font-mono-tabular text-[10px] text-slate-400 shrink-0">
                            {trk.points.length} pts · {formatDistance(trk.distanceMeters)}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right: Close Path -> Polygon Options */}
              <div className="space-y-3">
                <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-200">
                    2. Closed Polygon Naming &amp; Style
                  </div>

                  {selectedTracks.length === 1 ? (
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Polygon Name</label>
                      <input
                        type="text"
                        value={trkSinglePolyName}
                        onChange={(e) => setTrkSinglePolyName(e.target.value)}
                        placeholder={`${selectedTracks[0].name} Area`}
                        maxLength={120}
                        className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">
                        Batch Name Suffix
                      </label>
                      <input
                        type="text"
                        value={trkPolySuffix}
                        onChange={(e) => setTrkPolySuffix(e.target.value)}
                        placeholder="Area"
                        maxLength={40}
                        className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTrkStrokeMode('preserve')}
                      className={`py-1.5 px-2 rounded border text-[11px] font-medium cursor-pointer ${
                        trkStrokeMode === 'preserve'
                          ? 'bg-emerald-600/25 border-emerald-400 text-emerald-200'
                          : 'bg-[#07090E] border-slate-800 text-slate-300'
                      }`}
                    >
                      Match Path Color
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrkStrokeMode('custom')}
                      className={`py-1.5 px-2 rounded border text-[11px] font-medium cursor-pointer ${
                        trkStrokeMode === 'custom'
                          ? 'bg-emerald-600/25 border-emerald-400 text-emerald-200'
                          : 'bg-[#07090E] border-slate-800 text-slate-300'
                      }`}
                    >
                      Custom Border
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    {trkStrokeMode === 'custom' && (
                      <div>
                        <span className="text-[10px] text-slate-400 block mb-1">Border</span>
                        <div className="flex items-center gap-1 flex-wrap">
                          {STROKE_PRESETS.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setStrokeColor(c)}
                              style={{ backgroundColor: c }}
                              className={`w-5 h-5 rounded border cursor-pointer ${
                                strokeColor === c ? 'border-white scale-110' : 'border-slate-700'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                    <div>
                      <span className="text-[10px] text-slate-400 block mb-1">Fill</span>
                      <div className="flex items-center gap-1 flex-wrap">
                        {FILL_PRESETS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setFillColor(c)}
                            style={{ backgroundColor: c }}
                            className={`w-5 h-5 rounded border cursor-pointer ${
                              fillColor === c ? 'border-white scale-110' : 'border-slate-700'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                      <span>Fill Opacity</span>
                      <span className="font-mono-tabular text-slate-200">
                        {Math.round(fillOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={0.85}
                      step={0.05}
                      value={fillOpacity}
                      onChange={(e) => setFillOpacity(Number(e.target.value))}
                      className="w-full accent-emerald-500"
                    />
                  </div>

                  <label className="flex items-center gap-2 pt-1.5 border-t border-slate-800 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={removeSourceTrks}
                      onChange={(e) => setRemoveSourceTrks(e.target.checked)}
                      className="accent-rose-500"
                    />
                    <span>Remove converted source track(s)</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* Live Output Preview */}
          <div className="p-3 rounded bg-[#111722] border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            {mode === 'points_to_polygon' ? (
              previewPolygons.length > 0 ? (
                <div className="font-mono-tabular text-emerald-300">
                  Ready: <span className="font-bold">{previewPolygons.length}</span> polygon
                  {previewPolygons.length === 1 ? '' : 's'} · Area{' '}
                  {formatCompactArea(totalPreviewArea)} · Perim {formatDistance(totalPreviewPerim)}
                </div>
              ) : (
                <div className="text-amber-300">
                  Select at least 3 distinct, non-collinear waypoints to form a valid polygon.
                </div>
              )
            ) : mode === 'polygon_to_polyline' ? (
              previewPolylines.length > 0 ? (
                <div className="font-mono-tabular text-sky-300">
                  Ready: <span className="font-bold">{previewPolylines.length}</span> polyline track
                  {previewPolylines.length === 1 ? '' : 's'} · Length {formatDistance(totalLineDist)}{' '}
                  · {totalLinePts} vertices (attributes preserved)
                </div>
              ) : (
                <div className="text-amber-300">
                  Select at least 1 polygon to convert to a polyline.
                </div>
              )
            ) : previewClosedPolygons.length > 0 ? (
              <div className="font-mono-tabular text-emerald-300">
                Ready: <span className="font-bold">{previewClosedPolygons.length}</span> closed
                polygon{previewClosedPolygons.length === 1 ? '' : 's'} · Area{' '}
                {formatCompactArea(totalClosedArea)} · Perim {formatDistance(totalClosedPerim)}
              </div>
            ) : (
              <div className="text-amber-300">
                Select at least 1 path/track with 3+ vertices to close into a polygon.
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded bg-rose-950/60 border border-rose-500/50 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="px-4 py-3 border-t border-slate-800 bg-[#0E131D] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
          >
            Cancel
          </button>
          {mode === 'points_to_polygon' ? (
            <button
              type="button"
              disabled={busy || previewPolygons.length === 0}
              onClick={() => void handleApplyPointsToPolygon()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-xs font-semibold text-slate-950 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>
                Create Polygon{previewPolygons.length > 1 ? `s (${previewPolygons.length})` : ''}
              </span>
            </button>
          ) : mode === 'polygon_to_polyline' ? (
            <button
              type="button"
              disabled={busy || previewPolylines.length === 0}
              onClick={() => void handleApplyPolygonToPolyline()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-xs font-semibold text-white cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>
                Convert to Polyline
                {previewPolylines.length > 1 ? `s (${previewPolylines.length})` : ''}
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busy || previewClosedPolygons.length === 0 || !onConvertTracksToPolygons}
              onClick={() => void handleApplyTracksToPolygon()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold text-white cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>
                Close Path → Polygon
                {previewClosedPolygons.length > 1 ? `s (${previewClosedPolygons.length})` : ''}
              </span>
            </button>
          )}
        </footer>
      </div>
    </div>
  );
};
