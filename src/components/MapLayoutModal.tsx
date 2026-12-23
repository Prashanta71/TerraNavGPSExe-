import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Compass,
  Download,
  FileCode2,
  FileImage,
  FileText,
  Globe,
  Grid3X3,
  Layers,
  LayoutTemplate,
  Loader2,
  Maximize2,
  Minus,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  RotateCw,
  Ruler,
  SlidersHorizontal,
  Table2,
  Tag,
  Trash2,
  Type,
  Wand2,
  X,
} from 'lucide-react';
import type {
  CustomAttributeField,
  MapDrawingStroke,
  MapLayerVisibility,
  RenderedImageOverlay,
  SpatialLayerTarget,
  SpatialRasterOverlay,
  SurveyPolygon,
  SurveyTrack,
  Waypoint,
} from '../types/gis';
import {
  buildMapLayoutSvg,
  createDefaultLayerLabelsConfig,
  createDefaultLegendConfig,
  DEFAULT_LEGEND_LAYER_ORDER,
  estimateLabelWidth,
  exportLayoutPdfFile,
  exportLayoutRasterFile,
  exportLayoutSvgFile,
  fetchEmbeddedOverlayImages,
  fetchLayoutBackdropTiles,
  FONT_FAMILY_CSS,
  getAttributeLayerRows,
  getAvailableAttributeColumns,
  getDefaultAttributeColumns,
  getMapLayoutOverlayMeta,
  PAGE_SPECS,
  resolveFeatureLabelText,
  THEMES,
  type EmbeddedTile,
  type LabelFontFamilyId,
  type LayerLabelConfig,
  type LayoutBackdropId,
  type LayoutDataset,
  type LayoutExtentMode,
  type LayoutNorthArrowStyle,
  type LayoutPageSizeId,
  type LayoutScaleUnits,
  type LayoutThemeId,
  type LegendHitBox,
  type LegendLayerKey,
  type MapCustomTextItem,
  type MapLayoutConfig,
  type MapLegendConfig,
} from '../utils/mapLayoutRender';
import {
  bindLongPressProps,
  checkDoubleTap,
  createLongPressTracker,
  createTapTracker,
  shouldSuppressClickAfterLongPress,
} from '../utils/doubleTap';
import type { LayerSymbologyRule } from '../utils/layerSymbology';
import { LegendWizardModal } from './LegendWizardModal';

interface MapLayoutModalProps {
  open: boolean;
  onClose: () => void;
  waypoints: Waypoint[];
  polygons: SurveyPolygon[];
  tracks: SurveyTrack[];
  drawings: MapDrawingStroke[];
  imageOverlays: RenderedImageOverlay[];
  spatialOverlay: SpatialRasterOverlay | null;
  polygonSymbology?: LayerSymbologyRule | null;
  trackSymbology?: LayerSymbologyRule | null;
  waypointSymbology?: LayerSymbologyRule | null;
  schemaByLayer?: Record<SpatialLayerTarget, CustomAttributeField[]>;
  layerVisibility?: MapLayerVisibility;
  currentView?: { center: { lat: number; lng: number }; latSpan: number };
}

type LayoutControlTab = 'heading' | 'elements' | 'layers' | 'labels' | 'table';

const LABEL_COLOR_SWATCHES = [
  '#0F172A',
  '#FFFFFF',
  '#FACC15',
  '#10B981',
  '#E11D48',
  '#0284C7',
];

const PAGE_ASPECT_CLASSES: Record<LayoutPageSizeId, string> = {
  a4_landscape: 'aspect-[1122/794]',
  a4_portrait: 'aspect-[794/1122]',
  a3_landscape: 'aspect-[1400/990]',
  letter_landscape: 'aspect-[1056/816]',
  square_1_1: 'aspect-square',
};

function normalizeAngle180(deg: number): number {
  let a = (((deg + 180) % 360) + 360) % 360 - 180;
  if (Math.abs(a) <= 2.5) a = 0;
  else if (Math.abs(a - 90) <= 2.5) a = 90;
  else if (Math.abs(a + 90) <= 2.5) a = -90;
  else if (Math.abs(a - 45) <= 2.2) a = 45;
  else if (Math.abs(a + 45) <= 2.2) a = -45;
  return Math.round(a);
}

