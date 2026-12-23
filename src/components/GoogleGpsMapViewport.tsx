import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  Circle,
  InfoWindow,
  Map as GoogleMap,
  Polygon,
  Polyline,
  type MapMouseEvent,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronDown,
  Combine,
  Compass,
  Copy,
  Crosshair,
  FileArchive,
  Globe,
  HardDrive,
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
  RotateCw,
  Route as RouteIcon,
  Scissors,
  Search,
  Sparkles,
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
  WaypointSymbol,
} from '../types/gis';
import { DEFAULT_MAP_LAYER_VISIBILITY, WAYPOINT_SYMBOLS } from '../types/gis';
import {
  formatAreaMetrics,
  formatCompactArea,
  formatDistance,
  formatDistanceMulti,
  forwardBearing,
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
  bearingToCompass8,
  fetchViewportLiveMapInfo,
  parseDirectCoordinates,
  type BaseMapSosSearcher,
  type LiveMapPoiItem,
  type LivePoiKind,
  type NearestSearchPoint,
  type SearchResultLocation,
} from '../utils/locationSearch';
import {
  shouldAcceptRoadPath,
  type LatLngPoint,
  type RoadSegmentResolver,
  type RoadTravelMode,
} from '../utils/roadRouting';
import { snapPointToPolygons } from '../utils/polygonSnap';
import { selectContourLabelAnchors } from '../utils/spatialAnalysis';
import type { TravelRouteResult } from '../utils/travelNavigation';
import {
  getGooglePolylineStyleProps,
  LINE_STYLE_OPTIONS,
  resolveTrackStyleFromRule,
  resolveWaypointStyleFromRule,
  type LayerSymbologyRule,
  type SymbologyLayerTarget,
  type SymbologyMode,
} from '../utils/layerSymbology';
import {
  bindLongPressProps,
  checkDoubleTap,
  createLongPressTracker,
  createTapTracker,
  DEFAULT_LONG_PRESS_MS,
  getEventClientCoords,
  isTouchLikeEvent,
  LONG_PRESS_CLICK_SUPPRESS_MS,
  LONG_PRESS_MOVE_TOLERANCE_PX,
  shouldSuppressClickAfterLongPress,
  triggerHapticFeedback,
} from '../utils/doubleTap';
import { LineDigitizerBar } from './LineDigitizerBar';
import { LiveMapLegendPopover } from './LiveMapLegendPopover';
import { MapDrawOverlay, MapDrawToolbar, type DrawSubMode } from './MapDrawOverlay';
import { MapLayersPopover } from './MapLayersPopover';
import { MapSearchBar, type RemotePlaceSuggestion } from './MapSearchBar';
import { SpatialLegendHud } from './SpatialLegendHud';
import { WaypointSymbolIcon } from './WaypointSymbolIcon';

const GOOGLE_LIVE_POI_STYLE: Record<LivePoiKind, { bg: string; glyph: string }> = {
  medical: { bg: '#EF4444', glyph: '+' },
  safety: { bg: '#3B82F6', glyph: 'S' },
  fuel: { bg: '#F59E0B', glyph: 'F' },
  education: { bg: '#8B5CF6', glyph: 'E' },
  transit: { bg: '#06B6D4', glyph: 'T' },
  landmark: { bg: '#10B981', glyph: '★' },
  civic: { bg: '#64748B', glyph: 'i' },
};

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

export function getGoogleMapsApiKey(): string {
  const viteVal = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  if (viteVal && !viteVal.startsWith('MY_')) return viteVal.trim();

  const definedVal = typeof __GMP_ENV_KEY__ !== 'undefined' ? __GMP_ENV_KEY__ : '';
  if (definedVal && !definedVal.startsWith('MY_')) return definedVal.trim();

  const globalVal =
    (globalThis as unknown as { GOOGLE_MAPS_API_KEY?: string }).GOOGLE_MAPS_API_KEY || '';
  if (globalVal && !globalVal.startsWith('MY_')) return globalVal.trim();

  return '';
}

interface GoogleGpsMapViewportProps {
  apiKey: string;
  telemetry: GpsTelemetry;
  activeLayer: MapLayerId;
  onChangeLayer: (layer: MapLayerId) => void;
  onSwitchToOfflineMap: () => void;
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
  selectedWaypointId: string | null;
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
  onOpenLayerPanel?: (target: 'waypoints' | 'polygons' | 'tracks' | 'overlays' | 'spatial') => void;
  travelRoute?: TravelRouteResult | null;
  navActiveStepIndex?: number;
  onOpenTravelNav?: () => void;
  onPickNavMapCoord?: (lat: number, lng: number, target?: 'from' | 'to') => void;
  onRegisterBaseMapSosSearch?: (searcher: BaseMapSosSearcher | null) => void;
  initialCenter?: { lat: number; lng: number };
  initialZoom?: number;
  onCameraSync?: (lat: number, lng: number, zoom: number, latSpan?: number) => void;
  onAnalyzePolygon?: (polyId: string) => void;
  quotaExceeded?: boolean;
  onRetryGoogleMaps?: () => void;
  isVisible?: boolean;
  compact?: boolean;
}

const GOOGLE_LAYERS: { id: MapLayerId; label: string; googleType: 'roadmap' | 'hybrid' | 'terrain'; icon: React.ReactNode }[] = [
  { id: 'street', label: 'Road', googleType: 'roadmap', icon: <MapIcon className="w-3.5 h-3.5" /> },
  { id: 'satellite', label: 'Satellite', googleType: 'hybrid', icon: <Globe className="w-3.5 h-3.5" /> },
  { id: 'terrain', label: 'Terrain', googleType: 'terrain', icon: <Mountain className="w-3.5 h-3.5" /> },
];

type GooglePolyMouseEvent = {
  stop?: () => void;
  domEvent?: unknown;
  latLng?: { lat: () => number; lng: () => number } | null;
};

type GoogleMvcAddListener = {
  addListener: (
    eventName: string,
    handler: (ev: GooglePolyMouseEvent) => void
  ) => { remove: () => void };
};

interface InteractivePolygonProps extends React.ComponentProps<typeof Polygon> {
  onDblClick?: (ev: GooglePolyMouseEvent) => void;
  onLongPress?: (ev?: GooglePolyMouseEvent) => void;
}

const InteractivePolygon: React.FC<InteractivePolygonProps> = ({
  onDblClick,
  onLongPress,
  onClick,
  ...props
}) => {
  const map = useMap();
  const [instance, setInstance] = useState<React.ComponentRef<typeof Polygon> | null>(null);
  const onClickRef = useRef(onClick);
  onClickRef.current = onClick;
  const onDblClickRef = useRef(onDblClick);
  onDblClickRef.current = onDblClick;
  const onLongPressRef = useRef(onLongPress);
  onLongPressRef.current = onLongPress;
  const suppressClickUntilRef = useRef<number>(0);

  useEffect(() => {
    if (!instance) return;
    const mvc = instance as unknown as GoogleMvcAddListener;
    let timerId: number | null = null;
    let startCoords: { x: number; y: number } | null = null;

    const cancelTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      startCoords = null;
    };

    const listeners: Array<{ remove: () => void }> = [];

    listeners.push(
      mvc.addListener('dblclick', (ev: GooglePolyMouseEvent) => {
        cancelTimer();
        ev?.stop?.();
        onDblClickRef.current?.(ev);
      })
    );

    listeners.push(
      mvc.addListener('mousedown', (ev: GooglePolyMouseEvent) => {
        if (!onLongPressRef.current) return;
        const dom = ev?.domEvent as { button?: number } | undefined;
        if (dom && typeof dom.button === 'number' && dom.button !== 0 && !isTouchLikeEvent(dom)) {
          return;
        }
        cancelTimer();
        startCoords = getEventClientCoords(ev?.domEvent);
        timerId = window.setTimeout(() => {
          timerId = null;
          startCoords = null;
          suppressClickUntilRef.current = Date.now() + LONG_PRESS_CLICK_SUPPRESS_MS;
          triggerHapticFeedback();
          ev?.stop?.();
          onLongPressRef.current?.(ev);
        }, DEFAULT_LONG_PRESS_MS);
      })
    );

    listeners.push(
      mvc.addListener('mousemove', (ev: GooglePolyMouseEvent) => {
        if (timerId === null || !startCoords) return;
        const coords = getEventClientCoords(ev?.domEvent);
        if (
          coords &&
          Math.hypot(coords.x - startCoords.x, coords.y - startCoords.y) >
            LONG_PRESS_MOVE_TOLERANCE_PX
        ) {
          cancelTimer();
        }
      })
    );

    listeners.push(mvc.addListener('mouseup', cancelTimer));
    listeners.push(mvc.addListener('mouseout', cancelTimer));

    listeners.push(
      mvc.addListener('rightclick', (ev: GooglePolyMouseEvent) => {
        if (isTouchLikeEvent(ev?.domEvent) && onLongPressRef.current) {
          cancelTimer();
          suppressClickUntilRef.current = Date.now() + LONG_PRESS_CLICK_SUPPRESS_MS;
          triggerHapticFeedback();
          ev?.stop?.();
          onLongPressRef.current?.(ev);
        }
      })
    );

    if (map) {
      const mapMvc = map as unknown as GoogleMvcAddListener;
      listeners.push(mapMvc.addListener('dragstart', cancelTimer));
      listeners.push(mapMvc.addListener('zoom_changed', cancelTimer));
    }

    return () => {
      cancelTimer();
      listeners.forEach((l) => l.remove());
    };
  }, [instance, map]);

  const handleWrappedClick = useCallback(
    (ev: Parameters<NonNullable<React.ComponentProps<typeof Polygon>['onClick']>>[0]) => {
      if (Date.now() < suppressClickUntilRef.current) {
        ev?.stop?.();
        return;
      }
      onClickRef.current?.(ev);
    },
    []
  );

  return <Polygon ref={setInstance} {...props} onClick={onClick ? handleWrappedClick : undefined} />;
};

interface InteractivePolylineProps extends React.ComponentProps<typeof Polyline> {
  onDblClick?: (ev: GooglePolyMouseEvent) => void;
  onLongPress?: (ev?: GooglePolyMouseEvent) => void;
}

const InteractivePolyline: React.FC<InteractivePolylineProps> = ({
  onDblClick,
  onLongPress,
  onClick,
  ...props
}) => {
  const map = useMap();
  const [instance, setInstance] = useState<React.ComponentRef<typeof Polyline> | null>(null);
  const onClickRef = useRef(onClick);
  onClickRef.current = onClick;
  const onDblClickRef = useRef(onDblClick);
  onDblClickRef.current = onDblClick;
  const onLongPressRef = useRef(onLongPress);
  onLongPressRef.current = onLongPress;
  const suppressClickUntilRef = useRef<number>(0);

  useEffect(() => {
    if (!instance) return;
    const mvc = instance as unknown as GoogleMvcAddListener;
    let timerId: number | null = null;
    let startCoords: { x: number; y: number } | null = null;

    const cancelTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      startCoords = null;
    };

    const listeners: Array<{ remove: () => void }> = [];

    listeners.push(
      mvc.addListener('dblclick', (ev: GooglePolyMouseEvent) => {
        cancelTimer();
        ev?.stop?.();
        onDblClickRef.current?.(ev);
      })
    );

    listeners.push(
      mvc.addListener('mousedown', (ev: GooglePolyMouseEvent) => {
        if (!onLongPressRef.current) return;
        const dom = ev?.domEvent as { button?: number } | undefined;
        if (dom && typeof dom.button === 'number' && dom.button !== 0 && !isTouchLikeEvent(dom)) {
          return;
        }
        cancelTimer();
        startCoords = getEventClientCoords(ev?.domEvent);
        timerId = window.setTimeout(() => {
          timerId = null;
          startCoords = null;
          suppressClickUntilRef.current = Date.now() + LONG_PRESS_CLICK_SUPPRESS_MS;
          triggerHapticFeedback();
          ev?.stop?.();
          onLongPressRef.current?.(ev);
        }, DEFAULT_LONG_PRESS_MS);
      })
    );

    listeners.push(
      mvc.addListener('mousemove', (ev: GooglePolyMouseEvent) => {
        if (timerId === null || !startCoords) return;
        const coords = getEventClientCoords(ev?.domEvent);
        if (
          coords &&
          Math.hypot(coords.x - startCoords.x, coords.y - startCoords.y) >
            LONG_PRESS_MOVE_TOLERANCE_PX
        ) {
          cancelTimer();
        }
      })
    );

    listeners.push(mvc.addListener('mouseup', cancelTimer));
    listeners.push(mvc.addListener('mouseout', cancelTimer));

    listeners.push(
      mvc.addListener('rightclick', (ev: GooglePolyMouseEvent) => {
        if (isTouchLikeEvent(ev?.domEvent) && onLongPressRef.current) {
          cancelTimer();
          suppressClickUntilRef.current = Date.now() + LONG_PRESS_CLICK_SUPPRESS_MS;
          triggerHapticFeedback();
          ev?.stop?.();
          onLongPressRef.current?.(ev);
        }
      })
    );

    if (map) {
      const mapMvc = map as unknown as GoogleMvcAddListener;
      listeners.push(mapMvc.addListener('dragstart', cancelTimer));
      listeners.push(mapMvc.addListener('zoom_changed', cancelTimer));
    }

    return () => {
      cancelTimer();
      listeners.forEach((l) => l.remove());
    };
  }, [instance, map]);

  const handleWrappedClick = useCallback(
    (ev: Parameters<NonNullable<React.ComponentProps<typeof Polyline>['onClick']>>[0]) => {
      if (Date.now() < suppressClickUntilRef.current) {
        ev?.stop?.();
        return;
      }
      onClickRef.current?.(ev);
    },
    []
  );

  return <Polyline ref={setInstance} {...props} onClick={onClick ? handleWrappedClick : undefined} />;
};

interface WaypointMarkerItemProps {
  waypoint: Waypoint;
  isSelected: boolean;
  showLabel?: boolean;
  resolvedColor?: string;
  resolvedSymbol?: WaypointSymbol;
  resolvedMarkerSize?: number;
  infoOpen: boolean;
  onCloseInfo: () => void;
  onClickMarker: (wp: Waypoint) => void;
  onDblClickMarker?: (wp: Waypoint) => void;
  onLongPressMarker?: (wp: Waypoint) => void;
  onZoomToWaypoint: (lat: number, lng: number) => void;
}

