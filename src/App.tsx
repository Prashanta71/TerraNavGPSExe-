import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type L from 'leaflet';
import {
  ChevronDown,
  Cloud,
  CloudOff,
  Compass,
  Crown,
  Download,
  HardDrive,
  HelpCircle,
  Layers,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Navigation,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Pentagon,
  Pin,
  PinOff,
  Redo2,
  Route,
  Spline,
  Table2,
  Undo2,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { LineDigitizerBar, QUICK_LINE_COLORS } from './components/LineDigitizerBar';
import { ArcGisImportModal } from './components/ArcGisImportModal';
import { KmlImportModal } from './components/KmlImportModal';
import { AttributeTableModal } from './components/AttributeTableModal';
import { BrandLogo } from './components/BrandLogo';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  GeometryConvertModal,
  type GeometryConvertMode,
} from './components/GeometryConvertModal';
import { getGoogleMapsApiKey, GoogleGpsMapViewport } from './components/GoogleGpsMapViewport';
import { GpsDashboardStrip } from './components/GpsDashboardStrip';
import { GpsMapViewport } from './components/GpsMapViewport';
import { HelpGuideModal, type HelpSectionId } from './components/HelpGuideModal';
import { LayerSymbologyModal } from './components/LayerSymbologyModal';
import { MapLayoutModal } from './components/MapLayoutModal';
import { ExportPanel } from './components/panels/ExportPanel';
import { ImageOverlayPanel } from './components/panels/ImageOverlayPanel';
import { OfflinePanel } from './components/panels/OfflinePanel';
import { PolygonsPanel } from './components/panels/PolygonsPanel';
import { TracksPanel, type GpsMotionPlaybackInfo } from './components/panels/TracksPanel';
import { WaypointsPanel } from './components/panels/WaypointsPanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PolygonLandAnalysisModal } from './components/PolygonLandAnalysisModal';
import { PremiumUpgradeModal } from './components/PremiumUpgradeModal';
import { SpatialAnalystModal } from './components/SpatialAnalystModal';
import { APP_BRAND, PREMIUM_CONFIG } from './config/premium';
import { useAppHistory, type AppHistorySnapshot } from './hooks/useAppHistory';
import { useAttributeSchemas } from './hooks/useAttributeSchemas';
import { useGeolocation } from './hooks/useGeolocation';
import { useImageOverlays } from './hooks/useImageOverlays';
import { useMapDrawings } from './hooks/useMapDrawings';
import { usePremiumEntitlement } from './hooks/usePremiumEntitlement';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { useSavedShapefiles } from './hooks/useSavedShapefiles';
import { useSurveyStore } from './hooks/useSurveyStore';
import type {
  CoordFormat,
  GeorefGcp,
  ImageOverlayBounds,
  LineDashStyle,
  LineFeatureCategory,
  LiveMapBlendLayer,
  MapDrawingStroke,
  MapInteractionMode,
  MapLayerId,
  MapLayerVisibility,
  PolygonVertex,
  SpatialLayerTarget,
  SpatialRasterOverlay,
  SurveyPolygon,
  SurveyTrack,
  TrackPoint,
  Waypoint,
  WaypointSymbol,
} from './types/gis';
import { TravelNavigationModal } from './components/TravelNavigationModal';
import { DEFAULT_MAP_LAYER_VISIBILITY, LINE_FEATURE_PRESETS } from './types/gis';
import {
  buildSingleShapefilePackage,
  exportSingleShapefileZip,
  triggerDownload,
  type GeneratedShapefilePackage,
  type SingleShapefileTarget,
} from './utils/gisExport';
import {
  cancelNavSpeech,
  computeNavProgress,
  fetchTravelRoute,
  formatDurationEta,
  formatSpokenDistance,
  speakNavInstruction,
  type NavEndpoint,
  type TravelRouteResult,
} from './utils/travelNavigation';
import {
  generateDocId,
  generateNextWaypointCode,
  geodesicDistanceMeters,
  geodesicPolygonAreaSqMeters,
  geodesicPolygonPerimeterMeters,
  polylineSinuosityRatio,
  polylineStraightSpanMeters,
  polylineTotalLengthMeters,
  trackDistanceMeters,
} from './utils/gisMath';
import type { BaseMapSosSearcher, SearchResultLocation } from './utils/locationSearch';
import {
  extractCurveAnchors,
  interpolateTrackPointsAlongSegment,
  resolvePathAcrossAnchors,
  samplePointAlongTrack,
  type RoadSegmentResolver,
  type RoadTravelMode,
} from './utils/roadRouting';
import { cutPolygonByPolyline, joinPolygons } from './utils/polygonOps';
import { snapPointToPolygons } from './utils/polygonSnap';
import {
  closePathToPolygonVertices,
  convertTracksToPolygons,
} from './utils/geometryConversion';
import type { SavedShapefileRecord } from './utils/savedShapefileCache';
import { parseShapefileZipBuffer, type ArcGisImportBundle } from './utils/shapefileImport';
import {
  applySymbologyToPolygons,
  applySymbologyToTracks,
  resolvePolygonColorFromRule,
  resolveTrackColorFromRule,
  resolveWaypointStyleFromRule,
  type LayerSymbologyRule,
  type SymbologyLayerTarget,
  type SymbologyMode,
} from './utils/layerSymbology';

type ConsoleTab = 'waypoints' | 'polygons' | 'tracks' | 'overlays' | 'export' | 'offline';
type MobileScreen = 'map' | 'gps' | 'survey' | 'table';

