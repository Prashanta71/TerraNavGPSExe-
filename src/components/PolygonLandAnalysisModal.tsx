import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Building2,
  Check,
  Crosshair,
  Download,
  Droplets,
  Home,
  Loader2,
  MapPin,
  Move,
  Pencil,
  Pentagon,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Route as RouteIcon,
  ScanSearch,
  Sparkles,
  Sprout,
  Table2,
  Trash2,
  TreePine,
  Trees,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AttributeFieldType,
  CustomAttributeField,
  SpatialLayerTarget,
  SurveyAttributesMap,
  SurveyPolygon,
  Waypoint,
  WaypointSymbol,
} from '../types/gis';
import { formatAreaMetrics, formatCompactArea, formatDistance } from '../utils/gisMath';
import {
  SATELLITE_IMAGERY_SOURCE_OPTIONS,
  captureTrainingSampleFromPreview,
  countSurveyWaypointsInsidePolygon,
  exportLandAnalysisCsv,
  loadLandTrainingSamples,
  mapDetectedCategoryToWaypointSymbol,
  preparePolygonSatelliteCrop,
  runPolygonLandUseAnalysis,
  saveLandTrainingSamples,
  updateTrainingSampleFromPreview,
  type DetectedFeatureCategory,
  type LandCoverCategoryId,
  type LandTrainingSample,
  type PolygonLandAnalysisResult,
  type SatelliteImagerySourceId,
  type StitchedPolygonSatelliteCrop,
  type TrainingSampleCategory,
} from '../utils/polygonLandAnalysis';

interface PolygonLandAnalysisModalProps {
  open: boolean;
  onClose: () => void;
  polygons: SurveyPolygon[];
  waypoints: Waypoint[];
  initialPolygonId?: string | null;
  waybackRelease?: { releaseId: string; dateLabel: string } | null;
  onAddAttributeSchemaField?: (
    layer: SpatialLayerTarget,
    labelRaw: string,
    type: AttributeFieldType
  ) => CustomAttributeField | null;
  onSavePolygonAttributes?: (
    polygonId: string,
    updates: Partial<Pick<SurveyPolygon, 'attributes'>>
  ) => Promise<void>;
  onAddDetectedWaypoints?: (
    items: Array<{
      name: string;
      description: string;
      symbol: WaypointSymbol;
      latitude: number;
      longitude: number;
    }>
  ) => Promise<number>;
  onZoomTo?: (lat: number, lng: number, zoom?: number) => void;
}

const LAND_COVER_COLORS: Record<LandCoverCategoryId, string> = {
  built_up: '#F97316',
  vacant_open: '#EAB308',
  agricultural: '#84CC16',
  forest_trees: '#10B981',
  water: '#38BDF8',
  roads: '#94A3B8',
  other: '#A855F7',
};

const FEATURE_PIN_STYLE: Record<
  DetectedFeatureCategory,
  { color: string; shortLabel: string; groupName: string }
> = {
  house: { color: '#FB7185', shortLabel: 'House', groupName: 'Houses' },
  building: { color: '#F97316', shortLabel: 'Bldg', groupName: 'Other Bldgs' },
  tree: { color: '#22C55E', shortLabel: 'Tree', groupName: 'Trees' },
  vacant: { color: '#FACC15', shortLabel: 'Vacant', groupName: 'Vacant' },
  agricultural: { color: '#A3E635', shortLabel: 'Agri', groupName: 'Agri/Fields' },
  forest: { color: '#14B8A6', shortLabel: 'Forest', groupName: 'Forest' },
  water: { color: '#38BDF8', shortLabel: 'Water', groupName: 'Water' },
};

const TRAINING_CLASS_OPTIONS: Array<{
  id: TrainingSampleCategory;
  label: string;
  color: string;
  defaultNote: string;
}> = [
  { id: 'house', label: 'House', color: '#FB7185', defaultNote: 'House roof' },
  { id: 'building', label: 'Building', color: '#F97316', defaultNote: 'Shed / Bldg' },
  { id: 'tree', label: 'Tree', color: '#22C55E', defaultNote: 'Tree crown' },
  { id: 'agricultural', label: 'Agri / Field', color: '#A3E635', defaultNote: 'Crop field' },
  { id: 'vacant', label: 'Vacant', color: '#FACC15', defaultNote: 'Vacant open plot' },
  { id: 'forest', label: 'Forest', color: '#14B8A6', defaultNote: 'Dense woodland' },
  { id: 'water', label: 'Water', color: '#38BDF8', defaultNote: 'Pond / water' },
  { id: 'road', label: 'Road / Path', color: '#CBD5E1', defaultNote: 'Road / track' },
];

const TRAINING_CLASS_META: Record<
  TrainingSampleCategory,
  { label: string; color: string; defaultNote: string }
> = TRAINING_CLASS_OPTIONS.reduce(
  (acc, item) => {
    acc[item.id] = { label: item.label, color: item.color, defaultNote: item.defaultNote };
    return acc;
  },
  {} as Record<TrainingSampleCategory, { label: string; color: string; defaultNote: string }>
);

