import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Wand2,
  X,
} from 'lucide-react';
import {
  createDefaultLegendConfig,
  DEFAULT_LEGEND_LAYER_ORDER,
  type LayoutDataset,
  type LegendLayerKey,
  type MapLegendConfig,
} from '../utils/mapLayoutRender';
import {
  getSvgDashArray,
  isRoundCapLineStyle,
  resolveTrackStyleFromRule,
  resolveWaypointStyleFromRule,
} from '../utils/layerSymbology';
import { getColorRampStops } from '../utils/spatialAnalysis';

interface LegendWizardModalProps {
  open: boolean;
  onClose: () => void;
  legendConfig: MapLegendConfig;
  onApply: (nextConfig: MapLegendConfig) => void;
  mapLayerVisibility: {
    showWaypoints: boolean;
    showTracks: boolean;
    showPolygons: boolean;
    showDrawings: boolean;
    showImageOverlays: boolean;
    showSpatialOverlay: boolean;
  };
  dataset: LayoutDataset;
}

type WizardStep = 1 | 2 | 3;

const LAYER_META: Record<
  LegendLayerKey,
  {
    name: string;
    description: string;
  }
> = {
  waypoints: {
    name: 'Waypoints',
    description: 'Survey point markers and station coordinates',
  },
  tracks: {
    name: 'Lines / Tracks',
    description: 'Recorded GPS tracks, polylines, and line symbology classes',
  },
  polygons: {
    name: 'Polygons',
    description: 'Boundary areas, land parcels, and polygon fill classes',
  },
  drawings: {
    name: 'Map Drawings',
    description: 'Freehand annotations and sketch strokes',
  },
  imageOverlays: {
    name: 'Georeferenced Images',
    description: 'Calibrated aerial or scanned map overlays',
  },
  spatialOverlay: {
    name: 'Spatial Analyst Surface',
    description: 'Interpolated IDW/heatmap color ramp and min–max range',
  },
};

const LayerPreviewGlyph: React.FC<{
  layerKey: LegendLayerKey;
  dataset: LayoutDataset;
}> = ({ layerKey, dataset }) => {
  if (layerKey === 'waypoints') {
    const sampleWp = dataset.waypoints[0];
    const wpColor = sampleWp
      ? resolveWaypointStyleFromRule(sampleWp, dataset.waypointSymbology).color
      : dataset.waypointSymbology?.strokeMode === 'custom'
        ? dataset.waypointSymbology.customStrokeColor
        : '#E11D48';
    return (
      <svg width="26" height="14" viewBox="0 0 26 14" className="shrink-0">
        <circle cx="13" cy="7" r="4.5" fill={wpColor} stroke="#FFFFFF" strokeWidth="1.2" />
      </svg>
    );
  }

  if (layerKey === 'tracks') {
    const trkSym = dataset.trackSymbology;
    const sampleTrack = dataset.tracks[0];
    const resolved = sampleTrack
      ? resolveTrackStyleFromRule(sampleTrack, trkSym)
      : {
          color:
            trkSym?.strokeMode === 'custom'
              ? trkSym.customStrokeColor
              : trkSym?.categories[0]?.color ?? '#F97316',
          lineStyle: trkSym?.lineStyle ?? 'solid',
        };
    const dash = getSvgDashArray(resolved.lineStyle, 2.2);
    const round = isRoundCapLineStyle(resolved.lineStyle);
    return (
      <svg width="26" height="14" viewBox="0 0 26 14" className="shrink-0">
        <line
          x1="2"
          y1="7"
          x2="24"
          y2="7"
          stroke={resolved.color}
          strokeWidth="2.4"
          strokeLinecap={round ? 'round' : 'butt'}
          strokeDasharray={dash}
        />
      </svg>
    );
  }

  if (layerKey === 'polygons') {
    const polySym = dataset.polygonSymbology;
    const samplePoly = dataset.polygons[0];
    const fill =
      polySym && polySym.mode !== 'single'
        ? polySym.categories[0]?.color ?? polySym.graduatedClasses[0]?.color ?? '#10B981'
        : samplePoly?.fillColor ?? '#10B981';
    const stroke = samplePoly?.strokeColor ?? '#FACC15';
    return (
      <svg width="26" height="14" viewBox="0 0 26 14" className="shrink-0">
        <rect
          x="5"
          y="2"
          width="16"
          height="10"
          rx="1"
          fill={fill}
          fillOpacity={0.55}
          stroke={stroke}
          strokeWidth="1.3"
        />
      </svg>
    );
  }

  if (layerKey === 'drawings') {
    return (
      <svg width="26" height="14" viewBox="0 0 26 14" className="shrink-0">
        <line
          x1="3"
          y1="7"
          x2="23"
          y2="7"
          stroke="#FACC15"
          strokeWidth="2"
          strokeDasharray="3 2"
        />
      </svg>
    );
  }

  if (layerKey === 'imageOverlays') {
    return (
      <svg width="26" height="14" viewBox="0 0 26 14" className="shrink-0">
        <rect
          x="5"
          y="2"
          width="16"
          height="10"
          fill="none"
          stroke="#38BDF8"
          strokeWidth="1.4"
          strokeDasharray="2 2"
        />
      </svg>
    );
  }

  const sp = dataset.spatialOverlay;
  if (sp && sp.showRaster === false) {
    return (
      <svg width="26" height="14" viewBox="0 0 26 14" className="shrink-0">
        <line
          x1="3"
          y1="7"
          x2="23"
          y2="7"
          stroke={sp.contourStyle === 'topo' ? '#9A3412' : '#FFFFFF'}
          strokeWidth="2.2"
        />
      </svg>
    );
  }

  const stops = sp
    ? getColorRampStops(sp.colorRamp, Boolean(sp.reverseColorRamp))
    : ([
        [37, 99, 235],
        [16, 185, 129],
        [239, 68, 68],
      ] as Array<[number, number, number]>);

  return (
    <svg width="26" height="14" viewBox="0 0 26 14" className="shrink-0">
      <defs>
        <linearGradient id="wizardSpatialRamp" x1="0%" y1="0%" x2="100%" y2="0%">
          {stops.map(([r, g, b], idx) => (
            <stop
              key={idx}
              offset={`${Math.round((idx / Math.max(1, stops.length - 1)) * 100)}%`}
              stopColor={`rgb(${r},${g},${b})`}
            />
          ))}
        </linearGradient>
      </defs>
      <rect
        x="3"
        y="3"
        width="20"
        height="8"
        rx="1.5"
        fill="url(#wizardSpatialRamp)"
        stroke="#64748B"
        strokeWidth="0.7"
      />
    </svg>
  );
};

