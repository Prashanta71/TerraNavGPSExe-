import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Download,
  Eye,
  EyeOff,
  HelpCircle,
  Layers,
  Mountain,
  Play,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ColorRampId,
  ContourIntervalMode,
  ContourStyleMode,
  CustomAttributeField,
  ImageOverlayBounds,
  SpatialClipMode,
  SpatialInterpolationMethod,
  SpatialLayerTarget,
  SpatialRasterOverlay,
  SurveyPolygon,
  SurveyTrack,
  VariogramModelType,
  Waypoint,
} from '../types/gis';
import {
  COLOR_RAMPS,
  computeContourLevels,
  computeEmpiricalVariogram,
  countSamplesInsideMask,
  discoverNumericFields,
  estimateVariogramParams,
  exportContoursToGeoJson,
  exportSpatialGridToEsriAscii,
  extractGridContours,
  extractRawSamples,
  formatContourValue,
  getColorRampCssGradient,
  renderGridToDataUrl,
  resolveMaskRings,
  runSpatialInterpolation,
  suggestNiceContourStep,
  variogramGamma,
  type SpatialAnalysisConfig,
} from '../utils/spatialAnalysis';

interface SpatialAnalystModalProps {
  open: boolean;
  onClose: () => void;
  initialLayer?: SpatialLayerTarget;
  initialFieldId?: string;
  waypoints: Waypoint[];
  tracks: SurveyTrack[];
  polygons: SurveyPolygon[];
  schemaByLayer: Record<SpatialLayerTarget, CustomAttributeField[]>;
  activeOverlay: SpatialRasterOverlay | null;
  onApplyOverlay: (overlay: SpatialRasterOverlay) => void;
  onUpdateActiveOverlay: (overlay: SpatialRasterOverlay | null) => void;
  onZoomToBounds?: (bounds: ImageOverlayBounds) => void;
  onOpenHelp?: () => void;
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const SpatialAnalystModal: React.FC<SpatialAnalystModalProps> = ({
  open,
  onClose,
  initialLayer = 'waypoint',
  initialFieldId,
  waypoints,
  tracks,
  polygons,
  schemaByLayer,
  activeOverlay,
  onApplyOverlay,
  onUpdateActiveOverlay,
  onZoomToBounds,
  onOpenHelp,
}) => {
  const [layer, setLayer] = useState<SpatialLayerTarget>(initialLayer);
  const [fieldId, setFieldId] = useState<string>(initialFieldId || '__elevation');
  const [method, setMethod] = useState<SpatialInterpolationMethod>('kriging');
  const [gridCols, setGridCols] = useState<number>(64);
  const [clipMode, setClipMode] = useState<SpatialClipMode>('none');
  const [clipPolygonId, setClipPolygonId] = useState<string>('');
  const [clipPolygonIds, setClipPolygonIds] = useState<string[]>([]);
  const [filterSamplesToMask, setFilterSamplesToMask] = useState<boolean>(false);
  const [idwPower, setIdwPower] = useState<number>(2);
  const [maxNeighbors, setMaxNeighbors] = useState<number>(12);
  const [variogramModel, setVariogramModel] = useState<VariogramModelType>('spherical');
  const [autoFitVariogram, setAutoFitVariogram] = useState<boolean>(true);
  const [nugget, setNugget] = useState<number>(0.1);
  const [sill, setSill] = useState<number>(10);
  const [rangeMeters, setRangeMeters] = useState<number>(300);
  const [showUncertainty, setShowUncertainty] = useState<boolean>(false);
  const [kdeBandwidthMeters, setKdeBandwidthMeters] = useState<number>(0);
  const [colorRamp, setColorRamp] = useState<ColorRampId>('viridis');
  const [reverseColorRamp, setReverseColorRamp] = useState<boolean>(false);
  const [showRaster, setShowRaster] = useState<boolean>(true);
  const [opacity, setOpacity] = useState<number>(0.72);
  const [showContours, setShowContours] = useState<boolean>(true);
  const [showContourLabels, setShowContourLabels] = useState<boolean>(true);
  const [contourStyle, setContourStyle] = useState<ContourStyleMode>('standard');
  const [contourMode, setContourMode] = useState<ContourIntervalMode>('step');
  const [contourStepInput, setContourStepInput] = useState<string>('5');
  const [contourStepAuto, setContourStepAuto] = useState<boolean>(true);
  const [contourBaseInput, setContourBaseInput] = useState<string>('0');
  const [contourIntervals, setContourIntervals] = useState<number>(7);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const validPolygons = useMemo(
    () => polygons.filter((p) => p.vertices.length >= 3),
    [polygons]
  );

  const waypointElevCount = useMemo(
    () => waypoints.filter((w) => w.elevation !== null && Number.isFinite(w.elevation)).length,
    [waypoints]
  );

  const trackElevCount = useMemo(
    () =>
      tracks.reduce(
        (sum, t) => sum + t.points.filter((pt) => pt.ele !== null && Number.isFinite(pt.ele)).length,
        0
      ),
    [tracks]
  );

  useEffect(() => {
    if (!open) return;
    setLayer(initialLayer);
    if (initialFieldId) {
      setFieldId(initialFieldId);
    }
    if (activeOverlay) {
      setColorRamp(activeOverlay.colorRamp);
      setReverseColorRamp(Boolean(activeOverlay.reverseColorRamp));
      setShowRaster(activeOverlay.showRaster !== false);
      setOpacity(activeOverlay.opacity);
      setShowContours(activeOverlay.showContours);
      setShowContourLabels(activeOverlay.showContourLabels !== false);
      setContourStyle(activeOverlay.contourStyle ?? 'standard');
      if (activeOverlay.contourMode) setContourMode(activeOverlay.contourMode);
      if (activeOverlay.contourBaseValue !== undefined) {
        setContourBaseInput(String(activeOverlay.contourBaseValue));
      }
    }
    setErrorMsg(null);
    if (validPolygons.length === 0) {
      setClipMode('none');
      setClipPolygonId('');
      setClipPolygonIds([]);
    } else if (validPolygons.length === 1) {
      setClipMode('single');
      setClipPolygonId(validPolygons[0].id);
      setClipPolygonIds([validPolygons[0].id]);
    } else {
      setClipMode('all_polygons');
      setClipPolygonId(validPolygons[0].id);
      setClipPolygonIds(validPolygons.map((p) => p.id));
    }
  }, [open, initialLayer, initialFieldId, validPolygons]);

  const fieldOptions = useMemo(
    () => discoverNumericFields(layer, waypoints, tracks, polygons, schemaByLayer[layer] || []),
    [layer, waypoints, tracks, polygons, schemaByLayer]
  );

  useEffect(() => {
    if (!fieldOptions.some((f) => f.id === fieldId)) {
      const best =
        fieldOptions.find((f) => f.validCount >= 3) ??
        fieldOptions[0];
      if (best) setFieldId(best.id);
    }
  }, [fieldOptions, fieldId]);

  const rawSamples = useMemo(
    () => extractRawSamples(layer, fieldId, waypoints, tracks, polygons),
    [layer, fieldId, waypoints, tracks, polygons]
  );

  const maskPreview = useMemo(
    () => resolveMaskRings(clipMode, clipPolygonId || null, clipPolygonIds, polygons),
    [clipMode, clipPolygonId, clipPolygonIds, polygons]
  );

  const insideMaskSampleCount = useMemo(
    () => countSamplesInsideMask(rawSamples, maskPreview.rings),
    [rawSamples, maskPreview.rings]
  );

  const activeSampleCount =
    filterSamplesToMask && maskPreview.rings.length > 0
      ? insideMaskSampleCount
      : rawSamples.length;

  // Preview semivariogram on the fly when Ordinary Kriging is selected
  const previewVariogram = useMemo(() => {
    if (method !== 'kriging' || rawSamples.length < 3) return null;
    const originLat = rawSamples.reduce((s, p) => s + p.lat, 0) / rawSamples.length;
    const originLng = rawSamples.reduce((s, p) => s + p.lng, 0) / rawSamples.length;
    const latRad = (originLat * Math.PI) / 180;
    const mLat = 111132.92;
    const mLng = Math.max(1000, 111412.84 * Math.cos(latRad));
    const projected = rawSamples.map((p) => ({
      ...p,
      x: (p.lng - originLng) * mLng,
      y: (p.lat - originLat) * mLat,
    }));
    const lags = computeEmpiricalVariogram(projected, 10);
    const fitted = estimateVariogramParams(projected, lags);
    return { lags, fitted };
  }, [method, rawSamples]);

  const selectedFieldMeta = useMemo(
    () => fieldOptions.find((f) => f.id === fieldId) ?? null,
    [fieldOptions, fieldId]
  );

  const sampleMinMax = useMemo(() => {
    if (rawSamples.length === 0) return null;
    let min = Infinity;
    let max = -Infinity;
    for (const s of rawSamples) {
      if (s.value < min) min = s.value;
      if (s.value > max) max = s.value;
    }
    return Number.isFinite(min) && Number.isFinite(max) ? { min, max } : null;
  }, [rawSamples]);

  const suggestedContourStep = useMemo(() => {
    if (
      activeOverlay &&
      activeOverlay.fieldLabel === (selectedFieldMeta?.label || '') &&
      activeOverlay.method === method
    ) {
      return suggestNiceContourStep(activeOverlay.minValue, activeOverlay.maxValue, 7);
    }
    if (sampleMinMax && sampleMinMax.max > sampleMinMax.min) {
      return suggestNiceContourStep(sampleMinMax.min, sampleMinMax.max, 7);
    }
    return 5;
  }, [activeOverlay, selectedFieldMeta, method, sampleMinMax]);

  useEffect(() => {
    if (contourStepAuto) {
      setContourStepInput(String(suggestedContourStep));
    }
  }, [contourStepAuto, suggestedContourStep]);

  const parsedContourStep = useMemo(() => {
    const n = Number(contourStepInput);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  }, [contourStepInput]);

  const parsedContourBase = useMemo(() => {
    const n = Number(contourBaseInput);
    return Number.isFinite(n) ? n : 0;
  }, [contourBaseInput]);

  const previewZRange = useMemo(() => {
    if (
      activeOverlay &&
      activeOverlay.fieldLabel === (selectedFieldMeta?.label || '') &&
      activeOverlay.method === method
    ) {
      return { min: activeOverlay.minValue, max: activeOverlay.maxValue };
    }
    if (sampleMinMax && sampleMinMax.max > sampleMinMax.min) {
      return sampleMinMax;
    }
    return null;
  }, [activeOverlay, selectedFieldMeta, method, sampleMinMax]);

  const previewContourPlan = useMemo(() => {
    if (!previewZRange) return null;
    return computeContourLevels(previewZRange.min, previewZRange.max, {
      mode: contourMode,
      step: parsedContourStep,
      baseValue: parsedContourBase,
      count: contourIntervals,
    });
  }, [previewZRange, contourMode, parsedContourStep, parsedContourBase, contourIntervals]);

  useEffect(() => {
    if (previewVariogram && autoFitVariogram) {
      setNugget(previewVariogram.fitted.nugget);
      setSill(previewVariogram.fitted.sill);
      setRangeMeters(previewVariogram.fitted.rangeMeters);
    }
  }, [previewVariogram, autoFitVariogram]);

  if (!open) return null;

  const rebuildActiveContours = (opts: {
    nextShowContours?: boolean;
    nextShowLabels?: boolean;
    nextStyle?: ContourStyleMode;
    nextMode?: ContourIntervalMode;
    nextStep?: number;
    nextBase?: number;
    nextCount?: number;
  }) => {
    if (!activeOverlay) return;
    const effShow = opts.nextShowContours ?? showContours;
    const effLabels = opts.nextShowLabels ?? showContourLabels;
    const effStyle = opts.nextStyle ?? contourStyle;
    const effMode = opts.nextMode ?? contourMode;
    const effStep = opts.nextStep ?? parsedContourStep;
    const effBase = opts.nextBase ?? parsedContourBase;
    const effCount = opts.nextCount ?? contourIntervals;

    const plan = computeContourLevels(activeOverlay.minValue, activeOverlay.maxValue, {
      mode: effMode,
      step: effStep,
      baseValue: effBase,
      count: effCount,
    });
    const nextContours = effShow
      ? extractGridContours(
          activeOverlay.gridValues,
          activeOverlay.cols,
          activeOverlay.rows,
          activeOverlay.bounds,
          activeOverlay.minValue,
          activeOverlay.maxValue,
          effCount,
          {
            mode: effMode,
            step: plan.effectiveStep ?? effStep,
            baseValue: effBase,
            unitLabel: activeOverlay.unitLabel,
          }
        )
      : [];

    onUpdateActiveOverlay({
      ...activeOverlay,
      showContours: effShow,
      showContourLabels: effLabels,
      contourStyle: effStyle,
      contourMode: effMode,
      contourIntervalStep: plan.effectiveStep ?? undefined,
      contourBaseValue: effBase,
      contourIntervalsCount: effCount,
      contourLevels: plan.levels,
      contours: nextContours,
    });
  };

  const executeAnalysis = (override?: Partial<SpatialAnalysisConfig>) => {
    setErrorMsg(null);
    try {
      const effMethod = override?.method ?? method;
      const effectiveMode: ContourIntervalMode =
        override?.contourMode ??
        (effMethod === 'kde' && contourStepAuto ? 'count' : contourMode);
      const effLayer = override?.layer ?? layer;
      const config: SpatialAnalysisConfig = {
        layer: effLayer,
        fieldId: override?.fieldId ?? fieldId,
        method: effMethod,
        gridCols,
        paddingRatio: 0.14,
        clipMode,
        clipPolygonId: clipPolygonId || null,
        clipPolygonIds,
        filterSamplesToMask,
        idwPower,
        maxNeighbors,
        variogramModel,
        autoFitVariogram,
        nugget,
        sill,
        rangeMeters,
        showUncertainty: override?.showUncertainty ?? showUncertainty,
        kdeBandwidthMeters,
        colorRamp: override?.colorRamp ?? colorRamp,
        reverseColorRamp: override?.reverseColorRamp ?? reverseColorRamp,
        showRaster: override?.showRaster ?? showRaster,
        opacity,
        showContours: override?.showContours ?? showContours,
        showContourLabels: override?.showContourLabels ?? showContourLabels,
        contourStyle: override?.contourStyle ?? contourStyle,
        contourMode: effectiveMode,
        contourIntervalStep: override?.contourIntervalStep ?? parsedContourStep,
        contourBaseValue: override?.contourBaseValue ?? parsedContourBase,
        contourIntervals,
        title: override?.title,
      };
      const result = runSpatialInterpolation(
        config,
        waypoints,
        tracks,
        polygons,
        schemaByLayer[effLayer] || []
      );
      if (effectiveMode !== contourMode) {
        setContourMode(effectiveMode);
      }
      if (contourStepAuto && result.contourIntervalStep) {
        setContourStepInput(String(result.contourIntervalStep));
      }
      onApplyOverlay(result);
      onZoomToBounds?.(result.bounds);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Spatial analysis failed.');
    }
  };

  const handleRun = () => {
    executeAnalysis();
  };

  const handleActivateTopoMslPreset = (runImmediately: boolean, contoursOnly?: boolean) => {
    const useTrackEle =
      (layer === 'track' && trackElevCount >= 3) ||
      (waypointElevCount < 3 && trackElevCount >= 3);
    const nextLayer: SpatialLayerTarget = useTrackEle ? 'track' : 'waypoint';
    const nextFieldId = useTrackEle ? '__track_ele' : '__elevation';
    const nextMethod: SpatialInterpolationMethod = method === 'kde' ? 'kriging' : method;
    const nextShowRaster = contoursOnly !== undefined ? !contoursOnly : showRaster;

    setLayer(nextLayer);
    setFieldId(nextFieldId);
    setMethod(nextMethod);
    setShowUncertainty(false);
    setColorRamp('terrain');
    setShowRaster(nextShowRaster);
    setShowContours(true);
    setShowContourLabels(true);
    setContourStyle('topo');
    setContourMode('step');
    setContourBaseInput('0');
    setContourStepAuto(true);

    if (runImmediately) {
      const mslSamples = extractRawSamples(nextLayer, nextFieldId, waypoints, tracks, polygons);
      let autoStep = parsedContourStep;
      if (mslSamples.length >= 2) {
        const vals = mslSamples.map((s) => s.value);
        autoStep = suggestNiceContourStep(Math.min(...vals), Math.max(...vals), 8);
        setContourStepInput(String(autoStep));
      }
      executeAnalysis({
        layer: nextLayer,
        fieldId: nextFieldId,
        method: nextMethod,
        showUncertainty: false,
        colorRamp: 'terrain',
        reverseColorRamp,
        showRaster: nextShowRaster,
        showContours: true,
        showContourLabels: true,
        contourStyle: 'topo',
        contourMode: 'step',
        contourIntervalStep: autoStep,
        contourBaseValue: 0,
        title: `Topographic Contours · Altitude (MSL)`,
      });
    } else if (
      activeOverlay &&
      (activeOverlay.fieldLabel === 'MSL / Elevation' ||
        activeOverlay.fieldLabel === 'Trace Point Elevation')
    ) {
      handleQuickRestyle('terrain', opacity, true, {
        nextReversed: reverseColorRamp,
        nextShowRaster,
        nextContourStyle: 'topo',
      });
    }
  };

  const handleQuickRestyle = (
    nextRamp: ColorRampId,
    nextOpacity: number,
    nextContours: boolean,
    extras?: {
      nextReversed?: boolean;
      nextShowRaster?: boolean;
      nextContourStyle?: ContourStyleMode;
    }
  ) => {
    const effReversed = extras?.nextReversed ?? reverseColorRamp;
    const effShowRaster = extras?.nextShowRaster ?? showRaster;
    const effContourStyle = extras?.nextContourStyle ?? contourStyle;

    setColorRamp(nextRamp);
    setReverseColorRamp(effReversed);
    setShowRaster(effShowRaster);
    setOpacity(nextOpacity);
    setShowContours(nextContours);
    setContourStyle(effContourStyle);
    if (!activeOverlay) return;

    const needsRasterRebuild =
      nextRamp !== activeOverlay.colorRamp ||
      effReversed !== Boolean(activeOverlay.reverseColorRamp);

    const nextUrl = needsRasterRebuild
      ? renderGridToDataUrl(
          activeOverlay.gridValues,
          activeOverlay.cols,
          activeOverlay.rows,
          activeOverlay.minValue,
          activeOverlay.maxValue,
          nextRamp,
          activeOverlay.bounds,
          activeOverlay.maskRings,
          effReversed
        )
      : activeOverlay.imageUrl;

    const plan = computeContourLevels(activeOverlay.minValue, activeOverlay.maxValue, {
      mode: contourMode,
      step: parsedContourStep,
      baseValue: parsedContourBase,
      count: contourIntervals,
    });
    const nextContourLines = nextContours
      ? extractGridContours(
          activeOverlay.gridValues,
          activeOverlay.cols,
          activeOverlay.rows,
          activeOverlay.bounds,
          activeOverlay.minValue,
          activeOverlay.maxValue,
          contourIntervals,
          {
            mode: contourMode,
            step: plan.effectiveStep ?? parsedContourStep,
            baseValue: parsedContourBase,
            unitLabel: activeOverlay.unitLabel,
          }
        )
      : [];
    onUpdateActiveOverlay({
      ...activeOverlay,
      colorRamp: nextRamp,
      reverseColorRamp: effReversed,
      showRaster: effShowRaster,
      opacity: nextOpacity,
      showContours: nextContours,
      showContourLabels,
      contourStyle: effContourStyle,
      contourMode,
      contourIntervalStep: plan.effectiveStep ?? undefined,
      contourBaseValue: parsedContourBase,
      contourIntervalsCount: contourIntervals,
      contourLevels: plan.levels,
      contours: nextContourLines,
      imageUrl: nextUrl,
    });
  };

  const activeStats = activeOverlay?.stats;
  const effNugget = autoFitVariogram && previewVariogram ? previewVariogram.fitted.nugget : nugget;
  const effSill = autoFitVariogram && previewVariogram ? previewVariogram.fitted.sill : sill;
  const effRange =
    autoFitVariogram && previewVariogram ? previewVariogram.fitted.rangeMeters : rangeMeters;

  return (
    <div className="fixed inset-0 z-[1200] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-4xl max-h-[92dvh] bg-[#0B0E17] border border-slate-700 rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 bg-[#0E131D] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded bg-sky-600/20 border border-sky-500/40 flex items-center justify-center text-sky-300 shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-white truncate">
                GIS Spatial Analyst
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                IDW · Ordinary Kriging &amp; Semivariogram · Kernel Density · Contour Isolines
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenHelp && (
              <button
                type="button"
                onClick={onOpenHelp}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#07090E] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-sky-300 cursor-pointer"
                title="Open Step-by-Step Spatial Analyst Help"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Help</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Close Spatial Analyst"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left Column: Method & Parameters */}
          <div className="lg:col-span-7 space-y-4">
            {/* Source Layer & Attribute */}
            <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2.5">
              <div className="text-[11px] font-display font-semibold text-slate-200 uppercase tracking-wide">
                1. Input Vector Layer &amp; Z-Value Field
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'waypoint', label: `Waypoints (${waypoints.length})` },
                    { id: 'polygon', label: `Polygons (${polygons.length})` },
                    { id: 'track', label: `Tracks (${tracks.length})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setLayer(item.id)}
                    className={`py-1.5 px-2 rounded border text-xs font-medium cursor-pointer transition-colors ${
                      layer === item.id
                        ? 'bg-sky-600 border-sky-400 text-white'
                        : 'bg-[#07090E] border-slate-700 text-slate-300 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-[10px] text-slate-400 mb-1">
                  Numeric Attribute / Z-Value Field
                </label>
                <select
                  value={fieldId}
                  onChange={(e) => setFieldId(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white focus:outline-none focus:border-sky-500"
                >
                  {fieldOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                      {opt.unitLabel ? ` (${opt.unitLabel})` : ''} — {opt.validCount} pts
                    </option>
                  ))}
                </select>
              </div>

              {/* Mask / Clip Raster Within Base Polygon(s) */}
              <div className="p-2.5 rounded bg-[#07090E] border border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-sky-300">
                    Mask / Clip Raster Within Base Polygon
                  </span>
                  <span className="text-[10px] font-mono-tabular text-slate-400 truncate">
                    {maskPreview.summary}
                  </span>
                </div>

                {validPolygons.length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    No survey polygons available yet — using Full Bounding Extent (+14% pad). Draw or import polygons to mask/clip raster output.
                  </p>
                ) : validPolygons.length === 1 ? (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setClipMode('single');
                        setClipPolygonId(validPolygons[0].id);
                      }}
                      className={`py-1.5 px-2 rounded border text-[11px] font-medium truncate cursor-pointer ${
                        clipMode === 'single'
                          ? 'bg-sky-600/25 border-sky-400 text-sky-200'
                          : 'bg-[#111722] border-slate-800 text-slate-300 hover:text-white'
                      }`}
                    >
                      Clip: {validPolygons[0].name}
                    </button>
                    <button
                      type="button"
                      onClick={() => setClipMode('none')}
                      className={`py-1.5 px-2 rounded border text-[11px] font-medium cursor-pointer ${
                        clipMode === 'none'
                          ? 'bg-sky-600/25 border-sky-400 text-sky-200'
                          : 'bg-[#111722] border-slate-800 text-slate-300 hover:text-white'
                      }`}
                    >
                      No Mask (Full Extent)
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'all_polygons', label: `All Polygons (${validPolygons.length})` },
                          { id: 'convex_hull', label: 'Single Big Polygon' },
                          { id: 'selected_polygons', label: 'Pick Polygons' },
                          { id: 'single', label: 'One Polygon' },
                          { id: 'none', label: 'No Mask' },
                        ] as { id: SpatialClipMode; label: string }[]
                      ).map((mOpt) => (
                        <button
                          key={mOpt.id}
                          type="button"
                          onClick={() => {
                            setClipMode(mOpt.id);
                            if (mOpt.id === 'single' && !clipPolygonId && validPolygons[0]) {
                              setClipPolygonId(validPolygons[0].id);
                            }
                            if (
                              mOpt.id === 'selected_polygons' &&
                              clipPolygonIds.length === 0
                            ) {
                              setClipPolygonIds(validPolygons.map((p) => p.id));
                            }
                          }}
                          className={`py-1 px-2 rounded border text-[11px] font-medium truncate cursor-pointer ${
                            clipMode === mOpt.id
                              ? 'bg-sky-600/25 border-sky-400 text-sky-200'
                              : 'bg-[#111722] border-slate-800 text-slate-300 hover:text-white'
                          }`}
                        >
                          {mOpt.label}
                        </button>
                      ))}
                    </div>

                    {clipMode === 'all_polygons' && (
                      <p className="text-[10px] text-slate-400 leading-snug">
                        Combines all {validPolygons.length} small polygons into one unified mask using a shared interpolation surface and Z-color scale.
                      </p>
                    )}

                    {clipMode === 'convex_hull' && (
                      <p className="text-[10px] text-slate-400 leading-snug">
                        Merges the small polygons into a single big outer polygon boundary (convex hull) and interpolates across the whole unified area.
                      </p>
                    )}

                    {clipMode === 'single' && (
                      <select
                        value={clipPolygonId}
                        onChange={(e) => setClipPolygonId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded bg-[#111722] border border-slate-700 text-xs text-white focus:outline-none focus:border-sky-500"
                      >
                        {validPolygons.map((p) => (
                          <option key={p.id} value={p.id}>
                            Base Polygon: {p.name}
                          </option>
                        ))}
                      </select>
                    )}

                    {clipMode === 'selected_polygons' && (
                      <div className="p-2 rounded bg-[#111722] border border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>
                            Selected ({clipPolygonIds.length}/{validPolygons.length})
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setClipPolygonIds(validPolygons.map((p) => p.id))}
                              className="text-sky-400 hover:underline cursor-pointer"
                            >
                              All
                            </button>
                            <button
                              type="button"
                              onClick={() => setClipPolygonIds([])}
                              className="text-slate-400 hover:underline cursor-pointer"
                            >
                              Clear
                            </button>
                          </div>
                        </div>
                        <div className="max-h-24 overflow-y-auto grid grid-cols-2 gap-1 pr-1">
                          {validPolygons.map((p) => {
                            const checked = clipPolygonIds.includes(p.id);
                            return (
                              <label
                                key={p.id}
                                className="flex items-center gap-1.5 px-1.5 py-1 rounded hover:bg-slate-800/60 text-[11px] text-slate-200 cursor-pointer truncate"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setClipPolygonIds((prev) =>
                                      prev.includes(p.id)
                                        ? prev.filter((id) => id !== p.id)
                                        : [...prev, p.id]
                                    )
                                  }
                                  className="accent-sky-500 w-3 h-3 shrink-0"
                                />
                                <span className="truncate">{p.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {maskPreview.rings.length > 0 && (
                  <label className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70 text-[11px] text-slate-300 cursor-pointer">
                    <span>
                      Restrict Z-samples strictly inside mask ({insideMaskSampleCount}/
                      {rawSamples.length} pts)
                    </span>
                    <input
                      type="checkbox"
                      checked={filterSamplesToMask}
                      onChange={(e) => setFilterSamplesToMask(e.target.checked)}
                      className="accent-sky-500 w-3.5 h-3.5 shrink-0"
                    />
                  </label>
                )}
              </div>

              <div className="text-[11px] font-mono-tabular text-slate-400">
                Sample points for interpolation:{' '}
                <span
                  className={
                    activeSampleCount >= (method === 'kde' ? 2 : 3)
                      ? 'text-emerald-300 font-semibold'
                      : 'text-amber-300 font-semibold'
                  }
                >
                  {activeSampleCount}
                </span>
                {maskPreview.rings.length > 0 && (
                  <span className="text-slate-500"> · {insideMaskSampleCount} inside mask</span>
                )}
                {activeSampleCount < (method === 'kde' ? 2 : 3) &&
                  ' (Need 3+ numeric features, or 2+ for KDE)'}
              </div>
            </div>

            {/* Interpolation Method */}
            <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-display font-semibold text-slate-200 uppercase tracking-wide">
                  2. Interpolation / Surface Method
                </div>

                {/* ON-OFF Button: From Z-value only Topographic Contour */}
                {(() => {
                  const isTopoOnly = !showRaster && showContours && contourStyle === 'topo';
                  return (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isTopoOnly}
                      onClick={() => {
                        const nextOn = !isTopoOnly;
                        if (nextOn) {
                          setShowUncertainty(false);
                          setShowContourLabels(true);
                          handleQuickRestyle(colorRamp, opacity, true, {
                            nextShowRaster: false,
                            nextContourStyle: 'topo',
                          });
                        } else {
                          handleQuickRestyle(colorRamp, opacity, showContours, {
                            nextShowRaster: true,
                          });
                        }
                      }}
                      title="Toggle ON so only Topographic Contours are generated from the Z value (without colored raster fill)"
                      className={`inline-flex items-center gap-2 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer transition-colors ${
                        isTopoOnly
                          ? 'bg-amber-600/25 border-amber-400 text-amber-100'
                          : 'bg-[#07090E] border-slate-700 text-slate-300 hover:border-slate-500 hover:text-white'
                      }`}
                    >
                      <Mountain className={`w-3.5 h-3.5 ${isTopoOnly ? 'text-amber-300' : 'text-slate-400'}`} />
                      <span>Z Topographic Contour Only</span>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase ${
                          isTopoOnly
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {isTopoOnly ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  );
                })()}
              </div>

              {!showRaster && showContours && contourStyle === 'topo' && (
                <div className="px-2.5 py-1.5 rounded bg-amber-950/35 border border-amber-500/40 text-[10.5px] text-amber-200 leading-snug">
                  <strong>Topographic Contour Only is ON:</strong> Uses the selected Z-value ({selectedFieldMeta?.label || 'Z'}) to draw only topographic contour lines and elevation labels on the map (colored raster surface hidden).
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'kriging', label: 'Ordinary Kriging', hint: 'Semivariogram' },
                    { id: 'idw', label: 'IDW', hint: 'Inverse distance' },
                    { id: 'kde', label: 'Kernel Density', hint: 'Point heatmap' },
                    { id: 'nearest', label: 'Nearest / Voronoi', hint: 'Thiessen cells' },
                  ] as const
                ).map((m) => {
                  const checked = method === m.id;
                  return (
                    <label
                      key={m.id}
                      className={`flex items-start gap-2 py-2 px-2 rounded border text-left cursor-pointer transition-colors select-none ${
                        checked
                          ? 'bg-emerald-600/25 border-emerald-400 text-emerald-100'
                          : 'bg-[#07090E] border-slate-700 text-slate-300 hover:text-white hover:border-slate-500'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => setMethod(m.id)}
                        className="accent-emerald-500 w-3.5 h-3.5 mt-0.5 shrink-0 cursor-pointer"
                      />
                      <span className="min-w-0 leading-tight">
                        <span className="block text-xs font-medium truncate">{m.label}</span>
                        <span className="block text-[10px] text-slate-400 truncate">{m.hint}</span>
                      </span>
                    </label>
                  );
                })}
              </div>

              {/* Method-specific Parameters */}
              {method === 'idw' && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                      <span>Distance Power (p)</span>
                      <span className="font-mono-tabular text-sky-300">{idwPower.toFixed(1)}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={4}
                      step={0.5}
                      value={idwPower}
                      onChange={(e) => setIdwPower(parseFloat(e.target.value))}
                      className="w-full accent-sky-500"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                      <span>Max Search Neighbors</span>
                      <span className="font-mono-tabular text-sky-300">{maxNeighbors}</span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={24}
                      step={1}
                      value={maxNeighbors}
                      onChange={(e) => setMaxNeighbors(parseInt(e.target.value, 10))}
                      className="w-full accent-sky-500"
                    />
                  </div>
                </div>
              )}

              {method === 'kriging' && (
                <div className="space-y-2.5 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">
                        Semivariogram Model
                      </label>
                      <select
                        value={variogramModel}
                        onChange={(e) => setVariogramModel(e.target.value as VariogramModelType)}
                        className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
                      >
                        <option value="spherical">Spherical</option>
                        <option value="exponential">Exponential</option>
                        <option value="gaussian">Gaussian</option>
                      </select>
                    </div>
                    <div className="flex flex-col justify-end gap-1.5">
                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={autoFitVariogram}
                          onChange={(e) => setAutoFitVariogram(e.target.checked)}
                          className="accent-emerald-500"
                        />
                        <span>Auto-fit Nugget / Sill / Range</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={showUncertainty}
                          onChange={(e) => setShowUncertainty(e.target.checked)}
                          className="accent-amber-500"
                        />
                        <span>Output Prediction Std Error (σ)</span>
                      </label>
                    </div>
                  </div>

                  {!autoFitVariogram && (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Nugget</label>
                        <input
                          type="number"
                          step="any"
                          min={0}
                          value={nugget}
                          onChange={(e) => setNugget(Math.max(0, parseFloat(e.target.value) || 0))}
                          className="w-full px-2 py-1 rounded bg-[#07090E] border border-slate-700 text-xs font-mono-tabular text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Sill</label>
                        <input
                          type="number"
                          step="any"
                          min={0.0001}
                          value={sill}
                          onChange={(e) => setSill(Math.max(0.0001, parseFloat(e.target.value) || 1))}
                          className="w-full px-2 py-1 rounded bg-[#07090E] border border-slate-700 text-xs font-mono-tabular text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Range (m)</label>
                        <input
                          type="number"
                          step="any"
                          min={5}
                          value={rangeMeters}
                          onChange={(e) => setRangeMeters(Math.max(5, parseFloat(e.target.value) || 50))}
                          className="w-full px-2 py-1 rounded bg-[#07090E] border border-slate-700 text-xs font-mono-tabular text-white"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {method === 'kde' && (
                <div>
                  <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                    <span>Search Radius / Bandwidth</span>
                    <span className="font-mono-tabular text-sky-300">
                      {kdeBandwidthMeters === 0 ? 'Auto (18% extent)' : `${kdeBandwidthMeters} m`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2500}
                    step={25}
                    value={kdeBandwidthMeters}
                    onChange={(e) => setKdeBandwidthMeters(parseInt(e.target.value, 10))}
                    className="w-full accent-sky-500"
                  />
                </div>
              )}
            </div>

            {/* Symbology & Resolution */}
            <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-display font-semibold text-slate-200 uppercase tracking-wide">
                  <Sliders className="w-3.5 h-3.5 text-sky-400" />
                  <span>3. Raster Grid &amp; Symbology</span>
                </div>

                {/* Surface Fill Mode: Raster + Contours vs Contours Only */}
                <div className="inline-flex rounded border border-slate-700 bg-[#07090E] p-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickRestyle(colorRamp, opacity, showContours, {
                        nextShowRaster: true,
                      })
                    }
                    className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                      showRaster
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Raster + Contours
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickRestyle(colorRamp, opacity, true, {
                        nextShowRaster: false,
                      })
                    }
                    className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                      !showRaster
                        ? 'bg-amber-600 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Contours Only
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-[10px] text-slate-400">Color Ramp Shades</label>
                    <button
                      type="button"
                      onClick={() =>
                        handleQuickRestyle(colorRamp, opacity, showContours, {
                          nextReversed: !reverseColorRamp,
                        })
                      }
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium cursor-pointer transition-colors ${
                        reverseColorRamp
                          ? 'bg-sky-600/25 border-sky-400 text-sky-200'
                          : 'bg-[#07090E] border-slate-700 text-slate-300 hover:text-white'
                      }`}
                      title="Reverse color ramp shades (Left to Right / Right to Left)"
                    >
                      <ArrowLeftRight className="w-3 h-3" />
                      <span>{reverseColorRamp ? 'R → L Reversed' : 'L → R Normal'}</span>
                    </button>
                  </div>

                  <select
                    value={colorRamp}
                    onChange={(e) =>
                      handleQuickRestyle(e.target.value as ColorRampId, opacity, showContours)
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white"
                  >
                    {COLOR_RAMPS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>

                  <div
                    className="h-3 w-full rounded border border-slate-700"
                    style={{ background: getColorRampCssGradient(colorRamp, reverseColorRamp) }}
                  />

                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        handleQuickRestyle(colorRamp, opacity, showContours, {
                          nextReversed: false,
                        })
                      }
                      className={`py-0.5 px-1.5 rounded border text-[10px] font-medium cursor-pointer ${
                        !reverseColorRamp
                          ? 'bg-sky-600/25 border-sky-400 text-sky-200'
                          : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      Left → Right (Min→Max)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleQuickRestyle(colorRamp, opacity, showContours, {
                          nextReversed: true,
                        })
                      }
                      className={`py-0.5 px-1.5 rounded border text-[10px] font-medium cursor-pointer ${
                        reverseColorRamp
                          ? 'bg-sky-600/25 border-sky-400 text-sky-200'
                          : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      Right → Left (Reversed)
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div>
                    <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                      <span>Grid Resolution</span>
                      <span className="font-mono-tabular text-slate-200">{gridCols} cols</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {[48, 64, 96].map((res) => (
                        <button
                          key={res}
                          type="button"
                          onClick={() => setGridCols(res)}
                          className={`py-1 rounded text-[11px] border cursor-pointer ${
                            gridCols === res
                              ? 'bg-sky-600 border-sky-400 text-white'
                              : 'bg-[#07090E] border-slate-700 text-slate-300'
                          }`}
                        >
                          {res === 48 ? 'Fast (48)' : res === 64 ? 'Std (64)' : 'Fine (96)'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                      <span>Raster Overlay Opacity</span>
                      <span className="font-mono-tabular text-slate-200">
                        {showRaster ? `${Math.round(opacity * 100)}%` : 'Hidden (Contours Only)'}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={1}
                      step={0.05}
                      disabled={!showRaster}
                      value={opacity}
                      onChange={(e) =>
                        handleQuickRestyle(colorRamp, parseFloat(e.target.value), showContours)
                      }
                      className="w-full accent-sky-500 disabled:opacity-40"
                    />
                  </div>
                </div>
              </div>

              {/* Topographic Contour Map (Altitude MSL) Quick Preset */}
              <div className="p-2.5 rounded bg-amber-950/20 border border-amber-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <Mountain className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-amber-200 flex items-center gap-1.5">
                      <span>Topographic Contour Map (Altitude MSL)</span>
                      {(fieldId === '__elevation' || fieldId === '__track_ele') &&
                        contourStyle === 'topo' &&
                        showContours && (
                          <span className="px-1.5 py-0.2 rounded bg-amber-500/25 border border-amber-400/50 text-[9px] text-amber-200">
                            Active
                          </span>
                        )}
                    </div>
                    <p className="text-[10px] text-slate-300 leading-snug">
                      Uses Z = Altitude (m MSL), 0 m sea-level datum, and cartographic brown index/minor contours ({Math.max(waypointElevCount, trackElevCount)} MSL pts available).
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={waypointElevCount < 3 && trackElevCount < 3}
                    onClick={() => handleActivateTopoMslPreset(true, false)}
                    className="px-2.5 py-1.5 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-semibold text-white cursor-pointer whitespace-nowrap"
                    title="Build topographic elevation map with terrain shading and MSL contours"
                  >
                    Topo + Terrain
                  </button>
                  <button
                    type="button"
                    disabled={waypointElevCount < 3 && trackElevCount < 3}
                    onClick={() => handleActivateTopoMslPreset(true, true)}
                    className="px-2.5 py-1.5 rounded bg-[#07090E] hover:bg-slate-800 border border-amber-500/50 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-semibold text-amber-300 cursor-pointer whitespace-nowrap"
                    title="Build pure topographic contour lines without raster fill"
                  >
                    Topo Lines Only
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-1.5 border-t border-slate-800/80">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-200 font-medium cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showContours}
                      onChange={(e) => handleQuickRestyle(colorRamp, opacity, e.target.checked)}
                      className="accent-sky-500"
                    />
                    <span>Create Contour Values from Z</span>
                  </label>

                  {showContours && (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="inline-flex rounded border border-slate-700 bg-[#07090E] p-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setContourStyle('standard');
                            rebuildActiveContours({ nextStyle: 'standard' });
                          }}
                          className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                            contourStyle === 'standard'
                              ? 'bg-sky-600 text-white'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          Standard Lines
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setContourStyle('topo');
                            rebuildActiveContours({ nextStyle: 'topo' });
                          }}
                          className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                            contourStyle === 'topo'
                              ? 'bg-amber-600 text-white'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          Topographic (Brown)
                        </button>
                      </div>

                      <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={showContourLabels}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setShowContourLabels(next);
                            rebuildActiveContours({ nextShowLabels: next });
                          }}
                          className="accent-emerald-500"
                        />
                        <span>Label Z-Values</span>
                      </label>
                    </div>
                  )}
                </div>

                {showContours && (
                  <div className="p-2.5 rounded bg-[#07090E] border border-slate-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-sky-300">
                        Contour Interval Method
                      </span>
                      <div className="inline-flex rounded border border-slate-700 bg-[#111722] p-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setContourMode('step');
                            rebuildActiveContours({ nextMode: 'step' });
                          }}
                          className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                            contourMode === 'step'
                              ? 'bg-sky-600 text-white'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          Specified Z Interval
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setContourMode('count');
                            rebuildActiveContours({ nextMode: 'count' });
                          }}
                          className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                            contourMode === 'count'
                              ? 'bg-sky-600 text-white'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          Equal Count
                        </button>
                      </div>
                    </div>

                    {contourMode === 'step' ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                              <span>
                                Z Interval (ΔZ
                                {method === 'kde'
                                  ? ' pts/ha'
                                  : selectedFieldMeta?.unitLabel
                                    ? ` ${selectedFieldMeta.unitLabel}`
                                    : ''}
                                )
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setContourStepAuto(true);
                                  setContourStepInput(String(suggestedContourStep));
                                  rebuildActiveContours({
                                    nextMode: 'step',
                                    nextStep: suggestedContourStep,
                                  });
                                }}
                                className={`px-1.5 py-0.2 rounded text-[9px] font-semibold cursor-pointer ${
                                  contourStepAuto
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                    : 'bg-slate-800 text-slate-300 hover:text-white'
                                }`}
                              >
                                Auto ({suggestedContourStep})
                              </button>
                            </div>
                            <input
                              type="number"
                              min={0.0001}
                              step="any"
                              value={contourStepInput}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setContourStepAuto(false);
                                setContourStepInput(raw);
                                const num = Number(raw);
                                if (Number.isFinite(num) && num > 0) {
                                  rebuildActiveContours({ nextMode: 'step', nextStep: num });
                                }
                              }}
                              placeholder="e.g. 5"
                              className="w-full px-2.5 py-1 rounded bg-[#111722] border border-slate-700 text-xs font-mono-tabular text-white focus:outline-none focus:border-sky-500"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">
                              Base / Datum Z Value
                            </label>
                            <input
                              type="number"
                              step="any"
                              value={contourBaseInput}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setContourBaseInput(raw);
                                const num = Number(raw);
                                if (Number.isFinite(num)) {
                                  rebuildActiveContours({ nextMode: 'step', nextBase: num });
                                }
                              }}
                              placeholder="0"
                              className="w-full px-2.5 py-1 rounded bg-[#111722] border border-slate-700 text-xs font-mono-tabular text-white focus:outline-none focus:border-sky-500"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1 text-[10px]">
                          <span className="text-slate-500 mr-0.5">Quick step:</span>
                          {Array.from(
                            new Set([
                              Number((suggestedContourStep * 0.5).toPrecision(3)),
                              suggestedContourStep,
                              Number((suggestedContourStep * 2).toPrecision(3)),
                            ])
                          )
                            .filter((v) => v > 0)
                            .map((presetStep) => (
                              <button
                                key={presetStep}
                                type="button"
                                onClick={() => {
                                  setContourStepAuto(false);
                                  setContourStepInput(String(presetStep));
                                  rebuildActiveContours({
                                    nextMode: 'step',
                                    nextStep: presetStep,
                                  });
                                }}
                                className={`px-1.5 py-0.5 rounded border font-mono-tabular cursor-pointer ${
                                  parsedContourStep === presetStep
                                    ? 'bg-sky-600/30 border-sky-400 text-sky-200'
                                    : 'bg-[#111722] border-slate-800 text-slate-300 hover:text-white'
                                }`}
                              >
                                Δ{presetStep}
                              </button>
                            ))}
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-300">
                        <span className="text-slate-400">Contour Count:</span>
                        {[5, 7, 10, 15].map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => {
                              setContourIntervals(cnt);
                              rebuildActiveContours({ nextMode: 'count', nextCount: cnt });
                            }}
                            className={`px-2 py-0.5 rounded border text-[11px] cursor-pointer ${
                              contourIntervals === cnt
                                ? 'bg-sky-600 border-sky-400 text-white'
                                : 'bg-[#111722] border-slate-700 text-slate-300'
                            }`}
                          >
                            {cnt}
                          </button>
                        ))}
                        <input
                          type="number"
                          min={2}
                          max={40}
                          value={contourIntervals}
                          onChange={(e) => {
                            const val = Math.max(2, Math.min(40, parseInt(e.target.value, 10) || 7));
                            setContourIntervals(val);
                            rebuildActiveContours({ nextMode: 'count', nextCount: val });
                          }}
                          className="w-14 px-2 py-0.5 rounded bg-[#111722] border border-slate-700 text-[11px] font-mono-tabular text-white"
                          title="Custom number of equal-spaced contour levels"
                        />
                      </div>
                    )}

                    {previewContourPlan && (
                      <div className="pt-1 border-t border-slate-800/80 text-[10px] font-mono-tabular text-slate-300">
                        {previewContourPlan.levels.length === 0 ? (
                          <span className="text-amber-300">
                            No contour crossings in Z range [{previewZRange?.min.toFixed(2)} ..{' '}
                            {previewZRange?.max.toFixed(2)}] — try a smaller ΔZ interval.
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-slate-400">
                              Z Levels ({previewContourPlan.levels.length}
                              {previewContourPlan.truncated ? ' capped' : ''}):
                            </span>
                            {previewContourPlan.levels.slice(0, 8).map((lvl, i) => (
                              <span
                                key={i}
                                className={`px-1 py-0.2 rounded border ${
                                  previewContourPlan.indexMask[i]
                                    ? 'bg-sky-500/20 border-sky-400/50 text-sky-200 font-semibold'
                                    : 'bg-[#111722] border-slate-800 text-slate-300'
                                }`}
                              >
                                {formatContourValue(lvl, previewContourPlan.effectiveStep)}
                              </span>
                            ))}
                            {previewContourPlan.levels.length > 8 && (
                              <span className="text-slate-400">
                                … +{previewContourPlan.levels.length - 8} more (max{' '}
                                {formatContourValue(
                                  previewContourPlan.levels[previewContourPlan.levels.length - 1],
                                  previewContourPlan.effectiveStep
                                )}
                                )
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {errorMsg && (
              <div className="p-2.5 rounded bg-rose-950/60 border border-rose-500/50 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            <button
              type="button"
              onClick={handleRun}
              disabled={
                activeSampleCount < (method === 'kde' ? 2 : 3) ||
                (clipMode !== 'none' && maskPreview.rings.length === 0)
              }
              className={`w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded disabled:opacity-40 disabled:cursor-not-allowed text-xs sm:text-sm font-semibold text-white cursor-pointer transition-colors ${
                !showRaster && showContours && contourStyle === 'topo'
                  ? 'bg-amber-600 hover:bg-amber-500'
                  : 'bg-emerald-600 hover:bg-emerald-500'
              }`}
            >
              {!showRaster && showContours && contourStyle === 'topo' ? (
                <Mountain className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4" />
              )}
              <span>
                {!showRaster && showContours && contourStyle === 'topo'
                  ? 'Generate Topographic Contours from Z & Apply to Map'
                  : 'Run Spatial Analysis & Apply to Map'}
              </span>
            </button>
          </div>

          {/* Right Column: Variogram Chart + Cross-Validation & Active Surface */}
          <div className="lg:col-span-5 space-y-4">
            {/* Semivariogram SVG Chart when Kriging */}
            {method === 'kriging' && (
              <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-display font-semibold text-slate-200">
                    Empirical &amp; Fitted Semivariogram
                  </span>
                  <span className="font-mono-tabular text-slate-400">
                    {variogramModel}
                  </span>
                </div>

                {previewVariogram && previewVariogram.lags.length > 0 ? (
                  (() => {
                    const lags = previewVariogram.lags;
                    const maxD = Math.max(effRange * 1.15, lags[lags.length - 1].distMeters, 10);
                    const maxG = Math.max(
                      effSill * 1.15,
                      ...lags.map((l) => l.semivariance),
                      1e-4
                    );
                    const W = 300;
                    const H = 132;
                    const padL = 36;
                    const padB = 22;
                    const padR = 10;
                    const padT = 10;
                    const plotW = W - padL - padR;
                    const plotH = H - padT - padB;

                    const curvePts: string[] = [];
                    for (let i = 0; i <= 40; i++) {
                      const d = (i / 40) * maxD;
                      const g = variogramGamma(d, variogramModel, effNugget, effSill, effRange);
                      const px = padL + (d / maxD) * plotW;
                      const py = padT + plotH - (g / maxG) * plotH;
                      curvePts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
                    }

                    return (
                      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-36 bg-[#07090E] rounded border border-slate-800">
                        {/* Grid lines */}
                        <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#334155" strokeWidth="1" />
                        <line x1={padL} y1={padT + plotH} x2={padL + plotW} y2={padT + plotH} stroke="#334155" strokeWidth="1" />
                        {/* Model curve */}
                        <polyline
                          fill="none"
                          stroke="#34D399"
                          strokeWidth="2"
                          points={curvePts.join(' ')}
                        />
                        {/* Empirical lag dots */}
                        {lags.map((lag, idx) => {
                          const cx = padL + (lag.distMeters / maxD) * plotW;
                          const cy = padT + plotH - (lag.semivariance / maxG) * plotH;
                          return (
                            <circle
                              key={idx}
                              cx={cx}
                              cy={cy}
                              r="3.2"
                              fill="#38BDF8"
                              stroke="#07090E"
                              strokeWidth="1"
                            />
                          );
                        })}
                        <text x={padL - 4} y={padT + 8} textAnchor="end" fontSize="8" fill="#94A3B8">
                          {maxG.toFixed(1)}
                        </text>
                        <text x={padL - 4} y={padT + plotH} textAnchor="end" fontSize="8" fill="#94A3B8">
                          0
                        </text>
                        <text x={padL + plotW} y={H - 5} textAnchor="end" fontSize="8" fill="#94A3B8">
                          Lag h ({Math.round(maxD)} m)
                        </text>
                      </svg>
                    );
                  })()
                ) : (
                  <div className="p-4 text-center text-[11px] text-slate-500 bg-[#07090E] rounded border border-slate-800">
                    Select 3+ numeric sample points to inspect the semivariogram.
                  </div>
                )}

                <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono-tabular text-slate-300 bg-[#07090E] p-2 rounded border border-slate-800">
                  <div>
                    <span className="text-slate-500">Nugget:</span> {effNugget.toFixed(2)}
                  </div>
                  <div>
                    <span className="text-slate-500">Sill:</span> {effSill.toFixed(2)}
                  </div>
                  <div>
                    <span className="text-slate-500">Range:</span> {Math.round(effRange)}m
                  </div>
                </div>
              </div>
            )}

            {/* Active Raster Surface Diagnostics & Export */}
            <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11px] font-display font-semibold text-slate-200 uppercase tracking-wide">
                  <Layers className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Active Map Surface</span>
                </div>
                {activeOverlay && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateActiveOverlay({
                          ...activeOverlay,
                          visible: !activeOverlay.visible,
                        })
                      }
                      title={activeOverlay.visible ? 'Hide Surface' : 'Show Surface'}
                      className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    >
                      {activeOverlay.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateActiveOverlay(null)}
                      title="Remove Surface from Map"
                      className="p-1 rounded bg-slate-800 hover:bg-rose-950/60 text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {!activeOverlay || !activeStats ? (
                <div className="p-4 text-center text-xs text-slate-400 bg-[#07090E] rounded border border-slate-800">
                  No interpolated surface rendered yet. Configure parameters on the left and click{' '}
                  <strong className="text-emerald-300">Run Spatial Analysis</strong>.
                </div>
              ) : (
                <>
                  <div className="text-xs font-semibold text-white truncate">{activeOverlay.title}</div>
                  {activeOverlay.maskSummary && (
                    <div className="text-[10px] font-mono-tabular text-sky-300 truncate">
                      Mask: {activeOverlay.maskSummary}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-1.5 p-2 rounded bg-[#07090E] border border-slate-800 text-[11px] font-mono-tabular">
                    <div>
                      <span className="text-slate-500">Min Z:</span>{' '}
                      <span className="text-sky-300">{activeStats.minPredicted.toFixed(2)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Max Z:</span>{' '}
                      <span className="text-amber-300">{activeStats.maxPredicted.toFixed(2)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Grid:</span>{' '}
                      <span className="text-slate-200">
                        {activeOverlay.cols}×{activeOverlay.rows}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Cell:</span>{' '}
                      <span className="text-slate-200">{activeOverlay.cellSizeMeters.toFixed(1)} m</span>
                    </div>
                    {activeStats.rmse !== null && (
                      <>
                        <div>
                          <span className="text-slate-500">LOOCV RMSE:</span>{' '}
                          <span className="text-emerald-300">{activeStats.rmse.toFixed(3)}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">MAE:</span>{' '}
                          <span className="text-emerald-300">{activeStats.mae?.toFixed(3)}</span>
                        </div>
                        <div className="col-span-2">
                          <span className="text-slate-500">Cross-Val R²:</span>{' '}
                          <span className="text-emerald-300">
                            {activeStats.r2 !== null ? activeStats.r2.toFixed(3) : '—'}
                          </span>
                          <span className="text-slate-500"> ({activeStats.sampleCount} samples)</span>
                        </div>
                      </>
                    )}
                    {activeOverlay.showContours && (
                      <div className="col-span-2 pt-1 border-t border-slate-800/70">
                        <div className="flex items-center justify-between gap-2 text-[10px]">
                          <span className="text-slate-500">
                            Contours:{' '}
                            <span className="text-sky-300 font-semibold">
                              {activeOverlay.contourLevels?.length ??
                                new Set(activeOverlay.contours.map((c) => c.level)).size}{' '}
                              levels ({activeOverlay.contours.length} lines)
                            </span>
                          </span>
                          {activeOverlay.contourIntervalStep && (
                            <span className="text-emerald-300">
                              ΔZ = {formatContourValue(activeOverlay.contourIntervalStep, activeOverlay.contourIntervalStep)}
                              {activeOverlay.unitLabel ? ` ${activeOverlay.unitLabel}` : ''}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `spatial_${activeOverlay.method}_grid.asc`,
                          exportSpatialGridToEsriAscii(activeOverlay),
                          'text/plain'
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded bg-[#07090E] hover:bg-slate-800 border border-slate-700 text-[11px] font-medium text-sky-300 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>ASCII Grid (.asc)</span>
                    </button>
                    <button
                      type="button"
                      disabled={activeOverlay.contours.length === 0}
                      onClick={() =>
                        downloadTextFile(
                          `spatial_${activeOverlay.method}_contours.geojson`,
                          exportContoursToGeoJson(activeOverlay),
                          'application/geo+json'
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded bg-[#07090E] hover:bg-slate-800 border border-slate-700 disabled:opacity-40 text-[11px] font-medium text-emerald-300 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Contours (.geojson)</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
