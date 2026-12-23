import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Check,
  HelpCircle,
  Layers,
  Loader2,
  MapPin,
  Palette,
  Pentagon,
  RotateCcw,
  Route,
  Save,
  Sparkles,
  Tags,
  X,
} from 'lucide-react';
import {
  WAYPOINT_SYMBOLS,
  type CustomAttributeField,
  type LineDashStyle,
  type SurveyPolygon,
  type SurveyTrack,
  type Waypoint,
  type WaypointSymbol,
} from '../types/gis';
import {
  buildCategoryClasses,
  buildGraduatedClasses,
  createDefaultSymbologyRule,
  getSvgDashArray,
  getSymbologyFieldOptions,
  isRoundCapLineStyle,
  LINE_STYLE_OPTIONS,
  rampGradientCss,
  resolvePolygonColorFromRule,
  resolveTrackStyleFromRule,
  resolveWaypointStyleFromRule,
  SYMBOLOGY_RAMPS,
  type GraduatedMethod,
  type LayerSymbologyRule,
  type PolygonStrokeMode,
  type SymbologyLayerTarget,
  type SymbologyMode,
} from '../utils/layerSymbology';
import { WaypointSymbolIcon } from './WaypointSymbolIcon';

const LinePatternSwatch: React.FC<{
  color: string;
  lineStyle?: LineDashStyle;
  strokeWidth?: number;
  width?: number;
  height?: number;
}> = ({ color, lineStyle = 'solid', strokeWidth = 2.5, width = 36, height = 10 }) => {
  const clampedW = Math.max(1.5, Math.min(4.5, strokeWidth * 0.7));
  const dash = getSvgDashArray(lineStyle, clampedW);
  const round = isRoundCapLineStyle(lineStyle);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0">
      <line
        x1={2}
        y1={height / 2}
        x2={width - 2}
        y2={height / 2}
        stroke={color}
        strokeWidth={clampedW}
        strokeDasharray={dash}
        strokeLinecap={round ? 'round' : 'butt'}
      />
    </svg>
  );
};

interface LayerSymbologyModalProps {
  open: boolean;
  onClose: () => void;
  initialLayer: SymbologyLayerTarget;
  initialMode?: SymbologyMode;
  initialFeatureId?: string | null;
  polygons: SurveyPolygon[];
  tracks: SurveyTrack[];
  waypoints: Waypoint[];
  polygonSchema: CustomAttributeField[];
  trackSchema: CustomAttributeField[];
  waypointSchema: CustomAttributeField[];
  polygonRule: LayerSymbologyRule | null;
  trackRule: LayerSymbologyRule | null;
  waypointRule: LayerSymbologyRule | null;
  onApplyRule: (layer: SymbologyLayerTarget, rule: LayerSymbologyRule | null) => void;
  onPersistColorsToLayer?: (
    layer: SymbologyLayerTarget,
    rule: LayerSymbologyRule
  ) => Promise<void>;
  onQuickUpdatePolygon?: (
    id: string,
    updates: Partial<Pick<SurveyPolygon, 'strokeColor' | 'fillColor' | 'fillOpacity'>>
  ) => Promise<void>;
  onQuickUpdateTrack?: (
    id: string,
    updates: Partial<Pick<SurveyTrack, 'color' | 'lineStyle'>>
  ) => Promise<void>;
  onQuickUpdateWaypoint?: (
    id: string,
    updates: Partial<Pick<Waypoint, 'symbol'>>
  ) => Promise<void>;
  onOpenHelp?: () => void;
}