export const LegendWizardModal: React.FC<LegendWizardModalProps> = ({
  open,
  onClose,
  legendConfig,
  onApply,
  mapLayerVisibility,
  dataset,
}) => {
  const [step, setStep] = useState<WizardStep>(1);
  const [showInactiveLayers, setShowInactiveLayers] = useState<boolean>(false);
  const [draft, setDraft] = useState<MapLegendConfig>(() => legendConfig);

  useEffect(() => {
    if (!open) return;
    setDraft({
      ...legendConfig,
      includedLayers: { ...legendConfig.includedLayers },
      layerOrder: [...legendConfig.layerOrder],
      layerLabels: { ...legendConfig.layerLabels },
      textOverrides: { ...(legendConfig.textOverrides ?? {}) },
      selectedPolygonIds: legendConfig.selectedPolygonIds
        ? [...legendConfig.selectedPolygonIds]
        : null,
      selectedTrackIds: legendConfig.selectedTrackIds ? [...legendConfig.selectedTrackIds] : null,
    });
    setStep(1);
  }, [open, legendConfig]);

  const visiblePolys = useMemo(
    () => dataset.polygons.filter((p) => p.visible !== false),
    [dataset.polygons]
  );
  const visibleTracks = useMemo(
    () => dataset.tracks.filter((t) => t.visible !== false),
    [dataset.tracks]
  );
  const visibleImages = useMemo(
    () => dataset.imageOverlays.filter((o) => o.visible),
    [dataset.imageOverlays]
  );

  const layerStatusInfo = useMemo<
    Record<LegendLayerKey, { count: number; mapVisible: boolean; unitWord: string }>
  >(
    () => ({
      waypoints: {
        count: dataset.waypoints.length,
        mapVisible: mapLayerVisibility.showWaypoints,
        unitWord: 'points',
      },
      tracks: {
        count: visibleTracks.length,
        mapVisible: mapLayerVisibility.showTracks,
        unitWord: 'lines',
      },
      polygons: {
        count: visiblePolys.length,
        mapVisible: mapLayerVisibility.showPolygons,
        unitWord: 'areas',
      },
      drawings: {
        count: dataset.drawings.length,
        mapVisible: mapLayerVisibility.showDrawings,
        unitWord: 'sketches',
      },
      imageOverlays: {
        count: visibleImages.length,
        mapVisible: mapLayerVisibility.showImageOverlays,
        unitWord: 'images',
      },
      spatialOverlay: {
        count: dataset.spatialOverlay && dataset.spatialOverlay.visible ? 1 : 0,
        mapVisible: mapLayerVisibility.showSpatialOverlay,
        unitWord: 'surface',
      },
    }),
    [
      dataset.waypoints.length,
      dataset.drawings.length,
      dataset.spatialOverlay,
      visibleTracks.length,
      visiblePolys.length,
      visibleImages.length,
      mapLayerVisibility,
    ]
  );

  if (!open) return null;

  const activeLegendLayerKeys = DEFAULT_LEGEND_LAYER_ORDER.filter((k) => {
    const info = layerStatusInfo[k];
    return info.mapVisible && info.count > 0;
  });

  const step1LayerKeys = showInactiveLayers
    ? DEFAULT_LEGEND_LAYER_ORDER
    : activeLegendLayerKeys;

  const includedCount = activeLegendLayerKeys.filter((k) => draft.includedLayers[k]).length;

  const toggleLayer = (key: LegendLayerKey) => {
    setDraft((prev) => ({
      ...prev,
      includedLayers: {
        ...prev.includedLayers,
        [key]: !prev.includedLayers[key],
      },
    }));
  };

  const applyPreset = (preset: 'all' | 'match_map' | 'vectors' | 'none') => {
    setDraft((prev) => {
      if (preset === 'all') {
        return {
          ...prev,
          includedLayers: {
            waypoints: true,
            tracks: true,
            polygons: true,
            drawings: true,
            imageOverlays: true,
            spatialOverlay: true,
          },
        };
      }
      if (preset === 'match_map') {
        return {
          ...prev,
          includedLayers: {
            waypoints: mapLayerVisibility.showWaypoints && dataset.waypoints.length > 0,
            tracks: mapLayerVisibility.showTracks && visibleTracks.length > 0,
            polygons: mapLayerVisibility.showPolygons && visiblePolys.length > 0,
            drawings: mapLayerVisibility.showDrawings && dataset.drawings.length > 0,
            imageOverlays: mapLayerVisibility.showImageOverlays && visibleImages.length > 0,
            spatialOverlay:
              mapLayerVisibility.showSpatialOverlay &&
              Boolean(dataset.spatialOverlay && dataset.spatialOverlay.visible),
          },
        };
      }
      if (preset === 'vectors') {
        return {
          ...prev,
          includedLayers: {
            waypoints: true,
            tracks: true,
            polygons: true,
            drawings: false,
            imageOverlays: false,
            spatialOverlay: false,
          },
        };
      }
      return {
        ...prev,
        includedLayers: {
          waypoints: false,
          tracks: false,
          polygons: false,
          drawings: false,
          imageOverlays: false,
          spatialOverlay: false,
        },
      };
    });
  };

  const moveLayerOrder = (key: LegendLayerKey, direction: -1 | 1) => {
    setDraft((prev) => {
      const order = [...prev.layerOrder];
      const idx = order.indexOf(key);
      if (idx === -1) return prev;
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= order.length) return prev;
      const [moved] = order.splice(idx, 1);
      order.splice(targetIdx, 0, moved);
      return { ...prev, layerOrder: order };
    });
  };

  const toggleFeatureId = (target: 'polygon' | 'track', id: string) => {
    setDraft((prev) => {
      if (target === 'polygon') {
        const allIds = visiblePolys.map((p) => p.id);
        const current = prev.selectedPolygonIds ?? allIds;
        const exists = current.includes(id);
        const next = exists ? current.filter((x) => x !== id) : [...current, id];
        return {
          ...prev,
          selectedPolygonIds: next.length === allIds.length ? null : next,
        };
      }
      const allIds = visibleTracks.map((t) => t.id);
      const current = prev.selectedTrackIds ?? allIds;
      const exists = current.includes(id);
      const next = exists ? current.filter((x) => x !== id) : [...current, id];
      return {
        ...prev,
        selectedTrackIds: next.length === allIds.length ? null : next,
      };
    });
  };

  const includedOrderedLayers = draft.layerOrder.filter((k) => {
    if (!draft.includedLayers[k]) return false;
    const info = layerStatusInfo[k];
    return info.mapVisible && info.count > 0;
  });

  return (
    <div
      className="fixed inset-0 z-[2100] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Legend Wizard"
    >
      <div className="w-full max-w-2xl max-h-[88dvh] bg-[#0E131D] border border-slate-700 rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <header className="px-4 py-3 bg-[#111722] border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded bg-purple-500/15 border border-purple-400/35 flex items-center justify-center shrink-0">
              <Wand2 className="w-4 h-4 text-purple-300" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm font-bold text-slate-100 truncate">
                Dynamic Legend Wizard
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                Choose layers, order, and labels for your layout legend
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Legend Wizard"
            className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Stepper Bar */}
        <div className="px-4 py-2 bg-[#0B0E17] border-b border-slate-800 grid grid-cols-3 gap-2 shrink-0">
          {(
            [
              { num: 1, title: '01. Select Layers' },
              { num: 2, title: '02. Order & Items' },
              { num: 3, title: '03. Style & Preview' },
            ] as { num: WizardStep; title: string }[]
          ).map((s) => {
            const active = step === s.num;
            const completed = step > s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => setStep(s.num)}
                className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-500/20 border border-sky-400/60 text-sky-200'
                    : completed
                      ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/15'
                      : 'bg-[#111722] border border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {completed && <Check className="w-3 h-3 shrink-0" />}
                <span>{s.title}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {step === 1 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-300">
                  <span className="font-semibold text-slate-100">Active Map Layers</span>
                  <span className="mx-1.5 text-slate-600">·</span>
                  <span className="font-mono-tabular text-slate-400">
                    {includedCount} of {activeLegendLayerKeys.length} active selected
                  </span>
                </div>
                <div className="flex items-center flex-wrap gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setShowInactiveLayers((v) => !v)}
                    className={`px-2 py-1 rounded border whitespace-nowrap cursor-pointer ${
                      showInactiveLayers
                        ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                        : 'bg-[#111722] border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {showInactiveLayers ? 'Active Only' : 'Show Inactive'}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('all')}
                    className="px-2 py-1 rounded bg-[#111722] border border-slate-700 text-slate-200 hover:border-sky-400 whitespace-nowrap cursor-pointer"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('match_map')}
                    className="px-2 py-1 rounded bg-[#111722] border border-slate-700 text-sky-300 hover:border-sky-400 whitespace-nowrap cursor-pointer"
                  >
                    Match Map
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('none')}
                    className="px-2 py-1 rounded bg-[#111722] border border-slate-700 text-slate-400 hover:text-slate-200 whitespace-nowrap cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>

              {step1LayerKeys.length === 0 ? (
                <div className="p-4 text-center border border-slate-800 rounded bg-[#0B0E17] text-xs text-slate-400">
                  No active layers on the map yet. Add waypoints, lines, polygons, drawings, or image overlays on the map and they will appear here automatically.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80 border border-slate-800 rounded bg-[#0B0E17]">
                  {step1LayerKeys.map((key) => {
                    const meta = LAYER_META[key];
                    const info = layerStatusInfo[key];
                    const checked = draft.includedLayers[key];
                    return (
                      <label
                        key={key}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-slate-800/40 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleLayer(key)}
                            className="accent-sky-500 w-4 h-4 shrink-0"
                          />
                          <LayerPreviewGlyph layerKey={key} dataset={dataset} />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-100 truncate">
                              {meta.name}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {meta.description}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0 text-[11px] font-mono-tabular">
                          <span
                            className={info.count > 0 ? 'text-slate-200' : 'text-slate-500'}
                          >
                            {info.count} {info.unitWord}
                          </span>
                          <span className="mx-1.5 text-slate-600">·</span>
                          <span
                            className={
                              info.mapVisible ? 'text-emerald-400' : 'text-amber-400'
                            }
                          >
                            {info.mapVisible ? 'Active' : 'Hidden'}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}

              <label className="flex items-start justify-between gap-3 px-3 py-2.5 rounded bg-[#111722] border border-slate-800 cursor-pointer">
                <div>
                  <div className="text-xs font-medium text-slate-100">
                    Automatically hide layers turned off on the map
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    When enabled, unchecked layers in the Layers tab are omitted from the legend even if checked above.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={draft.onlyIncludeVisibleMapLayers}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      onlyIncludeVisibleMapLayers: e.target.checked,
                    }))
                  }
                  className="accent-sky-500 w-4 h-4 mt-0.5 shrink-0"
                />
              </label>
            </>
          )}

          {step === 2 && (
            <>
              {includedOrderedLayers.length === 0 ? (
                <div className="p-6 text-center border border-slate-800 rounded bg-[#0B0E17] space-y-3">
                  <p className="text-xs text-slate-300">
                    No layers are currently selected for the legend.
                  </p>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer"
                  >
                    Select Layers in Step 1
                  </button>
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-200">
                      Legend Layer Order &amp; Custom Labels
                    </div>
                    <div className="divide-y divide-slate-800/80 border border-slate-800 rounded bg-[#0B0E17]">
                      {includedOrderedLayers.map((key, idx) => {
                        const info = layerStatusInfo[key];
                        return (
                          <div
                            key={key}
                            className="flex items-center gap-2.5 px-3 py-2"
                          >
                            <span className="w-5 text-[11px] font-mono-tabular text-slate-500 shrink-0">
                              {idx + 1}.
                            </span>
                            <LayerPreviewGlyph layerKey={key} dataset={dataset} />
                            <input
                              type="text"
                              value={draft.layerLabels[key] ?? LAYER_META[key].name}
                              onChange={(e) =>
                                setDraft((prev) => ({
                                  ...prev,
                                  layerLabels: {
                                    ...prev.layerLabels,
                                    [key]: e.target.value,
                                  },
                                }))
                              }
                              aria-label={`${LAYER_META[key].name} Legend Label`}
                              className="flex-1 min-w-0 px-2 py-1 rounded bg-[#111722] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                            />
                            <span className="text-[11px] font-mono-tabular text-slate-400 shrink-0 hidden sm:inline">
                              {info.count} {info.unitWord}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveLayerOrder(key, -1)}
                                title="Move Up"
                                className="p-1 rounded border border-slate-700 bg-[#111722] text-slate-300 hover:border-sky-400 disabled:opacity-35 cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === includedOrderedLayers.length - 1}
                                onClick={() => moveLayerOrder(key, 1)}
                                title="Move Down"
                                className="p-1 rounded border border-slate-700 bg-[#111722] text-slate-300 hover:border-sky-400 disabled:opacity-35 cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Specific Feature Filters for Polygons & Tracks when in single/individual mode */}
                  {draft.includedLayers.polygons &&
                    visiblePolys.length > 0 &&
                    (!dataset.polygonSymbology || dataset.polygonSymbology.mode === 'single') && (
                      <div className="p-3 rounded bg-[#0B0E17] border border-slate-800 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-200">
                            Specific Polygons in Legend (
                            {draft.selectedPolygonIds === null
                              ? `All ${visiblePolys.length}`
                              : `${draft.selectedPolygonIds.length}/${visiblePolys.length}`}
                            )
                          </span>
                          <div className="flex items-center gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={() =>
                                setDraft((prev) => ({ ...prev, selectedPolygonIds: null }))
                              }
                              className="text-sky-400 hover:underline cursor-pointer"
                            >
                              All
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDraft((prev) => ({ ...prev, selectedPolygonIds: [] }))
                              }
                              className="text-slate-400 hover:underline cursor-pointer"
                            >
                              None
                            </button>
                          </div>
                        </div>
                        <div className="max-h-28 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1 pr-1">
                          {visiblePolys.map((poly) => {
                            const checked =
                              draft.selectedPolygonIds === null ||
                              draft.selectedPolygonIds.includes(poly.id);
                            return (
                              <label
                                key={poly.id}
                                className="flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-800/50 text-xs text-slate-200 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleFeatureId('polygon', poly.id)}
                                  className="accent-sky-500 w-3.5 h-3.5 shrink-0"
                                />
                                <span
                                  className="w-3 h-3 rounded-xs border shrink-0"
                                  style={{
                                    backgroundColor: poly.fillColor,
                                    borderColor: poly.strokeColor,
                                  }}
                                />
                                <span className="truncate">{poly.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {draft.includedLayers.tracks &&
                    visibleTracks.length > 0 &&
                    (!dataset.trackSymbology || dataset.trackSymbology.mode === 'single') && (
                      <div className="p-3 rounded bg-[#0B0E17] border border-slate-800 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-200">
                            Specific Lines / Tracks in Legend (
                            {draft.selectedTrackIds === null
                              ? `All ${visibleTracks.length}`
                              : `${draft.selectedTrackIds.length}/${visibleTracks.length}`}
                            )
                          </span>
                          <div className="flex items-center gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={() =>
                                setDraft((prev) => ({ ...prev, selectedTrackIds: null }))
                              }
                              className="text-sky-400 hover:underline cursor-pointer"
                            >
                              All
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDraft((prev) => ({ ...prev, selectedTrackIds: [] }))
                              }
                              className="text-slate-400 hover:underline cursor-pointer"
                            >
                              None
                            </button>
                          </div>
                        </div>
                        <div className="max-h-28 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1 pr-1">
                          {visibleTracks.map((trk) => {
                            const checked =
                              draft.selectedTrackIds === null ||
                              draft.selectedTrackIds.includes(trk.id);
                            const trkStyle = resolveTrackStyleFromRule(trk, dataset.trackSymbology);
                            return (
                              <label
                                key={trk.id}
                                className="flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-800/50 text-xs text-slate-200 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleFeatureId('track', trk.id)}
                                  className="accent-sky-500 w-3.5 h-3.5 shrink-0"
                                />
                                <svg width="18" height="8" viewBox="0 0 18 8" className="shrink-0">
                                  <line
                                    x1="1"
                                    y1="4"
                                    x2="17"
                                    y2="4"
                                    stroke={trkStyle.color}
                                    strokeWidth="2.2"
                                    strokeDasharray={getSvgDashArray(trkStyle.lineStyle, 2)}
                                    strokeLinecap={
                                      isRoundCapLineStyle(trkStyle.lineStyle) ? 'round' : 'butt'
                                    }
                                  />
                                </svg>
                                <span className="truncate">{trk.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                </>
              )}
            </>
          )}

          {step === 3 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Settings */}
              <div className="space-y-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-200">Legend Heading</span>
                  <input
                    type="text"
                    value={draft.title}
                    onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="LEGEND"
                    className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#0B0E17] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-[#0B0E17] border border-slate-800 text-xs text-slate-200 cursor-pointer">
                  <span>Show feature counts (e.g. Waypoints (12))</span>
                  <input
                    type="checkbox"
                    checked={draft.showFeatureCounts}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, showFeatureCounts: e.target.checked }))
                    }
                    className="accent-sky-500 w-4 h-4 shrink-0"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-200">
                    Max Entries per Layer Group
                  </span>
                  <select
                    value={draft.maxItemsPerGroup}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        maxItemsPerGroup: Number(e.target.value) || 12,
                      }))
                    }
                    className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#0B0E17] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                  >
                    <option value={4}>Up to 4 entries</option>
                    <option value={8}>Up to 8 entries</option>
                    <option value={12}>Up to 12 entries (Default)</option>
                    <option value={20}>Up to 20 entries</option>
                    <option value={50}>Show all entries</option>
                  </select>
                </label>

                <button
                  type="button"
                  onClick={() => setDraft(createDefaultLegendConfig())}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-700 bg-[#111722] hover:bg-slate-800 text-xs text-slate-300 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Legend Defaults</span>
                </button>
              </div>

              {/* Live Legend Box Preview */}
              <div className="p-3.5 rounded border border-slate-700 bg-[#07090E] space-y-2.5">
                <div className="text-xs font-bold text-slate-100 tracking-wide pb-1.5 border-b border-slate-800">
                  {draft.title.trim() || 'LEGEND'}
                </div>

                {includedOrderedLayers.length === 0 ? (
                  <p className="text-[11px] text-slate-500 py-4 text-center">
                    No active layers selected for legend
                  </p>
                ) : (
                  <div className="space-y-2 text-xs text-slate-300">
                    {includedOrderedLayers.map((key) => {
                      const info = layerStatusInfo[key];
                      if (!info.mapVisible || info.count === 0) return null;

                      if (key === 'waypoints') {
                        const wpSym = dataset.waypointSymbology;
                        if (
                          wpSym &&
                          wpSym.mode !== 'single' &&
                          (wpSym.categories.length > 0 || wpSym.graduatedClasses.length > 0)
                        ) {
                          const items =
                            wpSym.mode === 'categorized'
                              ? wpSym.categories
                              : wpSym.graduatedClasses;
                          const shown = items.slice(0, draft.maxItemsPerGroup);
                          return (
                            <div key={key} className="space-y-1">
                              <div className="text-[11px] font-semibold text-slate-200">
                                {draft.layerLabels.waypoints || 'Waypoints'} (
                                {wpSym.mode === 'graduated' ? 'Graduated' : 'Categories'})
                              </div>
                              <div
                                className={
                                  shown.length > 2
                                    ? 'grid grid-cols-2 gap-x-2.5 gap-y-1'
                                    : 'space-y-1'
                                }
                              >
                                {shown.map((c, i) => (
                                  <div key={i} className="flex items-center gap-1.5 min-w-0 text-[11px]">
                                    <svg width="14" height="12" viewBox="0 0 14 12" className="shrink-0">
                                      <circle
                                        cx="7"
                                        cy="6"
                                        r="4"
                                        fill={c.color}
                                        stroke="#FFFFFF"
                                        strokeWidth="1.1"
                                      />
                                    </svg>
                                    <span className="truncate">{c.label}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        }

                        if (dataset.waypoints.length === 1) {
                          const wp = dataset.waypoints[0];
                          const wpLabel = wp.code
                            ? `${wp.code}${wp.name ? ` · ${wp.name}` : ''}`
                            : wp.name || (draft.layerLabels.waypoints || 'Waypoints');
                          return (
                            <div key={key} className="flex items-center gap-2.5 text-[11px]">
                              <LayerPreviewGlyph layerKey={key} dataset={dataset} />
                              <span className="truncate">{wpLabel}</span>
                            </div>
                          );
                        }

                        const shownWps = dataset.waypoints.slice(0, draft.maxItemsPerGroup);
                        return (
                          <div key={key} className="space-y-1">
                            <div className="text-[11px] font-semibold text-slate-200">
                              {draft.layerLabels.waypoints || 'Waypoints'}
                              {draft.showFeatureCounts ? ` (${info.count})` : ''}
                            </div>
                            <div
                              className={
                                shownWps.length > 2
                                  ? 'grid grid-cols-2 gap-x-2.5 gap-y-1'
                                  : 'space-y-1'
                              }
                            >
                              {shownWps.map((wp) => {
                                const wpColor = resolveWaypointStyleFromRule(wp, wpSym).color;
                                const wpLabel = wp.code
                                  ? wp.name && wp.name !== wp.code
                                    ? `${wp.code} · ${wp.name}`
                                    : wp.code
                                  : wp.name || 'Waypoint';
                                return (
                                  <div key={wp.id} className="flex items-center gap-1.5 min-w-0 text-[11px]">
                                    <svg width="14" height="12" viewBox="0 0 14 12" className="shrink-0">
                                      <circle
                                        cx="7"
                                        cy="6"
                                        r="3.8"
                                        fill={wpColor}
                                        stroke="#FFFFFF"
                                        strokeWidth="1.1"
                                      />
                                    </svg>
                                    <span className="truncate">{wpLabel}</span>
                                  </div>
                                );
                              })}
                            </div>
                            {dataset.waypoints.length > shownWps.length && (
                              <div className="text-[10px] text-slate-400">
                                + {dataset.waypoints.length - shownWps.length} more waypoints
                              </div>
                            )}
                          </div>
                        );
                      }

                      if (key === 'tracks') {
                        const filtered =
                          draft.selectedTrackIds === null
                            ? visibleTracks
                            : visibleTracks.filter((t) => draft.selectedTrackIds?.includes(t.id));
                        if (filtered.length === 0) return null;
                        const trkSym = dataset.trackSymbology;
                        if (
                          trkSym &&
                          trkSym.mode !== 'single' &&
                          (trkSym.categories.length > 0 || trkSym.graduatedClasses.length > 0)
                        ) {
                          const items =
                            trkSym.mode === 'categorized'
                              ? trkSym.categories
                              : trkSym.graduatedClasses;
                          const shown = items.slice(0, draft.maxItemsPerGroup);
                          return (
                            <div key={key} className="space-y-1">
                              <div className="text-[11px] font-semibold text-slate-200">
                                {draft.layerLabels.tracks || 'Lines'} (
                                {trkSym.mode === 'graduated' ? 'Graduated' : 'Categories'})
                              </div>
                              <div
                                className={
                                  shown.length > 2
                                    ? 'grid grid-cols-2 gap-x-2.5 gap-y-1'
                                    : 'space-y-1'
                                }
                              >
                                {shown.map((c, i) => {
                                  const ls = c.lineStyle ?? trkSym.lineStyle ?? 'solid';
                                  return (
                                    <div key={i} className="flex items-center gap-1.5 min-w-0 text-[11px]">
                                      <svg width="18" height="8" viewBox="0 0 18 8" className="shrink-0">
                                        <line
                                          x1="1"
                                          y1="4"
                                          x2="17"
                                          y2="4"
                                          stroke={c.color}
                                          strokeWidth="2.2"
                                          strokeDasharray={getSvgDashArray(ls, 2)}
                                          strokeLinecap={isRoundCapLineStyle(ls) ? 'round' : 'butt'}
                                        />
                                      </svg>
                                      <span className="truncate">{c.label}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        }
                        const shown = filtered.slice(0, draft.maxItemsPerGroup);
                        return (
                          <div key={key} className="space-y-1">
                            {filtered.length > 2 && (
                              <div className="text-[11px] font-semibold text-slate-200">
                                {draft.layerLabels.tracks || 'Lines'}
                                {draft.showFeatureCounts ? ` (${filtered.length})` : ''}
                              </div>
                            )}
                            <div
                              className={
                                shown.length > 2
                                  ? 'grid grid-cols-2 gap-x-2.5 gap-y-1'
                                  : 'space-y-1'
                              }
                            >
                              {shown.map((t) => {
                                const st = resolveTrackStyleFromRule(t, trkSym);
                                return (
                                  <div key={t.id} className="flex items-center gap-1.5 min-w-0 text-[11px]">
                                    <svg width="18" height="8" viewBox="0 0 18 8" className="shrink-0">
                                      <line
                                        x1="1"
                                        y1="4"
                                        x2="17"
                                        y2="4"
                                        stroke={st.color}
                                        strokeWidth="2.2"
                                        strokeDasharray={getSvgDashArray(st.lineStyle, 2)}
                                        strokeLinecap={
                                          isRoundCapLineStyle(st.lineStyle) ? 'round' : 'butt'
                                        }
                                      />
                                    </svg>
                                    <span className="truncate">{t.name}</span>
                                  </div>
                                );
                              })}
                            </div>
                            {filtered.length > shown.length && (
                              <div className="text-[10px] text-slate-400">
                                + {filtered.length - shown.length} more lines
                              </div>
                            )}
                          </div>
                        );
                      }

                      if (key === 'polygons') {
                        const filtered =
                          draft.selectedPolygonIds === null
                            ? visiblePolys
                            : visiblePolys.filter((p) => draft.selectedPolygonIds?.includes(p.id));
                        if (filtered.length === 0) return null;
                        const polySym = dataset.polygonSymbology;
                        if (
                          polySym &&
                          polySym.mode !== 'single' &&
                          (polySym.categories.length > 0 || polySym.graduatedClasses.length > 0)
                        ) {
                          const items =
                            polySym.mode === 'categorized'
                              ? polySym.categories
                              : polySym.graduatedClasses;
                          const shown = items.slice(0, draft.maxItemsPerGroup);
                          return (
                            <div key={key} className="space-y-1">
                              <div className="text-[11px] font-semibold text-slate-200">
                                {draft.layerLabels.polygons || 'Polygons'} (
                                {polySym.mode === 'graduated' ? 'Graduated' : 'Categories'})
                              </div>
                              <div
                                className={
                                  shown.length > 2
                                    ? 'grid grid-cols-2 gap-x-2.5 gap-y-1'
                                    : 'space-y-1'
                                }
                              >
                                {shown.map((c, i) => (
                                  <div key={i} className="flex items-center gap-1.5 min-w-0 text-[11px]">
                                    <span
                                      className="w-3.5 h-2.5 rounded-xs border border-white/40 shrink-0"
                                      style={{ backgroundColor: c.color }}
                                    />
                                    <span className="truncate">{c.label}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        }
                        const shown = filtered.slice(0, draft.maxItemsPerGroup);
                        return (
                          <div key={key} className="space-y-1">
                            {filtered.length > 2 && (
                              <div className="text-[11px] font-semibold text-slate-200">
                                {draft.layerLabels.polygons || 'Polygons'}
                                {draft.showFeatureCounts ? ` (${filtered.length})` : ''}
                              </div>
                            )}
                            <div
                              className={
                                shown.length > 2
                                  ? 'grid grid-cols-2 gap-x-2.5 gap-y-1'
                                  : 'space-y-1'
                              }
                            >
                              {shown.map((p) => (
                                <div key={p.id} className="flex items-center gap-1.5 min-w-0 text-[11px]">
                                  <span
                                    className="w-3.5 h-2.5 rounded-xs border shrink-0"
                                    style={{
                                      backgroundColor: p.fillColor,
                                      borderColor: p.strokeColor,
                                    }}
                                  />
                                  <span className="truncate">{p.name}</span>
                                </div>
                              ))}
                            </div>
                            {filtered.length > shown.length && (
                              <div className="text-[10px] text-slate-400">
                                + {filtered.length - shown.length} more polygons
                              </div>
                            )}
                          </div>
                        );
                      }

                      if (key === 'drawings' || key === 'imageOverlays') {
                        return (
                          <div key={key} className="flex items-center gap-2.5">
                            <LayerPreviewGlyph layerKey={key} dataset={dataset} />
                            <span className="truncate">
                              {draft.layerLabels[key] || LAYER_META[key].name}
                              {draft.showFeatureCounts && info.count > 0 ? ` (${info.count})` : ''}
                            </span>
                          </div>
                        );
                      }

                      if (key === 'spatialOverlay' && dataset.spatialOverlay) {
                        const sp = dataset.spatialOverlay;
                        const label =
                          draft.layerLabels.spatialOverlay &&
                          draft.layerLabels.spatialOverlay !== 'Spatial Analysis Surface'
                            ? draft.layerLabels.spatialOverlay
                            : sp.title;
                        return (
                          <div key={key} className="space-y-1">
                            <div className="text-[11px] font-semibold text-slate-200 truncate">
                              {label}
                            </div>
                            <LayerPreviewGlyph layerKey={key} dataset={dataset} />
                            <div className="text-[10px] font-mono-tabular text-slate-400">
                              {sp.minValue.toFixed(1)} .. {sp.maxValue.toFixed(1)} {sp.unitLabel}
                            </div>
                          </div>
                        );
                      }

                      return null;
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="px-4 py-3 bg-[#111722] border-t border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => (step === 1 ? onClose() : setStep((s) => (s - 1) as WizardStep))}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 whitespace-nowrap cursor-pointer"
          >
            {step > 1 && <ChevronLeft className="w-3.5 h-3.5" />}
            <span>{step === 1 ? 'Cancel' : 'Back'}</span>
          </button>

          <div className="flex items-center gap-2">
            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s + 1) as WizardStep)}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                <span>Next Step</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onApply(draft);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Apply Legend</span>
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
};