export const MapLayoutModal: React.FC<MapLayoutModalProps> = ({
  open,
  onClose,
  waypoints,
  polygons,
  tracks,
  drawings,
  imageOverlays,
  spatialOverlay,
  polygonSymbology = null,
  trackSymbology = null,
  waypointSymbology = null,
  schemaByLayer,
  layerVisibility,
  currentView,
}) => {
  const [activeTab, setActiveTab] = useState<LayoutControlTab>('heading');
  const [activeLabelLayer, setActiveLabelLayer] = useState<SpatialLayerTarget>('polygon');
  const [legendWizardOpen, setLegendWizardOpen] = useState<boolean>(false);
  const [config, setConfig] = useState<MapLayoutConfig>(() => {
    const initialLayer: SpatialLayerTarget =
      waypoints.length > 0
        ? 'waypoint'
        : polygons.length > 0
          ? 'polygon'
          : tracks.length > 0
            ? 'track'
            : 'waypoint';
    return {
      title: 'Field Survey Map',
      subtitle: 'WGS 84 Geographic Reference & Measured Features',
      author: 'Field Survey Team',
      dateText: new Date().toLocaleDateString(),
      notes: 'Prepared in TerraNavGPS Premium Map Layout Composer',
      pageSize: 'a4_landscape',
      theme: 'classic_light',
      backdrop: 'osm_tiles',
      northArrowStyle: 'compass_rose',
      scaleUnits: 'both',
      extentMode: 'auto_fit',
      mapZoomFactor: 1,
      mapPanNorm: { dx: 0, dy: 0 },
      showGrid: true,
      showLegend: true,
      legendConfig: createDefaultLegendConfig(),
      showStatsBox: true,
      showWorldMap: true,
      showNorthArrow: true,
      showScaleBar: true,
      showWaypoints: layerVisibility ? layerVisibility.waypoints : true,
      showWaypointLabels: layerVisibility ? layerVisibility.waypointLabels : true,
      showPolygons: layerVisibility ? layerVisibility.polygons : true,
      showTracks: layerVisibility ? layerVisibility.tracks : true,
      showDrawings: layerVisibility ? layerVisibility.drawings : true,
      showImageOverlays: layerVisibility ? layerVisibility.imageOverlays : true,
      showSpatialOverlay: layerVisibility ? layerVisibility.spatialOverlay : true,
      featureLabels: createDefaultLayerLabelsConfig(),
      customTexts: [],
      showAttributeTable: false,
      attributeTableLayer: initialLayer,
      attributeTableTitle: '',
      attributeTableColumns: getDefaultAttributeColumns(initialLayer, {
        waypoints,
        polygons,
        tracks,
        schemaByLayer,
      }),
      attributeTableSelectedIds: null,
      attributeTableMaxRows: 8,
    };
  });

  const [tiles, setTiles] = useState<EmbeddedTile[]>([]);
  const [overlayDataUrls, setOverlayDataUrls] = useState<Record<string, string>>({});
  const [assetsLoading, setAssetsLoading] = useState<boolean>(false);
  const [busyExport, setBusyExport] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [selectedCustomTextId, setSelectedCustomTextId] = useState<string | null>(null);
  const [focusCustomTextToken, setFocusCustomTextToken] = useState<number>(0);
  const [liveTransformDraft, setLiveTransformDraft] = useState<{
    id: string;
    rx: number;
    ry: number;
    rotationDeg: number;
  } | null>(null);
  const [legendEditor, setLegendEditor] = useState<{
    hit: LegendHitBox;
    value: string;
  } | null>(null);

  const overlaySvgRef = useRef<SVGSVGElement | null>(null);
  const customTextInputRef = useRef<HTMLInputElement | null>(null);
  const legendInputRef = useRef<HTMLInputElement | null>(null);
  const legendTapRef = useRef(createTapTracker());
  const legendLongPressRef = useRef(createLongPressTracker());
  const customTextTapRef = useRef(createTapTracker());
  const customTextLongPressRef = useRef(createLongPressTracker());
  const [livePanOffsetSvg, setLivePanOffsetSvg] = useState<{ dx: number; dy: number } | null>(
    null
  );
  const dragSessionRef = useRef<
    | {
        mode: 'move';
        id: string;
        pointerId: number;
        startSvgX: number;
        startSvgY: number;
        origRx: number;
        origRy: number;
        origRotationDeg: number;
        moved: boolean;
      }
    | {
        mode: 'rotate';
        id: string;
        pointerId: number;
        centerX: number;
        centerY: number;
        startAngleDeg: number;
        origRx: number;
        origRy: number;
        origRotationDeg: number;
        moved: boolean;
      }
    | {
        mode: 'pan_map';
        pointerId: number;
        startSvgX: number;
        startSvgY: number;
        curSvgX: number;
        curSvgY: number;
        moved: boolean;
      }
    | null
  >(null);

  const dataset = useMemo<LayoutDataset>(
    () => ({
      waypoints,
      polygons,
      tracks,
      drawings,
      imageOverlays,
      spatialOverlay,
      polygonSymbology,
      trackSymbology,
      waypointSymbology,
      schemaByLayer,
      currentView,
    }),
    [
      waypoints,
      polygons,
      tracks,
      drawings,
      imageOverlays,
      spatialOverlay,
      polygonSymbology,
      trackSymbology,
      waypointSymbology,
      schemaByLayer,
      currentView,
    ]
  );

  // Sync map layer visibility from the live map whenever visibility changes or layout opens
  useEffect(() => {
    if (!layerVisibility) return;
    setConfig((prev) => ({
      ...prev,
      showWaypoints: layerVisibility.waypoints,
      showWaypointLabels: layerVisibility.waypointLabels,
      showPolygons: layerVisibility.polygons,
      showTracks: layerVisibility.tracks,
      showDrawings: layerVisibility.drawings,
      showImageOverlays: layerVisibility.imageOverlays,
      showSpatialOverlay: layerVisibility.spatialOverlay,
    }));
  }, [layerVisibility, open]);

  // Automatically enable newly added layers in Legend when features/layers appear on the map
  const prevActiveCountsRef = useRef<Record<LegendLayerKey, number>>({
    waypoints: waypoints.length,
    tracks: tracks.filter((t) => t.visible !== false).length,
    polygons: polygons.filter((p) => p.visible !== false).length,
    drawings: drawings.length,
    imageOverlays: imageOverlays.filter((o) => o.visible).length,
    spatialOverlay: spatialOverlay && spatialOverlay.visible ? 1 : 0,
  });

  useEffect(() => {
    const nextCounts: Record<LegendLayerKey, number> = {
      waypoints: waypoints.length,
      tracks: tracks.filter((t) => t.visible !== false).length,
      polygons: polygons.filter((p) => p.visible !== false).length,
      drawings: drawings.length,
      imageOverlays: imageOverlays.filter((o) => o.visible).length,
      spatialOverlay: spatialOverlay && spatialOverlay.visible ? 1 : 0,
    };
    const prevCounts = prevActiveCountsRef.current;
    const newlyAdded = (Object.keys(nextCounts) as LegendLayerKey[]).filter(
      (k) => prevCounts[k] === 0 && nextCounts[k] > 0
    );
    prevActiveCountsRef.current = nextCounts;

    if (newlyAdded.length === 0) return;
    setConfig((prev) => {
      const nextIncluded = { ...prev.legendConfig.includedLayers };
      let changed = false;
      for (const k of newlyAdded) {
        if (!nextIncluded[k]) {
          nextIncluded[k] = true;
          changed = true;
        }
      }
      if (!changed) return prev;
      return {
        ...prev,
        legendConfig: {
          ...prev.legendConfig,
          includedLayers: nextIncluded,
        },
      };
    });
  }, [waypoints, tracks, polygons, drawings, imageOverlays, spatialOverlay]);

  // Fetch basemap tiles + inline georeferenced overlays whenever extent, page geometry, backdrop, or datasets change
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const timer = window.setTimeout(() => {
      setAssetsLoading(true);
      void Promise.all([
        fetchLayoutBackdropTiles(config, dataset),
        fetchEmbeddedOverlayImages(config, dataset),
      ])
        .then(([nextTiles, nextOverlayUrls]) => {
          if (cancelled) return;
          setTiles(nextTiles);
          setOverlayDataUrls(nextOverlayUrls);
          setAssetsLoading(false);
        })
        .catch(() => {
          if (cancelled) return;
          setTiles([]);
          setAssetsLoading(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    open,
    config.backdrop,
    config.pageSize,
    config.extentMode,
    config.mapZoomFactor,
    config.mapPanNorm,
    config.showGrid,
    config.showWaypoints,
    config.showPolygons,
    config.showTracks,
    config.showDrawings,
    config.showImageOverlays,
    config.showSpatialOverlay,
    config.showWorldMap,
    config.showAttributeTable,
    config.attributeTableLayer,
    config.attributeTableMaxRows,
    config.attributeTableColumns.length,
    config.attributeTableSelectedIds,
    dataset,
  ]);

  const previewConfig = useMemo(
    () => ({ ...config, customTexts: [] }),
    [
      config.title,
      config.subtitle,
      config.author,
      config.dateText,
      config.notes,
      config.pageSize,
      config.theme,
      config.backdrop,
      config.northArrowStyle,
      config.scaleUnits,
      config.extentMode,
      config.mapZoomFactor,
      config.mapPanNorm,
      config.showGrid,
      config.showLegend,
      config.legendConfig,
      config.showStatsBox,
      config.showWorldMap,
      config.showNorthArrow,
      config.showScaleBar,
      config.showWaypoints,
      config.showWaypointLabels,
      config.showPolygons,
      config.showTracks,
      config.showDrawings,
      config.showImageOverlays,
      config.showSpatialOverlay,
      config.featureLabels,
      config.showAttributeTable,
      config.attributeTableLayer,
      config.attributeTableTitle,
      config.attributeTableColumns,
      config.attributeTableSelectedIds,
      config.attributeTableMaxRows,
    ]
  );

  const svgMarkup = useMemo(() => {
    if (!open) return '';
    return buildMapLayoutSvg(previewConfig, dataset, tiles, overlayDataUrls, {
      omitCustomTexts: true,
    });
  }, [open, previewConfig, dataset, tiles, overlayDataUrls]);

  const overlayMeta = useMemo(
    () => getMapLayoutOverlayMeta(previewConfig, dataset),
    [previewConfig, dataset]
  );

  // Safely project the composed SVG into an ObjectURL rendered inside <img> (no raw HTML injection)
  useEffect(() => {
    if (!open || !svgMarkup) {
      setPreviewUrl('');
      return;
    }
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [open, svgMarkup]);

  useEffect(() => {
    if (focusCustomTextToken > 0 && selectedCustomTextId) {
      const id = window.setTimeout(() => {
        customTextInputRef.current?.focus();
        customTextInputRef.current?.select();
      }, 30);
      return () => window.clearTimeout(id);
    }
  }, [focusCustomTextToken, selectedCustomTextId]);

  useEffect(() => {
    if (legendEditor) {
      const id = window.setTimeout(() => {
        legendInputRef.current?.focus();
        legendInputRef.current?.select();
      }, 30);
      return () => window.clearTimeout(id);
    }
  }, [legendEditor]);

  const availableAttrCols = useMemo(
    () => getAvailableAttributeColumns(config.attributeTableLayer, dataset),
    [config.attributeTableLayer, dataset]
  );

  const layerAttrRows = useMemo(
    () => getAttributeLayerRows(config.attributeTableLayer, dataset),
    [config.attributeTableLayer, dataset]
  );

  const labelLayerFields = useMemo(
    () => getAvailableAttributeColumns(activeLabelLayer, dataset),
    [activeLabelLayer, dataset]
  );

  const labelLayerFeatures = useMemo(() => {
    const activeCfg = config.featureLabels[activeLabelLayer];
    if (activeLabelLayer === 'polygon') {
      return polygons.map((p) => ({
        id: p.id,
        primaryName: p.name,
        autoValue: resolveFeatureLabelText('polygon', p, activeCfg.fieldId),
      }));
    }
    if (activeLabelLayer === 'track') {
      return tracks.map((t) => ({
        id: t.id,
        primaryName: t.name,
        autoValue: resolveFeatureLabelText('track', t, activeCfg.fieldId),
      }));
    }
    return waypoints.map((w) => ({
      id: w.id,
      primaryName: w.code || w.name,
      autoValue: resolveFeatureLabelText('waypoint', w, activeCfg.fieldId),
    }));
  }, [activeLabelLayer, config.featureLabels, polygons, tracks, waypoints]);

  if (!open) return null;

  const pageSpec = PAGE_SPECS[config.pageSize];
  const sanitizeFilenameBase = () => {
    const raw = (config.title || 'terranav_map_layout')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return raw || 'terranav_map_layout';
  };

  const handleRunExport = async (
    label: string,
    action: (fileBase: string) => Promise<void>
  ) => {
    setBusyExport(label);
    setExportError(null);
    setExportStatus(null);
    try {
      const base = sanitizeFilenameBase();
      await action(base);
      setExportStatus(`${label} layout exported successfully`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : `Failed to export ${label}`);
    } finally {
      setBusyExport(null);
    }
  };

  const toggleField = <K extends keyof MapLayoutConfig>(key: K, value: MapLayoutConfig[K]) => {
    setConfig((prev) => {
      if (key === 'showWaypointLabels') {
        const enabled = Boolean(value);
        return {
          ...prev,
          showWaypointLabels: enabled,
          featureLabels: {
            ...prev.featureLabels,
            waypoint: {
              ...prev.featureLabels.waypoint,
              enabled,
            },
          },
        };
      }
      if (key === 'extentMode') {
        return {
          ...prev,
          extentMode: value as LayoutExtentMode,
          mapZoomFactor: 1,
          mapPanNorm: { dx: 0, dy: 0 },
        };
      }
      return { ...prev, [key]: value };
    });
  };

  const handleZoomMapBy = (multiplier: number) => {
    setConfig((prev) => {
      const cur = prev.mapZoomFactor ?? 1;
      const next = Math.max(0.05, Math.min(16, Number((cur * multiplier).toFixed(3))));
      return { ...prev, mapZoomFactor: next };
    });
  };

  const handleFitMapToLayout = () => {
    setConfig((prev) => ({
      ...prev,
      extentMode: 'auto_fit',
      mapZoomFactor: 1,
      mapPanNorm: { dx: 0, dy: 0 },
    }));
  };

  const updateLayerLabel = (
    target: SpatialLayerTarget,
    updater: (prev: LayerLabelConfig) => LayerLabelConfig
  ) => {
    setConfig((prev) => {
      const nextLayerCfg = updater(prev.featureLabels[target]);
      const nextVisibility: Partial<MapLayoutConfig> = {};
      if (target === 'waypoint') {
        nextVisibility.showWaypointLabels = nextLayerCfg.enabled;
        if (nextLayerCfg.enabled && !prev.showWaypoints) nextVisibility.showWaypoints = true;
      } else if (target === 'polygon') {
        if (nextLayerCfg.enabled && !prev.showPolygons) nextVisibility.showPolygons = true;
      } else if (target === 'track') {
        if (nextLayerCfg.enabled && !prev.showTracks) nextVisibility.showTracks = true;
      }
      return {
        ...prev,
        ...nextVisibility,
        featureLabels: {
          ...prev.featureLabels,
          [target]: nextLayerCfg,
        },
      };
    });
  };

  const handleChangeTableLayer = (nextLayer: SpatialLayerTarget) => {
    setConfig((prev) => ({
      ...prev,
      attributeTableLayer: nextLayer,
      attributeTableColumns: getDefaultAttributeColumns(nextLayer, dataset),
      attributeTableSelectedIds: null,
    }));
  };

  const handleToggleAttributeCol = (colId: string) => {
    setConfig((prev) => {
      const exists = prev.attributeTableColumns.includes(colId);
      const nextCols = exists
        ? prev.attributeTableColumns.filter((id) => id !== colId)
        : [...prev.attributeTableColumns, colId];
      // Preserve logical order defined in availableAttrCols
      const orderMap = new Map(availableAttrCols.map((c, idx) => [c.id, idx]));
      nextCols.sort((a, b) => (orderMap.get(a) ?? 999) - (orderMap.get(b) ?? 999));
      return { ...prev, attributeTableColumns: nextCols };
    });
  };

  const handleToggleAttrRow = (rowId: string) => {
    setConfig((prev) => {
      const allIds = layerAttrRows.map((r) => r.id);
      const current = prev.attributeTableSelectedIds ?? allIds;
      const exists = current.includes(rowId);
      const next = exists ? current.filter((id) => id !== rowId) : [...current, rowId];
      return {
        ...prev,
        attributeTableSelectedIds: next.length === allIds.length ? null : next,
      };
    });
  };

  const customTexts = config.customTexts ?? [];
  const selectedCustomText =
    customTexts.find((item) => item.id === selectedCustomTextId) ?? null;

  const handleAddCustomText = () => {
    const idx = customTexts.length;
    const offsetX = ((idx % 3) - 1) * 0.06;
    const offsetY = ((idx % 5) - 2) * 0.05;
    const newItem: MapCustomTextItem = {
      id: `ctxt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: 'New Map Text',
      rx: Math.max(0.12, Math.min(0.88, 0.5 + offsetX)),
      ry: Math.max(0.12, Math.min(0.88, 0.5 + offsetY)),
      rotationDeg: 0,
      fontFamily: 'sans',
      fontSize: 13,
      fontWeight: 'bold',
      fontStyle: 'normal',
      color: 'auto',
      haloColor: 'auto',
      haloWidth: 2.8,
    };
    setConfig((prev) => ({
      ...prev,
      customTexts: [...(prev.customTexts ?? []), newItem],
    }));
    setSelectedCustomTextId(newItem.id);
    setFocusCustomTextToken((t) => t + 1);
  };

  const updateCustomText = (
    id: string,
    updater: (prev: MapCustomTextItem) => MapCustomTextItem
  ) => {
    setConfig((prev) => ({
      ...prev,
      customTexts: (prev.customTexts ?? []).map((item) =>
        item.id === id ? updater(item) : item
      ),
    }));
  };

  const handleDeleteCustomText = (id: string) => {
    setConfig((prev) => ({
      ...prev,
      customTexts: (prev.customTexts ?? []).filter((item) => item.id !== id),
    }));
    if (selectedCustomTextId === id) {
      setSelectedCustomTextId(null);
    }
  };

  const openLegendTextEditor = (hit: LegendHitBox) => {
    setSelectedCustomTextId(null);
    setLegendEditor({
      hit,
      value: hit.currentText,
    });
  };

  const saveLegendEditor = () => {
    if (!legendEditor) return;
    const trimmed = legendEditor.value.trim();
    if (legendEditor.hit.key === 'title') {
      toggleField('legendConfig', {
        ...config.legendConfig,
        title: trimmed || 'LEGEND',
      });
    } else {
      const nextOverrides = { ...(config.legendConfig.textOverrides ?? {}) };
      if (!trimmed || trimmed === legendEditor.hit.defaultText) {
        delete nextOverrides[legendEditor.hit.key];
      } else {
        nextOverrides[legendEditor.hit.key] = trimmed;
      }
      toggleField('legendConfig', {
        ...config.legendConfig,
        textOverrides: nextOverrides,
      });
    }
    setLegendEditor(null);
  };

  const clientToSvgCoords = (clientX: number, clientY: number) => {
    const svgEl = overlaySvgRef.current;
    if (!svgEl) return null;
    const rect = svgEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * overlayMeta.svgWidth,
      y: ((clientY - rect.top) / rect.height) * overlayMeta.svgHeight,
    };
  };

  const handleOverlaySvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const pt = clientToSvgCoords(e.clientX, e.clientY);
    if (!pt) return;
    const insideMapFrame =
      pt.x >= overlayMeta.mapX &&
      pt.x <= overlayMeta.mapX + overlayMeta.mapW &&
      pt.y >= overlayMeta.mapY &&
      pt.y <= overlayMeta.mapY + overlayMeta.mapH;
    if (!insideMapFrame) return;

    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragSessionRef.current = {
      mode: 'pan_map',
      pointerId: e.pointerId,
      startSvgX: pt.x,
      startSvgY: pt.y,
      curSvgX: pt.x,
      curSvgY: pt.y,
      moved: false,
    };
  };

  const handleOverlaySvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const session = dragSessionRef.current;
    if (!session || e.pointerId !== session.pointerId) return;
    const pt = clientToSvgCoords(e.clientX, e.clientY);
    if (!pt) return;

    if (session.mode === 'pan_map') {
      const dx = pt.x - session.startSvgX;
      const dy = pt.y - session.startSvgY;
      if (!session.moved && Math.hypot(dx, dy) < 3) return;
      session.moved = true;
      session.curSvgX = pt.x;
      session.curSvgY = pt.y;
      setLivePanOffsetSvg({ dx, dy });
    } else if (session.mode === 'move') {
      const dx = pt.x - session.startSvgX;
      const dy = pt.y - session.startSvgY;
      if (!session.moved && Math.hypot(dx, dy) < 2.5) return;
      session.moved = true;
      const nextRx = Math.max(
        0.02,
        Math.min(0.98, session.origRx + dx / Math.max(1, overlayMeta.mapW))
      );
      const nextRy = Math.max(
        0.02,
        Math.min(0.98, session.origRy + dy / Math.max(1, overlayMeta.mapH))
      );
      setLiveTransformDraft({
        id: session.id,
        rx: nextRx,
        ry: nextRy,
        rotationDeg: session.origRotationDeg,
      });
    } else {
      session.moved = true;
      const curAngleDeg =
        (Math.atan2(pt.y - session.centerY, pt.x - session.centerX) * 180) / Math.PI;
      const nextRot = normalizeAngle180(
        session.origRotationDeg + (curAngleDeg - session.startAngleDeg)
      );
      setLiveTransformDraft({
        id: session.id,
        rx: session.origRx,
        ry: session.origRy,
        rotationDeg: nextRot,
      });
    }
  };

  const finishOverlayDragSession = (e: React.PointerEvent<SVGSVGElement>) => {
    const session = dragSessionRef.current;
    if (!session || e.pointerId !== session.pointerId) return;
    dragSessionRef.current = null;
    if (session.mode === 'pan_map') {
      if (session.moved) {
        const dxSvg = session.curSvgX - session.startSvgX;
        const dySvg = session.curSvgY - session.startSvgY;
        const deltaNx = -(dxSvg / Math.max(1, overlayMeta.mapW)) * overlayMeta.spanNx;
        const deltaNy = -(dySvg / Math.max(1, overlayMeta.mapH)) * overlayMeta.spanNy;
        setConfig((prev) => ({
          ...prev,
          mapPanNorm: {
            dx: (prev.mapPanNorm?.dx ?? 0) + deltaNx,
            dy: (prev.mapPanNorm?.dy ?? 0) + deltaNy,
          },
        }));
      }
      setLivePanOffsetSvg(null);
      return;
    }
    if (session.moved && liveTransformDraft && liveTransformDraft.id === session.id) {
      const committed = liveTransformDraft;
      updateCustomText(session.id, (prev) => ({
        ...prev,
        rx: committed.rx,
        ry: committed.ry,
        rotationDeg: committed.rotationDeg,
      }));
    }
    setLiveTransformDraft(null);
  };

  const handleOverlaySvgWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const pt = clientToSvgCoords(e.clientX, e.clientY);
    if (!pt) return;
    const insideMapFrame =
      pt.x >= overlayMeta.mapX &&
      pt.x <= overlayMeta.mapX + overlayMeta.mapW &&
      pt.y >= overlayMeta.mapY &&
      pt.y <= overlayMeta.mapY + overlayMeta.mapH;
    if (!insideMapFrame) return;
    e.stopPropagation();
    if (e.deltaY < 0) {
      handleZoomMapBy(1.18);
    } else if (e.deltaY > 0) {
      handleZoomMapBy(0.84);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[2000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Final Map Layout View"
    >
      <div className="w-full max-w-[1360px] h-[94dvh] bg-[#0B0E17] border border-slate-700/80 rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header + Quick Export Bar */}
        <header className="px-3 sm:px-4 py-2.5 bg-[#111722] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded bg-sky-500/15 border border-sky-500/40 flex items-center justify-center shrink-0">
              <LayoutTemplate className="w-4 h-4 text-sky-400" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-100 truncate">
                Final Map Layout View
              </h2>
              <p className="text-[11px] font-mono-tabular text-slate-400 truncate">
                {pageSpec.label} · {waypoints.length} WP · {polygons.length} Poly · {tracks.length} Trk
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busyExport !== null}
              onClick={() =>
                void handleRunExport('PDF', (base) =>
                  exportLayoutPdfFile(config, dataset, `${base}.pdf`)
                )
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              {busyExport === 'PDF' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileText className="w-3.5 h-3.5" />
              )}
              <span>PDF</span>
            </button>

            <button
              type="button"
              disabled={busyExport !== null}
              onClick={() =>
                void handleRunExport('JPEG', (base) =>
                  exportLayoutRasterFile(config, dataset, 'jpeg', 2.4, `${base}.jpg`)
                )
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              {busyExport === 'JPEG' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileImage className="w-3.5 h-3.5" />
              )}
              <span>JPEG</span>
            </button>

            <button
              type="button"
              disabled={busyExport !== null}
              onClick={() =>
                void handleRunExport('PNG', (base) =>
                  exportLayoutRasterFile(config, dataset, 'png', 2.4, `${base}.png`)
                )
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              {busyExport === 'PNG' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>PNG</span>
            </button>

            <button
              type="button"
              disabled={busyExport !== null}
              onClick={() =>
                void handleRunExport('SVG', (base) =>
                  exportLayoutSvgFile(config, dataset, `${base}.svg`)
                )
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              {busyExport === 'SVG' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileCode2 className="w-3.5 h-3.5" />
              )}
              <span>SVG</span>
            </button>

            <button
              type="button"
              disabled={busyExport !== null}
              onClick={() =>
                void handleRunExport('WebP', (base) =>
                  exportLayoutRasterFile(config, dataset, 'webp', 2.4, `${base}.webp`)
                )
              }
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-50 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
            >
              {busyExport === 'WebP' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileImage className="w-3.5 h-3.5 text-slate-300" />
              )}
              <span>WebP</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Map Layout View"
              className="ml-1 p-1.5 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Body: Left Cartographic Controls + Right Live Sheet Preview */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left Controls */}
          <aside className="w-full lg:w-[340px] max-h-[38dvh] lg:max-h-none border-b lg:border-b-0 lg:border-r border-slate-800 bg-[#0E131D] flex flex-col shrink-0 overflow-hidden">
            {/* Control Tabs */}
            <div className="grid grid-cols-5 border-b border-slate-800 bg-[#111722] shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('heading')}
                className={`py-2 px-1 flex items-center justify-center gap-1 text-[11px] font-semibold border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'heading'
                    ? 'border-sky-400 text-sky-300 bg-sky-500/10'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Type className="w-3.5 h-3.5 shrink-0" />
                <span>Heading</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('elements')}
                className={`py-2 px-1 flex items-center justify-center gap-1 text-[11px] font-semibold border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'elements'
                    ? 'border-sky-400 text-sky-300 bg-sky-500/10'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Compass className="w-3.5 h-3.5 shrink-0" />
                <span>Elements</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('layers')}
                className={`py-2 px-1 flex items-center justify-center gap-1 text-[11px] font-semibold border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'layers'
                    ? 'border-sky-400 text-sky-300 bg-sky-500/10'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>Layers</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('labels')}
                className={`py-2 px-1 flex items-center justify-center gap-1 text-[11px] font-semibold border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'labels'
                    ? 'border-sky-400 text-sky-300 bg-sky-500/10'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Tag className="w-3.5 h-3.5 shrink-0" />
                <span>Labels</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('table')}
                className={`py-2 px-1 flex items-center justify-center gap-1 text-[11px] font-semibold border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'table'
                    ? 'border-sky-400 text-sky-300 bg-sky-500/10'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Table2 className="w-3.5 h-3.5 shrink-0" />
                <span>Table</span>
              </button>
            </div>

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {activeTab === 'heading' && (
                <>
                  <div className="space-y-2">
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-300">
                        Map Heading Title
                      </span>
                      <input
                        type="text"
                        value={config.title}
                        onChange={(e) => toggleField('title', e.target.value)}
                        placeholder="e.g., Parcel Boundary & Elevation Survey"
                        className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                      />
                    </label>

                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-300">
                        Subtitle / Project Line
                      </span>
                      <input
                        type="text"
                        value={config.subtitle}
                        onChange={(e) => toggleField('subtitle', e.target.value)}
                        placeholder="WGS 84 Geographic Reference"
                        className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                      />
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-[11px] font-semibold text-slate-300">
                          Author / Org
                        </span>
                        <input
                          type="text"
                          value={config.author}
                          onChange={(e) => toggleField('author', e.target.value)}
                          className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11px] font-semibold text-slate-300">Date</span>
                        <input
                          type="text"
                          value={config.dateText}
                          onChange={(e) => toggleField('dateText', e.target.value)}
                          className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                        />
                      </label>
                    </div>

                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-300">
                        Sheet Marginalia Note
                      </span>
                      <input
                        type="text"
                        value={config.notes}
                        onChange={(e) => toggleField('notes', e.target.value)}
                        placeholder="Optional surveyor note..."
                        className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                      />
                    </label>
                  </div>

                  <div className="pt-2 border-t border-slate-800 space-y-2.5">
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                        <Printer className="w-3.5 h-3.5 text-sky-400" />
                        Page Size & Orientation
                      </span>
                      <select
                        value={config.pageSize}
                        onChange={(e) =>
                          toggleField('pageSize', e.target.value as LayoutPageSizeId)
                        }
                        className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                      >
                        {Object.values(PAGE_SPECS).map((spec) => (
                          <option key={spec.id} value={spec.id}>
                            {spec.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div>
                      <span className="text-[11px] font-semibold text-slate-300 block mb-1.5">
                        Cartographic Sheet Theme
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'classic_light', label: 'Classic Print' },
                            { id: 'blueprint_dark', label: 'Blueprint' },
                            { id: 'minimal_white', label: 'Minimal' },
                          ] as { id: LayoutThemeId; label: string }[]
                        ).map((themeItem) => (
                          <button
                            key={themeItem.id}
                            type="button"
                            onClick={() => toggleField('theme', themeItem.id)}
                            className={`px-2 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                              config.theme === themeItem.id
                                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                                : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {themeItem.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}

              {activeTab === 'elements' && (
                <div className="space-y-3">
                  <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2">
                    <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                      <span className="flex items-center gap-2 font-medium">
                        <Compass className="w-3.5 h-3.5 text-sky-400" />
                        North Arrow
                      </span>
                      <input
                        type="checkbox"
                        checked={config.showNorthArrow}
                        onChange={(e) => toggleField('showNorthArrow', e.target.checked)}
                        className="accent-sky-500 w-3.5 h-3.5"
                      />
                    </label>
                    {config.showNorthArrow && (
                      <div className="grid grid-cols-3 gap-1.5 pt-1">
                        {(
                          [
                            { id: 'compass_rose', label: 'Compass' },
                            { id: 'classic_arrow', label: 'Classic' },
                            { id: 'minimal_n', label: 'Minimal' },
                          ] as { id: LayoutNorthArrowStyle; label: string }[]
                        ).map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => toggleField('northArrowStyle', st.id)}
                            className={`px-2 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                              config.northArrowStyle === st.id
                                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                                : 'bg-[#07090E] border-slate-800 text-slate-400'
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2">
                    <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                      <span className="flex items-center gap-2 font-medium">
                        <Ruler className="w-3.5 h-3.5 text-emerald-400" />
                        Scale Bar & 1:N Ratio
                      </span>
                      <input
                        type="checkbox"
                        checked={config.showScaleBar}
                        onChange={(e) => toggleField('showScaleBar', e.target.checked)}
                        className="accent-sky-500 w-3.5 h-3.5"
                      />
                    </label>
                    {config.showScaleBar && (
                      <div className="grid grid-cols-3 gap-1.5 pt-1">
                        {(
                          [
                            { id: 'metric', label: 'm / km' },
                            { id: 'imperial', label: 'ft / mi' },
                            { id: 'both', label: 'Dual + 1:N' },
                          ] as { id: LayoutScaleUnits; label: string }[]
                        ).map((u) => (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => toggleField('scaleUnits', u.id)}
                            className={`px-2 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                              config.scaleUnits === u.id
                                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                                : 'bg-[#07090E] border-slate-800 text-slate-400'
                            }`}
                          >
                            {u.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2.5">
                    <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                      <span className="flex items-center gap-2 font-medium">
                        <Grid3X3 className="w-3.5 h-3.5 text-amber-400" />
                        Coordinate Grid & Edge Ticks
                      </span>
                      <input
                        type="checkbox"
                        checked={config.showGrid}
                        onChange={(e) => toggleField('showGrid', e.target.checked)}
                        className="accent-sky-500 w-3.5 h-3.5"
                      />
                    </label>

                    <div className="space-y-2 pt-0.5 border-t border-slate-800/80">
                      <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer pt-1.5">
                        <span className="flex items-center gap-2 font-medium">
                          <SlidersHorizontal className="w-3.5 h-3.5 text-purple-400" />
                          Dynamic Legend Panel
                        </span>
                        <input
                          type="checkbox"
                          checked={config.showLegend}
                          onChange={(e) => toggleField('showLegend', e.target.checked)}
                          className="accent-sky-500 w-3.5 h-3.5"
                        />
                      </label>

                      {config.showLegend && (
                        <div className="p-2.5 rounded bg-[#0B0E17] border border-slate-800 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-slate-200">
                              Legend Wizard
                            </span>
                            <div className="flex items-center gap-2 text-[10px]">
                              <button
                                type="button"
                                onClick={() =>
                                  toggleField('legendConfig', {
                                    ...config.legendConfig,
                                    includedLayers: {
                                      waypoints: true,
                                      tracks: true,
                                      polygons: true,
                                      drawings: true,
                                      imageOverlays: true,
                                      spatialOverlay: true,
                                    },
                                  })
                                }
                                className="text-sky-400 hover:underline cursor-pointer"
                              >
                                All
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  toggleField('legendConfig', {
                                    ...config.legendConfig,
                                    includedLayers: {
                                      waypoints: false,
                                      tracks: false,
                                      polygons: false,
                                      drawings: false,
                                      imageOverlays: false,
                                      spatialOverlay: false,
                                    },
                                  })
                                }
                                className="text-slate-400 hover:underline cursor-pointer"
                              >
                                None
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1">
                            {(() => {
                              const activeLegendRows = (
                                [
                                  {
                                    key: 'waypoints',
                                    label: config.legendConfig.layerLabels.waypoints || 'Waypoints',
                                    count: waypoints.length,
                                    mapVisible: config.showWaypoints,
                                  },
                                  {
                                    key: 'polygons',
                                    label: config.legendConfig.layerLabels.polygons || 'Polygons',
                                    count: polygons.filter((p) => p.visible !== false).length,
                                    mapVisible: config.showPolygons,
                                  },
                                  {
                                    key: 'tracks',
                                    label: config.legendConfig.layerLabels.tracks || 'Lines / Tracks',
                                    count: tracks.filter((t) => t.visible !== false).length,
                                    mapVisible: config.showTracks,
                                  },
                                  {
                                    key: 'drawings',
                                    label: config.legendConfig.layerLabels.drawings || 'Map Sketches',
                                    count: drawings.length,
                                    mapVisible: config.showDrawings,
                                  },
                                  {
                                    key: 'imageOverlays',
                                    label:
                                      config.legendConfig.layerLabels.imageOverlays ||
                                      'Image Map Overlays',
                                    count: imageOverlays.filter((o) => o.visible).length,
                                    mapVisible: config.showImageOverlays,
                                  },
                                  {
                                    key: 'spatialOverlay',
                                    label:
                                      spatialOverlay?.title ||
                                      config.legendConfig.layerLabels.spatialOverlay ||
                                      'Spatial Surface',
                                    count: spatialOverlay && spatialOverlay.visible ? 1 : 0,
                                    mapVisible: config.showSpatialOverlay,
                                  },
                                ] as {
                                  key: LegendLayerKey;
                                  label: string;
                                  count: number;
                                  mapVisible: boolean;
                                }[]
                              ).filter((item) => item.mapVisible && item.count > 0);

                              const activeSelectedCount = activeLegendRows.filter(
                                (item) => config.legendConfig.includedLayers[item.key]
                              ).length;

                              return (
                                <>
                                  {activeLegendRows.length === 0 ? (
                                    <div className="py-1.5 text-[11px] text-slate-400">
                                      No active layers on map yet. Add features or enable layers to populate Legend automatically.
                                    </div>
                                  ) : (
                                    activeLegendRows.map((item) => {
                                      const checked = config.legendConfig.includedLayers[item.key];
                                      return (
                                        <label
                                          key={item.key}
                                          className="flex items-center justify-between gap-2 py-0.5 text-[11px] text-slate-300 cursor-pointer hover:text-slate-100"
                                        >
                                          <span className="flex items-center gap-1.5 min-w-0 truncate">
                                            <span className="truncate">{item.label}</span>
                                            <span className="font-mono-tabular text-[10px] text-slate-500 shrink-0">
                                              ({item.count})
                                            </span>
                                          </span>
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={(e) => {
                                              const nextLegend: MapLegendConfig = {
                                                ...config.legendConfig,
                                                includedLayers: {
                                                  ...config.legendConfig.includedLayers,
                                                  [item.key]: e.target.checked,
                                                },
                                              };
                                              toggleField('legendConfig', nextLegend);
                                            }}
                                            className="accent-purple-400 w-3.5 h-3.5 shrink-0"
                                          />
                                        </label>
                                      );
                                    })
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => setLegendWizardOpen(true)}
                                    className="mt-1.5 w-full py-1.5 px-2.5 rounded bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/45 text-[11px] font-semibold text-purple-200 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                                  >
                                    <Wand2 className="w-3.5 h-3.5 text-purple-300 shrink-0" />
                                    <span>
                                      Open Legend Wizard ({activeSelectedCount}/
                                      {activeLegendRows.length} active)
                                    </span>
                                  </button>
                                </>
                              );
                            })()}
                          </div>
                        </div>
                      )}
                    </div>

                    <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                      <span className="flex items-center gap-2 font-medium">
                        <Maximize2 className="w-3.5 h-3.5 text-rose-400" />
                        Map Information & CRS Box
                      </span>
                      <input
                        type="checkbox"
                        checked={config.showStatsBox}
                        onChange={(e) => toggleField('showStatsBox', e.target.checked)}
                        className="accent-sky-500 w-3.5 h-3.5"
                      />
                    </label>

                    {config.showStatsBox && (
                      <label className="flex items-center justify-between text-[11px] text-slate-300 cursor-pointer pl-5">
                        <span className="flex items-center gap-1.5">
                          <Globe className="w-3.5 h-3.5 text-sky-400" />
                          World Map (Area of Interest)
                        </span>
                        <input
                          type="checkbox"
                          checked={config.showWorldMap !== false}
                          onChange={(e) => toggleField('showWorldMap', e.target.checked)}
                          className="accent-sky-500 w-3.5 h-3.5"
                        />
                      </label>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'layers' && (
                <div className="space-y-3">
                  <div>
                    <span className="text-[11px] font-semibold text-slate-300 block mb-1.5">
                      Map Frame Extent & Fit
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'auto_fit', label: 'Auto-Fit All Data' },
                          { id: 'current_view', label: 'Current Map View' },
                        ] as { id: LayoutExtentMode; label: string }[]
                      ).map((ext) => (
                        <button
                          key={ext.id}
                          type="button"
                          onClick={() => toggleField('extentMode', ext.id)}
                          className={`px-2 py-1.5 rounded border text-[11px] font-medium cursor-pointer ${
                            config.extentMode === ext.id
                              ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                              : 'bg-[#07090E] border-slate-800 text-slate-400'
                          }`}
                        >
                          {ext.label}
                        </button>
                      ))}
                    </div>

                    <div className="mt-2 p-2 rounded bg-[#111722] border border-slate-800 flex items-center justify-between gap-1.5">
                      <span className="text-[10.5px] font-medium text-slate-300 whitespace-nowrap">
                        Map Zoom
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleZoomMapBy(0.75)}
                          title="Zoom out map view inside layout"
                          className="w-6 h-6 inline-flex items-center justify-center rounded bg-[#07090E] border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="min-w-[44px] text-center text-[10.5px] font-mono-tabular font-semibold text-sky-300">
                          {Math.round((config.mapZoomFactor ?? 1) * 100)}%
                        </span>
                        <button
                          type="button"
                          onClick={() => handleZoomMapBy(1.333)}
                          title="Zoom in map view inside layout"
                          className="w-6 h-6 inline-flex items-center justify-center rounded bg-[#07090E] border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={handleFitMapToLayout}
                          title="Fit all survey data to layout frame"
                          className="inline-flex items-center gap-1 px-2 h-6 rounded bg-sky-600/25 border border-sky-400/60 text-sky-200 hover:bg-sky-600/40 text-[10.5px] font-medium cursor-pointer"
                        >
                          <Maximize2 className="w-3 h-3" />
                          <span>Fit</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <span className="text-[11px] font-semibold text-slate-300 block mb-1.5">
                      Basemap Backdrop
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'none', label: 'Clean Sheet' },
                          { id: 'osm_tiles', label: 'OSM Street' },
                          { id: 'topo_tiles', label: 'Topo Map' },
                        ] as { id: LayoutBackdropId; label: string }[]
                      ).map((bd) => (
                        <button
                          key={bd.id}
                          type="button"
                          onClick={() => toggleField('backdrop', bd.id)}
                          className={`px-2 py-1.5 rounded border text-[11px] font-medium cursor-pointer ${
                            config.backdrop === bd.id
                              ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                              : 'bg-[#07090E] border-slate-800 text-slate-400'
                          }`}
                        >
                          {bd.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2">
                    <div className="text-[11px] font-semibold text-slate-300 mb-1">
                      Survey & Analysis Layers
                    </div>
                    {[
                      {
                        key: 'showWaypoints' as const,
                        label: `Waypoints (${waypoints.length})`,
                      },
                      {
                        key: 'showWaypointLabels' as const,
                        label: 'Waypoint Labels',
                      },
                      {
                        key: 'showPolygons' as const,
                        label: `Polygons (${polygons.filter((p) => p.visible !== false).length})`,
                      },
                      {
                        key: 'showTracks' as const,
                        label: `GPS Tracks (${tracks.filter((t) => t.visible !== false).length})`,
                      },
                      {
                        key: 'showDrawings' as const,
                        label: `Map Drawings (${drawings.length})`,
                      },
                      {
                        key: 'showImageOverlays' as const,
                        label: `Georeferenced Images (${imageOverlays.filter((o) => o.visible).length})`,
                      },
                      {
                        key: 'showSpatialOverlay' as const,
                        label: `Spatial Analyst Surface ${spatialOverlay ? '(Active)' : '(None)'}`,
                      },
                    ].map((layerRow) => (
                      <label
                        key={layerRow.key}
                        className="flex items-center justify-between text-xs text-slate-200 cursor-pointer"
                      >
                        <span>{layerRow.label}</span>
                        <input
                          type="checkbox"
                          checked={config[layerRow.key]}
                          onChange={(e) => toggleField(layerRow.key, e.target.checked)}
                          className="accent-sky-500 w-3.5 h-3.5"
                        />
                      </label>
                    ))}
                  </div>

                  {/* Quick Feature Label Toggles */}
                  <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-300">
                        Feature Labels on Sheet
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('labels')}
                        className="text-[10px] font-semibold text-sky-400 hover:underline cursor-pointer"
                      >
                        Fonts &amp; Edit →
                      </button>
                    </div>
                    {(
                      [
                        { target: 'polygon', label: 'Polygon Labels' },
                        { target: 'track', label: 'Line / Track Labels' },
                        { target: 'waypoint', label: 'Waypoint Labels' },
                      ] as { target: SpatialLayerTarget; label: string }[]
                    ).map((item) => (
                      <label
                        key={item.target}
                        className="flex items-center justify-between text-xs text-slate-200 cursor-pointer"
                      >
                        <span>{item.label}</span>
                        <input
                          type="checkbox"
                          checked={config.featureLabels[item.target].enabled}
                          onChange={(e) =>
                            updateLayerLabel(item.target, (prev) => ({
                              ...prev,
                              enabled: e.target.checked,
                            }))
                          }
                          className="accent-sky-500 w-3.5 h-3.5"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === 'labels' && (() => {
                const activeLabelCfg = config.featureLabels[activeLabelLayer];
                const overrideCount = Object.values(activeLabelCfg.textOverrides).filter(
                  (v) => v.trim() !== ''
                ).length;
                const legendOverrideEntries = Object.entries(
                  config.legendConfig.textOverrides ?? {}
                ).filter(([, v]) => v.trim() !== '');

                return (
                  <div className="space-y-3">
                    {/* Custom Map Texts (Drag & Rotate on Sheet) */}
                    <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                          <Type className="w-3.5 h-3.5 text-sky-400" />
                          <span>Custom Map Text ({customTexts.length})</span>
                        </span>
                        <button
                          type="button"
                          onClick={handleAddCustomText}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-600 hover:bg-sky-500 text-[10px] font-semibold text-white cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add Text</span>
                        </button>
                      </div>
                      <p className="text-[10px] text-slate-400 leading-snug">
                        Drag placed text anywhere over the map or pull its top knob to rotate. Double-tap or hold any legend text on the sheet to edit.
                      </p>
                      {customTexts.length > 0 && (
                        <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                          {customTexts.map((item) => {
                            const isSel = item.id === selectedCustomTextId;
                            return (
                              <div
                                key={item.id}
                                className={`p-1.5 rounded border space-y-1.5 ${
                                  isSel
                                    ? 'bg-sky-500/10 border-sky-500/60'
                                    : 'bg-[#07090E] border-slate-800'
                                }`}
                              >
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={item.text}
                                    onFocus={() => setSelectedCustomTextId(item.id)}
                                    onChange={(e) =>
                                      updateCustomText(item.id, (prev) => ({
                                        ...prev,
                                        text: e.target.value,
                                      }))
                                    }
                                    className="flex-1 min-w-0 px-2 py-1 rounded bg-[#0B0E17] border border-slate-700 text-[11px] text-slate-100 focus:outline-none focus:border-sky-500"
                                  />
                                  <span className="text-[10px] font-mono-tabular text-sky-300 w-9 text-right shrink-0">
                                    {Math.round(item.rotationDeg)}°
                                  </span>
                                  <button
                                    type="button"
                                    title="Delete text"
                                    onClick={() => handleDeleteCustomText(item.id)}
                                    className="p-1 rounded hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 cursor-pointer shrink-0"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                                {isSel && (
                                  <div className="flex items-center gap-2 pt-0.5">
                                    <span className="text-[10px] text-slate-400 shrink-0">
                                      Rotate
                                    </span>
                                    <input
                                      type="range"
                                      min={-180}
                                      max={180}
                                      step={1}
                                      value={item.rotationDeg}
                                      onChange={(e) =>
                                        updateCustomText(item.id, (prev) => ({
                                          ...prev,
                                          rotationDeg: Number(e.target.value),
                                        }))
                                      }
                                      className="flex-1 accent-sky-500"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateCustomText(item.id, (prev) => ({
                                          ...prev,
                                          rotationDeg: 0,
                                        }))
                                      }
                                      className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300 hover:text-white cursor-pointer"
                                    >
                                      0°
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {legendOverrideEntries.length > 0 && (
                        <div className="pt-1.5 border-t border-slate-800/80 flex items-center justify-between gap-2 text-[10px]">
                          <span className="text-slate-400">
                            {legendOverrideEntries.length} custom legend{' '}
                            {legendOverrideEntries.length === 1 ? 'edit' : 'edits'} active
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              toggleField('legendConfig', {
                                ...config.legendConfig,
                                textOverrides: {},
                              })
                            }
                            className="inline-flex items-center gap-1 text-sky-400 hover:underline cursor-pointer"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            <span>Reset Legend</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Target Layer Selector */}
                    <div>
                      <span className="text-[11px] font-semibold text-slate-300 block mb-1.5">
                        Layer to Label
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'polygon', label: 'Polygons', count: polygons.length },
                            { id: 'track', label: 'Lines', count: tracks.length },
                            { id: 'waypoint', label: 'Waypoints', count: waypoints.length },
                          ] as { id: SpatialLayerTarget; label: string; count: number }[]
                        ).map((lyr) => {
                          const isOn = config.featureLabels[lyr.id].enabled;
                          return (
                            <button
                              key={lyr.id}
                              type="button"
                              onClick={() => setActiveLabelLayer(lyr.id)}
                              className={`px-2 py-1.5 rounded border text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
                                activeLabelLayer === lyr.id
                                  ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                                  : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  isOn ? 'bg-emerald-400' : 'bg-slate-600'
                                }`}
                              />
                              <span className="truncate">
                                {lyr.label} ({lyr.count})
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Enable + Label Field + Auto-Fit */}
                    <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2.5">
                      <label className="flex items-center justify-between text-xs text-slate-100 cursor-pointer">
                        <span className="flex items-center gap-2 font-semibold">
                          <Tag className="w-3.5 h-3.5 text-sky-400" />
                          <span>
                            Label{' '}
                            {activeLabelLayer === 'polygon'
                              ? 'Polygons'
                              : activeLabelLayer === 'track'
                                ? 'Lines / Tracks'
                                : 'Waypoints'}
                          </span>
                        </span>
                        <input
                          type="checkbox"
                          checked={activeLabelCfg.enabled}
                          onChange={(e) =>
                            updateLayerLabel(activeLabelLayer, (prev) => ({
                              ...prev,
                              enabled: e.target.checked,
                            }))
                          }
                          className="accent-sky-500 w-3.5 h-3.5"
                        />
                      </label>

                      <label className="block">
                        <span className="text-[11px] font-semibold text-slate-300">
                          Label Field (Attribute)
                        </span>
                        <select
                          value={activeLabelCfg.fieldId}
                          onChange={(e) =>
                            updateLayerLabel(activeLabelLayer, (prev) => ({
                              ...prev,
                              fieldId: e.target.value,
                            }))
                          }
                          className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                        >
                          {labelLayerFields.map((col) => (
                            <option key={col.id} value={col.id}>
                              {col.label}
                              {col.isCustom ? ' (Custom)' : ''}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="flex items-start justify-between gap-2 pt-0.5 text-xs text-slate-200 cursor-pointer">
                        <div>
                          <div className="font-medium">Auto-Fit Labels to All Map Scales</div>
                          <p className="text-[10px] text-slate-400 leading-snug mt-0.5">
                            Fits inside polygons, aligns upright along lines, scales text to sheet extent, and avoids overlaps.
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={activeLabelCfg.autoFitScale}
                          onChange={(e) =>
                            updateLayerLabel(activeLabelLayer, (prev) => ({
                              ...prev,
                              autoFitScale: e.target.checked,
                            }))
                          }
                          className="accent-sky-500 w-3.5 h-3.5 mt-0.5 shrink-0"
                        />
                      </label>
                    </div>

                    {/* Manual Font & Style */}
                    <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2.5">
                      <span className="text-[11px] font-semibold text-slate-300 block">
                        Manual Font Styling
                      </span>

                      <div className="grid grid-cols-4 gap-1">
                        {(
                          [
                            { id: 'sans', label: 'Sans' },
                            { id: 'serif', label: 'Serif' },
                            { id: 'mono', label: 'Mono' },
                            { id: 'display', label: 'Display' },
                          ] as { id: LabelFontFamilyId; label: string }[]
                        ).map((ff) => (
                          <button
                            key={ff.id}
                            type="button"
                            onClick={() =>
                              updateLayerLabel(activeLabelLayer, (prev) => ({
                                ...prev,
                                fontFamily: ff.id,
                              }))
                            }
                            className={`px-1.5 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                              activeLabelCfg.fontFamily === ff.id
                                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                                : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {ff.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                            <span>Font Size</span>
                            <span className="font-mono-tabular text-slate-200">
                              {activeLabelCfg.fontSize.toFixed(1)} px
                            </span>
                          </div>
                          <input
                            type="range"
                            min={7}
                            max={20}
                            step={0.5}
                            value={activeLabelCfg.fontSize}
                            onChange={(e) =>
                              updateLayerLabel(activeLabelLayer, (prev) => ({
                                ...prev,
                                fontSize: Number(e.target.value),
                              }))
                            }
                            className="w-full accent-sky-500"
                          />
                        </div>

                        <div className="flex items-center gap-1 shrink-0 pt-3">
                          <button
                            type="button"
                            onClick={() =>
                              updateLayerLabel(activeLabelLayer, (prev) => ({
                                ...prev,
                                fontWeight: prev.fontWeight === 'bold' ? 'normal' : 'bold',
                              }))
                            }
                            title="Toggle Bold"
                            className={`w-7 h-7 rounded border text-xs font-bold cursor-pointer ${
                              activeLabelCfg.fontWeight === 'bold'
                                ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                                : 'bg-[#07090E] border-slate-800 text-slate-400'
                            }`}
                          >
                            B
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateLayerLabel(activeLabelLayer, (prev) => ({
                                ...prev,
                                fontStyle: prev.fontStyle === 'italic' ? 'normal' : 'italic',
                              }))
                            }
                            title="Toggle Italic"
                            className={`w-7 h-7 rounded border text-xs italic font-serif cursor-pointer ${
                              activeLabelCfg.fontStyle === 'italic'
                                ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                                : 'bg-[#07090E] border-slate-800 text-slate-400'
                            }`}
                          >
                            I
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Text & Halo Color */}
                    <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-300">
                          Label Text Color
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateLayerLabel(activeLabelLayer, (prev) => ({
                              ...prev,
                              color: 'auto',
                            }))
                          }
                          className={`px-1.5 py-0.5 rounded text-[10px] font-medium border cursor-pointer ${
                            activeLabelCfg.color === 'auto'
                              ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                              : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Auto Theme
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          aria-label="Label Text Color"
                          value={
                            activeLabelCfg.color === 'auto'
                              ? config.theme === 'blueprint_dark'
                                ? '#F8FAFC'
                                : '#0F172A'
                              : activeLabelCfg.color
                          }
                          onChange={(e) =>
                            updateLayerLabel(activeLabelLayer, (prev) => ({
                              ...prev,
                              color: e.target.value,
                            }))
                          }
                          className="w-7 h-7 rounded bg-transparent border border-slate-700 cursor-pointer shrink-0"
                        />
                        <div className="flex items-center gap-1 flex-wrap">
                          {LABEL_COLOR_SWATCHES.map((swatch) => (
                            <button
                              key={swatch}
                              type="button"
                              title={swatch}
                              onClick={() =>
                                updateLayerLabel(activeLabelLayer, (prev) => ({
                                  ...prev,
                                  color: swatch,
                                }))
                              }
                              style={{ backgroundColor: swatch }}
                              className={`w-5 h-5 rounded border cursor-pointer ${
                                activeLabelCfg.color.toLowerCase() === swatch.toLowerCase()
                                  ? 'border-sky-400 ring-1 ring-sky-400'
                                  : 'border-slate-600'
                              }`}
                            />
                          ))}
                        </div>
                      </div>

                      <div className="pt-1.5 border-t border-slate-800/80 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-semibold text-slate-300">
                            Text Halo / Outline ({activeLabelCfg.haloWidth.toFixed(1)} px)
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateLayerLabel(activeLabelLayer, (prev) => ({
                                ...prev,
                                haloColor: 'auto',
                              }))
                            }
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium border cursor-pointer ${
                              activeLabelCfg.haloColor === 'auto'
                                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                                : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            Auto Halo
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            aria-label="Label Halo Color"
                            value={
                              activeLabelCfg.haloColor === 'auto'
                                ? config.theme === 'blueprint_dark'
                                  ? '#0F172A'
                                  : '#FFFFFF'
                                : activeLabelCfg.haloColor
                            }
                            onChange={(e) =>
                              updateLayerLabel(activeLabelLayer, (prev) => ({
                                ...prev,
                                haloColor: e.target.value,
                              }))
                            }
                            className="w-6 h-6 rounded bg-transparent border border-slate-700 cursor-pointer shrink-0"
                          />
                          <input
                            type="range"
                            min={0}
                            max={4}
                            step={0.2}
                            value={activeLabelCfg.haloWidth}
                            onChange={(e) =>
                              updateLayerLabel(activeLabelLayer, (prev) => ({
                                ...prev,
                                haloWidth: Number(e.target.value),
                              }))
                            }
                            className="flex-1 accent-sky-500"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Manual Edit of Individual Label Text */}
                    <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-300">
                          Manual Label Text Override
                        </span>
                        {overrideCount > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              updateLayerLabel(activeLabelLayer, (prev) => ({
                                ...prev,
                                textOverrides: {},
                              }))
                            }
                            className="inline-flex items-center gap-1 text-[10px] text-sky-400 hover:underline cursor-pointer"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            <span>Reset ({overrideCount})</span>
                          </button>
                        )}
                      </div>

                      {labelLayerFeatures.length === 0 ? (
                        <p className="text-[11px] text-slate-500">
                          No features in this layer yet.
                        </p>
                      ) : (
                        <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                          {labelLayerFeatures.map((feat) => {
                            const overrideVal = activeLabelCfg.textOverrides[feat.id] ?? '';
                            const hasOverride = overrideVal.trim() !== '';
                            return (
                              <div key={feat.id} className="flex items-center gap-1.5">
                                <span
                                  className="w-20 shrink-0 text-[10px] text-slate-400 truncate"
                                  title={feat.primaryName}
                                >
                                  {feat.primaryName}
                                </span>
                                <input
                                  type="text"
                                  value={overrideVal}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    updateLayerLabel(activeLabelLayer, (prev) => {
                                      const nextOverrides = { ...prev.textOverrides };
                                      if (val === '') {
                                        delete nextOverrides[feat.id];
                                      } else {
                                        nextOverrides[feat.id] = val;
                                      }
                                      return { ...prev, textOverrides: nextOverrides };
                                    });
                                  }}
                                  placeholder={feat.autoValue || 'Empty'}
                                  className={`flex-1 min-w-0 px-2 py-1 rounded bg-[#07090E] border text-[11px] text-slate-100 focus:outline-none focus:border-sky-500 ${
                                    hasOverride ? 'border-sky-500/60' : 'border-slate-800'
                                  }`}
                                />
                                {hasOverride && (
                                  <button
                                    type="button"
                                    title="Restore field value"
                                    onClick={() =>
                                      updateLayerLabel(activeLabelLayer, (prev) => {
                                        const nextOverrides = { ...prev.textOverrides };
                                        delete nextOverrides[feat.id];
                                        return { ...prev, textOverrides: nextOverrides };
                                      })
                                    }
                                    className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer shrink-0"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {activeTab === 'table' && (
                <div className="space-y-3">
                  {/* Master Toggle */}
                  <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2">
                    <label className="flex items-center justify-between text-xs text-slate-100 cursor-pointer">
                      <span className="flex items-center gap-2 font-semibold">
                        <Table2 className="w-3.5 h-3.5 text-sky-400" />
                        Add Attribute Table to Sheet
                      </span>
                      <input
                        type="checkbox"
                        checked={config.showAttributeTable}
                        onChange={(e) => toggleField('showAttributeTable', e.target.checked)}
                        className="accent-sky-500 w-3.5 h-3.5"
                      />
                    </label>
                    <p className="text-[11px] text-slate-400 leading-snug">
                      Places a formatted table of selected attributes along the bottom of your layout sheet.
                    </p>
                  </div>

                  {/* Layer Table Selector */}
                  <div>
                    <span className="text-[11px] font-semibold text-slate-300 block mb-1.5">
                      Source Attribute Table
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'waypoint', label: `Waypoints (${waypoints.length})` },
                          { id: 'polygon', label: `Polygons (${polygons.length})` },
                          { id: 'track', label: `Tracks (${tracks.length})` },
                        ] as { id: SpatialLayerTarget; label: string }[]
                      ).map((src) => (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() => handleChangeTableLayer(src.id)}
                          className={`px-1.5 py-1.5 rounded border text-[11px] font-medium cursor-pointer truncate ${
                            config.attributeTableLayer === src.id
                              ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                              : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {src.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Table Title & Max Rows */}
                  <div className="grid grid-cols-3 gap-2">
                    <label className="col-span-2 block">
                      <span className="text-[11px] font-semibold text-slate-300">
                        Table Heading
                      </span>
                      <input
                        type="text"
                        value={config.attributeTableTitle}
                        onChange={(e) => toggleField('attributeTableTitle', e.target.value)}
                        placeholder="Auto by Layer"
                        className="mt-1 w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-300">Max Rows</span>
                      <select
                        value={config.attributeTableMaxRows}
                        onChange={(e) =>
                          toggleField('attributeTableMaxRows', Number(e.target.value) || 8)
                        }
                        className="mt-1 w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                      >
                        {[5, 8, 12, 16, 24].map((n) => (
                          <option key={n} value={n}>
                            {n} rows
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Select Attributes (Columns) */}
                  <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-300">
                        Selected Attributes ({config.attributeTableColumns.length}/
                        {availableAttrCols.length})
                      </span>
                      <div className="flex items-center gap-2 text-[10px]">
                        <button
                          type="button"
                          onClick={() =>
                            toggleField(
                              'attributeTableColumns',
                              availableAttrCols.map((c) => c.id)
                            )
                          }
                          className="text-sky-400 hover:underline cursor-pointer"
                        >
                          All
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            toggleField(
                              'attributeTableColumns',
                              getDefaultAttributeColumns(config.attributeTableLayer, dataset)
                            )
                          }
                          className="text-slate-400 hover:underline cursor-pointer"
                        >
                          Default
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleField('attributeTableColumns', [])}
                          className="text-slate-400 hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                      {availableAttrCols.map((col) => {
                        const checked = config.attributeTableColumns.includes(col.id);
                        return (
                          <label
                            key={col.id}
                            className="flex items-center justify-between gap-2 py-1 px-1.5 rounded hover:bg-slate-800/60 text-xs text-slate-200 cursor-pointer"
                          >
                            <span className="flex items-center gap-1.5 min-w-0 truncate">
                              <span className="truncate">{col.label}</span>
                              {col.isCustom && (
                                <span className="text-[10px] text-sky-400 shrink-0">
                                  Custom
                                </span>
                              )}
                            </span>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                if (!config.showAttributeTable && !checked) {
                                  toggleField('showAttributeTable', true);
                                }
                                handleToggleAttributeCol(col.id);
                              }}
                              className="accent-sky-500 w-3.5 h-3.5 shrink-0"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Select Features / Rows */}
                  <div className="p-2.5 rounded bg-[#111722] border border-slate-800 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-300">
                        Features Included (
                        {config.attributeTableSelectedIds === null
                          ? `All ${layerAttrRows.length}`
                          : `${config.attributeTableSelectedIds.length}/${layerAttrRows.length}`}
                        )
                      </span>
                      <div className="flex items-center gap-2 text-[10px]">
                        <button
                          type="button"
                          onClick={() => toggleField('attributeTableSelectedIds', null)}
                          className="text-sky-400 hover:underline cursor-pointer"
                        >
                          All Rows
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleField('attributeTableSelectedIds', [])}
                          className="text-slate-400 hover:underline cursor-pointer"
                        >
                          None
                        </button>
                      </div>
                    </div>

                    {layerAttrRows.length === 0 ? (
                      <p className="text-[11px] text-slate-500 py-1">
                        No records in this layer yet.
                      </p>
                    ) : (
                      <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                        {layerAttrRows.map((row) => {
                          const isChecked =
                            config.attributeTableSelectedIds === null ||
                            config.attributeTableSelectedIds.includes(row.id);
                          return (
                            <label
                              key={row.id}
                              className="flex items-center justify-between gap-2 py-1 px-1.5 rounded hover:bg-slate-800/60 text-xs text-slate-200 cursor-pointer"
                            >
                              <div className="min-w-0">
                                <div className="text-[11px] font-medium truncate">
                                  {row.label}
                                </div>
                                <div className="text-[10px] font-mono-tabular text-slate-400 truncate">
                                  {row.sublabel}
                                </div>
                              </div>
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => {
                                  if (!config.showAttributeTable) {
                                    toggleField('showAttributeTable', true);
                                  }
                                  handleToggleAttrRow(row.id);
                                }}
                                className="accent-sky-500 w-3.5 h-3.5 shrink-0"
                              />
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </aside>

          {/* Right Live Cartographic Sheet Preview */}
          <section className="flex-1 min-w-0 min-h-0 bg-[#07090E] flex flex-col overflow-hidden">
            {/* Status & Quick Text Action Strip */}
            <div className="px-3 sm:px-4 py-1.5 border-b border-slate-800/80 bg-[#0D121B] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
              <div className="flex items-center gap-2 text-slate-400 min-w-0">
                <span className="hidden sm:inline">Live Print Composer Preview</span>
                <span className="hidden sm:inline">·</span>
                <span className="font-mono-tabular text-slate-300">
                  {pageSpec.widthMm} × {pageSpec.heightMm} mm
                </span>
                {assetsLoading && (
                  <span className="inline-flex items-center gap-1 text-sky-400">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span className="hidden sm:inline">Rendering tiles...</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {exportStatus && <span className="text-emerald-400 font-medium">{exportStatus}</span>}
                {exportError && <span className="text-rose-400 font-medium">{exportError}</span>}
                <div className="flex items-center gap-1 bg-[#111722] border border-slate-700/80 rounded p-0.5">
                  <button
                    type="button"
                    onClick={() => handleZoomMapBy(0.75)}
                    title="Zoom Out map view inside layout"
                    aria-label="Zoom out map view"
                    className="w-6 h-6 inline-flex items-center justify-center rounded text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleFitMapToLayout}
                    title={`Map Zoom ${Math.round((config.mapZoomFactor ?? 1) * 100)}% (Scale 1:${overlayMeta.scaleRatio.toLocaleString()}) — Click to Fit to Layout`}
                    className="px-1.5 h-6 rounded text-[11px] font-mono-tabular font-semibold text-sky-300 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {Math.round((config.mapZoomFactor ?? 1) * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => handleZoomMapBy(1.333)}
                    title="Zoom In map view inside layout"
                    aria-label="Zoom in map view"
                    className="w-6 h-6 inline-flex items-center justify-center rounded text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleFitMapToLayout}
                    title="Fit all survey data & AOI cleanly to layout frame"
                    className={`inline-flex items-center gap-1 px-2 h-6 rounded text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      Math.abs((config.mapZoomFactor ?? 1) - 1) > 0.02 ||
                      Math.abs(config.mapPanNorm?.dx ?? 0) > 1e-6 ||
                      Math.abs(config.mapPanNorm?.dy ?? 0) > 1e-6
                        ? 'bg-amber-500/20 text-amber-200 border border-amber-400/60 hover:bg-amber-500/30'
                        : 'bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Fit</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleAddCustomText}
                  title="Add new text onto the map (drag to move, pull top knob to rotate)"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-[11px] font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Map Text</span>
                </button>
              </div>
            </div>

            {/* Selected Custom Text Bar OR Quick Hint */}
            {selectedCustomText ? (
              <div className="px-3 py-1.5 border-b border-slate-800 bg-[#111722] flex flex-wrap items-center gap-2 text-[11px] shrink-0">
                <div className="flex items-center gap-1.5 flex-1 min-w-[150px]">
                  <Pencil className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <input
                    ref={customTextInputRef}
                    type="text"
                    value={selectedCustomText.text}
                    onChange={(e) =>
                      updateCustomText(selectedCustomText.id, (prev) => ({
                        ...prev,
                        text: e.target.value,
                      }))
                    }
                    placeholder="Enter map label text..."
                    aria-label="Selected map text"
                    className="flex-1 min-w-0 px-2 py-1 rounded bg-[#07090E] border border-sky-500/60 text-xs text-slate-100 focus:outline-none focus:border-sky-400"
                  />
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <RotateCw className="w-3 h-3 text-slate-400" />
                  <button
                    type="button"
                    onClick={() =>
                      updateCustomText(selectedCustomText.id, (prev) => ({
                        ...prev,
                        rotationDeg: normalizeAngle180(prev.rotationDeg - 15),
                      }))
                    }
                    className="px-1.5 py-0.5 rounded bg-[#07090E] border border-slate-700 text-[10px] text-slate-300 hover:text-white cursor-pointer"
                  >
                    -15°
                  </button>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={
                      liveTransformDraft?.id === selectedCustomText.id
                        ? liveTransformDraft.rotationDeg
                        : selectedCustomText.rotationDeg
                    }
                    onChange={(e) =>
                      updateCustomText(selectedCustomText.id, (prev) => ({
                        ...prev,
                        rotationDeg: Number(e.target.value),
                      }))
                    }
                    aria-label="Rotate selected map text"
                    className="w-20 sm:w-24 accent-sky-500"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateCustomText(selectedCustomText.id, (prev) => ({
                        ...prev,
                        rotationDeg: normalizeAngle180(prev.rotationDeg + 15),
                      }))
                    }
                    className="px-1.5 py-0.5 rounded bg-[#07090E] border border-slate-700 text-[10px] text-slate-300 hover:text-white cursor-pointer"
                  >
                    +15°
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateCustomText(selectedCustomText.id, (prev) => ({
                        ...prev,
                        rotationDeg: 0,
                      }))
                    }
                    title="Reset angle to 0°"
                    className="px-1.5 py-0.5 rounded bg-[#07090E] border border-slate-700 text-[10px] font-mono-tabular text-sky-300 hover:text-white cursor-pointer"
                  >
                    {Math.round(
                      liveTransformDraft?.id === selectedCustomText.id
                        ? liveTransformDraft.rotationDeg
                        : selectedCustomText.rotationDeg
                    )}
                    °
                  </button>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      updateCustomText(selectedCustomText.id, (prev) => ({
                        ...prev,
                        fontSize: Math.max(8, prev.fontSize - 1.5),
                      }))
                    }
                    title="Smaller text"
                    className="px-1.5 py-0.5 rounded bg-[#07090E] border border-slate-700 text-[10px] text-slate-300 hover:text-white cursor-pointer"
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateCustomText(selectedCustomText.id, (prev) => ({
                        ...prev,
                        fontSize: Math.min(36, prev.fontSize + 1.5),
                      }))
                    }
                    title="Larger text"
                    className="px-1.5 py-0.5 rounded bg-[#07090E] border border-slate-700 text-[10px] text-slate-300 hover:text-white cursor-pointer"
                  >
                    A+
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateCustomText(selectedCustomText.id, (prev) => ({
                        ...prev,
                        fontWeight: prev.fontWeight === 'bold' ? 'normal' : 'bold',
                      }))
                    }
                    title="Toggle Bold"
                    className={`w-6 h-6 rounded border text-[10px] font-bold cursor-pointer ${
                      selectedCustomText.fontWeight === 'bold'
                        ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                        : 'bg-[#07090E] border-slate-700 text-slate-400'
                    }`}
                  >
                    B
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateCustomText(selectedCustomText.id, (prev) => ({
                        ...prev,
                        fontStyle: prev.fontStyle === 'italic' ? 'normal' : 'italic',
                      }))
                    }
                    title="Toggle Italic"
                    className={`w-6 h-6 rounded border text-[10px] italic font-serif cursor-pointer ${
                      selectedCustomText.fontStyle === 'italic'
                        ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                        : 'bg-[#07090E] border-slate-700 text-slate-400'
                    }`}
                  >
                    I
                  </button>
                  <input
                    type="color"
                    aria-label="Custom text color"
                    value={
                      selectedCustomText.color === 'auto'
                        ? config.theme === 'blueprint_dark'
                          ? '#F8FAFC'
                          : '#0F172A'
                        : selectedCustomText.color
                    }
                    onChange={(e) =>
                      updateCustomText(selectedCustomText.id, (prev) => ({
                        ...prev,
                        color: e.target.value,
                      }))
                    }
                    className="w-6 h-6 rounded bg-transparent border border-slate-700 cursor-pointer shrink-0"
                  />
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomText(selectedCustomText.id)}
                    title="Delete selected text"
                    className="p-1 rounded bg-rose-950/50 border border-rose-500/40 text-rose-300 hover:bg-rose-900/60 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedCustomTextId(null)}
                    title="Done editing text"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600/25 border border-emerald-500/50 text-emerald-200 hover:bg-emerald-600/40 text-[10px] font-semibold cursor-pointer"
                  >
                    <Check className="w-3 h-3" />
                    <span>Done</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="px-3 py-1 border-b border-slate-800/60 bg-[#0A0E17] text-[10px] text-slate-400 flex items-center justify-between gap-2 shrink-0">
                <span className="truncate">
                  Scroll or use +/- to zoom map · Drag inside map frame to pan · Double-tap Legend to edit · Add Map Text to annotate
                </span>
              </div>
            )}

            {/* Centered Scaled Interactive Sheet */}
            <div className="relative flex-1 min-h-0 overflow-hidden bg-[radial-gradient(#1E293B_1px,transparent_1px)] [background-size:18px_18px]">
              {previewUrl ? (
                <div className="absolute inset-2 sm:inset-5 flex items-center justify-center">
                  <div
                    className={`relative max-w-full max-h-full ${PAGE_ASPECT_CLASSES[config.pageSize]} rounded shadow-[0_20px_60px_rgba(0,0,0,0.75)] border border-slate-700/60 bg-white overflow-hidden`}
                  >
                    <img
                      src={previewUrl}
                      alt="Final Cartographic Map Layout Preview"
                      draggable={false}
                      className="block w-full h-full object-contain select-none"
                    />

                    {/* 1:1 Aligned Interactive SVG Overlay for Legend Edit, Map Zoom/Pan & Drag/Rotate Map Texts */}
                    <svg
                      ref={overlaySvgRef}
                      viewBox={`0 0 ${overlayMeta.svgWidth} ${overlayMeta.svgHeight}`}
                      onPointerDown={handleOverlaySvgPointerDown}
                      onPointerMove={handleOverlaySvgPointerMove}
                      onPointerUp={finishOverlayDragSession}
                      onPointerCancel={finishOverlayDragSession}
                      onWheel={handleOverlaySvgWheel}
                      onClick={() => setSelectedCustomTextId(null)}
                      className={`absolute inset-0 w-full h-full touch-none select-none ${
                        livePanOffsetSvg ? 'cursor-grabbing' : 'cursor-grab'
                      }`}
                    >
                      <defs>
                        <clipPath id="interactiveMapFrameClip">
                          <rect
                            x={overlayMeta.mapX}
                            y={overlayMeta.mapY}
                            width={overlayMeta.mapW}
                            height={overlayMeta.mapH}
                          />
                        </clipPath>
                      </defs>

                      {/* 0. Subtle Map Pan Guide during drag */}
                      {livePanOffsetSvg && (
                        <g clipPath="url(#interactiveMapFrameClip)" pointerEvents="none">
                          <rect
                            x={overlayMeta.mapX + livePanOffsetSvg.dx}
                            y={overlayMeta.mapY + livePanOffsetSvg.dy}
                            width={overlayMeta.mapW}
                            height={overlayMeta.mapH}
                            fill="rgba(14, 165, 233, 0.08)"
                            stroke="#0284C7"
                            strokeWidth={1.6}
                            strokeDasharray="6 4"
                          />
                        </g>
                      )}

                      {/* 1. Interactive Legend Hit Regions (Double-Tap / Double-Click / Long-Press to Edit) */}
                      {config.showLegend &&
                        overlayMeta.legendHits.map((hit) => {
                          const isEditingThis = legendEditor?.hit.key === hit.key;
                          const longPressProps = bindLongPressProps<SVGRectElement>(
                            legendLongPressRef.current,
                            () => openLegendTextEditor(hit),
                            { stopPropagation: true }
                          );
                          return (
                            <rect
                              key={hit.key}
                              x={hit.boxX - 2}
                              y={hit.boxY}
                              width={hit.boxW + 4}
                              height={hit.boxH}
                              rx={2}
                              fill={isEditingThis ? 'rgba(14, 165, 233, 0.18)' : 'transparent'}
                              stroke={
                                isEditingThis ? 'rgba(14, 165, 233, 0.85)' : 'transparent'
                              }
                              strokeWidth={1}
                              strokeDasharray={isEditingThis ? '3 2' : undefined}
                              className="cursor-pointer hover:fill-sky-500/12 hover:stroke-sky-500/60"
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                openLegendTextEditor(hit);
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (shouldSuppressClickAfterLongPress(legendLongPressRef.current)) {
                                  return;
                                }
                                if (checkDoubleTap(legendTapRef.current, hit.key)) {
                                  openLegendTextEditor(hit);
                                }
                              }}
                              {...longPressProps}
                            >
                              <title>{`${hit.label}: Double-tap or hold to edit`}</title>
                            </rect>
                          );
                        })}

                      {/* 2. Live Custom Map Text Rendering inside Map Frame */}
                      <g clipPath="url(#interactiveMapFrameClip)" pointerEvents="none">
                        {customTexts.map((item) => {
                          const textVal = item.text.trim();
                          if (!textVal) return null;
                          const activeDraft =
                            liveTransformDraft?.id === item.id ? liveTransformDraft : null;
                          const rx = activeDraft ? activeDraft.rx : item.rx;
                          const ry = activeDraft ? activeDraft.ry : item.ry;
                          const rot = activeDraft ? activeDraft.rotationDeg : item.rotationDeg;
                          const cx = overlayMeta.mapX + rx * overlayMeta.mapW;
                          const cy = overlayMeta.mapY + ry * overlayMeta.mapH;
                          const pal = THEMES[config.theme];
                          const textColor = item.color === 'auto' ? pal.textPrimary : item.color;
                          const haloColor = item.haloColor === 'auto' ? pal.sheetBg : item.haloColor;
                          const fontCss = FONT_FAMILY_CSS[item.fontFamily] ?? FONT_FAMILY_CSS.sans;
                          const lines = textVal.split(/\r?\n/);

                          return (
                            <text
                              key={item.id}
                              x={cx}
                              y={cy}
                              textAnchor="middle"
                              dominantBaseline="central"
                              fontFamily={fontCss}
                              fontSize={item.fontSize}
                              fontWeight={item.fontWeight === 'bold' ? 700 : 400}
                              fontStyle={item.fontStyle}
                              fill={textColor}
                              stroke={item.haloWidth > 0 ? haloColor : undefined}
                              strokeWidth={item.haloWidth > 0 ? item.haloWidth : undefined}
                              strokeLinejoin="round"
                              paintOrder="stroke"
                              transform={
                                Math.abs(rot) > 0.2 ? `rotate(${rot} ${cx} ${cy})` : undefined
                              }
                            >
                              {lines.length <= 1
                                ? textVal
                                : lines.map((ln, idx) => {
                                    const lh = item.fontSize * 1.22;
                                    const sy = cy - ((lines.length - 1) * lh) / 2;
                                    return (
                                      <tspan key={idx} x={cx} y={sy + idx * lh}>
                                        {ln}
                                      </tspan>
                                    );
                                  })}
                            </text>
                          );
                        })}
                      </g>

                      {/* 3. Draggable & Rotatable Selection Handles for Custom Map Texts */}
                      {customTexts.map((item) => {
                        const activeDraft =
                          liveTransformDraft?.id === item.id ? liveTransformDraft : null;
                        const rx = activeDraft ? activeDraft.rx : item.rx;
                        const ry = activeDraft ? activeDraft.ry : item.ry;
                        const rot = activeDraft ? activeDraft.rotationDeg : item.rotationDeg;
                        const cx = overlayMeta.mapX + rx * overlayMeta.mapW;
                        const cy = overlayMeta.mapY + ry * overlayMeta.mapH;
                        const lines = (item.text.trim() || 'New Map Text').split(/\r?\n/);
                        const longestLine = lines.reduce(
                          (best, cur) => (cur.length > best.length ? cur : best),
                          ''
                        );
                        const estW =
                          estimateLabelWidth(
                            longestLine,
                            item.fontSize,
                            item.fontFamily,
                            item.fontWeight === 'bold'
                          ) + 18;
                        const estH =
                          Math.max(1, lines.length) * item.fontSize * 1.25 + 12;
                        const isSelected = item.id === selectedCustomTextId;
                        const knobY = cy - estH / 2 - 22;

                        const longPressProps = bindLongPressProps<SVGRectElement>(
                          customTextLongPressRef.current,
                          () => {
                            setSelectedCustomTextId(item.id);
                            setFocusCustomTextToken((t) => t + 1);
                          },
                          { stopPropagation: true }
                        );

                        return (
                          <g
                            key={`handle-${item.id}`}
                            transform={
                              Math.abs(rot) > 0.2 ? `rotate(${rot} ${cx} ${cy})` : undefined
                            }
                          >
                            {/* Draggable Text Hit Area */}
                            <rect
                              x={cx - estW / 2}
                              y={cy - estH / 2}
                              width={estW}
                              height={estH}
                              rx={4}
                              fill={
                                isSelected ? 'rgba(14, 165, 233, 0.12)' : 'transparent'
                              }
                              stroke={isSelected ? '#0284C7' : 'transparent'}
                              strokeWidth={1.4}
                              strokeDasharray={isSelected ? '4 2' : undefined}
                              className="cursor-move hover:stroke-sky-400/70"
                              onPointerDown={(e) => {
                                if (e.pointerType === 'mouse' && e.button !== 0) return;
                                e.stopPropagation();
                                longPressProps.onPointerDown(e);
                                const pt = clientToSvgCoords(e.clientX, e.clientY);
                                if (!pt) return;
                                setSelectedCustomTextId(item.id);
                                e.currentTarget.setPointerCapture?.(e.pointerId);
                                dragSessionRef.current = {
                                  mode: 'move',
                                  id: item.id,
                                  pointerId: e.pointerId,
                                  startSvgX: pt.x,
                                  startSvgY: pt.y,
                                  origRx: rx,
                                  origRy: ry,
                                  origRotationDeg: rot,
                                  moved: false,
                                };
                              }}
                              onPointerMove={(e) => {
                                longPressProps.onPointerMove(e);
                              }}
                              onPointerUp={(e) => {
                                longPressProps.onPointerUp(e);
                              }}
                              onPointerCancel={() => {
                                longPressProps.onPointerCancel();
                              }}
                              onContextMenu={(e) => {
                                longPressProps.onContextMenu(e);
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                setSelectedCustomTextId(item.id);
                                setFocusCustomTextToken((t) => t + 1);
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (
                                  shouldSuppressClickAfterLongPress(
                                    customTextLongPressRef.current
                                  )
                                ) {
                                  return;
                                }
                                setSelectedCustomTextId(item.id);
                                if (checkDoubleTap(customTextTapRef.current, item.id)) {
                                  setFocusCustomTextToken((t) => t + 1);
                                }
                              }}
                            >
                              <title>Drag to move · Pull top knob to rotate · Double-tap to edit text</title>
                            </rect>

                            {/* Rotation Stem & Knob when Selected */}
                            {isSelected && (
                              <>
                                <line
                                  x1={cx}
                                  y1={cy - estH / 2}
                                  x2={cx}
                                  y2={knobY + 7}
                                  stroke="#0284C7"
                                  strokeWidth={1.4}
                                  pointerEvents="none"
                                />
                                <circle
                                  cx={cx}
                                  cy={knobY}
                                  r={8.5}
                                  fill="#0284C7"
                                  stroke="#FFFFFF"
                                  strokeWidth={1.8}
                                  className="cursor-grab active:cursor-grabbing"
                                  onPointerDown={(e) => {
                                    if (e.pointerType === 'mouse' && e.button !== 0) return;
                                    e.stopPropagation();
                                    const pt = clientToSvgCoords(e.clientX, e.clientY);
                                    if (!pt) return;
                                    const startAngleDeg =
                                      (Math.atan2(pt.y - cy, pt.x - cx) * 180) / Math.PI;
                                    e.currentTarget.setPointerCapture?.(e.pointerId);
                                    dragSessionRef.current = {
                                      mode: 'rotate',
                                      id: item.id,
                                      pointerId: e.pointerId,
                                      centerX: cx,
                                      centerY: cy,
                                      startAngleDeg,
                                      origRx: rx,
                                      origRy: ry,
                                      origRotationDeg: rot,
                                      moved: false,
                                    };
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <title>Drag to rotate text</title>
                                </circle>
                                <circle
                                  cx={cx}
                                  cy={knobY}
                                  r={2.5}
                                  fill="#FFFFFF"
                                  pointerEvents="none"
                                />
                              </>
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>
              ) : (
                <div className="h-full flex items-center justify-center gap-2 text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                  <span>Preparing layout sheet...</span>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Inline / Touch-Friendly Legend Text Editor Modal */}
      {legendEditor && (
        <div
          className="fixed inset-0 z-[2100] bg-black/60 flex items-center justify-center p-4"
          onClick={() => setLegendEditor(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-lg bg-[#0E131D] border border-sky-500/50 shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-2.5 bg-[#111722] border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-xs font-display font-bold text-slate-100 truncate">
                  Edit Legend Text
                </h3>
                <p className="text-[10px] text-slate-400 truncate">{legendEditor.hit.label}</p>
              </div>
              <button
                type="button"
                onClick={() => setLegendEditor(null)}
                aria-label="Close legend text editor"
                className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveLegendEditor();
              }}
              className="p-4 space-y-3"
            >
              <div>
                <input
                  ref={legendInputRef}
                  type="text"
                  value={legendEditor.value}
                  onChange={(e) =>
                    setLegendEditor((prev) => (prev ? { ...prev, value: e.target.value } : null))
                  }
                  placeholder={legendEditor.hit.defaultText}
                  className="w-full px-3 py-2 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-400"
                />
                <div className="mt-1 text-[10px] text-slate-400 truncate">
                  Default: {legendEditor.hit.defaultText}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setLegendEditor((prev) =>
                      prev ? { ...prev, value: prev.hit.defaultText } : null
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Default</span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setLegendEditor(null)}
                    className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      <LegendWizardModal
        open={legendWizardOpen}
        onClose={() => setLegendWizardOpen(false)}
        legendConfig={config.legendConfig}
        onApply={(nextLegend) => toggleField('legendConfig', nextLegend)}
        mapLayerVisibility={{
          showWaypoints: config.showWaypoints,
          showTracks: config.showTracks,
          showPolygons: config.showPolygons,
          showDrawings: config.showDrawings,
          showImageOverlays: config.showImageOverlays,
          showSpatialOverlay: config.showSpatialOverlay,
        }}
        dataset={dataset}
      />
    </div>
  );
};
