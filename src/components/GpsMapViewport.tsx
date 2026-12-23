import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Activity,
  Check,
  ChevronDown,
  Combine,
  Compass,
  Crosshair,
  FileArchive,
  Globe,
  History,
  Info,
  Layers,
  LayoutTemplate,
  Loader2,
  LocateFixed,
  Magnet,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minimize2,
  Minus,
  Mountain,
  Navigation,
  PencilLine,
  Pentagon,
  PenTool,
  Play,
  Plus,
  Redo2,
  Route as RouteIcon,
  Scissors,
  Search,
  Spline,
  Square,
  Trash2,
  Undo2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  GeorefGcp,
  GpsTelemetry,
  ImageOverlayBounds,
  LineDashStyle,
  LineFeatureCategory,
  LiveMapBlendLayer,
  MapDrawTool,
  MapDrawingStroke,
  MapInteractionMode,
  MapLayerId,
  MapLayerVisibility,
  PolygonVertex,
  RenderedImageOverlay,
  SpatialRasterOverlay,
  SurveyPolygon,
  SurveyTrack,
  TrackPoint,
  Waypoint,
} from '../types/gis';
import { DEFAULT_MAP_LAYER_VISIBILITY } from '../types/gis';
import {
  formatAreaMetrics,
  formatCompactArea,
  formatDistance,
  formatDistanceMulti,
  geodesicDistanceMeters,
  geodesicPolygonAreaSqMeters,
  geodesicPolygonPerimeterMeters,
  polygonCentroid,
  polylineSegmentMetrics,
  polylineSinuosityRatio,
  polylineStraightSpanMeters,
  polylineTotalLengthMeters,
  trackDistanceMeters,
} from '../utils/gisMath';
import {
  createCachedLeafletLayer,
  LIVE_MAP_OVERLAYS,
  MAP_LAYERS,
  SATELLITE_BASE_SOURCES,
  type SatelliteBaseSourceId,
} from '../utils/offlineTileCache';
import {
  fetchLast5YearsSatelliteReleases,
  getInitialSatelliteWaybackReleases,
  toWaybackMapLayerDef,
  type SatelliteWaybackRelease,
} from '../utils/satelliteWayback';
import {
  fetchViewportLiveMapInfo,
  type LiveMapPoiItem,
  type LivePoiKind,
  type SearchResultLocation,
} from '../utils/locationSearch';
import {
  fetchOsmRoadSegment,
  type LatLngPoint,
  type RoadSegmentResolver,
  type RoadTravelMode,
} from '../utils/roadRouting';
import { snapPointToPolygons } from '../utils/polygonSnap';
import { selectContourLabelAnchors } from '../utils/spatialAnalysis';
import type { TravelRouteResult } from '../utils/travelNavigation';
import {
  getLeafletDashArray,
  isRoundCapLineStyle,
  LINE_STYLE_OPTIONS,
  resolveTrackStyleFromRule,
  resolveWaypointStyleFromRule,
  type LayerSymbologyRule,
  type SymbologyLayerTarget,
  type SymbologyMode,
} from '../utils/layerSymbology';
import {
  attachDomLongPress,
  checkDoubleTap,
  createLongPressCoordinator,
  createTapTracker,
} from '../utils/doubleTap';
import { LineDigitizerBar } from './LineDigitizerBar';
import { LiveMapLegendPopover } from './LiveMapLegendPopover';
import { MapDrawOverlay, MapDrawToolbar, type DrawSubMode } from './MapDrawOverlay';
import { MapLayersPopover } from './MapLayersPopover';
import { MapSearchBar } from './MapSearchBar';
import { SatelliteHistoryBar } from './SatelliteHistoryBar';
import { SpatialLegendHud } from './SpatialLegendHud';
import { getWaypointSymbolSvgMarkup } from './WaypointSymbolIcon';