export const LayerSymbologyModal: React.FC<LayerSymbologyModalProps> = ({
  open,
  onClose,
  initialLayer,
  initialMode,
  initialFeatureId = null,
  polygons,
  tracks,
  waypoints,
  polygonSchema,
  trackSchema,
  waypointSchema,
  polygonRule,
  trackRule,
  waypointRule,
  onApplyRule,
  onPersistColorsToLayer,
  onQuickUpdatePolygon,
  onQuickUpdateTrack,
  onQuickUpdateWaypoint,
  onOpenHelp,
}) => {
  const [layer, setLayer] = useState<SymbologyLayerTarget>(initialLayer);
  const [focusedFeatureId, setFocusedFeatureId] = useState<string | null>(initialFeatureId);
  const [draft, setDraft] = useState<LayerSymbologyRule>(() =>
    createDefaultSymbologyRule(initialLayer, initialMode ?? 'categorized')
  );
  const [persisting, setPersisting] = useState(false);
  const [persistMessage, setPersistMessage] = useState<string | null>(null);

  const schemaFields =
    layer === 'polygon' ? polygonSchema : layer === 'track' ? trackSchema : waypointSchema;
  const fieldOptions = useMemo(
    () => getSymbologyFieldOptions(layer, polygons, tracks, schemaFields, waypoints),
    [layer, polygons, tracks, schemaFields, waypoints]
  );

  const numericFields = useMemo(
    () => fieldOptions.filter((f) => f.valueType === 'number'),
    [fieldOptions]
  );

  // Sync draft when modal opens or switches target layer
  const loadLayerDraft = (
    targetLayer: SymbologyLayerTarget,
    forcedMode?: SymbologyMode
  ) => {
    const existing =
      targetLayer === 'polygon'
        ? polygonRule
        : targetLayer === 'track'
          ? trackRule
          : waypointRule;
    const targetSchema =
      targetLayer === 'polygon'
        ? polygonSchema
        : targetLayer === 'track'
          ? trackSchema
          : waypointSchema;
    const opts = getSymbologyFieldOptions(
      targetLayer,
      polygons,
      tracks,
      targetSchema,
      waypoints
    );
    const numOpts = opts.filter((o) => o.valueType === 'number');
    const customFirstText = opts.find((o) => o.id.startsWith('attr:') && o.validCount > 0);
    const customFirstNum = numOpts.find((o) => o.id.startsWith('attr:') && o.validCount > 0);

    let next: LayerSymbologyRule;
    if (existing && (!forcedMode || existing.mode === forcedMode)) {
      next = {
        ...createDefaultSymbologyRule(targetLayer, existing.mode),
        ...existing,
        lineStyle: existing.lineStyle ?? 'solid',
        markerSize: existing.markerSize ?? 26,
        featureColorOverrides: existing.featureColorOverrides
          ? { ...existing.featureColorOverrides }
          : undefined,
        featureLineStyles: existing.featureLineStyles
          ? { ...existing.featureLineStyles }
          : undefined,
        categories: [...existing.categories],
        graduatedClasses: [...existing.graduatedClasses],
      };
    } else {
      const modeToUse = forcedMode ?? existing?.mode ?? 'categorized';
      next = createDefaultSymbologyRule(targetLayer, modeToUse);
      if (modeToUse === 'graduated') {
        next.fieldId =
          customFirstNum?.id ??
          numOpts[0]?.id ??
          (targetLayer === 'polygon'
            ? 'areaHa'
            : targetLayer === 'track'
              ? 'distanceMeters'
              : 'elevation');
        next.rampId = targetLayer === 'polygon' ? 'greens' : 'thermal';
      } else if (modeToUse === 'categorized') {
        next.fieldId =
          customFirstText?.id ??
          (targetLayer === 'waypoint'
            ? 'symbol'
            : opts.find((o) => o.validCount > 0)?.id ?? 'name');
        next.rampId = 'categorical_vivid';
      }
    }

    if (next.mode === 'categorized' && next.categories.length === 0) {
      next.categories = buildCategoryClasses(
        targetLayer,
        next.fieldId,
        next.rampId,
        next.invertRamp,
        polygons,
        tracks,
        waypoints
      );
    } else if (next.mode === 'graduated' && next.graduatedClasses.length === 0) {
      const safeNumId =
        numOpts.some((n) => n.id === next.fieldId)
          ? next.fieldId
          : numOpts[0]?.id ?? next.fieldId;
      next.fieldId = safeNumId;
      next.graduatedClasses = buildGraduatedClasses(
        targetLayer,
        safeNumId,
        next.graduatedMethod,
        next.classCount,
        next.rampId,
        next.invertRamp,
        polygons,
        tracks,
        waypoints
      );
    }

    setPersistMessage(null);
    setDraft(next);
  };

  useEffect(() => {
    if (!open) return;
    setLayer(initialLayer);
    setFocusedFeatureId(initialFeatureId ?? null);
    const existingRule =
      initialLayer === 'polygon'
        ? polygonRule
        : initialLayer === 'track'
          ? trackRule
          : waypointRule;
    const derivedMode =
      initialMode ?? (initialFeatureId && !existingRule ? 'single' : undefined);
    loadLayerDraft(initialLayer, derivedMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialLayer, initialMode, initialFeatureId]);

  if (!open) return null;

  const rebuildClasses = (nextRule: LayerSymbologyRule): LayerSymbologyRule => {
    if (nextRule.mode === 'categorized') {
      return {
        ...nextRule,
        categories: buildCategoryClasses(
          nextRule.layer,
          nextRule.fieldId,
          nextRule.rampId,
          nextRule.invertRamp,
          polygons,
          tracks,
          waypoints
        ),
      };
    }
    if (nextRule.mode === 'graduated') {
      const validNumId = numericFields.some((n) => n.id === nextRule.fieldId)
        ? nextRule.fieldId
        : numericFields[0]?.id ?? nextRule.fieldId;
      return {
        ...nextRule,
        fieldId: validNumId,
        graduatedClasses: buildGraduatedClasses(
          nextRule.layer,
          validNumId,
          nextRule.graduatedMethod,
          nextRule.classCount,
          nextRule.rampId,
          nextRule.invertRamp,
          polygons,
          tracks,
          waypoints
        ),
      };
    }
    return nextRule;
  };

  const handleModeChange = (nextMode: SymbologyMode) => {
    let nextField = draft.fieldId;
    let nextRamp = draft.rampId;
    if (nextMode === 'graduated') {
      if (!numericFields.some((n) => n.id === nextField)) {
        nextField =
          numericFields.find((n) => n.id.startsWith('attr:') && n.validCount > 0)?.id ??
          numericFields[0]?.id ??
          (layer === 'polygon'
            ? 'areaHa'
            : layer === 'track'
              ? 'distanceMeters'
              : 'elevation');
      }
      if (nextRamp === 'categorical_vivid') {
        nextRamp = layer === 'polygon' ? 'greens' : 'thermal';
      }
    } else if (nextMode === 'categorized') {
      if (nextRamp === 'greens' && layer !== 'polygon') {
        nextRamp = 'categorical_vivid';
      }
    }
    setDraft(
      rebuildClasses({
        ...draft,
        mode: nextMode,
        fieldId: nextField,
        rampId: nextRamp,
      })
    );
  };

  const updateAndRebuild = (patch: Partial<LayerSymbologyRule>) => {
    setDraft((prev) => rebuildClasses({ ...prev, ...patch }));
  };

  const handleSwitchLayer = (nextLayer: SymbologyLayerTarget) => {
    setLayer(nextLayer);
    setFocusedFeatureId(null);
    loadLayerDraft(nextLayer);
  };

  const handleApply = () => {
    const hasFeatureColorOverrides =
      Boolean(draft.featureColorOverrides) &&
      Object.keys(draft.featureColorOverrides ?? {}).length > 0;
    const hasFeatureLineStyles =
      Boolean(draft.featureLineStyles) &&
      Object.keys(draft.featureLineStyles ?? {}).length > 0;
    const isPlainDefault =
      draft.mode === 'single' &&
      (layer === 'polygon'
        ? true
        : layer === 'track'
          ? (draft.lineStyle ?? 'solid') === 'solid' &&
            draft.lineWidth === 4 &&
            draft.strokeMode !== 'custom' &&
            !hasFeatureLineStyles
          : (draft.markerSize ?? 26) === 26 &&
            draft.strokeMode !== 'custom' &&
            !hasFeatureColorOverrides);
    onApplyRule(layer, isPlainDefault ? null : draft);
    onClose();
  };

  const handleReset = () => {
    const resetRule = createDefaultSymbologyRule(layer, 'single');
    setDraft(resetRule);
    onApplyRule(layer, null);
    setPersistMessage(
      layer === 'waypoint'
        ? 'Reset waypoints to default red marker color and 26 px size.'
        : 'Reset to individual feature default colors and solid lines.'
    );
  };

  const handlePersistToFeatures = async () => {
    if (!onPersistColorsToLayer || draft.mode === 'single') return;
    setPersisting(true);
    setPersistMessage(null);
    try {
      await onPersistColorsToLayer(layer, draft);
      onApplyRule(layer, draft);
      setPersistMessage(
        layer === 'waypoint'
          ? 'Saved waypoint symbols & color rule.'
          : `Saved ${layer === 'polygon' ? 'polygon' : 'line'} colors permanently to feature records.`
      );
    } finally {
      setPersisting(false);
    }
  };

  const recordCount =
    layer === 'polygon' ? polygons.length : layer === 'track' ? tracks.length : waypoints.length;
  const selectableFields = draft.mode === 'graduated' ? numericFields : fieldOptions;

  const focusedPolygon =
    layer === 'polygon' && focusedFeatureId
      ? polygons.find((p) => p.id === focusedFeatureId) ?? null
      : null;
  const focusedTrack =
    layer === 'track' && focusedFeatureId
      ? tracks.find((t) => t.id === focusedFeatureId) ?? null
      : null;
  const focusedWaypoint =
    layer === 'waypoint' && focusedFeatureId
      ? waypoints.find((w) => w.id === focusedFeatureId) ?? null
      : null;

  return (
    <div
      className="fixed inset-0 z-[2000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Layer Properties Symbology"
    >
      <div className="w-full max-w-[920px] max-h-[92dvh] bg-[#0B0E17] border border-slate-700/80 rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <header className="px-4 py-3 bg-[#111722] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
              <Palette className="w-4 h-4 text-amber-400" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-100 truncate">
                Layer Properties · Symbology
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Categorized shades, graduated ramps & feature styles across Polygons, Lines, and Waypoints
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Layer Target Switcher */}
            <div className="inline-flex p-0.5 rounded bg-[#07090E] border border-slate-800">
              <button
                type="button"
                onClick={() => handleSwitchLayer('polygon')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  layer === 'polygon'
                    ? 'bg-emerald-600/25 text-emerald-200 border border-emerald-500/45'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Pentagon className="w-3.5 h-3.5" />
                <span>Polygons ({polygons.length})</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchLayer('track')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  layer === 'track'
                    ? 'bg-orange-600/25 text-orange-200 border border-orange-500/45'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Route className="w-3.5 h-3.5" />
                <span>Lines ({tracks.length})</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchLayer('waypoint')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  layer === 'waypoint'
                    ? 'bg-rose-600/25 text-rose-200 border border-rose-500/45'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Waypoints ({waypoints.length})</span>
              </button>
            </div>

            {onOpenHelp && (
              <button
                type="button"
                onClick={onOpenHelp}
                title="Open Step-by-Step Symbology Help"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#07090E] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-sky-300 cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Help</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Symbology"
              className="p-1.5 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto md:overflow-hidden">
          {/* Dedicated Top Selected Feature Style Editor */}
          {(focusedPolygon || focusedTrack || focusedWaypoint) && (
            <div className="shrink-0 p-3 sm:px-4 bg-[#0B1220] border-b border-sky-500/40">
              <div className="p-3 rounded-md bg-[#111722] border border-sky-500/45 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        Selected Feature Style ·{' '}
                        {focusedPolygon
                          ? focusedPolygon.name
                          : focusedTrack
                            ? focusedTrack.name
                            : `${focusedWaypoint!.code} ${focusedWaypoint!.name}`}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Direct style edit for the long-pressed / double-tapped feature
                      </div>
                    </div>
                  </div>
                  {draft.mode !== 'single' && (
                    <button
                      type="button"
                      onClick={() => handleModeChange('single')}
                      className="px-2 py-1 rounded bg-amber-500/20 border border-amber-400/50 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/30 whitespace-nowrap cursor-pointer"
                    >
                      Use Individual Feature Style
                    </button>
                  )}
                </div>

                {focusedPolygon && onQuickUpdatePolygon && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-0.5">
                    <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-800 text-[11px] text-slate-200">
                      <span>Fill Color</span>
                      <input
                        type="color"
                        value={focusedPolygon.fillColor || '#22C55E'}
                        onChange={(e) =>
                          void onQuickUpdatePolygon(focusedPolygon.id, {
                            fillColor: e.target.value.toUpperCase(),
                          })
                        }
                        className="w-7 h-5 rounded border border-slate-700 bg-transparent cursor-pointer"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-800 text-[11px] text-slate-200">
                      <span>Border Color</span>
                      <input
                        type="color"
                        value={focusedPolygon.strokeColor || '#FACC15'}
                        onChange={(e) =>
                          void onQuickUpdatePolygon(focusedPolygon.id, {
                            strokeColor: e.target.value.toUpperCase(),
                          })
                        }
                        className="w-7 h-5 rounded border border-slate-700 bg-transparent cursor-pointer"
                      />
                    </label>
                    <div className="px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-800 text-[11px] text-slate-200">
                      <div className="flex justify-between mb-0.5">
                        <span>Opacity</span>
                        <span className="font-mono-tabular">
                          {Math.round((focusedPolygon.fillOpacity ?? 0.25) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={85}
                        step={5}
                        value={Math.round((focusedPolygon.fillOpacity ?? 0.25) * 100)}
                        onChange={(e) =>
                          void onQuickUpdatePolygon(focusedPolygon.id, {
                            fillOpacity: Number(e.target.value) / 100,
                          })
                        }
                        className="w-full accent-emerald-400 cursor-pointer"
                      />
                    </div>
                  </div>
                )}

                {focusedTrack && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-0.5">
                    {onQuickUpdateTrack && (
                      <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-800 text-[11px] text-slate-200">
                        <span>Line Color</span>
                        <input
                          type="color"
                          value={focusedTrack.color || '#F97316'}
                          onChange={(e) =>
                            void onQuickUpdateTrack(focusedTrack.id, {
                              color: e.target.value.toUpperCase(),
                            })
                          }
                          className="w-7 h-5 rounded border border-slate-700 bg-transparent cursor-pointer"
                        />
                      </label>
                    )}
                    <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-800 text-[11px] text-slate-200">
                      <span>Dash Pattern</span>
                      <select
                        value={
                          draft.featureLineStyles?.[focusedTrack.id] ??
                          focusedTrack.lineStyle ??
                          draft.lineStyle ??
                          'solid'
                        }
                        onChange={(e) => {
                          const ls = e.target.value as LineDashStyle;
                          setDraft((prev) => ({
                            ...prev,
                            featureLineStyles: {
                              ...(prev.featureLineStyles ?? {}),
                              [focusedTrack.id]: ls,
                            },
                          }));
                          void onQuickUpdateTrack?.(focusedTrack.id, { lineStyle: ls });
                        }}
                        className="px-2 py-0.5 rounded bg-[#111722] border border-slate-700 text-[11px] text-slate-100 focus:outline-none focus:border-orange-500"
                      >
                        {LINE_STYLE_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-800 text-[11px] text-slate-200">
                      <div className="flex justify-between mb-0.5">
                        <span>Line Width</span>
                        <span className="font-mono-tabular">{draft.lineWidth} px</span>
                      </div>
                      <input
                        type="range"
                        min={1.5}
                        max={8}
                        step={0.5}
                        value={draft.lineWidth}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            lineWidth: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-orange-400 cursor-pointer"
                      />
                    </div>
                  </div>
                )}

                {focusedWaypoint && (
                  <div className="space-y-2 pt-0.5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-800 text-[11px] text-slate-200">
                        <span>Pin Color</span>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="color"
                            value={resolveWaypointStyleFromRule(focusedWaypoint, draft).color}
                            onChange={(e) => {
                              const hex = e.target.value.toUpperCase();
                              setDraft((prev) => ({
                                ...prev,
                                featureColorOverrides: {
                                  ...(prev.featureColorOverrides ?? {}),
                                  [focusedWaypoint.id]: hex,
                                },
                              }));
                            }}
                            className="w-7 h-5 rounded border border-slate-700 bg-transparent cursor-pointer"
                          />
                          {draft.featureColorOverrides?.[focusedWaypoint.id] && (
                            <button
                              type="button"
                              onClick={() =>
                                setDraft((prev) => {
                                  const nextOverrides = { ...(prev.featureColorOverrides ?? {}) };
                                  delete nextOverrides[focusedWaypoint.id];
                                  return { ...prev, featureColorOverrides: nextOverrides };
                                })
                              }
                              className="text-[10px] text-slate-400 hover:text-white cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </label>
                      <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-800 text-[11px] text-slate-300">
                        <span>Icon</span>
                        <span className="inline-flex items-center gap-1.5 font-medium text-white">
                          <span
                            className="w-5 h-5 rounded-full border border-white flex items-center justify-center text-white"
                            style={{
                              backgroundColor: resolveWaypointStyleFromRule(
                                focusedWaypoint,
                                draft
                              ).color,
                            }}
                          >
                            <WaypointSymbolIcon
                              symbol={focusedWaypoint.symbol}
                              className="w-3 h-3"
                            />
                          </span>
                          <span className="truncate">
                            {WAYPOINT_SYMBOLS.find((s) => s.id === focusedWaypoint.symbol)?.label}
                          </span>
                        </span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-800 text-[11px] text-slate-200">
                        <div className="flex justify-between mb-0.5">
                          <span>Pin Size</span>
                          <span className="font-mono-tabular">{draft.markerSize ?? 26} px</span>
                        </div>
                        <input
                          type="range"
                          min={18}
                          max={38}
                          step={2}
                          value={draft.markerSize ?? 26}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              markerSize: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-rose-400 cursor-pointer"
                        />
                      </div>
                    </div>

                    {onQuickUpdateWaypoint && (
                      <div className="grid grid-cols-4 sm:grid-cols-8 gap-1">
                        {WAYPOINT_SYMBOLS.map((sym) => (
                          <button
                            key={sym.id}
                            type="button"
                            onClick={() =>
                              void onQuickUpdateWaypoint(focusedWaypoint.id, { symbol: sym.id })
                            }
                            title={sym.label}
                            className={`flex flex-col items-center justify-center py-1 px-1 rounded border text-[9px] transition-colors cursor-pointer ${
                              focusedWaypoint.symbol === sym.id
                                ? 'bg-rose-600/25 border-rose-400 text-white'
                                : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <WaypointSymbolIcon symbol={sym.id} className="w-3.5 h-3.5 mb-0.5" />
                            <span>{sym.shortCode}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex-1 md:min-h-0 flex flex-col md:flex-row md:overflow-hidden">
            {/* Left Settings Column */}
            <div className="w-full md:w-[360px] border-b md:border-b-0 md:border-r border-slate-800 bg-[#0E131D] p-3.5 md:overflow-y-auto space-y-3.5 md:shrink-0">
            {/* Renderer Mode */}
            <div>
              <span className="text-[11px] font-semibold text-slate-300 block mb-1.5">
                Symbology Renderer Mode
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleModeChange('categorized')}
                  className={`flex flex-col items-center justify-center gap-1 px-2 py-2 rounded border text-[11px] font-semibold transition-colors cursor-pointer ${
                    draft.mode === 'categorized'
                      ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                      : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Tags className="w-3.5 h-3.5" />
                  <span>Categories</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange('graduated')}
                  className={`flex flex-col items-center justify-center gap-1 px-2 py-2 rounded border text-[11px] font-semibold transition-colors cursor-pointer ${
                    draft.mode === 'graduated'
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                      : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Graduated</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange('single')}
                  className={`flex flex-col items-center justify-center gap-1 px-2 py-2 rounded border text-[11px] font-semibold transition-colors cursor-pointer ${
                    draft.mode === 'single'
                      ? 'bg-slate-700/60 border-slate-500 text-white'
                      : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Default</span>
                </button>
              </div>
            </div>

            {draft.mode !== 'single' && (
              <>
                {/* Value / Attribute Field */}
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-300">
                    {draft.mode === 'graduated'
                      ? 'Numeric Value Field (Graduated)'
                      : 'Category Attribute Value Field'}
                  </span>
                  <select
                    value={draft.fieldId}
                    onChange={(e) => updateAndRebuild({ fieldId: e.target.value })}
                    className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                  >
                    {selectableFields.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label} ({opt.validCount} values · {opt.uniqueCount} unique)
                      </option>
                    ))}
                  </select>
                </label>

                {/* Color Ramp Picker */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-300">
                      Color Ramp Shades
                    </span>
                    <button
                      type="button"
                      onClick={() => updateAndRebuild({ invertRamp: !draft.invertRamp })}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium cursor-pointer ${
                        draft.invertRamp
                          ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                          : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <ArrowLeftRight className="w-3 h-3" />
                      <span>Invert Ramp</span>
                    </button>
                  </div>

                  <select
                    value={draft.rampId}
                    onChange={(e) => updateAndRebuild({ rampId: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                  >
                    {SYMBOLOGY_RAMPS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>

                  <div
                    className="h-3.5 w-full rounded border border-slate-700"
                    style={{ background: rampGradientCss(draft.rampId, draft.invertRamp) }}
                  />
                </div>

                {/* Graduated Classification Controls */}
                {draft.mode === 'graduated' && (
                  <div className="grid grid-cols-3 gap-2">
                    <label className="col-span-2 block">
                      <span className="text-[11px] font-semibold text-slate-300">
                        Classification Method
                      </span>
                      <select
                        value={draft.graduatedMethod}
                        onChange={(e) =>
                          updateAndRebuild({
                            graduatedMethod: e.target.value as GraduatedMethod,
                          })
                        }
                        className="mt-1 w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                      >
                        <option value="jenks">Natural Breaks (Jenks)</option>
                        <option value="equal_interval">Equal Interval</option>
                        <option value="quantile">Quantile (Equal Count)</option>
                        <option value="pretty">Pretty Breaks</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-300">Classes</span>
                      <select
                        value={draft.classCount}
                        onChange={(e) =>
                          updateAndRebuild({
                            classCount: Number(e.target.value) || 5,
                          })
                        }
                        className="mt-1 w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                      >
                        {[3, 4, 5, 6, 7, 8].map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}

                {/* Polygon Stroke / Opacity Style */}
                {layer === 'polygon' && (
                  <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2.5">
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                        <span className="font-semibold">Polygon Fill Opacity</span>
                        <span className="font-mono-tabular">
                          {Math.round(draft.fillOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={15}
                        max={95}
                        value={Math.round(draft.fillOpacity * 100)}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            fillOpacity: Number(e.target.value) / 100,
                          }))
                        }
                        className="w-full accent-emerald-400 cursor-pointer"
                      />
                    </div>

                    <div>
                      <span className="text-[11px] font-semibold text-slate-300 block mb-1">
                        Border / Outline Color
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'auto_dark', label: 'Dark Shade' },
                            { id: 'keep', label: 'Feature Line' },
                            { id: 'custom', label: 'Custom' },
                          ] as { id: PolygonStrokeMode; label: string }[]
                        ).map((sm) => (
                          <button
                            key={sm.id}
                            type="button"
                            onClick={() =>
                              setDraft((prev) => ({ ...prev, strokeMode: sm.id }))
                            }
                            className={`px-1.5 py-1 rounded border text-[10px] font-medium cursor-pointer ${
                              draft.strokeMode === sm.id
                                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                                : 'bg-[#07090E] border-slate-800 text-slate-400'
                            }`}
                          >
                            {sm.label}
                          </button>
                        ))}
                      </div>
                      {draft.strokeMode === 'custom' && (
                        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-300">
                          <span>Custom Outline Hex</span>
                          <input
                            type="color"
                            value={draft.customStrokeColor}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                customStrokeColor: e.target.value.toUpperCase(),
                              }))
                            }
                            className="w-8 h-6 rounded border border-slate-700 bg-transparent cursor-pointer"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between text-[11px] text-slate-300 px-1">
                  <span>Null / Missing Value Shade</span>
                  <input
                    type="color"
                    value={draft.nullColor}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        nullColor: e.target.value.toUpperCase(),
                      }))
                    }
                    className="w-7 h-5 rounded border border-slate-700 bg-transparent cursor-pointer"
                  />
                </div>
              </>
            )}

            {/* Line Style & Stroke Width (Always available for Lines / Tracks, even in Default/Single mode) */}
            {layer === 'track' && (
              <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2.5">
                {draft.mode === 'single' && (
                  <div>
                    <span className="text-[11px] font-semibold text-slate-300 block mb-1">
                      Line Color Mode
                    </span>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, strokeMode: 'keep' }))}
                        className={`px-2 py-1 rounded border text-[10px] font-medium cursor-pointer ${
                          draft.strokeMode !== 'custom'
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                            : 'bg-[#07090E] border-slate-800 text-slate-400'
                        }`}
                      >
                        Keep Track Color
                      </button>
                      <button
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, strokeMode: 'custom' }))}
                        className={`px-2 py-1 rounded border text-[10px] font-medium cursor-pointer ${
                          draft.strokeMode === 'custom'
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                            : 'bg-[#07090E] border-slate-800 text-slate-400'
                        }`}
                      >
                        Uniform Color
                      </button>
                    </div>
                    {draft.strokeMode === 'custom' && (
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-300">
                        <span>Uniform Line Color</span>
                        <input
                          type="color"
                          value={draft.customStrokeColor}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              customStrokeColor: e.target.value.toUpperCase(),
                            }))
                          }
                          className="w-8 h-6 rounded border border-slate-700 bg-transparent cursor-pointer"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-semibold text-slate-300">
                      Line Style Pattern
                    </span>
                    <span className="text-[10px] font-mono-tabular text-orange-300">
                      {LINE_STYLE_OPTIONS.find((o) => o.id === (draft.lineStyle ?? 'solid'))?.shortLabel ?? 'Solid'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {LINE_STYLE_OPTIONS.map((opt) => {
                      const active = (draft.lineStyle ?? 'solid') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              lineStyle: opt.id,
                              categories: prev.categories.map((c) => ({ ...c, lineStyle: opt.id })),
                              graduatedClasses: prev.graduatedClasses.map((c) => ({
                                ...c,
                                lineStyle: opt.id,
                              })),
                            }))
                          }
                          className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded border text-[10px] font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-orange-500/20 border-orange-400 text-orange-200'
                              : 'bg-[#07090E] border-slate-800 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <span className="truncate">{opt.shortLabel}</span>
                          <LinePatternSwatch
                            color={active ? '#FDBA74' : '#94A3B8'}
                            lineStyle={opt.id}
                            strokeWidth={2.5}
                            width={34}
                            height={8}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                    <span className="font-semibold">Line Stroke Width</span>
                    <span className="font-mono-tabular">{draft.lineWidth} px</span>
                  </div>
                  <input
                    type="range"
                    min={1.5}
                    max={8}
                    step={0.5}
                    value={draft.lineWidth}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        lineWidth: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-orange-400 cursor-pointer"
                  />
                </div>
              </div>
            )}

            {/* Waypoint Marker Color & Size Controls */}
            {layer === 'waypoint' && (
              <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2.5">
                {draft.mode === 'single' && (
                  <div>
                    <span className="text-[11px] font-semibold text-slate-300 block mb-1">
                      Pin Color Mode
                    </span>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, strokeMode: 'keep' }))}
                        className={`px-2 py-1 rounded border text-[10px] font-medium cursor-pointer ${
                          draft.strokeMode !== 'custom'
                            ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                            : 'bg-[#07090E] border-slate-800 text-slate-400'
                        }`}
                      >
                        Default Red Pin
                      </button>
                      <button
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, strokeMode: 'custom' }))}
                        className={`px-2 py-1 rounded border text-[10px] font-medium cursor-pointer ${
                          draft.strokeMode === 'custom'
                            ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                            : 'bg-[#07090E] border-slate-800 text-slate-400'
                        }`}
                      >
                        Uniform Color
                      </button>
                    </div>
                    {draft.strokeMode === 'custom' && (
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-300">
                        <span>Uniform Pin Hex</span>
                        <input
                          type="color"
                          value={draft.customStrokeColor || '#EF4444'}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              customStrokeColor: e.target.value.toUpperCase(),
                            }))
                          }
                          className="w-8 h-6 rounded border border-slate-700 bg-transparent cursor-pointer"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                    <span className="font-semibold">Waypoint Marker Size</span>
                    <span className="font-mono-tabular">{draft.markerSize ?? 26} px</span>
                  </div>
                  <input
                    type="range"
                    min={18}
                    max={38}
                    step={2}
                    value={draft.markerSize ?? 26}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        markerSize: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-rose-400 cursor-pointer"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Right Preview Classes & Feature Preview Table */}
          <div className="w-full md:flex-1 min-w-0 md:min-h-0 p-3.5 md:overflow-y-auto bg-[#07090E] space-y-3">

            {draft.mode === 'single' ? (
              <div className="space-y-3">
                <div className="p-5 rounded border border-slate-800 bg-[#0E131D] text-center space-y-2">
                  <Layers className="w-7 h-7 text-slate-400 mx-auto" />
                  <div className="text-xs font-semibold text-slate-200">
                    {layer === 'polygon'
                      ? 'Individual Feature Default Symbology'
                      : layer === 'track'
                        ? `Uniform Line Style (${
                            LINE_STYLE_OPTIONS.find((o) => o.id === (draft.lineStyle ?? 'solid'))
                              ?.label ?? 'Solid Line'
                          } · ${draft.lineWidth} px)`
                        : `Waypoint Marker Style (${
                            draft.strokeMode === 'custom'
                              ? `Uniform ${draft.customStrokeColor}`
                              : 'Default Red Pin'
                          } · ${draft.markerSize ?? 26} px)`}
                  </div>
                  <p className="text-[11px] text-slate-400 max-w-md mx-auto">
                    {layer === 'polygon' ? (
                      <>
                        Each polygon renders using its own saved stroke and fill color. Choose{' '}
                        <span className="text-sky-300 font-semibold">Categories</span> or{' '}
                        <span className="text-emerald-300 font-semibold">Graduated</span> on the left to shade features automatically from attribute values.
                      </>
                    ) : layer === 'track' ? (
                      <>
                        Pick a line style pattern (<span className="text-orange-300 font-semibold">Dashed</span>,{' '}
                        <span className="text-orange-300 font-semibold">Dash-Dot</span>,{' '}
                        <span className="text-orange-300 font-semibold">Dotted</span>, etc.) and stroke width on the left, or switch to{' '}
                        <span className="text-sky-300 font-semibold">Categories</span> /{' '}
                        <span className="text-emerald-300 font-semibold">Graduated</span> to assign styles per attribute class.
                      </>
                    ) : (
                      <>
                        Pick a marker color & pin size on the left, or switch to{' '}
                        <span className="text-sky-300 font-semibold">Categories</span> /{' '}
                        <span className="text-emerald-300 font-semibold">Graduated</span> to color waypoints by symbol, MSL elevation, temperature, or custom attributes.
                      </>
                    )}
                  </p>
                </div>

                {layer === 'track' && tracks.length > 0 && (
                  <div className="pt-1 space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-400">
                      Line Style Preview ({Math.min(6, tracks.length)} of {tracks.length})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {tracks.slice(0, 6).map((trk) => {
                        const resolved = resolveTrackStyleFromRule(trk, draft);
                        return (
                          <div
                            key={trk.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#0E131D] border border-slate-800 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <LinePatternSwatch
                                color={resolved.color}
                                lineStyle={resolved.lineStyle}
                                strokeWidth={resolved.lineWidth}
                                width={34}
                                height={10}
                              />
                              <span className="text-slate-200 truncate">{trk.name}</span>
                            </div>
                            <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                              {LINE_STYLE_OPTIONS.find((o) => o.id === resolved.lineStyle)?.shortLabel}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {layer === 'waypoint' && waypoints.length > 0 && (
                  <div className="pt-1 space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-400">
                      Waypoint Pin Preview ({Math.min(6, waypoints.length)} of {waypoints.length})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {waypoints.slice(0, 6).map((wp) => {
                        const wpStyle = resolveWaypointStyleFromRule(wp, draft);
                        return (
                          <div
                            key={wp.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#0E131D] border border-slate-800 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="rounded-full border border-white text-white flex items-center justify-center shrink-0"
                                style={{
                                  width: Math.min(26, Math.max(18, wpStyle.markerSize * 0.8)),
                                  height: Math.min(26, Math.max(18, wpStyle.markerSize * 0.8)),
                                  backgroundColor: wpStyle.color,
                                }}
                              >
                                <WaypointSymbolIcon symbol={wpStyle.symbol} className="w-3 h-3" />
                              </span>
                              <span className="font-mono-tabular text-[10px] text-rose-300 shrink-0">
                                {wp.code}
                              </span>
                              <span className="text-slate-200 truncate">{wp.name}</span>
                            </div>
                            <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                              {wpStyle.color}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-100">
                      {draft.mode === 'categorized'
                        ? `Category Color Classes (${draft.categories.length})`
                        : `Graduated Class Breaks (${draft.graduatedClasses.length})`}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      {layer === 'track'
                        ? 'Click any swatch or choose a Line Style (Dashed, Dash-Dot, Dotted) per class.'
                        : layer === 'waypoint'
                          ? 'Click any swatch or assign a custom Waypoint Symbol per class.'
                          : 'Click any color swatch to customize that specific class shade.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDraft((prev) => rebuildClasses(prev))}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#111722] hover:bg-slate-800 border border-slate-700 text-[11px] font-medium text-sky-300 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reclassify Ramp</span>
                  </button>
                </div>

                {recordCount === 0 ? (
                  <div className="p-5 rounded border border-slate-800 bg-[#0E131D] text-center text-xs text-slate-400">
                    No {layer === 'polygon' ? 'polygons' : layer === 'track' ? 'tracks' : 'waypoints'} loaded yet. Create or import features first to classify their attribute values.
                  </div>
                ) : draft.mode === 'categorized' ? (
                  draft.categories.length === 0 ? (
                    <div className="p-4 rounded border border-amber-500/40 bg-amber-950/20 text-xs text-amber-200">
                      No non-empty values found for this attribute field. Try selecting another attribute.
                    </div>
                  ) : (
                    <div className="border border-slate-800 rounded overflow-hidden">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#111722] text-[10px] uppercase tracking-wide text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="px-3 py-2 w-16">Shade</th>
                            {layer === 'track' && <th className="px-2 py-2 w-44">Line Style</th>}
                            {layer === 'waypoint' && <th className="px-2 py-2 w-40">Pin Symbol</th>}
                            <th className="px-3 py-2">Category Value</th>
                            <th className="px-3 py-2 text-right w-20">Features</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80 bg-[#0B0E17]">
                          {draft.categories.map((cat, idx) => {
                            const catStyle = cat.lineStyle ?? draft.lineStyle ?? 'solid';
                            return (
                              <tr key={cat.valueKey} className="hover:bg-slate-900/50">
                                <td className="px-3 py-1.5">
                                  <input
                                    type="color"
                                    value={cat.color}
                                    onChange={(e) => {
                                      const hex = e.target.value.toUpperCase();
                                      setDraft((prev) => ({
                                        ...prev,
                                        categories: prev.categories.map((c, i) =>
                                          i === idx ? { ...c, color: hex } : c
                                        ),
                                      }));
                                    }}
                                    className="w-8 h-5 rounded border border-slate-700 bg-transparent cursor-pointer"
                                  />
                                </td>
                                {layer === 'track' && (
                                  <td className="px-2 py-1.5">
                                    <div className="flex items-center gap-1.5">
                                      <LinePatternSwatch
                                        color={cat.color}
                                        lineStyle={catStyle}
                                        strokeWidth={draft.lineWidth}
                                        width={28}
                                        height={10}
                                      />
                                      <select
                                        value={catStyle}
                                        onChange={(e) => {
                                          const ls = e.target.value as LineDashStyle;
                                          setDraft((prev) => ({
                                            ...prev,
                                            categories: prev.categories.map((c, i) =>
                                              i === idx ? { ...c, lineStyle: ls } : c
                                            ),
                                          }));
                                        }}
                                        className="px-1.5 py-1 rounded bg-[#07090E] border border-slate-700 text-[11px] text-slate-200 focus:outline-none focus:border-orange-500"
                                      >
                                        {LINE_STYLE_OPTIONS.map((opt) => (
                                          <option key={opt.id} value={opt.id}>
                                            {opt.shortLabel}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </td>
                                )}
                                {layer === 'waypoint' && (
                                  <td className="px-2 py-1.5">
                                    <select
                                      value={cat.waypointSymbol ?? ''}
                                      onChange={(e) => {
                                        const val = e.target.value as WaypointSymbol | '';
                                        setDraft((prev) => ({
                                          ...prev,
                                          categories: prev.categories.map((c, i) =>
                                            i === idx
                                              ? {
                                                  ...c,
                                                  waypointSymbol: val === '' ? undefined : val,
                                                }
                                              : c
                                          ),
                                        }));
                                      }}
                                      className="px-1.5 py-1 rounded bg-[#07090E] border border-slate-700 text-[11px] text-slate-200 focus:outline-none focus:border-rose-500"
                                    >
                                      <option value="">Keep Feature</option>
                                      {WAYPOINT_SYMBOLS.map((sym) => (
                                        <option key={sym.id} value={sym.id}>
                                          {sym.label}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                )}
                                <td className="px-3 py-1.5 font-medium text-slate-200 truncate max-w-[240px]">
                                  {cat.label}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono-tabular text-slate-400">
                                  {cat.count}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )
                ) : draft.graduatedClasses.length === 0 ? (
                  <div className="p-4 rounded border border-amber-500/40 bg-amber-950/20 text-xs text-amber-200">
                    No numeric values found for this attribute field. Choose a numeric attribute such as Area, MSL, Temperature, or a custom number column.
                  </div>
                ) : (
                  <div className="border border-slate-800 rounded overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#111722] text-[10px] uppercase tracking-wide text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="px-3 py-2 w-16">Shade</th>
                          {layer === 'track' && <th className="px-2 py-2 w-44">Line Style</th>}
                          {layer === 'waypoint' && <th className="px-2 py-2 w-40">Pin Symbol</th>}
                          <th className="px-3 py-2">Value Range (Class Break)</th>
                          <th className="px-3 py-2 text-right w-20">Features</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80 bg-[#0B0E17]">
                        {draft.graduatedClasses.map((cls, idx) => {
                          const clsStyle = cls.lineStyle ?? draft.lineStyle ?? 'solid';
                          return (
                            <tr key={`${cls.min}-${cls.max}-${idx}`} className="hover:bg-slate-900/50">
                              <td className="px-3 py-1.5">
                                <input
                                  type="color"
                                  value={cls.color}
                                  onChange={(e) => {
                                    const hex = e.target.value.toUpperCase();
                                    setDraft((prev) => ({
                                      ...prev,
                                      graduatedClasses: prev.graduatedClasses.map((c, i) =>
                                        i === idx ? { ...c, color: hex } : c
                                      ),
                                    }));
                                  }}
                                  className="w-8 h-5 rounded border border-slate-700 bg-transparent cursor-pointer"
                                />
                              </td>
                              {layer === 'track' && (
                                <td className="px-2 py-1.5">
                                  <div className="flex items-center gap-1.5">
                                    <LinePatternSwatch
                                      color={cls.color}
                                      lineStyle={clsStyle}
                                      strokeWidth={draft.lineWidth}
                                      width={28}
                                      height={10}
                                    />
                                    <select
                                      value={clsStyle}
                                      onChange={(e) => {
                                        const ls = e.target.value as LineDashStyle;
                                        setDraft((prev) => ({
                                          ...prev,
                                          graduatedClasses: prev.graduatedClasses.map((c, i) =>
                                            i === idx ? { ...c, lineStyle: ls } : c
                                          ),
                                        }));
                                      }}
                                      className="px-1.5 py-1 rounded bg-[#07090E] border border-slate-700 text-[11px] text-slate-200 focus:outline-none focus:border-orange-500"
                                    >
                                      {LINE_STYLE_OPTIONS.map((opt) => (
                                        <option key={opt.id} value={opt.id}>
                                          {opt.shortLabel}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </td>
                              )}
                              {layer === 'waypoint' && (
                                <td className="px-2 py-1.5">
                                  <select
                                    value={cls.waypointSymbol ?? ''}
                                    onChange={(e) => {
                                      const val = e.target.value as WaypointSymbol | '';
                                      setDraft((prev) => ({
                                        ...prev,
                                        graduatedClasses: prev.graduatedClasses.map((c, i) =>
                                          i === idx
                                            ? {
                                                ...c,
                                                waypointSymbol: val === '' ? undefined : val,
                                              }
                                            : c
                                        ),
                                      }));
                                    }}
                                    className="px-1.5 py-1 rounded bg-[#07090E] border border-slate-700 text-[11px] text-slate-200 focus:outline-none focus:border-rose-500"
                                  >
                                    <option value="">Keep Feature</option>
                                    {WAYPOINT_SYMBOLS.map((sym) => (
                                      <option key={sym.id} value={sym.id}>
                                        {sym.label}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                              )}
                              <td className="px-3 py-1.5 font-mono-tabular text-slate-200">
                                {cls.label}
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono-tabular text-slate-400">
                                {cls.count}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Feature Preview Sample */}
                {recordCount > 0 && (
                  <div className="pt-1 space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-400">
                      Feature Preview ({Math.min(6, recordCount)} of {recordCount})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {(layer === 'polygon'
                        ? polygons
                        : layer === 'track'
                          ? tracks
                          : waypoints
                      )
                        .slice(0, 6)
                        .map((rec) => {
                          if (layer === 'polygon') {
                            const swatch = resolvePolygonColorFromRule(
                              rec as SurveyPolygon,
                              draft
                            ).fillColor;
                            return (
                              <div
                                key={rec.id}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#0E131D] border border-slate-800 text-xs"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className="w-3.5 h-3.5 rounded-xs border border-white/40 shrink-0"
                                    style={{ backgroundColor: swatch }}
                                  />
                                  <span className="text-slate-200 truncate">{rec.name}</span>
                                </div>
                                <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                                  {swatch}
                                </span>
                              </div>
                            );
                          }
                          if (layer === 'track') {
                            const trkStyle = resolveTrackStyleFromRule(rec as SurveyTrack, draft);
                            return (
                              <div
                                key={rec.id}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#0E131D] border border-slate-800 text-xs"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <LinePatternSwatch
                                    color={trkStyle.color}
                                    lineStyle={trkStyle.lineStyle}
                                    strokeWidth={trkStyle.lineWidth}
                                    width={32}
                                    height={10}
                                  />
                                  <span className="text-slate-200 truncate">{rec.name}</span>
                                </div>
                                <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                                  {
                                    LINE_STYLE_OPTIONS.find((o) => o.id === trkStyle.lineStyle)
                                      ?.shortLabel
                                  }
                                </span>
                              </div>
                            );
                          }
                          const wp = rec as Waypoint;
                          const wpStyle = resolveWaypointStyleFromRule(wp, draft);
                          return (
                            <div
                              key={wp.id}
                              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#0E131D] border border-slate-800 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="rounded-full border border-white text-white flex items-center justify-center shrink-0"
                                  style={{
                                    width: Math.min(26, Math.max(18, wpStyle.markerSize * 0.8)),
                                    height: Math.min(26, Math.max(18, wpStyle.markerSize * 0.8)),
                                    backgroundColor: wpStyle.color,
                                  }}
                                >
                                  <WaypointSymbolIcon symbol={wpStyle.symbol} className="w-3 h-3" />
                                </span>
                                <span className="font-mono-tabular text-[10px] text-rose-300 shrink-0">
                                  {wp.code}
                                </span>
                                <span className="text-slate-200 truncate">{wp.name}</span>
                              </div>
                              <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                                {wpStyle.color}
                              </span>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}
              </>
            )}

            {persistMessage && (
              <div className="px-3 py-2 rounded bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-300">
                {persistMessage}
              </div>
            )}
          </div>
          </div>
        </div>

        {/* Footer Actions */}
        <footer className="px-4 py-2.5 bg-[#111722] border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Default</span>
            </button>

            {onPersistColorsToLayer && draft.mode !== 'single' && recordCount > 0 && (
              <button
                type="button"
                disabled={persisting}
                onClick={() => void handlePersistToFeatures()}
                title="Write these computed colors permanently onto each stored feature record"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-purple-950/50 hover:bg-purple-900/60 border border-purple-500/45 disabled:opacity-50 text-xs font-medium text-purple-200 cursor-pointer"
              >
                {persisting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>Save Colors to Layer</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Apply Symbology</span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