export default function App() {
  const isOnline = useOnlineStatus();
  const { telemetry, requestFix, setManualPosition, setSimulatedPosition, resumeLiveGps } =
    useGeolocation();
  const store = useSurveyStore();
  const attributeSchemaStore = useAttributeSchemas();
  const imageOverlayStore = useImageOverlays();
  const mapDrawingsStore = useMapDrawings();
  const savedShapefilesStore = useSavedShapefiles();
  const premiumEntitlement = usePremiumEntitlement();
  const [premiumModalOpen, setPremiumModalOpen] = useState(false);
  const [shapefileNotice, setShapefileNotice] = useState<string | null>(null);
  const shapefileNoticeTimerRef = useRef<number | null>(null);

  const mapsApiKey = getGoogleMapsApiKey();
  const initialQuotaFlag =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __GMP_QUOTA_EXCEEDED__?: boolean }).__GMP_QUOTA_EXCEEDED__);
  const [mapEngine, setMapEngine] = useState<'google' | 'offline'>(() => {
    try {
      sessionStorage.removeItem('terranav_gmp_quota_session_v1');
      localStorage.removeItem('terranav_google_degraded_v1');
      localStorage.removeItem('terranav_google_degraded_key_suffix_v1');
      const preferred = localStorage.getItem('terranav_preferred_map_engine_v1');
      if (preferred === 'mappls') {
        localStorage.removeItem('terranav_preferred_map_engine_v1');
      }
      if (mapsApiKey && preferred !== 'offline') {
        return 'google';
      }
    } catch {
      // Ignore storage access errors
    }
    return 'offline';
  });
  const [quotaExceeded, setQuotaExceeded] = useState(initialQuotaFlag);

  const [mobileScreen, setMobileScreen] = useState<MobileScreen>('map');
  const [surveyMapOpen, setSurveyMapOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<ConsoleTab>('waypoints');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [autoHideSurvey, setAutoHideSurvey] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('terranav_autohide_survey_v1');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [surveyQuickToolsOpen, setSurveyQuickToolsOpen] = useState<boolean>(false);
  const [directLineColorBarOpen, setDirectLineColorBarOpen] = useState<boolean>(false);
  const toggleDirectLineColorBar = useCallback(() => {
    setDirectLineColorBarOpen((v) => !v);
  }, []);
  const surveyQuickToolsRef = useRef<HTMLDivElement | null>(null);
  const toggleAutoHideSurvey = useCallback(() => {
    setAutoHideSurvey((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('terranav_autohide_survey_v1', String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);
  const autoHideSurveyConsole = useCallback(() => {
    setSurveyQuickToolsOpen(false);
    if (!autoHideSurvey) return;
    setSidebarOpen(false);
    setMobileScreen('map');
  }, [autoHideSurvey]);
  useEffect(() => {
    if (!surveyQuickToolsOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (
        surveyQuickToolsRef.current &&
        !surveyQuickToolsRef.current.contains(e.target as Node)
      ) {
        setSurveyQuickToolsOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSurveyQuickToolsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [surveyQuickToolsOpen]);
  const [activeLayer, setActiveLayer] = useState<MapLayerId>('satellite');
  const [layerVisibility, setLayerVisibility] = useState<MapLayerVisibility>(() => {
    try {
      const raw = localStorage.getItem('terranav_layer_visibility_v1');
      if (!raw) {
        localStorage.setItem('terranav_basemap_clean_v1', '1');
        return DEFAULT_MAP_LAYER_VISIBILITY;
      }
      const parsed = JSON.parse(raw) as Partial<MapLayerVisibility>;
      const merged: MapLayerVisibility = { ...DEFAULT_MAP_LAYER_VISIBILITY, ...parsed };
      if (localStorage.getItem('terranav_basemap_clean_v1') !== '1') {
        merged.liveRoads = false;
        merged.liveLocations = false;
        merged.livePoiInfo = false;
        localStorage.setItem('terranav_layer_visibility_v1', JSON.stringify(merged));
        localStorage.setItem('terranav_live_blend_layer_v1', 'none');
        localStorage.setItem('terranav_basemap_clean_v1', '1');
      }
      return merged;
    } catch {
      return DEFAULT_MAP_LAYER_VISIBILITY;
    }
  });
  const handleChangeLayerVisibility = useCallback((next: MapLayerVisibility) => {
    setLayerVisibility(next);
    try {
      localStorage.setItem('terranav_layer_visibility_v1', JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
    if (next.spatialOverlay) {
      setSpatialOverlay((prev) => (prev && !prev.visible ? { ...prev, visible: true } : prev));
    }
  }, []);
  const [liveBlendLayer, setLiveBlendLayer] = useState<LiveMapBlendLayer>(() => {
    try {
      const saved = localStorage.getItem('terranav_live_blend_layer_v1');
      if (
        saved === 'none' ||
        saved === 'street' ||
        saved === 'satellite' ||
        saved === 'terrain' ||
        saved === 'topo'
      ) {
        return saved;
      }
    } catch {
      // Ignore storage access errors
    }
    return 'none';
  });
  const [liveBlendOpacity, setLiveBlendOpacity] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('terranav_live_blend_opacity_v1');
      if (raw) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed >= 0.1 && parsed <= 0.95) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage access errors
    }
    return 0.5;
  });
  const handleChangeLiveBlendLayer = useCallback((next: LiveMapBlendLayer) => {
    setLiveBlendLayer(next);
    try {
      localStorage.setItem('terranav_live_blend_layer_v1', next);
    } catch {
      // Ignore storage quota errors
    }
  }, []);
  const handleChangeLiveBlendOpacity = useCallback((next: number) => {
    const clamped = Math.max(0.1, Math.min(0.95, next));
    setLiveBlendOpacity(clamped);
    try {
      localStorage.setItem('terranav_live_blend_opacity_v1', String(clamped));
    } catch {
      // Ignore storage quota errors
    }
  }, []);
  const handleOpenLayerPanel = useCallback(
    (target: 'waypoints' | 'polygons' | 'tracks' | 'overlays' | 'spatial') => {
      if (target === 'spatial') {
        handleOpenSpatialAnalyst(
          activeTab === 'polygons'
            ? 'polygon'
            : activeTab === 'tracks'
              ? 'track'
              : 'waypoint'
        );
        return;
      }
      setAttributeTableOpen(false);
      setActiveTab(target);
      setSidebarOpen(true);
      setMobileScreen('survey');
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeTab]
  );
  const [coordFormat, setCoordFormat] = useState<CoordFormat>('DD');
  const [mode, setMode] = useState<MapInteractionMode>('navigate');

  const [mapInstance, setMapInstance] = useState<L.Map | null>(null);
  const cameraRef = useRef<{ lat: number; lng: number; zoom: number; latSpan: number }>({
    lat: 20,
    lng: 0,
    zoom: 3,
    latSpan: 0.02,
  });
  const handleCameraSync = useCallback(
    (lat: number, lng: number, zoom: number, latSpan?: number) => {
      cameraRef.current = {
        lat,
        lng,
        zoom,
        latSpan: latSpan && latSpan > 0 ? latSpan : cameraRef.current.latSpan,
      };
    },
    []
  );
  const [focusTarget, setFocusTarget] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    ts: number;
  } | null>(null);
  const [focusBounds, setFocusBounds] = useState<(ImageOverlayBounds & { ts: number }) | null>(
    null
  );

  const [activeGeorefOverlayId, setActiveGeorefOverlayId] = useState<string | null>(null);
  const [preselectedClipPolygon, setPreselectedClipPolygon] = useState<{
    polygonId: string;
    ts: number;
  } | null>(null);
  const [draftGcps, setDraftGcps] = useState<GeorefGcp[]>([]);
  const [pickingGcpId, setPickingGcpId] = useState<string | null>(null);
  const [arcGisImportOpen, setArcGisImportOpen] = useState(false);
  const [kmlImportOpen, setKmlImportOpen] = useState(false);
  const [attributeTableOpen, setAttributeTableOpen] = useState(false);
  const [attributeTableLayer, setAttributeTableLayer] = useState<SpatialLayerTarget>('waypoint');
  const [spatialAnalystOpen, setSpatialAnalystOpen] = useState(false);
  const [polygonLandAnalysisOpen, setPolygonLandAnalysisOpen] = useState(false);
  const [polygonLandAnalysisTargetId, setPolygonLandAnalysisTargetId] = useState<string | null>(
    null
  );
  const [spatialLayer, setSpatialLayer] = useState<SpatialLayerTarget>('waypoint');
  const [spatialInitialFieldId, setSpatialInitialFieldId] = useState<string | undefined>(undefined);
  const [spatialOverlay, setSpatialOverlay] = useState<SpatialRasterOverlay | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpSection, setHelpSection] = useState<HelpSectionId>('spatial');
  const [mapLayoutOpen, setMapLayoutOpen] = useState(false);
  const [geometryConvertOpen, setGeometryConvertOpen] = useState(false);
  const [geometryConvertMode, setGeometryConvertMode] =
    useState<GeometryConvertMode>('points_to_polygon');
  const [geometryConvertPolygonId, setGeometryConvertPolygonId] = useState<string | null>(null);
  const [geometryConvertTrackId, setGeometryConvertTrackId] = useState<string | null>(null);

  // Travel Navigation Help Engine (From/To + Voice Support + Travel Route Line Shapefile)
  const [travelNavOpen, setTravelNavOpen] = useState(false);
  const [travelNavMinimized, setTravelNavMinimized] = useState(false);
  const [navFrom, setNavFrom] = useState<NavEndpoint | null>(null);
  const [navTo, setNavTo] = useState<NavEndpoint | null>(null);
  const [navTravelMode, setNavTravelMode] = useState<RoadTravelMode>('DRIVING');
  const [activeTravelRoute, setActiveTravelRoute] = useState<TravelRouteResult | null>(null);
  const [isRoutingTravel, setIsRoutingTravel] = useState(false);
  const [travelRouteError, setTravelRouteError] = useState<string | null>(null);
  const [navActiveStepIndex, setNavActiveStepIndex] = useState(0);
  const [navVoiceEnabled, setNavVoiceEnabled] = useState(true);
  const [navFollowGps, setNavFollowGps] = useState(false);
  const [navAutoReroute, setNavAutoReroute] = useState(true);
  const [autoKeepRouteShapefile, setAutoKeepRouteShapefile] = useState(true);
  const [isSavingNavShapefile, setIsSavingNavShapefile] = useState(false);
  const navRouteAbortRef = useRef<AbortController | null>(null);
  const lastAutoRerouteAtRef = useRef<number>(0);
  const lastFollowPanRef = useRef<{ lat: number; lng: number; at: number } | null>(null);
  const spokenNavAlertsRef = useRef<{
    routeId: string;
    lastStepSpoken: number;
    approachSpokenForStep: number;
    arrivedSpoken: boolean;
    offRouteSpokenAt: number;
  } | null>(null);

  const [symbologyOpen, setSymbologyOpen] = useState(false);
  const [symbologyLayer, setSymbologyLayer] = useState<SymbologyLayerTarget>('polygon');
  const [symbologyInitialMode, setSymbologyInitialMode] = useState<SymbologyMode | undefined>(
    undefined
  );
  const [symbologyInitialFeatureId, setSymbologyInitialFeatureId] = useState<string | null>(null);
  const [polygonSymbology, setPolygonSymbology] = useState<LayerSymbologyRule | null>(() => {
    try {
      const raw = localStorage.getItem('terranav_poly_symbology_v1');
      return raw ? (JSON.parse(raw) as LayerSymbologyRule) : null;
    } catch {
      return null;
    }
  });
  const [trackSymbology, setTrackSymbology] = useState<LayerSymbologyRule | null>(() => {
    try {
      const raw = localStorage.getItem('terranav_track_symbology_v1');
      return raw ? (JSON.parse(raw) as LayerSymbologyRule) : null;
    } catch {
      return null;
    }
  });
  const [waypointSymbology, setWaypointSymbology] = useState<LayerSymbologyRule | null>(() => {
    try {
      const raw = localStorage.getItem('terranav_waypoint_symbology_v1');
      return raw ? (JSON.parse(raw) as LayerSymbologyRule) : null;
    } catch {
      return null;
    }
  });
  const polygonSymbologyRef = useRef<LayerSymbologyRule | null>(polygonSymbology);
  const trackSymbologyRef = useRef<LayerSymbologyRule | null>(trackSymbology);
  const waypointSymbologyRef = useRef<LayerSymbologyRule | null>(waypointSymbology);

  const commitPolygonSymbology = useCallback((rule: LayerSymbologyRule | null) => {
    polygonSymbologyRef.current = rule;
    setPolygonSymbology(rule);
    try {
      if (rule) localStorage.setItem('terranav_poly_symbology_v1', JSON.stringify(rule));
      else localStorage.removeItem('terranav_poly_symbology_v1');
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const commitTrackSymbology = useCallback((rule: LayerSymbologyRule | null) => {
    trackSymbologyRef.current = rule;
    setTrackSymbology(rule);
    try {
      if (rule) localStorage.setItem('terranav_track_symbology_v1', JSON.stringify(rule));
      else localStorage.removeItem('terranav_track_symbology_v1');
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const commitWaypointSymbology = useCallback((rule: LayerSymbologyRule | null) => {
    waypointSymbologyRef.current = rule;
    setWaypointSymbology(rule);
    try {
      if (rule) localStorage.setItem('terranav_waypoint_symbology_v1', JSON.stringify(rule));
      else localStorage.removeItem('terranav_waypoint_symbology_v1');
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const captureHistorySnapshot = useCallback((): AppHistorySnapshot => {
    const surveySnap = store.getSnapshot();
    return {
      waypoints: surveySnap.waypoints,
      polygons: surveySnap.polygons,
      tracks: surveySnap.tracks,
      drawings: mapDrawingsStore.getDrawings(),
      polygonSymbology: polygonSymbologyRef.current,
      trackSymbology: trackSymbologyRef.current,
      waypointSymbology: waypointSymbologyRef.current,
    };
  }, [store, mapDrawingsStore]);

  const restoreHistorySnapshot = useCallback(
    async (target: AppHistorySnapshot) => {
      await store.applySurveySnapshotTransition({
        waypoints: target.waypoints,
        polygons: target.polygons,
        tracks: target.tracks,
      });
      mapDrawingsStore.replaceDrawings(target.drawings);
      commitPolygonSymbology(target.polygonSymbology);
      commitTrackSymbology(target.trackSymbology);
      commitWaypointSymbology(target.waypointSymbology ?? null);
    },
    [
      store,
      mapDrawingsStore,
      commitPolygonSymbology,
      commitTrackSymbology,
      commitWaypointSymbology,
    ]
  );

  const history = useAppHistory({
    captureSnapshot: captureHistorySnapshot,
    restoreSnapshot: restoreHistorySnapshot,
  });

  const trackedStore = useMemo(
    () => ({
      ...store,
      addWaypoint: (wp: Parameters<typeof store.addWaypoint>[0]) =>
        history.runWithHistory('Add Waypoint', () => store.addWaypoint(wp)),
      updateWaypoint: (
        id: Parameters<typeof store.updateWaypoint>[0],
        updates: Parameters<typeof store.updateWaypoint>[1]
      ) => history.runWithHistory('Edit Waypoint', () => store.updateWaypoint(id, updates)),
      deleteWaypoint: (id: string) =>
        history.runWithHistory('Delete Waypoint', () => store.deleteWaypoint(id)),
      addPolygon: (poly: Parameters<typeof store.addPolygon>[0]) =>
        history.runWithHistory('Add Polygon', () => store.addPolygon(poly)),
      updatePolygon: (
        id: Parameters<typeof store.updatePolygon>[0],
        updates: Parameters<typeof store.updatePolygon>[1]
      ) => {
        const keys = Object.keys(updates);
        if (keys.length === 1 && keys[0] === 'visible') {
          return store.updatePolygon(id, updates);
        }
        return history.runWithHistory('Edit Polygon', () => store.updatePolygon(id, updates));
      },
      deletePolygon: (id: string) =>
        history.runWithHistory('Delete Polygon', () => store.deletePolygon(id)),
      addTrack: (trk: Parameters<typeof store.addTrack>[0]) =>
        history.runWithHistory('Add Track', () => store.addTrack(trk)),
      updateTrack: (
        id: Parameters<typeof store.updateTrack>[0],
        updates: Parameters<typeof store.updateTrack>[1]
      ) => {
        const keys = Object.keys(updates);
        if (keys.length === 1 && keys[0] === 'visible') {
          return store.updateTrack(id, updates);
        }
        return history.runWithHistory('Edit Track', () => store.updateTrack(id, updates));
      },
      deleteTrack: (id: string) =>
        history.runWithHistory('Delete Track', () => store.deleteTrack(id)),
      importSurveyBundle: (
        input: Parameters<typeof store.importSurveyBundle>[0],
        onProgress?: Parameters<typeof store.importSurveyBundle>[1]
      ) =>
        history.runWithHistory('Import Survey Layer', () =>
          store.importSurveyBundle(input, onProgress)
        ),
    }),
    [store, history]
  );

  const styledPolygons = useMemo(
    () => applySymbologyToPolygons(store.polygons, polygonSymbology),
    [store.polygons, polygonSymbology]
  );
  const styledTracks = useMemo(
    () => applySymbologyToTracks(store.tracks, trackSymbology),
    [store.tracks, trackSymbology]
  );

  const [selectedWaypointId, setSelectedWaypointId] = useState<string | null>(null);
  const [selectedPolygonId, setSelectedPolygonId] = useState<string | null>(null);
  const [editingPolygonId, setEditingPolygonId] = useState<string | null>(null);
  const [draftVertices, setDraftVertices] = useState<PolygonVertex[]>([]);
  const [draftRedoStack, setDraftRedoStack] = useState<PolygonVertex[]>([]);
  const [polyBorderSnapEnabled, setPolyBorderSnapEnabled] = useState<boolean>(true);
  const [cutTargetPolygonId, setCutTargetPolygonId] = useState<string | null>(null);
  const [cutLinePoints, setCutLinePoints] = useState<PolygonVertex[]>([]);
  const [cutRedoStack, setCutRedoStack] = useState<PolygonVertex[]>([]);
  const [joinPolygonIds, setJoinPolygonIds] = useState<string[]>([]);
  const [joinBridgeGap, setJoinBridgeGap] = useState<boolean>(false);
  const [replaceOriginalsOnOp, setReplaceOriginalsOnOp] = useState<boolean>(true);
  const [tracePoints, setTracePoints] = useState<TrackPoint[]>([]);
  const [traceRedoStack, setTraceRedoStack] = useState<TrackPoint[]>([]);
  const [traceStartedAt, setTraceStartedAt] = useState<number | null>(null);
  const [roadSnapEnabled, setRoadSnapEnabled] = useState(true);
  const [roadTravelMode, setRoadTravelMode] = useState<RoadTravelMode>('DRIVING');
  const [resolvedTracePoints, setResolvedTracePoints] = useState<TrackPoint[]>([]);
  const [isRoutingTrace, setIsRoutingTrace] = useState(false);
  const [isRoutingLiveGps, setIsRoutingLiveGps] = useState(false);
  const [snappingTrackId, setSnappingTrackId] = useState<string | null>(null);
  const roadRouterRef = useRef<RoadSegmentResolver | null>(null);
  const [roadRouterVersion, setRoadRouterVersion] = useState(0);

  // Draw Line Feature Digitizer (Roads, Rivers, Canals, Trails, Pipelines, etc.)
  const [lineCategory, setLineCategory] = useState<LineFeatureCategory>('river');
  const [lineColor, setLineColor] = useState<string>('#38BDF8');
  const [lineStyle, setLineStyle] = useState<LineDashStyle>('solid');
  const [lineName, setLineName] = useState<string>('');
  const [lineRoadSnap, setLineRoadSnap] = useState<boolean>(false);
  const [lineDraftPoints, setLineDraftPoints] = useState<PolygonVertex[]>([]);
  const [lineRedoStack, setLineRedoStack] = useState<PolygonVertex[]>([]);
  const [resolvedLinePoints, setResolvedLinePoints] = useState<PolygonVertex[]>([]);
  const [isRoutingLine, setIsRoutingLine] = useState<boolean>(false);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);

  const [trackStatus, setTrackStatus] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [activeTrackPoints, setActiveTrackPoints] = useState<TrackPoint[]>([]);
  const [activeTrackColor, setActiveTrackColor] = useState<string>('#F97316');
  const [activeTrackStartedAt, setActiveTrackStartedAt] = useState<number | null>(null);
  const [activeDurationSec, setActiveDurationSec] = useState<number>(0);
  const lastRecordedCoordRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastRecordedTimeRef = useRef<number>(0);
  const recordingSessionIdRef = useRef<number>(0);
  const gpsRoutingQueueRef = useRef<Promise<void>>(Promise.resolve());
  const activeGpsRoutingCountRef = useRef<number>(0);

  const [gpsMotion, setGpsMotion] = useState<GpsMotionPlaybackInfo>({
    active: false,
    trackId: null,
    trackName: '',
    progress: 0,
    speedKmh: 35,
  });
  const simRafRef = useRef<number | null>(null);
  const simSpeedMpsRef = useRef<number>(35 / 3.6);
  const isPlayingSimRef = useRef<boolean>(false);
  const baseMapSosSearcherRef = useRef<BaseMapSosSearcher | null>(null);

  const handleRegisterRoadRouter = useCallback((resolver: RoadSegmentResolver | null) => {
    roadRouterRef.current = resolver;
    setRoadRouterVersion((v) => v + 1);
  }, []);

  const handleRegisterBaseMapSosSearch = useCallback((searcher: BaseMapSosSearcher | null) => {
    baseMapSosSearcherRef.current = searcher;
  }, []);

  const zoomTo = useCallback((lat: number, lng: number, zoom?: number) => {
    setFocusTarget({ lat, lng, zoom, ts: Date.now() });
    setSurveyMapOpen(true);
    setMobileScreen((prev) => (prev === 'gps' ? 'map' : prev));
  }, []);

  const zoomToBounds = useCallback((bounds: ImageOverlayBounds) => {
    setFocusBounds({ ...bounds, ts: Date.now() });
    setSurveyMapOpen(true);
    setMobileScreen((prev) => (prev === 'gps' ? 'map' : prev));
  }, []);

  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (simRafRef.current !== null) {
        window.cancelAnimationFrame(simRafRef.current);
      }
    };
  }, []);

  const effectiveMapEngine: 'google' | 'offline' =
    isOnline && mapEngine === 'google' ? 'google' : 'offline';

  const switchToOfflineMap = useCallback(() => {
    try {
      localStorage.setItem('terranav_preferred_map_engine_v1', 'offline');
    } catch {
      // Ignore storage error
    }
    setActiveLayer('satellite');
    setMapEngine('offline');
  }, []);

  const switchToGoogleMaps = useCallback(() => {
    const gmpWin = window as unknown as {
      __GMP_QUOTA_EXCEEDED__?: boolean;
      __GMP_MAP_ERROR__?: string | null;
    };
    gmpWin.__GMP_QUOTA_EXCEEDED__ = false;
    gmpWin.__GMP_MAP_ERROR__ = null;
    try {
      sessionStorage.removeItem('terranav_gmp_quota_session_v1');
      localStorage.removeItem('terranav_google_degraded_v1');
      localStorage.removeItem('terranav_google_degraded_key_suffix_v1');
      localStorage.setItem('terranav_preferred_map_engine_v1', 'google');
    } catch {
      // Ignore storage error
    }
    setQuotaExceeded(false);
    setMapInstance(null);
    setMapEngine('google');
  }, []);

  useEffect(() => {
    let cancelled = false;
    const router = roadRouterRef.current;

    if (!roadSnapEnabled || tracePoints.length < 2 || !router) {
      setResolvedTracePoints(tracePoints);
      setIsRoutingTrace(false);
      return;
    }

    setIsRoutingTrace(true);
    void resolvePathAcrossAnchors(tracePoints, router, roadTravelMode)
      .then((resolved) => {
        if (!cancelled) {
          setResolvedTracePoints(resolved);
          setIsRoutingTrace(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedTracePoints(tracePoints);
          setIsRoutingTrace(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [tracePoints, roadSnapEnabled, roadTravelMode, roadRouterVersion]);

  useEffect(() => {
    let cancelled = false;
    const router = roadRouterRef.current;

    if (!lineRoadSnap || lineDraftPoints.length < 2 || !router) {
      setResolvedLinePoints(lineDraftPoints);
      setIsRoutingLine(false);
      return;
    }

    setIsRoutingLine(true);
    const asTrackPts: TrackPoint[] = lineDraftPoints.map((pt, i) => ({
      lat: pt.lat,
      lng: pt.lng,
      ele: null,
      timestamp: i * 1000,
      speed: null,
    }));
    void resolvePathAcrossAnchors(asTrackPts, router, roadTravelMode)
      .then((resolved) => {
        if (!cancelled) {
          setResolvedLinePoints(resolved.map((p) => ({ lat: p.lat, lng: p.lng })));
          setIsRoutingLine(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedLinePoints(lineDraftPoints);
          setIsRoutingLine(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [lineDraftPoints, lineRoadSnap, roadTravelMode, roadRouterVersion]);

  useEffect(() => {
    if (trackStatus !== 'recording') return;
    const timer = window.setInterval(() => {
      setActiveDurationSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [trackStatus]);

  useEffect(() => {
    if (trackStatus !== 'recording') return;
    if (telemetry.latitude === null || telemetry.longitude === null) return;

    const nextFix = { lat: telemetry.latitude, lng: telemetry.longitude };
    const last = lastRecordedCoordRef.current;
    const router = roadRouterRef.current;
    const useRoadSnapping = roadSnapEnabled && Boolean(router) && !isPlayingSimRef.current;
    const minDistMeters = useRoadSnapping ? 4 : 1.5;

    if (last) {
      const moved = geodesicDistanceMeters(last.lat, last.lng, nextFix.lat, nextFix.lng);
      if (moved < minDistMeters) return;
    }

    const now = Date.now();
    const prevTime = lastRecordedTimeRef.current || now;
    const nextEle = telemetry.altitude;
    const nextSpeed = telemetry.speed;

    if (useRoadSnapping && last && router) {
      const sessionId = recordingSessionIdRef.current;
      const travelMode = roadTravelMode;
      const prevAnchor = last;
      lastRecordedCoordRef.current = nextFix;
      lastRecordedTimeRef.current = now;

      activeGpsRoutingCountRef.current += 1;
      setIsRoutingLiveGps(true);

      gpsRoutingQueueRef.current = gpsRoutingQueueRef.current
        .then(async () => {
          let rawCoords = [prevAnchor, nextFix];
          try {
            rawCoords = await router(prevAnchor, nextFix, travelMode);
          } catch {
            rawCoords = [prevAnchor, nextFix];
          }
          if (recordingSessionIdRef.current !== sessionId) return;
          const segmentPts = interpolateTrackPointsAlongSegment(
            rawCoords,
            prevTime,
            now,
            nextEle,
            nextSpeed
          ).slice(1);
          if (segmentPts.length > 0) {
            setActiveTrackPoints((prev) => [...prev, ...segmentPts]);
          }
        })
        .finally(() => {
          activeGpsRoutingCountRef.current = Math.max(0, activeGpsRoutingCountRef.current - 1);
          setIsRoutingLiveGps(activeGpsRoutingCountRef.current > 0);
        });
      return;
    }

    const pt: TrackPoint = {
      lat: nextFix.lat,
      lng: nextFix.lng,
      ele: nextEle,
      timestamp: now,
      speed: nextSpeed,
    };
    lastRecordedCoordRef.current = nextFix;
    lastRecordedTimeRef.current = now;
    setActiveTrackPoints((prev) => [...prev, pt]);
  }, [
    trackStatus,
    telemetry.latitude,
    telemetry.longitude,
    telemetry.altitude,
    telemetry.speed,
    roadSnapEnabled,
    roadTravelMode,
  ]);

  const handleStartTrack = () => {
    if (telemetry.latitude === null || telemetry.longitude === null) return;
    const now = Date.now();
    const initialPt: TrackPoint = {
      lat: telemetry.latitude,
      lng: telemetry.longitude,
      ele: telemetry.altitude,
      timestamp: now,
      speed: telemetry.speed,
    };
    recordingSessionIdRef.current += 1;
    lastRecordedCoordRef.current = { lat: initialPt.lat, lng: initialPt.lng };
    lastRecordedTimeRef.current = now;
    setActiveTrackPoints([initialPt]);
    setActiveTrackStartedAt(now);
    setActiveDurationSec(0);
    setTrackStatus('recording');
  };

  const handleLogManualTrackPoint = () => {
    if (telemetry.latitude === null || telemetry.longitude === null) return;
    const now = Date.now();
    const pt: TrackPoint = {
      lat: telemetry.latitude,
      lng: telemetry.longitude,
      ele: telemetry.altitude,
      timestamp: now,
      speed: telemetry.speed,
    };
    lastRecordedCoordRef.current = { lat: pt.lat, lng: pt.lng };
    lastRecordedTimeRef.current = now;
    setActiveTrackPoints((prev) => [...prev, pt]);
  };

  const handleStopAndSaveTrack = async (name: string) => {
    recordingSessionIdRef.current += 1;
    if (activeTrackPoints.length > 0 && activeTrackStartedAt !== null) {
      const dist = trackDistanceMeters(activeTrackPoints);
      await trackedStore.addTrack({
        id: generateDocId('trk'),
        name,
        color: activeTrackColor,
        points: activeTrackPoints,
        distanceMeters: dist,
        durationSeconds: activeDurationSec,
        startedAt: activeTrackStartedAt,
        endedAt: Date.now(),
      });
    }
    setTrackStatus('idle');
    setActiveTrackPoints([]);
    setActiveTrackStartedAt(null);
    setActiveDurationSec(0);
    lastRecordedCoordRef.current = null;
    lastRecordedTimeRef.current = 0;
  };

  const handleQuickMarkGpsWaypoint = async () => {
    if (telemetry.latitude === null || telemetry.longitude === null) return;
    const nextCode = generateNextWaypointCode(store.waypoints);
    const created = await trackedStore.addWaypoint({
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
    setSelectedWaypointId(created.id);
    setActiveTab('waypoints');
    setSidebarOpen(true);
    zoomTo(created.latitude, created.longitude, 17);
  };

  const handleMapAddWaypoint = useCallback(
    async (lat: number, lng: number) => {
      const nextCode = generateNextWaypointCode(store.waypoints);
      const created = await trackedStore.addWaypoint({
        id: generateDocId('wp'),
        code: nextCode,
        name: `Map Point ${nextCode}`,
        description: 'Digitized via map click',
        symbol: 'survey_point',
        latitude: lat,
        longitude: lng,
        elevation: null,
        temperatureC: null,
        accuracy: null,
        source: 'map_click',
      });
      setSelectedWaypointId(created.id);
      setActiveTab('waypoints');
    },
    [store.waypoints, trackedStore]
  );

  const handleSaveSearchAsWaypoint = useCallback(
    async (loc: SearchResultLocation) => {
      const nextCode = generateNextWaypointCode(store.waypoints);
      const created = await trackedStore.addWaypoint({
        id: generateDocId('wp'),
        code: nextCode,
        name: loc.title.slice(0, 80),
        description: loc.subtitle || 'Saved from map location search',
        symbol: 'observation_point',
        latitude: loc.lat,
        longitude: loc.lng,
        elevation: null,
        temperatureC: null,
        accuracy: null,
        source: 'map_click',
      });
      setSelectedWaypointId(created.id);
      setActiveTab('waypoints');
    },
    [store.waypoints, trackedStore]
  );

  const handleAddTracePoint = useCallback((lat: number, lng: number) => {
    const now = Date.now();
    setTraceStartedAt((prev) => prev ?? now);
    setTracePoints((prev) => [
      ...prev,
      { lat, lng, ele: null, timestamp: now, speed: null },
    ]);
    setTraceRedoStack([]);
  }, []);

  const handleMoveTracePoint = useCallback((idx: number, lat: number, lng: number) => {
    setTracePoints((prev) => prev.map((pt, i) => (i === idx ? { ...pt, lat, lng } : pt)));
    setTraceRedoStack([]);
  }, []);

  const handleDeleteTracePoint = useCallback((idx: number) => {
    setTracePoints((prev) => prev.filter((_, i) => i !== idx));
    setTraceRedoStack([]);
  }, []);

  const handleUndoTracePoint = useCallback(() => {
    setTracePoints((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setTraceRedoStack((r) => [...r, last]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedoTracePoint = useCallback(() => {
    setTraceRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      setTracePoints((pts) => [...pts, restored]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleCancelTrace = useCallback(() => {
    setTracePoints([]);
    setTraceRedoStack([]);
    setTraceStartedAt(null);
    setMode('navigate');
  }, []);

  const handleFinishTrace = useCallback(
    async (customName?: string) => {
      const pointsToSave =
        roadSnapEnabled && resolvedTracePoints.length >= 2 ? resolvedTracePoints : tracePoints;
      if (pointsToSave.length < 2) return;
      const dist = trackDistanceMeters(pointsToSave);
      const started = traceStartedAt ?? pointsToSave[0].timestamp;
      const ended = Date.now();
      const num = store.tracks.length + 1;
      await trackedStore.addTrack({
        id: generateDocId('trk'),
        name: customName?.trim() || (roadSnapEnabled ? `Road Route ${num}` : `Map Trace ${num}`),
        color: activeTrackColor,
        points: pointsToSave,
        distanceMeters: dist,
        durationSeconds: Math.max(0, Math.round((ended - started) / 1000)),
        startedAt: started,
        endedAt: ended,
      });
      setTracePoints([]);
      setTraceRedoStack([]);
      setResolvedTracePoints([]);
      setTraceStartedAt(null);
      setMode('navigate');
      setActiveTab('tracks');
    },
    [
      roadSnapEnabled,
      resolvedTracePoints,
      tracePoints,
      traceStartedAt,
      store.tracks.length,
      trackedStore,
      activeTrackColor,
    ]
  );

  const handleCloseTraceToPolygon = useCallback(
    async (customName?: string) => {
      const pointsToClose =
        roadSnapEnabled && resolvedTracePoints.length >= 3 ? resolvedTracePoints : tracePoints;
      const vertices = closePathToPolygonVertices(pointsToClose, 480);
      if (vertices.length < 3) return;

      const num = store.polygons.length + 1;
      const areaSqMeters = geodesicPolygonAreaSqMeters(vertices);
      const perimeterMeters = geodesicPolygonPerimeterMeters(vertices);
      const strokeColor = /^#[0-9A-Fa-f]{6}$/.test(activeTrackColor)
        ? activeTrackColor.toUpperCase()
        : '#FACC15';
      const newPolyId = generateDocId('poly');

      await trackedStore.addPolygon({
        id: newPolyId,
        name:
          customName?.trim() ||
          (roadSnapEnabled ? `Road Loop Area ${num}` : `Closed Path Area ${num}`),
        description: `Closed from map trace (${vertices.length} vertices)`,
        strokeColor,
        fillColor: '#22C55E',
        fillOpacity: 0.25,
        vertices,
        areaSqMeters,
        perimeterMeters,
        visible: true,
      });

      setTracePoints([]);
      setTraceRedoStack([]);
      setResolvedTracePoints([]);
      setTraceStartedAt(null);
      setSelectedPolygonId(newPolyId);
      setMode('navigate');
      setActiveTab('polygons');
      setSurveyMapOpen(true);
    },
    [
      roadSnapEnabled,
      resolvedTracePoints,
      tracePoints,
      store.polygons.length,
      activeTrackColor,
      trackedStore,
    ]
  );

  const stopGpsMotion = useCallback(() => {
    if (simRafRef.current !== null) {
      window.cancelAnimationFrame(simRafRef.current);
      simRafRef.current = null;
    }
    isPlayingSimRef.current = false;
    setGpsMotion((prev) => ({
      ...prev,
      active: false,
      trackId: null,
      trackName: '',
      progress: 0,
    }));
  }, []);

  const handleChangeSimSpeed = useCallback((speedKmh: number) => {
    simSpeedMpsRef.current = Math.max(2, speedKmh) / 3.6;
    setGpsMotion((prev) => ({ ...prev, speedKmh }));
  }, []);

  const startGpsMotionAlongPoints = useCallback(
    (
      trackName: string,
      points: TrackPoint[],
      trackId: string | null,
      recordWhileMoving = false
    ) => {
      if (points.length < 2) return;
      const totalDist = trackDistanceMeters(points);
      if (totalDist < 1) return;

      if (simRafRef.current !== null) {
        window.cancelAnimationFrame(simRafRef.current);
        simRafRef.current = null;
      }

      isPlayingSimRef.current = true;
      const startSample = samplePointAlongTrack(points, 0);
      if (!startSample) {
        isPlayingSimRef.current = false;
        return;
      }

      if (recordWhileMoving) {
        const now = Date.now();
        const startPt: TrackPoint = {
          lat: startSample.lat,
          lng: startSample.lng,
          ele: startSample.ele,
          timestamp: now,
          speed: simSpeedMpsRef.current,
        };
        recordingSessionIdRef.current += 1;
        lastRecordedCoordRef.current = { lat: startPt.lat, lng: startPt.lng };
        lastRecordedTimeRef.current = now;
        setActiveTrackPoints([startPt]);
        setActiveTrackStartedAt(now);
        setActiveDurationSec(0);
        setTrackStatus('recording');
      }

      setSimulatedPosition(startSample.lat, startSample.lng, {
        speed: simSpeedMpsRef.current,
        heading: startSample.heading,
        altitude: startSample.ele,
      });

      zoomTo(startSample.lat, startSample.lng, Math.max(cameraRef.current.zoom, 15));

      setGpsMotion((prev) => ({
        ...prev,
        active: true,
        trackId,
        trackName,
        progress: 0,
      }));

      let coveredMeters = 0;
      let lastFrameMs = performance.now();
      let lastEmitMs = 0;

      const step = (nowMs: number) => {
        if (!isPlayingSimRef.current) return;
        const dtSec = Math.min(0.25, Math.max(0, (nowMs - lastFrameMs) / 1000));
        lastFrameMs = nowMs;
        coveredMeters = Math.min(totalDist, coveredMeters + simSpeedMpsRef.current * dtSec);

        const finished = coveredMeters >= totalDist;
        if (finished || nowMs - lastEmitMs >= 65) {
          lastEmitMs = nowMs;
          const sample = samplePointAlongTrack(points, coveredMeters);
          if (sample) {
            setSimulatedPosition(sample.lat, sample.lng, {
              speed: simSpeedMpsRef.current,
              heading: sample.heading,
              altitude: sample.ele,
            });
          }
          const progress = Math.min(1, coveredMeters / totalDist);
          setGpsMotion((prev) => ({ ...prev, progress }));
        }

        if (finished) {
          simRafRef.current = null;
          isPlayingSimRef.current = false;
          setGpsMotion((prev) => ({
            ...prev,
            active: false,
            trackId: null,
            trackName: '',
            progress: 1,
          }));
          return;
        }

        simRafRef.current = window.requestAnimationFrame(step);
      };

      simRafRef.current = window.requestAnimationFrame(step);
    },
    [setSimulatedPosition, zoomTo]
  );

  const handlePlayTrackMotion = useCallback(
    (trk: SurveyTrack, recordWhileMoving = false) => {
      startGpsMotionAlongPoints(trk.name, trk.points, trk.id, recordWhileMoving);
    },
    [startGpsMotionAlongPoints]
  );

  const handlePlayTraceMotion = useCallback(() => {
    const pts = roadSnapEnabled && resolvedTracePoints.length >= 2 ? resolvedTracePoints : tracePoints;
    if (pts.length < 2) return;
    startGpsMotionAlongPoints('Road Trace Preview', pts, '__trace__', trackStatus === 'idle');
  }, [roadSnapEnabled, resolvedTracePoints, tracePoints, startGpsMotionAlongPoints, trackStatus]);

  const handleSnapTrackToRoad = useCallback(
    async (trk: SurveyTrack) => {
      const router = roadRouterRef.current;
      if (!router || trk.points.length < 2) return;
      setSnappingTrackId(trk.id);
      try {
        const anchors = extractCurveAnchors(trk.points, 18);
        const snapped = await resolvePathAcrossAnchors(anchors, router, roadTravelMode);
        if (snapped.length >= 2) {
          await history.runWithHistory('Snap Track to Roads', () =>
            store.updateTrack(trk.id, {
              points: snapped,
              distanceMeters: trackDistanceMeters(snapped),
            })
          );
        }
      } finally {
        setSnappingTrackId(null);
      }
    },
    [roadTravelMode, store, history]
  );

  const handleAddDraftVertex = useCallback(
    (lat: number, lng: number, zoomHint?: number) => {
      const zoom = zoomHint ?? cameraRef.current.zoom;
      const snapActive = polyBorderSnapEnabled && layerVisibility.polygons;
      setDraftVertices((prev) => {
        if (!snapActive || store.polygons.length === 0) {
          return [...prev, { lat, lng }];
        }
        const prevPoint = prev.length > 0 ? prev[prev.length - 1] : null;
        const snapped = snapPointToPolygons(lat, lng, store.polygons, {
          enabled: true,
          zoom,
          prevPoint,
          traceCommonBorder: true,
        });
        const toAppend =
          snapped.tracedVertices.length > 0
            ? snapped.tracedVertices
            : [{ lat: snapped.lat, lng: snapped.lng }];
        const filtered: PolygonVertex[] = [];
        for (const pt of toAppend) {
          const refPt = filtered.length > 0 ? filtered[filtered.length - 1] : prev[prev.length - 1];
          if (!refPt || geodesicDistanceMeters(refPt.lat, refPt.lng, pt.lat, pt.lng) > 0.05) {
            filtered.push(pt);
          }
        }
        return filtered.length > 0 ? [...prev, ...filtered] : prev;
      });
      setDraftRedoStack([]);
    },
    [polyBorderSnapEnabled, layerVisibility.polygons, store.polygons]
  );

  const handleMoveDraftVertex = useCallback(
    (idx: number, lat: number, lng: number, zoomHint?: number) => {
      const zoom = zoomHint ?? cameraRef.current.zoom;
      const snapActive = polyBorderSnapEnabled && layerVisibility.polygons;
      const snapped = snapActive
        ? snapPointToPolygons(lat, lng, store.polygons, {
            enabled: true,
            zoom,
            traceCommonBorder: false,
          })
        : { lat, lng };
      setDraftVertices((prev) =>
        prev.map((v, i) => (i === idx ? { lat: snapped.lat, lng: snapped.lng } : v))
      );
      setDraftRedoStack([]);
    },
    [polyBorderSnapEnabled, layerVisibility.polygons, store.polygons]
  );

  const handleDeleteDraftVertex = useCallback((idx: number) => {
    setDraftVertices((prev) => prev.filter((_, i) => i !== idx));
    setDraftRedoStack([]);
  }, []);

  const handleUndoDraftVertex = useCallback(() => {
    setDraftVertices((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setDraftRedoStack((r) => [...r, last]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedoDraftVertex = useCallback(() => {
    setDraftRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      setDraftVertices((verts) => [...verts, restored]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleCancelDraftPolygon = useCallback(() => {
    setDraftVertices([]);
    setDraftRedoStack([]);
    setMode('navigate');
  }, []);

  const handleFinishDraftPolygon = useCallback(async () => {
    if (draftVertices.length < 3) return;
    const areaSqMeters = geodesicPolygonAreaSqMeters(draftVertices);
    const perimeterMeters = geodesicPolygonPerimeterMeters(draftVertices);
    const num = store.polygons.length + 1;
    const created = await trackedStore.addPolygon({
      id: generateDocId('poly'),
      name: `Survey Area ${num}`,
      description: '',
      strokeColor: '#FACC15',
      fillColor: '#22C55E',
      fillOpacity: 0.25,
      vertices: draftVertices,
      areaSqMeters,
      perimeterMeters,
    });
    setDraftVertices([]);
    setDraftRedoStack([]);
    setMode('navigate');
    setSelectedPolygonId(created.id);
    setActiveTab('polygons');
  }, [draftVertices, store.polygons.length, trackedStore]);

  const handleMoveEditingVertex = useCallback(
    async (polyId: string, index: number, lat: number, lng: number, zoomHint?: number) => {
      const poly = store.polygons.find((p) => p.id === polyId);
      if (!poly) return;
      const zoom = zoomHint ?? cameraRef.current.zoom;
      const snapActive = polyBorderSnapEnabled && layerVisibility.polygons;
      const snapped = snapActive
        ? snapPointToPolygons(lat, lng, store.polygons, {
            enabled: true,
            zoom,
            excludePolygonId: polyId,
            traceCommonBorder: false,
          })
        : { lat, lng };
      const nextVertices = poly.vertices.map((v, i) =>
        i === index ? { lat: snapped.lat, lng: snapped.lng } : v
      );
      await history.runWithHistory('Move Polygon Vertex', () =>
        store.updatePolygon(polyId, {
          vertices: nextVertices,
          areaSqMeters: geodesicPolygonAreaSqMeters(nextVertices),
          perimeterMeters: geodesicPolygonPerimeterMeters(nextVertices),
        })
      );
    },
    [store, history, polyBorderSnapEnabled, layerVisibility.polygons]
  );

  const handleDeleteEditingVertex = useCallback(
    async (polyId: string, index: number) => {
      const poly = store.polygons.find((p) => p.id === polyId);
      if (!poly || poly.vertices.length <= 3) return;
      const nextVertices = poly.vertices.filter((_, i) => i !== index);
      await history.runWithHistory('Delete Polygon Vertex', () =>
        store.updatePolygon(polyId, {
          vertices: nextVertices,
          areaSqMeters: geodesicPolygonAreaSqMeters(nextVertices),
          perimeterMeters: geodesicPolygonPerimeterMeters(nextVertices),
        })
      );
    },
    [store, history]
  );

  const handleInsertEditingVertex = useCallback(
    async (polyId: string, afterIndex: number, lat: number, lng: number, zoomHint?: number) => {
      const poly = store.polygons.find((p) => p.id === polyId);
      if (!poly) return;
      const zoom = zoomHint ?? cameraRef.current.zoom;
      const snapActive = polyBorderSnapEnabled && layerVisibility.polygons;
      const snapped = snapActive
        ? snapPointToPolygons(lat, lng, store.polygons, {
            enabled: true,
            zoom,
            excludePolygonId: polyId,
            traceCommonBorder: false,
          })
        : { lat, lng };
      const nextVertices = [
        ...poly.vertices.slice(0, afterIndex + 1),
        { lat: snapped.lat, lng: snapped.lng },
        ...poly.vertices.slice(afterIndex + 1),
      ];
      await history.runWithHistory('Insert Polygon Vertex', () =>
        store.updatePolygon(polyId, {
          vertices: nextVertices,
          areaSqMeters: geodesicPolygonAreaSqMeters(nextVertices),
          perimeterMeters: geodesicPolygonPerimeterMeters(nextVertices),
        })
      );
    },
    [store, history, polyBorderSnapEnabled, layerVisibility.polygons]
  );

  const handleToggleEditVertices = (polyId: string | null) => {
    setCutTargetPolygonId(null);
    setCutLinePoints([]);
    setCutRedoStack([]);
    setJoinPolygonIds([]);
    setEditingLineId(null);
    setEditingPolygonId(polyId);
    setMode(polyId ? 'edit_polygon' : 'navigate');
    if (polyId) {
      setSurveyMapOpen(true);
      autoHideSurveyConsole();
    }
  };

  // Draw Line Feature Digitizer handlers (Roads, Rivers, Canals, Trails, etc.)
  const handleChangeLineCategory = useCallback((cat: LineFeatureCategory) => {
    setLineCategory(cat);
    const preset = LINE_FEATURE_PRESETS.find((p) => p.id === cat);
    if (preset) {
      setLineColor(preset.defaultColor);
      setLineStyle(preset.defaultStyle);
      if (!preset.allowRoadSnap) {
        setLineRoadSnap(false);
      }
    }
  }, []);

  const handleStartDrawLine = useCallback((preset?: LineFeatureCategory) => {
    if (preset) {
      handleChangeLineCategory(preset);
    }
    setEditingPolygonId(null);
    setEditingLineId(null);
    setLineDraftPoints([]);
    setLineRedoStack([]);
    setResolvedLinePoints([]);
    setLineName('');
    setMode('draw_line');
    setSurveyMapOpen(true);
    autoHideSurveyConsole();
  }, [handleChangeLineCategory, autoHideSurveyConsole]);

  const handleAddLinePoint = useCallback((lat: number, lng: number) => {
    setLineDraftPoints((prev) => [...prev, { lat, lng }]);
    setLineRedoStack([]);
  }, []);

  const handleMoveLinePoint = useCallback((idx: number, lat: number, lng: number) => {
    setLineDraftPoints((prev) => prev.map((pt, i) => (i === idx ? { lat, lng } : pt)));
    setLineRedoStack([]);
  }, []);

  const handleDeleteLinePoint = useCallback((idx: number) => {
    setLineDraftPoints((prev) => prev.filter((_, i) => i !== idx));
    setLineRedoStack([]);
  }, []);

  const handleUndoLinePoint = useCallback(() => {
    setLineDraftPoints((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setLineRedoStack((r) => [...r, last]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedoLinePoint = useCallback(() => {
    setLineRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      setLineDraftPoints((pts) => [...pts, restored]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleCancelDrawLine = useCallback(() => {
    setLineDraftPoints([]);
    setLineRedoStack([]);
    setResolvedLinePoints([]);
    setLineName('');
    setMode('navigate');
  }, []);

  const handleFinishDrawLine = useCallback(async () => {
    const ptsToSave =
      lineRoadSnap && resolvedLinePoints.length >= 2 ? resolvedLinePoints : lineDraftPoints;
    if (ptsToSave.length < 2) return;

    const now = Date.now();
    const trackPoints: TrackPoint[] = ptsToSave.slice(0, 5000).map((pt, i) => ({
      lat: pt.lat,
      lng: pt.lng,
      ele: null,
      timestamp: now + i * 100,
      speed: null,
    }));
    const totalM = polylineTotalLengthMeters(ptsToSave);
    const straightM = polylineStraightSpanMeters(ptsToSave);
    const sinuosity = polylineSinuosityRatio(ptsToSave);
    const preset = LINE_FEATURE_PRESETS.find((p) => p.id === lineCategory) ?? LINE_FEATURE_PRESETS[0];
    const existingSameCount = store.tracks.filter(
      (t) =>
        String(t.attributes?.featureType ?? '').toLowerCase() === preset.shortLabel.toLowerCase() ||
        t.name.toLowerCase().startsWith(preset.shortLabel.toLowerCase())
    ).length;
    const finalName = lineName.trim() || `${preset.shortLabel} ${existingSameCount + 1}`;
    const safeColor = /^#[0-9A-Fa-f]{6}$/.test(lineColor) ? lineColor.toUpperCase() : preset.defaultColor;

    await trackedStore.addTrack({
      id: generateDocId('trk'),
      name: finalName,
      color: safeColor,
      lineStyle,
      points: trackPoints,
      distanceMeters: totalM,
      durationSeconds: 0,
      startedAt: trackPoints[0].timestamp,
      endedAt: trackPoints[trackPoints.length - 1].timestamp,
      attributes: {
        featureType: preset.shortLabel,
        category: lineCategory,
        straightMeters: Number(straightM.toFixed(2)),
        ...(sinuosity !== null ? { sinuosity: Number(sinuosity.toFixed(3)) } : {}),
        segments: Math.max(1, lineDraftPoints.length - 1),
      },
    });

    setLineDraftPoints([]);
    setLineRedoStack([]);
    setResolvedLinePoints([]);
    setLineName('');
    setMode('navigate');
    setActiveTab('tracks');
  }, [
    lineRoadSnap,
    resolvedLinePoints,
    lineDraftPoints,
    lineCategory,
    lineColor,
    lineStyle,
    lineName,
    store.tracks,
    trackedStore,
  ]);

  const handleCloseLineToPolygon = useCallback(async () => {
    const ptsToClose =
      lineRoadSnap && resolvedLinePoints.length >= 3 ? resolvedLinePoints : lineDraftPoints;
    const vertices = closePathToPolygonVertices(ptsToClose, 480);
    if (vertices.length < 3) return;

    const preset = LINE_FEATURE_PRESETS.find((p) => p.id === lineCategory) ?? LINE_FEATURE_PRESETS[0];
    const num = store.polygons.length + 1;
    const areaSqMeters = geodesicPolygonAreaSqMeters(vertices);
    const perimeterMeters = geodesicPolygonPerimeterMeters(vertices);
    const safeColor = /^#[0-9A-Fa-f]{6}$/.test(lineColor) ? lineColor.toUpperCase() : '#FACC15';
    const newPolyId = generateDocId('poly');

    await trackedStore.addPolygon({
      id: newPolyId,
      name: lineName.trim() ? `${lineName.trim()} Area` : `${preset.shortLabel} Area ${num}`,
      description: `Closed from ${preset.label} line (${vertices.length} vertices)`,
      strokeColor: safeColor,
      fillColor: safeColor,
      fillOpacity: 0.24,
      vertices,
      areaSqMeters,
      perimeterMeters,
      visible: true,
    });

    setLineDraftPoints([]);
    setLineRedoStack([]);
    setResolvedLinePoints([]);
    setLineName('');
    setSelectedPolygonId(newPolyId);
    setMode('navigate');
    setActiveTab('polygons');
    setSurveyMapOpen(true);
  }, [
    lineRoadSnap,
    resolvedLinePoints,
    lineDraftPoints,
    lineCategory,
    lineColor,
    lineName,
    store.polygons.length,
    trackedStore,
  ]);

  const handleToggleEditLine = useCallback(
    (trackId: string | null) => {
      setEditingPolygonId(null);
      setCutTargetPolygonId(null);
      setCutLinePoints([]);
      setCutRedoStack([]);
      setJoinPolygonIds([]);
      setEditingLineId(trackId);
      setMode(trackId ? 'edit_line' : 'navigate');
      if (trackId) {
        setActiveTab('tracks');
        setSurveyMapOpen(true);
        autoHideSurveyConsole();
      }
    },
    [autoHideSurveyConsole]
  );

  const handleMoveEditingLineVertex = useCallback(
    async (trackId: string, index: number, lat: number, lng: number) => {
      const trk = store.tracks.find((t) => t.id === trackId);
      if (!trk) return;
      const nextPoints = trk.points.map((pt, i) => (i === index ? { ...pt, lat, lng } : pt));
      const straightM = polylineStraightSpanMeters(nextPoints);
      const sinuosity = polylineSinuosityRatio(nextPoints);
      await history.runWithHistory('Move Line Vertex', () =>
        store.updateTrack(trackId, {
          points: nextPoints,
          distanceMeters: trackDistanceMeters(nextPoints),
          ...(trk.attributes
            ? {
                attributes: {
                  ...trk.attributes,
                  straightMeters: Number(straightM.toFixed(2)),
                  ...(sinuosity !== null ? { sinuosity: Number(sinuosity.toFixed(3)) } : {}),
                  segments: Math.max(1, nextPoints.length - 1),
                },
              }
            : {}),
        })
      );
    },
    [store, history]
  );

  const handleDeleteEditingLineVertex = useCallback(
    async (trackId: string, index: number) => {
      const trk = store.tracks.find((t) => t.id === trackId);
      if (!trk || trk.points.length <= 2) return;
      const nextPoints = trk.points.filter((_, i) => i !== index);
      const straightM = polylineStraightSpanMeters(nextPoints);
      const sinuosity = polylineSinuosityRatio(nextPoints);
      await history.runWithHistory('Delete Line Vertex', () =>
        store.updateTrack(trackId, {
          points: nextPoints,
          distanceMeters: trackDistanceMeters(nextPoints),
          ...(trk.attributes
            ? {
                attributes: {
                  ...trk.attributes,
                  straightMeters: Number(straightM.toFixed(2)),
                  ...(sinuosity !== null ? { sinuosity: Number(sinuosity.toFixed(3)) } : {}),
                  segments: Math.max(1, nextPoints.length - 1),
                },
              }
            : {}),
        })
      );
    },
    [store, history]
  );

  const handleInsertEditingLineVertex = useCallback(
    async (trackId: string, afterIndex: number, lat: number, lng: number) => {
      const trk = store.tracks.find((t) => t.id === trackId);
      if (!trk) return;
      const prevPt = trk.points[afterIndex];
      const nextPt = trk.points[afterIndex + 1];
      const ts =
        prevPt && nextPt
          ? Math.round((prevPt.timestamp + nextPt.timestamp) / 2)
          : Date.now();
      const inserted: TrackPoint = { lat, lng, ele: null, timestamp: ts, speed: null };
      const nextPoints = [
        ...trk.points.slice(0, afterIndex + 1),
        inserted,
        ...trk.points.slice(afterIndex + 1),
      ];
      const straightM = polylineStraightSpanMeters(nextPoints);
      const sinuosity = polylineSinuosityRatio(nextPoints);
      await history.runWithHistory('Insert Line Vertex', () =>
        store.updateTrack(trackId, {
          points: nextPoints,
          distanceMeters: trackDistanceMeters(nextPoints),
          ...(trk.attributes
            ? {
                attributes: {
                  ...trk.attributes,
                  straightMeters: Number(straightM.toFixed(2)),
                  ...(sinuosity !== null ? { sinuosity: Number(sinuosity.toFixed(3)) } : {}),
                  segments: Math.max(1, nextPoints.length - 1),
                },
              }
            : {}),
        })
      );
    },
    [store, history]
  );

  const cutTargetPolygon = useMemo(
    () => store.polygons.find((p) => p.id === cutTargetPolygonId) || null,
    [store.polygons, cutTargetPolygonId]
  );

  const cutPreview = useMemo(() => {
    if (mode !== 'cut_polygon' || !cutTargetPolygon || cutLinePoints.length < 2) {
      return { ok: false, pieces: [] as PolygonVertex[][], reason: undefined as string | undefined };
    }
    return cutPolygonByPolyline(cutTargetPolygon.vertices, cutLinePoints);
  }, [mode, cutTargetPolygon, cutLinePoints]);

  const joinSelectedPolygons = useMemo(
    () => store.polygons.filter((p) => joinPolygonIds.includes(p.id)),
    [store.polygons, joinPolygonIds]
  );

  const joinPreview = useMemo(() => {
    if (mode !== 'join_polygons' || joinSelectedPolygons.length < 2) {
      return {
        ok: false,
        vertices: [] as PolygonVertex[],
        reason: undefined as string | undefined,
      };
    }
    return joinPolygons(joinSelectedPolygons, { bridgeIfDisjoint: joinBridgeGap });
  }, [mode, joinSelectedPolygons, joinBridgeGap]);

  const handleStartCutPolygon = useCallback(
    (targetPolyId?: string) => {
      setEditingPolygonId(null);
      setJoinPolygonIds([]);
      setCutLinePoints([]);
      setCutRedoStack([]);
      const resolvedTargetId =
        targetPolyId ??
        selectedPolygonId ??
        (store.polygons.length === 1 ? store.polygons[0].id : null);
      setCutTargetPolygonId(resolvedTargetId);
      if (resolvedTargetId) {
        setSelectedPolygonId(resolvedTargetId);
      }
      setMode('cut_polygon');
      setActiveTab('polygons');
      setSurveyMapOpen(true);
      autoHideSurveyConsole();
    },
    [selectedPolygonId, store.polygons, autoHideSurveyConsole]
  );

  const handleSelectCutTarget = useCallback((polyId: string | null) => {
    setCutTargetPolygonId(polyId);
    setCutLinePoints([]);
    setCutRedoStack([]);
    if (polyId) {
      setSelectedPolygonId(polyId);
    }
  }, []);

  const handleAddCutPoint = useCallback((lat: number, lng: number) => {
    setCutLinePoints((prev) => [...prev, { lat, lng }]);
    setCutRedoStack([]);
  }, []);

  const handleMoveCutPoint = useCallback((idx: number, lat: number, lng: number) => {
    setCutLinePoints((prev) => prev.map((pt, i) => (i === idx ? { lat, lng } : pt)));
    setCutRedoStack([]);
  }, []);

  const handleDeleteCutPoint = useCallback((idx: number) => {
    setCutLinePoints((prev) => prev.filter((_, i) => i !== idx));
    setCutRedoStack([]);
  }, []);

  const handleUndoCutPoint = useCallback(() => {
    setCutLinePoints((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setCutRedoStack((r) => [...r, last]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedoCutPoint = useCallback(() => {
    setCutRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      setCutLinePoints((pts) => [...pts, restored]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleClearCutLine = useCallback(() => {
    setCutLinePoints([]);
    setCutRedoStack([]);
  }, []);

  const handleCancelCutPolygon = useCallback(() => {
    setCutTargetPolygonId(null);
    setCutLinePoints([]);
    setCutRedoStack([]);
    setMode('navigate');
  }, []);

  const handleApplyCutPolygon = useCallback(async () => {
    if (!cutTargetPolygon || !cutPreview.ok || cutPreview.pieces.length < 2) return;

    const createdIds = await history.runWithHistory('Cut Polygon', async () => {
      const ids: string[] = [];
      for (let idx = 0; idx < cutPreview.pieces.length; idx++) {
        const piece = cutPreview.pieces[idx];
        const created = await store.addPolygon({
          id: generateDocId('poly'),
          name: `${cutTargetPolygon.name} (Part ${idx + 1})`.slice(0, 120),
          description: cutTargetPolygon.description,
          strokeColor: cutTargetPolygon.strokeColor,
          fillColor: cutTargetPolygon.fillColor,
          fillOpacity: cutTargetPolygon.fillOpacity,
          vertices: piece,
          areaSqMeters: geodesicPolygonAreaSqMeters(piece),
          perimeterMeters: geodesicPolygonPerimeterMeters(piece),
        });
        ids.push(created.id);
      }

      if (replaceOriginalsOnOp) {
        await store.deletePolygon(cutTargetPolygon.id);
      }
      return ids;
    });

    if (createdIds.length > 0) {
      setSelectedPolygonId(createdIds[0]);
    }
    setCutTargetPolygonId(null);
    setCutLinePoints([]);
    setCutRedoStack([]);
    setMode('navigate');
    setActiveTab('polygons');
  }, [cutTargetPolygon, cutPreview, store, history, replaceOriginalsOnOp]);

  const handleStartJoinPolygons = useCallback(() => {
    setEditingPolygonId(null);
    setCutTargetPolygonId(null);
    setCutLinePoints([]);
    setCutRedoStack([]);
    setJoinPolygonIds(selectedPolygonId ? [selectedPolygonId] : []);
    setMode('join_polygons');
    setActiveTab('polygons');
    setSurveyMapOpen(true);
    autoHideSurveyConsole();
  }, [selectedPolygonId, autoHideSurveyConsole]);

  const handleToggleJoinPolygon = useCallback((polyId: string) => {
    setJoinPolygonIds((prev) =>
      prev.includes(polyId) ? prev.filter((id) => id !== polyId) : [...prev, polyId]
    );
  }, []);

  const handleCancelJoinPolygons = useCallback(() => {
    setJoinPolygonIds([]);
    setMode('navigate');
  }, []);

  const handleApplyJoinPolygons = useCallback(async () => {
    if (joinSelectedPolygons.length < 2 || !joinPreview.ok || joinPreview.vertices.length < 3) {
      return;
    }

    const template = joinSelectedPolygons[0];
    const mergedName = joinSelectedPolygons
      .map((p) => p.name.trim())
      .filter(Boolean)
      .join(' + ')
      .slice(0, 120);

    const created = await history.runWithHistory('Join Polygons', async () => {
      const nextPoly = await store.addPolygon({
        id: generateDocId('poly'),
        name: mergedName || `Merged Area ${store.polygons.length + 1}`,
        description: template.description,
        strokeColor: template.strokeColor,
        fillColor: template.fillColor,
        fillOpacity: template.fillOpacity,
        vertices: joinPreview.vertices,
        areaSqMeters: geodesicPolygonAreaSqMeters(joinPreview.vertices),
        perimeterMeters: geodesicPolygonPerimeterMeters(joinPreview.vertices),
      });

      if (replaceOriginalsOnOp) {
        for (const poly of joinSelectedPolygons) {
          await store.deletePolygon(poly.id);
        }
      }
      return nextPoly;
    });

    setSelectedPolygonId(created.id);
    setJoinPolygonIds([]);
    setMode('navigate');
    setActiveTab('polygons');
  }, [joinSelectedPolygons, joinPreview, store, history, replaceOriginalsOnOp]);

  const selectedPolygon = store.polygons.find((p) => p.id === selectedPolygonId) || null;
  const activePolygonAreaSqM =
    draftVertices.length >= 3
      ? geodesicPolygonAreaSqMeters(draftVertices)
      : selectedPolygon
        ? selectedPolygon.areaSqMeters
        : store.polygons.reduce((sum, p) => sum + p.areaSqMeters, 0);

  const activePolygonPerimeterM =
    draftVertices.length >= 2
      ? geodesicPolygonPerimeterMeters(draftVertices)
      : selectedPolygon
        ? selectedPolygon.perimeterMeters
        : store.polygons.reduce((sum, p) => sum + p.perimeterMeters, 0);

  const displayTracePts =
    roadSnapEnabled && resolvedTracePoints.length >= 2 ? resolvedTracePoints : tracePoints;

  const activeTrackDistanceM =
    trackStatus !== 'idle'
      ? trackDistanceMeters(activeTrackPoints)
      : mode === 'trace_route' && displayTracePts.length >= 2
        ? trackDistanceMeters(displayTracePts)
        : store.tracks.reduce((sum, t) => sum + t.distanceMeters, 0);

  const getPlacementView = useCallback(() => {
    const cam = cameraRef.current;
    if (cam.zoom <= 5 && telemetry.latitude !== null && telemetry.longitude !== null) {
      return {
        center: { lat: telemetry.latitude, lng: telemetry.longitude },
        latSpan: 0.015,
      };
    }
    return {
      center: { lat: cam.lat, lng: cam.lng },
      latSpan: cam.zoom <= 5 ? 0.02 : cam.latSpan,
    };
  }, [telemetry.latitude, telemetry.longitude]);

  const handleImportImageOverlay = useCallback(
    async (file: File) => {
      const { center, latSpan } = getPlacementView();
      const created = await imageOverlayStore.importImageOverlay(file, center, latSpan);
      zoomToBounds(created.bounds);
      return created;
    },
    [getPlacementView, imageOverlayStore, zoomToBounds]
  );

  const handleQuickImportMapImage = useCallback(
    async (file: File) => {
      const created = await handleImportImageOverlay(file);
      setActiveGeorefOverlayId(created.id);
      setDraftGcps([]);
      setActiveTab('overlays');
      setSidebarOpen(true);
      setSurveyMapOpen(true);
      setMobileScreen((prev) => (prev === 'gps' ? 'survey' : prev === 'map' ? 'survey' : prev));
    },
    [handleImportImageOverlay]
  );

  const handleOpenImageOverlays = useCallback(() => {
    setActiveTab('overlays');
    setSidebarOpen(true);
    setSurveyMapOpen(true);
    setMobileScreen('survey');
  }, []);

  const handleStartPickGeorefMapCoord = useCallback(
    (gcpId: string) => {
      setPickingGcpId(gcpId);
      setMode('pick_georef_map');
      setSurveyMapOpen(true);
      setMobileScreen('map');
      if (autoHideSurvey) setSidebarOpen(false);
    },
    [autoHideSurvey]
  );

  const handleCancelPickGeorefMapCoord = useCallback(() => {
    setPickingGcpId(null);
    setMode('navigate');
  }, []);

  const handlePickGeorefMapCoord = useCallback(
    (lat: number, lng: number) => {
      if (!pickingGcpId) return;
      setDraftGcps((prev) =>
        prev.map((g) => (g.id === pickingGcpId ? { ...g, lat, lng } : g))
      );
      setPickingGcpId(null);
      setMode('navigate');
      setActiveTab('overlays');
      setSidebarOpen(true);
      setMobileScreen((prev) => (prev === 'map' ? 'survey' : prev));
    },
    [pickingGcpId]
  );

  const pickingGcpLabel =
    pickingGcpId ? draftGcps.find((g) => g.id === pickingGcpId)?.label ?? null : null;

  const handleOpenArcGisImport = useCallback(() => {
    setArcGisImportOpen(true);
  }, []);

  const handleOpenKmlImport = useCallback(() => {
    setKmlImportOpen(true);
  }, []);

  const handleOpenAttributeTable = useCallback((layer: SpatialLayerTarget) => {
    setAttributeTableLayer(layer);
    setAttributeTableOpen(true);
    setMobileScreen('table');
  }, []);

  const handleCloseAttributeTable = useCallback(() => {
    setAttributeTableOpen(false);
    setMobileScreen((prev) => (prev === 'table' ? 'map' : prev));
  }, []);

  const handleOpenSpatialAnalyst = useCallback(
    (layer: SpatialLayerTarget = 'waypoint', fieldId?: string) => {
      setSpatialLayer(layer);
      setSpatialInitialFieldId(fieldId);
      setSpatialAnalystOpen(true);
    },
    []
  );

  const handleOpenPolygonLandAnalysis = useCallback(
    (polyId: string | null = null) => {
      setPolygonLandAnalysisTargetId(polyId ?? selectedPolygonId ?? null);
      setPolygonLandAnalysisOpen(true);
    },
    [selectedPolygonId]
  );

  const handleAddDetectedWaypoints = useCallback(
    async (
      items: Array<{
        name: string;
        description: string;
        symbol: WaypointSymbol;
        latitude: number;
        longitude: number;
      }>
    ): Promise<number> => {
      if (items.length === 0) return 0;
      const rolling = [...store.waypoints];
      const prepared: Array<Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>> = [];

      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const nextCode = generateNextWaypointCode(rolling);
        const wpInput: Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'> = {
          id: generateDocId('wp'),
          code: nextCode,
          name: item.name,
          description: item.description,
          symbol: item.symbol,
          latitude: item.latitude,
          longitude: item.longitude,
          elevation: null,
          temperatureC: null,
          accuracy: null,
          source: 'map_click',
        };
        prepared.push(wpInput);
        rolling.unshift({
          ...wpInput,
          ownerId: 'local',
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        });
      }

      await history.runWithHistory('Place Detected Land-Use Waypoints', async () => {
        await store.importSurveyBundle({
          waypoints: prepared,
          polygons: [],
          tracks: [],
        });
      });
      return prepared.length;
    },
    [history, store]
  );

  const handleOpenSymbology = useCallback(
    (layer: SymbologyLayerTarget, symMode?: SymbologyMode, featureId: string | null = null) => {
      setSymbologyLayer(layer);
      setSymbologyInitialMode(symMode);
      setSymbologyInitialFeatureId(featureId ?? null);
      setSymbologyOpen(true);
    },
    []
  );

  const handleOpenGeometryConvert = useCallback(
    (nextMode: GeometryConvertMode, targetId: string | null = null) => {
      setGeometryConvertMode(nextMode);
      if (nextMode === 'polyline_to_polygon') {
        setGeometryConvertTrackId(targetId);
        setGeometryConvertPolygonId(null);
      } else {
        setGeometryConvertPolygonId(targetId);
        setGeometryConvertTrackId(null);
      }
      setGeometryConvertOpen(true);
    },
    []
  );

  const handleConvertPointsToPolygons = useCallback(
    async (
      newPolygons: Array<Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>>,
      removeWaypointIds: string[]
    ) => {
      if (newPolygons.length === 0) return;
      await history.runWithHistory('Convert Points to Polygon', async () => {
        await store.importSurveyBundle({
          waypoints: [],
          polygons: newPolygons,
          tracks: [],
        });
        for (const wpId of removeWaypointIds) {
          await store.deleteWaypoint(wpId);
        }
      });
      setSelectedPolygonId(newPolygons[0].id);
      setActiveTab('polygons');
      setSurveyMapOpen(true);
    },
    [history, store]
  );

  const handleConvertPolygonsToPolylines = useCallback(
    async (
      newTracks: Array<Omit<SurveyTrack, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>>,
      removePolygonIds: string[]
    ) => {
      if (newTracks.length === 0) return;
      await history.runWithHistory('Convert Polygon to Polyline', async () => {
        await store.importSurveyBundle({
          waypoints: [],
          polygons: [],
          tracks: newTracks,
        });
        for (const polyId of removePolygonIds) {
          await store.deletePolygon(polyId);
        }
      });
      setActiveTab('tracks');
      setSurveyMapOpen(true);
    },
    [history, store]
  );

  const handleConvertTracksToPolygons = useCallback(
    async (
      newPolygons: Array<Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>>,
      removeTrackIds: string[]
    ) => {
      if (newPolygons.length === 0) return;
      await history.runWithHistory('Close Path to Polygon', async () => {
        await store.importSurveyBundle({
          waypoints: [],
          polygons: newPolygons,
          tracks: [],
        });
        for (const trkId of removeTrackIds) {
          await store.deleteTrack(trkId);
        }
      });
      setSelectedPolygonId(newPolygons[0].id);
      setActiveTab('polygons');
      setSurveyMapOpen(true);
    },
    [history, store]
  );

  const handleCloseTrackToPolygon = useCallback(
    async (trk: SurveyTrack) => {
      const converted = convertTracksToPolygons({
        tracks: [trk],
        nameSuffix: 'Area',
        strokeColorMode: 'preserve',
        customStrokeColor: '#FACC15',
        fillColor: '#22C55E',
        fillOpacity: 0.25,
      });
      if (converted.length === 0) return;
      await handleConvertTracksToPolygons(converted, []);
    },
    [handleConvertTracksToPolygons]
  );

  const handleApplySymbologyRule = useCallback(
    (layer: SymbologyLayerTarget, rule: LayerSymbologyRule | null) => {
      const label = rule ? 'Apply Symbology' : 'Reset Symbology';
      void history.runWithHistory(label, () => {
        if (layer === 'polygon') {
          commitPolygonSymbology(rule);
        } else if (layer === 'track') {
          commitTrackSymbology(rule);
        } else {
          commitWaypointSymbology(rule);
        }
      });
    },
    [history, commitPolygonSymbology, commitTrackSymbology, commitWaypointSymbology]
  );

  const handlePersistSymbologyColors = useCallback(
    async (layer: SymbologyLayerTarget, rule: LayerSymbologyRule) => {
      await history.runWithHistory('Save Symbology Colors', async () => {
        if (layer === 'polygon') {
          for (const p of store.polygons) {
            const style = resolvePolygonColorFromRule(p, rule);
            await store.updatePolygon(p.id, {
              fillColor: style.fillColor,
              strokeColor: style.strokeColor,
              fillOpacity: style.fillOpacity,
            });
          }
        } else if (layer === 'track') {
          for (const t of store.tracks) {
            const color = resolveTrackColorFromRule(t, rule);
            await store.updateTrack(t.id, { color });
          }
        } else {
          for (const wp of store.waypoints) {
            const wpStyle = resolveWaypointStyleFromRule(wp, rule);
            if (wpStyle.symbol !== wp.symbol) {
              await store.updateWaypoint(wp.id, { symbol: wpStyle.symbol });
            }
          }
        }
      });
    },
    [store, history]
  );

  const handleImportArcGisBundle = useCallback(
    async (
      bundle: ArcGisImportBundle,
      selection: { waypoints: boolean; polygons: boolean; tracks: boolean },
      onProgress?: (done: number, total: number) => void
    ) => {
      const wps = selection.waypoints ? bundle.waypoints : [];
      const polys = selection.polygons ? bundle.polygons : [];
      const trks = selection.tracks ? bundle.tracks : [];

      const imported = await history.runWithHistory('Import ArcGIS Layer', () =>
        store.importSurveyBundle(
          {
            waypoints: wps,
            polygons: polys,
            tracks: trks,
          },
          onProgress
        )
      );

      if (imported.polygons.length > 0) {
        setSelectedPolygonId(imported.polygons[0].id);
        setActiveTab('polygons');
      } else if (imported.tracks.length > 0) {
        setActiveTab('tracks');
      } else if (imported.waypoints.length > 0) {
        setSelectedWaypointId(imported.waypoints[0].id);
        setActiveTab('waypoints');
      }

      if (bundle.bounds) {
        zoomToBounds(bundle.bounds);
      }
      setMode('navigate');
    },
    [store, history, zoomToBounds]
  );

  const showShapefileToast = useCallback((msg: string) => {
    setShapefileNotice(msg);
    if (shapefileNoticeTimerRef.current !== null) {
      window.clearTimeout(shapefileNoticeTimerRef.current);
    }
    shapefileNoticeTimerRef.current = window.setTimeout(() => {
      setShapefileNotice(null);
      shapefileNoticeTimerRef.current = null;
    }, 3600);
  }, []);

  const handleExportAndSaveSingleShapefile = useCallback(
    async (target: SingleShapefileTarget) => {
      const pkg = await exportSingleShapefileZip({
        target,
        waypoints: store.waypoints,
        polygons: store.polygons,
        tracks: store.tracks,
      });
      await savedShapefilesStore.savePackageInSurvey(pkg);
      showShapefileToast(`Exported "${pkg.filename}" & saved in Survey.`);
    },
    [store.waypoints, store.polygons, store.tracks, savedShapefilesStore, showShapefileToast]
  );

  const handleSaveSingleShapefilePackage = useCallback(
    async (pkg: GeneratedShapefilePackage) => {
      const rec = await savedShapefilesStore.savePackageInSurvey(pkg);
      showShapefileToast(`Saved "${pkg.filename}" in Survey.`);
      return rec;
    },
    [savedShapefilesStore, showShapefileToast]
  );

  const handleLoadSavedShapefileToSurvey = useCallback(
    async (record: SavedShapefileRecord) => {
      const buffer = await record.blob.arrayBuffer();
      const bundle = await parseShapefileZipBuffer(buffer, { mode: 'auto' });
      await handleImportArcGisBundle(bundle, {
        waypoints: bundle.waypoints.length > 0,
        polygons: bundle.polygons.length > 0,
        tracks: bundle.tracks.length > 0,
      });
      setSurveyMapOpen(true);
      showShapefileToast(`Loaded "${record.name}" into Survey layers.`);
    },
    [handleImportArcGisBundle, showShapefileToast]
  );

  const handleOpenTravelNav = useCallback(() => {
    if (telemetry.latitude === null || telemetry.longitude === null) {
      requestFix();
    }
    setNavFrom((prev) => {
      if (prev && prev.source !== 'gps') return prev;
      if (telemetry.latitude !== null && telemetry.longitude !== null) {
        return {
          id: 'nav-gps-origin',
          label: 'My GPS Location',
          subtitle: `${telemetry.latitude.toFixed(5)}, ${telemetry.longitude.toFixed(5)}`,
          lat: telemetry.latitude,
          lng: telemetry.longitude,
          source: 'gps',
        };
      }
      return prev;
    });
    setTravelNavOpen(true);
    setTravelNavMinimized(false);
    setMobileScreen('map');
  }, [telemetry.latitude, telemetry.longitude, requestFix]);

  const persistTravelRouteAsLineShapefile = useCallback(
    async (route: TravelRouteResult, downloadZip: boolean): Promise<TravelRouteResult> => {
      setIsSavingNavShapefile(true);
      try {
        const trackId = route.savedTrackId || generateDocId('trk');
        const safeFrom = route.from.label.slice(0, 26);
        const safeTo = route.to.label.slice(0, 26);
        const trackName = `Travel Route: ${safeFrom} to ${safeTo}`;
        const startedAt = route.points[0]?.timestamp ?? route.createdAtMs;
        const endedAt =
          route.points[route.points.length - 1]?.timestamp ??
          startedAt + Math.max(1000, route.durationSeconds * 1000);

        const routeTrackBase: Omit<SurveyTrack, 'ownerId' | 'createdAtMs' | 'updatedAtMs'> = {
          id: trackId,
          name: route.isSos ? `SOS ${trackName}` : trackName,
          color: route.isSos ? '#DC2626' : '#0EA5E9',
          lineStyle: 'solid',
          points: route.points,
          distanceMeters: route.distanceMeters,
          durationSeconds: route.durationSeconds,
          startedAt,
          endedAt,
          visible: true,
          attributes: {
            featureType: route.isSos ? 'sos_travel_route' : 'travel_route',
            origin: route.from.label,
            destination: route.to.label,
            travelMode: route.mode,
            steps: route.steps.length,
            ...(route.isSos ? { isSos: true, sosCategory: route.to.sosCategory ?? 'sos' } : {}),
          },
        };

        const existingTrack = store.tracks.find((t) => t.id === trackId);
        if (existingTrack) {
          await trackedStore.updateTrack(trackId, {
            name: routeTrackBase.name,
            points: routeTrackBase.points,
            distanceMeters: routeTrackBase.distanceMeters,
            attributes: routeTrackBase.attributes,
            visible: true,
          });
        } else {
          await trackedStore.addTrack(routeTrackBase);
        }

        const now = Date.now();
        const exportableTrack: SurveyTrack = {
          ...routeTrackBase,
          ownerId: existingTrack?.ownerId ?? store.user?.uid ?? 'local',
          createdAtMs: existingTrack?.createdAtMs ?? now,
          updatedAtMs: now,
        };

        const customStem = `travel_route_${safeFrom}_to_${safeTo}`;
        const pkg = await buildSingleShapefilePackage({
          target: { kind: 'track', id: trackId },
          waypoints: [],
          polygons: [],
          tracks: [exportableTrack],
          customName: customStem,
        });

        await savedShapefilesStore.savePackageInSurvey(pkg);

        if (downloadZip) {
          triggerDownload(pkg.blob, pkg.filename);
          showShapefileToast(`Downloaded "${pkg.filename}" & kept route in Survey.`);
        } else {
          showShapefileToast(`Kept travel route line shapefile "${pkg.filename}" in Survey.`);
        }

        const updated: TravelRouteResult = {
          ...route,
          savedTrackId: trackId,
          savedShapefileName: pkg.filename,
        };
        setActiveTravelRoute((prev) => (prev && prev.id === route.id ? updated : prev));
        return updated;
      } finally {
        setIsSavingNavShapefile(false);
      }
    },
    [store.tracks, store.user?.uid, trackedStore, savedShapefilesStore, showShapefileToast]
  );

  const handleCalculateTravelRoute = useCallback(
    async (
      overrideFrom?: NavEndpoint | null,
      overrideTo?: NavEndpoint | null,
      overrideMode?: RoadTravelMode,
      options?: { isSos?: boolean; keepZoom?: boolean }
    ) => {
      const origin = overrideFrom ?? navFrom;
      const dest = overrideTo ?? navTo;
      const travelModeToUse = overrideMode ?? navTravelMode;
      if (!origin || !dest) {
        setTravelRouteError('Select both From (Origin) and To (Destination) first.');
        return;
      }

      const isSosRoute = Boolean(options?.isSos || dest.isSos);
      if (isSosRoute) {
        setNavVoiceEnabled(true);
        setNavFollowGps(true);
        setNavAutoReroute(true);
      }

      navRouteAbortRef.current?.abort();
      const controller = new AbortController();
      navRouteAbortRef.current = controller;

      setIsRoutingTravel(true);
      setTravelRouteError(null);
      try {
        const fetched = await fetchTravelRoute(origin, dest, travelModeToUse, controller.signal);
        if (controller.signal.aborted) return;

        const result: TravelRouteResult = {
          ...fetched,
          isSos: isSosRoute,
        };

        setActiveTravelRoute(result);
        setNavActiveStepIndex(0);
        spokenNavAlertsRef.current = {
          routeId: result.id,
          lastStepSpoken: 0,
          approachSpokenForStep: -1,
          arrivedSpoken: false,
          offRouteSpokenAt: 0,
        };

        if (!options?.keepZoom) {
          let north = -90;
          let south = 90;
          let east = -180;
          let west = 180;
          for (const pt of result.points) {
            if (pt.lat > north) north = pt.lat;
            if (pt.lat < south) south = pt.lat;
            if (pt.lng > east) east = pt.lng;
            if (pt.lng < west) west = pt.lng;
          }
          zoomToBounds({ north, south, east, west });
          lastFollowPanRef.current = { lat: origin.lat, lng: origin.lng, at: Date.now() };
        }

        if (navVoiceEnabled || isSosRoute) {
          const firstCue = result.steps[0]?.spokenInstruction ?? '';
          const modeLabel = isSosRoute
            ? `Emergency SOS route to ${dest.label} ready.`
            : result.isFallbackDirect
              ? 'Direct path ready.'
              : 'Navigation route ready.';
          speakNavInstruction(
            `${modeLabel} Distance ${formatSpokenDistance(
              result.distanceMeters
            )}, estimated time ${formatDurationEta(result.durationSeconds)}. ${firstCue}`
          );
        }

        if (autoKeepRouteShapefile) {
          void persistTravelRouteAsLineShapefile(result, false);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setTravelRouteError(
          err instanceof Error ? err.message : 'Unable to calculate travel route.'
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsRoutingTravel(false);
        }
      }
    },
    [
      navFrom,
      navTo,
      navTravelMode,
      zoomToBounds,
      navVoiceEnabled,
      autoKeepRouteShapefile,
      persistTravelRouteAsLineShapefile,
    ]
  );

  const handleStartPickNavOnMap = useCallback(
    (target: 'from' | 'to') => {
      setMode(target === 'from' ? 'pick_nav_from' : 'pick_nav_to');
      setTravelNavMinimized(true);
      setMobileScreen('map');
      if (autoHideSurvey) setSidebarOpen(false);
    },
    [autoHideSurvey]
  );

  const handlePickNavMapCoord = useCallback(
    (lat: number, lng: number, targetOverride?: 'from' | 'to') => {
      const target =
        targetOverride ?? (mode === 'pick_nav_from' ? 'from' : 'to');
      const ep: NavEndpoint = {
        id: `nav-map-${target}-${Date.now()}`,
        label: `${target === 'from' ? 'Start' : 'Destination'} (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
        subtitle: 'Picked on Map',
        lat,
        lng,
        source: 'map_pick',
      };
      if (target === 'from') {
        setNavFrom(ep);
      } else {
        setNavTo(ep);
      }
      setMode('navigate');
      setTravelNavOpen(true);
      setTravelNavMinimized(false);
    },
    [mode]
  );

  const navProgress = useMemo(() => {
    if (!activeTravelRoute || telemetry.latitude === null || telemetry.longitude === null) {
      return null;
    }
    return computeNavProgress(activeTravelRoute, telemetry.latitude, telemetry.longitude);
  }, [activeTravelRoute, telemetry.latitude, telemetry.longitude]);

  useEffect(() => {
    if (!activeTravelRoute || !navProgress) return;
    setNavActiveStepIndex(navProgress.activeStepIndex);

    if (!navVoiceEnabled) return;
    let alerts = spokenNavAlertsRef.current;
    if (!alerts || alerts.routeId !== activeTravelRoute.id) {
      alerts = {
        routeId: activeTravelRoute.id,
        lastStepSpoken: 0,
        approachSpokenForStep: -1,
        arrivedSpoken: false,
        offRouteSpokenAt: 0,
      };
      spokenNavAlertsRef.current = alerts;
    }

    if (navProgress.arrived && !alerts.arrivedSpoken) {
      alerts.arrivedSpoken = true;
      speakNavInstruction(`You have arrived at ${activeTravelRoute.to.label}.`);
      return;
    }

    if (navProgress.offRoute) {
      const now = Date.now();
      if (!navAutoReroute && now - alerts.offRouteSpokenAt > 20000) {
        alerts.offRouteSpokenAt = now;
        speakNavInstruction('Off route. Tap re-route to recalculate directions.');
      }
      return;
    }

    const step = activeTravelRoute.steps[navProgress.activeStepIndex];
    if (!step) return;

    if (navProgress.activeStepIndex !== alerts.lastStepSpoken) {
      alerts.lastStepSpoken = navProgress.activeStepIndex;
      speakNavInstruction(step.spokenInstruction);
      return;
    }

    if (
      navProgress.distanceToNextTurnMeters <= 120 &&
      navProgress.distanceToNextTurnMeters >= 20 &&
      alerts.approachSpokenForStep !== navProgress.activeStepIndex
    ) {
      alerts.approachSpokenForStep = navProgress.activeStepIndex;
      speakNavInstruction(
        `In ${formatSpokenDistance(navProgress.distanceToNextTurnMeters)}, ${step.instruction}`
      );
    }
  }, [activeTravelRoute, navProgress, navVoiceEnabled, navAutoReroute]);

  // Real-time GPS Follow camera centering while navigating
  useEffect(() => {
    if (!navFollowGps || !activeTravelRoute || telemetry.latitude === null || telemetry.longitude === null) {
      return;
    }
    const now = Date.now();
    const last = lastFollowPanRef.current;
    const movedMeters = last
      ? geodesicDistanceMeters(last.lat, last.lng, telemetry.latitude, telemetry.longitude)
      : Infinity;

    if (!last || movedMeters >= 8 || now - last.at >= 4500) {
      lastFollowPanRef.current = { lat: telemetry.latitude, lng: telemetry.longitude, at: now };
      zoomTo(telemetry.latitude, telemetry.longitude, Math.max(cameraRef.current.zoom, 16));
    }
  }, [navFollowGps, activeTravelRoute, telemetry.latitude, telemetry.longitude, zoomTo]);

  // Real-time automatic off-route re-routing from current GPS position
  useEffect(() => {
    if (
      !activeTravelRoute ||
      !navProgress?.offRoute ||
      !navAutoReroute ||
      isRoutingTravel ||
      telemetry.latitude === null ||
      telemetry.longitude === null
    ) {
      return;
    }
    const now = Date.now();
    if (now - lastAutoRerouteAtRef.current < 14000) return;

    lastAutoRerouteAtRef.current = now;
    const gpsFrom: NavEndpoint = {
      id: `nav-gps-reroute-${now}`,
      label: 'My GPS Location',
      subtitle: `${telemetry.latitude.toFixed(5)}, ${telemetry.longitude.toFixed(5)}`,
      lat: telemetry.latitude,
      lng: telemetry.longitude,
      source: 'gps',
    };
    setNavFrom(gpsFrom);
    if (navVoiceEnabled) {
      speakNavInstruction('Off route. Recalculating from current GPS.');
    }
    void handleCalculateTravelRoute(gpsFrom, activeTravelRoute.to, navTravelMode, {
      isSos: activeTravelRoute.isSos,
      keepZoom: true,
    });
  }, [
    activeTravelRoute,
    navProgress?.offRoute,
    navAutoReroute,
    isRoutingTravel,
    telemetry.latitude,
    telemetry.longitude,
    navVoiceEnabled,
    navTravelMode,
    handleCalculateTravelRoute,
  ]);

  const handleToggleNavSimPlayback = useCallback(() => {
    if (!activeTravelRoute) return;
    if (gpsMotion.active && gpsMotion.trackId === activeTravelRoute.id) {
      stopGpsMotion();
      return;
    }
    startGpsMotionAlongPoints(
      `Nav: ${activeTravelRoute.from.label} → ${activeTravelRoute.to.label}`,
      activeTravelRoute.points,
      activeTravelRoute.id,
      false
    );
  }, [activeTravelRoute, gpsMotion.active, gpsMotion.trackId, stopGpsMotion, startGpsMotionAlongPoints]);

  const handleClearTravelRoute = useCallback(() => {
    navRouteAbortRef.current?.abort();
    cancelNavSpeech();
    if (activeTravelRoute && gpsMotion.active && gpsMotion.trackId === activeTravelRoute.id) {
      stopGpsMotion();
    }
    setActiveTravelRoute(null);
    setTravelRouteError(null);
    setNavActiveStepIndex(0);
    spokenNavAlertsRef.current = null;
  }, [activeTravelRoute, gpsMotion.active, gpsMotion.trackId, stopGpsMotion]);

  const handleImportKmlWaypoints = useCallback(
    async (
      waypoints: Array<Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>>,
      bounds: ImageOverlayBounds | null,
      onProgress?: (done: number, total: number) => void
    ) => {
      if (waypoints.length === 0) return;

      const imported = await history.runWithHistory('Import KML Waypoints', () =>
        store.importSurveyBundle(
          {
            waypoints,
            polygons: [],
            tracks: [],
          },
          onProgress
        )
      );

      if (imported.waypoints.length > 0) {
        setSelectedWaypointId(imported.waypoints[0].id);
        setActiveTab('waypoints');
      }

      if (bounds) {
        zoomToBounds(bounds);
      }
      setMode('navigate');
      setSurveyMapOpen(true);
    },
    [store, history, zoomToBounds]
  );

  const handleSaveDrawingsToSurvey = useCallback(async () => {
    if (mapDrawingsStore.drawings.length === 0) return;

    const samplePoints = <T,>(items: T[], maxCount: number): T[] => {
      if (items.length <= maxCount) return items;
      const out: T[] = [];
      const step = (items.length - 1) / (maxCount - 1);
      for (let i = 0; i < maxCount; i++) {
        out.push(items[Math.min(items.length - 1, Math.round(i * step))]);
      }
      return out;
    };

    const polyInputs: Array<Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>> = [];
    const trkInputs: Array<Omit<SurveyTrack, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>> = [];

    let polyCounter = store.polygons.length;
    let trkCounter = store.tracks.length;

    for (const d of mapDrawingsStore.drawings) {
      if (d.closed && d.points.length >= 3) {
        polyCounter += 1;
        const vertices = samplePoints(d.points, 480).map((pt) => ({
          lat: pt.lat,
          lng: pt.lng,
        }));
        const toolLabel =
          d.tool === 'rectangle'
            ? 'Drawn Box'
            : d.tool === 'circle'
              ? 'Drawn Circle'
              : 'Drawn Area';
        polyInputs.push({
          id: generateDocId('poly'),
          name: `${toolLabel} ${polyCounter}`,
          description: `Created with Map Draw (${d.tool})`,
          strokeColor: d.color,
          fillColor: d.color,
          fillOpacity: d.fillOpacity > 0 ? d.fillOpacity : 0.22,
          vertices,
          areaSqMeters: geodesicPolygonAreaSqMeters(vertices),
          perimeterMeters: geodesicPolygonPerimeterMeters(vertices),
          visible: true,
        });
      } else if (!d.closed && d.points.length >= 2) {
        trkCounter += 1;
        const sampled = samplePoints(d.points, 4500);
        const points: TrackPoint[] = sampled.map((pt, i) => ({
          lat: pt.lat,
          lng: pt.lng,
          ele: null,
          timestamp: d.createdAtMs + i * 100,
          speed: null,
        }));
        const toolLabel =
          d.tool === 'arrow'
            ? 'Drawn Arrow'
            : d.tool === 'line'
              ? 'Drawn Line'
              : 'Freehand Stroke';
        const startedAt = points[0].timestamp;
        const endedAt = points[points.length - 1].timestamp;
        trkInputs.push({
          id: generateDocId('trk'),
          name: `${toolLabel} ${trkCounter}`,
          color: d.color,
          points,
          distanceMeters: trackDistanceMeters(points),
          durationSeconds: Math.max(1, Math.round((endedAt - startedAt) / 1000)),
          startedAt,
          endedAt,
          visible: true,
        });
      }
    }

    if (polyInputs.length === 0 && trkInputs.length === 0) return;

    const imported = await history.runWithHistory('Save Drawings to Survey', async () => {
      const res = await store.importSurveyBundle({
        waypoints: [],
        polygons: polyInputs,
        tracks: trkInputs,
      });
      mapDrawingsStore.clearDrawings();
      return res;
    });

    setMode('navigate');

    if (imported.polygons.length > 0) {
      setSelectedPolygonId(imported.polygons[0].id);
      setActiveTab('polygons');
    } else if (imported.tracks.length > 0) {
      setActiveTab('tracks');
    }
  }, [mapDrawingsStore, store, history]);

  const handleCloseDrawingsToPolygons = useCallback(async () => {
    if (mapDrawingsStore.drawings.length === 0) return;

    const polyInputs: Array<Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>> = [];
    const remaining: MapDrawingStroke[] = [];
    let polyCounter = store.polygons.length;

    for (const d of mapDrawingsStore.drawings) {
      const vertices = closePathToPolygonVertices(d.points, 480);
      if (vertices.length >= 3) {
        polyCounter += 1;
        const toolLabel =
          d.tool === 'rectangle'
            ? 'Drawn Box'
            : d.tool === 'circle'
              ? 'Drawn Circle'
              : 'Closed Path Area';
        const safeColor = /^#[0-9A-Fa-f]{6}$/.test(d.color) ? d.color.toUpperCase() : '#FACC15';
        polyInputs.push({
          id: generateDocId('poly'),
          name: `${toolLabel} ${polyCounter}`,
          description: `Closed path from Map Draw (${d.tool})`,
          strokeColor: safeColor,
          fillColor: safeColor,
          fillOpacity: d.fillOpacity > 0 ? d.fillOpacity : 0.24,
          vertices,
          areaSqMeters: geodesicPolygonAreaSqMeters(vertices),
          perimeterMeters: geodesicPolygonPerimeterMeters(vertices),
          visible: true,
        });
      } else {
        remaining.push(d);
      }
    }

    if (polyInputs.length === 0) return;

    const imported = await history.runWithHistory('Close Drawn Path to Polygon', async () => {
      const res = await store.importSurveyBundle({
        waypoints: [],
        polygons: polyInputs,
        tracks: [],
      });
      mapDrawingsStore.replaceDrawings(remaining);
      return res;
    });

    setMode('navigate');
    if (imported.polygons.length > 0) {
      setSelectedPolygonId(imported.polygons[0].id);
      setActiveTab('polygons');
      setSurveyMapOpen(true);
    }
  }, [mapDrawingsStore, store, history]);

  const handleAddDrawingWithHistory = useCallback(
    (stroke: MapDrawingStroke) => {
      void history.runWithHistory('Add Drawing', () => {
        mapDrawingsStore.addDrawing(stroke);
      });
    },
    [history, mapDrawingsStore]
  );

  const handleDeleteDrawingWithHistory = useCallback(
    (id: string) => {
      void history.runWithHistory('Erase Drawing', () => {
        mapDrawingsStore.deleteDrawing(id);
      });
    },
    [history, mapDrawingsStore]
  );

  const handleClearDrawingsWithHistory = useCallback(() => {
    void history.runWithHistory('Clear Drawings', () => {
      mapDrawingsStore.clearDrawings();
    });
  }, [history, mapDrawingsStore]);

  const hasDraftUndo =
    (mode === 'draw_polygon' && draftVertices.length > 0) ||
    (mode === 'draw_line' && lineDraftPoints.length > 0) ||
    (mode === 'trace_route' && tracePoints.length > 0) ||
    (mode === 'cut_polygon' && cutLinePoints.length > 0);
  const hasDraftRedo =
    (mode === 'draw_polygon' && draftRedoStack.length > 0) ||
    (mode === 'draw_line' && lineRedoStack.length > 0) ||
    (mode === 'trace_route' && traceRedoStack.length > 0) ||
    (mode === 'cut_polygon' && cutRedoStack.length > 0);

  const canUndoNow = !history.isApplying && (hasDraftUndo || history.canUndo);
  const canRedoNow = !history.isApplying && (hasDraftRedo || history.canRedo);

  const activeUndoLabel =
    mode === 'draw_polygon' && draftVertices.length > 0
      ? 'Draft Vertex'
      : mode === 'draw_line' && lineDraftPoints.length > 0
        ? 'Line Point'
        : mode === 'trace_route' && tracePoints.length > 0
          ? 'Trace Point'
          : mode === 'cut_polygon' && cutLinePoints.length > 0
            ? 'Cut Point'
            : history.undoLabel;

  const activeRedoLabel =
    mode === 'draw_polygon' && draftRedoStack.length > 0
      ? 'Draft Vertex'
      : mode === 'draw_line' && lineRedoStack.length > 0
        ? 'Line Point'
        : mode === 'trace_route' && traceRedoStack.length > 0
          ? 'Trace Point'
          : mode === 'cut_polygon' && cutRedoStack.length > 0
            ? 'Cut Point'
            : history.redoLabel;

  const handleUndoAction = useCallback(() => {
    if (history.isApplying) return;
    if (mode === 'draw_polygon' && draftVertices.length > 0) {
      handleUndoDraftVertex();
      return;
    }
    if (mode === 'draw_line' && lineDraftPoints.length > 0) {
      handleUndoLinePoint();
      return;
    }
    if (mode === 'trace_route' && tracePoints.length > 0) {
      handleUndoTracePoint();
      return;
    }
    if (mode === 'cut_polygon' && cutLinePoints.length > 0) {
      handleUndoCutPoint();
      return;
    }
    if (history.canUndo) {
      void history.undo();
    }
  }, [
    history,
    mode,
    draftVertices.length,
    lineDraftPoints.length,
    tracePoints.length,
    cutLinePoints.length,
    handleUndoDraftVertex,
    handleUndoLinePoint,
    handleUndoTracePoint,
    handleUndoCutPoint,
  ]);

  const handleRedoAction = useCallback(() => {
    if (history.isApplying) return;
    if (mode === 'draw_polygon' && draftRedoStack.length > 0) {
      handleRedoDraftVertex();
      return;
    }
    if (mode === 'draw_line' && lineRedoStack.length > 0) {
      handleRedoLinePoint();
      return;
    }
    if (mode === 'trace_route' && traceRedoStack.length > 0) {
      handleRedoTracePoint();
      return;
    }
    if (mode === 'cut_polygon' && cutRedoStack.length > 0) {
      handleRedoCutPoint();
      return;
    }
    if (history.canRedo) {
      void history.redo();
    }
  }, [
    history,
    mode,
    draftRedoStack.length,
    lineRedoStack.length,
    traceRedoStack.length,
    cutRedoStack.length,
    handleRedoDraftVertex,
    handleRedoLinePoint,
    handleRedoTracePoint,
    handleRedoCutPoint,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const active = document.activeElement as HTMLElement | null;
      const el = target ?? active;
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (canUndoNow) {
          e.preventDefault();
          handleUndoAction();
        }
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        if (canRedoNow) {
          e.preventDefault();
          handleRedoAction();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canUndoNow, canRedoNow, handleUndoAction, handleRedoAction]);

  const navItems: { id: ConsoleTab; label: string; icon: React.ReactNode }[] = [
    { id: 'waypoints', label: 'Waypoints', icon: <MapPin className="w-3.5 h-3.5" /> },
    { id: 'polygons', label: 'Polygons', icon: <Pentagon className="w-3.5 h-3.5" /> },
    { id: 'tracks', label: 'Tracks', icon: <Route className="w-3.5 h-3.5" /> },
    { id: 'overlays', label: 'Image Map Overlays', icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 'export', label: 'Export', icon: <Download className="w-3.5 h-3.5" /> },
    { id: 'offline', label: 'Offline', icon: <HardDrive className="w-3.5 h-3.5" /> },
  ];

  const handleSelectWaypoint = useCallback((wp: Waypoint) => {
    setSelectedWaypointId(wp.id);
    setActiveTab('waypoints');
  }, []);

  const handleSelectPolygon = useCallback((poly: SurveyPolygon) => {
    setSelectedPolygonId(poly.id);
    setActiveTab('polygons');
  }, []);

  const hasPosition = telemetry.latitude !== null && telemetry.longitude !== null;

  return (
    <div className="h-[100dvh] flex flex-col bg-[#07090E] text-slate-100 overflow-hidden">
      {/* Active Google Maps Quota Notice (persisted top-level per Section 8 Case A) */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2 text-xs md:text-sm sticky top-0 z-50 shadow-sm shrink-0 flex flex-wrap items-center justify-center gap-3">
          <span className="text-center">
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
          {effectiveMapEngine === 'google' && (
            <button
              type="button"
              onClick={switchToOfflineMap}
              className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer shrink-0"
            >
              Use Satellite / OSM
            </button>
          )}
          <button
            type="button"
            onClick={() => setQuotaExceeded(false)}
            aria-label="Dismiss quota warning"
            className="px-1.5 py-0.5 rounded border border-amber-300 bg-amber-100 hover:bg-amber-200 text-amber-900 text-[11px] font-medium cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 3-Zone Top Bar */}
      <header className="flex items-center justify-between gap-4 sm:gap-8 px-3 sm:px-4 py-2 sm:py-2.5 bg-[#0B0E17] border-b border-slate-800 shrink-0">
        {/* Zone 1: Brand Title + Emblem */}
        <a
          href="#top"
          onClick={(e) => e.preventDefault()}
          className="inline-flex items-center gap-2 font-display text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          <BrandLogo className="w-6 h-6 sm:w-7 sm:h-7 shrink-0" />
          <span className="text-sm sm:text-base">{APP_BRAND.fullName}</span>
        </a>

        {/* Zone 2: Clean Single-Line Navigation Links (Desktop — click active tab to toggle collapse) */}
        <nav className="hidden lg:flex items-center gap-4 xl:gap-5 text-xs font-medium text-slate-400">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (attributeTableOpen) {
                  setAttributeTableOpen(false);
                  setActiveTab(item.id);
                  setSidebarOpen(true);
                  setMobileScreen('survey');
                } else if (activeTab === item.id && sidebarOpen) {
                  setSidebarOpen(false);
                } else {
                  setActiveTab(item.id);
                  setSidebarOpen(true);
                }
              }}
              title={
                !attributeTableOpen && activeTab === item.id && sidebarOpen
                  ? `Collapse ${item.label} Survey Console`
                  : `Open ${item.label} in Survey Console`
              }
              className={`inline-flex items-center gap-1.5 pb-0.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !attributeTableOpen && activeTab === item.id && sidebarOpen
                  ? 'border-sky-500 text-white'
                  : 'border-transparent hover:text-slate-200'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              if (attributeTableOpen) {
                handleCloseAttributeTable();
              } else {
                handleOpenAttributeTable('polygon');
              }
            }}
            title="Open separate Table View for Polygon, WP & Track"
            className={`inline-flex items-center gap-1.5 pb-0.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              attributeTableOpen
                ? 'border-amber-400 text-amber-200 font-semibold'
                : 'border-transparent hover:text-slate-200'
            }`}
          >
            <Table2 className="w-3.5 h-3.5 text-amber-400" />
            <span>Tables</span>
          </button>
        </nav>

        {/* Zone 3: Undo/Redo + Help Menu + Primary Action */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center rounded border border-slate-700/80 bg-[#111722] overflow-hidden shrink-0">
            <button
              type="button"
              disabled={!canUndoNow}
              onClick={handleUndoAction}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-200 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              title={
                activeUndoLabel
                  ? `Undo ${activeUndoLabel} (Ctrl+Z)`
                  : 'Undo (Ctrl+Z)'
              }
              aria-label="Undo"
            >
              <Undo2 className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden sm:inline">Undo</span>
            </button>
            <div className="w-px h-4 bg-slate-700/80" />
            <button
              type="button"
              disabled={!canRedoNow}
              onClick={handleRedoAction}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-200 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              title={
                activeRedoLabel
                  ? `Redo ${activeRedoLabel} (Ctrl+Y)`
                  : 'Redo (Ctrl+Y)'
              }
              aria-label="Redo"
            >
              <Redo2 className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden sm:inline">Redo</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setHelpSection('spatial');
              setHelpOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="TerraNavGPS Premium Help Menu & Spatial Analyst Guide"
          >
            <HelpCircle className="w-4 h-4 text-sky-400" />
            <span>Help</span>
          </button>
          <button
            type="button"
            onClick={() => setPremiumModalOpen(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title={`${APP_BRAND.fullName} — ${PREMIUM_CONFIG.priceDisplay} ${PREMIUM_CONFIG.billingModel}`}
          >
            <Crown className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Premium</span>
            <span className="font-mono-tabular text-[11px]">{premiumEntitlement.displayPrice}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (store.user) {
                setActiveTab('offline');
                setSidebarOpen(true);
                setMobileScreen('survey');
              } else {
                void store.signInWithGoogle();
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-500 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {store.user ? (
              <>
                <Cloud className="w-3.5 h-3.5" />
                <span>{store.syncState === 'offline' ? 'Sync Queued' : 'Cloud Synced'}</span>
              </>
            ) : (
              <>
                <CloudOff className="w-3.5 h-3.5" />
                <span>Sync Account</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Offline Status Banner */}
      {!isOnline && (
        <div className="flex items-center justify-center gap-2 px-3 py-1 bg-amber-950/70 border-b border-amber-500/40 text-[11px] sm:text-xs text-amber-200 shrink-0">
          <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="truncate">
            Offline Mode — Serving cached map tiles &amp; local survey queue.
          </span>
        </div>
      )}

      {/* Compact Mobile GPS Strip when viewing Map Screen */}
      {mobileScreen === 'map' && !attributeTableOpen && (
        <GpsDashboardStrip
          telemetry={telemetry}
          coordFormat={coordFormat}
          onChangeCoordFormat={setCoordFormat}
          waypointCount={store.waypoints.length}
          activePolygonAreaSqM={activePolygonAreaSqM}
          activePolygonPerimeterM={activePolygonPerimeterM}
          activeTrackDistanceM={activeTrackDistanceM}
          isTracking={trackStatus === 'recording'}
          onRetryGps={requestFix}
          onOpenManualCoords={() => {
            setActiveTab('offline');
            setMobileScreen('survey');
          }}
          mobileCompact
        />
      )}

      {/* Full GPS Device-Style Telemetry Dashboard (Always on Desktop, or on Mobile 'gps' screen) */}
      <div
        className={
          attributeTableOpen
            ? 'hidden'
            : mobileScreen === 'gps'
              ? 'flex-1 overflow-y-auto lg:flex-none lg:overflow-visible'
              : 'hidden lg:block'
        }
      >
        <GpsDashboardStrip
          telemetry={telemetry}
          coordFormat={coordFormat}
          onChangeCoordFormat={setCoordFormat}
          waypointCount={store.waypoints.length}
          activePolygonAreaSqM={activePolygonAreaSqM}
          activePolygonPerimeterM={activePolygonPerimeterM}
          activeTrackDistanceM={activeTrackDistanceM}
          isTracking={trackStatus === 'recording'}
          onRetryGps={requestFix}
          onOpenManualCoords={() => {
            setActiveTab('offline');
            setSidebarOpen(true);
            setMobileScreen('survey');
          }}
        />

        {/* Mobile Quick Actions on GPS Telemetry Screen */}
        {mobileScreen === 'gps' && (
          <div className="lg:hidden p-3 space-y-2.5 bg-[#07090E]">
            <div className="text-xs font-display font-semibold text-slate-300">
              Field Quick Actions
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!hasPosition}
                onClick={() => void handleQuickMarkGpsWaypoint()}
                className="flex items-center justify-center gap-2 py-3 px-3 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-xs font-semibold text-white cursor-pointer"
              >
                <LocateFixed className="w-4 h-4" />
                <span>Mark GPS Waypoint</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingPolygonId(null);
                  setMode('draw_polygon');
                  setMobileScreen('map');
                }}
                className="flex items-center justify-center gap-2 py-3 px-3 rounded bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950 cursor-pointer"
              >
                <Pentagon className="w-4 h-4" />
                <span>Draw Polygon</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('tracks');
                  if (trackStatus === 'idle' && hasPosition) {
                    handleStartTrack();
                  }
                  setMobileScreen('survey');
                }}
                className="flex items-center justify-center gap-2 py-3 px-3 rounded bg-[#111722] border border-slate-700 text-xs font-semibold text-orange-300 cursor-pointer"
              >
                <Navigation className="w-4 h-4" />
                <span>{trackStatus === 'recording' ? 'View Active Track' : 'Track Recorder'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('offline');
                  setMobileScreen('survey');
                }}
                className="flex items-center justify-center gap-2 py-3 px-3 rounded bg-[#111722] border border-slate-700 text-xs font-semibold text-sky-300 cursor-pointer"
              >
                <HardDrive className="w-4 h-4" />
                <span>Manual Coords / Offline</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Separate Full-Screen Table View for Polygon, WP, Track */}
      {attributeTableOpen && (
        <section className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#07090E]">
          <AttributeTableModal
            open={attributeTableOpen}
            separateScreen={true}
            onClose={handleCloseAttributeTable}
            layer={attributeTableLayer}
            onChangeLayer={setAttributeTableLayer}
            waypoints={store.waypoints}
            tracks={store.tracks}
            polygons={store.polygons}
            schemaByLayer={attributeSchemaStore.schemas}
            onAddField={attributeSchemaStore.addField}
            onRemoveField={attributeSchemaStore.removeField}
            onUpdateWaypoint={trackedStore.updateWaypoint}
            onDeleteWaypoint={trackedStore.deleteWaypoint}
            onUpdateTrack={trackedStore.updateTrack}
            onDeleteTrack={trackedStore.deleteTrack}
            onUpdatePolygon={trackedStore.updatePolygon}
            onDeletePolygon={trackedStore.deletePolygon}
            onZoomTo={(lat, lng, zoom) => {
              handleCloseAttributeTable();
              zoomTo(lat, lng, zoom);
            }}
            onZoomToBounds={(bounds) => {
              handleCloseAttributeTable();
              zoomToBounds(bounds);
            }}
            onSelectWaypoint={setSelectedWaypointId}
            onSelectPolygon={setSelectedPolygonId}
            onLaunchSpatialAnalyst={(targetLayer, fieldId) => {
              handleCloseAttributeTable();
              handleOpenSpatialAnalyst(targetLayer, fieldId);
            }}
            canUndo={canUndoNow}
            canRedo={canRedoNow}
            undoLabel={activeUndoLabel}
            redoLabel={activeRedoLabel}
            onUndo={handleUndoAction}
            onRedo={handleRedoAction}
            onRunWithHistory={history.runWithHistory}
          />
        </section>
      )}

      {/* Main Split Workspace: Left Field Survey Console + Right GIS Map Stage */}
      <main
        className={`flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden ${
          attributeTableOpen || mobileScreen === 'gps' ? 'hidden' : 'flex'
        } ${!attributeTableOpen && mobileScreen === 'gps' ? 'lg:flex' : ''}`}
      >
        {/* Left Survey Panel (Bottom half on Mobile Split Survey View) */}
        <div
          className={`order-2 lg:order-1 ${
            mobileScreen === 'survey' ? 'flex flex-1 min-h-0' : 'hidden'
          } lg:flex lg:flex-none`}
        >
          {sidebarOpen ? (
            <aside className="w-full lg:w-[375px] xl:w-[400px] bg-[#0B0E17] lg:border-r border-slate-800 flex flex-col flex-1 lg:flex-none h-full min-h-0">
              {/* Collapsible Survey Header & Quick-Key Tools (Auto-Hiding) */}
              <div ref={surveyQuickToolsRef} className="bg-[#07090E] border-b border-slate-800 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-1">
                  <div className="flex items-center gap-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => setSurveyQuickToolsOpen((v) => !v)}
                      aria-expanded={surveyQuickToolsOpen}
                      title="Expand or collapse quick Survey capture tools"
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-display font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        surveyQuickToolsOpen ||
                        mode === 'draw_polygon' ||
                        mode === 'draw_line' ||
                        trackStatus === 'recording'
                          ? 'bg-sky-600/20 border-sky-500/60 text-sky-200 hover:bg-sky-600/30'
                          : 'bg-[#131A27] border-slate-800 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      <Wrench className="w-3 h-3 text-sky-400 shrink-0" />
                      <span>Survey Tools</span>
                      {trackStatus === 'recording' && (
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-pulse shrink-0" />
                      )}
                      <ChevronDown
                        className={`w-3 h-3 text-slate-400 shrink-0 transition-transform ${
                          surveyQuickToolsOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={toggleDirectLineColorBar}
                      aria-expanded={directLineColorBarOpen}
                      title={
                        directLineColorBarOpen
                          ? 'Collapse Direct Line Color Bar'
                          : 'Show Direct Line Color Bar'
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[10.5px] font-display font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        directLineColorBarOpen
                          ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-100'
                          : 'bg-[#131A27] border-slate-800 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/60 shrink-0"
                        style={{ backgroundColor: lineColor }}
                      />
                      <Palette className="w-3 h-3 text-cyan-300 shrink-0" />
                      <span>{directLineColorBarOpen ? 'Hide Color' : 'Line Color'}</span>
                      <ChevronDown
                        className={`w-3 h-3 text-slate-400 shrink-0 transition-transform ${
                          directLineColorBarOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (activeTab === 'export' || activeTab === 'offline') {
                          setActiveTab('waypoints');
                          setSurveyMapOpen(true);
                        } else {
                          setSurveyMapOpen((v) => !v);
                        }
                      }}
                      title={surveyMapOpen ? 'Hide Split Map' : 'Show Split Map'}
                      className={`lg:hidden inline-flex items-center gap-1 py-1 px-2 rounded border text-[10.5px] font-display font-semibold transition-colors cursor-pointer ${
                        surveyMapOpen && activeTab !== 'export' && activeTab !== 'offline'
                          ? 'bg-sky-600/20 border-sky-500/50 text-sky-300'
                          : 'bg-[#131A27] border-slate-800 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <MapIcon className="w-3 h-3 shrink-0" />
                      <span>
                        {surveyMapOpen && activeTab !== 'export' && activeTab !== 'offline'
                          ? 'Hide Map'
                          : 'Show Map'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={toggleAutoHideSurvey}
                      aria-pressed={!autoHideSurvey}
                      title={
                        autoHideSurvey
                          ? 'Auto-Hide ON: Survey collapses automatically when digitizing or clicking the map (click to Pin open)'
                          : 'Pinned Open: Survey stays open (click to enable Auto-Hide)'
                      }
                      className={`inline-flex items-center gap-1 px-1.5 py-1 rounded border text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        autoHideSurvey
                          ? 'bg-[#131A27] border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800'
                          : 'bg-amber-500/20 border-amber-400/60 text-amber-200 hover:bg-amber-500/30'
                      }`}
                    >
                      {autoHideSurvey ? (
                        <>
                          <PinOff className="w-3 h-3 text-sky-400 shrink-0" />
                          <span className="hidden sm:inline">Auto-Hide</span>
                        </>
                      ) : (
                        <>
                          <Pin className="w-3 h-3 text-amber-300 shrink-0" />
                          <span className="hidden sm:inline">Pinned</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSurveyQuickToolsOpen(false);
                        setSidebarOpen(false);
                        setMobileScreen('map');
                      }}
                      title="Collapse Survey Console"
                      className="inline-flex items-center justify-center p-1 rounded border border-slate-800 bg-[#131A27] text-slate-300 hover:text-white hover:bg-slate-800 shrink-0 cursor-pointer"
                    >
                      <PanelLeftClose className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {surveyQuickToolsOpen && (
                  <div className="flex items-center gap-1 px-2 pb-1.5 pt-0.5">
                    <button
                      type="button"
                      disabled={!hasPosition}
                      onClick={() => {
                        setSurveyQuickToolsOpen(false);
                        void handleQuickMarkGpsWaypoint();
                      }}
                      className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 py-1 px-1.5 rounded bg-[#131A27] hover:bg-rose-950/50 border border-slate-800 hover:border-rose-500/50 disabled:opacity-40 text-[10.5px] font-display font-semibold text-rose-300 transition-colors cursor-pointer"
                      title="Mark Waypoint at Current Position"
                    >
                      <LocateFixed className="w-3 h-3 text-rose-400 shrink-0" />
                      <span className="truncate">Mark GPS</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSurveyQuickToolsOpen(false);
                        setActiveTab('polygons');
                        setEditingPolygonId(null);
                        setCutTargetPolygonId(null);
                        setCutLinePoints([]);
                        setCutRedoStack([]);
                        setDraftRedoStack([]);
                        setJoinPolygonIds([]);
                        const nextMode = mode === 'draw_polygon' ? 'navigate' : 'draw_polygon';
                        setMode(nextMode);
                        if (nextMode === 'draw_polygon') {
                          setSurveyMapOpen(true);
                          autoHideSurveyConsole();
                        }
                      }}
                      className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1 py-1 px-1.5 rounded border text-[10.5px] font-display font-semibold transition-colors cursor-pointer ${
                        mode === 'draw_polygon'
                          ? 'bg-amber-500 border-amber-400 text-slate-950'
                          : 'bg-[#131A27] hover:bg-amber-950/40 border-slate-800 hover:border-amber-500/50 text-amber-300'
                      }`}
                      title="Digitize Area Polygon"
                    >
                      <Pentagon className="w-3 h-3 shrink-0" />
                      <span className="truncate">Polygon</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSurveyQuickToolsOpen(false);
                        if (mode === 'draw_line') {
                          handleCancelDrawLine();
                        } else {
                          setActiveTab('tracks');
                          handleStartDrawLine('road');
                        }
                      }}
                      className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1 py-1 px-1.5 rounded border text-[10.5px] font-display font-semibold transition-colors cursor-pointer ${
                        mode === 'draw_line'
                          ? 'bg-cyan-500 border-cyan-400 text-slate-950'
                          : 'bg-[#131A27] hover:bg-cyan-950/40 border-slate-800 hover:border-cyan-500/50 text-cyan-300'
                      }`}
                      title="Draw Line (Roads, Rivers, Trails)"
                    >
                      <Spline className="w-3 h-3 shrink-0" />
                      <span className="truncate">Line</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSurveyQuickToolsOpen(false);
                        setActiveTab('tracks');
                        if (trackStatus === 'idle' && hasPosition) {
                          handleStartTrack();
                        }
                      }}
                      className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1 py-1 px-1.5 rounded border text-[10.5px] font-display font-semibold transition-colors cursor-pointer ${
                        trackStatus === 'recording'
                          ? 'bg-orange-600 border-orange-400 text-white'
                          : 'bg-[#131A27] hover:bg-orange-950/40 border-slate-800 hover:border-orange-500/50 text-orange-300'
                      }`}
                      title="Open or Start Track Recorder"
                    >
                      <Navigation className="w-3 h-3 shrink-0" />
                      <span className="truncate">{trackStatus === 'recording' ? 'Rec' : 'Track'}</span>
                    </button>
                  </div>
                )}

                {/* Collapsible Direct Line Color Bar in Survey Header */}
                {directLineColorBarOpen && (
                  <div className="px-2 pb-1.5 pt-1 border-t border-slate-800/80 bg-[#0B0E17] space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
                        Direct Line Color Bar
                      </span>
                      <div className="flex items-center gap-1">
                        {(['solid', 'dashed', 'dotted'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setLineStyle(st)}
                            className={`px-1.5 py-0.5 rounded border text-[9.5px] font-medium capitalize cursor-pointer ${
                              lineStyle === st
                                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                                : 'bg-[#131A27] border-slate-800 text-slate-400 hover:text-white'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            setLineRoadSnap(false);
                            setActiveTab('tracks');
                            handleStartDrawLine();
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-[10px] font-semibold text-white cursor-pointer"
                          title="Start drawing a Direct Line with this color"
                        >
                          <Spline className="w-2.5 h-2.5" />
                          <span>Draw</span>
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {QUICK_LINE_COLORS.map((c) => {
                        const isSelected = lineColor.toLowerCase() === c.hex.toLowerCase();
                        return (
                          <button
                            key={c.hex}
                            type="button"
                            onClick={() => {
                              setLineColor(c.hex);
                              setActiveTrackColor(c.hex);
                            }}
                            title={`${c.label} (${c.hex})`}
                            aria-label={c.label}
                            className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                              isSelected
                                ? 'border-white scale-110 ring-2 ring-cyan-400/80'
                                : 'border-slate-600 hover:scale-105'
                            }`}
                            style={{ backgroundColor: c.hex }}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Console Tab Strip — single compact horizontal line */}
              <div className="flex items-center justify-between gap-1 border-b border-slate-800 px-1.5 bg-[#0E131D] shrink-0">
                <div className="grid grid-cols-6 flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('waypoints')}
                    title="Waypoints & Stations"
                    className={`flex items-center justify-center gap-1 px-1 py-1.5 text-[10.5px] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === 'waypoints'
                        ? 'border-rose-500 text-white bg-rose-500/5 lg:bg-transparent'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <MapPin className="w-3 h-3 text-rose-400 shrink-0" />
                    <span className="truncate">WP</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('polygons')}
                    title="Survey Polygons"
                    className={`flex items-center justify-center gap-1 px-1 py-1.5 text-[10.5px] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === 'polygons'
                        ? 'border-emerald-500 text-white bg-emerald-500/5 lg:bg-transparent'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Pentagon className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span className="truncate">Poly</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('tracks')}
                    title="Tracks & Linear Features"
                    className={`flex items-center justify-center gap-1 px-1 py-1.5 text-[10.5px] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === 'tracks'
                        ? 'border-orange-500 text-white bg-orange-500/5 lg:bg-transparent'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Route className="w-3 h-3 text-orange-400 shrink-0" />
                    <span className="truncate">Track</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('overlays');
                      setSurveyMapOpen(true);
                    }}
                    title="Image Map Overlays"
                    className={`flex items-center justify-center gap-1 px-1 py-1.5 text-[10.5px] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === 'overlays'
                        ? 'border-sky-400 text-white bg-sky-500/10 lg:bg-transparent'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Layers className="w-3 h-3 text-sky-400 shrink-0" />
                    <span className="truncate">Ovl</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('export')}
                    title="Import & Export GIS Data"
                    className={`flex items-center justify-center gap-1 px-1 py-1.5 text-[10.5px] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === 'export'
                        ? 'border-sky-500 text-white bg-sky-500/5 lg:bg-transparent'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Download className="w-3 h-3 text-sky-400 shrink-0" />
                    <span className="truncate">Exp</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('offline')}
                    title="Offline Maps & Cloud Sync"
                    className={`flex items-center justify-center gap-1 px-1 py-1.5 text-[10.5px] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === 'offline'
                        ? 'border-sky-500 text-white bg-sky-500/5 lg:bg-transparent'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <HardDrive className="w-3 h-3 text-sky-400 shrink-0" />
                    <span className="truncate">Off</span>
                  </button>
                </div>
              </div>

              {/* Active Panel Body */}
              <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                {activeTab === 'waypoints' && (
                  <WaypointsPanel
                    waypoints={store.waypoints}
                    telemetry={telemetry}
                    mode={mode}
                    selectedWaypointId={selectedWaypointId}
                    onChangeMode={(nextMode) => {
                      setMode(nextMode);
                      if (nextMode === 'add_waypoint') {
                        setSurveyMapOpen(true);
                        autoHideSurveyConsole();
                      }
                    }}
                    onSelectWaypoint={handleSelectWaypoint}
                    onZoomTo={(lat, lng) => zoomTo(lat, lng, 17)}
                    onAddWaypoint={trackedStore.addWaypoint}
                    onUpdateWaypoint={trackedStore.updateWaypoint}
                    onDeleteWaypoint={trackedStore.deleteWaypoint}
                    onOpenKmlImport={handleOpenKmlImport}
                    onOpenArcGisImport={handleOpenArcGisImport}
                    onOpenAttributeTable={() => handleOpenAttributeTable('waypoint')}
                    onOpenSpatialAnalyst={() => handleOpenSpatialAnalyst('waypoint')}
                    onOpenPointsToPolygon={() =>
                      handleOpenGeometryConvert('points_to_polygon', null)
                    }
                    onOpenSymbology={(symMode, featureId) =>
                      handleOpenSymbology('waypoint', symMode, featureId ?? null)
                    }
                    onExportSingleShapefile={(wpId) =>
                      handleExportAndSaveSingleShapefile({ kind: 'waypoint', id: wpId })
                    }
                    waypointSymbologyRule={waypointSymbology}
                    activeSymbologyMode={waypointSymbology?.mode ?? 'single'}
                  />
                )}

                {activeTab === 'polygons' && (
                  <PolygonsPanel
                    polygons={styledPolygons}
                    mode={mode}
                    draftVertices={draftVertices}
                    selectedPolygonId={selectedPolygonId}
                    editingPolygonId={editingPolygonId}
                    onStartDrawPolygon={() => {
                      setEditingPolygonId(null);
                      setCutTargetPolygonId(null);
                      setCutLinePoints([]);
                      setCutRedoStack([]);
                      setDraftRedoStack([]);
                      setJoinPolygonIds([]);
                      setMode('draw_polygon');
                      setSurveyMapOpen(true);
                      autoHideSurveyConsole();
                    }}
                    onUndoDraftVertex={handleUndoDraftVertex}
                    onRedoDraftVertex={handleRedoDraftVertex}
                    canRedoDraftVertex={draftRedoStack.length > 0}
                    onDeleteDraftVertex={handleDeleteDraftVertex}
                    onFinishDraftPolygon={() => void handleFinishDraftPolygon()}
                    onCancelDraftPolygon={handleCancelDraftPolygon}
                    onSelectPolygon={handleSelectPolygon}
                    onToggleEditVertices={handleToggleEditVertices}
                    onUpdatePolygon={trackedStore.updatePolygon}
                    cutTargetPolygonId={cutTargetPolygonId}
                    cutLinePoints={cutLinePoints}
                    cutPreviewPieces={cutPreview.pieces}
                    cutPreviewError={cutPreview.ok ? null : (cutPreview.reason ?? null)}
                    joinPolygonIds={joinPolygonIds}
                    joinPreviewVertices={joinPreview.vertices}
                    joinPreviewError={joinPreview.ok ? null : (joinPreview.reason ?? null)}
                    joinBridgeGap={joinBridgeGap}
                    replaceOriginalsOnOp={replaceOriginalsOnOp}
                    onChangeReplaceOriginals={setReplaceOriginalsOnOp}
                    onChangeJoinBridgeGap={setJoinBridgeGap}
                    onStartCutPolygon={handleStartCutPolygon}
                    onSelectCutTarget={handleSelectCutTarget}
                    onUndoCutPoint={handleUndoCutPoint}
                    onRedoCutPoint={handleRedoCutPoint}
                    canRedoCutPoint={cutRedoStack.length > 0}
                    onClearCutLine={handleClearCutLine}
                    onApplyCutPolygon={handleApplyCutPolygon}
                    onCancelCutPolygon={handleCancelCutPolygon}
                    onStartJoinPolygons={handleStartJoinPolygons}
                    onToggleJoinPolygon={handleToggleJoinPolygon}
                    onApplyJoinPolygons={handleApplyJoinPolygons}
                    onCancelJoinPolygons={handleCancelJoinPolygons}
                    onDeletePolygon={trackedStore.deletePolygon}
                    onZoomTo={zoomTo}
                    onOpenArcGisImport={handleOpenArcGisImport}
                    onOpenAttributeTable={() => handleOpenAttributeTable('polygon')}
                    onOpenSpatialAnalyst={() => handleOpenSpatialAnalyst('polygon')}
                    onOpenSymbology={(symMode, featureId) =>
                      handleOpenSymbology('polygon', symMode, featureId ?? null)
                    }
                    onOpenPolygonToPolyline={(polyId) =>
                      handleOpenGeometryConvert('polygon_to_polyline', polyId ?? null)
                    }
                    onAnalyzePolygonLandUse={(polyId) =>
                      handleOpenPolygonLandAnalysis(polyId ?? null)
                    }
                    onExportSingleShapefile={(polyId) =>
                      handleExportAndSaveSingleShapefile({ kind: 'polygon', id: polyId })
                    }
                    hasImageOverlays={imageOverlayStore.overlays.length > 0}
                    onClipRasterByPolygon={(polyId) => {
                      setPreselectedClipPolygon({ polygonId: polyId, ts: Date.now() });
                      if (!activeGeorefOverlayId && imageOverlayStore.overlays[0]) {
                        setActiveGeorefOverlayId(imageOverlayStore.overlays[0].id);
                      }
                      setActiveTab('overlays');
                      setSidebarOpen(true);
                      setMobileScreen('survey');
                    }}
                    activeSymbologyMode={polygonSymbology?.mode ?? 'single'}
                  />
                )}

                {activeTab === 'tracks' && (
                  <TracksPanel
                    tracks={styledTracks}
                    telemetry={telemetry}
                    mode={mode}
                    tracePoints={tracePoints}
                    resolvedTracePoints={resolvedTracePoints}
                    roadSnapEnabled={roadSnapEnabled}
                    onToggleRoadSnap={setRoadSnapEnabled}
                    roadTravelMode={roadTravelMode}
                    onChangeRoadTravelMode={setRoadTravelMode}
                    isRoutingTrace={isRoutingTrace}
                    isRoutingLiveGps={isRoutingLiveGps}
                    gpsMotion={gpsMotion}
                    onPlayTrackMotion={handlePlayTrackMotion}
                    onPlayTraceMotion={handlePlayTraceMotion}
                    onStopGpsMotion={stopGpsMotion}
                    onChangeSimSpeed={handleChangeSimSpeed}
                    onSnapTrackToRoad={handleSnapTrackToRoad}
                    snappingTrackId={snappingTrackId}
                    trackStatus={trackStatus}
                    activePoints={activeTrackPoints}
                    activeDurationSec={activeDurationSec}
                    activeColor={activeTrackColor}
                    onChangeActiveColor={(c) => {
                      setActiveTrackColor(c);
                      setLineColor(c);
                    }}
                    colorBarOpen={directLineColorBarOpen}
                    onToggleColorBar={toggleDirectLineColorBar}
                    onStartTrack={handleStartTrack}
                    onPauseTrack={() => setTrackStatus('paused')}
                    onResumeTrack={() => setTrackStatus('recording')}
                    onStopAndSaveTrack={handleStopAndSaveTrack}
                    onLogManualTrackPoint={handleLogManualTrackPoint}
                    onStartTrace={() => {
                      setTraceRedoStack([]);
                      setMode('trace_route');
                      setSurveyMapOpen(true);
                      autoHideSurveyConsole();
                    }}
                    onUndoTracePoint={handleUndoTracePoint}
                    onRedoTracePoint={handleRedoTracePoint}
                    canRedoTracePoint={traceRedoStack.length > 0}
                    onFinishTrace={handleFinishTrace}
                    onCloseTraceToPolygon={handleCloseTraceToPolygon}
                    onCancelTrace={handleCancelTrace}
                    editingLineId={editingLineId}
                    onStartDrawLine={handleStartDrawLine}
                    onCancelDrawLine={handleCancelDrawLine}
                    onToggleEditLine={handleToggleEditLine}
                    onUpdateTrack={trackedStore.updateTrack}
                    onDeleteTrack={trackedStore.deleteTrack}
                    onCloseTrackToPolygon={handleCloseTrackToPolygon}
                    onOpenPathToPolygon={(trackId) =>
                      handleOpenGeometryConvert('polyline_to_polygon', trackId ?? null)
                    }
                    onZoomTo={zoomTo}
                    onOpenAttributeTable={() => handleOpenAttributeTable('track')}
                    onOpenSpatialAnalyst={() => handleOpenSpatialAnalyst('track')}
                    onOpenSymbology={(symMode, featureId) =>
                      handleOpenSymbology('track', symMode ?? 'categorized', featureId ?? null)
                    }
                    onExportSingleShapefile={(trkId) =>
                      handleExportAndSaveSingleShapefile({ kind: 'track', id: trkId })
                    }
                    activeSymbologyMode={trackSymbology?.mode ?? 'single'}
                  />
                )}

                {activeTab === 'overlays' && (
                  <ImageOverlayPanel
                    overlays={imageOverlayStore.overlays}
                    polygons={store.polygons}
                    activeOverlayId={activeGeorefOverlayId}
                    onSelectActiveOverlay={(id) => {
                      setActiveGeorefOverlayId(id);
                      if (!id && mode === 'pick_georef_map') {
                        setPickingGcpId(null);
                        setMode('navigate');
                      }
                    }}
                    preselectedClipPolygon={preselectedClipPolygon}
                    draftGcps={draftGcps}
                    onChangeDraftGcps={setDraftGcps}
                    pickingGcpId={pickingGcpId}
                    onStartPickMapCoord={handleStartPickGeorefMapCoord}
                    onCancelPickMapCoord={handleCancelPickGeorefMapCoord}
                    mode={mode}
                    onImportImage={handleImportImageOverlay}
                    onUpdateMeta={imageOverlayStore.updateOverlayMeta}
                    onApplyGcps={imageOverlayStore.applyOverlayGcps}
                    onApplyManualBounds={imageOverlayStore.applyManualBoundsAndRotation}
                    onNudgeTransform={imageOverlayStore.nudgeTransform}
                    onApplyWorldFile={imageOverlayStore.applyOverlayWorldFile}
                    onFitToView={(id) => {
                      const { center, latSpan } = getPlacementView();
                      return imageOverlayStore.fitOverlayToView(id, center, latSpan);
                    }}
                    onClipOverlay={imageOverlayStore.clipOverlayByPolygon}
                    onClearOverlayClip={imageOverlayStore.clearOverlayClipMask}
                    onExportClippedRaster={imageOverlayStore.exportClippedRaster}
                    onStartDrawPolygon={() => {
                      setEditingPolygonId(null);
                      setActiveTab('polygons');
                      setMode('draw_polygon');
                      setMobileScreen('map');
                    }}
                    onZoomToBounds={zoomToBounds}
                    onDeleteOverlay={imageOverlayStore.deleteOverlay}
                  />
                )}

                {activeTab === 'export' && (
                  <ExportPanel
                    waypoints={store.waypoints}
                    polygons={store.polygons}
                    tracks={store.tracks}
                    savedShapefiles={savedShapefilesStore.savedShapefiles}
                    onSaveSingleShapefile={handleSaveSingleShapefilePackage}
                    onLoadSavedShapefileToSurvey={handleLoadSavedShapefileToSurvey}
                    onDeleteSavedShapefile={savedShapefilesStore.removeSavedShapefile}
                    selectedWaypointId={selectedWaypointId}
                    selectedPolygonId={selectedPolygonId}
                    onOpenKmlImport={handleOpenKmlImport}
                    onOpenArcGisImport={handleOpenArcGisImport}
                    onOpenMapLayout={() => setMapLayoutOpen(true)}
                  />
                )}

                {activeTab === 'offline' && (
                  <OfflinePanel
                    mapInstance={mapInstance}
                    mapEngine={effectiveMapEngine}
                    onSwitchToOfflineMap={switchToOfflineMap}
                    activeLayer={activeLayer}
                    telemetry={telemetry}
                    onSetManualPosition={setManualPosition}
                    onResumeLiveGps={resumeLiveGps}
                    onZoomTo={zoomTo}
                    user={store.user}
                    syncState={store.syncState}
                    authError={store.authError}
                    onSignIn={() => void store.signInWithGoogle()}
                    onSignOut={() => void store.signOutUser()}
                  />
                )}
              </div>

              {/* Footer Install PWA Trigger when available */}
              <div className="px-3 py-2 border-t border-slate-800 bg-[#0E131D] flex items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] font-mono-tabular text-slate-400 truncate">
                  {store.waypoints.length} WP · {store.polygons.length} Poly · {store.tracks.length} Trk
                </span>
                <PWAInstallButton />
              </div>
            </aside>
          ) : (
            <div className="hidden lg:flex py-2 px-1 bg-[#0B0E17] border-r border-slate-800 flex-col items-center gap-2 shrink-0 w-11">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title="Open Survey Console"
                className="w-full flex flex-col items-center justify-center gap-1 py-2 px-1 rounded bg-[#111722] border border-slate-700 text-[10px] font-display font-semibold text-slate-200 hover:bg-slate-800 hover:border-sky-500/60 cursor-pointer transition-colors"
              >
                <PanelLeftOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>Survey</span>
              </button>
              <div className="w-6 h-px bg-slate-800" />
              <div className="flex flex-col items-center gap-1 w-full">
                {navItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setSidebarOpen(true);
                    }}
                    title={`Open ${item.label}`}
                    className={`w-8 h-8 rounded flex items-center justify-center border transition-colors cursor-pointer ${
                      activeTab === item.id
                        ? 'bg-sky-600/20 border-sky-500/50 text-sky-300'
                        : 'bg-[#111722]/70 border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    {item.icon}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Main Stage on Desktop / Full Map or Split Top Pane on Mobile */}
        <div
          onPointerDownCapture={() => {
            setSurveyQuickToolsOpen(false);
            if (autoHideSurvey && sidebarOpen && window.innerWidth >= 1024) {
              setSidebarOpen(false);
            }
          }}
          className={`order-1 lg:order-2 flex-col ${
            mobileScreen === 'map'
              ? 'flex flex-1 min-h-0'
              : mobileScreen === 'survey' &&
                  surveyMapOpen &&
                  activeTab !== 'export' &&
                  activeTab !== 'offline'
                ? 'flex h-[44dvh] min-h-[225px] max-h-[370px] shrink-0 border-b border-slate-800 lg:h-full lg:min-h-0 lg:max-h-none lg:flex-1 lg:shrink lg:border-b-0'
                : 'hidden lg:flex lg:flex-1 lg:min-h-0'
          }`}
        >
          {effectiveMapEngine === 'google' ? (
            <GoogleGpsMapViewport
              apiKey={mapsApiKey}
              telemetry={telemetry}
              activeLayer={activeLayer}
              onChangeLayer={setActiveLayer}
              onSwitchToOfflineMap={switchToOfflineMap}
              mode={mode}
              onChangeMode={setMode}
              waypoints={store.waypoints}
              polygons={styledPolygons}
              tracks={styledTracks}
              activeTrackPoints={activeTrackPoints}
              activeTrackColor={activeTrackColor}
              tracePoints={tracePoints}
              resolvedTracePoints={resolvedTracePoints}
              roadSnapEnabled={roadSnapEnabled}
              onToggleRoadSnap={setRoadSnapEnabled}
              roadTravelMode={roadTravelMode}
              onChangeRoadTravelMode={setRoadTravelMode}
              isRoutingTrace={isRoutingTrace}
              onRegisterRoadRouter={handleRegisterRoadRouter}
              isPlayingGpsSim={gpsMotion.active}
              onPlayGpsAlongTrace={handlePlayTraceMotion}
              onStopGpsSim={stopGpsMotion}
              draftVertices={draftVertices}
              polyBorderSnapEnabled={polyBorderSnapEnabled}
              onTogglePolyBorderSnap={setPolyBorderSnapEnabled}
              editingPolygonId={editingPolygonId}
              selectedWaypointId={selectedWaypointId}
              onMapAddWaypoint={(lat, lng) => void handleMapAddWaypoint(lat, lng)}
              onSelectWaypoint={handleSelectWaypoint}
              onAddTracePoint={handleAddTracePoint}
              onMoveTracePoint={handleMoveTracePoint}
              onDeleteTracePoint={handleDeleteTracePoint}
              onFinishTrace={() => void handleFinishTrace()}
              onCloseTraceToPolygon={() => void handleCloseTraceToPolygon()}
              onUndoTracePoint={handleUndoTracePoint}
              onRedoTracePoint={handleRedoTracePoint}
              canRedoTracePoint={traceRedoStack.length > 0}
              onCancelTrace={handleCancelTrace}
              onAddDraftVertex={handleAddDraftVertex}
              onMoveDraftVertex={handleMoveDraftVertex}
              onDeleteDraftVertex={handleDeleteDraftVertex}
              onFinishDraftPolygon={() => void handleFinishDraftPolygon()}
              onUndoDraftVertex={handleUndoDraftVertex}
              onRedoDraftVertex={handleRedoDraftVertex}
              canRedoDraftVertex={draftRedoStack.length > 0}
              onCancelDraftPolygon={handleCancelDraftPolygon}
              onMoveEditingVertex={(id, idx, lat, lng, zoomHint) =>
                void handleMoveEditingVertex(id, idx, lat, lng, zoomHint)
              }
              onDeleteEditingVertex={(id, idx) => void handleDeleteEditingVertex(id, idx)}
              onInsertEditingVertex={(id, idx, lat, lng, zoomHint) =>
                void handleInsertEditingVertex(id, idx, lat, lng, zoomHint)
              }
              onFinishEditingPolygon={() => handleToggleEditVertices(null)}
              onSelectPolygon={handleSelectPolygon}
              lineCategory={lineCategory}
              lineColor={lineColor}
              lineStyle={lineStyle}
              lineName={lineName}
              lineRoadSnap={lineRoadSnap}
              isRoutingLine={isRoutingLine}
              lineDraftPoints={lineDraftPoints}
              resolvedLinePoints={resolvedLinePoints}
              canRedoLinePoint={lineRedoStack.length > 0}
              editingLineId={editingLineId}
              onChangeLineCategory={handleChangeLineCategory}
              onChangeLineColor={setLineColor}
              onChangeLineStyle={setLineStyle}
              onChangeLineName={setLineName}
              onToggleLineRoadSnap={setLineRoadSnap}
              onAddLinePoint={handleAddLinePoint}
              onMoveLinePoint={handleMoveLinePoint}
              onDeleteLinePoint={handleDeleteLinePoint}
              onUndoLinePoint={handleUndoLinePoint}
              onRedoLinePoint={handleRedoLinePoint}
              onCancelDrawLine={handleCancelDrawLine}
              onFinishDrawLine={() => void handleFinishDrawLine()}
              onCloseLineToPolygon={() => void handleCloseLineToPolygon()}
              directLineColorBarOpen={directLineColorBarOpen}
              onToggleDirectLineColorBar={toggleDirectLineColorBar}
              onToggleEditLine={handleToggleEditLine}
              onMoveEditingLineVertex={(id, idx, lat, lng) =>
                void handleMoveEditingLineVertex(id, idx, lat, lng)
              }
              onDeleteEditingLineVertex={(id, idx) => void handleDeleteEditingLineVertex(id, idx)}
              onInsertEditingLineVertex={(id, idx, lat, lng) =>
                void handleInsertEditingLineVertex(id, idx, lat, lng)
              }
              focusTarget={focusTarget}
              focusBounds={focusBounds}
              imageOverlays={imageOverlayStore.overlays}
              activeGeorefOverlayId={activeGeorefOverlayId}
              activeGeorefGcps={draftGcps}
              pickingGcpLabel={pickingGcpLabel}
              onPickGeorefMapCoord={handlePickGeorefMapCoord}
              onQuickImportImage={(file) => void handleQuickImportMapImage(file)}
              onOpenImageOverlays={handleOpenImageOverlays}
              onSaveSearchAsWaypoint={(loc) => void handleSaveSearchAsWaypoint(loc)}
              cutTargetPolygonId={cutTargetPolygonId}
              cutLinePoints={cutLinePoints}
              cutPreviewPieces={cutPreview.pieces}
              cutPreviewError={cutPreview.ok ? null : (cutPreview.reason ?? null)}
              joinPolygonIds={joinPolygonIds}
              joinPreviewVertices={joinPreview.vertices}
              joinPreviewError={joinPreview.ok ? null : (joinPreview.reason ?? null)}
              joinBridgeGap={joinBridgeGap}
              onChangeJoinBridgeGap={setJoinBridgeGap}
              onStartCutPolygon={handleStartCutPolygon}
              onSelectCutTarget={handleSelectCutTarget}
              onAddCutPoint={handleAddCutPoint}
              onMoveCutPoint={handleMoveCutPoint}
              onDeleteCutPoint={handleDeleteCutPoint}
              onUndoCutPoint={handleUndoCutPoint}
              onRedoCutPoint={handleRedoCutPoint}
              canRedoCutPoint={cutRedoStack.length > 0}
              onClearCutLine={handleClearCutLine}
              onApplyCutPolygon={() => void handleApplyCutPolygon()}
              onCancelCutPolygon={handleCancelCutPolygon}
              onStartJoinPolygons={handleStartJoinPolygons}
              onToggleJoinPolygon={handleToggleJoinPolygon}
              onApplyJoinPolygons={() => void handleApplyJoinPolygons()}
              onCancelJoinPolygons={handleCancelJoinPolygons}
              onOpenArcGisImport={handleOpenArcGisImport}
              mapDrawings={mapDrawingsStore.drawings}
              onAddDrawing={handleAddDrawingWithHistory}
              onDeleteDrawing={handleDeleteDrawingWithHistory}
              onUndoDrawing={handleUndoAction}
              onRedoDrawing={handleRedoAction}
              canUndoDrawing={canUndoNow}
              canRedoDrawing={canRedoNow}
              onClearDrawings={handleClearDrawingsWithHistory}
              onSaveDrawingsToSurvey={handleSaveDrawingsToSurvey}
              onCloseDrawingsToPolygons={handleCloseDrawingsToPolygons}
              spatialOverlay={spatialOverlay}
              onToggleSpatialOverlayVisible={() =>
                setSpatialOverlay((prev) => (prev ? { ...prev, visible: !prev.visible } : null))
              }
              onOpenSpatialAnalyst={() =>
                handleOpenSpatialAnalyst(
                  activeTab === 'polygons'
                    ? 'polygon'
                    : activeTab === 'tracks'
                      ? 'track'
                      : 'waypoint'
                )
              }
              onClearSpatialOverlay={() => setSpatialOverlay(null)}
              onOpenMapLayout={() => setMapLayoutOpen(true)}
              polygonSymbologyRule={polygonSymbology}
              trackSymbologyRule={trackSymbology}
              waypointSymbologyRule={waypointSymbology}
              onOpenSymbology={handleOpenSymbology}
              layerVisibility={layerVisibility}
              onChangeLayerVisibility={handleChangeLayerVisibility}
              onOpenLayerPanel={handleOpenLayerPanel}
              travelRoute={activeTravelRoute}
              navActiveStepIndex={navActiveStepIndex}
              onOpenTravelNav={handleOpenTravelNav}
              onPickNavMapCoord={handlePickNavMapCoord}
              onRegisterBaseMapSosSearch={handleRegisterBaseMapSosSearch}
              initialCenter={{ lat: cameraRef.current.lat, lng: cameraRef.current.lng }}
              initialZoom={cameraRef.current.zoom}
              onCameraSync={handleCameraSync}
              onAnalyzePolygon={(polyId) => handleOpenPolygonLandAnalysis(polyId)}
              quotaExceeded={quotaExceeded}
              onRetryGoogleMaps={switchToGoogleMaps}
              isVisible={mobileScreen === 'map' || (mobileScreen === 'survey' && surveyMapOpen)}
              compact={mobileScreen === 'survey'}
            />
          ) : (
            <GpsMapViewport
              telemetry={telemetry}
              activeLayer={activeLayer}
              onChangeLayer={setActiveLayer}
              mode={mode}
              onChangeMode={setMode}
              waypoints={store.waypoints}
              polygons={styledPolygons}
              tracks={styledTracks}
              activeTrackPoints={activeTrackPoints}
              activeTrackColor={activeTrackColor}
              tracePoints={tracePoints}
              resolvedTracePoints={resolvedTracePoints}
              roadSnapEnabled={roadSnapEnabled}
              onToggleRoadSnap={setRoadSnapEnabled}
              roadTravelMode={roadTravelMode}
              onChangeRoadTravelMode={setRoadTravelMode}
              isRoutingTrace={isRoutingTrace}
              onRegisterRoadRouter={handleRegisterRoadRouter}
              isPlayingGpsSim={gpsMotion.active}
              onPlayGpsAlongTrace={handlePlayTraceMotion}
              onStopGpsSim={stopGpsMotion}
              draftVertices={draftVertices}
              polyBorderSnapEnabled={polyBorderSnapEnabled}
              onTogglePolyBorderSnap={setPolyBorderSnapEnabled}
              editingPolygonId={editingPolygonId}
              onMapAddWaypoint={(lat, lng) => void handleMapAddWaypoint(lat, lng)}
              onSelectWaypoint={handleSelectWaypoint}
              onAddTracePoint={handleAddTracePoint}
              onMoveTracePoint={handleMoveTracePoint}
              onDeleteTracePoint={handleDeleteTracePoint}
              onFinishTrace={() => void handleFinishTrace()}
              onCloseTraceToPolygon={() => void handleCloseTraceToPolygon()}
              onUndoTracePoint={handleUndoTracePoint}
              onRedoTracePoint={handleRedoTracePoint}
              canRedoTracePoint={traceRedoStack.length > 0}
              onCancelTrace={handleCancelTrace}
              onAddDraftVertex={handleAddDraftVertex}
              onMoveDraftVertex={handleMoveDraftVertex}
              onDeleteDraftVertex={handleDeleteDraftVertex}
              onFinishDraftPolygon={() => void handleFinishDraftPolygon()}
              onUndoDraftVertex={handleUndoDraftVertex}
              onRedoDraftVertex={handleRedoDraftVertex}
              canRedoDraftVertex={draftRedoStack.length > 0}
              onCancelDraftPolygon={handleCancelDraftPolygon}
              onMoveEditingVertex={(id, idx, lat, lng, zoomHint) =>
                void handleMoveEditingVertex(id, idx, lat, lng, zoomHint)
              }
              onDeleteEditingVertex={(id, idx) => void handleDeleteEditingVertex(id, idx)}
              onInsertEditingVertex={(id, idx, lat, lng, zoomHint) =>
                void handleInsertEditingVertex(id, idx, lat, lng, zoomHint)
              }
              onFinishEditingPolygon={() => handleToggleEditVertices(null)}
              onSelectPolygon={handleSelectPolygon}
              lineCategory={lineCategory}
              lineColor={lineColor}
              lineStyle={lineStyle}
              lineName={lineName}
              lineRoadSnap={lineRoadSnap}
              isRoutingLine={isRoutingLine}
              lineDraftPoints={lineDraftPoints}
              resolvedLinePoints={resolvedLinePoints}
              canRedoLinePoint={lineRedoStack.length > 0}
              editingLineId={editingLineId}
              onChangeLineCategory={handleChangeLineCategory}
              onChangeLineColor={setLineColor}
              onChangeLineStyle={setLineStyle}
              onChangeLineName={setLineName}
              onToggleLineRoadSnap={setLineRoadSnap}
              onAddLinePoint={handleAddLinePoint}
              onMoveLinePoint={handleMoveLinePoint}
              onDeleteLinePoint={handleDeleteLinePoint}
              onUndoLinePoint={handleUndoLinePoint}
              onRedoLinePoint={handleRedoLinePoint}
              onCancelDrawLine={handleCancelDrawLine}
              onFinishDrawLine={() => void handleFinishDrawLine()}
              onCloseLineToPolygon={() => void handleCloseLineToPolygon()}
              directLineColorBarOpen={directLineColorBarOpen}
              onToggleDirectLineColorBar={toggleDirectLineColorBar}
              onToggleEditLine={handleToggleEditLine}
              onMoveEditingLineVertex={(id, idx, lat, lng) =>
                void handleMoveEditingLineVertex(id, idx, lat, lng)
              }
              onDeleteEditingLineVertex={(id, idx) => void handleDeleteEditingLineVertex(id, idx)}
              onInsertEditingLineVertex={(id, idx, lat, lng) =>
                void handleInsertEditingLineVertex(id, idx, lat, lng)
              }
              focusTarget={focusTarget}
              focusBounds={focusBounds}
              imageOverlays={imageOverlayStore.overlays}
              activeGeorefOverlayId={activeGeorefOverlayId}
              activeGeorefGcps={draftGcps}
              pickingGcpLabel={pickingGcpLabel}
              onPickGeorefMapCoord={handlePickGeorefMapCoord}
              onQuickImportImage={(file) => void handleQuickImportMapImage(file)}
              onOpenImageOverlays={handleOpenImageOverlays}
              onSaveSearchAsWaypoint={(loc) => void handleSaveSearchAsWaypoint(loc)}
              cutTargetPolygonId={cutTargetPolygonId}
              cutLinePoints={cutLinePoints}
              cutPreviewPieces={cutPreview.pieces}
              cutPreviewError={cutPreview.ok ? null : (cutPreview.reason ?? null)}
              joinPolygonIds={joinPolygonIds}
              joinPreviewVertices={joinPreview.vertices}
              joinPreviewError={joinPreview.ok ? null : (joinPreview.reason ?? null)}
              joinBridgeGap={joinBridgeGap}
              onChangeJoinBridgeGap={setJoinBridgeGap}
              onStartCutPolygon={handleStartCutPolygon}
              onSelectCutTarget={handleSelectCutTarget}
              onAddCutPoint={handleAddCutPoint}
              onMoveCutPoint={handleMoveCutPoint}
              onDeleteCutPoint={handleDeleteCutPoint}
              onUndoCutPoint={handleUndoCutPoint}
              onRedoCutPoint={handleRedoCutPoint}
              canRedoCutPoint={cutRedoStack.length > 0}
              onClearCutLine={handleClearCutLine}
              onApplyCutPolygon={() => void handleApplyCutPolygon()}
              onCancelCutPolygon={handleCancelCutPolygon}
              onStartJoinPolygons={handleStartJoinPolygons}
              onToggleJoinPolygon={handleToggleJoinPolygon}
              onApplyJoinPolygons={() => void handleApplyJoinPolygons()}
              onCancelJoinPolygons={handleCancelJoinPolygons}
              onOpenArcGisImport={handleOpenArcGisImport}
              mapDrawings={mapDrawingsStore.drawings}
              onAddDrawing={handleAddDrawingWithHistory}
              onDeleteDrawing={handleDeleteDrawingWithHistory}
              onUndoDrawing={handleUndoAction}
              onRedoDrawing={handleRedoAction}
              canUndoDrawing={canUndoNow}
              canRedoDrawing={canRedoNow}
              onClearDrawings={handleClearDrawingsWithHistory}
              onSaveDrawingsToSurvey={handleSaveDrawingsToSurvey}
              onCloseDrawingsToPolygons={handleCloseDrawingsToPolygons}
              spatialOverlay={spatialOverlay}
              onToggleSpatialOverlayVisible={() =>
                setSpatialOverlay((prev) => (prev ? { ...prev, visible: !prev.visible } : null))
              }
              onOpenSpatialAnalyst={() =>
                handleOpenSpatialAnalyst(
                  activeTab === 'polygons'
                    ? 'polygon'
                    : activeTab === 'tracks'
                      ? 'track'
                      : 'waypoint'
                )
              }
              onClearSpatialOverlay={() => setSpatialOverlay(null)}
              onOpenMapLayout={() => setMapLayoutOpen(true)}
              polygonSymbologyRule={polygonSymbology}
              trackSymbologyRule={trackSymbology}
              waypointSymbologyRule={waypointSymbology}
              onOpenSymbology={handleOpenSymbology}
              layerVisibility={layerVisibility}
              onChangeLayerVisibility={handleChangeLayerVisibility}
              liveBlendLayer={liveBlendLayer}
              liveBlendOpacity={liveBlendOpacity}
              onChangeLiveBlendLayer={handleChangeLiveBlendLayer}
              onChangeLiveBlendOpacity={handleChangeLiveBlendOpacity}
              onOpenLayerPanel={handleOpenLayerPanel}
              travelRoute={activeTravelRoute}
              navActiveStepIndex={navActiveStepIndex}
              onOpenTravelNav={handleOpenTravelNav}
              onPickNavMapCoord={handlePickNavMapCoord}
              onMapReady={setMapInstance}
              isVisible={mobileScreen === 'map' || (mobileScreen === 'survey' && surveyMapOpen)}
              compact={mobileScreen === 'survey'}
              canUseGoogleMaps={isOnline}
              onSwitchToGoogleMaps={switchToGoogleMaps}
              initialCenter={{ lat: cameraRef.current.lat, lng: cameraRef.current.lng }}
              initialZoom={cameraRef.current.zoom}
              onCameraSync={handleCameraSync}
            />
          )}
        </div>
      </main>

      {/* Mobile Handheld Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden grid grid-cols-6 bg-[#0B0E17] border-t border-slate-800 shrink-0 h-13"
      >
        <button
          type="button"
          onClick={() => {
            setAttributeTableOpen(false);
            setMobileScreen('map');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
            !attributeTableOpen && mobileScreen === 'map'
              ? 'text-sky-400 bg-sky-500/10'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <MapIcon className="w-4 h-4" />
          <span>Map</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAttributeTableOpen(false);
            setMobileScreen('gps');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
            !attributeTableOpen && mobileScreen === 'gps'
              ? 'text-sky-400 bg-sky-500/10'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Compass className="w-4 h-4" />
          <span>GPS</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAttributeTableOpen(false);
            if (
              mobileScreen === 'survey' &&
              activeTab !== 'export' &&
              activeTab !== 'offline'
            ) {
              setMobileScreen('map');
            } else {
              setSidebarOpen(true);
              if (activeTab === 'export' || activeTab === 'offline') {
                setActiveTab('waypoints');
              }
              setMobileScreen('survey');
            }
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
            !attributeTableOpen &&
            mobileScreen === 'survey' &&
            activeTab !== 'export' &&
            activeTab !== 'offline'
              ? 'text-sky-400 bg-sky-500/10'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <MapPin className="w-4 h-4" />
          <span>Survey</span>
        </button>
        <button
          type="button"
          onClick={() => handleOpenAttributeTable(
            activeTab === 'polygons' ? 'polygon' : activeTab === 'tracks' ? 'track' : 'waypoint'
          )}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
            attributeTableOpen || mobileScreen === 'table'
              ? 'text-amber-300 bg-amber-500/10'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Table2 className="w-4 h-4" />
          <span>Table</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAttributeTableOpen(false);
            setSidebarOpen(true);
            setActiveTab('export');
            setMobileScreen('survey');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
            !attributeTableOpen && mobileScreen === 'survey' && activeTab === 'export'
              ? 'text-sky-400 bg-sky-500/10'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Download className="w-4 h-4" />
          <span>Export</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAttributeTableOpen(false);
            setSidebarOpen(true);
            setActiveTab('offline');
            setMobileScreen('survey');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
            !attributeTableOpen && mobileScreen === 'survey' && activeTab === 'offline'
              ? 'text-sky-400 bg-sky-500/10'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <HardDrive className="w-4 h-4" />
          <span>Offline</span>
        </button>
      </nav>

      {shapefileNotice && (
        <div
          role="status"
          className="fixed bottom-16 lg:bottom-4 right-4 z-[1150] px-3 py-2 rounded bg-emerald-950/95 border border-emerald-500/60 text-xs font-medium text-emerald-100 shadow-xl"
        >
          {shapefileNotice}
        </div>
      )}

      <ErrorBoundary onReset={() => setArcGisImportOpen(false)}>
        <ArcGisImportModal
          open={arcGisImportOpen}
          onClose={() => setArcGisImportOpen(false)}
          onImportBundle={handleImportArcGisBundle}
          onSaveSingleShapefileInSurvey={async (pkg) => {
            await handleSaveSingleShapefilePackage(pkg);
          }}
        />
      </ErrorBoundary>

      <KmlImportModal
        open={kmlImportOpen}
        existingWaypoints={store.waypoints}
        onClose={() => setKmlImportOpen(false)}
        onImportWaypoints={handleImportKmlWaypoints}
      />

      <SpatialAnalystModal
        open={spatialAnalystOpen}
        onClose={() => setSpatialAnalystOpen(false)}
        initialLayer={spatialLayer}
        initialFieldId={spatialInitialFieldId}
        waypoints={store.waypoints}
        tracks={store.tracks}
        polygons={store.polygons}
        schemaByLayer={attributeSchemaStore.schemas}
        activeOverlay={spatialOverlay}
        onApplyOverlay={(nextOverlay) => {
          setSpatialOverlay(nextOverlay);
          setSurveyMapOpen(true);
          setMobileScreen((prev) => (prev === 'gps' ? 'map' : prev));
        }}
        onUpdateActiveOverlay={setSpatialOverlay}
        onZoomToBounds={zoomToBounds}
        onOpenHelp={() => {
          setHelpSection('spatial');
          setHelpOpen(true);
        }}
      />

      <PolygonLandAnalysisModal
        open={polygonLandAnalysisOpen}
        onClose={() => setPolygonLandAnalysisOpen(false)}
        polygons={styledPolygons}
        waypoints={store.waypoints}
        initialPolygonId={polygonLandAnalysisTargetId}
        onAddAttributeSchemaField={attributeSchemaStore.addField}
        onSavePolygonAttributes={trackedStore.updatePolygon}
        onAddDetectedWaypoints={handleAddDetectedWaypoints}
        onZoomTo={(lat, lng, zoom) => zoomTo(lat, lng, zoom ?? 17)}
      />

      <HelpGuideModal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        initialSection={helpSection}
        onOpenAttributeTable={(targetLayer = 'waypoint') => handleOpenAttributeTable(targetLayer)}
        onOpenSpatialAnalyst={(targetLayer = 'waypoint') => handleOpenSpatialAnalyst(targetLayer)}
        onOpenSymbology={handleOpenSymbology}
        onOpenUpgrade={() => setPremiumModalOpen(true)}
      />

      <MapLayoutModal
        open={mapLayoutOpen}
        onClose={() => setMapLayoutOpen(false)}
        waypoints={store.waypoints}
        polygons={styledPolygons}
        tracks={styledTracks}
        drawings={mapDrawingsStore.drawings}
        imageOverlays={imageOverlayStore.overlays}
        spatialOverlay={spatialOverlay}
        polygonSymbology={polygonSymbology}
        trackSymbology={trackSymbology}
        waypointSymbology={waypointSymbology}
        schemaByLayer={attributeSchemaStore.schemas}
        layerVisibility={layerVisibility}
        currentView={{
          center: { lat: cameraRef.current.lat, lng: cameraRef.current.lng },
          latSpan: cameraRef.current.latSpan,
        }}
      />

      <LayerSymbologyModal
        open={symbologyOpen}
        onClose={() => setSymbologyOpen(false)}
        initialLayer={symbologyLayer}
        initialMode={symbologyInitialMode}
        initialFeatureId={symbologyInitialFeatureId}
        polygons={store.polygons}
        tracks={store.tracks}
        waypoints={store.waypoints}
        polygonSchema={attributeSchemaStore.schemas.polygon}
        trackSchema={attributeSchemaStore.schemas.track}
        waypointSchema={attributeSchemaStore.schemas.waypoint}
        polygonRule={polygonSymbology}
        trackRule={trackSymbology}
        waypointRule={waypointSymbology}
        onApplyRule={handleApplySymbologyRule}
        onPersistColorsToLayer={handlePersistSymbologyColors}
        onQuickUpdatePolygon={trackedStore.updatePolygon}
        onQuickUpdateTrack={trackedStore.updateTrack}
        onQuickUpdateWaypoint={trackedStore.updateWaypoint}
        onOpenHelp={() => {
          setHelpSection('symbology');
          setHelpOpen(true);
        }}
      />

      <GeometryConvertModal
        open={geometryConvertOpen}
        onClose={() => setGeometryConvertOpen(false)}
        initialMode={geometryConvertMode}
        initialPolygonId={geometryConvertPolygonId}
        initialTrackId={geometryConvertTrackId}
        waypoints={store.waypoints}
        polygons={store.polygons}
        tracks={store.tracks}
        waypointSchema={attributeSchemaStore.schemas.waypoint}
        onConvertPointsToPolygons={handleConvertPointsToPolygons}
        onConvertPolygonsToPolylines={handleConvertPolygonsToPolylines}
        onConvertTracksToPolygons={handleConvertTracksToPolygons}
        onZoomToBounds={zoomToBounds}
      />

      <ErrorBoundary
        onReset={() => {
          cancelNavSpeech();
          setTravelNavOpen(false);
          setTravelNavMinimized(false);
          setMode('navigate');
        }}
      >
        <TravelNavigationModal
          open={travelNavOpen}
          minimized={travelNavMinimized}
          onChangeMinimized={setTravelNavMinimized}
          onClose={() => {
            cancelNavSpeech();
            setTravelNavOpen(false);
            if (mode === 'pick_nav_from' || mode === 'pick_nav_to') {
              setMode('navigate');
            }
          }}
          telemetry={telemetry}
          waypoints={store.waypoints}
          polygons={store.polygons}
          searchBaseMapSosPoints={(lat, lng, params) =>
            baseMapSosSearcherRef.current
              ? baseMapSosSearcherRef.current(lat, lng, params)
              : Promise.resolve([])
          }
          fromEndpoint={navFrom}
          toEndpoint={navTo}
          onChangeFrom={setNavFrom}
          onChangeTo={setNavTo}
          travelMode={navTravelMode}
          onChangeTravelMode={(m) => {
            setNavTravelMode(m);
            if (navFrom && navTo && activeTravelRoute) {
              void handleCalculateTravelRoute(navFrom, navTo, m, {
                isSos: activeTravelRoute.isSos,
              });
            }
          }}
          activeRoute={activeTravelRoute}
          isRouting={isRoutingTravel}
          routeError={travelRouteError}
          navProgress={navProgress}
          activeStepIndex={navActiveStepIndex}
          onChangeActiveStepIndex={setNavActiveStepIndex}
          voiceEnabled={navVoiceEnabled}
          onToggleVoiceEnabled={() => {
            setNavVoiceEnabled((prev) => {
              if (prev) cancelNavSpeech();
              return !prev;
            });
          }}
          followGps={navFollowGps}
          onToggleFollowGps={() => {
            setNavFollowGps((prev) => {
              const next = !prev;
              if (next && telemetry.latitude !== null && telemetry.longitude !== null) {
                lastFollowPanRef.current = {
                  lat: telemetry.latitude,
                  lng: telemetry.longitude,
                  at: Date.now(),
                };
                zoomTo(telemetry.latitude, telemetry.longitude, Math.max(cameraRef.current.zoom, 16));
              }
              return next;
            });
          }}
          autoReroute={navAutoReroute}
          onToggleAutoReroute={() => setNavAutoReroute((v) => !v)}
          onRequestGpsFix={requestFix}
          getMapCenter={() => ({ lat: cameraRef.current.lat, lng: cameraRef.current.lng })}
          autoKeepShapefile={autoKeepRouteShapefile}
          onToggleAutoKeepShapefile={() => setAutoKeepRouteShapefile((v) => !v)}
          onCalculateRoute={handleCalculateTravelRoute}
          onClearRoute={() => {
            setNavFollowGps(false);
            handleClearTravelRoute();
          }}
          onStartPickOnMap={handleStartPickNavOnMap}
          onFocusStepLocation={(lat, lng, zoom) => zoomTo(lat, lng, zoom ?? 16)}
          onKeepRouteAsShapefile={async (downloadZip) => {
            if (!activeTravelRoute) return;
            await persistTravelRouteAsLineShapefile(activeTravelRoute, downloadZip);
          }}
          isSavingShapefile={isSavingNavShapefile}
          isPlayingSim={Boolean(
            activeTravelRoute && gpsMotion.active && gpsMotion.trackId === activeTravelRoute.id
          )}
          onToggleSimPlayback={handleToggleNavSimPlayback}
        />
        <PremiumUpgradeModal
          open={premiumModalOpen}
          onClose={() => setPremiumModalOpen(false)}
          entitlement={premiumEntitlement}
          onOpenUpgradeHelp={() => {
            setHelpSection('upgrade');
            setHelpOpen(true);
          }}
        />
      </ErrorBoundary>
    </div>
  );
}