function computeStrokeEndArrowDeg(points: PolygonVertex[]): number | null {
  if (points.length < 2) return null;
  const tip = points[points.length - 1];
  for (let i = points.length - 2; i >= 0; i--) {
    const prev = points[i];
    const cosLat = Math.cos(((prev.lat + tip.lat) * Math.PI) / 360);
    const dx = (tip.lng - prev.lng) * cosLat;
    const dy = -(tip.lat - prev.lat);
    if (Math.hypot(dx, dy) > 1e-9) {
      return (Math.atan2(dy, dx) * 180) / Math.PI;
    }
  }
  return null;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const LIVE_POI_STYLE: Record<LivePoiKind, { bg: string; glyph: string }> = {
  medical: { bg: '#EF4444', glyph: '+' },
  safety: { bg: '#3B82F6', glyph: 'S' },
  fuel: { bg: '#F59E0B', glyph: 'F' },
  education: { bg: '#8B5CF6', glyph: 'E' },
  transit: { bg: '#06B6D4', glyph: 'T' },
  landmark: { bg: '#10B981', glyph: '★' },
  civic: { bg: '#64748B', glyph: 'i' },
};

interface GpsMapViewportProps {
  telemetry: GpsTelemetry;
  activeLayer: MapLayerId;
  onChangeLayer: (layer: MapLayerId) => void;
  mode: MapInteractionMode;
  onChangeMode: (mode: MapInteractionMode) => void;
  waypoints: Waypoint[];
  polygons: SurveyPolygon[];
  tracks: SurveyTrack[];
  activeTrackPoints: TrackPoint[];
  activeTrackColor: string;
  tracePoints: TrackPoint[];
  draftVertices: PolygonVertex[];
  polyBorderSnapEnabled?: boolean;
  onTogglePolyBorderSnap?: (enabled: boolean) => void;
  editingPolygonId: string | null;
  onMapAddWaypoint: (lat: number, lng: number) => void;
  onSelectWaypoint: (wp: Waypoint) => void;
  onAddTracePoint: (lat: number, lng: number) => void;
  onMoveTracePoint: (index: number, lat: number, lng: number) => void;
  onDeleteTracePoint: (index: number) => void;
  onFinishTrace: () => void;
  onCloseTraceToPolygon?: () => void;
  onUndoTracePoint: () => void;
  onRedoTracePoint?: () => void;
  canRedoTracePoint?: boolean;
  onCancelTrace: () => void;
  onAddDraftVertex: (lat: number, lng: number, zoomHint?: number) => void;
  onMoveDraftVertex: (index: number, lat: number, lng: number, zoomHint?: number) => void;
  onDeleteDraftVertex: (index: number) => void;
  onFinishDraftPolygon: () => void;
  onUndoDraftVertex: () => void;
  onRedoDraftVertex?: () => void;
  canRedoDraftVertex?: boolean;
  onCancelDraftPolygon: () => void;
  onMoveEditingVertex: (
    polyId: string,
    index: number,
    lat: number,
    lng: number,
    zoomHint?: number
  ) => void;
  onDeleteEditingVertex: (polyId: string, index: number) => void;
  onInsertEditingVertex: (
    polyId: string,
    afterIndex: number,
    lat: number,
    lng: number,
    zoomHint?: number
  ) => void;
  onFinishEditingPolygon: () => void;
  onSelectPolygon: (poly: SurveyPolygon) => void;
  lineCategory?: LineFeatureCategory;
  lineColor?: string;
  lineStyle?: LineDashStyle;
  lineName?: string;
  lineRoadSnap?: boolean;
  isRoutingLine?: boolean;
  lineDraftPoints?: PolygonVertex[];
  resolvedLinePoints?: PolygonVertex[];
  canRedoLinePoint?: boolean;
  editingLineId?: string | null;
  onChangeLineCategory?: (category: LineFeatureCategory) => void;
  onChangeLineColor?: (color: string) => void;
  onChangeLineStyle?: (style: LineDashStyle) => void;
  onChangeLineName?: (name: string) => void;
  onToggleLineRoadSnap?: (enabled: boolean) => void;
  onAddLinePoint?: (lat: number, lng: number) => void;
  onMoveLinePoint?: (index: number, lat: number, lng: number) => void;
  onDeleteLinePoint?: (index: number) => void;
  onUndoLinePoint?: () => void;
  onRedoLinePoint?: () => void;
  onCancelDrawLine?: () => void;
  onFinishDrawLine?: () => void;
  onCloseLineToPolygon?: () => void;
  directLineColorBarOpen?: boolean;
  onToggleDirectLineColorBar?: () => void;
  onToggleEditLine?: (trackId: string | null) => void;
  onMoveEditingLineVertex?: (trackId: string, index: number, lat: number, lng: number) => void;
  onDeleteEditingLineVertex?: (trackId: string, index: number) => void;
  onInsertEditingLineVertex?: (
    trackId: string,
    afterIndex: number,
    lat: number,
    lng: number
  ) => void;
  focusTarget: { lat: number; lng: number; zoom?: number; ts: number } | null;
  focusBounds?: (ImageOverlayBounds & { ts: number }) | null;
  imageOverlays?: RenderedImageOverlay[];
  activeGeorefOverlayId?: string | null;
  activeGeorefGcps?: GeorefGcp[];
  pickingGcpLabel?: string | null;
  onPickGeorefMapCoord?: (lat: number, lng: number) => void;
  onQuickImportImage?: (file: File) => void;
  onOpenImageOverlays?: () => void;
  onSaveSearchAsWaypoint?: (loc: SearchResultLocation) => void;
  resolvedTracePoints?: TrackPoint[];
  roadSnapEnabled?: boolean;
  onToggleRoadSnap?: (enabled: boolean) => void;
  roadTravelMode?: RoadTravelMode;
  onChangeRoadTravelMode?: (travelMode: RoadTravelMode) => void;
  isRoutingTrace?: boolean;
  onRegisterRoadRouter?: (resolver: RoadSegmentResolver | null) => void;
  isPlayingGpsSim?: boolean;
  onPlayGpsAlongTrace?: () => void;
  onStopGpsSim?: () => void;
  cutTargetPolygonId?: string | null;
  cutLinePoints?: PolygonVertex[];
  cutPreviewPieces?: PolygonVertex[][];
  cutPreviewError?: string | null;
  joinPolygonIds?: string[];
  joinPreviewVertices?: PolygonVertex[];
  joinPreviewError?: string | null;
  joinBridgeGap?: boolean;
  onChangeJoinBridgeGap?: (val: boolean) => void;
  onStartCutPolygon?: (polyId?: string) => void;
  onSelectCutTarget?: (polyId: string) => void;
  onAddCutPoint?: (lat: number, lng: number) => void;
  onMoveCutPoint?: (index: number, lat: number, lng: number) => void;
  onDeleteCutPoint?: (index: number) => void;
  onUndoCutPoint?: () => void;
  onRedoCutPoint?: () => void;
  canRedoCutPoint?: boolean;
  onClearCutLine?: () => void;
  onApplyCutPolygon?: () => void;
  onCancelCutPolygon?: () => void;
  onStartJoinPolygons?: () => void;
  onToggleJoinPolygon?: (polyId: string) => void;
  onApplyJoinPolygons?: () => void;
  onCancelJoinPolygons?: () => void;
  onOpenArcGisImport?: () => void;
  mapDrawings?: MapDrawingStroke[];
  onAddDrawing?: (stroke: MapDrawingStroke) => void;
  onDeleteDrawing?: (id: string) => void;
  onUndoDrawing?: () => void;
  onRedoDrawing?: () => void;
  canUndoDrawing?: boolean;
  canRedoDrawing?: boolean;
  onClearDrawings?: () => void;
  onSaveDrawingsToSurvey?: () => Promise<void> | void;
  onCloseDrawingsToPolygons?: () => Promise<void> | void;
  spatialOverlay?: SpatialRasterOverlay | null;
  onToggleSpatialOverlayVisible?: () => void;
  onOpenSpatialAnalyst?: () => void;
  onClearSpatialOverlay?: () => void;
  onOpenMapLayout?: () => void;
  polygonSymbologyRule?: LayerSymbologyRule | null;
  trackSymbologyRule?: LayerSymbologyRule | null;
  waypointSymbologyRule?: LayerSymbologyRule | null;
  onOpenSymbology?: (
    layer: SymbologyLayerTarget,
    mode?: SymbologyMode,
    featureId?: string | null
  ) => void;
  layerVisibility?: MapLayerVisibility;
  onChangeLayerVisibility?: (next: MapLayerVisibility) => void;
  liveBlendLayer?: LiveMapBlendLayer;
  liveBlendOpacity?: number;
  onChangeLiveBlendLayer?: (layer: LiveMapBlendLayer) => void;
  onChangeLiveBlendOpacity?: (opacity: number) => void;
  onOpenLayerPanel?: (target: 'waypoints' | 'polygons' | 'tracks' | 'overlays' | 'spatial') => void;
  travelRoute?: TravelRouteResult | null;
  navActiveStepIndex?: number;
  onOpenTravelNav?: () => void;
  onPickNavMapCoord?: (lat: number, lng: number, target?: 'from' | 'to') => void;
  onMapReady?: (map: L.Map) => void;
  isVisible?: boolean;
  compact?: boolean;
  canUseGoogleMaps?: boolean;
  onSwitchToGoogleMaps?: () => void;
  initialCenter?: { lat: number; lng: number };
  initialZoom?: number;
  onCameraSync?: (lat: number, lng: number, zoom: number, latSpan?: number) => void;
}

const LAYER_ICONS: Record<MapLayerId, React.ReactNode> = {
  street: <MapIcon className="w-3.5 h-3.5" />,
  satellite: <Globe className="w-3.5 h-3.5" />,
  terrain: <Mountain className="w-3.5 h-3.5" />,
  topo: <Layers className="w-3.5 h-3.5" />,
};

export const GpsMapViewport: React.FC<GpsMapViewportProps> = ({
  telemetry,
  activeLayer,
  onChangeLayer,
  mode,
  onChangeMode,
  waypoints,
  polygons,
  tracks,
  activeTrackPoints,
  activeTrackColor,
  tracePoints,
  draftVertices,
  polyBorderSnapEnabled = true,
  onTogglePolyBorderSnap,
  editingPolygonId,
  onMapAddWaypoint,
  onSelectWaypoint,
  onAddTracePoint,
  onMoveTracePoint,
  onDeleteTracePoint,
  onFinishTrace,
  onCloseTraceToPolygon,
  onUndoTracePoint,
  onRedoTracePoint,
  canRedoTracePoint = false,
  onCancelTrace,
  onAddDraftVertex,
  onMoveDraftVertex,
  onDeleteDraftVertex,
  onFinishDraftPolygon,
  onUndoDraftVertex,
  onRedoDraftVertex,
  canRedoDraftVertex = false,
  onCancelDraftPolygon,
  onMoveEditingVertex,
  onDeleteEditingVertex,
  onInsertEditingVertex,
  onFinishEditingPolygon,
  onSelectPolygon,
  lineCategory = 'river',
  lineColor = '#38BDF8',
  lineStyle = 'solid',
  lineName = '',
  lineRoadSnap = false,
  isRoutingLine = false,
  lineDraftPoints = [],
  resolvedLinePoints = [],
  canRedoLinePoint = false,
  editingLineId = null,
  onChangeLineCategory,
  onChangeLineColor,
  onChangeLineStyle,
  onChangeLineName,
  onToggleLineRoadSnap,
  onAddLinePoint,
  onMoveLinePoint,
  onDeleteLinePoint,
  onUndoLinePoint,
  onRedoLinePoint,
  onCancelDrawLine,
  onFinishDrawLine,
  onCloseLineToPolygon,
  directLineColorBarOpen,
  onToggleDirectLineColorBar,
  onToggleEditLine,
  onMoveEditingLineVertex,
  onDeleteEditingLineVertex,
  onInsertEditingLineVertex,
  focusTarget,
  focusBounds,
  imageOverlays = [],
  activeGeorefOverlayId = null,
  activeGeorefGcps = [],
  pickingGcpLabel = null,
  onPickGeorefMapCoord,
  onQuickImportImage,
  onOpenImageOverlays,
  onSaveSearchAsWaypoint,
  resolvedTracePoints,
  roadSnapEnabled = true,
  onToggleRoadSnap,
  roadTravelMode = 'DRIVING',
  onChangeRoadTravelMode,
  isRoutingTrace = false,
  onRegisterRoadRouter,
  isPlayingGpsSim = false,
  onPlayGpsAlongTrace,
  onStopGpsSim,
  cutTargetPolygonId = null,
  cutLinePoints = [],
  cutPreviewPieces = [],
  cutPreviewError = null,
  joinPolygonIds = [],
  joinPreviewVertices = [],
  joinPreviewError = null,
  joinBridgeGap = false,
  onChangeJoinBridgeGap,
  onStartCutPolygon,
  onSelectCutTarget,
  onAddCutPoint,
  onMoveCutPoint,
  onDeleteCutPoint,
  onUndoCutPoint,
  onRedoCutPoint,
  canRedoCutPoint = false,
  onClearCutLine,
  onApplyCutPolygon,
  onCancelCutPolygon,
  onStartJoinPolygons,
  onToggleJoinPolygon,
  onApplyJoinPolygons,
  onCancelJoinPolygons,
  onOpenArcGisImport,
  mapDrawings = [],
  onAddDrawing,
  onDeleteDrawing,
  onUndoDrawing,
  onRedoDrawing,
  canUndoDrawing,
  canRedoDrawing = false,
  onClearDrawings,
  onSaveDrawingsToSurvey,
  onCloseDrawingsToPolygons,
  spatialOverlay = null,
  onToggleSpatialOverlayVisible,
  onOpenSpatialAnalyst,
  onClearSpatialOverlay,
  onOpenMapLayout,
  polygonSymbologyRule = null,
  trackSymbologyRule = null,
  waypointSymbologyRule = null,
  onOpenSymbology,
  layerVisibility,
  onChangeLayerVisibility,
  liveBlendLayer,
  liveBlendOpacity,
  onChangeLiveBlendLayer,
  onChangeLiveBlendOpacity,
  onOpenLayerPanel,
  travelRoute = null,
  navActiveStepIndex = 0,
  onOpenTravelNav,
  onPickNavMapCoord,
  onMapReady,
  isVisible = true,
  compact = false,
  canUseGoogleMaps = false,
  onSwitchToGoogleMaps,
  initialCenter,
  initialZoom,
  onCameraSync,
}) => {
  const fullscreenContainerRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapWrapperRef = useRef<HTMLDivElement | null>(null);
  const topBarRef = useRef<HTMLDivElement | null>(null);
  const legendRef = useRef<HTMLDivElement | null>(null);
  const quickImageInputRef = useRef<HTMLInputElement | null>(null);
  const [localLayerVisibility, setLocalLayerVisibility] = useState<MapLayerVisibility>(
    DEFAULT_MAP_LAYER_VISIBILITY
  );
  const effectiveLayerVisibility = layerVisibility ?? localLayerVisibility;
  const handleLayerVisibilityChange = onChangeLayerVisibility ?? setLocalLayerVisibility;
  const [localLiveBlendLayer, setLocalLiveBlendLayer] = useState<LiveMapBlendLayer>('none');
  const [localLiveBlendOpacity, setLocalLiveBlendOpacity] = useState<number>(0.5);
  const effectiveLiveBlendLayer = liveBlendLayer ?? localLiveBlendLayer;
  const effectiveLiveBlendOpacity = liveBlendOpacity ?? localLiveBlendOpacity;
  const handleLiveBlendLayerChange = onChangeLiveBlendLayer ?? setLocalLiveBlendLayer;
  const handleLiveBlendOpacityChange = onChangeLiveBlendOpacity ?? setLocalLiveBlendOpacity;
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const blendTileLayerRef = useRef<L.TileLayer | null>(null);
  const roadsTileLayerRef = useRef<L.TileLayer | null>(null);
  const boundariesTileLayerRef = useRef<L.TileLayer | null>(null);
  const labelsTileLayerRef = useRef<L.TileLayer | null>(null);
  const hillshadeTileLayerRef = useRef<L.TileLayer | null>(null);
  const roadCacheRef = useRef<Record<string, LatLngPoint[]>>({});

  const imageOverlaysLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const spatialLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const georefMetaLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const activeLeafletImageOverlaysRef = useRef<
    Record<string, { overlay: L.ImageOverlay; url: string; boundsKey: string }>
  >({});

  const gpsLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const waypointsLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const livePoiLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const polygonsLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const polygonOpsLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const draftLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const snapPreviewLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const traceLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const drawLineLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const tracksLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const drawingsLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const searchLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const travelNavLayerGroupRef = useRef<L.LayerGroup | null>(null);

  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [snapAimMode, setSnapAimMode] = useState<'mouse' | 'center'>('center');
  const [centerCoords, setCenterCoords] = useState<{ lat: number; lng: number }>({
    lat: 20,
    lng: 0,
  });
  const [zoomLevel, setZoomLevel] = useState<number>(() => initialZoom ?? 3);
  const [viewportRevision, setViewportRevision] = useState<number>(0);
  const [livePois, setLivePois] = useState<LiveMapPoiItem[]>([]);
  const [livePoiLoading, setLivePoiLoading] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [showLegend, setShowLegend] = useState<boolean>(false);
  const [showActionTools, setShowActionTools] = useState<boolean>(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState<boolean>(false);
  const [drawLiveMetric, setDrawLiveMetric] = useState<string | null>(null);
  const [searchedLocation, setSearchedLocation] = useState<SearchResultLocation | null>(null);
  const [drawTool, setDrawTool] = useState<MapDrawTool>('freehand');
  const [drawColor, setDrawColor] = useState<string>('#FACC15');
  const [drawWeight, setDrawWeight] = useState<number>(4);
  const [drawSubMode, setDrawSubMode] = useState<DrawSubMode>('draw');
  const [savingDrawings, setSavingDrawings] = useState<boolean>(false);
  const [waybackReleases, setWaybackReleases] = useState<SatelliteWaybackRelease[]>(() =>
    getInitialSatelliteWaybackReleases()
  );
  const [waybackIndex, setWaybackIndex] = useState<number>(() =>
    Math.max(0, getInitialSatelliteWaybackReleases().length - 1)
  );
  const [waybackLoading, setWaybackLoading] = useState<boolean>(false);
  const [waybackBarOpen, setWaybackBarOpen] = useState<boolean>(true);
  const [waybackPlaying, setWaybackPlaying] = useState<boolean>(false);
  const [satelliteSource, setSatelliteSource] = useState<SatelliteBaseSourceId>('esri');
  const [earthRelief, setEarthRelief] = useState<boolean>(true);
  const waybackLoadedOnceRef = useRef<boolean>(false);
  const hasAutoCenteredRef = useRef(false);

  const activeWaybackRelease =
    activeLayer === 'satellite'
      ? waybackReleases[Math.max(0, Math.min(waybackReleases.length - 1, waybackIndex))] ?? null
      : null;

  useEffect(() => {
    setShowActionTools(false);
  }, [compact]);

  useEffect(() => {
    if (!showActionTools) return;
    const handleOutside = (ev: MouseEvent | TouchEvent) => {
      if (topBarRef.current && !topBarRef.current.contains(ev.target as Node)) {
        setShowActionTools(false);
      }
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setShowActionTools(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showActionTools]);

  useEffect(() => {
    if (!showLegend) return;
    const handleOutside = (ev: MouseEvent) => {
      if (legendRef.current && !legendRef.current.contains(ev.target as Node)) {
        setShowLegend(false);
      }
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setShowLegend(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showLegend]);

  useEffect(() => {
    if (mode === 'draw') {
      setDrawSubMode('draw');
    } else {
      setDrawLiveMetric(null);
    }
  }, [mode]);

  const pixelToLatLng = useCallback((x: number, y: number): PolygonVertex | null => {
    const map = mapRef.current;
    if (!map) return null;
    const ll = map.containerPointToLatLng(L.point(x, y));
    if (!Number.isFinite(ll.lat) || !Number.isFinite(ll.lng)) return null;
    return { lat: ll.lat, lng: ll.lng };
  }, []);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const cutTargetPolygonIdRef = useRef(cutTargetPolygonId);
  cutTargetPolygonIdRef.current = cutTargetPolygonId;
  const onMapAddWaypointRef = useRef(onMapAddWaypoint);
  onMapAddWaypointRef.current = onMapAddWaypoint;
  const onAddTracePointRef = useRef(onAddTracePoint);
  onAddTracePointRef.current = onAddTracePoint;
  const onAddLinePointRef = useRef(onAddLinePoint);
  onAddLinePointRef.current = onAddLinePoint;
  const onAddDraftVertexRef = useRef(onAddDraftVertex);
  onAddDraftVertexRef.current = onAddDraftVertex;
  const onAddCutPointRef = useRef(onAddCutPoint);
  onAddCutPointRef.current = onAddCutPoint;
  const onSelectCutTargetRef = useRef(onSelectCutTarget);
  onSelectCutTargetRef.current = onSelectCutTarget;
  const onToggleJoinPolygonRef = useRef(onToggleJoinPolygon);
  onToggleJoinPolygonRef.current = onToggleJoinPolygon;
  const onPickGeorefMapCoordRef = useRef(onPickGeorefMapCoord);
  onPickGeorefMapCoordRef.current = onPickGeorefMapCoord;
  const onPickNavMapCoordRef = useRef(onPickNavMapCoord);
  onPickNavMapCoordRef.current = onPickNavMapCoord;
  const onOpenSymbologyRef = useRef(onOpenSymbology);
  onOpenSymbologyRef.current = onOpenSymbology;
  const onSaveSearchAsWaypointRef = useRef(onSaveSearchAsWaypoint);
  onSaveSearchAsWaypointRef.current = onSaveSearchAsWaypoint;
  const tapTrackerRef = useRef(createTapTracker());
  const lastSymbologyTriggerMsRef = useRef<number>(0);
  const lastLongPressUntilRef = useRef<number>(0);
  const longPressCoordinatorRef = useRef(createLongPressCoordinator());
  const leafletDblZoomTimerRef = useRef<number | null>(null);

  const suppressLeafletDblClickZoom = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    map.doubleClickZoom.disable();
    if (leafletDblZoomTimerRef.current !== null) {
      window.clearTimeout(leafletDblZoomTimerRef.current);
    }
    leafletDblZoomTimerRef.current = window.setTimeout(() => {
      mapRef.current?.doubleClickZoom.enable();
      leafletDblZoomTimerRef.current = null;
    }, 550);
  }, []);

  useEffect(() => {
    return () => {
      if (leafletDblZoomTimerRef.current !== null) {
        window.clearTimeout(leafletDblZoomTimerRef.current);
      }
    };
  }, []);

  const openSymbologyFromGesture = useCallback(
    (targetLayer: SymbologyLayerTarget, featureId: string) => {
      if (!onOpenSymbologyRef.current) return;
      const now = Date.now();
      if (now - lastSymbologyTriggerMsRef.current < 550) return;
      lastSymbologyTriggerMsRef.current = now;
      suppressLeafletDblClickZoom();
      mapRef.current?.closePopup();
      onOpenSymbologyRef.current(targetLayer, undefined, featureId);
    },
    [suppressLeafletDblClickZoom]
  );

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const startLat = initialCenter?.lat ?? 20;
    const startLng = initialCenter?.lng ?? 0;
    const startZoom = initialZoom ?? 3;
    if (initialCenter && (initialCenter.lat !== 20 || initialCenter.lng !== 0)) {
      hasAutoCenteredRef.current = true;
    }

    const map = L.map(containerRef.current, {
      center: [startLat, startLng],
      zoom: startZoom,
      zoomControl: false,
      attributionControl: true,
    });

    L.control.scale({ imperial: true, metric: true, position: 'bottomright' }).addTo(map);

    const reliefPane = map.createPane('earthReliefPane');
    reliefPane.style.zIndex = '215';
    reliefPane.style.pointerEvents = 'none';
    reliefPane.style.mixBlendMode = 'multiply';

    const blendPane = map.createPane('blendOverlayPane');
    blendPane.style.zIndex = '220';
    blendPane.style.pointerEvents = 'none';

    const roadsPane = map.createPane('liveRoadsPane');
    roadsPane.style.zIndex = '240';
    roadsPane.style.pointerEvents = 'none';

    const locationsPane = map.createPane('liveLocationsPane');
    locationsPane.style.zIndex = '260';
    locationsPane.style.pointerEvents = 'none';

    const tileLayer = createCachedLeafletLayer(MAP_LAYERS[activeLayer]);
    tileLayer.addTo(map);
    tileLayerRef.current = tileLayer;

    imageOverlaysLayerGroupRef.current = L.layerGroup().addTo(map);
    spatialLayerGroupRef.current = L.layerGroup().addTo(map);
    georefMetaLayerGroupRef.current = L.layerGroup().addTo(map);
    tracksLayerGroupRef.current = L.layerGroup().addTo(map);
    polygonsLayerGroupRef.current = L.layerGroup().addTo(map);
    polygonOpsLayerGroupRef.current = L.layerGroup().addTo(map);
    traceLayerGroupRef.current = L.layerGroup().addTo(map);
    drawLineLayerGroupRef.current = L.layerGroup().addTo(map);
    draftLayerGroupRef.current = L.layerGroup().addTo(map);
    snapPreviewLayerGroupRef.current = L.layerGroup().addTo(map);
    drawingsLayerGroupRef.current = L.layerGroup().addTo(map);
    livePoiLayerGroupRef.current = L.layerGroup().addTo(map);
    waypointsLayerGroupRef.current = L.layerGroup().addTo(map);
    searchLayerGroupRef.current = L.layerGroup().addTo(map);
    travelNavLayerGroupRef.current = L.layerGroup().addTo(map);
    gpsLayerGroupRef.current = L.layerGroup().addTo(map);

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      setCursorCoords({ lat: e.latlng.lat, lng: e.latlng.lng });
      setSnapAimMode('mouse');
    });

    map.on('move', () => {
      const c = map.getCenter();
      setCenterCoords({ lat: c.lat, lng: c.lng });
      setSnapAimMode('center');
    });

    const syncCamera = () => {
      const c = map.getCenter();
      const b = map.getBounds();
      const latSpan = Math.abs(b.getNorth() - b.getSouth());
      setViewportRevision((v) => v + 1);
      onCameraSync?.(c.lat, c.lng, map.getZoom(), latSpan);
    };

    map.on('moveend', syncCamera);

    map.on('movestart zoomstart dragstart', () => {
      longPressCoordinatorRef.current.cancelActive();
    });

    map.on('zoomend', () => {
      setZoomLevel(map.getZoom());
      syncCamera();
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (modeRef.current === 'add_waypoint') {
        onMapAddWaypointRef.current(e.latlng.lat, e.latlng.lng);
      } else if (modeRef.current === 'trace_route') {
        onAddTracePointRef.current(e.latlng.lat, e.latlng.lng);
      } else if (modeRef.current === 'draw_line') {
        onAddLinePointRef.current?.(e.latlng.lat, e.latlng.lng);
      } else if (modeRef.current === 'draw_polygon') {
        onAddDraftVertexRef.current(e.latlng.lat, e.latlng.lng, map.getZoom());
      } else if (modeRef.current === 'cut_polygon' && cutTargetPolygonIdRef.current) {
        onAddCutPointRef.current?.(e.latlng.lat, e.latlng.lng);
      } else if (modeRef.current === 'pick_georef_map') {
        onPickGeorefMapCoordRef.current?.(e.latlng.lat, e.latlng.lng);
      } else if (modeRef.current === 'pick_nav_from') {
        onPickNavMapCoordRef.current?.(e.latlng.lat, e.latlng.lng, 'from');
      } else if (modeRef.current === 'pick_nav_to') {
        onPickNavMapCoordRef.current?.(e.latlng.lat, e.latlng.lng, 'to');
      }
    });

    setZoomLevel(map.getZoom());
    mapRef.current = map;
    onMapReady?.(map);

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    if (mapWrapperRef.current) {
      resizeObserver.observe(mapWrapperRef.current);
    }

    return () => {
      resizeObserver.disconnect();
      activeLeafletImageOverlaysRef.current = {};
      tileLayerRef.current = null;
      blendTileLayerRef.current = null;
      roadsTileLayerRef.current = null;
      boundariesTileLayerRef.current = null;
      labelsTileLayerRef.current = null;
      hillshadeTileLayerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Register OSM / OSRM road-network router
  useEffect(() => {
    if (!onRegisterRoadRouter) return;
    const resolver: RoadSegmentResolver = async (from, to, travelMode) => {
      const straight = geodesicDistanceMeters(from.lat, from.lng, to.lat, to.lng);
      if (straight < 2) return [from, to];
      const key = `${from.lat.toFixed(6)},${from.lng.toFixed(6)}->${to.lat.toFixed(
        6
      )},${to.lng.toFixed(6)}:${travelMode}`;
      const cached = roadCacheRef.current[key];
      if (cached) return cached;
      const coords = await fetchOsmRoadSegment(from, to, travelMode);
      if (coords.length > 2) {
        roadCacheRef.current[key] = coords;
      }
      return coords;
    };
    onRegisterRoadRouter(resolver);
    return () => onRegisterRoadRouter(null);
  }, [onRegisterRoadRouter]);

  // Recalculate Leaflet viewport when switching to/from Map or Split Survey screen on mobile
  useEffect(() => {
    if (!isVisible || !mapRef.current) return;
    const raf = requestAnimationFrame(() => {
      mapRef.current?.invalidateSize({ animate: false });
    });
    const timer = window.setTimeout(() => {
      mapRef.current?.invalidateSize({ animate: false });
    }, 120);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [isVisible, compact]);

  // Load full last-5-years Esri World Imagery Wayback archive when Satellite layer is active
  useEffect(() => {
    if (activeLayer !== 'satellite') {
      setWaybackPlaying(false);
      return;
    }
    if (waybackLoadedOnceRef.current) return;

    const controller = new AbortController();
    setWaybackLoading(true);
    fetchLast5YearsSatelliteReleases(controller.signal)
      .then((loaded) => {
        if (controller.signal.aborted || loaded.length === 0) return;
        waybackLoadedOnceRef.current = true;
        setWaybackReleases((prevReleases) => {
          setWaybackIndex((prevIdx) => {
            const currentSel = prevReleases[prevIdx];
            if (!currentSel || currentSel.isLatest) {
              return loaded.length - 1;
            }
            const exactIdx = loaded.findIndex((r) => r.id === currentSel.id);
            if (exactIdx >= 0) return exactIdx;
            const dateIdx = loaded.findIndex((r) => r.date >= currentSel.date);
            return dateIdx >= 0 ? dateIdx : loaded.length - 1;
          });
          return loaded;
        });
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setWaybackLoading(false);
        }
      });

    return () => controller.abort();
  }, [activeLayer]);

  // 5-year satellite timelapse playback timer
  useEffect(() => {
    if (!waybackPlaying || activeLayer !== 'satellite' || !waybackBarOpen) {
      return;
    }
    if (waybackReleases.length < 2) {
      setWaybackPlaying(false);
      return;
    }
    const timer = window.setInterval(() => {
      setWaybackIndex((prev) => {
        if (prev >= waybackReleases.length - 1) {
          return 0;
        }
        return prev + 1;
      });
    }, 1400);
    return () => window.clearInterval(timer);
  }, [waybackPlaying, activeLayer, waybackBarOpen, waybackReleases.length]);

  const activeWaybackId = activeWaybackRelease?.id ?? 'latest';

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    let baseDef: {
      id: string;
      urlTemplate: string;
      attribution: string;
      maxZoom: number;
      subdomains?: string;
    };
    if (activeLayer === 'satellite') {
      if (activeWaybackRelease && !activeWaybackRelease.isLatest) {
        baseDef = toWaybackMapLayerDef(activeWaybackRelease);
      } else {
        const satDef = SATELLITE_BASE_SOURCES[satelliteSource];
        baseDef = {
          id: satDef.cacheKey,
          urlTemplate: satDef.urlTemplate,
          attribution: satDef.attribution,
          maxZoom: satDef.maxZoom,
        };
      }
    } else {
      baseDef = MAP_LAYERS[activeLayer];
    }
    const nextLayer = createCachedLeafletLayer(baseDef);
    nextLayer.addTo(map);
    nextLayer.bringToBack();
    tileLayerRef.current = nextLayer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLayer, activeWaybackId, satelliteSource]);

  // Overlap Second Live Map Layer (e.g., Street or Topo blended onto Satellite)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (blendTileLayerRef.current) {
      map.removeLayer(blendTileLayerRef.current);
      blendTileLayerRef.current = null;
    }
    if (effectiveLiveBlendLayer !== 'none' && effectiveLiveBlendLayer !== activeLayer) {
      const blendLayer = createCachedLeafletLayer(MAP_LAYERS[effectiveLiveBlendLayer], {
        pane: 'blendOverlayPane',
        opacity: effectiveLiveBlendOpacity,
      });
      blendLayer.addTo(map);
      blendTileLayerRef.current = blendLayer;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLayer, effectiveLiveBlendLayer]);

  useEffect(() => {
    if (blendTileLayerRef.current) {
      blendTileLayerRef.current.setOpacity(effectiveLiveBlendOpacity);
    }
  }, [effectiveLiveBlendOpacity]);

  // Overlap Live Roads & Highways and Locations/Boundaries/Place Labels
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (roadsTileLayerRef.current) {
      map.removeLayer(roadsTileLayerRef.current);
      roadsTileLayerRef.current = null;
    }
    if (boundariesTileLayerRef.current) {
      map.removeLayer(boundariesTileLayerRef.current);
      boundariesTileLayerRef.current = null;
    }
    if (labelsTileLayerRef.current) {
      map.removeLayer(labelsTileLayerRef.current);
      labelsTileLayerRef.current = null;
    }

    if (effectiveLayerVisibility.liveRoads) {
      const roadsLayer = createCachedLeafletLayer(LIVE_MAP_OVERLAYS.roads, {
        pane: 'liveRoadsPane',
        opacity: activeLayer === 'street' ? 0.52 : 0.94,
      });
      roadsLayer.addTo(map);
      roadsTileLayerRef.current = roadsLayer;
    }

    if (effectiveLayerVisibility.liveLocations) {
      const boundariesLayer = createCachedLeafletLayer(LIVE_MAP_OVERLAYS.boundaries, {
        pane: 'liveLocationsPane',
        opacity: 0.92,
      });
      boundariesLayer.addTo(map);
      boundariesTileLayerRef.current = boundariesLayer;

      if (activeLayer !== 'street' || effectiveLiveBlendLayer === 'satellite') {
        const labelsLayer = createCachedLeafletLayer(LIVE_MAP_OVERLAYS.labels, {
          pane: 'liveLocationsPane',
          opacity: 0.95,
        });
        labelsLayer.addTo(map);
        labelsTileLayerRef.current = labelsLayer;
      }
    }
  }, [
    activeLayer,
    effectiveLiveBlendLayer,
    effectiveLayerVisibility.liveRoads,
    effectiveLayerVisibility.liveLocations,
  ]);

  // Subtle Earth 3D Terrain Hillshade shading over Satellite imagery (zero quota / zero key)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (hillshadeTileLayerRef.current) {
      map.removeLayer(hillshadeTileLayerRef.current);
      hillshadeTileLayerRef.current = null;
    }

    if (activeLayer === 'satellite' && earthRelief) {
      const reliefLayer = createCachedLeafletLayer(LIVE_MAP_OVERLAYS.hillshade, {
        pane: 'earthReliefPane',
        opacity: 0.34,
      });
      reliefLayer.addTo(map);
      hillshadeTileLayerRef.current = reliefLayer;
    }
  }, [activeLayer, earthRelief]);

  // Fetch Live Places & Map Info POIs in viewport when zoomed >= 12
  useEffect(() => {
    const map = mapRef.current;
    if (!effectiveLayerVisibility.livePoiInfo || !map) {
      setLivePois([]);
      setLivePoiLoading(false);
      return;
    }
    if (map.getZoom() < 12) {
      setLivePois([]);
      setLivePoiLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const currentMap = mapRef.current;
      if (!currentMap || currentMap.getZoom() < 12) {
        setLivePois([]);
        setLivePoiLoading(false);
        return;
      }
      const b = currentMap.getBounds();
      setLivePoiLoading(true);
      void fetchViewportLiveMapInfo(
        {
          north: b.getNorth(),
          south: b.getSouth(),
          east: b.getEast(),
          west: b.getWest(),
        },
        controller.signal
      )
        .then((items) => {
          if (!controller.signal.aborted) {
            setLivePois(items);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            // Keep previously loaded POIs on transient rate-limit errors
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setLivePoiLoading(false);
          }
        });
    }, 550);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [effectiveLayerVisibility.livePoiInfo, viewportRevision, zoomLevel]);

  // Render Live Places & Map Info markers with rich info popups and + Save WP button
  useEffect(() => {
    const group = livePoiLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!effectiveLayerVisibility.livePoiInfo || livePois.length === 0) return;

    for (const poi of livePois) {
      const style = LIVE_POI_STYLE[poi.kind] ?? LIVE_POI_STYLE.civic;
      const icon = L.divIcon({
        className: '',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        html: `<div style="width:22px;height:22px;border-radius:9999px;background:${style.bg};border:2px solid #FFFFFF;color:#FFFFFF;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;box-shadow:0 2px 6px rgba(0,0,0,0.65);cursor:pointer;">${escapeHtml(style.glyph)}</div>`,
      });

      const marker = L.marker([poi.lat, poi.lng], {
        icon,
        zIndexOffset: 760,
      });

      marker.bindTooltip(`${poi.name} (${poi.categoryLabel})`, {
        direction: 'top',
        offset: [0, -12],
        permanent: zoomLevel >= 16,
        className: 'gps-waypoint-tooltip',
      });

      const infoRows: string[] = [];
      if (poi.address) {
        infoRows.push(
          `<div style="font-size:11px;color:#cbd5e1;margin-top:4px;">📍 ${escapeHtml(poi.address)}</div>`
        );
      }
      if (poi.phone) {
        infoRows.push(
          `<div style="font-size:11px;color:#93c5fd;margin-top:3px;">☎ <a href="tel:${escapeHtml(poi.phone)}" style="color:#93c5fd;text-decoration:underline;">${escapeHtml(poi.phone)}</a></div>`
        );
      }
      if (poi.openingHours) {
        infoRows.push(
          `<div style="font-size:10px;color:#cbd5e1;margin-top:3px;">🕒 ${escapeHtml(poi.openingHours)}</div>`
        );
      }
      if (poi.operator) {
        infoRows.push(
          `<div style="font-size:10px;color:#94a3b8;margin-top:3px;">Operator: ${escapeHtml(poi.operator)}</div>`
        );
      }
      if (poi.elevation) {
        infoRows.push(
          `<div style="font-size:10px;color:#6ee7b7;margin-top:3px;">⛰ Elev: ${escapeHtml(poi.elevation)}</div>`
        );
      }

      const popupHtml = `
        <div style="min-width:190px;max-width:250px;font-family:system-ui,sans-serif;color:#f8fafc;">
          <div style="display:flex;align-items:center;gap:6px;">
            <span style="display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:9999px;background:${style.bg};color:#fff;font-size:10px;font-weight:800;flex-shrink:0;">${escapeHtml(style.glyph)}</span>
            <span style="font-size:12px;font-weight:700;line-height:1.2;">${escapeHtml(poi.name)}</span>
          </div>
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.04em;color:#fbbf24;margin-top:3px;font-weight:600;">${escapeHtml(poi.categoryLabel)}</div>
          ${infoRows.join('')}
          <div style="font-size:10px;color:#94a3b8;margin-top:4px;font-family:monospace;">${poi.lat.toFixed(5)}, ${poi.lng.toFixed(5)}</div>
          <button type="button" class="live-poi-save-btn" style="margin-top:8px;width:100%;padding:5px 8px;border-radius:6px;background:#10b981;color:#052e16;font-weight:700;font-size:11px;border:none;cursor:pointer;">+ Save as Waypoint</button>
        </div>
      `;

      marker.bindPopup(popupHtml, { maxWidth: 265, className: 'gps-polygon-popup' });
      marker.on('popupopen', (ev) => {
        const el = ev.popup.getElement();
        const saveBtn = el?.querySelector('.live-poi-save-btn') as HTMLElement | null;
        if (saveBtn && !saveBtn.dataset.bound) {
          saveBtn.dataset.bound = '1';
          L.DomEvent.on(saveBtn, 'click', (clickEv) => {
            L.DomEvent.stop(clickEv);
            if (onSaveSearchAsWaypointRef.current) {
              onSaveSearchAsWaypointRef.current({
                id: poi.id,
                title: poi.name,
                subtitle: [poi.categoryLabel, poi.address, poi.phone].filter(Boolean).join(' · '),
                lat: poi.lat,
                lng: poi.lng,
                source: 'osm',
              });
            } else {
              onMapAddWaypointRef.current(poi.lat, poi.lng);
            }
            marker.closePopup();
          });
        }
      });

      marker.addTo(group);
    }
  }, [effectiveLayerVisibility.livePoiInfo, livePois, zoomLevel]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (telemetry.latitude !== null && telemetry.longitude !== null && !hasAutoCenteredRef.current) {
      hasAutoCenteredRef.current = true;
      map.setView([telemetry.latitude, telemetry.longitude], 16, { animate: true });
    }
  }, [telemetry.latitude, telemetry.longitude]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    map.setView([focusTarget.lat, focusTarget.lng], focusTarget.zoom ?? Math.max(map.getZoom(), 16), {
      animate: true,
    });
  }, [focusTarget]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusBounds) return;
    const { north, south, east, west } = focusBounds;
    if (
      !Number.isFinite(north) ||
      !Number.isFinite(south) ||
      !Number.isFinite(east) ||
      !Number.isFinite(west)
    ) {
      return;
    }
    const minLat = Math.min(south, north);
    const maxLat = Math.max(south, north);
    const minLng = Math.min(west, east);
    const maxLng = Math.max(west, east);
    const padLat = maxLat - minLat < 1e-6 ? 0.0005 : 0;
    const padLng = maxLng - minLng < 1e-6 ? 0.0005 : 0;
    const bounds: [[number, number], [number, number]] = [
      [Math.max(-85, minLat - padLat), Math.max(-180, minLng - padLng)],
      [Math.min(85, maxLat + padLat), Math.min(180, maxLng + padLng)],
    ];

    const safeFit = (animate: boolean) => {
      const m = mapRef.current;
      if (!m) return;
      try {
        m.invalidateSize({ animate: false });
        const sz = m.getSize();
        if (sz.x > 0 && sz.y > 0) {
          m.fitBounds(bounds, { padding: [24, 24], animate });
        }
      } catch {
        // Ignore transient Leaflet projection error when container is hidden
      }
    };

    safeFit(true);
    const raf = requestAnimationFrame(() => safeFit(false));
    return () => cancelAnimationFrame(raf);
  }, [focusBounds]);

  // Georeferenced Image Map Overlays
  useEffect(() => {
    const group = imageOverlaysLayerGroupRef.current;
    if (!group) return;
    const registry = activeLeafletImageOverlaysRef.current;
    const desiredIds: Record<string, true> = {};

    const visibleInputOverlays = effectiveLayerVisibility.imageOverlays ? imageOverlays : [];
    for (const ov of visibleInputOverlays) {
      if (!ov.visible || !ov.imageUrl) continue;
      desiredIds[ov.id] = true;
      const boundsKey = `${ov.bounds.north.toFixed(7)},${ov.bounds.south.toFixed(7)},${ov.bounds.east.toFixed(7)},${ov.bounds.west.toFixed(7)}`;
      const existing = registry[ov.id];
      if (existing && existing.url === ov.imageUrl && existing.boundsKey === boundsKey) {
        existing.overlay.setOpacity(ov.opacity);
      } else {
        if (existing) {
          group.removeLayer(existing.overlay);
        }
        const overlay = L.imageOverlay(
          ov.imageUrl,
          [
            [ov.bounds.south, ov.bounds.west],
            [ov.bounds.north, ov.bounds.east],
          ],
          { opacity: ov.opacity, interactive: false }
        );
        overlay.addTo(group);
        registry[ov.id] = { overlay, url: ov.imageUrl, boundsKey };
      }
    }

    for (const id of Object.keys(registry)) {
      if (!desiredIds[id]) {
        group.removeLayer(registry[id].overlay);
        delete registry[id];
      }
    }
  }, [imageOverlays, effectiveLayerVisibility.imageOverlays]);

  // Spatial Analyst Raster Overlay & Contour Isolines
  useEffect(() => {
    const group = spatialLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (
      !effectiveLayerVisibility.spatialOverlay ||
      !spatialOverlay ||
      !spatialOverlay.visible
    ) {
      return;
    }

    if (spatialOverlay.showRaster !== false && spatialOverlay.imageUrl) {
      L.imageOverlay(
        spatialOverlay.imageUrl,
        [
          [spatialOverlay.bounds.south, spatialOverlay.bounds.west],
          [spatialOverlay.bounds.north, spatialOverlay.bounds.east],
        ],
        { opacity: spatialOverlay.opacity, interactive: false }
      ).addTo(group);
    }

    if (spatialOverlay.showContours && spatialOverlay.contours.length > 0) {
      const isTopo = spatialOverlay.contourStyle === 'topo';
      for (const seg of spatialOverlay.contours) {
        if (seg.points.length < 2) continue;
        const latlngs = seg.points.map((pt) => [pt.lat, pt.lng] as L.LatLngExpression);
        if (isTopo) {
          L.polyline(latlngs, {
            color: '#FFFBEB',
            opacity: seg.isIndex ? 0.72 : 0.45,
            weight: seg.isIndex ? 3.6 : 2.1,
            interactive: false,
          }).addTo(group);
          L.polyline(latlngs, {
            color: seg.isIndex ? '#7C2D12' : '#9A3412',
            opacity: seg.isIndex ? 0.96 : 0.82,
            weight: seg.isIndex ? 2.1 : 1.15,
            interactive: false,
          }).addTo(group);
        } else {
          L.polyline(latlngs, {
            color: '#FFFFFF',
            opacity: seg.isIndex ? 0.92 : 0.72,
            weight: seg.isIndex ? 2.1 : 1.15,
            interactive: false,
          }).addTo(group);
        }
      }

      const labelAnchors = selectContourLabelAnchors(spatialOverlay, 32);
      const esc = (s: string) =>
        s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      for (const anchor of labelAnchors) {
        const bg = isTopo
          ? anchor.isIndex
            ? 'rgba(255,251,235,0.95)'
            : 'rgba(255,251,235,0.86)'
          : anchor.isIndex
            ? 'rgba(2,6,23,0.9)'
            : 'rgba(2,6,23,0.75)';
        const border = isTopo
          ? anchor.isIndex
            ? 'rgba(120,53,15,0.85)'
            : 'rgba(146,64,14,0.5)'
          : anchor.isIndex
            ? 'rgba(255,255,255,0.85)'
            : 'rgba(255,255,255,0.45)';
        const color = isTopo ? '#451A03' : '#FFFFFF';
        const lblIcon = L.divIcon({
          className: '',
          iconSize: [0, 0],
          iconAnchor: [0, 0],
          html: `<div style="transform:translate(-50%,-50%);display:inline-block;padding:0px 4px;border-radius:3px;background:${bg};border:1px solid ${border};color:${color};font-family:var(--font-mono);font-size:9px;font-weight:${
            isTopo && anchor.isIndex ? '700' : '600'
          };white-space:nowrap;pointer-events:none;box-shadow:0 1px 4px rgba(0,0,0,0.45);">${esc(
            anchor.text
          )}</div>`,
        });
        L.marker([anchor.lat, anchor.lng], {
          icon: lblIcon,
          interactive: false,
          zIndexOffset: 780,
        }).addTo(group);
      }
    }
  }, [spatialOverlay, effectiveLayerVisibility.spatialOverlay]);

  // Active Georeferencing Footprint Outline & Map GCP Pins
  useEffect(() => {
    const group = georefMetaLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!activeGeorefOverlayId) return;

    const activeOv = imageOverlays.find(
      (o) => o.id === activeGeorefOverlayId && o.visible
    );
    if (activeOv && activeOv.corners.length === 4) {
      const ring: L.LatLngExpression[] = [
        ...activeOv.corners.map((c) => [c.lat, c.lng] as L.LatLngExpression),
        [activeOv.corners[0].lat, activeOv.corners[0].lng],
      ];
      L.polyline(ring, {
        color: '#38BDF8',
        weight: 2,
        dashArray: '6 4',
        interactive: false,
      }).addTo(group);
    }

    for (const gcp of activeGeorefGcps) {
      if (gcp.lat === null || gcp.lng === null) continue;
      const gIcon = L.divIcon({
        className: '',
        iconSize: [28, 20],
        iconAnchor: [14, 10],
        html: `<div style="padding:1px 5px;border-radius:4px;background:#0284C7;border:1.5px solid #FFFFFF;color:#FFFFFF;font-family:var(--font-mono);font-size:10px;font-weight:700;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,0.7);">${gcp.label}</div>`,
      });
      L.marker([gcp.lat, gcp.lng], {
        icon: gIcon,
        interactive: false,
        zIndexOffset: 960,
      }).addTo(group);
    }
  }, [imageOverlays, activeGeorefOverlayId, activeGeorefGcps]);

  // Blue GPS Location Marker + Accuracy Ring
  useEffect(() => {
    const group = gpsLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (!effectiveLayerVisibility.gpsMarker) return;
    if (telemetry.latitude === null || telemetry.longitude === null) return;
    const pos: L.LatLngExpression = [telemetry.latitude, telemetry.longitude];

    if (telemetry.accuracy !== null && telemetry.accuracy > 0) {
      L.circle(pos, {
        radius: telemetry.accuracy,
        color: '#38BDF8',
        weight: 1,
        opacity: 0.55,
        fillColor: '#0EA5E9',
        fillOpacity: 0.14,
        interactive: false,
      }).addTo(group);
    }

    const heading = telemetry.heading ?? telemetry.compassHeading;
    const headingRotate = heading !== null ? `transform: rotate(${heading}deg);` : '';
    const arrowMarkup =
      heading !== null
        ? `<div style="position:absolute;top:-8px;left:50%;margin-left:-5px;width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-bottom:8px solid #38BDF8;"></div>`
        : '';

    const gpsIcon = L.divIcon({
      className: 'gps-user-marker',
      iconSize: [26, 26],
      iconAnchor: [13, 13],
      html: `
        <div style="position:relative;width:26px;height:26px;display:flex;align-items:center;justify-content:center;${headingRotate}">
          ${arrowMarkup}
          <div style="width:18px;height:18px;border-radius:9999px;background:#0EA5E9;border:3px solid #FFFFFF;box-shadow:0 0 0 2px rgba(14,165,233,0.45),0 2px 8px rgba(0,0,0,0.6);"></div>
        </div>
      `,
    });

    const marker = L.marker(pos, {
      icon: gpsIcon,
      zIndexOffset: 1000,
      interactive: mode === 'navigate',
    });
    if (mode === 'navigate') {
      marker.bindTooltip(
        `${telemetry.status === 'manual' ? 'Manual Position' : 'Current GPS Position'}<br/>${telemetry.latitude.toFixed(6)}, ${telemetry.longitude.toFixed(6)}${
          telemetry.accuracy !== null ? `<br/>Accuracy: ±${telemetry.accuracy.toFixed(1)} m` : ''
        }`,
        { className: 'gps-waypoint-tooltip', direction: 'top', offset: [0, -14] }
      );
    }
    marker.addTo(group);
  }, [telemetry, mode, effectiveLayerVisibility.gpsMarker]);

  // Survey Waypoint Markers with Custom Symbols & Symbology Rule
  useEffect(() => {
    const group = waypointsLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!effectiveLayerVisibility.waypoints) return;

    const cleanups: Array<() => void> = [];

    for (const wp of waypoints) {
      const wpStyle = resolveWaypointStyleFromRule(wp, waypointSymbologyRule);
      const pinColor = wpStyle.color;
      const diameter = Math.max(18, Math.min(38, wpStyle.markerSize || 26));
      const iconW = Math.max(30, diameter + 4);
      const iconH = diameter + 10;
      const svgPx = Math.max(10, Math.round(diameter * 0.5));
      const symbolSvg = getWaypointSymbolSvgMarkup(wpStyle.symbol, svgPx);
      const safeCode = wp.code.replace(/[<>&"']/g, '');
      const labelHtml = effectiveLayerVisibility.waypointLabels
        ? `<div style="position:absolute;bottom:${diameter + 8}px;left:50%;transform:translateX(-50%);white-space:nowrap;padding:1px 5px;border-radius:4px;background:rgba(11,14,23,0.9);border:1px solid ${pinColor};color:#FECDD3;font-family:var(--font-mono);font-size:10px;font-weight:700;box-shadow:0 2px 5px rgba(0,0,0,0.6);pointer-events:none;">${safeCode}</div>`
        : '';
      const wpIcon = L.divIcon({
        className: 'gps-waypoint-pin',
        iconSize: [iconW, iconH],
        iconAnchor: [Math.round(iconW / 2), iconH - 2],
        html: `
          <div style="position:relative;display:flex;flex-direction:column;align-items:center;">
            ${labelHtml}
            <div style="width:${diameter}px;height:${diameter}px;border-radius:9999px;background:${pinColor};border:2px solid #FFFFFF;color:#FFFFFF;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 8px rgba(0,0,0,0.65);">
              ${symbolSvg}
            </div>
            <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:7px solid ${pinColor};margin-top:-1px;"></div>
          </div>
        `,
      });

      const marker = L.marker([wp.latitude, wp.longitude], { icon: wpIcon });
      const elevLabel =
        wp.elevation !== null && Number.isFinite(wp.elevation) ? `${wp.elevation.toFixed(1)} m` : null;
      const tempLabel =
        wp.temperatureC !== null &&
        wp.temperatureC !== undefined &&
        Number.isFinite(wp.temperatureC)
          ? `${wp.temperatureC.toFixed(1)} °C`
          : null;
      const tipParts = [`${wp.code} · ${wp.name}`];
      if (elevLabel) tipParts.push(`MSL ${elevLabel}`);
      if (tempLabel) tipParts.push(tempLabel);

      marker.bindTooltip(tipParts.join(' · '), {
        className: 'gps-waypoint-tooltip',
        direction: 'top',
        offset: [0, -(diameter + 8)],
      });

      const esc = (s: string) =>
        s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const popupHtml = `
        <div style="min-width:190px;font-family:system-ui,-apple-system,sans-serif;font-size:11px;color:#0F172A;line-height:1.4;">
          <div style="font-weight:700;margin-bottom:3px;">
            <span style="background:#FFE4E6;color:#BE123C;padding:1px 5px;border-radius:3px;font-family:monospace;font-size:10px;margin-right:4px;">${esc(wp.code)}</span>
            ${esc(wp.name)}
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;background:#F1F5F9;border-radius:4px;padding:4px 6px;margin:4px 0;font-family:monospace;">
            <div><div style="font-size:9px;color:#64748B;">MSL / ELEV</div><strong style="color:#047857;">${elevLabel ?? '—'}</strong></div>
            <div><div style="font-size:9px;color:#64748B;">TEMP (°C)</div><strong style="color:#B45309;">${tempLabel ?? '—'}</strong></div>
          </div>
          <div style="font-family:monospace;color:#0369A1;">${wp.latitude.toFixed(6)}, ${wp.longitude.toFixed(6)}</div>
          ${wp.description ? `<div style="margin-top:3px;color:#475569;">${esc(wp.description)}</div>` : ''}
        </div>
      `;
      marker.bindPopup(popupHtml, { maxWidth: 240, offset: [0, -Math.round(diameter * 0.85)] });

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        if (Date.now() < lastLongPressUntilRef.current) {
          marker.closePopup();
          mapRef.current?.closePopup();
          return;
        }
        if (modeRef.current === 'draw') return;
        if (modeRef.current === 'draw_polygon') {
          marker.closePopup();
          onAddDraftVertexRef.current(wp.latitude, wp.longitude, mapRef.current?.getZoom());
          return;
        }
        if (modeRef.current === 'draw_line') {
          marker.closePopup();
          onAddLinePointRef.current?.(wp.latitude, wp.longitude);
          return;
        }
        if (modeRef.current === 'cut_polygon' && cutTargetPolygonIdRef.current) {
          marker.closePopup();
          onAddCutPointRef.current?.(wp.latitude, wp.longitude);
          return;
        }
        if (modeRef.current === 'trace_route') {
          marker.closePopup();
          onAddTracePointRef.current(wp.latitude, wp.longitude);
          return;
        }
        suppressLeafletDblClickZoom();
        if (
          (modeRef.current === 'navigate' || modeRef.current === 'edit_polygon') &&
          onOpenSymbologyRef.current &&
          checkDoubleTap(tapTrackerRef.current, `wp:${wp.id}`)
        ) {
          marker.closePopup();
          openSymbologyFromGesture('waypoint', wp.id);
          return;
        }
        onSelectWaypoint(wp);
      });
      marker.on('dblclick', (e) => {
        L.DomEvent.stop(e);
        if (modeRef.current === 'navigate' || modeRef.current === 'edit_polygon') {
          marker.closePopup();
          openSymbologyFromGesture('waypoint', wp.id);
        }
      });
      marker.on('contextmenu', (e) => {
        L.DomEvent.stop(e);
        if (modeRef.current === 'navigate' || modeRef.current === 'edit_polygon') {
          marker.closePopup();
          openSymbologyFromGesture('waypoint', wp.id);
        }
      });
      marker.addTo(group);

      const el = marker.getElement();
      if (el) {
        cleanups.push(
          attachDomLongPress(el, {
            coordinator: longPressCoordinatorRef.current,
            suppressClickUntilRef: lastLongPressUntilRef,
            onLongPress: () => {
              if (modeRef.current === 'navigate' || modeRef.current === 'edit_polygon') {
                marker.closePopup();
                openSymbologyFromGesture('waypoint', wp.id);
              }
            },
          })
        );
      }
    }

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [
    waypoints,
    waypointSymbologyRule,
    onSelectWaypoint,
    effectiveLayerVisibility.waypoints,
    effectiveLayerVisibility.waypointLabels,
    openSymbologyFromGesture,
    suppressLeafletDblClickZoom,
  ]);

  // Saved Polygons + Area Labels + Vertex Editor
  useEffect(() => {
    const group = polygonsLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!effectiveLayerVisibility.polygons) {
      mapRef.current?.closePopup();
      return;
    }

    const cleanups: Array<() => void> = [];

    for (const poly of polygons) {
      if (poly.visible === false || poly.vertices.length < 3) continue;

      const isEditing = mode === 'edit_polygon' && editingPolygonId === poly.id;
      const isCutTarget = mode === 'cut_polygon' && cutTargetPolygonId === poly.id;
      const isJoinSelected = mode === 'join_polygons' && joinPolygonIds.includes(poly.id);
      const allowPolyClick =
        mode === 'navigate' ||
        mode === 'edit_polygon' ||
        mode === 'join_polygons' ||
        (mode === 'cut_polygon' && !cutTargetPolygonId);
      const latLngs: L.LatLngExpression[] = poly.vertices.map((v) => [v.lat, v.lng]);

      const leafletPoly = L.polygon(latLngs, {
        color: isCutTarget
          ? '#FB7185'
          : isJoinSelected
            ? '#38BDF8'
            : poly.strokeColor || '#FACC15',
        weight: isEditing || isCutTarget || isJoinSelected ? 3.5 : 2.5,
        dashArray: isEditing ? '6 4' : undefined,
        fillColor: isCutTarget
          ? '#F43F5E'
          : isJoinSelected
            ? '#0EA5E9'
            : poly.fillColor || '#22C55E',
        fillOpacity: isJoinSelected
          ? 0.42
          : isCutTarget
            ? 0.28
            : mode === 'cut_polygon' && cutTargetPolygonId
              ? 0.1
              : (poly.fillOpacity ?? 0.25),
        interactive: allowPolyClick,
      });

      if (mode === 'navigate' || mode === 'edit_polygon') {
        const metrics = formatAreaMetrics(poly.areaSqMeters);
        const popupRoot = document.createElement('div');
        popupRoot.className = 'text-xs space-y-1.5 min-w-[205px] text-slate-100';

        const header = document.createElement('div');
        header.className = 'flex items-center gap-1.5 font-semibold pr-4';
        const swatch = document.createElement('span');
        swatch.className = 'w-3 h-3 rounded-xs border shrink-0';
        swatch.style.backgroundColor = poly.fillColor || '#22C55E';
        swatch.style.borderColor = poly.strokeColor || '#FACC15';
        const titleSpan = document.createElement('span');
        titleSpan.className = 'truncate';
        titleSpan.textContent = poly.name;
        header.appendChild(swatch);
        header.appendChild(titleSpan);
        popupRoot.appendChild(header);

        const metricsBox = document.createElement('div');
        metricsBox.className =
          'grid grid-cols-2 gap-x-2 gap-y-0.5 rounded bg-slate-900/90 border border-slate-800 px-2 py-1 text-[11px] font-mono';
        const areaCell = document.createElement('div');
        areaCell.textContent = `Area: ${formatCompactArea(poly.areaSqMeters)}`;
        areaCell.className = 'text-emerald-300 font-semibold';
        const haCell = document.createElement('div');
        haCell.textContent = `ha: ${metrics.hectares.toFixed(3)}`;
        haCell.className = 'text-emerald-300 font-semibold';
        const perimCell = document.createElement('div');
        perimCell.className = 'col-span-2 text-slate-300';
        perimCell.textContent = `Perim: ${formatDistance(poly.perimeterMeters)} · ${poly.vertices.length} pts`;
        metricsBox.appendChild(areaCell);
        metricsBox.appendChild(haCell);
        metricsBox.appendChild(perimCell);
        popupRoot.appendChild(metricsBox);

        if (poly.description) {
          const desc = document.createElement('p');
          desc.className = 'text-[11px] text-slate-300 leading-snug';
          desc.textContent = poly.description;
          popupRoot.appendChild(desc);
        }

        const attrEntries = poly.attributes
          ? Object.entries(poly.attributes)
              .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
              .slice(0, 4)
          : [];
        if (attrEntries.length > 0) {
          const attrBox = document.createElement('div');
          attrBox.className = 'space-y-0.5 border-t border-slate-800 pt-1 text-[10px]';
          for (const [k, v] of attrEntries) {
            const row = document.createElement('div');
            row.className = 'flex items-center justify-between gap-2';
            const keyEl = document.createElement('span');
            keyEl.className = 'text-slate-400 truncate';
            keyEl.textContent = `${k}:`;
            const valEl = document.createElement('span');
            valEl.className = 'font-mono text-slate-200 truncate';
            valEl.textContent = String(v);
            row.appendChild(keyEl);
            row.appendChild(valEl);
            attrBox.appendChild(row);
          }
          popupRoot.appendChild(attrBox);
        }

        const actionRow = document.createElement('div');
        actionRow.className = 'pt-0.5 flex justify-end';
        const zoomBtn = document.createElement('button');
        zoomBtn.type = 'button';
        zoomBtn.className =
          'px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-medium cursor-pointer';
        zoomBtn.textContent = 'Zoom to Fit';
        zoomBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const b = leafletPoly.getBounds();
          if (b.isValid()) {
            mapRef.current?.fitBounds(b, { padding: [36, 36], maxZoom: 18 });
          }
        });
        actionRow.appendChild(zoomBtn);
        popupRoot.appendChild(actionRow);

        leafletPoly.bindPopup(popupRoot, {
          className: 'gps-polygon-popup',
          maxWidth: 270,
        });
      }

      leafletPoly.on('click', (e) => {
        if (Date.now() < lastLongPressUntilRef.current) {
          L.DomEvent.stopPropagation(e);
          leafletPoly.closePopup();
          mapRef.current?.closePopup();
          return;
        }
        if (
          modeRef.current === 'draw' ||
          modeRef.current === 'draw_polygon' ||
          modeRef.current === 'draw_line' ||
          modeRef.current === 'add_waypoint' ||
          modeRef.current === 'trace_route' ||
          (modeRef.current === 'cut_polygon' && Boolean(cutTargetPolygonIdRef.current))
        ) {
          return;
        }
        L.DomEvent.stopPropagation(e);
        if (modeRef.current === 'join_polygons') {
          onToggleJoinPolygonRef.current?.(poly.id);
          return;
        }
        if (modeRef.current === 'cut_polygon' && !cutTargetPolygonIdRef.current) {
          onSelectCutTargetRef.current?.(poly.id);
          return;
        }
        suppressLeafletDblClickZoom();
        if (
          (modeRef.current === 'navigate' || modeRef.current === 'edit_polygon') &&
          onOpenSymbologyRef.current &&
          checkDoubleTap(tapTrackerRef.current, `poly:${poly.id}`)
        ) {
          leafletPoly.closePopup();
          openSymbologyFromGesture('polygon', poly.id);
          return;
        }
        onSelectPolygon(poly);
      });
      leafletPoly.on('dblclick', (e) => {
        L.DomEvent.stop(e);
        if (modeRef.current === 'navigate' || modeRef.current === 'edit_polygon') {
          leafletPoly.closePopup();
          openSymbologyFromGesture('polygon', poly.id);
        }
      });
      leafletPoly.on('contextmenu', (e) => {
        L.DomEvent.stop(e);
        if (modeRef.current === 'navigate' || modeRef.current === 'edit_polygon') {
          leafletPoly.closePopup();
          openSymbologyFromGesture('polygon', poly.id);
        }
      });
      leafletPoly.addTo(group);

      if (allowPolyClick) {
        const el = leafletPoly.getElement();
        if (el) {
          cleanups.push(
            attachDomLongPress(el, {
              coordinator: longPressCoordinatorRef.current,
              suppressClickUntilRef: lastLongPressUntilRef,
              onLongPress: () => {
                if (modeRef.current === 'navigate' || modeRef.current === 'edit_polygon') {
                  leafletPoly.closePopup();
                  openSymbologyFromGesture('polygon', poly.id);
                }
              },
            })
          );
        }
      }

      if (mode === 'join_polygons' && isJoinSelected) {
        const centroid = polygonCentroid(poly.vertices);
        if (centroid) {
          const checkIcon = L.divIcon({
            className: '',
            iconSize: [22, 22],
            iconAnchor: [11, 11],
            html: `<div style="width:22px;height:22px;border-radius:9999px;background:#0284C7;border:1.5px solid #FFFFFF;color:#FFFFFF;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,0.6);">✓</div>`,
          });
          L.marker([centroid.lat, centroid.lng], {
            icon: checkIcon,
            interactive: false,
          }).addTo(group);
        }
      }

      if (isEditing) {
        poly.vertices.forEach((v, idx) => {
          const vIcon = L.divIcon({
            className: '',
            iconSize: [24, 24],
            iconAnchor: [12, 12],
            html: `<div class="gps-vertex-label" style="width:24px;height:24px;cursor:grab;">V${idx + 1}</div>`,
          });

          const vMarker = L.marker([v.lat, v.lng], {
            icon: vIcon,
            draggable: true,
            zIndexOffset: 900,
          });

          vMarker.bindTooltip(`V${idx + 1} · Drag to move · Click to delete`, {
            className: 'gps-waypoint-tooltip',
            direction: 'top',
            offset: [0, -12],
          });

          vMarker.on('dragend', () => {
            const nextPos = vMarker.getLatLng();
            onMoveEditingVertex(poly.id, idx, nextPos.lat, nextPos.lng, mapRef.current?.getZoom());
          });

          vMarker.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            if (poly.vertices.length > 3) {
              onDeleteEditingVertex(poly.id, idx);
            }
          });
          vMarker.addTo(group);

          const nextV = poly.vertices[(idx + 1) % poly.vertices.length];
          const midLat = (v.lat + nextV.lat) / 2;
          const midLng = (v.lng + nextV.lng) / 2;
          const midIcon = L.divIcon({
            className: '',
            iconSize: [20, 20],
            iconAnchor: [10, 10],
            html: `<div style="width:20px;height:20px;border-radius:9999px;background:#0F172A;border:1.5px solid #38BDF8;color:#38BDF8;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,0.6);">+</div>`,
          });
          const midMarker = L.marker([midLat, midLng], { icon: midIcon, zIndexOffset: 850 });
          midMarker.bindTooltip('Insert vertex here', {
            className: 'gps-waypoint-tooltip',
            direction: 'top',
          });
          midMarker.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            onInsertEditingVertex(poly.id, idx, midLat, midLng, mapRef.current?.getZoom());
          });
          midMarker.addTo(group);
        });
      }
    }

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [
    polygons,
    effectiveLayerVisibility.polygons,
    mode,
    editingPolygonId,
    cutTargetPolygonId,
    joinPolygonIds,
    onSelectPolygon,
    onMoveEditingVertex,
    onDeleteEditingVertex,
    onInsertEditingVertex,
    openSymbologyFromGesture,
    suppressLeafletDblClickZoom,
  ]);

  // Cut Polygon Split Preview + Draggable Cut Nodes & Join Polygons Live Preview
  useEffect(() => {
    const group = polygonOpsLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (mode === 'cut_polygon') {
      cutPreviewPieces.forEach((piece, idx) => {
        if (piece.length < 3) return;
        L.polygon(
          piece.map((v) => [v.lat, v.lng] as L.LatLngExpression),
          {
            color: '#22D3EE',
            weight: 2.5,
            dashArray: '5 4',
            fillColor: idx % 2 === 0 ? '#22D3EE' : '#F43F5E',
            fillOpacity: 0.18,
            interactive: false,
          }
        ).addTo(group);
      });

      if (cutLinePoints.length >= 2) {
        L.polyline(
          cutLinePoints.map((p) => [p.lat, p.lng] as L.LatLngExpression),
          {
            color: '#FB7185',
            weight: 3.5,
            opacity: 0.95,
            interactive: false,
          }
        ).addTo(group);
      }

      cutLinePoints.forEach((pt, idx) => {
        const cIcon = L.divIcon({
          className: '',
          iconSize: [24, 24],
          iconAnchor: [12, 12],
          html: `<div style="width:24px;height:24px;border-radius:9999px;background:#4C0519;border:2px solid #FB7185;color:#FFE4E6;font-family:var(--font-mono);font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:grab;box-shadow:0 2px 6px rgba(0,0,0,0.75);">C${idx + 1}</div>`,
        });
        const marker = L.marker([pt.lat, pt.lng], {
          icon: cIcon,
          draggable: true,
          zIndexOffset: 960,
        });
        marker.bindTooltip(`Cut Point C${idx + 1} · Drag to move · Right-click to delete`, {
          className: 'gps-waypoint-tooltip',
          direction: 'top',
          offset: [0, -12],
        });
        marker.on('dragend', () => {
          const next = marker.getLatLng();
          onMoveCutPoint?.(idx, next.lat, next.lng);
        });
        marker.on('contextmenu', (e) => {
          L.DomEvent.stopPropagation(e);
          onDeleteCutPoint?.(idx);
        });
        marker.addTo(group);
      });
    } else if (mode === 'join_polygons' && joinPreviewVertices.length >= 3) {
      L.polygon(
        joinPreviewVertices.map((v) => [v.lat, v.lng] as L.LatLngExpression),
        {
          color: '#10B981',
          weight: 3.5,
          fillColor: '#10B981',
          fillOpacity: 0.22,
          interactive: false,
        }
      ).addTo(group);
    }
  }, [
    mode,
    cutLinePoints,
    cutPreviewPieces,
    joinPreviewVertices,
    onMoveCutPoint,
    onDeleteCutPoint,
  ]);

  // Draft Polygon
  useEffect(() => {
    const group = draftLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (draftVertices.length === 0) return;

    const latLngs: L.LatLngExpression[] = draftVertices.map((v) => [v.lat, v.lng]);

    if (draftVertices.length >= 3) {
      L.polygon(latLngs, {
        color: '#FACC15',
        weight: 2.5,
        fillColor: '#22C55E',
        fillOpacity: 0.22,
        interactive: false,
      }).addTo(group);
    } else if (draftVertices.length === 2) {
      L.polyline(latLngs, {
        color: '#FACC15',
        weight: 2.5,
        dashArray: '6 4',
        interactive: false,
      }).addTo(group);
    }

    draftVertices.forEach((v, idx) => {
      const isFirst = idx === 0;
      const vIcon = L.divIcon({
        className: '',
        iconSize: [26, 26],
        iconAnchor: [13, 13],
        html: `<div class="gps-vertex-label" style="width:26px;height:26px;cursor:grab;${
          isFirst && draftVertices.length >= 3
            ? 'border-color:#22C55E;color:#22C55E;background:#052e16;'
            : ''
        }">V${idx + 1}</div>`,
      });

      const marker = L.marker([v.lat, v.lng], {
        icon: vIcon,
        draggable: true,
        zIndexOffset: 950,
      });

      marker.bindTooltip(
        isFirst && draftVertices.length >= 3
          ? 'V1 · Click to Close Polygon or Drag to Move'
          : `V${idx + 1} · Drag to move · Right-click to delete`,
        { className: 'gps-waypoint-tooltip', direction: 'top', offset: [0, -14] }
      );

      marker.on('dragend', () => {
        const nextPos = marker.getLatLng();
        onMoveDraftVertex(idx, nextPos.lat, nextPos.lng, mapRef.current?.getZoom());
      });

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        if (isFirst && draftVertices.length >= 3) {
          onFinishDraftPolygon();
        }
      });

      marker.on('contextmenu', (e) => {
        L.DomEvent.stopPropagation(e);
        onDeleteDraftVertex(idx);
      });

      marker.addTo(group);
    });
  }, [draftVertices, onMoveDraftVertex, onDeleteDraftVertex, onFinishDraftPolygon]);

  // Tracks & Saved Line Features
  useEffect(() => {
    const group = tracksLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!effectiveLayerVisibility.tracks) return;

    const cleanups: Array<() => void> = [];
    const allowTrackInteract =
      mode === 'navigate' || mode === 'edit_polygon' || mode === 'edit_line';

    const esc = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    for (const trk of tracks) {
      if (trk.visible === false || trk.points.length < 2) continue;
      const isEditingLine = mode === 'edit_line' && editingLineId === trk.id;
      const trkStyle = resolveTrackStyleFromRule(trk, trackSymbologyRule);
      const latLngs: L.LatLngExpression[] = trk.points.map((p) => [p.lat, p.lng]);

      const totalM =
        trk.distanceMeters > 0 ? trk.distanceMeters : polylineTotalLengthMeters(trk.points);
      const multi = formatDistanceMulti(totalM);
      const straightM = polylineStraightSpanMeters(trk.points);
      const sinuosity = polylineSinuosityRatio(trk.points);
      const featureTypeLabel = trk.attributes?.featureType
        ? String(trk.attributes.featureType)
        : 'Line / Track';
      const styleOpt = LINE_STYLE_OPTIONS.find((o) => o.id === (trk.lineStyle ?? 'solid'));

      if (allowTrackInteract) {
        const hitPolyline = L.polyline(latLngs, {
          color: trkStyle.color,
          weight: Math.max(22, trkStyle.lineWidth + 16),
          opacity: 0.001,
          interactive: true,
        });

        hitPolyline.bindTooltip(`${esc(trk.name)} · ${formatDistance(totalM)}`, {
          className: 'gps-waypoint-tooltip',
          sticky: true,
        });

        const popupHtml = `
          <div style="min-width:205px;font-family:system-ui,-apple-system,sans-serif;font-size:11px;color:#0F172A;line-height:1.4;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
              <span style="font-weight:700;">${esc(trk.name)}</span>
              <span style="background:#E0F2FE;color:#0369A1;padding:1px 5px;border-radius:3px;font-size:10px;font-weight:600;">${esc(featureTypeLabel)}</span>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;background:#F1F5F9;border-radius:4px;padding:4px 6px;font-family:monospace;">
              <div><span style="color:#64748B;">Len:</span> <strong style="color:#0369A1;">${formatDistance(totalM)}</strong></div>
              <div><span style="color:#64748B;">mi:</span> <strong>${multi.miles.toFixed(3)}</strong></div>
              <div><span style="color:#64748B;">Straight:</span> ${formatDistance(straightM)}</div>
              <div><span style="color:#64748B;">Sinuosity:</span> <strong style="color:#B45309;">${sinuosity !== null ? `${sinuosity.toFixed(2)}×` : '—'}</strong></div>
              <div style="grid-column:span 2;color:#475569;font-size:10px;">${trk.points.length} pts · ${Math.max(1, trk.points.length - 1)} seg · ${esc(styleOpt?.shortLabel ?? 'Solid')}</div>
            </div>
          </div>
        `;
        hitPolyline.bindPopup(popupHtml, { maxWidth: 265 });

        hitPolyline.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          if (Date.now() < lastLongPressUntilRef.current) {
            hitPolyline.closePopup();
            mapRef.current?.closePopup();
            return;
          }
          suppressLeafletDblClickZoom();
          if (
            onOpenSymbologyRef.current &&
            checkDoubleTap(tapTrackerRef.current, `trk:${trk.id}`)
          ) {
            hitPolyline.closePopup();
            openSymbologyFromGesture('track', trk.id);
          }
        });
        hitPolyline.on('dblclick', (e) => {
          L.DomEvent.stop(e);
          hitPolyline.closePopup();
          openSymbologyFromGesture('track', trk.id);
        });
        hitPolyline.on('contextmenu', (e) => {
          L.DomEvent.stop(e);
          hitPolyline.closePopup();
          openSymbologyFromGesture('track', trk.id);
        });
        hitPolyline.addTo(group);

        const hitEl = hitPolyline.getElement();
        if (hitEl) {
          cleanups.push(
            attachDomLongPress(hitEl, {
              coordinator: longPressCoordinatorRef.current,
              suppressClickUntilRef: lastLongPressUntilRef,
              onLongPress: () => {
                hitPolyline.closePopup();
                openSymbologyFromGesture('track', trk.id);
              },
            })
          );
        }
      }

      const lineW = isEditingLine ? Math.max(4, trkStyle.lineWidth) : trkStyle.lineWidth;
      const polyline = L.polyline(latLngs, {
        color: trkStyle.color,
        weight: lineW,
        opacity: 0.92,
        dashArray: getLeafletDashArray(trkStyle.lineStyle, lineW),
        lineCap: isRoundCapLineStyle(trkStyle.lineStyle) ? 'round' : 'butt',
        interactive: false,
      });
      polyline.addTo(group);

      if (isEditingLine) {
        trk.points.forEach((pt, idx) => {
          const lIcon = L.divIcon({
            className: '',
            iconSize: [24, 24],
            iconAnchor: [12, 12],
            html: `<div style="width:24px;height:24px;border-radius:9999px;background:#0F172A;border:2px solid ${
              trkStyle.color || '#38BDF8'
            };color:#E0F2FE;font-family:var(--font-mono);font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:grab;box-shadow:0 2px 6px rgba(0,0,0,0.75);">L${idx + 1}</div>`,
          });
          const vMarker = L.marker([pt.lat, pt.lng], {
            icon: lIcon,
            draggable: true,
            zIndexOffset: 905,
          });
          vMarker.bindTooltip(`L${idx + 1} · Drag to move · Click to delete`, {
            className: 'gps-waypoint-tooltip',
            direction: 'top',
            offset: [0, -12],
          });
          vMarker.on('dragend', () => {
            const nextPos = vMarker.getLatLng();
            onMoveEditingLineVertex?.(trk.id, idx, nextPos.lat, nextPos.lng);
          });
          vMarker.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            if (trk.points.length > 2) {
              onDeleteEditingLineVertex?.(trk.id, idx);
            }
          });
          vMarker.addTo(group);

          if (idx < trk.points.length - 1) {
            const nextPt = trk.points[idx + 1];
            const midLat = (pt.lat + nextPt.lat) / 2;
            const midLng = (pt.lng + nextPt.lng) / 2;
            const midIcon = L.divIcon({
              className: '',
              iconSize: [20, 20],
              iconAnchor: [10, 10],
              html: `<div style="width:20px;height:20px;border-radius:9999px;background:#0F172A;border:1.5px solid #22D3EE;color:#22D3EE;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,0.6);">+</div>`,
            });
            const midMarker = L.marker([midLat, midLng], { icon: midIcon, zIndexOffset: 855 });
            midMarker.bindTooltip('Insert line vertex here', {
              className: 'gps-waypoint-tooltip',
              direction: 'top',
            });
            midMarker.on('click', (e) => {
              L.DomEvent.stopPropagation(e);
              onInsertEditingLineVertex?.(trk.id, idx, midLat, midLng);
            });
            midMarker.addTo(group);
          }
        });
      }
    }

    if (activeTrackPoints.length >= 2) {
      const activeLatLngs: L.LatLngExpression[] = activeTrackPoints.map((p) => [p.lat, p.lng]);
      L.polyline(activeLatLngs, {
        color: activeTrackColor,
        weight: 4,
        opacity: 0.95,
      }).addTo(group);
    }

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [
    tracks,
    activeTrackPoints,
    activeTrackColor,
    trackSymbologyRule,
    effectiveLayerVisibility.tracks,
    mode,
    editingLineId,
    onMoveEditingLineVertex,
    onDeleteEditingLineVertex,
    onInsertEditingLineVertex,
    openSymbologyFromGesture,
    suppressLeafletDblClickZoom,
  ]);

  // Freehand & Shape Map Drawings Layer
  useEffect(() => {
    const group = drawingsLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!effectiveLayerVisibility.drawings) return;

    const eraserActive = mode === 'draw' && drawSubMode === 'eraser';

    for (const d of mapDrawings) {
      if (d.closed && d.points.length >= 3) {
        const layer = L.polygon(
          d.points.map((p) => [p.lat, p.lng] as L.LatLngExpression),
          {
            color: d.color,
            weight: d.weight,
            opacity: 0.95,
            fillColor: d.color,
            fillOpacity: d.fillOpacity,
            interactive: eraserActive,
          }
        );
        if (eraserActive) {
          layer.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            onDeleteDrawing?.(d.id);
          });
        }
        layer.addTo(group);
      } else if (d.points.length >= 2) {
        const layer = L.polyline(
          d.points.map((p) => [p.lat, p.lng] as L.LatLngExpression),
          {
            color: d.color,
            weight: d.weight,
            opacity: 0.95,
            interactive: eraserActive,
          }
        );
        if (eraserActive) {
          layer.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            onDeleteDrawing?.(d.id);
          });
        }
        layer.addTo(group);

        if (d.tool === 'arrow') {
          const arrowDeg = computeStrokeEndArrowDeg(d.points);
          if (arrowDeg !== null) {
            const tip = d.points[d.points.length - 1];
            const arrowIcon = L.divIcon({
              className: '',
              iconSize: [24, 24],
              iconAnchor: [12, 12],
              html: `<svg width="24" height="24" viewBox="0 0 24 24" style="transform:rotate(${arrowDeg}deg);${
                eraserActive ? 'cursor:pointer;' : ''
              }"><polygon points="12,12 1,6 3.5,12 1,18" fill="${d.color}" /></svg>`,
            });
            const tipMarker = L.marker([tip.lat, tip.lng], {
              icon: arrowIcon,
              interactive: eraserActive,
              zIndexOffset: 890,
            });
            if (eraserActive) {
              tipMarker.on('click', (e) => {
                L.DomEvent.stopPropagation(e);
                onDeleteDrawing?.(d.id);
              });
            }
            tipMarker.addTo(group);
          }
        }
      }
    }
  }, [mapDrawings, effectiveLayerVisibility.drawings, mode, drawSubMode, onDeleteDrawing]);

  // Draft Map Route Tracing Layer (Interactive click-to-trace path + road curves + draggable T1..Tn nodes)
  useEffect(() => {
    const group = traceLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (tracePoints.length === 0) return;

    const displayPath =
      resolvedTracePoints && resolvedTracePoints.length >= 2 ? resolvedTracePoints : tracePoints;

    if (displayPath.length >= 2) {
      const latLngs: L.LatLngExpression[] = displayPath.map((p) => [p.lat, p.lng]);
      L.polyline(latLngs, {
        color: activeTrackColor || '#38BDF8',
        weight: roadSnapEnabled ? 4.5 : 3.5,
        dashArray: roadSnapEnabled ? undefined : '8 4',
        opacity: 0.95,
        interactive: false,
      }).addTo(group);

      if (displayPath.length >= 3) {
        L.polyline(
          [
            [displayPath[displayPath.length - 1].lat, displayPath[displayPath.length - 1].lng],
            [displayPath[0].lat, displayPath[0].lng],
          ],
          {
            color: '#22C55E',
            weight: 2.4,
            dashArray: '5 5',
            opacity: 0.85,
            interactive: false,
          }
        ).addTo(group);
      }
    }

    tracePoints.forEach((pt, idx) => {
      const isStart = idx === 0;
      const isEnd = idx === tracePoints.length - 1 && tracePoints.length > 1;
      const canCloseHere = isStart && displayPath.length >= 3 && Boolean(onCloseTraceToPolygon);
      const nodeIcon = L.divIcon({
        className: '',
        iconSize: [24, 24],
        iconAnchor: [12, 12],
        html: `<div style="width:24px;height:24px;border-radius:9999px;background:${
          isStart ? '#052e16' : isEnd ? '#0c4a6e' : '#0F172A'
        };border:2px solid ${
          isStart ? '#22C55E' : activeTrackColor || '#38BDF8'
        };color:${
          isStart ? '#22C55E' : '#38BDF8'
        };font-family:var(--font-mono);font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:${
          canCloseHere ? 'pointer' : 'grab'
        };box-shadow:0 2px 6px rgba(0,0,0,0.75);">T${idx + 1}</div>`,
      });

      const marker = L.marker([pt.lat, pt.lng], {
        icon: nodeIcon,
        draggable: true,
        zIndexOffset: 940,
      });

      marker.bindTooltip(
        canCloseHere
          ? 'T1 · Click to close path to polygon · Drag to adjust'
          : `T${idx + 1} · Drag to adjust trace · Right-click to remove`,
        {
          className: 'gps-waypoint-tooltip',
          direction: 'top',
          offset: [0, -12],
        }
      );

      if (canCloseHere) {
        marker.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          onCloseTraceToPolygon?.();
        });
      }

      marker.on('dragend', () => {
        const nextPos = marker.getLatLng();
        onMoveTracePoint(idx, nextPos.lat, nextPos.lng);
      });

      marker.on('contextmenu', (e) => {
        L.DomEvent.stopPropagation(e);
        onDeleteTracePoint(idx);
      });

      marker.addTo(group);
    });
  }, [
    tracePoints,
    resolvedTracePoints,
    roadSnapEnabled,
    activeTrackColor,
    onMoveTracePoint,
    onDeleteTracePoint,
    onCloseTraceToPolygon,
  ]);

  // Draft Draw Line Feature Layer (Roads, Rivers, Canals, Trails + Segment Length Badges + Draggable L1..Ln)
  useEffect(() => {
    const group = drawLineLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (mode !== 'draw_line' || lineDraftPoints.length === 0) return;

    const displayPath =
      lineRoadSnap && resolvedLinePoints.length >= 2 ? resolvedLinePoints : lineDraftPoints;

    if (displayPath.length >= 2) {
      L.polyline(
        displayPath.map((p) => [p.lat, p.lng] as L.LatLngExpression),
        {
          color: lineColor || '#38BDF8',
          weight: 4,
          opacity: 0.95,
          dashArray: getLeafletDashArray(lineStyle, 4),
          lineCap: isRoundCapLineStyle(lineStyle) ? 'round' : 'butt',
          interactive: false,
        }
      ).addTo(group);

      if (displayPath.length >= 3) {
        L.polyline(
          [
            [displayPath[displayPath.length - 1].lat, displayPath[displayPath.length - 1].lng],
            [displayPath[0].lat, displayPath[0].lng],
          ],
          {
            color: '#22C55E',
            weight: 2.2,
            dashArray: '5 5',
            opacity: 0.75,
            interactive: false,
          }
        ).addTo(group);
      }

      if (!lineRoadSnap) {
        const segs = polylineSegmentMetrics(displayPath);
        for (const seg of segs) {
          const lblIcon = L.divIcon({
            className: '',
            iconSize: [0, 0],
            iconAnchor: [0, 0],
            html: `<div style="transform:translate(-50%,-50%);display:inline-block;padding:1px 5px;border-radius:4px;background:rgba(11,14,23,0.92);border:1px solid rgba(34,211,238,0.7);color:#A5F3FC;font-family:var(--font-mono);font-size:10px;font-weight:600;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.65);">${formatDistance(seg.lengthMeters)}</div>`,
          });
          L.marker([seg.midLat, seg.midLng], {
            icon: lblIcon,
            interactive: false,
            zIndexOffset: 910,
          }).addTo(group);
        }
      }
    }

    lineDraftPoints.forEach((pt, idx) => {
      const isStart = idx === 0;
      const isEnd = idx === lineDraftPoints.length - 1 && lineDraftPoints.length > 1;
      const canCloseHere =
        isStart && displayPath.length >= 3 && Boolean(onCloseLineToPolygon);
      const nodeIcon = L.divIcon({
        className: '',
        iconSize: [24, 24],
        iconAnchor: [12, 12],
        html: `<div style="width:24px;height:24px;border-radius:9999px;background:${
          isStart ? '#052e16' : isEnd ? '#083344' : '#0F172A'
        };border:2px solid ${isStart ? '#22C55E' : lineColor};color:${
          isStart ? '#22C55E' : '#E0F2FE'
        };font-family:var(--font-mono);font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:${
          canCloseHere ? 'pointer' : 'grab'
        };box-shadow:0 2px 6px rgba(0,0,0,0.75);">L${idx + 1}</div>`,
      });
      const marker = L.marker([pt.lat, pt.lng], {
        icon: nodeIcon,
        draggable: true,
        zIndexOffset: 945,
      });
      marker.bindTooltip(
        canCloseHere
          ? 'L1 · Click to close line to polygon · Drag to adjust'
          : `L${idx + 1} · Drag to adjust · Right-click to remove`,
        {
          className: 'gps-waypoint-tooltip',
          direction: 'top',
          offset: [0, -12],
        }
      );
      if (canCloseHere) {
        marker.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          onCloseLineToPolygon?.();
        });
      }
      marker.on('dragend', () => {
        const nextPos = marker.getLatLng();
        onMoveLinePoint?.(idx, nextPos.lat, nextPos.lng);
      });
      marker.on('contextmenu', (e) => {
        L.DomEvent.stop(e);
        onDeleteLinePoint?.(idx);
      });
      marker.addTo(group);
    });
  }, [
    mode,
    lineDraftPoints,
    resolvedLinePoints,
    lineRoadSnap,
    lineColor,
    lineStyle,
    onMoveLinePoint,
    onDeleteLinePoint,
    onCloseLineToPolygon,
  ]);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      setTimeout(() => mapRef.current?.invalidateSize(), 120);
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const toggleFullscreen = async () => {
    const el = fullscreenContainerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      await el.requestFullscreen?.();
    } else {
      await document.exitFullscreen?.();
    }
  };

  const handleZoomIn = () => mapRef.current?.zoomIn();
  const handleZoomOut = () => mapRef.current?.zoomOut();
  const handleCenterOnGps = () => {
    if (telemetry.latitude !== null && telemetry.longitude !== null) {
      mapRef.current?.setView([telemetry.latitude, telemetry.longitude], 17, { animate: true });
    }
  };
  const handleCompassNorth = () => {
    const map = mapRef.current;
    if (!map) return;
    map.setView(map.getCenter(), map.getZoom(), { animate: true });
  };

  // Render Searched Location Pin in Leaflet
  useEffect(() => {
    const group = searchLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!searchedLocation) return;

    const searchIcon = L.divIcon({
      className: '',
      iconSize: [28, 36],
      iconAnchor: [14, 34],
      html: `<div style="display:flex;flex-direction:column;align-items:center;">
        <div style="width:26px;height:26px;border-radius:9999px;background:#10B981;border:2px solid #FFFFFF;color:#FFFFFF;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(0,0,0,0.65);font-size:12px;font-weight:700;">⌖</div>
        <div style="width:8px;height:8px;transform:rotate(45deg);background:#10B981;border-right:2px solid #FFFFFF;border-bottom:2px solid #FFFFFF;margin-top:-5px;"></div>
      </div>`,
    });

    const marker = L.marker([searchedLocation.lat, searchedLocation.lng], {
      icon: searchIcon,
      interactive: false,
      zIndexOffset: 935,
    });
    marker.bindTooltip(searchedLocation.title, {
      permanent: true,
      direction: 'top',
      offset: [0, -34],
      className: 'gps-waypoint-tooltip',
    });
    marker.addTo(group);
  }, [searchedLocation]);

  const handleSelectSearchLocation = (loc: SearchResultLocation) => {
    setSearchedLocation(loc);
    setMobileSearchOpen(false);
    const map = mapRef.current;
    if (!map) return;
    if (loc.bounds) {
      map.fitBounds(
        [
          [loc.bounds.south, loc.bounds.west],
          [loc.bounds.north, loc.bounds.east],
        ],
        { padding: [32, 32], maxZoom: 16 }
      );
    } else {
      map.setView([loc.lat, loc.lng], 16, { animate: true });
    }
  };

  const handleDropAtCenter = () => {
    const map = mapRef.current;
    const target = map ? map.getCenter() : centerCoords;
    const z = map ? map.getZoom() : zoomLevel;
    if (mode === 'add_waypoint') {
      onMapAddWaypoint(target.lat, target.lng);
    } else if (mode === 'trace_route') {
      onAddTracePoint(target.lat, target.lng);
    } else if (mode === 'draw_line') {
      onAddLinePoint?.(target.lat, target.lng);
    } else if (mode === 'draw_polygon') {
      onAddDraftVertex(target.lat, target.lng, z);
    } else if (mode === 'cut_polygon' && cutTargetPolygonId) {
      onAddCutPoint?.(target.lat, target.lng);
    } else if (mode === 'pick_georef_map') {
      onPickGeorefMapCoord?.(target.lat, target.lng);
    } else if (mode === 'pick_nav_from') {
      onPickNavMapCoord?.(target.lat, target.lng, 'from');
    } else if (mode === 'pick_nav_to') {
      onPickNavMapCoord?.(target.lat, target.lng, 'to');
    }
  };

  useEffect(() => {
    const group = travelNavLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!travelRoute || travelRoute.points.length < 2) return;

    const isSos = Boolean(travelRoute.isSos);
    const latLngs: L.LatLngExpression[] = travelRoute.points.map((p) => [p.lat, p.lng]);
    L.polyline(latLngs, {
      color: isSos ? '#991B1B' : '#0369A1',
      weight: isSos ? 9 : 8,
      opacity: 0.92,
      interactive: false,
    }).addTo(group);
    L.polyline(latLngs, {
      color: isSos ? '#F87171' : '#22D3EE',
      weight: 4.5,
      opacity: 1,
      interactive: false,
    }).addTo(group);

    const activeStep = travelRoute.steps[navActiveStepIndex];
    if (activeStep) {
      const stepIcon = L.divIcon({
        className: '',
        iconSize: [16, 16],
        iconAnchor: [8, 8],
        html: `<div style="width:16px;height:16px;border-radius:9999px;background:#FBBF24;border:2px solid #FFFFFF;box-shadow:0 2px 6px rgba(0,0,0,0.75);"></div>`,
      });
      L.marker([activeStep.lat, activeStep.lng], {
        icon: stepIcon,
        interactive: false,
        zIndexOffset: 972,
      }).addTo(group);
    }

    const fromIcon = L.divIcon({
      className: '',
      iconSize: [24, 24],
      iconAnchor: [12, 12],
      html: `<div style="width:24px;height:24px;border-radius:9999px;background:#059669;border:2px solid #FFFFFF;color:#FFFFFF;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,0.75);">A</div>`,
    });
    L.marker([travelRoute.from.lat, travelRoute.from.lng], {
      icon: fromIcon,
      interactive: false,
      zIndexOffset: 975,
    }).addTo(group);

    const toIcon = L.divIcon({
      className: '',
      iconSize: isSos ? [34, 24] : [24, 24],
      iconAnchor: isSos ? [17, 12] : [12, 12],
      html: isSos
        ? `<div style="width:34px;height:24px;border-radius:9999px;background:#DC2626;border:2px solid #FFFFFF;color:#FFFFFF;font-size:10px;font-weight:800;letter-spacing:0.04em;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.85);">SOS</div>`
        : `<div style="width:24px;height:24px;border-radius:9999px;background:#E11D48;border:2px solid #FFFFFF;color:#FFFFFF;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,0.75);">B</div>`,
    });
    L.marker([travelRoute.to.lat, travelRoute.to.lng], {
      icon: toIcon,
      interactive: false,
      zIndexOffset: 975,
    }).addTo(group);
  }, [travelRoute, navActiveStepIndex]);

  const snapPreview = useMemo(() => {
    if (
      !polyBorderSnapEnabled ||
      !effectiveLayerVisibility.polygons ||
      polygons.length === 0 ||
      (mode !== 'draw_polygon' && mode !== 'edit_polygon')
    ) {
      return null;
    }
    const aim = snapAimMode === 'mouse' && cursorCoords ? cursorCoords : centerCoords;
    if (!aim) return null;
    const prevPoint =
      mode === 'draw_polygon' && draftVertices.length > 0
        ? draftVertices[draftVertices.length - 1]
        : null;
    const result = snapPointToPolygons(aim.lat, aim.lng, polygons, {
      enabled: true,
      zoom: zoomLevel,
      excludePolygonId: mode === 'edit_polygon' ? editingPolygonId : null,
      prevPoint,
      traceCommonBorder: mode === 'draw_polygon',
    });
    return result.hit ? result : null;
  }, [
    polyBorderSnapEnabled,
    effectiveLayerVisibility.polygons,
    polygons,
    mode,
    snapAimMode,
    cursorCoords,
    centerCoords,
    draftVertices,
    zoomLevel,
    editingPolygonId,
  ]);

  // Render Live Auto-Snap Target Ring & Common-Border Trace Preview in Leaflet
  useEffect(() => {
    const group = snapPreviewLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!snapPreview?.hit) return;

    if (
      mode === 'draw_polygon' &&
      draftVertices.length > 0 &&
      snapPreview.tracedVertices.length >= 1
    ) {
      const pathLatLngs: L.LatLngExpression[] = [
        [draftVertices[draftVertices.length - 1].lat, draftVertices[draftVertices.length - 1].lng],
        ...snapPreview.tracedVertices.map((pt) => [pt.lat, pt.lng] as L.LatLngExpression),
      ];
      L.polyline(pathLatLngs, {
        color: '#22D3EE',
        weight: 3,
        dashArray: '6 4',
        opacity: 0.92,
        interactive: false,
      }).addTo(group);
    }

    const hit = snapPreview.hit;
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const borderColor = hit.kind === 'vertex' ? '#67E8F9' : '#FCD34D';
    const bgTint = hit.kind === 'vertex' ? 'rgba(34,211,238,0.25)' : 'rgba(251,191,36,0.25)';
    const badgeLabel = `${hit.kind === 'vertex' ? 'Snap Corner' : 'Snap Border'} · ${esc(
      hit.polygonName
    )}${snapPreview.tracedVertices.length > 1 ? ` (+${snapPreview.tracedVertices.length - 1} border)` : ''}`;

    const snapIcon = L.divIcon({
      className: '',
      iconSize: [24, 24],
      iconAnchor: [12, 12],
      html: `<div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;pointer-events:none;">
        <div style="width:24px;height:24px;border-radius:9999px;border:2px solid ${borderColor};background:${bgTint};box-shadow:0 0 12px rgba(34,211,238,0.85);"></div>
        <div style="position:absolute;top:-24px;left:50%;transform:translateX(-50%);padding:1px 6px;border-radius:4px;background:rgba(2,6,23,0.95);border:1px solid rgba(34,211,238,0.8);color:#A5F3FC;font-size:10px;font-weight:600;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.75);">${badgeLabel}</div>
      </div>`,
    });

    L.marker([hit.lat, hit.lng], {
      icon: snapIcon,
      interactive: false,
      zIndexOffset: 995,
    }).addTo(group);
  }, [snapPreview, mode, draftVertices]);

  const draftAreaSqM = geodesicPolygonAreaSqMeters(draftVertices);
  const draftPerimM = geodesicPolygonPerimeterMeters(draftVertices);
  const draftAreaMetrics = formatAreaMetrics(draftAreaSqM);
  const displayTracePath =
    resolvedTracePoints && resolvedTracePoints.length >= 2 ? resolvedTracePoints : tracePoints;
  const traceDistanceM = trackDistanceMeters(displayTracePath);
  const displayLinePath =
    lineRoadSnap && resolvedLinePoints.length >= 2 ? resolvedLinePoints : lineDraftPoints;
  const cutTargetPoly = cutTargetPolygonId
    ? polygons.find((p) => p.id === cutTargetPolygonId) || null
    : null;
  const joinPreviewAreaSqM = geodesicPolygonAreaSqMeters(joinPreviewVertices);

  const cursorClass =
    mode === 'add_waypoint' ||
    mode === 'draw_polygon' ||
    mode === 'draw_line' ||
    mode === 'trace_route' ||
    mode === 'pick_georef_map' ||
    mode === 'pick_nav_from' ||
    mode === 'pick_nav_to' ||
    mode === 'draw' ||
    (mode === 'cut_polygon' && Boolean(cutTargetPolygonId))
      ? 'cursor-crosshair'
      : 'cursor-grab';

  return (
    <div
      ref={fullscreenContainerRef}
      className={`flex flex-col flex-1 w-full h-full ${
        compact ? 'min-h-[190px]' : 'min-h-[260px]'
      } bg-[#07090E] overflow-hidden select-none`}
    >
      {/* Band 1: Docked Top Map Controls (Outside Base Map Canvas) */}
      <div ref={topBarRef} className="shrink-0 bg-[#0B0E17] border-b border-slate-800 relative z-[480]">
        {/* Row 1: Search, Basemap, Engine, Layers, Map Nav & Tools Toggle */}
        <div className="px-2 py-1 sm:px-2.5 sm:py-1.5 flex flex-wrap items-center justify-between gap-1.5">
          <div className="order-1 hidden sm:block shrink-0">
            <MapSearchBar
              mode="osm"
              waypoints={waypoints}
              polygons={polygons}
              compact={false}
              onSelectLocalLocation={handleSelectSearchLocation}
            />
          </div>

          <button
            type="button"
            onClick={() => setMobileSearchOpen((v) => !v)}
            title="Search location by name or coordinates"
            className={`order-1 sm:hidden mr-auto inline-flex items-center gap-1 px-1.5 sm:px-2 h-7 rounded border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              mobileSearchOpen || searchedLocation
                ? 'bg-sky-600/25 border-sky-400/60 text-sky-200'
                : 'bg-[#111722] border-slate-700 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <Search className="w-3.5 h-3.5 text-sky-400" />
            <span>Search</span>
          </button>

          <div className="order-2 hidden md:flex items-center gap-0.5 p-0.5 rounded bg-[#111722] border border-slate-800 shrink-0">
            {(Object.keys(MAP_LAYERS) as MapLayerId[]).map((layerId) => (
              <button
                key={layerId}
                type="button"
                onClick={() => onChangeLayer(layerId)}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeLayer === layerId
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {LAYER_ICONS[layerId]}
                <span>{MAP_LAYERS[layerId].shortName}</span>
              </button>
            ))}
          </div>

          {activeLayer === 'satellite' && (
            <>
              <div
                className="order-2 inline-flex items-center gap-0.5 p-0.5 rounded bg-[#111722] border border-slate-800 shrink-0"
                title="Switch unrestricted satellite imagery source (no API key or quota limit)"
              >
                {(['esri', 'esri_clarity', 'eox_s2'] as SatelliteBaseSourceId[]).map((srcId) => {
                  const isActive =
                    satelliteSource === srcId &&
                    (!activeWaybackRelease || activeWaybackRelease.isLatest);
                  return (
                    <button
                      key={srcId}
                      type="button"
                      onClick={() => {
                        setSatelliteSource(srcId);
                        if (waybackReleases.length > 0) {
                          setWaybackPlaying(false);
                          setWaybackIndex(waybackReleases.length - 1);
                        }
                      }}
                      title={SATELLITE_BASE_SOURCES[srcId].name}
                      className={`px-1.5 py-1 text-[10px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      {SATELLITE_BASE_SOURCES[srcId].shortName}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  const nextHybrid = !(
                    effectiveLayerVisibility.liveRoads && effectiveLayerVisibility.liveLocations
                  );
                  handleLayerVisibilityChange({
                    ...effectiveLayerVisibility,
                    liveRoads: nextHybrid,
                    liveLocations: nextHybrid,
                  });
                }}
                title="Toggle Hybrid Roads & Place Labels overlay"
                className={`order-2 inline-flex items-center gap-1 px-2 h-7 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  effectiveLayerVisibility.liveRoads && effectiveLayerVisibility.liveLocations
                    ? 'bg-sky-600 border-sky-400 text-white'
                    : 'bg-[#111722] border-slate-700 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>Hybrid</span>
              </button>

              <button
                type="button"
                onClick={() => setEarthRelief((v) => !v)}
                title="Toggle Earth 3D Terrain Hillshade relief over satellite imagery"
                className={`order-2 inline-flex items-center gap-1 px-2 h-7 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  earthRelief
                    ? 'bg-amber-600/80 border-amber-400 text-white'
                    : 'bg-[#111722] border-slate-700 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <Mountain className="w-3 h-3" />
                <span>Relief</span>
              </button>

              <button
                type="button"
                onClick={() => setWaybackBarOpen((prev) => !prev)}
                title="Toggle 5-year historical satellite imagery bar"
                className={`order-2 inline-flex items-center gap-1 px-2 h-7 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeWaybackRelease && !activeWaybackRelease.isLatest
                    ? 'bg-amber-500/20 border-amber-400/70 text-amber-200 hover:bg-amber-500/30'
                    : waybackBarOpen
                      ? 'bg-sky-600/25 border-sky-400/60 text-sky-200 hover:bg-sky-600/35'
                      : 'bg-[#111722] border-slate-700 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <History className="w-3.5 h-3.5 text-amber-400" />
                <span className="font-mono-tabular">
                  {activeWaybackRelease && !activeWaybackRelease.isLatest
                    ? activeWaybackRelease.date.slice(0, 4)
                    : '5Y Period'}
                </span>
              </button>
            </>
          )}

          {canUseGoogleMaps && onSwitchToGoogleMaps && (
            <button
              type="button"
              onClick={onSwitchToGoogleMaps}
              title="Switch to Google Map View (requires active Google Maps API key, billing & authorized origin)"
              className="order-3 hidden sm:inline-flex items-center gap-1 px-2 h-7 rounded bg-emerald-600/20 border border-emerald-500/40 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer text-emerald-300 hover:bg-emerald-600/35"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Google</span>
            </button>
          )}

          <div className="order-4 shrink-0 sm:ml-auto">
            <MapLayersPopover
              engine="osm"
              activeLayer={activeLayer}
              onChangeLayer={onChangeLayer}
              layerVisibility={effectiveLayerVisibility}
              onChangeLayerVisibility={handleLayerVisibilityChange}
              liveBlendLayer={effectiveLiveBlendLayer}
              liveBlendOpacity={effectiveLiveBlendOpacity}
              onChangeLiveBlendLayer={handleLiveBlendLayerChange}
              onChangeLiveBlendOpacity={handleLiveBlendOpacityChange}
              livePoiCount={livePois.length}
              livePoiLoading={livePoiLoading}
              zoomLevel={zoomLevel}
              counts={{
                waypoints: waypoints.length,
                polygons: polygons.length,
                visiblePolygons: polygons.filter((p) => p.visible !== false).length,
                tracks: tracks.length,
                visibleTracks: tracks.filter((t) => t.visible !== false).length,
                drawings: mapDrawings.length,
                imageOverlays: imageOverlays.length,
                visibleImageOverlays: imageOverlays.filter((o) => o.visible).length,
                hasSpatialOverlay: Boolean(spatialOverlay),
                spatialTitle: spatialOverlay?.title,
              }}
              hasGpsFix={telemetry.latitude !== null && telemetry.longitude !== null}
              onOpenLayerPanel={onOpenLayerPanel}
              onSwitchEngine={canUseGoogleMaps ? onSwitchToGoogleMaps : undefined}
              compact={true}
              align="right"
            />
          </div>

          <div className="order-7 sm:order-5 w-full sm:w-auto flex items-center justify-between sm:justify-end gap-1 pt-1 sm:pt-0 border-t border-slate-800/70 sm:border-t-0 shrink-0">
            <div className="flex items-center gap-1">
              <div className="flex items-center rounded bg-[#111722] border border-slate-700 overflow-hidden shrink-0">
                <button
                  type="button"
                  onClick={handleZoomIn}
                  title="Zoom In"
                  className="w-7 h-7 flex items-center justify-center text-slate-200 hover:bg-slate-800 border-r border-slate-700 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleZoomOut}
                  title="Zoom Out"
                  className="w-7 h-7 flex items-center justify-center text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
              </div>

              {(onUndoDrawing || onRedoDrawing) && (
                <div className="flex items-center rounded bg-[#111722] border border-slate-700 overflow-hidden shrink-0">
                  <button
                    type="button"
                    onClick={() => onUndoDrawing?.()}
                    disabled={!canUndoDrawing}
                    title="Undo (Ctrl+Z)"
                    className="w-7 h-7 flex items-center justify-center text-sky-400 hover:bg-slate-800 disabled:text-slate-600 disabled:opacity-45 disabled:cursor-not-allowed border-r border-slate-700 transition-colors cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRedoDrawing?.()}
                    disabled={!canRedoDrawing}
                    title="Redo (Ctrl+Y)"
                    className="w-7 h-7 flex items-center justify-center text-sky-400 hover:bg-slate-800 disabled:text-slate-600 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleCompassNorth}
                title="Compass / North Reference"
                className="w-7 h-7 rounded bg-[#111722] border border-slate-700 flex items-center justify-center text-amber-400 hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              >
                <Compass
                  className="w-3.5 h-3.5 transition-transform"
                  style={{
                    transform: `rotate(${-(telemetry.heading ?? telemetry.compassHeading ?? 0)}deg)`,
                  }}
                />
              </button>

              <button
                type="button"
                onClick={handleCenterOnGps}
                disabled={telemetry.latitude === null || telemetry.longitude === null}
                title="Center on Current GPS Location"
                className="w-7 h-7 rounded bg-[#111722] border border-slate-700 flex items-center justify-center text-sky-400 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
              >
                <LocateFixed className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Map'}
                className="w-7 h-7 rounded bg-[#111722] border border-slate-700 flex items-center justify-center text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>

              <div ref={legendRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setShowLegend((v) => !v)}
                  aria-expanded={showLegend}
                  title="Map Symbology Legend"
                  className={`w-7 h-7 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                    showLegend
                      ? 'bg-sky-600 border-sky-400 text-white'
                      : 'bg-[#111722] border-slate-700 text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  <Info className="w-3.5 h-3.5" />
                </button>

                {showLegend && (
                  <LiveMapLegendPopover
                    onClose={() => setShowLegend(false)}
                    telemetry={telemetry}
                    layerVisibility={effectiveLayerVisibility}
                    waypoints={waypoints}
                    polygons={polygons}
                    tracks={tracks}
                    mapDrawings={mapDrawings}
                    imageOverlays={imageOverlays}
                    spatialOverlay={spatialOverlay}
                    waypointSymbologyRule={waypointSymbologyRule}
                    polygonSymbologyRule={polygonSymbologyRule}
                    trackSymbologyRule={trackSymbologyRule}
                    centerCoords={centerCoords}
                    zoomLevel={zoomLevel}
                    onOpenSymbology={onOpenSymbology}
                  />
                )}
              </div>
            </div>

            {canUseGoogleMaps && onSwitchToGoogleMaps && (
              <button
                type="button"
                onClick={onSwitchToGoogleMaps}
                title="Switch back to Google Maps"
                className="sm:hidden inline-flex items-center gap-1 px-2 h-7 rounded bg-emerald-600/20 border border-emerald-500/40 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer text-emerald-300 hover:bg-emerald-600/35"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Google</span>
              </button>
            )}
          </div>

          {onOpenTravelNav && (
            <button
              type="button"
              onClick={onOpenTravelNav}
              title="Travel Navigation Help (From/To + Voice Support + Travel Route Line SHP)"
              className={`order-5 sm:order-6 inline-flex items-center gap-1 px-1.5 sm:px-2 h-7 rounded border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                travelRoute
                  ? 'bg-sky-600 border-sky-400 text-white'
                  : 'bg-[#111722] border-slate-700 text-sky-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>Nav</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowActionTools((v) => !v)}
            aria-expanded={showActionTools}
            title={showActionTools ? 'Collapse Survey & GIS tools bar' : 'Expand Survey & GIS tools bar'}
            className={`order-6 sm:order-7 inline-flex items-center gap-1 px-1.5 sm:px-2 h-7 rounded border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              showActionTools || mode !== 'navigate'
                ? 'bg-sky-600/20 border-sky-500/60 text-sky-200 hover:bg-sky-600/30'
                : 'bg-[#111722] border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Wrench className="w-3 h-3" />
            <span>
              {mode === 'add_waypoint'
                ? 'WP'
                : mode === 'draw_polygon'
                  ? 'Poly'
                  : mode === 'draw_line'
                    ? 'Line'
                    : mode === 'trace_route'
                      ? 'Trace'
                      : mode === 'draw'
                        ? 'Draw'
                        : mode === 'cut_polygon'
                          ? 'Cut'
                          : mode === 'join_polygons'
                            ? 'Join'
                            : 'Tools'}
            </span>
            <ChevronDown
              className={`w-3 h-3 transition-transform ${showActionTools ? 'rotate-180' : ''}`}
            />
          </button>
        </div>

        {/* Mobile Quick Basemap Bar (visible < md so Road/Satellite/Terrain/Topo are never hidden under Layers) */}
        <div className="md:hidden px-2 py-1 bg-[#0B0E17] border-t border-slate-800/70">
          <div className="w-full grid grid-cols-4 gap-0.5 p-0.5 rounded bg-[#111722] border border-slate-800 min-w-0">
            {(Object.keys(MAP_LAYERS) as MapLayerId[]).map((layerId) => {
              const active = activeLayer === layerId;
              return (
                <button
                  key={layerId}
                  type="button"
                  onClick={() => onChangeLayer(layerId)}
                  aria-pressed={active}
                  className={`inline-flex items-center justify-center gap-1 px-1 py-1 text-[10px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {LAYER_ICONS[layerId]}
                  <span className="truncate">
                    {layerId === 'street' ? 'Road' : MAP_LAYERS[layerId].shortName}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Mobile Full-Width Search Sub-Row */}
        {mobileSearchOpen && (
          <div className="sm:hidden px-2 py-1.5 bg-[#0E131D] border-t border-slate-800">
            <MapSearchBar
              mode="osm"
              waypoints={waypoints}
              polygons={polygons}
              compact={false}
              fullWidth={true}
              autoFocusInput={true}
              onCloseMobile={() => setMobileSearchOpen(false)}
              onSelectLocalLocation={handleSelectSearchLocation}
            />
          </div>
        )}

        {onQuickImportImage && (
          <input
            ref={quickImageInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onQuickImportImage(file);
            }}
            className="hidden"
          />
        )}

        {/* Row 2: Collapsible Auto-Hiding Survey & GIS Action Tools Strip */}
        {showActionTools && (
          <div className="flex items-center gap-1 px-2 py-1 bg-[#0E131D] border-t border-slate-800/80 overflow-x-auto">
            <button
              type="button"
              onClick={() => {
                onChangeMode('navigate');
                setShowActionTools(false);
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'navigate'
                  ? 'bg-slate-700 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>Pan</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeMode(mode === 'add_waypoint' ? 'navigate' : 'add_waypoint');
                setShowActionTools(false);
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'add_waypoint'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>+ Waypoint</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeMode(mode === 'trace_route' ? 'navigate' : 'trace_route');
                setShowActionTools(false);
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'trace_route'
                  ? 'bg-sky-600 text-white font-semibold'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <PencilLine className="w-3.5 h-3.5" />
              <span>Trace</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeMode(mode === 'draw_line' ? 'navigate' : 'draw_line');
                setShowActionTools(false);
              }}
              title="Draw Line feature to measure Roads, Rivers, Canals, Trails"
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'draw_line'
                  ? 'bg-cyan-600 text-white font-semibold'
                  : 'text-cyan-300 hover:bg-slate-800'
              }`}
            >
              <Spline className="w-3.5 h-3.5" />
              <span>Line</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeMode(mode === 'draw_polygon' ? 'navigate' : 'draw_polygon');
                setShowActionTools(false);
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'draw_polygon'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Pentagon className="w-3.5 h-3.5" />
              <span>Polygon</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeMode(mode === 'draw' ? 'navigate' : 'draw');
                setShowActionTools(false);
              }}
              title="Freehand sketch, line, arrow, box, circle, and area drawing on map"
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'draw'
                  ? 'bg-amber-400 text-slate-950 font-semibold'
                  : 'text-amber-300 hover:bg-slate-800'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>Draw</span>
              {mapDrawings.length > 0 && (
                <span className="ml-0.5 px-1 rounded bg-black/25 text-[9px] font-mono-tabular">
                  {mapDrawings.length}
                </span>
              )}
            </button>
            <button
              type="button"
              disabled={polygons.length === 0}
              onClick={() => {
                if (mode === 'cut_polygon') onCancelCutPolygon?.();
                else onStartCutPolygon?.();
                setShowActionTools(false);
              }}
              title="Cut / split a polygon with a line"
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                mode === 'cut_polygon'
                  ? 'bg-rose-600 text-white font-semibold'
                  : 'text-rose-300 hover:bg-slate-800'
              }`}
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Cut</span>
            </button>
            <button
              type="button"
              disabled={polygons.length < 2}
              onClick={() => {
                if (mode === 'join_polygons') onCancelJoinPolygons?.();
                else onStartJoinPolygons?.();
                setShowActionTools(false);
              }}
              title="Join / merge two or more polygons"
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                mode === 'join_polygons'
                  ? 'bg-sky-600 text-white font-semibold'
                  : 'text-sky-300 hover:bg-slate-800'
              }`}
            >
              <Combine className="w-3.5 h-3.5" />
              <span>Join</span>
            </button>

            <div className="w-px h-4 bg-slate-700/80 mx-0.5 shrink-0" />

            {(onOpenImageOverlays || onQuickImportImage) && (
              <button
                type="button"
                onClick={() => {
                  setShowActionTools(false);
                  if (onOpenImageOverlays) {
                    onOpenImageOverlays();
                  } else {
                    quickImageInputRef.current?.click();
                  }
                }}
                title="Import, georeference & manage Image Map Overlays"
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  imageOverlays.length > 0
                    ? 'bg-sky-600/20 text-sky-200 hover:bg-sky-600/35'
                    : 'text-sky-300 hover:bg-sky-600/25'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Image Map Overlays</span>
                {imageOverlays.length > 0 && (
                  <span className="ml-0.5 px-1 rounded bg-black/25 text-[9px] font-mono-tabular">
                    {imageOverlays.length}
                  </span>
                )}
              </button>
            )}
            {onOpenArcGisImport && (
              <button
                type="button"
                onClick={() => {
                  setShowActionTools(false);
                  onOpenArcGisImport();
                }}
                title="Import ArcGIS Shapefile (.shp, .zip) or ArcGIS Online layer"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer text-purple-300 hover:bg-purple-600/25"
              >
                <FileArchive className="w-3.5 h-3.5" />
                <span>Import SHP</span>
              </button>
            )}
            {onOpenSpatialAnalyst && (
              <button
                type="button"
                onClick={() => {
                  setShowActionTools(false);
                  onOpenSpatialAnalyst();
                }}
                title="Run Spatial Analyst (IDW, Ordinary Kriging, Kernel Density)"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer text-emerald-300 hover:bg-emerald-600/25"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Spatial</span>
              </button>
            )}
            {onOpenMapLayout && (
              <button
                type="button"
                onClick={() => {
                  setShowActionTools(false);
                  onOpenMapLayout();
                }}
                title="Open Final Map Layout View (Title, Scale, Legend, PDF/JPEG/SVG)"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer text-sky-300 hover:bg-sky-600/25"
              >
                <LayoutTemplate className="w-3.5 h-3.5" />
                <span>Layout</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Band 2: Completely Unobstructed Base Map Canvas */}
      <div
        ref={mapWrapperRef}
        data-map-cursor={cursorClass === 'cursor-crosshair' ? 'crosshair' : 'grab'}
        className="relative flex-1 min-h-0 w-full bg-[#07090E] overflow-hidden"
      >
        <div ref={containerRef} className="absolute inset-0 w-full h-full" />

        {/* Center Aiming Crosshair Reticle during Waypoint / Trace / Line / Polygon / Cut / GCP digitizing */}
        {(mode === 'add_waypoint' ||
          mode === 'trace_route' ||
          mode === 'draw_line' ||
          mode === 'draw_polygon' ||
          (mode === 'cut_polygon' && Boolean(cutTargetPolygonId)) ||
          mode === 'pick_georef_map' ||
          mode === 'pick_nav_from' ||
          mode === 'pick_nav_to') && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[440] flex items-center justify-center"
          >
            <div className="relative w-7 h-7 flex items-center justify-center">
              <span
                className={`absolute w-7 h-[1.5px] ${
                  mode === 'add_waypoint' || mode === 'cut_polygon'
                    ? 'bg-rose-400/80'
                    : mode === 'draw_line'
                      ? 'bg-cyan-400/80'
                      : mode === 'trace_route' || mode === 'pick_georef_map'
                        ? 'bg-sky-400/80'
                        : 'bg-yellow-300/80'
                }`}
              />
              <span
                className={`absolute h-7 w-[1.5px] ${
                  mode === 'add_waypoint' || mode === 'cut_polygon'
                    ? 'bg-rose-400/80'
                    : mode === 'draw_line'
                      ? 'bg-cyan-400/80'
                      : mode === 'trace_route' || mode === 'pick_georef_map'
                        ? 'bg-sky-400/80'
                        : 'bg-yellow-300/80'
                }`}
              />
              <span
                className={`w-2 h-2 rounded-full border ${
                  mode === 'add_waypoint' || mode === 'cut_polygon'
                    ? 'border-rose-300 bg-rose-500/40'
                    : mode === 'draw_line'
                      ? 'border-cyan-300 bg-cyan-500/40'
                      : mode === 'trace_route' || mode === 'pick_georef_map'
                        ? 'border-sky-300 bg-sky-500/40'
                        : 'border-yellow-200 bg-yellow-400/40'
                }`}
              />
            </div>
          </div>
        )}

        <MapDrawOverlay
          active={mode === 'draw'}
          compact={compact}
          showToolbar={false}
          onLiveMetricChange={setDrawLiveMetric}
          drawTool={drawTool}
          drawColor={drawColor}
          drawWeight={drawWeight}
          drawSubMode={drawSubMode}
          drawingsCount={mapDrawings.length}
          savingToSurvey={savingDrawings}
          onChangeTool={setDrawTool}
          onChangeColor={setDrawColor}
          onChangeWeight={setDrawWeight}
          onChangeSubMode={setDrawSubMode}
          pixelToLatLng={pixelToLatLng}
          onAddDrawing={(stroke) => onAddDrawing?.(stroke)}
          onUndoDrawing={() => onUndoDrawing?.()}
          onRedoDrawing={onRedoDrawing}
          canUndoDrawing={canUndoDrawing}
          canRedoDrawing={canRedoDrawing}
          onClearDrawings={() => onClearDrawings?.()}
          onSaveDrawingsToSurvey={
            onSaveDrawingsToSurvey
              ? async () => {
                  setSavingDrawings(true);
                  try {
                    await onSaveDrawingsToSurvey();
                  } finally {
                    setSavingDrawings(false);
                  }
                }
              : undefined
          }
          onClosePathsToPolygons={
            onCloseDrawingsToPolygons
              ? async () => {
                  setSavingDrawings(true);
                  try {
                    await onCloseDrawingsToPolygons();
                  } finally {
                    setSavingDrawings(false);
                  }
                }
              : undefined
          }
          onExitDrawMode={() => onChangeMode('navigate')}
        />
      </div>

      {/* Band 3: Docked Bottom Mode Workspace & Telemetry Strip (Outside Base Map Canvas) */}
      <div className="shrink-0 bg-[#0B0E17] border-t border-slate-800 relative z-[470] max-h-[42dvh] overflow-y-auto overflow-x-hidden">
        {mode === 'draw' && (
          <MapDrawToolbar
            compact={compact}
            docked={true}
            drawTool={drawTool}
            drawColor={drawColor}
            drawWeight={drawWeight}
            drawSubMode={drawSubMode}
            drawingsCount={mapDrawings.length}
            savingToSurvey={savingDrawings}
            liveMetricLabel={drawLiveMetric}
            onChangeTool={setDrawTool}
            onChangeColor={setDrawColor}
            onChangeWeight={setDrawWeight}
            onChangeSubMode={setDrawSubMode}
            onUndoDrawing={() => onUndoDrawing?.()}
            onRedoDrawing={onRedoDrawing}
            canUndoDrawing={canUndoDrawing}
            canRedoDrawing={canRedoDrawing}
            onClearDrawings={() => onClearDrawings?.()}
            onSaveDrawingsToSurvey={
              onSaveDrawingsToSurvey
                ? async () => {
                    setSavingDrawings(true);
                    try {
                      await onSaveDrawingsToSurvey();
                    } finally {
                      setSavingDrawings(false);
                    }
                  }
                : undefined
            }
            onClosePathsToPolygons={
              onCloseDrawingsToPolygons
                ? async () => {
                    setSavingDrawings(true);
                    try {
                      await onCloseDrawingsToPolygons();
                    } finally {
                      setSavingDrawings(false);
                    }
                  }
                : undefined
            }
            onExitDrawMode={() => onChangeMode('navigate')}
          />
        )}

        {mode === 'trace_route' && (
          <div
            className={`w-full bg-[#0B0E17] border-t-2 border-sky-400/70 ${
              compact ? 'px-2.5 py-1.5' : 'px-3 py-2'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-sky-300">
                  <span>
                    Road Trace · {tracePoints.length} Anchors
                    {roadSnapEnabled && displayTracePath.length > tracePoints.length
                      ? ` (${displayTracePath.length} curve pts)`
                      : ''}
                  </span>
                  {isRoutingTrace && <Loader2 className="w-3 h-3 animate-spin text-emerald-400" />}
                </div>
                <div className="text-[10px] sm:text-[11px] font-mono-tabular text-slate-300 mt-0.5">
                  {displayTracePath.length < 2
                    ? 'Tap map roads or Drop at Crosshair to trace curves'
                    : `Total Distance: ${formatDistance(traceDistanceM)}`}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto min-w-0">
                {onToggleRoadSnap && (
                  <button
                    type="button"
                    onClick={() => onToggleRoadSnap(!roadSnapEnabled)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] sm:text-[11px] font-semibold transition-colors cursor-pointer ${
                      roadSnapEnabled
                        ? 'bg-emerald-600/25 border-emerald-500/70 text-emerald-300'
                        : 'bg-slate-800 border-slate-700 text-slate-300'
                    }`}
                    title="Follow road network curves vs straight lines"
                  >
                    <RouteIcon className="w-3 h-3" />
                    <span>{roadSnapEnabled ? 'Road Snap' : 'Straight'}</span>
                  </button>
                )}

                {roadSnapEnabled && onChangeRoadTravelMode && (
                  <div className="flex items-center rounded bg-slate-900 border border-slate-700 overflow-hidden text-[10px]">
                    {(['DRIVING', 'WALKING', 'BICYCLING'] as RoadTravelMode[]).map((tm) => (
                      <button
                        key={tm}
                        type="button"
                        onClick={() => onChangeRoadTravelMode(tm)}
                        className={`px-1.5 py-1 cursor-pointer ${
                          roadTravelMode === tm
                            ? 'bg-sky-600 text-white font-semibold'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {tm === 'DRIVING' ? 'Drive' : tm === 'WALKING' ? 'Walk' : 'Bike'}
                      </button>
                    ))}
                  </div>
                )}

                {displayTracePath.length >= 2 && (onPlayGpsAlongTrace || onStopGpsSim) && (
                  <button
                    type="button"
                    onClick={() => (isPlayingGpsSim ? onStopGpsSim?.() : onPlayGpsAlongTrace?.())}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                      isPlayingGpsSim
                        ? 'bg-rose-600 hover:bg-rose-500 text-white'
                        : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    }`}
                    title="Move & record GPS location along all road curves"
                  >
                    {isPlayingGpsSim ? (
                      <>
                        <Square className="w-3 h-3" />
                        <span>Stop GPS</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3" />
                        <span>Move GPS</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleDropAtCenter}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-600/25 border border-sky-500/60 hover:bg-sky-600/40 text-[11px] font-medium text-sky-200 transition-colors cursor-pointer"
                  title="Add trace node at center crosshair"
                >
                  <Crosshair className="w-3 h-3" />
                  <span>Drop</span>
                </button>
                <button
                  type="button"
                  onClick={onUndoTracePoint}
                  disabled={tracePoints.length === 0}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 transition-colors cursor-pointer"
                >
                  <Undo2 className="w-3 h-3" />
                  <span>Undo</span>
                </button>
                {onRedoTracePoint && (
                  <button
                    type="button"
                    onClick={onRedoTracePoint}
                    disabled={!canRedoTracePoint}
                    title="Redo Anchor"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 transition-colors cursor-pointer"
                  >
                    <Redo2 className="w-3 h-3" />
                    <span>Redo</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onCancelTrace}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-rose-900/60 text-[11px] text-slate-200 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Cancel</span>
                </button>

                <div className="flex items-center gap-1.5 w-full sm:w-auto">
                  {onCloseTraceToPolygon && (
                    <button
                      type="button"
                      onClick={onCloseTraceToPolygon}
                      disabled={displayTracePath.length < 3 || isRoutingTrace}
                      title="Close traced path directly into a Survey Polygon"
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:py-1 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[11px] font-semibold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Pentagon className="w-3 h-3 shrink-0" />
                      <span>Close - Polygon</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onFinishTrace}
                    disabled={tracePoints.length < 2 || isRoutingTrace}
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[11px] font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Check className="w-3 h-3 shrink-0" />
                    <span>Save Track</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {mode === 'draw_polygon' && (
          <div
            className={`w-full bg-[#0B0E17] border-t-2 border-yellow-400/70 ${
              compact ? 'px-2.5 py-1.5' : 'px-3 py-2'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] sm:text-xs font-semibold text-yellow-300">
                    Polygon Digitizer · {draftVertices.length} Vertices
                  </span>
                  {snapPreview?.hit && (
                    <span className="text-[10px] font-semibold text-cyan-300">
                      · {snapPreview.hit.kind === 'vertex' ? 'Corner' : 'Border'} Snap:{' '}
                      {snapPreview.hit.polygonName}
                      {snapPreview.tracedVertices.length > 1
                        ? ` (+${snapPreview.tracedVertices.length - 1} border pts)`
                        : ''}
                    </span>
                  )}
                </div>
                <div className="text-[10px] sm:text-[11px] font-mono-tabular text-slate-300 mt-0.5">
                  {draftVertices.length < 3
                    ? polyBorderSnapEnabled
                      ? 'Tap map or Drop at Crosshair · Common-border auto-snap active'
                      : 'Tap map or Drop at Crosshair (min 3 vertices)'
                    : `${draftAreaMetrics.sqMeters.toFixed(1)} m² · ${draftAreaMetrics.hectares.toFixed(
                        3
                      )} ha · ${draftAreaMetrics.acres.toFixed(3)} ac · Perim ${formatDistance(
                        draftPerimM
                      )}`}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto min-w-0">
                {onTogglePolyBorderSnap && (
                  <button
                    type="button"
                    onClick={() => onTogglePolyBorderSnap(!polyBorderSnapEnabled)}
                    title="Auto-snap and trace common borders of adjacent polygons"
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                      polyBorderSnapEnabled
                        ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200 hover:bg-cyan-500/30'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Magnet className="w-3 h-3" />
                    <span>Auto Snap: {polyBorderSnapEnabled ? 'ON' : 'OFF'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDropAtCenter}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/20 border border-amber-400/60 hover:bg-amber-500/35 text-[11px] font-medium text-amber-200 transition-colors cursor-pointer"
                  title="Add polygon vertex at center crosshair"
                >
                  <Crosshair className="w-3 h-3" />
                  <span>Drop</span>
                </button>
                <button
                  type="button"
                  onClick={onUndoDraftVertex}
                  disabled={draftVertices.length === 0}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 transition-colors cursor-pointer"
                >
                  <Undo2 className="w-3 h-3" />
                  <span>Undo</span>
                </button>
                {onRedoDraftVertex && (
                  <button
                    type="button"
                    onClick={onRedoDraftVertex}
                    disabled={!canRedoDraftVertex}
                    title="Redo Vertex"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 transition-colors cursor-pointer"
                  >
                    <Redo2 className="w-3 h-3" />
                    <span>Redo</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onCancelDraftPolygon}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-rose-900/60 text-[11px] text-slate-200 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Cancel</span>
                </button>
                <button
                  type="button"
                  onClick={onFinishDraftPolygon}
                  disabled={draftVertices.length < 3}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[11px] font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Pentagon className="w-3 h-3 shrink-0" />
                  <span>Close - Polygon</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {mode === 'draw_line' && (
          <LineDigitizerBar
            compact={compact}
            lineCategory={lineCategory}
            lineColor={lineColor}
            lineStyle={lineStyle}
            lineName={lineName}
            lineRoadSnap={lineRoadSnap}
            canUseRoadSnap={true}
            isRouting={isRoutingLine}
            anchorPoints={lineDraftPoints}
            displayPoints={displayLinePath}
            canRedo={canRedoLinePoint}
            colorBarOpen={directLineColorBarOpen}
            onToggleColorBar={onToggleDirectLineColorBar}
            onChangeCategory={(cat) => onChangeLineCategory?.(cat)}
            onChangeColor={(c) => onChangeLineColor?.(c)}
            onChangeLineStyle={(s) => onChangeLineStyle?.(s)}
            onChangeName={(n) => onChangeLineName?.(n)}
            onToggleRoadSnap={(v) => onToggleLineRoadSnap?.(v)}
            onDropAtCenter={handleDropAtCenter}
            onUndo={() => onUndoLinePoint?.()}
            onRedo={onRedoLinePoint}
            onCancel={() => onCancelDrawLine?.()}
            onFinish={() => onFinishDrawLine?.()}
            onCloseToPolygon={onCloseLineToPolygon}
          />
        )}

        {mode === 'edit_line' && editingLineId && (
          <div className="w-full bg-[#0B0E17] border-t-2 border-cyan-400/70 px-3 py-1.5 sm:py-2 flex items-center justify-between gap-3">
            <div className="text-[11px] sm:text-xs text-slate-200">
              <span className="font-semibold text-cyan-300">Editing Line Vertices:</span> Drag
              L-pins to adjust bends, tap <span className="text-cyan-300 font-bold">+</span> to
              insert vertex, tap L-pin to remove.
            </div>
            <button
              type="button"
              onClick={() => onToggleEditLine?.(null)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-[11px] sm:text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Done</span>
            </button>
          </div>
        )}

        {mode === 'edit_polygon' && editingPolygonId && (
          <div className="w-full bg-[#0B0E17] border-t-2 border-sky-400/70 px-3 py-1.5 sm:py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] sm:text-xs text-slate-200 min-w-0">
              <span className="font-semibold text-sky-300">Editing Vertices:</span> Drag V-pins to
              move, tap <span className="text-sky-300 font-bold">+</span> to insert, tap V-pin to
              delete.
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onTogglePolyBorderSnap && (
                <button
                  type="button"
                  onClick={() => onTogglePolyBorderSnap(!polyBorderSnapEnabled)}
                  title="Auto-snap moved or inserted vertices onto adjacent polygon borders"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                    polyBorderSnapEnabled
                      ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200 hover:bg-cyan-500/30'
                      : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Magnet className="w-3 h-3" />
                  <span>Auto Snap: {polyBorderSnapEnabled ? 'ON' : 'OFF'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onFinishEditingPolygon}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-[11px] sm:text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Done</span>
              </button>
            </div>
          </div>
        )}

        {mode === 'cut_polygon' && (
          <div
            className={`w-full bg-[#0B0E17] border-t-2 border-rose-500/70 ${
              compact ? 'px-2.5 py-1.5' : 'px-3 py-2'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] sm:text-xs font-semibold text-rose-300 truncate">
                  {cutTargetPoly
                    ? `Cut "${cutTargetPoly.name}" · ${cutLinePoints.length} Points`
                    : 'Cut Polygon · Select Target'}
                </div>
                <div className="text-[10px] sm:text-[11px] font-mono-tabular text-slate-300 mt-0.5">
                  {!cutTargetPoly
                    ? 'Tap any polygon on the map to select it for cutting'
                    : cutPreviewPieces.length >= 2
                      ? `Ready: Splits into ${cutPreviewPieces.length} pieces`
                      : cutLinePoints.length >= 2 && cutPreviewError
                        ? cutPreviewError
                        : 'Tap across the polygon or Drop at Crosshair (2+ points)'}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto min-w-0">
                {cutTargetPoly && (
                  <>
                    <button
                      type="button"
                      onClick={handleDropAtCenter}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-500/20 border border-rose-400/60 hover:bg-rose-500/35 text-[11px] font-medium text-rose-200 cursor-pointer"
                    >
                      <Crosshair className="w-3 h-3" />
                      <span>Drop</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onUndoCutPoint?.()}
                      disabled={cutLinePoints.length === 0}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 cursor-pointer"
                    >
                      <Undo2 className="w-3 h-3" />
                      <span>Undo</span>
                    </button>
                    {onRedoCutPoint && (
                      <button
                        type="button"
                        onClick={onRedoCutPoint}
                        disabled={!canRedoCutPoint}
                        title="Redo Cut Point"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 cursor-pointer"
                      >
                        <Redo2 className="w-3 h-3" />
                        <span>Redo</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onClearCutLine?.()}
                      disabled={cutLinePoints.length === 0}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 cursor-pointer"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => onApplyCutPolygon?.()}
                      disabled={cutPreviewPieces.length < 2}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      <Scissors className="w-3 h-3" />
                      <span>Apply Cut</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onCancelCutPolygon?.()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>Cancel</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {mode === 'join_polygons' && (
          <div
            className={`w-full bg-[#0B0E17] border-t-2 border-sky-400/70 ${
              compact ? 'px-2.5 py-1.5' : 'px-3 py-2'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] sm:text-xs font-semibold text-sky-300">
                  Join Polygons · {joinPolygonIds.length} Selected
                </div>
                <div className="text-[10px] sm:text-[11px] font-mono-tabular text-slate-300 mt-0.5">
                  {joinPolygonIds.length < 2
                    ? 'Tap 2 or more polygons on the map to select & merge'
                    : joinPreviewVertices.length >= 3
                      ? `Merged Preview: ${formatCompactArea(joinPreviewAreaSqM)}`
                      : joinPreviewError || 'Cannot merge selected polygons'}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto min-w-0">
                {onChangeJoinBridgeGap && (
                  <button
                    type="button"
                    onClick={() => onChangeJoinBridgeGap(!joinBridgeGap)}
                    className={`px-2 py-1 rounded border text-[10px] sm:text-[11px] font-medium cursor-pointer ${
                      joinBridgeGap
                        ? 'bg-emerald-600/25 border-emerald-500/70 text-emerald-300'
                        : 'bg-slate-800 border-slate-700 text-slate-300'
                    }`}
                    title="Connect separated polygons across closest gap"
                  >
                    Bridge Gap
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onCancelJoinPolygons?.()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>Cancel</span>
                </button>
                <button
                  type="button"
                  onClick={() => onApplyJoinPolygons?.()}
                  disabled={joinPolygonIds.length < 2 || joinPreviewVertices.length < 3}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-[11px] font-semibold text-white cursor-pointer"
                >
                  <Combine className="w-3 h-3" />
                  <span>Join ({joinPolygonIds.length})</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {mode === 'add_waypoint' && (
          <div className="w-full bg-[#0B0E17] border-t-2 border-rose-500/70 px-3 py-1.5 sm:py-2 flex items-center justify-between gap-2.5">
            <span className="text-[11px] sm:text-xs text-rose-200 font-medium">
              Tap map or Drop at Crosshair to place Waypoint
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDropAtCenter}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-[11px] font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                title="Place waypoint at center crosshair"
              >
                <MapPin className="w-3 h-3" />
                <span>Drop Here</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('navigate')}
                className="p-1 rounded hover:bg-slate-800 text-slate-300 cursor-pointer shrink-0"
                title="Exit Add Waypoint Mode"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {mode === 'pick_georef_map' && (
          <div className="w-full bg-[#0B0E17] border-t-2 border-sky-400/80 px-3 py-1.5 sm:py-2 flex items-center justify-between gap-2.5">
            <span className="text-[11px] sm:text-xs text-sky-200 font-medium">
              Tap base map or Drop at Crosshair to set {pickingGcpLabel || 'GCP'} target
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDropAtCenter}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-[11px] font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                title="Set GCP map coordinate at center crosshair"
              >
                <Crosshair className="w-3 h-3" />
                <span>Drop Here</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('navigate')}
                className="p-1 rounded hover:bg-slate-800 text-slate-300 cursor-pointer shrink-0"
                title="Cancel GCP Pick"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {(mode === 'pick_nav_from' || mode === 'pick_nav_to') && (
          <div
            className={`w-full bg-[#0B0E17] border-t-2 ${
              mode === 'pick_nav_from' ? 'border-emerald-500/80' : 'border-rose-500/80'
            } px-3 py-1.5 sm:py-2 flex items-center justify-between gap-2.5`}
          >
            <span className="text-[11px] sm:text-xs text-slate-100 font-medium">
              Tap map or Drop at Crosshair to set Travel{' '}
              <span
                className={
                  mode === 'pick_nav_from' ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'
                }
              >
                {mode === 'pick_nav_from' ? 'From (Origin A)' : 'To (Destination B)'}
              </span>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDropAtCenter}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'pick_nav_from'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-rose-600 hover:bg-rose-500'
                }`}
              >
                <Crosshair className="w-3 h-3" />
                <span>Set Here</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('navigate')}
                className="p-1 rounded hover:bg-slate-800 text-slate-300 cursor-pointer shrink-0"
                title="Cancel Map Point Selection"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {searchedLocation && mode === 'navigate' && (
          <div className="w-full bg-[#0B0E17] border-t-2 border-emerald-500/70 px-3 py-1.5 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] sm:text-xs font-semibold text-emerald-300 truncate">
                {searchedLocation.title}
              </div>
              <div className="text-[10px] font-mono-tabular text-slate-400 truncate">
                {searchedLocation.lat.toFixed(6)}, {searchedLocation.lng.toFixed(6)}
                {searchedLocation.subtitle ? ` · ${searchedLocation.subtitle}` : ''}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleSelectSearchLocation(searchedLocation)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                title="Re-center on searched location"
              >
                <Search className="w-3 h-3" />
                <span className="hidden sm:inline">Zoom</span>
              </button>
              {onSaveSearchAsWaypoint && (
                <button
                  type="button"
                  onClick={() => onSaveSearchAsWaypoint(searchedLocation)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white cursor-pointer"
                  title="Save searched location as Waypoint"
                >
                  <MapPin className="w-3 h-3" />
                  <span>+ Save WP</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setSearchedLocation(null)}
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                title="Clear searched pin"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {spatialOverlay && effectiveLayerVisibility.spatialOverlay && mode === 'navigate' && (
          <SpatialLegendHud
            overlay={spatialOverlay}
            compact={compact}
            docked={true}
            onToggleVisible={onToggleSpatialOverlayVisible}
            onOpenAnalyst={onOpenSpatialAnalyst}
            onClear={onClearSpatialOverlay}
          />
        )}

        {activeLayer === 'satellite' && waybackBarOpen && mode === 'navigate' && (
          <SatelliteHistoryBar
            releases={waybackReleases}
            selectedIndex={waybackIndex}
            loading={waybackLoading}
            isPlaying={waybackPlaying}
            compact={compact}
            onSelectIndex={(idx) => {
              setWaybackPlaying(false);
              setWaybackIndex(idx);
            }}
            onTogglePlay={() => {
              setWaybackPlaying((prev) => {
                if (!prev && waybackIndex >= waybackReleases.length - 1 && waybackReleases.length > 1) {
                  setWaybackIndex(0);
                }
                return !prev;
              });
            }}
            onClose={() => {
              setWaybackPlaying(false);
              setWaybackBarOpen(false);
            }}
          />
        )}

        {(!compact || mode === 'navigate') && (
          <div className="px-2.5 py-1 bg-[#07090E] border-t border-slate-800/80 flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-mono-tabular text-slate-300">
            <div className="flex items-center gap-1.5 min-w-0 truncate">
              <Crosshair className="w-3 h-3 text-sky-400 shrink-0" />
              <span>
                {(cursorCoords ?? centerCoords).lat.toFixed(5)},{' '}
                {(cursorCoords ?? centerCoords).lng.toFixed(5)}
              </span>
              <span className="text-slate-600">·</span>
              <span className="text-sky-400">Z{zoomLevel}</span>
            </div>
            <div className="text-[10px] text-slate-400 truncate">
              {activeLayer === 'satellite' && activeWaybackRelease && !activeWaybackRelease.isLatest
                ? `Satellite · ${activeWaybackRelease.label}`
                : activeLayer === 'satellite'
                  ? `${SATELLITE_BASE_SOURCES[satelliteSource].name}${
                      earthRelief ? ' · Relief' : ''
                    }${
                      effectiveLayerVisibility.liveRoads && effectiveLayerVisibility.liveLocations
                        ? ' + Hybrid'
                        : ''
                    }`
                  : MAP_LAYERS[activeLayer]?.name ?? 'Offline Map'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