export const PolygonLandAnalysisModal: React.FC<PolygonLandAnalysisModalProps> = ({
  open,
  onClose,
  polygons,
  waypoints,
  initialPolygonId = null,
  waybackRelease = null,
  onAddAttributeSchemaField,
  onSavePolygonAttributes,
  onAddDetectedWaypoints,
  onZoomTo,
}) => {
  const validPolygons = useMemo(
    () => polygons.filter((p) => p.vertices.length >= 3),
    [polygons]
  );

  const [selectedPolygonId, setSelectedPolygonId] = useState<string>('');
  const [useWaybackImagery, setUseWaybackImagery] = useState<boolean>(false);
  const [sourcePreference, setSourcePreference] = useState<SatelliteImagerySourceId>('auto');
  const [previewCrop, setPreviewCrop] = useState<StitchedPolygonSatelliteCrop | null>(null);
  const [loadingPreview, setLoadingPreview] = useState<boolean>(false);
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resultsByKey, setResultsByKey] = useState<Record<string, PolygonLandAnalysisResult>>({});
  const [visiblePinCats, setVisiblePinCats] = useState<Record<DetectedFeatureCategory, boolean>>({
    house: true,
    building: true,
    tree: true,
    vacant: true,
    agricultural: true,
    forest: true,
    water: true,
  });
  const [hoveredPinId, setHoveredPinId] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [savingAttrs, setSavingAttrs] = useState<boolean>(false);
  const [savingWaypoints, setSavingWaypoints] = useState<boolean>(false);

  // Interactive Training Sample, Zoom/Pan, and Undo/Redo state
  const [cropToolMode, setCropToolMode] = useState<'sample' | 'pan' | 'inspect'>('sample');
  const [activeTrainingCat, setActiveTrainingCat] = useState<TrainingSampleCategory>('house');
  const [trainingNote, setTrainingNote] = useState<string>('');
  const [trainingSamples, setTrainingSamples] = useState<LandTrainingSample[]>(() =>
    loadLandTrainingSamples()
  );
  const [sampleUndoStack, setSampleUndoStack] = useState<LandTrainingSample[][]>([]);
  const [sampleRedoStack, setSampleRedoStack] = useState<LandTrainingSample[][]>([]);
  const [includeRegionalSamples, setIncludeRegionalSamples] = useState<boolean>(true);
  const [sampleErrorMsg, setSampleErrorMsg] = useState<string | null>(null);
  const [cropZoom, setCropZoom] = useState<number>(1);
  const [cropOrigin, setCropOrigin] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [panDragState, setPanDragState] = useState<{
    startClientX: number;
    startClientY: number;
    startOriginX: number;
    startOriginY: number;
  } | null>(null);
  const [dragBox, setDragBox] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const [editingSampleDraft, setEditingSampleDraft] = useState<{
    id: string;
    category: TrainingSampleCategory;
    label: string;
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
    previewPatchUrl: string;
    previewAvgHex: string;
  } | null>(null);
  const [savingEditedSample, setSavingEditedSample] = useState<boolean>(false);
  const [refreshingPatches, setRefreshingPatches] = useState<boolean>(false);
  const [sampleTransformDrag, setSampleTransformDrag] = useState<{
    sampleId: string;
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se';
    startPt: { xPct: number; yPct: number };
    origBox: { xPct: number; yPct: number; wPct: number; hPct: number };
  } | null>(null);
  const cropStageRef = useRef<HTMLDivElement | null>(null);

  const selectedPolygon = useMemo(
    () => validPolygons.find((p) => p.id === selectedPolygonId) ?? validPolygons[0] ?? null,
    [validPolygons, selectedPolygonId]
  );

  const activeReleaseId = useWaybackImagery && waybackRelease ? waybackRelease.releaseId : null;
  const cacheKey = selectedPolygon
    ? `${selectedPolygon.id}:${activeReleaseId ?? sourcePreference}`
    : '';
  const result = cacheKey ? resultsByKey[cacheKey] ?? null : null;

  const waypointsInside = useMemo(
    () =>
      selectedPolygon ? countSurveyWaypointsInsidePolygon(selectedPolygon, waypoints) : [],
    [selectedPolygon, waypoints]
  );

  const polygonSamples = useMemo(
    () =>
      selectedPolygon
        ? trainingSamples.filter((s) => s.polygonId === selectedPolygon.id)
        : [],
    [trainingSamples, selectedPolygon]
  );

  const otherPolygonSamples = useMemo(
    () =>
      selectedPolygon
        ? trainingSamples.filter((s) => s.polygonId !== selectedPolygon.id)
        : [],
    [trainingSamples, selectedPolygon]
  );

  const activeSamplesForAnalysis = useMemo(
    () =>
      includeRegionalSamples
        ? [...polygonSamples, ...otherPolygonSamples].slice(0, 12)
        : polygonSamples.slice(0, 12),
    [includeRegionalSamples, polygonSamples, otherPolygonSamples]
  );

  useEffect(() => {
    saveLandTrainingSamples(trainingSamples);
  }, [trainingSamples]);

  const executeAnalysis = useCallback(
    async (
      poly: SurveyPolygon,
      releaseId: string | null,
      releaseLabel?: string,
      cropOverride?: StitchedPolygonSatelliteCrop | null,
      samplesOverride?: LandTrainingSample[]
    ) => {
      setAnalyzing(true);
      setErrorMsg(null);
      setSavedNotice(null);
      try {
        const insideWps = countSurveyWaypointsInsidePolygon(poly, waypoints);
        const samplesToUse =
          samplesOverride ??
          (includeRegionalSamples
            ? [
                ...trainingSamples.filter((s) => s.polygonId === poly.id),
                ...trainingSamples.filter((s) => s.polygonId !== poly.id),
              ]
            : trainingSamples.filter((s) => s.polygonId === poly.id));
        const analysisRes = await runPolygonLandUseAnalysis(poly, insideWps, {
          waybackReleaseId: releaseId,
          sourcePreference,
          imagerySourceLabel: releaseId
            ? `Esri Wayback (${releaseLabel || releaseId})`
            : cropOverride
              ? `${cropOverride.sourceLabel} (Z${cropOverride.zoomUsed})`
              : undefined,
          trainingSamples: samplesToUse,
          preparedCrop: cropOverride ?? null,
        });
        const k = `${poly.id}:${releaseId ?? sourcePreference}`;
        setResultsByKey((prev) => ({ ...prev, [k]: analysisRes }));
        setCropToolMode('inspect');
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to complete polygon land-use analysis.'
        );
      } finally {
        setAnalyzing(false);
      }
    },
    [waypoints, trainingSamples, includeRegionalSamples, sourcePreference]
  );

  // Sync initial selection when modal opens
  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setSampleErrorMsg(null);
    setSavedNotice(null);
    setHoveredPinId(null);
    setDragBox(null);
    setPanDragState(null);
    setEditingSampleDraft(null);
    setSampleTransformDrag(null);
    setCropZoom(1);
    setCropOrigin({ x: 0, y: 0 });
    const target =
      (initialPolygonId && validPolygons.find((p) => p.id === initialPolygonId)) ||
      validPolygons[0] ||
      null;
    if (target) {
      setSelectedPolygonId(target.id);
    } else {
      setSelectedPolygonId('');
    }
    setUseWaybackImagery(false);
    setSourcePreference('auto');
  }, [open, initialPolygonId, validPolygons]);

  // Load crisp satellite preview crop whenever polygon or imagery version changes (manual scan only—never auto-scan)
  useEffect(() => {
    if (!open || !selectedPolygon) {
      setPreviewCrop(null);
      return;
    }

    let cancelled = false;
    setLoadingPreview(true);
    setErrorMsg(null);
    setSampleErrorMsg(null);
    setDragBox(null);
    setPanDragState(null);
    setEditingSampleDraft(null);
    setSampleTransformDrag(null);
    setCropZoom(1);
    setCropOrigin({ x: 0, y: 0 });

    const existing = resultsByKey[cacheKey];
    setCropToolMode(existing ? 'inspect' : 'sample');

    preparePolygonSatelliteCrop(selectedPolygon, activeReleaseId, sourcePreference)
      .then((crop) => {
        if (cancelled) return;
        setPreviewCrop(crop);
        setLoadingPreview(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadingPreview(false);
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to load satellite imagery preview.'
        );
      });

    return () => {
      cancelled = true;
    };
    // Intentionally omit resultsByKey to avoid re-fetching crop after scan completes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedPolygon?.id, activeReleaseId, sourcePreference, cacheKey]);

  const clampCropOrigin = useCallback((ox: number, oy: number, z: number) => {
    const maxO = Math.max(0, 100 - 100 / z);
    return {
      x: Math.min(maxO, Math.max(0, ox)),
      y: Math.min(maxO, Math.max(0, oy)),
    };
  }, []);

  const applyCropZoom = useCallback(
    (nextZoomRaw: number, anchorRelX = 0.5, anchorRelY = 0.5) => {
      const nextZoom = Math.min(8, Math.max(1, Number(nextZoomRaw.toFixed(2))));
      setCropOrigin((prevOrigin) => {
        const worldX = prevOrigin.x + anchorRelX * (100 / cropZoom);
        const worldY = prevOrigin.y + anchorRelY * (100 / cropZoom);
        const nextX = worldX - anchorRelX * (100 / nextZoom);
        const nextY = worldY - anchorRelY * (100 / nextZoom);
        return clampCropOrigin(nextX, nextY, nextZoom);
      });
      setCropZoom(nextZoom);
    },
    [cropZoom, clampCropOrigin]
  );

  const handleCropZoomIn = useCallback(() => {
    const step = cropZoom < 2 ? 1.5 : 1.45;
    applyCropZoom(cropZoom * step, 0.5, 0.5);
  }, [cropZoom, applyCropZoom]);

  const handleCropZoomOut = useCallback(() => {
    const next = cropZoom / 1.45;
    applyCropZoom(next <= 1.08 ? 1 : next, 0.5, 0.5);
  }, [cropZoom, applyCropZoom]);

  const handleResetCropView = useCallback(() => {
    setCropZoom(1);
    setCropOrigin({ x: 0, y: 0 });
  }, []);

  // Attach non-passive wheel handler on the crop stage for smooth cursor-anchored Zoom In/Out
  useEffect(() => {
    const el = cropStageRef.current;
    if (!open || !el) return;
    const onWheel = (e: WheelEvent) => {
      if (!previewCrop) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      const factor = e.deltaY < 0 ? 1.25 : 0.8;
      const next = cropZoom * factor;
      applyCropZoom(next <= 1.05 ? 1 : next, relX, relY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [open, previewCrop, cropZoom, applyCropZoom]);

  const commitTrainingSamples = useCallback(
    (updater: (prev: LandTrainingSample[]) => LandTrainingSample[]) => {
      setTrainingSamples((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        setSampleUndoStack((u) => [...u.slice(-39), prev]);
        setSampleRedoStack([]);
        return next;
      });
    },
    []
  );

  const handleUndoSample = useCallback(() => {
    setSampleUndoStack((u) => {
      if (u.length === 0) return u;
      const previous = u[u.length - 1];
      setTrainingSamples((curr) => {
        setSampleRedoStack((r) => [...r.slice(-39), curr]);
        return previous;
      });
      setSavedNotice('Undid last training sample change.');
      return u.slice(0, -1);
    });
  }, []);

  const handleRedoSample = useCallback(() => {
    setSampleRedoStack((r) => {
      if (r.length === 0) return r;
      const restored = r[r.length - 1];
      setTrainingSamples((curr) => {
        setSampleUndoStack((u) => [...u.slice(-39), curr]);
        return restored;
      });
      setSavedNotice('Redid training sample change.');
      return r.slice(0, -1);
    });
  }, []);

  // Keyboard Ctrl+Z / Ctrl+Y inside Analyzer modal for Training Samples
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (sampleUndoStack.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          handleUndoSample();
        }
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        if (sampleRedoStack.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          handleRedoSample();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, sampleUndoStack.length, sampleRedoStack.length, handleUndoSample, handleRedoSample]);

  if (!open) return null;

  const filteredPins = result
    ? result.detectedFeatures.filter((f) => visiblePinCats[f.category])
    : [];

  const handleSaveToPolygonAttributes = async () => {
    if (!result || !selectedPolygon || !onSavePolygonAttributes) return;
    setSavingAttrs(true);
    setSavedNotice(null);
    try {
      const findPct = (cat: LandCoverCategoryId): number =>
        Number(
          (result.landCover.find((item) => item.category === cat)?.percentage ?? 0).toFixed(1)
        );

      const fieldsToEnsure: Array<{ label: string; type: AttributeFieldType }> = [
        { label: 'Houses Count', type: 'number' },
        { label: 'Other Buildings', type: 'number' },
        { label: 'Trees Count', type: 'number' },
        { label: 'Agri Plots', type: 'number' },
        { label: 'Vacant Spaces', type: 'number' },
        { label: 'Forest Patches', type: 'number' },
        { label: 'BuiltUp Pct', type: 'number' },
        { label: 'Vacant Pct', type: 'number' },
        { label: 'Agricultural Pct', type: 'number' },
        { label: 'Forest Trees Pct', type: 'number' },
        { label: 'Land Use Summary', type: 'text' },
      ];

      for (const f of fieldsToEnsure) {
        onAddAttributeSchemaField?.('polygon', f.label, f.type);
      }

      const nextAttributes: SurveyAttributesMap = {
        ...(selectedPolygon.attributes ?? {}),
        Houses_Count: result.counts.houses,
        Other_Buildings: result.counts.otherBuildings,
        Trees_Count: result.counts.trees,
        Agri_Plots: result.counts.agriculturalPlots,
        Vacant_Spaces: result.counts.vacantSpaces,
        Forest_Patches: result.counts.forestPatches,
        BuiltUp_Pct: findPct('built_up'),
        Vacant_Pct: findPct('vacant_open'),
        Agricultural_Pct: findPct('agricultural'),
        Forest_Trees_Pct: findPct('forest_trees'),
        Land_Use_Summary: result.summary.slice(0, 240),
      };

      await onSavePolygonAttributes(selectedPolygon.id, { attributes: nextAttributes });
      setSavedNotice('Counts & land-cover percentages saved to polygon attributes.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save attributes.');
    } finally {
      setSavingAttrs(false);
    }
  };

  const handleAddPinsAsWaypoints = async () => {
    if (!result || filteredPins.length === 0 || !onAddDetectedWaypoints) return;
    setSavingWaypoints(true);
    setSavedNotice(null);
    try {
      const added = await onAddDetectedWaypoints(
        filteredPins.map((pin) => ({
          name: `${pin.label} (${result.polygonName})`.slice(0, 80),
          description: `Auto-detected inside ${result.polygonName} via satellite analysis [${pin.category}]`,
          symbol: mapDetectedCategoryToWaypointSymbol(pin.category),
          latitude: pin.lat,
          longitude: pin.lng,
        }))
      );
      setSavedNotice(`Placed ${added} detected feature markers as waypoints inside ${result.polygonName}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to place waypoints.');
    } finally {
      setSavingWaypoints(false);
    }
  };

  const handleDownloadCsv = () => {
    if (!result) return;
    const csv = exportLandAnalysisCsv(result);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = result.polygonName.replace(/[^a-zA-Z0-9_-]+/g, '_');
    a.download = `${safeName}_land_use_counts.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const getStagePct = (clientX: number, clientY: number): { xPct: number; yPct: number } | null => {
    const el = cropStageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const relX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return {
      xPct: Math.max(0, Math.min(100, cropOrigin.x + relX * (100 / cropZoom))),
      yPct: Math.max(0, Math.min(100, cropOrigin.y + relY * (100 / cropZoom))),
    };
  };

  const handleCropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!previewCrop || !selectedPolygon || analyzing) return;

    const shouldPan =
      cropToolMode === 'pan' ||
      (cropToolMode === 'inspect' && cropZoom > 1) ||
      e.button === 1 ||
      (e.button === 0 && e.shiftKey);

    if (shouldPan) {
      if (cropZoom <= 1) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      setPanDragState({
        startClientX: e.clientX,
        startClientY: e.clientY,
        startOriginX: cropOrigin.x,
        startOriginY: cropOrigin.y,
      });
      return;
    }

    if (cropToolMode !== 'sample') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pt = getStagePct(e.clientX, e.clientY);
    if (!pt) return;
    setSampleErrorMsg(null);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if pointer capture not supported
    }
    setDragBox({
      startX: pt.xPct,
      startY: pt.yPct,
      curX: pt.xPct,
      curY: pt.yPct,
    });
  };

  const refreshDraftPatchFromCrop = async (nextDraft: {
    id: string;
    category: TrainingSampleCategory;
    label: string;
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
    previewPatchUrl: string;
    previewAvgHex: string;
  }) => {
    if (!previewCrop || !selectedPolygon) return;
    const existing = trainingSamples.find((s) => s.id === nextDraft.id);
    if (!existing) return;
    try {
      const updated = await updateTrainingSampleFromPreview(existing, {
        previewImageDataUrl: previewCrop.previewImageDataUrl,
        polygon: selectedPolygon,
        minNx: previewCrop.minNx,
        maxNx: previewCrop.maxNx,
        minNy: previewCrop.minNy,
        maxNy: previewCrop.maxNy,
        xPct: nextDraft.xPct,
        yPct: nextDraft.yPct,
        wPct: nextDraft.wPct,
        hPct: nextDraft.hPct,
        category: nextDraft.category,
        label: nextDraft.label,
      });
      setSampleErrorMsg(null);
      setEditingSampleDraft((cur) =>
        cur && cur.id === nextDraft.id
          ? {
              ...cur,
              xPct: updated.xPct,
              yPct: updated.yPct,
              wPct: updated.wPct,
              hPct: updated.hPct,
              previewPatchUrl: updated.patchDataUrl,
              previewAvgHex: updated.avgHex,
            }
          : cur
      );
    } catch (err) {
      setSampleErrorMsg(
        err instanceof Error ? err.message : 'Sample box must remain inside the polygon.'
      );
    }
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (sampleTransformDrag && editingSampleDraft && editingSampleDraft.id === sampleTransformDrag.sampleId) {
      const pt = getStagePct(e.clientX, e.clientY);
      if (!pt) return;
      const dx = pt.xPct - sampleTransformDrag.startPt.xPct;
      const dy = pt.yPct - sampleTransformDrag.startPt.yPct;
      const orig = sampleTransformDrag.origBox;

      if (sampleTransformDrag.mode === 'move') {
        const nextX = Math.max(orig.wPct / 2, Math.min(100 - orig.wPct / 2, orig.xPct + dx));
        const nextY = Math.max(orig.hPct / 2, Math.min(100 - orig.hPct / 2, orig.yPct + dy));
        setEditingSampleDraft((prev) => (prev ? { ...prev, xPct: nextX, yPct: nextY } : prev));
      } else {
        let left = orig.xPct - orig.wPct / 2;
        let right = orig.xPct + orig.wPct / 2;
        let top = orig.yPct - orig.hPct / 2;
        let bottom = orig.yPct + orig.hPct / 2;

        if (sampleTransformDrag.mode === 'nw' || sampleTransformDrag.mode === 'sw') {
          left = Math.max(0, Math.min(right - 1.2, left + dx));
        }
        if (sampleTransformDrag.mode === 'ne' || sampleTransformDrag.mode === 'se') {
          right = Math.min(100, Math.max(left + 1.2, right + dx));
        }
        if (sampleTransformDrag.mode === 'nw' || sampleTransformDrag.mode === 'ne') {
          top = Math.max(0, Math.min(bottom - 1.2, top + dy));
        }
        if (sampleTransformDrag.mode === 'sw' || sampleTransformDrag.mode === 'se') {
          bottom = Math.min(100, Math.max(top + 1.2, bottom + dy));
        }

        const wPct = Math.max(1.2, Math.min(60, right - left));
        const hPct = Math.max(1.2, Math.min(60, bottom - top));
        const xPct = (left + right) / 2;
        const yPct = (top + bottom) / 2;
        setEditingSampleDraft((prev) =>
          prev ? { ...prev, xPct, yPct, wPct, hPct } : prev
        );
      }
      return;
    }

    if (panDragState) {
      const el = cropStageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dxPct = ((e.clientX - panDragState.startClientX) / rect.width) * (100 / cropZoom);
      const dyPct = ((e.clientY - panDragState.startClientY) / rect.height) * (100 / cropZoom);
      setCropOrigin(
        clampCropOrigin(
          panDragState.startOriginX - dxPct,
          panDragState.startOriginY - dyPct,
          cropZoom
        )
      );
      return;
    }

    if (!dragBox) return;
    const pt = getStagePct(e.clientX, e.clientY);
    if (!pt) return;
    setDragBox((prev) => (prev ? { ...prev, curX: pt.xPct, curY: pt.yPct } : null));
  };

  const finishSampleCapture = async (
    startX: number,
    startY: number,
    endX: number,
    endY: number
  ) => {
    if (!previewCrop || !selectedPolygon) return;
    const dx = Math.abs(endX - startX);
    const dy = Math.abs(endY - startY);
    const clickThreshold = Math.max(0.8, 2.2 / cropZoom);
    const isClickOnly = dx < clickThreshold && dy < clickThreshold;

    const defaultBoxSize = Math.max(2.5, Math.min(6.5, 6.5 / Math.sqrt(cropZoom)));
    const xPct = isClickOnly ? endX : (startX + endX) / 2;
    const yPct = isClickOnly ? endY : (startY + endY) / 2;
    const wPct = isClickOnly ? defaultBoxSize : Math.max(1.5, dx);
    const hPct = isClickOnly ? defaultBoxSize : Math.max(1.5, dy);

    const meta = TRAINING_CLASS_META[activeTrainingCat];
    const existingSameCat = polygonSamples.filter((s) => s.category === activeTrainingCat).length;
    const cleanLabel =
      trainingNote.trim() || `${meta.label} #${existingSameCat + 1}`;

    try {
      const sample = await captureTrainingSampleFromPreview({
        previewImageDataUrl: previewCrop.previewImageDataUrl,
        polygon: selectedPolygon,
        minNx: previewCrop.minNx,
        maxNx: previewCrop.maxNx,
        minNy: previewCrop.minNy,
        maxNy: previewCrop.maxNy,
        xPct,
        yPct,
        wPct,
        hPct,
        category: activeTrainingCat,
        label: cleanLabel,
      });
      commitTrainingSamples((prev) => [sample, ...prev]);
      setSavedNotice(
        `Added "${sample.label}" (${meta.label}) training sample. Click S-badge or Edit to adjust it before scanning.`
      );
    } catch (err) {
      setSampleErrorMsg(
        err instanceof Error ? err.message : 'Unable to capture training sample.'
      );
    }
  };

  const handleCropPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (sampleTransformDrag) {
      const activeDraft = editingSampleDraft;
      setSampleTransformDrag(null);
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      if (activeDraft) {
        void refreshDraftPatchFromCrop(activeDraft);
      }
      return;
    }

    if (panDragState) {
      setPanDragState(null);
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      return;
    }

    if (!dragBox) return;
    const pt = getStagePct(e.clientX, e.clientY);
    const endX = pt ? pt.xPct : dragBox.curX;
    const endY = pt ? pt.yPct : dragBox.curY;
    const startX = dragBox.startX;
    const startY = dragBox.startY;
    setDragBox(null);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    void finishSampleCapture(startX, startY, endX, endY);
  };

  const handleOpenSampleEditor = (sample: LandTrainingSample, zoomToFit = false) => {
    setSampleErrorMsg(null);
    setEditingSampleDraft({
      id: sample.id,
      category: sample.category,
      label: sample.label,
      xPct: sample.xPct,
      yPct: sample.yPct,
      wPct: sample.wPct,
      hPct: sample.hPct,
      previewPatchUrl: sample.patchDataUrl,
      previewAvgHex: sample.avgHex,
    });
    if (zoomToFit) {
      const targetZoom = Math.max(cropZoom, 2.8);
      const halfView = 50 / targetZoom;
      setCropZoom(targetZoom);
      setCropOrigin(clampCropOrigin(sample.xPct - halfView, sample.yPct - halfView, targetZoom));
    }
  };

  const handleStartSampleTransform = (
    e: React.PointerEvent<HTMLElement>,
    sampleId: string,
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'
  ) => {
    if (!editingSampleDraft || editingSampleDraft.id !== sampleId || analyzing) return;
    e.stopPropagation();
    e.preventDefault();
    const pt = getStagePct(e.clientX, e.clientY);
    if (!pt) return;
    const stageEl = cropStageRef.current;
    if (stageEl) {
      try {
        stageEl.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    setSampleTransformDrag({
      sampleId,
      mode,
      startPt: pt,
      origBox: {
        xPct: editingSampleDraft.xPct,
        yPct: editingSampleDraft.yPct,
        wPct: editingSampleDraft.wPct,
        hPct: editingSampleDraft.hPct,
      },
    });
  };

  const handleNudgeOrResizeDraft = (patch: Partial<{
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
  }>) => {
    if (!editingSampleDraft) return;
    const nextDraft = {
      ...editingSampleDraft,
      xPct: Math.max(0.5, Math.min(99.5, patch.xPct ?? editingSampleDraft.xPct)),
      yPct: Math.max(0.5, Math.min(99.5, patch.yPct ?? editingSampleDraft.yPct)),
      wPct: Math.max(1.2, Math.min(60, patch.wPct ?? editingSampleDraft.wPct)),
      hPct: Math.max(1.2, Math.min(60, patch.hPct ?? editingSampleDraft.hPct)),
    };
    setEditingSampleDraft(nextDraft);
    void refreshDraftPatchFromCrop(nextDraft);
  };

  const handleSaveEditedSample = async () => {
    if (!editingSampleDraft || !previewCrop || !selectedPolygon) return;
    const existing = trainingSamples.find((s) => s.id === editingSampleDraft.id);
    if (!existing) {
      setEditingSampleDraft(null);
      return;
    }
    setSavingEditedSample(true);
    setSampleErrorMsg(null);
    try {
      const updated = await updateTrainingSampleFromPreview(existing, {
        previewImageDataUrl: previewCrop.previewImageDataUrl,
        polygon: selectedPolygon,
        minNx: previewCrop.minNx,
        maxNx: previewCrop.maxNx,
        minNy: previewCrop.minNy,
        maxNy: previewCrop.maxNy,
        xPct: editingSampleDraft.xPct,
        yPct: editingSampleDraft.yPct,
        wPct: editingSampleDraft.wPct,
        hPct: editingSampleDraft.hPct,
        category: editingSampleDraft.category,
        label: editingSampleDraft.label,
      });
      commitTrainingSamples((prev) =>
        prev.map((s) => (s.id === updated.id ? updated : s))
      );
      setEditingSampleDraft(null);
      setSavedNotice(
        `Updated sample "${updated.label}" (${TRAINING_CLASS_META[updated.category].label}).`
      );
    } catch (err) {
      setSampleErrorMsg(
        err instanceof Error ? err.message : 'Unable to save edited field sample.'
      );
    } finally {
      setSavingEditedSample(false);
    }
  };

  const handleRefreshPolygonSamplesFromCrop = async () => {
    if (!previewCrop || !selectedPolygon || polygonSamples.length === 0) return;
    setRefreshingPatches(true);
    setSampleErrorMsg(null);
    try {
      const refreshedList = await Promise.all(
        polygonSamples.map((s) =>
          updateTrainingSampleFromPreview(s, {
            previewImageDataUrl: previewCrop.previewImageDataUrl,
            polygon: selectedPolygon,
            minNx: previewCrop.minNx,
            maxNx: previewCrop.maxNx,
            minNy: previewCrop.minNy,
            maxNy: previewCrop.maxNy,
          }).catch(() => s)
        )
      );
      const mapById = new Map(refreshedList.map((s) => [s.id, s]));
      commitTrainingSamples((prev) => prev.map((s) => mapById.get(s.id) ?? s));
      setSavedNotice(
        `Re-extracted ${polygonSamples.length} sample patch(es) from ${previewCrop.sourceLabel}.`
      );
    } finally {
      setRefreshingPatches(false);
    }
  };

  const handleDeleteTrainingSample = (sampleId: string) => {
    if (editingSampleDraft?.id === sampleId) {
      setEditingSampleDraft(null);
    }
    commitTrainingSamples((prev) => prev.filter((s) => s.id !== sampleId));
  };

  const handleClearPolygonSamples = () => {
    if (!selectedPolygon) return;
    setEditingSampleDraft(null);
    commitTrainingSamples((prev) => {
      const remaining = prev.filter((s) => s.polygonId !== selectedPolygon.id);
      return remaining.length === prev.length ? prev : remaining;
    });
  };

  const activePolyPointsAttr = previewCrop
    ? previewCrop.polygonSvgPoints.map((pt) => `${pt.xPct.toFixed(2)},${pt.yPct.toFixed(2)}`).join(' ')
    : '';

  const polyAreaMetrics = selectedPolygon ? formatAreaMetrics(selectedPolygon.areaSqMeters) : null;

  return (
    <div
      className="fixed inset-0 z-[1850] bg-black/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Polygon Land-Use & Feature Counter"
    >
      <div className="w-full max-w-6xl max-h-[94dvh] bg-[#0B0E17] border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <header className="px-4 py-3 bg-[#111722] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center shrink-0">
              <ScanSearch className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold text-white truncate">
                Polygon Feature &amp; Land-Use Analyzer
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Automatically counts houses, vacant spaces, agricultural fields, forest lands, and trees inside a polygon
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {validPolygons.length > 0 && (
              <select
                value={selectedPolygon?.id ?? ''}
                onChange={(e) => setSelectedPolygonId(e.target.value)}
                aria-label="Select Polygon to Analyze"
                className="px-2.5 py-1.5 rounded-lg bg-[#07090E] border border-slate-700 text-xs font-medium text-slate-100 focus:outline-none focus:border-emerald-500 max-w-[190px]"
              >
                {validPolygons.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatCompactArea(p.areaSqMeters)})
                  </option>
                ))}
              </select>
            )}

            <select
              value={useWaybackImagery ? 'esri' : sourcePreference}
              onChange={(e) => {
                setUseWaybackImagery(false);
                setSourcePreference(e.target.value as SatelliteImagerySourceId);
              }}
              aria-label="Select Satellite Imagery Source"
              title="Switch aerial/satellite provider or auto-select clearest spectral source"
              className="px-2.5 py-1.5 rounded-lg bg-[#07090E] border border-slate-700 text-xs font-medium text-slate-100 focus:outline-none focus:border-sky-500 max-w-[175px]"
            >
              {SATELLITE_IMAGERY_SOURCE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>

            {waybackRelease && (
              <button
                type="button"
                onClick={() => setUseWaybackImagery((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                  useWaybackImagery
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                    : 'bg-[#07090E] border-slate-700 text-slate-300 hover:text-white'
                }`}
                title="Switch between current multi-source satellite imagery and the selected Historical Wayback date"
              >
                {useWaybackImagery ? `Historical (${waybackRelease.dateLabel})` : 'Historical Off'}
              </button>
            )}

            <button
              type="button"
              disabled={!selectedPolygon || analyzing || loadingPreview}
              onClick={() =>
                selectedPolygon &&
                void executeAnalysis(
                  selectedPolygon,
                  activeReleaseId,
                  waybackRelease?.dateLabel,
                  previewCrop
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
            >
              {analyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>
                {analyzing
                  ? 'Scanning Polygon...'
                  : activeSamplesForAnalysis.length > 0
                    ? `Scan with ${activeSamplesForAnalysis.length} Sample${
                        activeSamplesForAnalysis.length === 1 ? '' : 's'
                      }`
                    : result
                      ? 'Re-Scan Polygon'
                      : 'Scan Polygon'}
              </span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
              title="Close Analyzer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        {!selectedPolygon ? (
          <div className="p-10 text-center space-y-2 text-slate-400 text-sm">
            <Pentagon className="w-10 h-10 text-slate-600 mx-auto" />
            <div className="font-semibold text-slate-200">No Survey Polygons Found</div>
            <p className="text-xs max-w-md mx-auto">
              Digitize or import a polygon on the map first, then click Analyze to automatically count houses, trees, vacant land, agricultural plots, and forest areas inside it.
            </p>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left Column: Masked Satellite View, Training Sample Capture & Pin Overlay */}
            <div className="lg:col-span-5 space-y-3">
              <div className="rounded-xl border border-slate-800 bg-[#07090E] overflow-hidden">
                <div className="px-3 py-2 bg-[#111722] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-semibold text-slate-200 truncate">
                      {selectedPolygon.name}
                    </span>
                    {previewCrop && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono-tabular text-[10px] shrink-0 border ${
                          previewCrop.clarityScore >= 62
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                            : previewCrop.clarityScore >= 38
                              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                              : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                        }`}
                        title={previewCrop.spectralResolutionNote}
                      >
                        {previewCrop.sourceLabel.split('(')[0].trim()} · Clarity {previewCrop.clarityScore}/100
                      </span>
                    )}
                  </div>

                  {/* Tool Switcher: Training Sample / Pan / Inspect Pins */}
                  <div className="inline-flex rounded-lg border border-slate-700 bg-[#07090E] p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setCropToolMode('sample');
                        setHoveredPinId(null);
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10.5px] font-semibold cursor-pointer ${
                        cropToolMode === 'sample'
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-amber-300 hover:text-amber-200'
                      }`}
                    >
                      <Plus className="w-3 h-3" />
                      <span>Sample</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCropToolMode('pan');
                        setSampleErrorMsg(null);
                      }}
                      title="Pan satellite view when zoomed in (or Shift+Drag)"
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10.5px] font-medium cursor-pointer ${
                        cropToolMode === 'pan'
                          ? 'bg-sky-500 text-slate-950 font-semibold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Move className="w-3 h-3" />
                      <span>Pan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCropToolMode('inspect');
                        setSampleErrorMsg(null);
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10.5px] font-medium cursor-pointer ${
                        cropToolMode === 'inspect'
                          ? 'bg-slate-700 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <MapPin className="w-3 h-3" />
                      <span>Pins</span>
                    </button>
                  </div>
                </div>

                {/* Spectral Clarity Auto-Switch Banner & Quick Switch */}
                {previewCrop && (previewCrop.autoSwitchedFrom || previewCrop.clarityScore < 55) && (
                  <div className="px-3 py-1.5 bg-sky-950/35 border-b border-sky-500/30 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-sky-200">
                    <span className="truncate">
                      {previewCrop.autoSwitchedFrom
                        ? `Unclear aerial view (${previewCrop.autoSwitchedFrom}) → Auto-switched to ${previewCrop.sourceLabel}`
                        : `Clarity ${previewCrop.clarityScore}/100 (${previewCrop.spectralResolutionNote})`}
                    </span>
                    {(useWaybackImagery || sourcePreference !== 'auto') && (
                      <button
                        type="button"
                        onClick={() => {
                          setUseWaybackImagery(false);
                          setSourcePreference('auto');
                        }}
                        className="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/50 text-sky-100 font-semibold shrink-0 cursor-pointer"
                      >
                        Find Clearer Source
                      </button>
                    )}
                  </div>
                )}

                {/* Zoom In / Out + Undo / Redo Crop Toolbar */}
                <div className="px-3 py-1.5 bg-[#0C101A] border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                  <div className="flex items-center gap-1">
                    <div className="inline-flex items-center rounded border border-slate-700 bg-[#07090E] overflow-hidden">
                      <button
                        type="button"
                        onClick={handleCropZoomIn}
                        disabled={!previewCrop || cropZoom >= 8}
                        title="Zoom In Satellite Crop"
                        className="px-2 py-1 flex items-center gap-1 text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed border-r border-slate-700 cursor-pointer"
                      >
                        <ZoomIn className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="hidden sm:inline">Zoom In</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCropZoomOut}
                        disabled={!previewCrop || cropZoom <= 1}
                        title="Zoom Out Satellite Crop"
                        className="px-2 py-1 flex items-center gap-1 text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed border-r border-slate-700 cursor-pointer"
                      >
                        <ZoomOut className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="hidden sm:inline">Zoom Out</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleResetCropView}
                        disabled={!previewCrop || cropZoom <= 1}
                        title="Reset Zoom to 1x"
                        className="px-2 py-1 flex items-center gap-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer font-mono-tabular"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{cropZoom.toFixed(1).replace(/\.0$/, '')}x</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <div className="inline-flex items-center rounded border border-slate-700 bg-[#07090E] overflow-hidden">
                      <button
                        type="button"
                        onClick={handleUndoSample}
                        disabled={sampleUndoStack.length === 0}
                        title="Undo Training Sample (Ctrl+Z)"
                        className="px-2 py-1 flex items-center gap-1 text-sky-300 hover:bg-slate-800 disabled:text-slate-600 disabled:opacity-45 disabled:cursor-not-allowed border-r border-slate-700 cursor-pointer"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        <span>Undo</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleRedoSample}
                        disabled={sampleRedoStack.length === 0}
                        title="Redo Training Sample (Ctrl+Y)"
                        className="px-2 py-1 flex items-center gap-1 text-sky-300 hover:bg-slate-800 disabled:text-slate-600 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Redo2 className="w-3.5 h-3.5" />
                        <span>Redo</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Training Sample Feature Class Picker (shown when Sample Mode is active) */}
                {cropToolMode === 'sample' && (
                  <div className="px-3 py-2.5 bg-[#0D1320] border-b border-amber-500/30 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="font-semibold text-amber-300 flex items-center gap-1">
                        <Crosshair className="w-3.5 h-3.5" />
                        Select Feature Class, then Click or Drag Box Inside Polygon
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {TRAINING_CLASS_OPTIONS.map((opt) => {
                        const selected = activeTrainingCat === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setActiveTrainingCat(opt.id)}
                            className={`inline-flex items-center gap-1 px-1.5 py-1 rounded border text-[10px] font-medium truncate cursor-pointer ${
                              selected
                                ? 'bg-slate-800 border-amber-400 text-white'
                                : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: opt.color }}
                            />
                            <span className="truncate">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    <input
                      type="text"
                      value={trainingNote}
                      onChange={(e) => setTrainingNote(e.target.value)}
                      maxLength={40}
                      placeholder={`Optional label (default: ${TRAINING_CLASS_META[activeTrainingCat].defaultNote})`}
                      className="w-full px-2.5 py-1 rounded bg-[#07090E] border border-slate-700 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                    />
                    {sampleErrorMsg && (
                      <div className="text-[10.5px] text-rose-300 font-medium">
                        {sampleErrorMsg}
                      </div>
                    )}
                  </div>
                )}

                <div
                  ref={cropStageRef}
                  onPointerDown={handleCropPointerDown}
                  onPointerMove={handleCropPointerMove}
                  onPointerUp={handleCropPointerUp}
                  onPointerCancel={() => {
                    setDragBox(null);
                    setPanDragState(null);
                  }}
                  className={`relative aspect-square w-full bg-[#05070B] overflow-hidden ${
                    cropToolMode === 'sample'
                      ? 'cursor-crosshair touch-none select-none'
                      : cropToolMode === 'pan' && cropZoom > 1
                        ? panDragState
                          ? 'cursor-grabbing touch-none select-none'
                          : 'cursor-grab touch-none select-none'
                        : ''
                  }`}
                >
                  {previewCrop ? (
                    <>
                      {/* Zoom & Pan Transformed Stage */}
                      <div
                        style={{
                          width: '100%',
                          height: '100%',
                          transformOrigin: '0 0',
                          transform: `scale(${cropZoom}) translate(${-cropOrigin.x}%, ${-cropOrigin.y}%)`,
                        }}
                        className="relative"
                      >
                        <img
                          src={previewCrop.previewImageDataUrl}
                          alt={`${selectedPolygon.name} satellite imagery`}
                          draggable={false}
                          className="w-full h-full object-cover select-none pointer-events-none"
                        />

                        {/* Polygon Boundary & Outside Dim Mask Overlay */}
                        <svg
                          viewBox="0 0 100 100"
                          preserveAspectRatio="none"
                          className="absolute inset-0 w-full h-full pointer-events-none"
                        >
                          <defs>
                            <mask id="polyAnalyzeMask">
                              <rect x="0" y="0" width="100" height="100" fill="white" />
                              <polygon points={activePolyPointsAttr} fill="black" />
                            </mask>
                          </defs>
                          <rect
                            x="0"
                            y="0"
                            width="100"
                            height="100"
                            fill="rgba(5, 8, 15, 0.58)"
                            mask="url(#polyAnalyzeMask)"
                          />
                          <polygon
                            points={activePolyPointsAttr}
                            fill="none"
                            stroke="#000000"
                            strokeWidth="1.2"
                            vectorEffect="non-scaling-stroke"
                          />
                          <polygon
                            points={activePolyPointsAttr}
                            fill="none"
                            stroke="#FACC15"
                            strokeWidth="0.7"
                            vectorEffect="non-scaling-stroke"
                          />
                        </svg>

                        {/* User-Captured Training Sample Boxes Inside This Polygon */}
                        {polygonSamples.map((sample, idx) => {
                          const isEditingThis = editingSampleDraft?.id === sample.id;
                          const displaySample = isEditingThis ? editingSampleDraft : sample;
                          const meta = TRAINING_CLASS_META[displaySample.category];
                          const invBadgeScale = 1 / Math.max(1, Math.sqrt(cropZoom));
                          return (
                            <div
                              key={sample.id}
                              title={`Training Sample S${polygonSamples.length - idx}: ${displaySample.label} (${meta.label})`}
                              onPointerDown={
                                isEditingThis
                                  ? (e) => handleStartSampleTransform(e, sample.id, 'move')
                                  : undefined
                              }
                              style={{
                                left: `${displaySample.xPct - displaySample.wPct / 2}%`,
                                top: `${displaySample.yPct - displaySample.hPct / 2}%`,
                                width: `${displaySample.wPct}%`,
                                height: `${displaySample.hPct}%`,
                                borderColor: isEditingThis ? '#FFFFFF' : meta.color,
                                backgroundColor: isEditingThis ? `${meta.color}40` : `${meta.color}22`,
                              }}
                              className={`absolute rounded-xs ${
                                isEditingThis
                                  ? 'border-2 border-dashed cursor-move pointer-events-auto z-25 shadow-[0_0_0_2px_rgba(0,0,0,0.95)]'
                                  : 'border pointer-events-none z-15 shadow-[0_0_0_1px_rgba(0,0,0,0.8)]'
                              }`}
                            >
                              <button
                                type="button"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenSampleEditor(sample, false);
                                }}
                                title="Click to manually edit this field sample"
                                style={{
                                  backgroundColor: isEditingThis ? '#FFFFFF' : meta.color,
                                  transform: `scale(${invBadgeScale})`,
                                  transformOrigin: 'top left',
                                }}
                                className="absolute -top-3.5 left-0 px-1 rounded-xs text-[8.5px] font-bold text-slate-950 leading-tight whitespace-nowrap pointer-events-auto cursor-pointer hover:brightness-110"
                              >
                                S{polygonSamples.length - idx}{isEditingThis ? ' (Editing)' : ''}
                              </button>

                              {isEditingThis && (
                                <>
                                  {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                                    const posClass =
                                      corner === 'nw'
                                        ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                                        : corner === 'ne'
                                          ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                                          : corner === 'sw'
                                            ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                                            : '-bottom-1.5 -right-1.5 cursor-nwse-resize';
                                    return (
                                      <div
                                        key={corner}
                                        onPointerDown={(e) =>
                                          handleStartSampleTransform(e, sample.id, corner)
                                        }
                                        style={{
                                          transform: `scale(${invBadgeScale})`,
                                        }}
                                        title="Drag corner to resize field sample box"
                                        className={`absolute w-3 h-3 rounded-xs bg-white border-2 border-slate-950 shadow pointer-events-auto ${posClass}`}
                                      />
                                    );
                                  })}
                                </>
                              )}
                            </div>
                          );
                        })}

                        {/* Active Drag-Box Preview While Drawing Training Sample */}
                        {dragBox && (
                          <div
                            style={{
                              left: `${Math.min(dragBox.startX, dragBox.curX)}%`,
                              top: `${Math.min(dragBox.startY, dragBox.curY)}%`,
                              width: `${Math.max(1.2, Math.abs(dragBox.curX - dragBox.startX))}%`,
                              height: `${Math.max(1.2, Math.abs(dragBox.curY - dragBox.startY))}%`,
                              borderColor: TRAINING_CLASS_META[activeTrainingCat].color,
                            }}
                            className="absolute border-2 border-dashed bg-white/10 pointer-events-none z-25"
                          />
                        )}

                        {/* Detected Feature Pins */}
                        {cropToolMode === 'inspect' &&
                          filteredPins.map((pin) => {
                            const style = FEATURE_PIN_STYLE[pin.category];
                            const isHovered = hoveredPinId === pin.id;
                            const invScale = 1 / Math.max(1, Math.sqrt(cropZoom));
                            return (
                              <button
                                key={pin.id}
                                type="button"
                                onMouseEnter={() => setHoveredPinId(pin.id)}
                                onMouseLeave={() => setHoveredPinId(null)}
                                onClick={() => {
                                  setHoveredPinId(pin.id);
                                  onZoomTo?.(pin.lat, pin.lng, 18);
                                }}
                                title={`${pin.label} (${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)})`}
                                style={{
                                  left: `${pin.xPct}%`,
                                  top: `${pin.yPct}%`,
                                  backgroundColor: style.color,
                                  transform: `translate(-50%, -50%) scale(${invScale})`,
                                }}
                                className={`absolute rounded-full border border-white shadow-md transition-transform cursor-pointer ${
                                  isHovered ? 'w-4 h-4 z-20 ring-2 ring-white' : 'w-2.5 h-2.5 z-10'
                                }`}
                              />
                            );
                          })}
                      </div>
                    </>
                  ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
                      {loadingPreview ? (
                        <>
                          <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
                          <span>Stitching high-resolution satellite crop...</span>
                        </>
                      ) : (
                        <span>Satellite preview pending</span>
                      )}
                    </div>
                  )}

                  {analyzing && previewCrop && (
                    <div className="absolute inset-0 bg-black/55 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2 text-xs text-white z-30 text-center px-4">
                      <Loader2 className="w-7 h-7 animate-spin text-emerald-400" />
                      <span className="font-semibold">
                        {activeSamplesForAnalysis.length > 0
                          ? `Scanning polygon using ${activeSamplesForAnalysis.length} visual training sample(s)...`
                          : 'Scanning polygon interior for houses, trees, vacant & agricultural land...'}
                      </span>
                    </div>
                  )}

                  {hoveredPinId && result && cropToolMode === 'inspect' && (() => {
                    const activePin = result.detectedFeatures.find((p) => p.id === hoveredPinId);
                    if (!activePin) return null;
                    return (
                      <div className="absolute bottom-2 left-2 right-2 bg-[#07090E]/92 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2 z-20">
                        <span className="font-semibold text-white truncate">
                          {activePin.label}
                        </span>
                        <span className="font-mono-tabular text-[10px] text-slate-300 shrink-0">
                          {activePin.lat.toFixed(5)}, {activePin.lng.toFixed(5)}
                        </span>
                      </div>
                    );
                  })()}
                </div>

                {/* Pin Category Filter Bar */}
                {result && result.detectedFeatures.length > 0 && (
                  <div className="p-2.5 border-t border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                      <span>Detected Pin Markers ({filteredPins.length})</span>
                      <span>Click a pin to zoom on map</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(Object.keys(FEATURE_PIN_STYLE) as DetectedFeatureCategory[]).map((cat) => {
                        const countInCat = result.detectedFeatures.filter(
                          (f) => f.category === cat
                        ).length;
                        if (countInCat === 0) return null;
                        const meta = FEATURE_PIN_STYLE[cat];
                        const active = visiblePinCats[cat];
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() =>
                              setVisiblePinCats((prev) => ({ ...prev, [cat]: !prev[cat] }))
                            }
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10.5px] cursor-pointer ${
                              active
                                ? 'bg-[#111722] border-slate-600 text-slate-200'
                                : 'bg-[#07090E] border-slate-800 text-slate-500 opacity-60'
                            }`}
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: meta.color }}
                            />
                            <span>
                              {meta.groupName} ({countInCat})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Training Samples Library & Manual Field Sample Editor */}
              <div className="rounded-xl border border-slate-800 bg-[#07090E] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="text-xs font-semibold text-slate-100 truncate">
                      Training Samples ({polygonSamples.length} in polygon)
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {polygonSamples.length > 0 && previewCrop && (
                      <button
                        type="button"
                        disabled={refreshingPatches}
                        onClick={() => void handleRefreshPolygonSamplesFromCrop()}
                        title="Re-capture all sample patches from the current satellite source"
                        className="text-[10.5px] text-sky-300 hover:text-sky-200 disabled:opacity-45 cursor-pointer"
                      >
                        {refreshingPatches ? 'Refreshing...' : 'Refresh Patches'}
                      </button>
                    )}
                    {polygonSamples.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearPolygonSamples}
                        className="text-[10.5px] text-slate-400 hover:text-rose-300 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setCropToolMode((m) => (m === 'sample' ? 'inspect' : 'sample'))
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-[10.5px] font-medium text-amber-300 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>{cropToolMode === 'sample' ? 'Done Picking' : 'Add Samples'}</span>
                    </button>
                  </div>
                </div>

                {/* Inline Manual Field Sample Editor */}
                {editingSampleDraft && (() => {
                  const sampleIndex = polygonSamples.findIndex((s) => s.id === editingSampleDraft.id);
                  const sampleNum = sampleIndex >= 0 ? polygonSamples.length - sampleIndex : 1;
                  const cropWidthMeters = previewCrop ? previewCrop.metersPerPixel * 768 : 0;
                  const groundW = (editingSampleDraft.wPct / 100) * cropWidthMeters;
                  const groundH = (editingSampleDraft.hPct / 100) * cropWidthMeters;
                  return (
                    <div className="rounded-lg border border-amber-400/50 bg-[#0D1320] p-2.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <img
                            src={editingSampleDraft.previewPatchUrl}
                            alt={editingSampleDraft.label}
                            className="w-11 h-11 rounded object-cover border border-amber-400/70 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-amber-200 flex items-center gap-1.5">
                              <span>Editing Field Sample S{sampleNum}</span>
                              <span
                                className="inline-block w-2.5 h-2.5 rounded-xs border border-slate-600"
                                style={{ backgroundColor: editingSampleDraft.previewAvgHex }}
                                title={`Sample tone ${editingSampleDraft.previewAvgHex}`}
                              />
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono-tabular">
                              Drag box or corners on aerial view ·{' '}
                              {cropWidthMeters > 0
                                ? `~${groundW.toFixed(1)}m × ${groundH.toFixed(1)}m`
                                : `${editingSampleDraft.wPct.toFixed(1)}% × ${editingSampleDraft.hPct.toFixed(1)}%`}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const targetZoom = Math.max(cropZoom, 3.0);
                              const halfView = 50 / targetZoom;
                              setCropZoom(targetZoom);
                              setCropOrigin(
                                clampCropOrigin(
                                  editingSampleDraft.xPct - halfView,
                                  editingSampleDraft.yPct - halfView,
                                  targetZoom
                                )
                              );
                            }}
                            title="Zoom preview onto this sample"
                            className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 cursor-pointer"
                          >
                            <ZoomIn className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingSampleDraft(null)}
                            title="Cancel editing"
                            className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Class Selector */}
                      <div className="grid grid-cols-4 gap-1">
                        {TRAINING_CLASS_OPTIONS.map((opt) => {
                          const selected = editingSampleDraft.category === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                setEditingSampleDraft((prev) =>
                                  prev ? { ...prev, category: opt.id } : prev
                                )
                              }
                              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded border text-[10px] font-medium truncate cursor-pointer ${
                                selected
                                  ? 'bg-slate-800 border-amber-400 text-white'
                                  : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: opt.color }}
                              />
                              <span className="truncate">{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Label Input */}
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">
                          Sample Name / Field Note
                        </label>
                        <input
                          type="text"
                          value={editingSampleDraft.label}
                          maxLength={48}
                          onChange={(e) =>
                            setEditingSampleDraft((prev) =>
                              prev ? { ...prev, label: e.target.value } : prev
                            )
                          }
                          placeholder="Enter descriptive sample label"
                          className="w-full px-2.5 py-1 rounded bg-[#07090E] border border-slate-700 text-[11px] text-slate-100 focus:outline-none focus:border-amber-400"
                        />
                      </div>

                      {/* Box Width / Height & Position Nudge */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px] text-slate-300">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between font-mono-tabular">
                            <span>Box Width</span>
                            <span>{editingSampleDraft.wPct.toFixed(1)}%</span>
                          </div>
                          <input
                            type="range"
                            min={1.2}
                            max={45}
                            step={0.3}
                            value={editingSampleDraft.wPct}
                            onChange={(e) =>
                              handleNudgeOrResizeDraft({ wPct: Number(e.target.value) })
                            }
                            className="w-full accent-amber-400 cursor-pointer"
                          />
                          <div className="flex items-center justify-between font-mono-tabular">
                            <span>Box Height</span>
                            <span>{editingSampleDraft.hPct.toFixed(1)}%</span>
                          </div>
                          <input
                            type="range"
                            min={1.2}
                            max={45}
                            step={0.3}
                            value={editingSampleDraft.hPct}
                            onChange={(e) =>
                              handleNudgeOrResizeDraft({ hPct: Number(e.target.value) })
                            }
                            className="w-full accent-amber-400 cursor-pointer"
                          />
                        </div>

                        <div className="flex flex-col justify-between">
                          <span className="text-slate-400">Nudge Sample Box Position</span>
                          <div className="flex items-center gap-1 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                handleNudgeOrResizeDraft({ xPct: editingSampleDraft.xPct - 0.6 })
                              }
                              title="Move Left"
                              className="p-1.5 rounded border border-slate-700 bg-[#07090E] hover:bg-slate-800 cursor-pointer"
                            >
                              <ArrowLeft className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleNudgeOrResizeDraft({ yPct: editingSampleDraft.yPct - 0.6 })
                              }
                              title="Move Up"
                              className="p-1.5 rounded border border-slate-700 bg-[#07090E] hover:bg-slate-800 cursor-pointer"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleNudgeOrResizeDraft({ yPct: editingSampleDraft.yPct + 0.6 })
                              }
                              title="Move Down"
                              className="p-1.5 rounded border border-slate-700 bg-[#07090E] hover:bg-slate-800 cursor-pointer"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleNudgeOrResizeDraft({ xPct: editingSampleDraft.xPct + 0.6 })
                              }
                              title="Move Right"
                              className="p-1.5 rounded border border-slate-700 bg-[#07090E] hover:bg-slate-800 cursor-pointer"
                            >
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => handleDeleteTrainingSample(editingSampleDraft.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-[10.5px] font-medium text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingSampleDraft(null)}
                            className="px-2.5 py-1 rounded border border-slate-700 bg-[#07090E] hover:bg-slate-800 text-[10.5px] text-slate-300 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={savingEditedSample}
                            onClick={() => void handleSaveEditedSample()}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[10.5px] font-bold text-slate-950 cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            <span>{savingEditedSample ? 'Saving...' : 'Save Sample'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {polygonSamples.length === 0 ? (
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Zoom in/out if needed, switch to{' '}
                    <button
                      type="button"
                      onClick={() => setCropToolMode('sample')}
                      className="text-amber-300 underline hover:text-amber-200 cursor-pointer font-medium"
                    >
                      Sample
                    </button>{' '}
                    and click/drag 1–3 examples inside the polygon so the analyzer learns their exact visual pattern.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-0.5">
                    {polygonSamples.map((sample, idx) => {
                      const meta = TRAINING_CLASS_META[sample.category];
                      const isEditingCard = editingSampleDraft?.id === sample.id;
                      return (
                        <div
                          key={sample.id}
                          className={`flex items-center gap-2 p-1.5 rounded-lg border ${
                            isEditingCard
                              ? 'border-amber-400 bg-amber-500/10'
                              : 'border-slate-800 bg-[#0D1320]'
                          }`}
                        >
                          <img
                            src={sample.patchDataUrl}
                            alt={sample.label}
                            className="w-9 h-9 rounded object-cover border border-slate-700 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1 text-[10.5px] font-semibold text-white truncate">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: meta.color }}
                              />
                              <span className="truncate">
                                S{polygonSamples.length - idx}: {sample.label}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[9.5px] text-slate-400 font-mono-tabular">
                              <span>{meta.label}</span>
                              <span>·</span>
                              <span
                                className="inline-block w-2 h-2 rounded-xs border border-slate-600"
                                style={{ backgroundColor: sample.avgHex }}
                                title={`Avg tone ${sample.avgHex}`}
                              />
                            </div>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleOpenSampleEditor(sample, true)}
                              title="Manually edit class, label, position & size before analysis"
                              className={`p-1 rounded cursor-pointer ${
                                isEditingCard
                                  ? 'text-amber-300 bg-amber-500/20'
                                  : 'text-slate-400 hover:text-amber-300'
                              }`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteTrainingSample(sample.id)}
                              title="Remove sample"
                              className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {otherPolygonSamples.length > 0 && (
                  <label className="flex items-center gap-2 text-[10.5px] text-slate-300 cursor-pointer select-none pt-0.5">
                    <input
                      type="checkbox"
                      checked={includeRegionalSamples}
                      onChange={(e) => setIncludeRegionalSamples(e.target.checked)}
                      className="rounded border-slate-600 bg-slate-900 text-amber-500 focus:ring-0"
                    />
                    <span>
                      Also reuse {otherPolygonSamples.length} sample
                      {otherPolygonSamples.length === 1 ? '' : 's'} from other polygons
                    </span>
                  </label>
                )}

                {activeSamplesForAnalysis.length > 0 && (
                  <button
                    type="button"
                    disabled={analyzing || !selectedPolygon}
                    onClick={() =>
                      selectedPolygon &&
                      void executeAnalysis(
                        selectedPolygon,
                        activeReleaseId,
                        waybackRelease?.dateLabel,
                        previewCrop
                      )
                    }
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-xs font-bold text-slate-950 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {analyzing
                        ? 'Counting with Samples...'
                        : `Re-Analyze Using ${activeSamplesForAnalysis.length} Training Sample${
                            activeSamplesForAnalysis.length === 1 ? '' : 's'
                          }`}
                    </span>
                  </button>
                )}
              </div>

              {/* Geodesic Polygon Geometry Readout */}
              {polyAreaMetrics && (
                <div className="rounded-xl border border-slate-800 bg-[#07090E] p-3 grid grid-cols-2 gap-2 text-[11px] font-mono-tabular">
                  <div>
                    <span className="text-slate-400">Area (ha):</span>{' '}
                    <span className="text-emerald-300 font-semibold">
                      {polyAreaMetrics.hectares.toFixed(4)} ha
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Area (m²):</span>{' '}
                    <span className="text-slate-200">
                      {polyAreaMetrics.sqMeters.toLocaleString(undefined, {
                        maximumFractionDigits: 0,
                      })}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Acres:</span>{' '}
                    <span className="text-slate-200">{polyAreaMetrics.acres.toFixed(3)} ac</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Perimeter:</span>{' '}
                    <span className="text-yellow-300">
                      {formatDistance(selectedPolygon.perimeterMeters)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Right Column: Counts, Land-Cover Table, OSM Cross-Check & Actions */}
            <div className="lg:col-span-7 space-y-3">
              {errorMsg && (
                <div className="p-3 rounded-xl border border-rose-500/50 bg-rose-950/35 text-xs text-rose-200 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-semibold">Analysis Error</div>
                    <p className="text-rose-200/90 leading-relaxed">{errorMsg}</p>
                  </div>
                </div>
              )}

              {savedNotice && (
                <div className="p-2.5 rounded-lg border border-emerald-500/50 bg-emerald-950/35 text-xs text-emerald-200 flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{savedNotice}</span>
                </div>
              )}

              {!result && !analyzing && !errorMsg && (
                <div className="p-6 sm:p-8 rounded-xl border border-slate-800 bg-[#07090E] text-center space-y-4">
                  <Sparkles className="w-8 h-8 text-amber-400 mx-auto" />
                  <div className="space-y-1.5">
                    <div className="text-sm font-semibold text-white">
                      Add Training Samples, Then Scan {selectedPolygon.name}
                    </div>
                    <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                      Auto-scanning is paused until you are ready. Choose a feature class on the left, click or drag boxes over sample houses, trees, vacant spaces, or fields inside the yellow polygon, then start scanning.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {cropToolMode !== 'sample' && (
                      <button
                        type="button"
                        onClick={() => setCropToolMode('sample')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/50 text-xs font-semibold text-amber-200 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Pick Training Samples</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={loadingPreview || !previewCrop}
                      onClick={() =>
                        void executeAnalysis(
                          selectedPolygon,
                          activeReleaseId,
                          waybackRelease?.dateLabel,
                          previewCrop
                        )
                      }
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-45 ${
                        activeSamplesForAnalysis.length > 0
                          ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      }`}
                    >
                      <ScanSearch className="w-3.5 h-3.5" />
                      <span>
                        {loadingPreview
                          ? 'Loading Imagery...'
                          : activeSamplesForAnalysis.length > 0
                            ? `Scan Using ${activeSamplesForAnalysis.length} Training Sample${
                                activeSamplesForAnalysis.length === 1 ? '' : 's'
                              }`
                            : 'Scan Polygon Without Samples'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {result && (
                <>
                  {/* Executive Assessment */}
                  <div className="rounded-xl border border-slate-800 bg-[#07090E] p-3 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                          Field Classification Summary
                        </span>
                        {result.trainingSamplesUsedCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-[10px] font-semibold text-amber-200">
                            <Sparkles className="w-2.5 h-2.5" />
                            Trained ({result.trainingSamplesUsedCount})
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] font-mono-tabular text-slate-400">
                        Clarity: {result.clarityScore !== undefined ? `${result.clarityScore}/100 · ` : ''}{result.imageryQuality.toUpperCase()} · Unlimited Scan
                      </span>
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed">{result.summary}</p>
                    {result.confidenceNote && (
                      <p className="text-[11px] text-slate-400">{result.confidenceNote}</p>
                    )}
                  </div>

                  {/* Feature Count Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="p-2.5 rounded-xl border border-slate-800 bg-[#07090E]">
                      <div className="flex items-center gap-1.5 text-[11px] text-rose-300 font-medium">
                        <Home className="w-3.5 h-3.5 shrink-0" />
                        <span>Total Houses</span>
                      </div>
                      <div className="text-xl font-bold font-mono-tabular text-white mt-1">
                        {result.counts.houses.toLocaleString()}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        +{result.counts.otherBuildings} other bldgs
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl border border-slate-800 bg-[#07090E]">
                      <div className="flex items-center gap-1.5 text-[11px] text-emerald-300 font-medium">
                        <Trees className="w-3.5 h-3.5 shrink-0" />
                        <span>Total Trees</span>
                      </div>
                      <div className="text-xl font-bold font-mono-tabular text-white mt-1">
                        {result.counts.trees.toLocaleString()}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {result.counts.forestPatches} forest stand
                        {result.counts.forestPatches === 1 ? '' : 's'}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl border border-slate-800 bg-[#07090E]">
                      <div className="flex items-center gap-1.5 text-[11px] text-lime-300 font-medium">
                        <Sprout className="w-3.5 h-3.5 shrink-0" />
                        <span>Agri / Fields</span>
                      </div>
                      <div className="text-xl font-bold font-mono-tabular text-white mt-1">
                        {result.counts.agriculturalPlots.toLocaleString()}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">Crop &amp; orchard plots</div>
                    </div>

                    <div className="p-2.5 rounded-xl border border-slate-800 bg-[#07090E]">
                      <div className="flex items-center gap-1.5 text-[11px] text-amber-300 font-medium">
                        <Building2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Vacant Spaces</span>
                      </div>
                      <div className="text-xl font-bold font-mono-tabular text-white mt-1">
                        {result.counts.vacantSpaces.toLocaleString()}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">Open / fallow land</div>
                    </div>
                  </div>

                  {/* Secondary Feature Strip */}
                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div className="px-2.5 py-2 rounded-lg border border-slate-800 bg-[#07090E] flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-teal-300">
                        <TreePine className="w-3.5 h-3.5" />
                        Forest Lands
                      </span>
                      <span className="font-mono-tabular font-semibold text-white">
                        {result.counts.forestPatches}
                      </span>
                    </div>
                    <div className="px-2.5 py-2 rounded-lg border border-slate-800 bg-[#07090E] flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-sky-300">
                        <Droplets className="w-3.5 h-3.5" />
                        Water Bodies
                      </span>
                      <span className="font-mono-tabular font-semibold text-white">
                        {result.counts.waterBodies}
                      </span>
                    </div>
                    <div className="px-2.5 py-2 rounded-lg border border-slate-800 bg-[#07090E] flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-slate-300">
                        <RouteIcon className="w-3.5 h-3.5" />
                        Roads / Paths
                      </span>
                      <span className="font-mono-tabular font-semibold text-white">
                        {result.counts.roadsOrPaths}
                      </span>
                    </div>
                  </div>

                  {/* Land Cover Composition Bar & Area Breakdown */}
                  <div className="rounded-xl border border-slate-800 bg-[#07090E] p-3 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                      <span>Land-Cover Area Distribution</span>
                      <span className="font-mono-tabular text-[11px] text-slate-400">
                        Total {formatCompactArea(result.areaSqMeters)}
                      </span>
                    </div>

                    {/* Stacked Proportional Bar */}
                    <div className="h-3 w-full rounded-full overflow-hidden flex bg-slate-900 border border-slate-800">
                      {result.landCover.map((item) => (
                        <div
                          key={`${item.category}-${item.label}`}
                          style={{
                            width: `${item.percentage}%`,
                            backgroundColor: LAND_COVER_COLORS[item.category] || '#94A3B8',
                          }}
                          title={`${item.label}: ${item.percentage.toFixed(1)}% (${formatCompactArea(item.areaSqMeters)})`}
                        />
                      ))}
                    </div>

                    {/* Detailed Table */}
                    <div className="divide-y divide-slate-800/70">
                      {result.landCover.map((item) => (
                        <div
                          key={`${item.category}-${item.label}`}
                          className="py-2 flex items-start justify-between gap-3 text-xs"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-xs mt-1 shrink-0"
                              style={{
                                backgroundColor: LAND_COVER_COLORS[item.category] || '#94A3B8',
                              }}
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-slate-100">{item.label}</div>
                              {item.description && (
                                <div className="text-[11px] text-slate-400 leading-snug">
                                  {item.description}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="text-right font-mono-tabular shrink-0">
                            <div className="text-slate-100 font-semibold">
                              {item.percentage.toFixed(1)}%
                            </div>
                            <div className="text-[10.5px] text-emerald-300">
                              {formatCompactArea(item.areaSqMeters)} · {item.areaAcres.toFixed(2)} ac
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* OpenStreetMap & Survey Waypoints Cross-Reference */}
                  <div className="rounded-xl border border-slate-800 bg-[#07090E] p-3 space-y-1.5 text-[11px]">
                    <div className="font-semibold text-slate-200 flex items-center justify-between">
                      <span>GIS Database Cross-Check (Inside Polygon)</span>
                      <span className="font-mono-tabular text-rose-300">
                        {waypointsInside.length} Survey WPs Inside
                      </span>
                    </div>
                    {result.osmSummary.available ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1 text-slate-400 font-mono-tabular">
                        <span>OSM Buildings: {result.osmSummary.buildings}</span>
                        <span>OSM Trees: {result.osmSummary.trees}</span>
                        <span>OSM Forest: {result.osmSummary.forestWoodPolygons}</span>
                        <span>OSM Farmland: {result.osmSummary.agriculturalPolygons}</span>
                        <span>OSM Vacant/Grass: {result.osmSummary.vacantOpenPolygons}</span>
                        <span>OSM Water: {result.osmSummary.waterFeatures}</span>
                      </div>
                    ) : (
                      <div className="text-slate-500">
                        OpenStreetMap vector records unavailable ({result.osmSummary.note || 'offline/timeout'}); using satellite visual detection.
                      </div>
                    )}
                  </div>

                  {/* Export & GIS Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {onSavePolygonAttributes && (
                      <button
                        type="button"
                        disabled={savingAttrs}
                        onClick={() => void handleSaveToPolygonAttributes()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                      >
                        <Table2 className="w-3.5 h-3.5" />
                        <span>{savingAttrs ? 'Saving...' : 'Save Counts to Attributes'}</span>
                      </button>
                    )}

                    {onAddDetectedWaypoints && filteredPins.length > 0 && (
                      <button
                        type="button"
                        disabled={savingWaypoints}
                        onClick={() => void handleAddPinsAsWaypoints()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-xs font-semibold text-slate-950 cursor-pointer"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>
                          {savingWaypoints
                            ? 'Adding...'
                            : `Add ${filteredPins.length} Pins as Waypoints`}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleDownloadCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111722] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Export CSV Report</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