const WaypointMarkerItem: React.FC<WaypointMarkerItemProps> = ({
  waypoint,
  isSelected,
  showLabel = true,
  resolvedColor,
  resolvedSymbol,
  resolvedMarkerSize,
  infoOpen,
  onCloseInfo,
  onClickMarker,
  onDblClickMarker,
  onLongPressMarker,
  onZoomToWaypoint,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const longPressTrackerRef = useRef(createLongPressTracker());
  const effectiveSymbol = resolvedSymbol ?? waypoint.symbol;
  const pinColor = resolvedColor || (isSelected ? '#F43F5E' : '#EF4444');
  const pinDiameter = Math.max(18, Math.min(38, resolvedMarkerSize ?? 28));
  const iconDim = Math.max(11, Math.round(pinDiameter * 0.5));
  const symMeta = WAYPOINT_SYMBOLS.find((s) => s.id === effectiveSymbol);

  const longPressProps = bindLongPressProps(
    longPressTrackerRef.current,
    () => {
      onLongPressMarker?.(waypoint);
    },
    { stopPropagation: true }
  );

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: waypoint.latitude, lng: waypoint.longitude }}
        clickable={true}
        zIndex={isSelected ? 920 : 880}
        anchorLeft="-50%"
        anchorTop="-100%"
        title={`${waypoint.code} · ${waypoint.name} (Double-click / long-press for symbology)`}
        onClick={() => {
          if (shouldSuppressClickAfterLongPress(longPressTrackerRef.current)) return;
          onClickMarker(waypoint);
        }}
      >
        <div
          className="flex flex-col items-center cursor-pointer group select-none touch-manipulation"
          style={{
            WebkitTouchCallout: 'none',
            WebkitUserSelect: 'none',
            userSelect: 'none',
          }}
          {...longPressProps}
          onDoubleClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDblClickMarker?.(waypoint);
          }}
        >
          {showLabel && (
            <div
              className={`px-1.5 py-0.5 mb-0.5 rounded text-[10px] font-mono font-bold shadow border transition-transform group-hover:scale-105 ${
                isSelected
                  ? 'bg-rose-600 border-white text-white'
                  : 'bg-[#0B0E17]/90 border-rose-500/70 text-rose-200'
              }`}
              style={!isSelected ? { borderColor: pinColor } : undefined}
            >
              {waypoint.code}
            </div>
          )}
          <div
            className={`rounded-full border-2 border-white text-white flex items-center justify-center shadow-lg transition-transform group-hover:scale-110 ${
              isSelected ? 'ring-2 ring-rose-300/70' : ''
            }`}
            style={{
              width: pinDiameter,
              height: pinDiameter,
              backgroundColor: pinColor,
            }}
          >
            <span
              style={{ width: iconDim, height: iconDim }}
              className="inline-flex items-center justify-center shrink-0"
            >
              <WaypointSymbolIcon symbol={effectiveSymbol} className="w-full h-full" />
            </span>
          </div>
          <div
            style={{
              width: 0,
              height: 0,
              borderLeft: '5px solid transparent',
              borderRight: '5px solid transparent',
              borderTop: `7px solid ${pinColor}`,
              marginTop: '-1px',
            }}
          />
        </div>
      </AdvancedMarker>

      {infoOpen && marker && (
        <InfoWindow anchor={marker} maxWidth={250} onCloseClick={onCloseInfo}>
          <div className="text-slate-900 text-xs space-y-1 p-0.5">
            <div className="flex items-center gap-1.5 font-semibold">
              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-mono text-[10px]">
                {waypoint.code}
              </span>
              <span className="truncate">{waypoint.name}</span>
            </div>
            <div className="text-[11px] text-slate-600">
              {symMeta?.label || waypoint.symbol}
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono text-slate-700 bg-slate-100 rounded px-2 py-1">
              <div>
                <span className="text-[9px] uppercase tracking-wider text-slate-500 block">
                  MSL / Elev
                </span>
                <span className="font-semibold text-emerald-700">
                  {waypoint.elevation !== null && Number.isFinite(waypoint.elevation)
                    ? `${waypoint.elevation.toFixed(1)} m`
                    : '—'}
                </span>
              </div>
              <div>
                <span className="text-[9px] uppercase tracking-wider text-slate-500 block">
                  Temp (°C)
                </span>
                <span className="font-semibold text-amber-700">
                  {waypoint.temperatureC !== null &&
                  waypoint.temperatureC !== undefined &&
                  Number.isFinite(waypoint.temperatureC)
                    ? `${waypoint.temperatureC.toFixed(1)} °C`
                    : '—'}
                </span>
              </div>
            </div>
            <div className="font-mono text-[11px] text-sky-700">
              {waypoint.latitude.toFixed(6)}, {waypoint.longitude.toFixed(6)}
            </div>
            {waypoint.description && (
              <p className="text-[11px] text-slate-600 leading-snug">{waypoint.description}</p>
            )}
            <div className="pt-1 flex justify-end">
              <button
                type="button"
                onClick={() => onZoomToWaypoint(waypoint.latitude, waypoint.longitude)}
                className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-medium cursor-pointer"
              >
                Zoom In
              </button>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

interface GoogleImageOverlaysLayerProps {
  overlays: RenderedImageOverlay[];
}

type MapsLibraryType = NonNullable<ReturnType<typeof useMapsLibrary<'maps'>>>;
type GroundOverlayInstance = InstanceType<MapsLibraryType['GroundOverlay']>;
type PlacesLibraryType = NonNullable<ReturnType<typeof useMapsLibrary<'places'>>>;
type AutocompleteSessionTokenInstance = InstanceType<PlacesLibraryType['AutocompleteSessionToken']>;

interface GooglePlaceLike {
  id?: string;
  displayName?: string | null;
  formattedAddress?: string | null;
  location?: { lat: () => number; lng: () => number } | null;
  viewport?: { toJSON: () => { north: number; south: number; east: number; west: number } } | null;
  fetchFields: (req: { fields: string[] }) => Promise<unknown>;
}

interface GooglePlacePredictionLike {
  placeId?: string;
  text?: { text?: string } | null;
  mainText?: { text?: string } | null;
  secondaryText?: { text?: string } | null;
  toPlace: () => GooglePlaceLike;
}

interface GoogleAutocompleteSuggestionLike {
  placePrediction?: GooglePlacePredictionLike | null;
}

function isPlacesQuotaError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : JSON.stringify(err ?? '');
  return /429|RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT/i.test(msg);
}

const GoogleImageOverlaysLayer: React.FC<GoogleImageOverlaysLayerProps> = ({ overlays }) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const activeRef = useRef<
    Record<
      string,
      {
        groundOverlay: GroundOverlayInstance;
        url: string;
        boundsKey: string;
      }
    >
  >({});

  useEffect(() => {
    if (!map || !mapsLib) return;
    const registry = activeRef.current;
    const desiredIds: Record<string, true> = {};

    for (const ov of overlays) {
      if (!ov.visible || !ov.imageUrl) continue;
      desiredIds[ov.id] = true;
      const boundsKey = `${ov.bounds.north.toFixed(7)},${ov.bounds.south.toFixed(7)},${ov.bounds.east.toFixed(7)},${ov.bounds.west.toFixed(7)}`;
      const existing = registry[ov.id];

      if (existing && existing.url === ov.imageUrl && existing.boundsKey === boundsKey) {
        existing.groundOverlay.setOpacity(ov.opacity);
      } else {
        if (existing) {
          existing.groundOverlay.setMap(null);
        }
        const groundOverlay = new mapsLib.GroundOverlay(ov.imageUrl, ov.bounds, {
          opacity: ov.opacity,
          clickable: false,
          map,
        });
        registry[ov.id] = {
          groundOverlay,
          url: ov.imageUrl,
          boundsKey,
        };
      }
    }

    for (const id of Object.keys(registry)) {
      if (!desiredIds[id]) {
        registry[id].groundOverlay.setMap(null);
        delete registry[id];
      }
    }
  }, [map, mapsLib, overlays]);

  useEffect(() => {
    const registry = activeRef.current;
    return () => {
      for (const id of Object.keys(registry)) {
        registry[id].groundOverlay.setMap(null);
        delete registry[id];
      }
    };
  }, []);

  return null;
};

type GooglePolylineInstance = InstanceType<MapsLibraryType['Polyline']>;

const GoogleSpatialOverlayLayer: React.FC<{ spatialOverlay: SpatialRasterOverlay | null }> = ({
  spatialOverlay,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const overlayRef = useRef<GroundOverlayInstance | null>(null);
  const contourLinesRef = useRef<GooglePolylineInstance[]>([]);

  useEffect(() => {
    if (!map || !mapsLib) return;

    if (overlayRef.current) {
      overlayRef.current.setMap(null);
      overlayRef.current = null;
    }
    for (const pl of contourLinesRef.current) {
      pl.setMap(null);
    }
    contourLinesRef.current = [];

    if (!spatialOverlay || !spatialOverlay.visible) {
      return;
    }

    if (spatialOverlay.showRaster !== false && spatialOverlay.imageUrl) {
      const groundOverlay = new mapsLib.GroundOverlay(
        spatialOverlay.imageUrl,
        spatialOverlay.bounds,
        {
          opacity: spatialOverlay.opacity,
          clickable: false,
          map,
        }
      );
      overlayRef.current = groundOverlay;
    }

    if (spatialOverlay.showContours && spatialOverlay.contours.length > 0) {
      const isTopo = spatialOverlay.contourStyle === 'topo';
      const created: GooglePolylineInstance[] = [];
      for (const seg of spatialOverlay.contours) {
        if (seg.points.length < 2) continue;
        const path = seg.points.map((pt) => ({ lat: pt.lat, lng: pt.lng }));
        if (isTopo) {
          // Light cream casing under topographic brown line for crisp readability on both dark satellite and light terrain
          const halo = new mapsLib.Polyline({
            path,
            strokeColor: '#FFFBEB',
            strokeOpacity: seg.isIndex ? 0.72 : 0.45,
            strokeWeight: seg.isIndex ? 3.6 : 2.1,
            clickable: false,
            zIndex: seg.isIndex ? 45 : 44,
            map,
          });
          created.push(halo);
          const pl = new mapsLib.Polyline({
            path,
            strokeColor: seg.isIndex ? '#7C2D12' : '#9A3412',
            strokeOpacity: seg.isIndex ? 0.96 : 0.82,
            strokeWeight: seg.isIndex ? 2.1 : 1.15,
            clickable: false,
            zIndex: seg.isIndex ? 47 : 46,
            map,
          });
          created.push(pl);
        } else {
          const pl = new mapsLib.Polyline({
            path,
            strokeColor: '#FFFFFF',
            strokeOpacity: seg.isIndex ? 0.92 : 0.72,
            strokeWeight: seg.isIndex ? 2.1 : 1.15,
            clickable: false,
            zIndex: seg.isIndex ? 46 : 45,
            map,
          });
          created.push(pl);
        }
      }
      contourLinesRef.current = created;
    }

    return () => {
      if (overlayRef.current) {
        overlayRef.current.setMap(null);
        overlayRef.current = null;
      }
      for (const pl of contourLinesRef.current) {
        pl.setMap(null);
      }
      contourLinesRef.current = [];
    };
  }, [map, mapsLib, spatialOverlay]);

  const labelAnchors = useMemo(
    () =>
      spatialOverlay && spatialOverlay.visible
        ? selectContourLabelAnchors(spatialOverlay, 32)
        : [],
    [spatialOverlay]
  );

  if (!spatialOverlay || !spatialOverlay.visible || labelAnchors.length === 0) {
    return null;
  }

  const isTopo = spatialOverlay.contourStyle === 'topo';

  return (
    <>
      {labelAnchors.map((anchor, idx) => (
        <AdvancedMarker
          key={`sp-contour-lbl-${idx}-${anchor.level}`}
          position={{ lat: anchor.lat, lng: anchor.lng }}
          clickable={false}
          zIndex={48}
          anchorLeft="-50%"
          anchorTop="-50%"
        >
          <div
            className={`px-1 py-0 rounded text-[9px] font-mono font-semibold whitespace-nowrap pointer-events-none shadow ${
              isTopo
                ? anchor.isIndex
                  ? 'bg-amber-50/95 border border-amber-900/80 text-amber-950 font-bold'
                  : 'bg-amber-50/85 border border-amber-800/50 text-amber-900'
                : anchor.isIndex
                  ? 'bg-slate-950/90 border border-white/80 text-white'
                  : 'bg-slate-950/75 border border-white/40 text-slate-100'
            }`}
          >
            {anchor.text}
          </div>
        </AdvancedMarker>
      ))}
    </>
  );
};

interface GoogleGpsMapInnerProps extends Omit<GoogleGpsMapViewportProps, 'apiKey'> {
  onReloadProvider?: () => void;
}

const GoogleGpsMapInner: React.FC<GoogleGpsMapInnerProps> = ({
  telemetry,
  activeLayer,
  onChangeLayer,
  onSwitchToOfflineMap,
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
  selectedWaypointId,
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
  onOpenLayerPanel,
  travelRoute = null,
  navActiveStepIndex = 0,
  onOpenTravelNav,
  onPickNavMapCoord,
  onRegisterBaseMapSosSearch,
  initialCenter,
  initialZoom,
  onCameraSync,
  onAnalyzePolygon,
  quotaExceeded = false,
  onRetryGoogleMaps,
  isVisible = true,
  compact = false,
  onReloadProvider,
}) => {
  const map = useMap();
  const apiStatus = useApiLoadingStatus();
  const mapsLib = useMapsLibrary('maps');
  const placesLib = useMapsLibrary('places');
  const routesLib = useMapsLibrary('routes');
  const fullscreenContainerRef = useRef<HTMLDivElement | null>(null);
  const mapWrapperRef = useRef<HTMLDivElement | null>(null);
  const topBarRef = useRef<HTMLDivElement | null>(null);
  const legendRef = useRef<HTMLDivElement | null>(null);
  const quickImageInputRef = useRef<HTMLInputElement | null>(null);
  const sessionTokenRef = useRef<AutocompleteSessionTokenInstance | null>(null);
  const roadCacheRef = useRef<Record<string, LatLngPoint[]>>({});
  const projectionOverlayRef = useRef<{
    setMap: (m: unknown) => void;
    getProjection: () => {
      fromContainerPixelToLatLng: (pt: unknown) => { lat: () => number; lng: () => number } | null;
    } | null;
  } | null>(null);

  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [snapAimMode, setSnapAimMode] = useState<'mouse' | 'center'>('center');
  const [centerCoords, setCenterCoords] = useState<{ lat: number; lng: number }>(
    () => initialCenter ?? { lat: 20, lng: 0 }
  );
  const [zoomLevel, setZoomLevel] = useState<number>(() => initialZoom ?? 3);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [showLegend, setShowLegend] = useState<boolean>(false);
  const [showActionTools, setShowActionTools] = useState<boolean>(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState<boolean>(false);
  const [drawLiveMetric, setDrawLiveMetric] = useState<string | null>(null);
  const [localLayerVisibility, setLocalLayerVisibility] = useState<MapLayerVisibility>(
    DEFAULT_MAP_LAYER_VISIBILITY
  );
  const effectiveLayerVisibility = layerVisibility ?? localLayerVisibility;
  const handleLayerVisibilityChange = onChangeLayerVisibility ?? setLocalLayerVisibility;
  const [infoWaypointId, setInfoWaypointId] = useState<string | null>(null);
  const [infoPolygonState, setInfoPolygonState] = useState<{
    id: string;
    position: { lat: number; lng: number };
  } | null>(null);
  const [infoTrackState, setInfoTrackState] = useState<{
    id: string;
    position: { lat: number; lng: number };
  } | null>(null);
  const [placeQuery, setPlaceQuery] = useState<string>('');
  const [remoteSuggestions, setRemoteSuggestions] = useState<RemotePlaceSuggestion[]>([]);
  const [remoteLoading, setRemoteLoading] = useState<boolean>(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [searchedLocation, setSearchedLocation] = useState<SearchResultLocation | null>(null);
  const [livePois, setLivePois] = useState<LiveMapPoiItem[]>([]);
  const [livePoiLoading, setLivePoiLoading] = useState<boolean>(false);
  const [selectedLivePoi, setSelectedLivePoi] = useState<LiveMapPoiItem | null>(null);
  const [viewportRevision, setViewportRevision] = useState<number>(0);
  const [drawTool, setDrawTool] = useState<MapDrawTool>('freehand');
  const [drawColor, setDrawColor] = useState<string>('#FACC15');
  const [drawWeight, setDrawWeight] = useState<number>(4);
  const [drawSubMode, setDrawSubMode] = useState<DrawSubMode>('draw');
  const [savingDrawings, setSavingDrawings] = useState<boolean>(false);
  const [suppressDblZoom, setSuppressDblZoom] = useState<boolean>(false);
  const [sdkErrorCode, setSdkErrorCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return (window as unknown as { __GMP_MAP_ERROR__?: string | null }).__GMP_MAP_ERROR__ ?? null;
  });
  const [dismissedSdkError, setDismissedSdkError] = useState<boolean>(false);
  const [originCopied, setOriginCopied] = useState<boolean>(false);
  const hasAutoCenteredRef = useRef(false);
  const tapTrackerRef = useRef(createTapTracker());
  const lastSymbologyTriggerMsRef = useRef<number>(0);
  const dblZoomTimerRef = useRef<number | null>(null);

  const armDblZoomSuppress = useCallback(() => {
    setSuppressDblZoom(true);
    if (dblZoomTimerRef.current !== null) {
      window.clearTimeout(dblZoomTimerRef.current);
    }
    dblZoomTimerRef.current = window.setTimeout(() => {
      setSuppressDblZoom(false);
      dblZoomTimerRef.current = null;
    }, 550);
  }, []);

  useEffect(() => {
    return () => {
      if (dblZoomTimerRef.current !== null) {
        window.clearTimeout(dblZoomTimerRef.current);
      }
    };
  }, []);

  const openSymbologyFromGesture = useCallback(
    (targetLayer: SymbologyLayerTarget, featureId: string) => {
      if (!onOpenSymbology) return;
      const now = Date.now();
      if (now - lastSymbologyTriggerMsRef.current < 550) return;
      lastSymbologyTriggerMsRef.current = now;
      armDblZoomSuppress();
      setInfoWaypointId(null);
      setInfoPolygonState(null);
      onOpenSymbology(targetLayer, undefined, featureId);
    },
    [onOpenSymbology, armDblZoomSuppress]
  );

  useEffect(() => {
    setShowActionTools(false);
  }, [compact]);

  // Listen for in-memory Google Maps SDK errors (.gm-err-container / Referer / Billing / Quota) without locking localStorage
  useEffect(() => {
    const onMapError = (ev: Event) => {
      const code = (ev as CustomEvent<{ code?: string }>).detail?.code;
      if (code) {
        setSdkErrorCode(code);
        setDismissedSdkError(false);
      }
    };
    window.addEventListener('gmp-map-error', onMapError);
    return () => {
      window.removeEventListener('gmp-map-error', onMapError);
    };
  }, []);

  useEffect(() => {
    const container = mapWrapperRef.current;
    if (!container) return;

    const inspectErrDom = (): boolean => {
      const errEl = container.querySelector('.gm-err-container');
      if (errEl) {
        setSdkErrorCode((prev) => prev || (quotaExceeded ? 'OverQuotaMapError' : 'MapLoadRejected'));
        setDismissedSdkError(false);
        return true;
      }
      return false;
    };

    if (inspectErrDom()) return;

    const observer = new MutationObserver(() => {
      if (inspectErrDom()) {
        observer.disconnect();
      }
    });
    observer.observe(container, {
      childList: true,
      subtree: true,
    });

    return () => observer.disconnect();
  }, [quotaExceeded]);

  // Keep Google Maps canvas sized cleanly whenever container dimensions or visibility change
  useEffect(() => {
    const container = mapWrapperRef.current;
    if (!map || !container || !isVisible) return;

    const triggerMapResize = () => {
      const gMaps = (
        globalThis as unknown as {
          google?: {
            maps?: {
              event?: {
                trigger?: (instance: unknown, eventName: string) => void;
              };
            };
          };
        }
      ).google?.maps;
      gMaps?.event?.trigger?.(map, 'resize');
    };

    const rafId = window.requestAnimationFrame(triggerMapResize);
    if (typeof ResizeObserver === 'undefined') {
      return () => window.cancelAnimationFrame(rafId);
    }

    const ro = new ResizeObserver(() => {
      triggerMapResize();
    });
    ro.observe(container);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [map, isVisible, compact]);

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
    if (mode !== 'navigate' && mode !== 'edit_polygon') {
      setInfoPolygonState(null);
    }
  }, [mode]);

  useEffect(() => {
    const gMaps = (
      globalThis as unknown as {
        google?: {
          maps?: {
            OverlayView?: new () => {
              setMap: (m: unknown) => void;
              getProjection: () => {
                fromContainerPixelToLatLng: (
                  pt: unknown
                ) => { lat: () => number; lng: () => number } | null;
              } | null;
              onAdd?: () => void;
              draw?: () => void;
              onRemove?: () => void;
            };
          };
        };
      }
    ).google?.maps;

    if (!map || !mapsLib || !gMaps?.OverlayView) return;
    const OverlayCtor = gMaps.OverlayView;
    const overlay = new OverlayCtor();
    overlay.onAdd = () => {};
    overlay.draw = () => {};
    overlay.onRemove = () => {};
    overlay.setMap(map);
    projectionOverlayRef.current = overlay;
    return () => {
      overlay.setMap(null);
      projectionOverlayRef.current = null;
    };
  }, [map, mapsLib]);

  const pixelToLatLng = useCallback(
    (x: number, y: number): PolygonVertex | null => {
      const gMaps = (
        globalThis as unknown as {
          google?: {
            maps?: {
              Point?: new (px: number, py: number) => unknown;
            };
          };
        }
      ).google?.maps;
      const proj = projectionOverlayRef.current?.getProjection();
      if (proj && gMaps?.Point) {
        const ll = proj.fromContainerPixelToLatLng(new gMaps.Point(x, y));
        if (ll && Number.isFinite(ll.lat()) && Number.isFinite(ll.lng())) {
          return { lat: ll.lat(), lng: ll.lng() };
        }
      }
      const el = mapWrapperRef.current;
      const bounds = map?.getBounds();
      if (!el || !bounds) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const ne = bounds.getNorthEast();
      const sw = bounds.getSouthWest();
      const lngSpan =
        ne.lng() >= sw.lng() ? ne.lng() - sw.lng() : 360 - sw.lng() + ne.lng();
      const lat = ne.lat() - (y / rect.height) * (ne.lat() - sw.lat());
      let lng = sw.lng() + (x / rect.width) * lngSpan;
      lng = ((((lng + 180) % 360) + 360) % 360) - 180;
      return { lat, lng };
    },
    [map]
  );

  const defaultCamera = useMemo(
    () => ({
      center: initialCenter ?? { lat: 20, lng: 0 },
      zoom: initialZoom ?? 3,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Auto-center once on initial GPS lock if no prior custom center
  useEffect(() => {
    if (!map) return;
    if (
      telemetry.latitude !== null &&
      telemetry.longitude !== null &&
      !hasAutoCenteredRef.current
    ) {
      hasAutoCenteredRef.current = true;
      map.panTo({ lat: telemetry.latitude, lng: telemetry.longitude });
      if ((map.getZoom() ?? 3) < 14) {
        map.setZoom(16);
      }
    }
  }, [map, telemetry.latitude, telemetry.longitude]);

  useEffect(() => {
    if (!map || !focusTarget) return;
    map.panTo({ lat: focusTarget.lat, lng: focusTarget.lng });
    if (focusTarget.zoom !== undefined) {
      map.setZoom(focusTarget.zoom);
    } else if ((map.getZoom() ?? 3) < 15) {
      map.setZoom(16);
    }
  }, [map, focusTarget]);

  useEffect(() => {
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
    try {
      map.fitBounds(
        {
          north: Math.min(85, maxLat + padLat),
          south: Math.max(-85, minLat - padLat),
          east: Math.min(180, maxLng + padLng),
          west: Math.max(-180, minLng - padLng),
        },
        32
      );
    } catch {
      // Ignore transient Google Maps fitBounds error
    }
  }, [map, focusBounds]);

  // Register modern Google Maps Routes API (Route.computeRoutes with HIGH_QUALITY curves)
  useEffect(() => {
    if (!routesLib || !onRegisterRoadRouter) return;

    const RouteClass = routesLib.Route as unknown as {
      computeRoutes?: (req: {
        origin: { lat: number; lng: number };
        destination: { lat: number; lng: number };
        travelMode: RoadTravelMode;
        polylineQuality: 'HIGH_QUALITY';
        fields: string[];
      }) => Promise<{
        routes?: Array<{
          path?: Array<{ lat: number | (() => number); lng: number | (() => number) }>;
        }>;
      }>;
    };

    if (typeof RouteClass?.computeRoutes !== 'function') return;

    const resolver: RoadSegmentResolver = async (from, to, travelMode) => {
      if (quotaExceeded) return [from, to];
      const straight = geodesicDistanceMeters(from.lat, from.lng, to.lat, to.lng);
      if (straight < 2) return [from, to];

      const key = `${from.lat.toFixed(6)},${from.lng.toFixed(6)}->${to.lat.toFixed(
        6
      )},${to.lng.toFixed(6)}:${travelMode}`;
      const cached = roadCacheRef.current[key];
      if (cached) return cached;

      try {
        const res = await RouteClass.computeRoutes!({
          origin: { lat: from.lat, lng: from.lng },
          destination: { lat: to.lat, lng: to.lng },
          travelMode,
          polylineQuality: 'HIGH_QUALITY',
          fields: ['path', 'distanceMeters'],
        });
        const routePath = res.routes?.[0]?.path;
        if (routePath && routePath.length >= 2) {
          const coords: LatLngPoint[] = routePath.map((p) => ({
            lat: typeof p.lat === 'function' ? p.lat() : p.lat,
            lng: typeof p.lng === 'function' ? p.lng() : p.lng,
          }));
          if (shouldAcceptRoadPath(from, to, coords)) {
            roadCacheRef.current[key] = coords;
            return coords;
          }
        }
      } catch (err: unknown) {
        if (isPlacesQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      }
      return [from, to];
    };

    onRegisterRoadRouter(resolver);
    return () => {
      onRegisterRoadRouter(null);
    };
  }, [routesLib, onRegisterRoadRouter, quotaExceeded]);

  // Register Google Base Map Places SOS Searcher for prefix / category lookups within max road radius
  useEffect(() => {
    if (!placesLib || !onRegisterBaseMapSosSearch) return;

    const searcher: BaseMapSosSearcher = async (
      originLat,
      originLng,
      { category, queryText, maxRadiusMeters, signal }
    ): Promise<NearestSearchPoint[]> => {
      if (signal?.aborted || quotaExceeded) return [];
      const fallbackByCategory: Record<string, string[]> = {
        all_sos: ['hospital', 'police station', 'fire station'],
        hospital: ['hospital'],
        police: ['police station'],
        fire: ['fire station'],
        pharmacy: ['pharmacy'],
        fuel: ['fuel petrol station'],
        shelter: ['shelter emergency camp'],
        survey: [],
      };
      const queries = queryText.trim()
        ? [queryText.trim()]
        : fallbackByCategory[category] ?? ['hospital'];
      if (queries.length === 0) return [];

      const PlaceSearch = placesLib.Place as unknown as {
        searchByText?: (req: {
          textQuery: string;
          fields: string[];
          locationBias?: { center: { lat: number; lng: number }; radius: number };
          maxResultCount?: number;
        }) => Promise<{ places?: GooglePlaceLike[] }>;
      };
      if (typeof PlaceSearch?.searchByText !== 'function') return [];

      const collected: NearestSearchPoint[] = [];
      for (const q of queries) {
        if (signal?.aborted) break;
        try {
          const res = await PlaceSearch.searchByText({
            textQuery: q,
            fields: ['displayName', 'formattedAddress', 'location'],
            locationBias: {
              center: { lat: originLat, lng: originLng },
              radius: Math.min(50000, Math.max(500, maxRadiusMeters)),
            },
            maxResultCount: 15,
          });
          for (const place of res.places ?? []) {
            if (!place.location) continue;
            const pLat = place.location.lat();
            const pLng = place.location.lng();
            const dist = geodesicDistanceMeters(originLat, originLng, pLat, pLng);
            if (dist >= maxRadiusMeters) continue;
            const bearing = forwardBearing(originLat, originLng, pLat, pLng);
            collected.push({
              id: `gmap-sos-${place.id || `${pLat.toFixed(5)}-${pLng.toFixed(5)}`}`,
              title: place.displayName || q,
              subtitle: place.formattedAddress || 'Google Base Map',
              category: category === 'all_sos' && queryText ? 'custom' : category,
              lat: pLat,
              lng: pLng,
              distanceMeters: dist,
              bearingDeg: bearing,
              compassDir: bearingToCompass8(bearing),
              source: 'google',
            });
          }
        } catch (err: unknown) {
          if (isPlacesQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
        }
      }

      collected.sort((a, b) => a.distanceMeters - b.distanceMeters);
      return collected;
    };

    onRegisterBaseMapSosSearch(searcher);
    return () => {
      onRegisterBaseMapSosSearch(null);
    };
  }, [placesLib, onRegisterBaseMapSosSearch, quotaExceeded]);

  // Debounced Google Places (New) Autocomplete suggestions
  useEffect(() => {
    const trimmed = placeQuery.trim();
    if (!placesLib || quotaExceeded || trimmed.length < 2 || parseDirectCoordinates(trimmed)) {
      setRemoteSuggestions([]);
      setRemoteLoading(false);
      if (trimmed.length === 0) {
        setRemoteError(null);
        sessionTokenRef.current = null;
      }
      return;
    }

    let cancelled = false;
    setRemoteLoading(true);
    setRemoteError(null);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          if (!sessionTokenRef.current) {
            sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
          }
          const res = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: trimmed,
            sessionToken: sessionTokenRef.current,
          });
          if (cancelled) return;
          const rawSuggestions = (res?.suggestions ?? []) as GoogleAutocompleteSuggestionLike[];
          const mapped: RemotePlaceSuggestion[] = rawSuggestions
            .filter((s: GoogleAutocompleteSuggestionLike) => Boolean(s.placePrediction))
            .map((s: GoogleAutocompleteSuggestionLike, idx: number) => {
              const p = s.placePrediction!;
              const title = p.mainText?.text || p.text?.text || trimmed;
              const subtitle = p.secondaryText?.text || '';
              return {
                id: p.placeId || `gp-${idx}-${title}`,
                title,
                subtitle,
                raw: s,
              };
            });
          setRemoteSuggestions(mapped);
          setRemoteLoading(false);
        } catch (err: unknown) {
          if (cancelled) return;
          setRemoteSuggestions([]);
          setRemoteLoading(false);
          if (isPlacesQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            setRemoteError('Google Places quota reached — switch to Offline or search local points.');
          } else {
            setRemoteError('Places lookup unavailable right now.');
          }
        }
      })();
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, placeQuery, quotaExceeded]);

  // Fetch Live Places & Map Info POIs in viewport when zoomed >= 12
  useEffect(() => {
    if (!effectiveLayerVisibility.livePoiInfo || !map) {
      setLivePois([]);
      setLivePoiLoading(false);
      setSelectedLivePoi(null);
      return;
    }
    const z = map.getZoom() ?? zoomLevel;
    if (z < 12) {
      setLivePois([]);
      setLivePoiLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const b = map.getBounds();
      if (!b) return;
      const ne = b.getNorthEast();
      const sw = b.getSouthWest();
      setLivePoiLoading(true);
      void fetchViewportLiveMapInfo(
        {
          north: ne.lat(),
          south: sw.lat(),
          east: ne.lng(),
          west: sw.lng(),
        },
        controller.signal
      )
        .then((items) => {
          if (!controller.signal.aborted) {
            setLivePois(items);
          }
        })
        .catch(() => {
          // Keep existing POIs on transient rate-limit errors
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
  }, [effectiveLayerVisibility.livePoiInfo, map, viewportRevision, zoomLevel]);

  const applySearchResult = useCallback(
    (loc: SearchResultLocation) => {
      setSearchedLocation(loc);
      setMobileSearchOpen(false);
      if (!map) return;
      if (loc.bounds) {
        map.fitBounds(
          {
            north: loc.bounds.north,
            south: loc.bounds.south,
            east: loc.bounds.east,
            west: loc.bounds.west,
          },
          36
        );
      } else {
        map.panTo({ lat: loc.lat, lng: loc.lng });
        if ((map.getZoom() ?? 3) < 15) {
          map.setZoom(16);
        }
      }
    },
    [map]
  );

  const handleSelectGoogleSuggestion = useCallback(
    async (item: RemotePlaceSuggestion) => {
      const suggestion = item.raw as GoogleAutocompleteSuggestionLike;
      const prediction = suggestion?.placePrediction;
      if (!prediction) return;
      setRemoteLoading(true);
      setRemoteError(null);
      try {
        const place = prediction.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
        });
        sessionTokenRef.current = null;
        setRemoteSuggestions([]);

        const pos = place.location;
        if (!pos) {
          setRemoteError('Selected place has no map coordinates.');
          return;
        }
        const bounds = place.viewport ? place.viewport.toJSON() : undefined;
        applySearchResult({
          id: `gp-${place.id || item.id}`,
          title: place.displayName || item.title,
          subtitle: place.formattedAddress || item.subtitle || 'Google Place',
          lat: pos.lat(),
          lng: pos.lng(),
          bounds,
          source: 'google',
        });
      } catch (err: unknown) {
        if (isPlacesQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          setRemoteError('Google Places quota reached.');
        } else {
          setRemoteError('Could not load place details.');
        }
      } finally {
        setRemoteLoading(false);
      }
    },
    [applySearchResult]
  );

  const handleSubmitGoogleQuery = useCallback(
    async (query: string) => {
      if (!placesLib) return;
      const trimmed = query.trim();
      if (!trimmed) return;
      setRemoteLoading(true);
      setRemoteError(null);
      try {
        const result = (await placesLib.Place.searchByText({
          textQuery: trimmed,
          fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
          maxResultCount: 1,
        })) as { places?: GooglePlaceLike[] };
        const top = result.places?.[0];
        if (!top || !top.location) {
          setRemoteError(`No places found for "${trimmed}".`);
          return;
        }
        const bounds = top.viewport ? top.viewport.toJSON() : undefined;
        applySearchResult({
          id: `gp-text-${top.id || Date.now()}`,
          title: top.displayName || trimmed,
          subtitle: top.formattedAddress || 'Google Place',
          lat: top.location.lat(),
          lng: top.location.lng(),
          bounds,
          source: 'google',
        });
      } catch (err: unknown) {
        if (isPlacesQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          setRemoteError('Google Places quota reached.');
        } else {
          setRemoteError('Place search unavailable right now.');
        }
      } finally {
        setRemoteLoading(false);
      }
    },
    [placesLib, applySearchResult]
  );

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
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

  const handleZoomIn = () => {
    if (!map) return;
    map.setZoom(Math.min(21, (map.getZoom() ?? zoomLevel) + 1));
  };

  const handleZoomOut = () => {
    if (!map) return;
    map.setZoom(Math.max(2, (map.getZoom() ?? zoomLevel) - 1));
  };

  const handleCenterOnGps = () => {
    if (!map || telemetry.latitude === null || telemetry.longitude === null) return;
    map.panTo({ lat: telemetry.latitude, lng: telemetry.longitude });
    map.setZoom(17);
  };

  const handleCompassNorth = () => {
    if (!map) return;
    map.setHeading(0);
    map.setTilt(0);
  };

  const handleDropAtCenter = () => {
    const c = map?.getCenter();
    const target = c ? { lat: c.lat(), lng: c.lng() } : centerCoords;
    const z = map?.getZoom() ?? zoomLevel;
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

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      const ll = ev.detail.latLng;
      if (!ll) return;
      const z = map?.getZoom() ?? zoomLevel;
      if (mode === 'add_waypoint') {
        onMapAddWaypoint(ll.lat, ll.lng);
      } else if (mode === 'trace_route') {
        onAddTracePoint(ll.lat, ll.lng);
      } else if (mode === 'draw_line') {
        onAddLinePoint?.(ll.lat, ll.lng);
      } else if (mode === 'draw_polygon') {
        onAddDraftVertex(ll.lat, ll.lng, z);
      } else if (mode === 'cut_polygon' && cutTargetPolygonId) {
        onAddCutPoint?.(ll.lat, ll.lng);
      } else if (mode === 'pick_georef_map') {
        onPickGeorefMapCoord?.(ll.lat, ll.lng);
      } else if (mode === 'pick_nav_from') {
        onPickNavMapCoord?.(ll.lat, ll.lng, 'from');
      } else if (mode === 'pick_nav_to') {
        onPickNavMapCoord?.(ll.lat, ll.lng, 'to');
      } else {
        setInfoWaypointId(null);
        setInfoPolygonState(null);
        setInfoTrackState(null);
      }
    },
    [
      map,
      zoomLevel,
      mode,
      cutTargetPolygonId,
      onMapAddWaypoint,
      onAddTracePoint,
      onAddLinePoint,
      onAddDraftVertex,
      onAddCutPoint,
      onPickGeorefMapCoord,
      onPickNavMapCoord,
    ]
  );

  const handleWaypointMarkerClick = useCallback(
    (wp: Waypoint) => {
      if (mode === 'draw') return;
      if (mode === 'draw_polygon') {
        onAddDraftVertex(wp.latitude, wp.longitude, map?.getZoom() ?? zoomLevel);
        return;
      }
      if (mode === 'draw_line') {
        onAddLinePoint?.(wp.latitude, wp.longitude);
        return;
      }
      if (mode === 'cut_polygon' && cutTargetPolygonId) {
        onAddCutPoint?.(wp.latitude, wp.longitude);
        return;
      }
      if (mode === 'trace_route') {
        onAddTracePoint(wp.latitude, wp.longitude);
        return;
      }
      armDblZoomSuppress();
      if (onOpenSymbology && checkDoubleTap(tapTrackerRef.current, `wp:${wp.id}`)) {
        openSymbologyFromGesture('waypoint', wp.id);
        return;
      }
      onSelectWaypoint(wp);
      setInfoPolygonState(null);
      setInfoTrackState(null);
      setInfoWaypointId(wp.id);
    },
    [
      mode,
      map,
      zoomLevel,
      cutTargetPolygonId,
      onAddDraftVertex,
      onAddLinePoint,
      onAddCutPoint,
      onAddTracePoint,
      onSelectWaypoint,
      armDblZoomSuppress,
      onOpenSymbology,
      openSymbologyFromGesture,
    ]
  );

  const googleMapTypeId: 'roadmap' | 'hybrid' | 'satellite' | 'terrain' =
    activeLayer === 'satellite'
      ? effectiveLayerVisibility.liveRoads || effectiveLayerVisibility.liveLocations
        ? 'hybrid'
        : 'satellite'
      : activeLayer === 'terrain'
        ? 'terrain'
        : 'roadmap';

  useEffect(() => {
    if (!map) return;
    try {
      if (map.getMapTypeId() !== googleMapTypeId) {
        map.setMapTypeId(googleMapTypeId);
      }
    } catch {
      // Ignore transient setMapTypeId calls before tiles attach
    }
  }, [map, googleMapTypeId]);

  const heading = telemetry.heading ?? telemetry.compassHeading;
  const draftAreaSqM = geodesicPolygonAreaSqMeters(draftVertices);
  const draftPerimM = geodesicPolygonPerimeterMeters(draftVertices);
  const draftAreaMetrics = formatAreaMetrics(draftAreaSqM);
  const displayTracePath =
    resolvedTracePoints && resolvedTracePoints.length >= 2 ? resolvedTracePoints : tracePoints;
  const traceDistanceM = trackDistanceMeters(displayTracePath);
  const displayLinePath =
    lineRoadSnap && resolvedLinePoints.length >= 2 ? resolvedLinePoints : lineDraftPoints;
  const lineSegmentLabels = useMemo(
    () => (mode === 'draw_line' && !lineRoadSnap ? polylineSegmentMetrics(displayLinePath) : []),
    [mode, lineRoadSnap, displayLinePath]
  );
  const cutTargetPoly = cutTargetPolygonId
    ? polygons.find((p) => p.id === cutTargetPolygonId) || null
    : null;
  const joinPreviewAreaSqM = geodesicPolygonAreaSqMeters(joinPreviewVertices);

  const draggableCursor =
    mode === 'add_waypoint' ||
    mode === 'draw_polygon' ||
    mode === 'draw_line' ||
    mode === 'trace_route' ||
    mode === 'pick_georef_map' ||
    mode === 'pick_nav_from' ||
    mode === 'pick_nav_to' ||
    (mode === 'cut_polygon' && Boolean(cutTargetPolygonId))
      ? 'crosshair'
      : undefined;

  const infoPolygon = useMemo(() => {
    if (!infoPolygonState || !effectiveLayerVisibility.polygons) return null;
    return polygons.find((p) => p.id === infoPolygonState.id && p.visible !== false) || null;
  }, [infoPolygonState, polygons, effectiveLayerVisibility.polygons]);

  const infoTrack = useMemo(() => {
    if (!infoTrackState || !effectiveLayerVisibility.tracks) return null;
    return tracks.find((t) => t.id === infoTrackState.id && t.visible !== false) || null;
  }, [infoTrackState, tracks, effectiveLayerVisibility.tracks]);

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

  const activeGeorefOverlay = activeGeorefOverlayId
    ? imageOverlays.find((o) => o.id === activeGeorefOverlayId && o.visible) || null
    : null;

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
              mode="google"
              waypoints={waypoints}
              polygons={polygons}
              compact={false}
              remoteSuggestions={remoteSuggestions}
              remoteLoading={remoteLoading}
              remoteError={remoteError}
              onQueryChange={setPlaceQuery}
              onSelectRemoteSuggestion={handleSelectGoogleSuggestion}
              onSubmitRemoteQuery={handleSubmitGoogleQuery}
              onSelectLocalLocation={applySearchResult}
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
            {GOOGLE_LAYERS.map((layer) => {
              const active = activeLayer === layer.id;
              return (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => onChangeLayer(layer.id)}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {layer.icon}
                  <span>{layer.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onSwitchToOfflineMap}
            title="Switch to unrestricted Satellite / Hybrid / OSM / Topo map (no API key or quota limits)"
            className="order-3 hidden sm:inline-flex items-center gap-1 px-2 h-7 rounded bg-[#111722] border border-emerald-500/40 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer text-emerald-300 hover:bg-emerald-600/20 hover:text-emerald-200"
          >
            <Layers className="w-3.5 h-3.5 text-emerald-400" />
            <span>Satellite / OSM</span>
          </button>

          <div className="order-4 shrink-0 sm:ml-auto">
            <MapLayersPopover
              engine="google"
              activeLayer={activeLayer}
              onChangeLayer={onChangeLayer}
              layerVisibility={effectiveLayerVisibility}
              onChangeLayerVisibility={handleLayerVisibilityChange}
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
              onSwitchEngine={onSwitchToOfflineMap}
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
                title="Compass / Reset North"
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

              {onReloadProvider && (
                <button
                  type="button"
                  onClick={() => {
                    setSdkErrorCode(null);
                    onRetryGoogleMaps?.();
                    onReloadProvider();
                  }}
                  title="Reload Google Map View"
                  className="w-7 h-7 rounded bg-[#111722] border border-slate-700 flex items-center justify-center text-slate-200 hover:bg-slate-800 hover:text-sky-300 transition-colors cursor-pointer shrink-0"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              )}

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

            <button
              type="button"
              onClick={onSwitchToOfflineMap}
              title="Switch to IndexedDB Offline Cache / OpenTopoMap"
              className="sm:hidden inline-flex items-center gap-1 px-2 h-7 rounded bg-[#111722] border border-slate-700 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              <HardDrive className="w-3.5 h-3.5 text-amber-400" />
              <span>Offline</span>
            </button>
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

        {/* Mobile Quick Basemap Bar (visible < md so Road/Satellite/Terrain are never hidden under Layers) */}
        <div className="md:hidden px-2 py-1 bg-[#0B0E17] border-t border-slate-800/70">
          <div className="w-full grid grid-cols-3 gap-0.5 p-0.5 rounded bg-[#111722] border border-slate-800 min-w-0">
            {GOOGLE_LAYERS.map((layer) => {
              const active = activeLayer === layer.id;
              return (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => onChangeLayer(layer.id)}
                  aria-pressed={active}
                  className={`inline-flex items-center justify-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {layer.icon}
                  <span className="truncate">{layer.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Mobile Full-Width Search Sub-Row */}
        {mobileSearchOpen && (
          <div className="sm:hidden px-2 py-1.5 bg-[#0E131D] border-t border-slate-800">
            <MapSearchBar
              mode="google"
              waypoints={waypoints}
              polygons={polygons}
              compact={false}
              fullWidth={true}
              autoFocusInput={true}
              onCloseMobile={() => setMobileSearchOpen(false)}
              remoteSuggestions={remoteSuggestions}
              remoteLoading={remoteLoading}
              remoteError={remoteError}
              onQueryChange={setPlaceQuery}
              onSelectRemoteSuggestion={handleSelectGoogleSuggestion}
              onSubmitRemoteQuery={handleSubmitGoogleQuery}
              onSelectLocalLocation={applySearchResult}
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
        className="relative flex-1 w-full bg-[#07090E] overflow-hidden"
        style={{ minHeight: compact ? 220 : 300 }}
      >
        <div className="absolute inset-0 w-full h-full">
        <GoogleMap
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          defaultCenter={defaultCamera.center}
          defaultZoom={defaultCamera.zoom}
          mapTypeId={googleMapTypeId}
          gestureHandling="greedy"
          disableDefaultUI={true}
          disableDoubleClickZoom={
            suppressDblZoom ||
            mode === 'draw_polygon' ||
            mode === 'trace_route' ||
            mode === 'cut_polygon' ||
            mode === 'draw'
          }
          draggableCursor={draggableCursor}
          style={{ width: '100%', height: '100%' }}
          onClick={handleMapClick}
          onMousemove={(ev) => {
            if (ev.detail.latLng) {
              setCursorCoords(ev.detail.latLng);
              setSnapAimMode('mouse');
            }
          }}
          onCameraChanged={(ev) => {
            setCenterCoords(ev.detail.center);
            setSnapAimMode('center');
            const z = Math.round(ev.detail.zoom);
            setZoomLevel(z);
            setViewportRevision((v) => v + 1);
            const bounds = ev.detail.bounds;
            const latSpan = bounds ? Math.abs(bounds.north - bounds.south) : undefined;
            onCameraSync?.(ev.detail.center.lat, ev.detail.center.lng, z, latSpan);
          }}
        >
          {/* Georeferenced Image Map Overlays */}
          <GoogleImageOverlaysLayer
            overlays={effectiveLayerVisibility.imageOverlays ? imageOverlays : []}
          />

          {/* Spatial Analyst Interpolated Raster & Contours */}
          <GoogleSpatialOverlayLayer
            spatialOverlay={effectiveLayerVisibility.spatialOverlay ? spatialOverlay : null}
          />

          {/* Active Georeferencing Footprint Outline & Map GCP Pins */}
          {activeGeorefOverlay && activeGeorefOverlay.corners.length === 4 && (
            <Polyline
              path={[...activeGeorefOverlay.corners, activeGeorefOverlay.corners[0]]}
              strokeColor="#38BDF8"
              strokeWeight={2}
              strokeOpacity={0.9}
              clickable={false}
            />
          )}
          {activeGeorefOverlayId &&
            activeGeorefGcps.map((gcp) => {
              if (gcp.lat === null || gcp.lng === null) return null;
              return (
                <AdvancedMarker
                  key={`georef-gcp-${gcp.id}`}
                  position={{ lat: gcp.lat, lng: gcp.lng }}
                  clickable={false}
                  zIndex={960}
                  anchorLeft="-50%"
                  anchorTop="-50%"
                >
                  <div className="px-1.5 py-0.5 rounded bg-sky-600 border border-white text-white text-[10px] font-mono font-bold shadow-lg pointer-events-none">
                    {gcp.label}
                  </div>
                </AdvancedMarker>
              );
            })}

          {/* Saved Survey Tracks & Line Features */}
          {effectiveLayerVisibility.tracks &&
            tracks.map((trk) => {
              if (trk.visible === false || trk.points.length < 2) return null;
              const isEditingLine = mode === 'edit_line' && editingLineId === trk.id;
              const trkStyle = resolveTrackStyleFromRule(trk, trackSymbologyRule);
              const googleStyle = getGooglePolylineStyleProps(
                trkStyle.color,
                isEditingLine ? Math.max(4, trkStyle.lineWidth) : trkStyle.lineWidth,
                trkStyle.lineStyle
              );
              const allowTrackInteract =
                mode === 'navigate' || mode === 'edit_polygon' || mode === 'edit_line';
              const path = trk.points.map((p) => ({ lat: p.lat, lng: p.lng }));
              const midPt = trk.points[Math.floor(trk.points.length / 2)];
              return (
                <React.Fragment key={trk.id}>
                  {allowTrackInteract && (
                    <InteractivePolyline
                      path={path}
                      strokeColor={trkStyle.color}
                      strokeWeight={Math.max(22, trkStyle.lineWidth + 16)}
                      strokeOpacity={0.004}
                      zIndex={24}
                      clickable={true}
                      onClick={(ev) => {
                        armDblZoomSuppress();
                        if (onOpenSymbology && checkDoubleTap(tapTrackerRef.current, `trk:${trk.id}`)) {
                          setInfoTrackState(null);
                          openSymbologyFromGesture('track', trk.id);
                          return;
                        }
                        setInfoWaypointId(null);
                        setInfoPolygonState(null);
                        const pos = ev.latLng
                          ? { lat: ev.latLng.lat(), lng: ev.latLng.lng() }
                          : midPt
                            ? { lat: midPt.lat, lng: midPt.lng }
                            : null;
                        if (pos) {
                          setInfoTrackState({ id: trk.id, position: pos });
                        }
                      }}
                      onDblClick={(ev) => {
                        ev.stop?.();
                        setInfoTrackState(null);
                        openSymbologyFromGesture('track', trk.id);
                      }}
                      onLongPress={() => {
                        setInfoTrackState(null);
                        openSymbologyFromGesture('track', trk.id);
                      }}
                    />
                  )}
                  <Polyline
                    path={path}
                    strokeColor={trkStyle.color}
                    strokeWeight={isEditingLine ? Math.max(4, trkStyle.lineWidth) : trkStyle.lineWidth}
                    strokeOpacity={googleStyle.strokeOpacity}
                    icons={googleStyle.icons ?? []}
                    zIndex={isEditingLine ? 32 : 25}
                    clickable={false}
                  />

                  {isEditingLine &&
                    trk.points.map((pt, idx) => {
                      const nextPt = idx < trk.points.length - 1 ? trk.points[idx + 1] : null;
                      const midLat = nextPt ? (pt.lat + nextPt.lat) / 2 : 0;
                      const midLng = nextPt ? (pt.lng + nextPt.lng) / 2 : 0;
                      return (
                        <React.Fragment key={`${trk.id}-edit-${idx}`}>
                          <AdvancedMarker
                            position={{ lat: pt.lat, lng: pt.lng }}
                            draggable={true}
                            clickable={true}
                            zIndex={905}
                            anchorLeft="-50%"
                            anchorTop="-50%"
                            title={`L${idx + 1} · Drag to move · Click to delete`}
                            onDragEnd={(e) => {
                              if (!e.latLng) return;
                              onMoveEditingLineVertex?.(
                                trk.id,
                                idx,
                                e.latLng.lat(),
                                e.latLng.lng()
                              );
                            }}
                            onClick={() => {
                              if (trk.points.length > 2) {
                                onDeleteEditingLineVertex?.(trk.id, idx);
                              }
                            }}
                          >
                            <div
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: '9999px',
                                background: '#0F172A',
                                border: `2px solid ${trkStyle.color || '#38BDF8'}`,
                                color: '#E0F2FE',
                                fontSize: 10,
                                fontWeight: 700,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'grab',
                                boxShadow: '0 2px 6px rgba(0,0,0,0.75)',
                              }}
                            >
                              L{idx + 1}
                            </div>
                          </AdvancedMarker>
                          {nextPt && (
                            <AdvancedMarker
                              position={{ lat: midLat, lng: midLng }}
                              clickable={true}
                              zIndex={855}
                              anchorLeft="-50%"
                              anchorTop="-50%"
                              title="Insert line vertex here"
                              onClick={() =>
                                onInsertEditingLineVertex?.(trk.id, idx, midLat, midLng)
                              }
                            >
                              <div
                                style={{
                                  width: 20,
                                  height: 20,
                                  borderRadius: '9999px',
                                  background: '#0F172A',
                                  border: '1.5px solid #22D3EE',
                                  color: '#22D3EE',
                                  fontSize: 12,
                                  fontWeight: 700,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  boxShadow: '0 1px 4px rgba(0,0,0,0.6)',
                                }}
                              >
                                +
                              </div>
                            </AdvancedMarker>
                          )}
                        </React.Fragment>
                      );
                    })}
                </React.Fragment>
              );
            })}

          {/* Line Feature Measurement Details InfoWindow */}
          {infoTrack &&
            infoTrackState &&
            (mode === 'navigate' || mode === 'edit_line' || mode === 'edit_polygon') && (
              <InfoWindow
                position={infoTrackState.position}
                maxWidth={285}
                onCloseClick={() => setInfoTrackState(null)}
              >
                {(() => {
                  const totalM =
                    infoTrack.distanceMeters > 0
                      ? infoTrack.distanceMeters
                      : polylineTotalLengthMeters(infoTrack.points);
                  const multi = formatDistanceMulti(totalM);
                  const straightM = polylineStraightSpanMeters(infoTrack.points);
                  const sinuosity = polylineSinuosityRatio(infoTrack.points);
                  const featureTypeLabel = infoTrack.attributes?.featureType
                    ? String(infoTrack.attributes.featureType)
                    : 'Line / Track';
                  const styleOpt = LINE_STYLE_OPTIONS.find(
                    (o) => o.id === (infoTrack.lineStyle ?? 'solid')
                  );
                  return (
                    <div className="text-slate-900 text-xs space-y-1.5 p-0.5 min-w-[215px]">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-semibold min-w-0">
                          <span
                            className="w-3.5 h-1 rounded-full shrink-0"
                            style={{ backgroundColor: infoTrack.color || '#38BDF8' }}
                          />
                          <span className="truncate">{infoTrack.name}</span>
                        </div>
                        <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-semibold shrink-0">
                          {featureTypeLabel}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 rounded bg-slate-100 px-2 py-1 text-[11px] font-mono">
                        <div>
                          <span className="text-slate-500">Length: </span>
                          <span className="font-semibold text-sky-700">
                            {formatDistance(totalM)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500">mi: </span>
                          <span className="font-semibold text-slate-800">
                            {multi.miles.toFixed(3)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500">Straight: </span>
                          <span className="text-slate-800">{formatDistance(straightM)}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Sinuosity: </span>
                          <span className="font-semibold text-amber-700">
                            {sinuosity !== null ? `${sinuosity.toFixed(2)}×` : '—'}
                          </span>
                        </div>
                        <div className="col-span-2 text-[10px] text-slate-600">
                          {infoTrack.points.length} pts · {Math.max(1, infoTrack.points.length - 1)}{' '}
                          seg · {styleOpt?.shortLabel ?? 'Solid'}
                        </div>
                      </div>

                      <div className="pt-0.5 flex flex-wrap items-center justify-end gap-1.5">
                        {onOpenSymbology && (
                          <button
                            type="button"
                            onClick={() => {
                              setInfoTrackState(null);
                              onOpenSymbology('track', undefined, infoTrack.id);
                            }}
                            className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-semibold cursor-pointer"
                          >
                            Style
                          </button>
                        )}
                        {onToggleEditLine && infoTrack.points.length >= 2 && (
                          <button
                            type="button"
                            onClick={() => {
                              setInfoTrackState(null);
                              onToggleEditLine(infoTrack.id);
                            }}
                            className="px-2 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-semibold cursor-pointer"
                          >
                            Edit Line
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (!map || infoTrack.points.length === 0) return;
                            let north = -90;
                            let south = 90;
                            let east = -180;
                            let west = 180;
                            for (const p of infoTrack.points) {
                              if (p.lat > north) north = p.lat;
                              if (p.lat < south) south = p.lat;
                              if (p.lng > east) east = p.lng;
                              if (p.lng < west) west = p.lng;
                            }
                            map.fitBounds({ north, south, east, west }, 40);
                          }}
                          className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-medium cursor-pointer"
                        >
                          Zoom to Fit
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </InfoWindow>
            )}

          {/* Draft Draw Line Feature (Road / River / Canal / Trail) + Segment Labels + Vertices */}
          {mode === 'draw_line' && displayLinePath.length >= 2 && (
            <>
              {(() => {
                const draftGoogleStyle = getGooglePolylineStyleProps(lineColor, 4, lineStyle);
                return (
                  <Polyline
                    path={displayLinePath}
                    strokeColor={lineColor}
                    strokeWeight={4}
                    strokeOpacity={draftGoogleStyle.strokeOpacity}
                    icons={draftGoogleStyle.icons ?? []}
                    zIndex={34}
                    clickable={false}
                  />
                );
              })()}
              {displayLinePath.length >= 3 && (
                <Polyline
                  path={[
                    displayLinePath[displayLinePath.length - 1],
                    displayLinePath[0],
                  ]}
                  strokeColor="#22C55E"
                  strokeWeight={2}
                  strokeOpacity={0}
                  icons={[
                    {
                      icon: {
                        path: 'M 0,-1 0,1',
                        strokeOpacity: 0.75,
                        strokeColor: '#22C55E',
                        scale: 2.2,
                      },
                      offset: '0',
                      repeat: '12px',
                    },
                  ]}
                  clickable={false}
                />
              )}
              {lineSegmentLabels.map((seg) => (
                <AdvancedMarker
                  key={`line-seg-lbl-${seg.index}`}
                  position={{ lat: seg.midLat, lng: seg.midLng }}
                  clickable={false}
                  zIndex={910}
                  anchorLeft="-50%"
                  anchorTop="-50%"
                >
                  <div className="px-1.5 py-0.5 rounded bg-[#0B0E17]/90 border border-cyan-400/70 text-[10px] font-mono-tabular font-semibold text-cyan-200 shadow pointer-events-none whitespace-nowrap">
                    {formatDistance(seg.lengthMeters)}
                  </div>
                </AdvancedMarker>
              ))}
            </>
          )}

          {mode === 'draw_line' &&
            lineDraftPoints.map((pt, idx) => {
              const isStart = idx === 0;
              const isEnd = idx === lineDraftPoints.length - 1 && lineDraftPoints.length > 1;
              const canCloseHere =
                isStart && displayLinePath.length >= 3 && Boolean(onCloseLineToPolygon);
              return (
                <AdvancedMarker
                  key={`draw-line-node-${idx}`}
                  position={{ lat: pt.lat, lng: pt.lng }}
                  draggable={true}
                  clickable={true}
                  zIndex={945}
                  anchorLeft="-50%"
                  anchorTop="-50%"
                  title={
                    canCloseHere
                      ? 'L1 · Click to close line to polygon · Drag to adjust'
                      : `L${idx + 1} · Drag to adjust · Right-click to remove`
                  }
                  onClick={() => {
                    if (canCloseHere) {
                      onCloseLineToPolygon?.();
                    }
                  }}
                  onDragEnd={(e) => {
                    if (!e.latLng) return;
                    onMoveLinePoint?.(idx, e.latLng.lat(), e.latLng.lng());
                  }}
                >
                  <div
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onDeleteLinePoint?.(idx);
                    }}
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: '9999px',
                      background: isStart ? '#052e16' : isEnd ? '#083344' : '#0F172A',
                      border: `2px solid ${isStart ? '#22C55E' : lineColor}`,
                      color: isStart ? '#22C55E' : '#E0F2FE',
                      fontSize: 10,
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: canCloseHere ? 'pointer' : 'grab',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.75)',
                    }}
                  >
                    L{idx + 1}
                  </div>
                </AdvancedMarker>
              );
            })}

          {/* Live Recording GPS Track */}
          {effectiveLayerVisibility.tracks && activeTrackPoints.length >= 2 && (
            <Polyline
              path={activeTrackPoints.map((p) => ({ lat: p.lat, lng: p.lng }))}
              strokeColor={activeTrackColor}
              strokeWeight={4}
              strokeOpacity={0.95}
              clickable={false}
            />
          )}

          {/* Draft Route Tracing Polyline (Road-snapped with all curves or direct) & Draggable Nodes */}
          {displayTracePath.length >= 2 && (
            <Polyline
              path={displayTracePath.map((p) => ({ lat: p.lat, lng: p.lng }))}
              strokeColor={activeTrackColor || '#38BDF8'}
              strokeWeight={roadSnapEnabled ? 4.5 : 3.5}
              strokeOpacity={0.95}
              clickable={false}
            />
          )}

          {mode === 'trace_route' && displayTracePath.length >= 3 && (
            <Polyline
              path={[
                {
                  lat: displayTracePath[displayTracePath.length - 1].lat,
                  lng: displayTracePath[displayTracePath.length - 1].lng,
                },
                {
                  lat: displayTracePath[0].lat,
                  lng: displayTracePath[0].lng,
                },
              ]}
              strokeColor="#22C55E"
              strokeWeight={2.2}
              strokeOpacity={0}
              icons={[
                {
                  icon: {
                    path: 'M 0,-1 0,1',
                    strokeOpacity: 0.85,
                    strokeColor: '#22C55E',
                    scale: 2.5,
                  },
                  offset: '0',
                  repeat: '12px',
                },
              ]}
              clickable={false}
            />
          )}

          {tracePoints.map((pt, idx) => {
            const isStart = idx === 0;
            const isEnd = idx === tracePoints.length - 1 && tracePoints.length > 1;
            const canCloseHere = isStart && displayTracePath.length >= 3 && Boolean(onCloseTraceToPolygon);
            const stroke = activeTrackColor || '#38BDF8';
            return (
              <AdvancedMarker
                key={`trace-node-${idx}`}
                position={{ lat: pt.lat, lng: pt.lng }}
                draggable={true}
                clickable={true}
                zIndex={940}
                anchorLeft="-50%"
                anchorTop="-50%"
                title={
                  canCloseHere
                    ? 'T1 · Click to close path to polygon · Drag to adjust'
                    : `T${idx + 1} · Drag to adjust · Right-click to remove`
                }
                onClick={() => {
                  if (canCloseHere) {
                    onCloseTraceToPolygon?.();
                  }
                }}
                onDragEnd={(e) => {
                  if (!e.latLng) return;
                  onMoveTracePoint(idx, e.latLng.lat(), e.latLng.lng());
                }}
              >
                <div
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onDeleteTracePoint(idx);
                  }}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: '9999px',
                    background: isStart ? '#052e16' : isEnd ? '#0c4a6e' : '#0F172A',
                    border: `2px solid ${isStart ? '#22C55E' : stroke}`,
                    color: isStart ? '#22C55E' : '#38BDF8',
                    fontSize: 10,
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: canCloseHere ? 'pointer' : 'grab',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.75)',
                  }}
                >
                  T{idx + 1}
                </div>
              </AdvancedMarker>
            );
          })}

          {/* Saved Polygons + Area Centroid Badges + Vertex Edit Mode */}
          {effectiveLayerVisibility.polygons &&
            polygons.map((poly) => {
              if (poly.visible === false || poly.vertices.length < 3) return null;
            const isEditing = mode === 'edit_polygon' && editingPolygonId === poly.id;
            const isCutTarget = mode === 'cut_polygon' && cutTargetPolygonId === poly.id;
            const isJoinSelected = mode === 'join_polygons' && joinPolygonIds.includes(poly.id);
            const centroid = polygonCentroid(poly.vertices);
            const allowPolyClick =
              mode === 'navigate' ||
              mode === 'edit_polygon' ||
              mode === 'join_polygons' ||
              (mode === 'cut_polygon' && !cutTargetPolygonId);

            return (
              <React.Fragment key={poly.id}>
                <InteractivePolygon
                  paths={poly.vertices}
                  strokeColor={
                    isCutTarget
                      ? '#FB7185'
                      : isJoinSelected
                        ? '#38BDF8'
                        : poly.strokeColor || '#FACC15'
                  }
                  strokeWeight={isEditing || isCutTarget || isJoinSelected ? 3.5 : 2.5}
                  strokeOpacity={0.95}
                  fillColor={
                    isCutTarget
                      ? '#F43F5E'
                      : isJoinSelected
                        ? '#0EA5E9'
                        : poly.fillColor || '#22C55E'
                  }
                  fillOpacity={
                    isJoinSelected
                      ? 0.42
                      : isCutTarget
                        ? 0.28
                        : mode === 'cut_polygon' && cutTargetPolygonId
                          ? 0.1
                          : (poly.fillOpacity ?? 0.25)
                  }
                  clickable={allowPolyClick}
                  onClick={(ev) => {
                    if (mode === 'join_polygons') {
                      onToggleJoinPolygon?.(poly.id);
                      return;
                    }
                    if (mode === 'cut_polygon' && !cutTargetPolygonId) {
                      onSelectCutTarget?.(poly.id);
                      return;
                    }
                    if (allowPolyClick) {
                      armDblZoomSuppress();
                      if (
                        onOpenSymbology &&
                        checkDoubleTap(tapTrackerRef.current, `poly:${poly.id}`)
                      ) {
                        openSymbologyFromGesture('polygon', poly.id);
                        return;
                      }
                      onSelectPolygon(poly);
                      setInfoWaypointId(null);
                      setInfoTrackState(null);
                      const pos = ev.latLng
                        ? { lat: ev.latLng.lat(), lng: ev.latLng.lng() }
                        : centroid;
                      if (pos) {
                        setInfoPolygonState({ id: poly.id, position: pos });
                      }
                    }
                  }}
                  onDblClick={(ev) => {
                    ev.stop?.();
                    if (mode === 'navigate' || mode === 'edit_polygon') {
                      openSymbologyFromGesture('polygon', poly.id);
                    }
                  }}
                  onLongPress={() => {
                    if (mode === 'navigate' || mode === 'edit_polygon') {
                      openSymbologyFromGesture('polygon', poly.id);
                    }
                  }}
                />

                {mode === 'join_polygons' && isJoinSelected && centroid && (
                  <AdvancedMarker
                    position={{ lat: centroid.lat, lng: centroid.lng }}
                    clickable={false}
                    zIndex={700}
                    anchorLeft="-50%"
                    anchorTop="-50%"
                  >
                    <div className="px-1.5 py-0.5 rounded-full bg-sky-600 border border-white text-[10px] font-bold text-white shadow pointer-events-none">
                      ✓
                    </div>
                  </AdvancedMarker>
                )}

                {isEditing &&
                  poly.vertices.map((v, idx) => {
                    const nextV = poly.vertices[(idx + 1) % poly.vertices.length];
                    const midLat = (v.lat + nextV.lat) / 2;
                    const midLng = (v.lng + nextV.lng) / 2;
                    return (
                      <React.Fragment key={`${poly.id}-edit-${idx}`}>
                        <AdvancedMarker
                          position={{ lat: v.lat, lng: v.lng }}
                          draggable={true}
                          clickable={true}
                          zIndex={900}
                          anchorLeft="-50%"
                          anchorTop="-50%"
                          title={`V${idx + 1} · Drag to move · Click to delete`}
                          onDragEnd={(e) => {
                            if (!e.latLng) return;
                            onMoveEditingVertex(
                              poly.id,
                              idx,
                              e.latLng.lat(),
                              e.latLng.lng(),
                              map?.getZoom() ?? zoomLevel
                            );
                          }}
                          onClick={() => {
                            if (poly.vertices.length > 3) {
                              onDeleteEditingVertex(poly.id, idx);
                            }
                          }}
                        >
                          <div
                            className="gps-vertex-label"
                            style={{ width: 24, height: 24, cursor: 'grab' }}
                          >
                            V{idx + 1}
                          </div>
                        </AdvancedMarker>

                        <AdvancedMarker
                          position={{ lat: midLat, lng: midLng }}
                          clickable={true}
                          zIndex={850}
                          anchorLeft="-50%"
                          anchorTop="-50%"
                          title="Insert vertex here"
                          onClick={() =>
                            onInsertEditingVertex(
                              poly.id,
                              idx,
                              midLat,
                              midLng,
                              map?.getZoom() ?? zoomLevel
                            )
                          }
                        >
                          <div
                            style={{
                              width: 20,
                              height: 20,
                              borderRadius: '9999px',
                              background: '#0F172A',
                              border: '1.5px solid #38BDF8',
                              color: '#38BDF8',
                              fontSize: 12,
                              fontWeight: 700,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                              boxShadow: '0 1px 4px rgba(0,0,0,0.6)',
                            }}
                          >
                            +
                          </div>
                        </AdvancedMarker>
                      </React.Fragment>
                    );
                  })}
              </React.Fragment>
            );
          })}

          {/* Survey Area Polygon Details InfoWindow (Only Shown When Clicked) */}
          {infoPolygon &&
            infoPolygonState &&
            (mode === 'navigate' || mode === 'edit_polygon') && (
              <InfoWindow
                position={infoPolygonState.position}
                maxWidth={270}
                onCloseClick={() => setInfoPolygonState(null)}
              >
                {(() => {
                  const metrics = formatAreaMetrics(infoPolygon.areaSqMeters);
                  const attrEntries = infoPolygon.attributes
                    ? Object.entries(infoPolygon.attributes)
                        .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
                        .slice(0, 4)
                    : [];
                  return (
                    <div className="text-slate-900 text-xs space-y-1.5 p-0.5 min-w-[205px]">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <span
                          className="w-3 h-3 rounded-xs border shrink-0"
                          style={{
                            backgroundColor: infoPolygon.fillColor || '#22C55E',
                            borderColor: infoPolygon.strokeColor || '#FACC15',
                          }}
                        />
                        <span className="truncate">{infoPolygon.name}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 rounded bg-slate-100 px-2 py-1 text-[11px] font-mono">
                        <div>
                          <span className="text-slate-500">Area: </span>
                          <span className="font-semibold text-emerald-700">
                            {formatCompactArea(infoPolygon.areaSqMeters)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500">ha: </span>
                          <span className="font-semibold text-emerald-700">
                            {metrics.hectares.toFixed(3)}
                          </span>
                        </div>
                        <div className="col-span-2">
                          <span className="text-slate-500">Perim: </span>
                          <span className="text-slate-800">
                            {formatDistance(infoPolygon.perimeterMeters)}
                          </span>
                          <span className="text-slate-400">
                            {' '}
                            · {infoPolygon.vertices.length} pts
                          </span>
                        </div>
                      </div>
                      {infoPolygon.description && (
                        <p className="text-[11px] text-slate-600 leading-snug">
                          {infoPolygon.description}
                        </p>
                      )}
                      {attrEntries.length > 0 && (
                        <div className="space-y-0.5 border-t border-slate-200 pt-1 text-[10px]">
                          {attrEntries.map(([k, v]) => (
                            <div key={k} className="flex items-center justify-between gap-2">
                              <span className="text-slate-500 truncate">{k}:</span>
                              <span className="font-mono text-slate-800 truncate">{String(v)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="pt-0.5 flex flex-wrap items-center justify-end gap-1.5">
                        {onAnalyzePolygon && (
                          <button
                            type="button"
                            onClick={() => {
                              setInfoPolygonState(null);
                              onAnalyzePolygon(infoPolygon.id);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>Analyze</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (!map || infoPolygon.vertices.length === 0) return;
                            let north = -90;
                            let south = 90;
                            let east = -180;
                            let west = 180;
                            for (const v of infoPolygon.vertices) {
                              if (v.lat > north) north = v.lat;
                              if (v.lat < south) south = v.lat;
                              if (v.lng > east) east = v.lng;
                              if (v.lng < west) west = v.lng;
                            }
                            map.fitBounds({ north, south, east, west }, 40);
                          }}
                          className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-medium cursor-pointer"
                        >
                          Zoom to Fit
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </InfoWindow>
            )}

          {/* Cut Polygon Split Preview & Interactive Cut Polyline */}
          {mode === 'cut_polygon' &&
            cutPreviewPieces.length >= 2 &&
            cutPreviewPieces.map((piece, idx) => (
              <Polygon
                key={`cut-preview-${idx}`}
                paths={piece}
                strokeColor="#22D3EE"
                strokeWeight={2.5}
                strokeOpacity={0.95}
                fillColor={idx % 2 === 0 ? '#22D3EE' : '#F43F5E'}
                fillOpacity={0.18}
                clickable={false}
              />
            ))}

          {mode === 'cut_polygon' && cutLinePoints.length >= 2 && (
            <Polyline
              path={cutLinePoints}
              strokeColor="#FB7185"
              strokeWeight={3.5}
              strokeOpacity={0.95}
              clickable={false}
            />
          )}

          {mode === 'cut_polygon' &&
            cutLinePoints.map((pt, idx) => (
              <AdvancedMarker
                key={`cut-pt-${idx}`}
                position={{ lat: pt.lat, lng: pt.lng }}
                draggable={true}
                clickable={true}
                zIndex={960}
                anchorLeft="-50%"
                anchorTop="-50%"
                title={`Cut Point C${idx + 1} · Drag to move · Right-click to delete`}
                onDragEnd={(e) => {
                  if (!e.latLng) return;
                  onMoveCutPoint?.(idx, e.latLng.lat(), e.latLng.lng());
                }}
              >
                <div
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onDeleteCutPoint?.(idx);
                  }}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: '9999px',
                    background: '#4C0519',
                    border: '2px solid #FB7185',
                    color: '#FFE4E6',
                    fontSize: 10,
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'grab',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.75)',
                  }}
                >
                  C{idx + 1}
                </div>
              </AdvancedMarker>
            ))}

          {/* Join Polygons Live Merged Preview */}
          {mode === 'join_polygons' && joinPreviewVertices.length >= 3 && (
            <Polygon
              paths={joinPreviewVertices}
              strokeColor="#10B981"
              strokeWeight={3.5}
              strokeOpacity={1}
              fillColor="#10B981"
              fillOpacity={0.22}
              clickable={false}
            />
          )}

          {/* Draft Polygon */}
          {draftVertices.length >= 3 && (
            <Polygon
              paths={draftVertices}
              strokeColor="#FACC15"
              strokeWeight={2.5}
              strokeOpacity={0.95}
              fillColor="#22C55E"
              fillOpacity={0.22}
              clickable={false}
            />
          )}
          {draftVertices.length === 2 && (
            <Polyline
              path={draftVertices}
              strokeColor="#FACC15"
              strokeWeight={2.5}
              strokeOpacity={0.95}
              clickable={false}
            />
          )}
          {draftVertices.map((v, idx) => {
            const isFirst = idx === 0;
            return (
              <AdvancedMarker
                key={`draft-v-${idx}`}
                position={{ lat: v.lat, lng: v.lng }}
                draggable={true}
                clickable={true}
                zIndex={950}
                anchorLeft="-50%"
                anchorTop="-50%"
                title={
                  isFirst && draftVertices.length >= 3
                    ? 'V1 · Click to Close Polygon or Drag to Move'
                    : `V${idx + 1} · Drag to move · Right-click to delete`
                }
                onDragEnd={(e) => {
                  if (!e.latLng) return;
                  onMoveDraftVertex(
                    idx,
                    e.latLng.lat(),
                    e.latLng.lng(),
                    map?.getZoom() ?? zoomLevel
                  );
                }}
                onClick={() => {
                  if (isFirst && draftVertices.length >= 3) {
                    onFinishDraftPolygon();
                  }
                }}
              >
                <div
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onDeleteDraftVertex(idx);
                  }}
                  className="gps-vertex-label"
                  style={{
                    width: 26,
                    height: 26,
                    cursor: 'grab',
                    ...(isFirst && draftVertices.length >= 3
                      ? {
                          borderColor: '#22C55E',
                          color: '#22C55E',
                          background: '#052e16',
                        }
                      : {}),
                  }}
                >
                  V{idx + 1}
                </div>
              </AdvancedMarker>
            );
          })}

          {/* Auto-Snap Border Preview & Common-Border Trace Path */}
          {snapPreview?.hit && (
            <>
              {mode === 'draw_polygon' &&
                draftVertices.length > 0 &&
                snapPreview.tracedVertices.length >= 1 && (
                  <Polyline
                    path={[
                      draftVertices[draftVertices.length - 1],
                      ...snapPreview.tracedVertices,
                    ]}
                    strokeColor="#22D3EE"
                    strokeWeight={3}
                    strokeOpacity={0.9}
                    clickable={false}
                  />
                )}
              <AdvancedMarker
                position={{ lat: snapPreview.hit.lat, lng: snapPreview.hit.lng }}
                clickable={false}
                zIndex={995}
                anchorLeft="-50%"
                anchorTop="-50%"
              >
                <div className="relative pointer-events-none flex items-center justify-center">
                  <div
                    className={`w-6 h-6 rounded-full border-2 shadow-[0_0_12px_rgba(34,211,238,0.85)] ${
                      snapPreview.hit.kind === 'vertex'
                        ? 'border-cyan-300 bg-cyan-400/25'
                        : 'border-amber-300 bg-amber-400/25'
                    }`}
                  />
                  <div className="absolute -top-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-slate-950/95 border border-cyan-400/80 text-[10px] font-semibold text-cyan-200 whitespace-nowrap shadow">
                    {snapPreview.hit.kind === 'vertex' ? 'Snap Corner' : 'Snap Border'} ·{' '}
                    {snapPreview.hit.polygonName}
                    {snapPreview.tracedVertices.length > 1
                      ? ` (+${snapPreview.tracedVertices.length - 1} border)`
                      : ''}
                  </div>
                </div>
              </AdvancedMarker>
            </>
          )}

          {/* Committed Freehand & Shape Drawings */}
          {effectiveLayerVisibility.drawings &&
            mapDrawings.map((d) => {
            const eraserActive = mode === 'draw' && drawSubMode === 'eraser';
            if (d.closed && d.points.length >= 3) {
              return (
                <Polygon
                  key={d.id}
                  paths={d.points}
                  strokeColor={d.color}
                  strokeWeight={d.weight}
                  strokeOpacity={0.95}
                  fillColor={d.color}
                  fillOpacity={d.fillOpacity}
                  clickable={eraserActive}
                  onClick={() => {
                    if (eraserActive) onDeleteDrawing?.(d.id);
                  }}
                />
              );
            }
            if (d.points.length >= 2) {
              const tip = d.points[d.points.length - 1];
              const arrowDeg = d.tool === 'arrow' ? computeStrokeEndArrowDeg(d.points) : null;
              return (
                <React.Fragment key={d.id}>
                  <Polyline
                    path={d.points}
                    strokeColor={d.color}
                    strokeWeight={d.weight}
                    strokeOpacity={0.95}
                    clickable={eraserActive}
                    onClick={() => {
                      if (eraserActive) onDeleteDrawing?.(d.id);
                    }}
                  />
                  {arrowDeg !== null && (
                    <AdvancedMarker
                      position={{ lat: tip.lat, lng: tip.lng }}
                      clickable={eraserActive}
                      zIndex={890}
                      anchorLeft="-50%"
                      anchorTop="-50%"
                      onClick={() => {
                        if (eraserActive) onDeleteDrawing?.(d.id);
                      }}
                    >
                      <svg
                        width="24"
                        height="24"
                        viewBox="0 0 24 24"
                        style={{
                          transform: `rotate(${arrowDeg}deg)`,
                          cursor: eraserActive ? 'pointer' : 'default',
                        }}
                      >
                        <polygon points="12,12 1,6 3.5,12 1,18" fill={d.color} />
                      </svg>
                    </AdvancedMarker>
                  )}
                </React.Fragment>
              );
            }
            return null;
          })}

          {/* Live Places & Map Info Markers */}
          {effectiveLayerVisibility.livePoiInfo &&
            livePois.map((poi) => {
              const style = GOOGLE_LIVE_POI_STYLE[poi.kind] ?? GOOGLE_LIVE_POI_STYLE.civic;
              return (
                <AdvancedMarker
                  key={poi.id}
                  position={{ lat: poi.lat, lng: poi.lng }}
                  zIndex={760}
                  onClick={() => setSelectedLivePoi(poi)}
                  title={`${poi.name} (${poi.categoryLabel})`}
                >
                  <div
                    className="w-5 h-5 rounded-full border-2 border-white text-white flex items-center justify-center text-[10px] font-bold shadow cursor-pointer"
                    style={{ backgroundColor: style.bg }}
                  >
                    {style.glyph}
                  </div>
                </AdvancedMarker>
              );
            })}

          {effectiveLayerVisibility.livePoiInfo && selectedLivePoi && (
            <InfoWindow
              position={{ lat: selectedLivePoi.lat, lng: selectedLivePoi.lng }}
              maxWidth={260}
              onCloseClick={() => setSelectedLivePoi(null)}
            >
              <div className="p-1 text-slate-900 text-xs max-w-[240px]">
                <div className="font-bold text-slate-900">{selectedLivePoi.name}</div>
                <div className="text-[10px] uppercase tracking-wider font-semibold text-amber-700 mt-0.5">
                  {selectedLivePoi.categoryLabel}
                </div>
                {selectedLivePoi.address && (
                  <div className="text-[11px] text-slate-700 mt-1">{selectedLivePoi.address}</div>
                )}
                {selectedLivePoi.phone && (
                  <div className="text-[11px] text-blue-700 mt-0.5">
                    <a href={`tel:${selectedLivePoi.phone}`} className="underline">
                      {selectedLivePoi.phone}
                    </a>
                  </div>
                )}
                {selectedLivePoi.openingHours && (
                  <div className="text-[10px] text-slate-600 mt-0.5">
                    Hours: {selectedLivePoi.openingHours}
                  </div>
                )}
                {selectedLivePoi.elevation && (
                  <div className="text-[10px] text-emerald-700 mt-0.5">
                    Elev: {selectedLivePoi.elevation}
                  </div>
                )}
                <div className="text-[10px] font-mono text-slate-500 mt-1">
                  {selectedLivePoi.lat.toFixed(5)}, {selectedLivePoi.lng.toFixed(5)}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (onSaveSearchAsWaypoint) {
                      onSaveSearchAsWaypoint({
                        id: selectedLivePoi.id,
                        title: selectedLivePoi.name,
                        subtitle: [
                          selectedLivePoi.categoryLabel,
                          selectedLivePoi.address,
                          selectedLivePoi.phone,
                        ]
                          .filter(Boolean)
                          .join(' · '),
                        lat: selectedLivePoi.lat,
                        lng: selectedLivePoi.lng,
                        source: 'osm',
                      });
                    } else {
                      onMapAddWaypoint(selectedLivePoi.lat, selectedLivePoi.lng);
                    }
                    setSelectedLivePoi(null);
                  }}
                  className="mt-2 w-full py-1 px-2 rounded bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer hover:bg-emerald-500"
                >
                  + Save as Waypoint
                </button>
              </div>
            </InfoWindow>
          )}

          {/* Survey Waypoint Markers */}
          {effectiveLayerVisibility.waypoints &&
            waypoints.map((wp) => {
              const wpStyle = resolveWaypointStyleFromRule(wp, waypointSymbologyRule);
              return (
                <WaypointMarkerItem
                  key={wp.id}
                  waypoint={wp}
                  isSelected={wp.id === selectedWaypointId}
                  showLabel={effectiveLayerVisibility.waypointLabels}
                  resolvedColor={wpStyle.color}
                  resolvedSymbol={wpStyle.symbol}
                  resolvedMarkerSize={wpStyle.markerSize}
                  infoOpen={
                    effectiveLayerVisibility.waypoints &&
                    infoWaypointId === wp.id &&
                    mode !== 'draw_polygon' &&
                    mode !== 'draw_line' &&
                    mode !== 'trace_route' &&
                    mode !== 'draw'
                  }
                  onCloseInfo={() => setInfoWaypointId(null)}
                  onClickMarker={handleWaypointMarkerClick}
                  onDblClickMarker={(targetWp) => {
                    if (mode === 'navigate' || mode === 'edit_polygon') {
                      openSymbologyFromGesture('waypoint', targetWp.id);
                    }
                  }}
                  onLongPressMarker={(targetWp) => {
                    if (mode === 'navigate' || mode === 'edit_polygon') {
                      openSymbologyFromGesture('waypoint', targetWp.id);
                    }
                  }}
                  onZoomToWaypoint={(lat, lng) => {
                    if (!map) return;
                    map.panTo({ lat, lng });
                    map.setZoom(18);
                  }}
                />
              );
            })}

          {/* Blue GPS Current Position Marker + Accuracy Circle */}
          {effectiveLayerVisibility.gpsMarker &&
            telemetry.latitude !== null &&
            telemetry.longitude !== null && (
            <>
              {telemetry.accuracy !== null && telemetry.accuracy > 0 && (
                <Circle
                  center={{ lat: telemetry.latitude, lng: telemetry.longitude }}
                  radius={telemetry.accuracy}
                  strokeColor="#38BDF8"
                  strokeWeight={1.2}
                  strokeOpacity={0.55}
                  fillColor="#0EA5E9"
                  fillOpacity={0.14}
                  clickable={false}
                />
              )}
              <AdvancedMarker
                position={{ lat: telemetry.latitude, lng: telemetry.longitude }}
                clickable={false}
                zIndex={1000}
                anchorLeft="-50%"
                anchorTop="-50%"
                title={
                  telemetry.status === 'manual' ? 'Manual Position' : 'Current GPS Position'
                }
              >
                <div
                  style={{
                    position: 'relative',
                    width: 26,
                    height: 26,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transform: heading !== null ? `rotate(${heading}deg)` : undefined,
                  }}
                >
                  {heading !== null && (
                    <div
                      style={{
                        position: 'absolute',
                        top: -8,
                        left: '50%',
                        marginLeft: -5,
                        width: 0,
                        height: 0,
                        borderLeft: '5px solid transparent',
                        borderRight: '5px solid transparent',
                        borderBottom: '8px solid #38BDF8',
                      }}
                    />
                  )}
                  <div
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: '9999px',
                      background: '#0EA5E9',
                      border: '3px solid #FFFFFF',
                      boxShadow:
                        '0 0 0 2px rgba(14,165,233,0.45),0 2px 8px rgba(0,0,0,0.6)',
                    }}
                  />
                </div>
              </AdvancedMarker>
            </>
          )}

          {/* Travel Navigation Route Overlay (From A -> To B) */}
          {travelRoute && travelRoute.points.length >= 2 && (
            <>
              <Polyline
                path={travelRoute.points.map((p) => ({ lat: p.lat, lng: p.lng }))}
                strokeColor={travelRoute.isSos ? '#991B1B' : '#0369A1'}
                strokeWeight={travelRoute.isSos ? 9 : 8}
                strokeOpacity={0.92}
                zIndex={42}
                clickable={false}
              />
              <Polyline
                path={travelRoute.points.map((p) => ({ lat: p.lat, lng: p.lng }))}
                strokeColor={travelRoute.isSos ? '#F87171' : '#22D3EE'}
                strokeWeight={4.5}
                strokeOpacity={1}
                zIndex={43}
                clickable={false}
              />
              {travelRoute.steps[navActiveStepIndex] && (
                <AdvancedMarker
                  position={{
                    lat: travelRoute.steps[navActiveStepIndex].lat,
                    lng: travelRoute.steps[navActiveStepIndex].lng,
                  }}
                  clickable={false}
                  zIndex={972}
                  anchorLeft="-50%"
                  anchorTop="-50%"
                >
                  <div className="w-4 h-4 rounded-full bg-amber-400 border-2 border-white shadow-lg pointer-events-none" />
                </AdvancedMarker>
              )}
              <AdvancedMarker
                position={{ lat: travelRoute.from.lat, lng: travelRoute.from.lng }}
                clickable={false}
                zIndex={975}
                anchorLeft="-50%"
                anchorTop="-50%"
                title={`From: ${travelRoute.from.label}`}
              >
                <div className="w-6 h-6 rounded-full bg-emerald-600 border-2 border-white text-white text-[11px] font-bold flex items-center justify-center shadow-lg pointer-events-none">
                  A
                </div>
              </AdvancedMarker>
              <AdvancedMarker
                position={{ lat: travelRoute.to.lat, lng: travelRoute.to.lng }}
                clickable={false}
                zIndex={975}
                anchorLeft="-50%"
                anchorTop="-50%"
                title={`To: ${travelRoute.to.label}`}
              >
                <div
                  className={`h-6 rounded-full border-2 border-white text-white font-bold flex items-center justify-center shadow-lg pointer-events-none ${
                    travelRoute.isSos
                      ? 'px-1.5 bg-red-600 text-[10px] tracking-wide'
                      : 'w-6 bg-rose-600 text-[11px]'
                  }`}
                >
                  {travelRoute.isSos ? 'SOS' : 'B'}
                </div>
              </AdvancedMarker>
            </>
          )}

          {/* Searched Location Result Pin */}
          {searchedLocation && (
            <AdvancedMarker
              position={{ lat: searchedLocation.lat, lng: searchedLocation.lng }}
              clickable={false}
              zIndex={935}
              anchorLeft="-50%"
              anchorTop="-100%"
              title={searchedLocation.title}
            >
              <div className="flex flex-col items-center pointer-events-none">
                <div className="mb-1 px-2 py-0.5 rounded bg-[#0B0E17]/95 border border-emerald-400/80 text-[10px] font-semibold text-emerald-200 shadow-lg max-w-[180px] truncate">
                  {searchedLocation.title}
                </div>
                <div className="w-7 h-7 rounded-full bg-emerald-500 border-2 border-white shadow-lg flex items-center justify-center">
                  <Search className="w-3.5 h-3.5 text-white" />
                </div>
                <div className="w-2 h-2 rotate-45 bg-emerald-500 border-r-2 border-b-2 border-white -mt-1.5" />
              </div>
            </AdvancedMarker>
          )}
        </GoogleMap>
      </div>

      {/* API Loading Progress Chip */}
      {(apiStatus === APILoadingStatus.LOADING || apiStatus === APILoadingStatus.NOT_LOADED) && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-[460] inline-flex items-center gap-2 rounded-lg bg-[#0B0E17]/92 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 shadow-lg">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
          <span>Loading Google Maps…</span>
        </div>
      )}

      {/* Compact Non-Blocking Quota Action Pill */}
      {quotaExceeded &&
        !sdkErrorCode &&
        apiStatus !== APILoadingStatus.FAILED &&
        apiStatus !== APILoadingStatus.AUTH_FAILURE && (
          <div className="absolute bottom-3 right-3 z-[465] flex items-center gap-1.5 rounded-lg bg-[#0B0E17]/95 border border-amber-400/60 px-2.5 py-1.5 text-[11px] text-amber-100 shadow-xl backdrop-blur-sm">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span className="hidden sm:inline">Quota limit active</span>
            {onReloadProvider && (
              <button
                type="button"
                onClick={() => {
                  setSdkErrorCode(null);
                  onRetryGoogleMaps?.();
                  onReloadProvider();
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[10px] font-semibold text-slate-100 cursor-pointer"
                title="Retry Google Maps View"
              >
                <RotateCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
            <button
              type="button"
              onClick={onSwitchToOfflineMap}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-[10px] font-semibold text-white cursor-pointer"
            >
              <HardDrive className="w-3 h-3" />
              <span>Use Satellite / OSM</span>
            </button>
          </div>
        )}

      {/* Full centered card ONLY for hard SDK load failures; non-blocking dismissible notice when map canvas exists */}
      {(apiStatus === APILoadingStatus.FAILED ||
        apiStatus === APILoadingStatus.AUTH_FAILURE ||
        (sdkErrorCode !== null && !dismissedSdkError)) && (() => {
        const isHardFailure =
          apiStatus === APILoadingStatus.FAILED || apiStatus === APILoadingStatus.AUTH_FAILURE;
        return (
          <div
            className={
              isHardFailure
                ? 'absolute inset-0 z-[480] flex items-center justify-center bg-[#07090E]/90 backdrop-blur-xs p-4'
                : 'pointer-events-none absolute inset-x-0 bottom-3 z-[480] flex justify-center px-3'
            }
          >
            <div className="pointer-events-auto relative max-w-md w-full rounded-xl bg-[#0B0E17]/96 border border-amber-500/50 p-4 text-center space-y-2.5 shadow-2xl backdrop-blur-sm">
              {!isHardFailure && (
                <button
                  type="button"
                  onClick={() => setDismissedSdkError(true)}
                  aria-label="Dismiss Google Maps notice"
                  title="Dismiss notice and view map"
                  className="absolute top-2.5 right-2.5 w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <div className="mx-auto w-9 h-9 rounded-full bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-300">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="text-sm font-display font-semibold text-amber-300">
                {sdkErrorCode === 'OverQuotaMapError' || sdkErrorCode === 'QuotaExceededError'
                  ? 'Google Maps Platform Quota Reached'
                  : sdkErrorCode === 'BillingNotEnabledMapError'
                    ? 'Google Cloud Billing Required'
                    : sdkErrorCode === 'RefererNotAllowedMapError'
                      ? 'Domain Referrer Not Authorized'
                      : sdkErrorCode === 'ApiNotActivatedMapError'
                        ? 'Google Maps APIs Not Enabled'
                        : apiStatus === APILoadingStatus.AUTH_FAILURE ||
                            sdkErrorCode === 'InvalidKeyMapError' ||
                            sdkErrorCode === 'ExpiredKeyMapError'
                          ? 'Google Maps Key Authentication Error'
                          : 'This page cannot load Google Maps correctly'}
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {sdkErrorCode === 'OverQuotaMapError' || sdkErrorCode === 'QuotaExceededError' ? (
                  <>
                    The active API key exceeded its Google Maps quota (
                    <code className="px-1 py-0.5 rounded bg-slate-800 text-amber-200 font-mono">
                      OverQuotaMapError
                    </code>
                    ). Update billing or select a billed Cloud project key for unrestricted official Google Maps, or switch to the unrestricted Esri / Clarity / Sentinel-2 / OSM map below.
                  </>
                ) : sdkErrorCode === 'BillingNotEnabledMapError' ? (
                  <>
                    Enable Cloud Billing on the Google Cloud project linked to your API key to load official Google Maps cleanly, or use the unrestricted Esri / Clarity / Sentinel-2 / OSM map.
                  </>
                ) : sdkErrorCode === 'RefererNotAllowedMapError' ? (
                  <>
                    Authorize this app origin in your API key&apos;s HTTP referrer restrictions in Google Cloud Console Credentials, or switch to the unrestricted Esri / Clarity / Sentinel-2 / OSM map.
                  </>
                ) : sdkErrorCode === 'ApiNotActivatedMapError' ? (
                  <>
                    Enable <strong>Maps JavaScript API</strong>, <strong>Places API (New)</strong>, and <strong>Routes API</strong> in your Google Cloud project, or continue on the unrestricted Esri / Clarity / Sentinel-2 / OSM map.
                  </>
                ) : (
                  <>
                    Google Maps reported a key restriction (quota limit, billing status, or HTTP referrer). Switch to the unrestricted Esri / Clarity / Sentinel-2 / OSM map for uninterrupted surveying.
                  </>
                )}
              </p>
              {typeof window !== 'undefined' &&
                (sdkErrorCode === 'RefererNotAllowedMapError' ||
                  sdkErrorCode === 'MapLoadRejected' ||
                  sdkErrorCode === 'AuthFailure') && (
                  <div className="flex items-center justify-between gap-2 rounded bg-[#111722] border border-slate-700/80 px-2.5 py-1.5 text-[11px] font-mono text-slate-300">
                    <span className="truncate">{window.location.origin}/*</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(`${window.location.origin}/*`)
                          .then(() => {
                            setOriginCopied(true);
                            window.setTimeout(() => setOriginCopied(false), 1800);
                          })
                          .catch(() => {});
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-sky-300 shrink-0 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{originCopied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                )}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                {onReloadProvider && (
                  <button
                    type="button"
                    onClick={() => {
                      setSdkErrorCode(null);
                      setDismissedSdkError(false);
                      onRetryGoogleMaps?.();
                      onReloadProvider();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-slate-100 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Retry Google Maps</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSwitchToOfflineMap}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Use Unrestricted Satellite / OSM</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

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
                  ? 'bg-rose-400/85'
                  : mode === 'draw_line'
                    ? 'bg-cyan-400/85'
                    : mode === 'trace_route' || mode === 'pick_georef_map'
                      ? 'bg-sky-400/85'
                      : 'bg-yellow-300/85'
              }`}
            />
            <span
              className={`absolute h-7 w-[1.5px] ${
                mode === 'add_waypoint' || mode === 'cut_polygon'
                  ? 'bg-rose-400/85'
                  : mode === 'draw_line'
                    ? 'bg-cyan-400/85'
                    : mode === 'trace_route' || mode === 'pick_georef_map'
                      ? 'bg-sky-400/85'
                      : 'bg-yellow-300/85'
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
                    ? 'Tap Google Map roads or Drop at Crosshair to trace curves'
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
                      ? 'Tap Google Map or Drop at Crosshair · Common-border auto-snap active'
                      : 'Tap Google Map or Drop at Crosshair (min 3 vertices)'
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
                    ? 'Tap any polygon on Google Map to select it for cutting'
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
                    ? 'Tap 2 or more polygons on Google Map to select & merge'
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
              Tap Google Map or Drop at Crosshair to place Waypoint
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
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer shrink-0"
                title="Exit Waypoint Placement"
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
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer shrink-0"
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
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer shrink-0"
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
                onClick={() => applySearchResult(searchedLocation)}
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
              {activeLayer === 'satellite'
                ? 'Google Satellite'
                : activeLayer === 'terrain'
                  ? 'Google Terrain'
                  : 'Google Road'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const GoogleGpsMapViewport: React.FC<GoogleGpsMapViewportProps> = ({
  apiKey,
  quotaExceeded = false,
  onRetryGoogleMaps,
  ...rest
}) => {
  const [providerKey, setProviderKey] = useState(0);
  const trimmedKey = apiKey.trim();

  if (!trimmedKey) {
    return (
      <div
        className={`flex flex-col flex-1 w-full h-full ${
          rest.compact ? 'min-h-[220px]' : 'min-h-[300px]'
        } bg-[#07090E] text-slate-100 overflow-hidden`}
      >
        <div className="shrink-0 bg-[#0B0E17] border-b border-slate-800 px-3 py-2 flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-200">
            <Globe className="w-4 h-4 text-sky-400" />
            <span>Google Map View</span>
          </div>
          <button
            type="button"
            onClick={rest.onSwitchToOfflineMap}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#111722] border border-slate-700 hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-pointer"
          >
            <HardDrive className="w-3.5 h-3.5 text-amber-400" />
            <span>Switch to Satellite / OSM / Topo</span>
          </button>
        </div>
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-xl bg-[#0B0E17] border border-amber-500/40 p-5 text-center space-y-3 shadow-2xl">
            <div className="mx-auto w-10 h-10 rounded-full bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-300">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h2 className="text-sm font-display font-semibold text-amber-300">
              Google Maps API Key Not Configured
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Set{' '}
              <code className="px-1 py-0.5 rounded bg-slate-800 text-sky-300 font-mono">
                VITE_GOOGLE_MAPS_API_KEY
              </code>{' '}
              in the app environment to load Google Road, Hybrid/Satellite, Terrain, Places Search, and Road Curves. Meanwhile, full GPS surveying and satellite mapping remain active on the Satellite / Esri / OSM / Topo engine.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={rest.onSwitchToOfflineMap}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer"
              >
                <HardDrive className="w-3.5 h-3.5" />
                <span>Open Satellite / OSM / Topo Map</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <APIProvider
      key={providerKey}
      apiKey={trimmedKey}
      libraries={['marker', 'geometry', 'places', 'routes']}
      language="en"
      region="US"
    >
      <GoogleGpsMapInner
        {...rest}
        quotaExceeded={quotaExceeded}
        onRetryGoogleMaps={onRetryGoogleMaps}
        onReloadProvider={() => setProviderKey((k) => k + 1)}
      />
    </APIProvider>
  );
};
