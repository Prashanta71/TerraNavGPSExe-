import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Bike,
  Car,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Crosshair,
  Download,
  FileArchive,
  Flag,
  Flame,
  Footprints,
  Fuel,
  HeartPulse,
  Home,
  Loader2,
  LocateFixed,
  MapPin,
  Mic,
  MicOff,
  Minimize2,
  Maximize2,
  Navigation,
  Pentagon,
  Phone,
  Pill,
  Play,
  RefreshCw,
  RotateCcw,
  Route,
  Search,
  Shield,
  Square,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import type { GpsTelemetry, SurveyPolygon, Waypoint } from '../types/gis';
import { formatDistance, forwardBearing, geodesicDistanceMeters } from '../utils/gisMath';
import {
  bearingToCompass8,
  parseDirectCoordinates,
  resolveSosPrefixQuery,
  searchLocalSurveyItems,
  searchNearestSosPoints,
  searchNominatimLocations,
  type BaseMapSosSearcher,
  type NearestSearchPoint,
  type SearchResultLocation,
  type SosCategoryId,
} from '../utils/locationSearch';
import type { RoadTravelMode } from '../utils/roadRouting';
import {
  cancelNavSpeech,
  formatDurationEta,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  parseVoiceNavigationPhrase,
  rankNearestByShortestRoute,
  speakNavInstruction,
  startVoiceDictation,
  type NavEndpoint,
  type NavProgressState,
  type TravelRouteResult,
} from '../utils/travelNavigation';

interface TravelNavigationModalProps {
  open: boolean;
  minimized: boolean;
  onChangeMinimized: (minimized: boolean) => void;
  onClose: () => void;
  telemetry: GpsTelemetry;
  waypoints: Waypoint[];
  polygons: SurveyPolygon[];
  searchBaseMapSosPoints?: BaseMapSosSearcher;
  fromEndpoint: NavEndpoint | null;
  toEndpoint: NavEndpoint | null;
  onChangeFrom: (ep: NavEndpoint | null) => void;
  onChangeTo: (ep: NavEndpoint | null) => void;
  travelMode: RoadTravelMode;
  onChangeTravelMode: (mode: RoadTravelMode) => void;
  activeRoute: TravelRouteResult | null;
  isRouting: boolean;
  routeError: string | null;
  navProgress: NavProgressState | null;
  activeStepIndex: number;
  onChangeActiveStepIndex: (idx: number) => void;
  voiceEnabled: boolean;
  onToggleVoiceEnabled: () => void;
  followGps: boolean;
  onToggleFollowGps: () => void;
  autoReroute: boolean;
  onToggleAutoReroute: () => void;
  onRequestGpsFix: () => void;
  getMapCenter?: () => { lat: number; lng: number };
  autoKeepShapefile: boolean;
  onToggleAutoKeepShapefile: () => void;
  onCalculateRoute: (
    overrideFrom?: NavEndpoint | null,
    overrideTo?: NavEndpoint | null,
    overrideMode?: RoadTravelMode,
    options?: { isSos?: boolean; keepZoom?: boolean }
  ) => Promise<void> | void;
  onClearRoute: () => void;
  onStartPickOnMap: (target: 'from' | 'to') => void;
  onFocusStepLocation: (lat: number, lng: number, zoom?: number) => void;
  onKeepRouteAsShapefile: (downloadZip: boolean) => Promise<void>;
  isSavingShapefile: boolean;
  isPlayingSim: boolean;
  onToggleSimPlayback: () => void;
}

type EndpointField = 'from' | 'to';

function ManeuverArrow({ type, modifier }: { type: string; modifier?: string }) {
  if (type === 'arrive') return <Flag className="w-4 h-4 text-emerald-400 shrink-0" />;
  if (type === 'depart') return <Navigation className="w-4 h-4 text-sky-400 shrink-0" />;
  if (modifier === 'left' || modifier === 'slight left' || modifier === 'sharp left') {
    return <ArrowLeft className="w-4 h-4 text-sky-300 shrink-0" />;
  }
  if (modifier === 'right' || modifier === 'slight right' || modifier === 'sharp right') {
    return <ArrowRight className="w-4 h-4 text-sky-300 shrink-0" />;
  }
  if (modifier === 'uturn') {
    return <RotateCcw className="w-4 h-4 text-amber-300 shrink-0" />;
  }
  return <ArrowUp className="w-4 h-4 text-sky-300 shrink-0" />;
}

function searchLocToNavEndpoint(loc: SearchResultLocation): NavEndpoint {
  const source: NavEndpoint['source'] =
    loc.source === 'waypoint'
      ? 'waypoint'
      : loc.source === 'polygon'
        ? 'polygon'
        : loc.source === 'coordinate'
          ? 'coordinate'
          : 'search';
  return {
    id: loc.id,
    label: loc.title,
    subtitle: loc.subtitle,
    lat: loc.lat,
    lng: loc.lng,
    source,
  };
}

const SOS_CATEGORIES: Array<{
  id: SosCategoryId;
  label: string;
  icon: React.ReactNode;
}> = [
  { id: 'all_sos', label: 'All SOS', icon: <AlertTriangle className="w-3 h-3" /> },
  { id: 'hospital', label: 'H · Hospital', icon: <HeartPulse className="w-3 h-3" /> },
  { id: 'police', label: 'P · Police', icon: <Shield className="w-3 h-3" /> },
  { id: 'fire', label: 'F · Fire', icon: <Flame className="w-3 h-3" /> },
  { id: 'pharmacy', label: 'Ph · Pharmacy', icon: <Pill className="w-3 h-3" /> },
  { id: 'fuel', label: 'Fu · Fuel', icon: <Fuel className="w-3 h-3" /> },
  { id: 'shelter', label: 'Sh · Shelter', icon: <Home className="w-3 h-3" /> },
  { id: 'survey', label: 'S · Survey WPs', icon: <MapPin className="w-3 h-3" /> },
];

export const TravelNavigationModal: React.FC<TravelNavigationModalProps> = ({
  open,
  minimized,
  onChangeMinimized,
  onClose,
  telemetry,
  waypoints,
  polygons,
  searchBaseMapSosPoints,
  fromEndpoint,
  toEndpoint,
  onChangeFrom,
  onChangeTo,
  travelMode,
  onChangeTravelMode,
  activeRoute,
  isRouting,
  routeError,
  navProgress,
  activeStepIndex,
  onChangeActiveStepIndex,
  voiceEnabled,
  onToggleVoiceEnabled,
  followGps,
  onToggleFollowGps,
  autoReroute,
  onToggleAutoReroute,
  onRequestGpsFix,
  getMapCenter,
  autoKeepShapefile,
  onToggleAutoKeepShapefile,
  onCalculateRoute,
  onClearRoute,
  onStartPickOnMap,
  onFocusStepLocation,
  onKeepRouteAsShapefile,
  isSavingShapefile,
  isPlayingSim,
  onToggleSimPlayback,
}) => {
  const [fromQuery, setFromQuery] = useState(fromEndpoint?.label ?? '');
  const [toQuery, setToQuery] = useState(toEndpoint?.label ?? '');
  const [focusedField, setFocusedField] = useState<EndpointField | null>(null);
  const [osmResults, setOsmResults] = useState<SearchResultLocation[]>([]);
  const [osmLoading, setOsmLoading] = useState(false);
  const [osmError, setOsmError] = useState<string | null>(null);

  const [listeningTarget, setListeningTarget] = useState<EndpointField | 'command' | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const stopVoiceRef = useRef<(() => void) | null>(null);
  const [stepsExpanded, setStepsExpanded] = useState(true);

  // SOS / Auto Shortest Nearest Point Search state
  const [sosPanelOpen, setSosPanelOpen] = useState(false);
  const [sosCategory, setSosCategory] = useState<SosCategoryId>('all_sos');
  const [sosRoadRadiusMeters, setSosRoadRadiusMeters] = useState<number>(10000);
  const [sosCustomQuery, setSosCustomQuery] = useState('');
  const [sosResults, setSosResults] = useState<NearestSearchPoint[]>([]);
  const [sosLoading, setSosLoading] = useState(false);
  const [sosError, setSosError] = useState<string | null>(null);
  const [sosNote, setSosNote] = useState<string | null>(null);
  const [sosUsedOffline, setSosUsedOffline] = useState(false);
  const [sosCopiedNotice, setSosCopiedNotice] = useState(false);
  const [waitingGpsForAutoNav, setWaitingGpsForAutoNav] = useState(false);
  const [autoSwitchNearest, setAutoSwitchNearest] = useState(false);
  const sosAbortRef = useRef<AbortController | null>(null);
  const lastAutoSwitchCheckRef = useRef<{ lat: number; lng: number; at: number } | null>(null);
  const prevSosQueryRef = useRef<string>('');

  const speechSynthOk = useMemo(() => isSpeechSynthesisSupported(), []);
  const speechRecOk = useMemo(() => isSpeechRecognitionSupported(), []);
  const hasGpsFix = telemetry.latitude !== null && telemetry.longitude !== null;
  const sosPrefixHint = useMemo(() => resolveSosPrefixQuery(sosCustomQuery), [sosCustomQuery]);

  useEffect(() => {
    setFromQuery(fromEndpoint?.label ?? '');
  }, [fromEndpoint]);

  useEffect(() => {
    setToQuery(toEndpoint?.label ?? '');
  }, [toEndpoint]);

  useEffect(() => {
    return () => {
      stopVoiceRef.current?.();
      stopVoiceRef.current = null;
      sosAbortRef.current?.abort();
    };
  }, []);

  const resolveSosOrigin = useCallback((): {
    lat: number;
    lng: number;
    modeLabel: string;
    endpoint: NavEndpoint;
  } | null => {
    if (telemetry.latitude !== null && telemetry.longitude !== null) {
      return {
        lat: telemetry.latitude,
        lng: telemetry.longitude,
        modeLabel: 'Live GPS',
        endpoint: {
          id: 'nav-gps-sos-origin',
          label: 'My GPS Location',
          subtitle: `${telemetry.latitude.toFixed(5)}, ${telemetry.longitude.toFixed(5)}`,
          lat: telemetry.latitude,
          lng: telemetry.longitude,
          source: 'gps',
        },
      };
    }
    if (fromEndpoint) {
      return {
        lat: fromEndpoint.lat,
        lng: fromEndpoint.lng,
        modeLabel: `Origin (${fromEndpoint.label})`,
        endpoint: fromEndpoint,
      };
    }
    const center = getMapCenter?.();
    if (center && Number.isFinite(center.lat) && Number.isFinite(center.lng)) {
      return {
        lat: center.lat,
        lng: center.lng,
        modeLabel: 'Map Center (GPS pending)',
        endpoint: {
          id: 'nav-map-sos-origin',
          label: 'Map Center',
          subtitle: `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}`,
          lat: center.lat,
          lng: center.lng,
          source: 'map_pick',
        },
      };
    }
    return null;
  }, [telemetry.latitude, telemetry.longitude, fromEndpoint, getMapCenter]);

  const executeSosSearch = useCallback(
    async (
      categoryToSearch: SosCategoryId,
      customQueryText?: string,
      radiusOverrideMeters?: number
    ): Promise<NearestSearchPoint[]> => {
      const origin = resolveSosOrigin();
      if (!origin) {
        setSosError('Waiting for GPS location. Tap Refresh GPS or set a From origin.');
        return [];
      }

      const maxRoadMeters = radiusOverrideMeters ?? sosRoadRadiusMeters;
      sosAbortRef.current?.abort();
      const controller = new AbortController();
      sosAbortRef.current = controller;

      setSosLoading(true);
      setSosError(null);
      setSosNote(null);

      try {
        const res = await searchNearestSosPoints(origin.lat, origin.lng, {
          category: categoryToSearch,
          customQuery: customQueryText ?? sosCustomQuery,
          maxRadiusMeters: maxRoadMeters,
          waypoints,
          polygons,
          baseMapSearcher: searchBaseMapSosPoints,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return [];

        const shortestRanked = await rankNearestByShortestRoute(
          origin.lat,
          origin.lng,
          res.points,
          travelMode,
          controller.signal,
          {
            maxRoadDistanceMeters: maxRoadMeters,
            forceRoadNetwork: true,
          }
        );
        if (controller.signal.aborted) return [];

        setSosResults(shortestRanked);
        setSosUsedOffline(res.usedOfflineOnly);
        if (shortestRanked.length === 0 && res.points.length > 0) {
          setSosNote(
            `Found ${res.points.length} straight-line candidate(s), but none are < ${(
              maxRoadMeters / 1000
            ).toFixed(0)} km by road.`
          );
        } else {
          setSosNote(res.note ?? null);
        }
        return shortestRanked;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return [];
        setSosError(err instanceof Error ? err.message : 'Unable to search nearest SOS points.');
        return [];
      } finally {
        if (!controller.signal.aborted) {
          setSosLoading(false);
        }
      }
    },
    [
      resolveSosOrigin,
      sosCustomQuery,
      sosRoadRadiusMeters,
      waypoints,
      polygons,
      searchBaseMapSosPoints,
      travelMode,
    ]
  );

  // Auto-search nearest SOS points when SOS panel opens, category switches, radius changes, or travelMode changes
  useEffect(() => {
    if (!open || minimized || !sosPanelOpen) return;
    void executeSosSearch(sosCategory, sosCustomQuery, sosRoadRadiusMeters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, minimized, sosPanelOpen, sosCategory, sosRoadRadiusMeters, travelMode]);

  // Debounced live prefix search as user types first-word SOS shorthands (e.g. H, F, P, Fu)
  useEffect(() => {
    if (prevSosQueryRef.current === sosCustomQuery) return;
    prevSosQueryRef.current = sosCustomQuery;
    if (!open || minimized || !sosPanelOpen) return;
    const timer = window.setTimeout(() => {
      void executeSosSearch(sosCategory, sosCustomQuery, sosRoadRadiusMeters);
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, minimized, sosPanelOpen, sosCustomQuery]);

  // Live-recompute distances & compass bearings for displayed results as GPS telemetry moves, keeping shortest-routed order
  const liveRankedSosResults = useMemo(() => {
    if (sosResults.length === 0) return [];
    const originLat = telemetry.latitude ?? fromEndpoint?.lat ?? null;
    const originLng = telemetry.longitude ?? fromEndpoint?.lng ?? null;
    if (originLat === null || originLng === null) return sosResults;

    return sosResults
      .map((pt) => {
        const dist = geodesicDistanceMeters(originLat, originLng, pt.lat, pt.lng);
        const bearing = forwardBearing(originLat, originLng, pt.lat, pt.lng);
        return {
          ...pt,
          distanceMeters: dist,
          bearingDeg: bearing,
          compassDir: bearingToCompass8(bearing),
        };
      })
      .sort((a, b) => {
        const da = a.routedDistanceMeters ?? a.distanceMeters;
        const db = b.routedDistanceMeters ?? b.distanceMeters;
        return da - db;
      });
  }, [sosResults, telemetry.latitude, telemetry.longitude, fromEndpoint?.lat, fromEndpoint?.lng]);

  const activeQuery = focusedField === 'from' ? fromQuery : focusedField === 'to' ? toQuery : '';

  const localMatches = useMemo(() => {
    if (!focusedField) return [];
    const list: SearchResultLocation[] = [];
    const coord = parseDirectCoordinates(activeQuery);
    if (coord) list.push(coord);
    list.push(...searchLocalSurveyItems(activeQuery, waypoints, polygons));
    return list;
  }, [focusedField, activeQuery, waypoints, polygons]);

  useEffect(() => {
    if (!focusedField) return;
    const trimmed = activeQuery.trim();
    if (trimmed.length < 2 || parseDirectCoordinates(trimmed)) {
      setOsmResults([]);
      setOsmError(null);
      setOsmLoading(false);
      return;
    }

    const controller = new AbortController();
    setOsmLoading(true);
    setOsmError(null);
    const timer = window.setTimeout(() => {
      void searchNominatimLocations(trimmed, controller.signal)
        .then((res) => {
          setOsmResults(res);
          setOsmLoading(false);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setOsmResults([]);
          setOsmError(
            navigator.onLine
              ? 'Place search temporarily unavailable.'
              : 'Offline — showing local waypoints & polygons only.'
          );
          setOsmLoading(false);
        });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [focusedField, activeQuery]);

  const resolveTextToEndpoint = async (queryText: string): Promise<NavEndpoint | null> => {
    const clean = queryText.trim();
    if (!clean) return null;
    if (/^(my location|current location|gps|here)$/i.test(clean)) {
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
      return null;
    }
    const coord = parseDirectCoordinates(clean);
    if (coord) return searchLocToNavEndpoint(coord);
    const local = searchLocalSurveyItems(clean, waypoints, polygons);
    if (local.length > 0) return searchLocToNavEndpoint(local[0]);
    try {
      const remote = await searchNominatimLocations(clean);
      if (remote.length > 0) return searchLocToNavEndpoint(remote[0]);
    } catch {
      // Ignore lookup error
    }
    return null;
  };

  const handleUseMyGps = (target: EndpointField) => {
    if (telemetry.latitude === null || telemetry.longitude === null) return;
    const ep: NavEndpoint = {
      id: `nav-gps-${target}`,
      label: 'My GPS Location',
      subtitle: `${telemetry.latitude.toFixed(5)}, ${telemetry.longitude.toFixed(5)}`,
      lat: telemetry.latitude,
      lng: telemetry.longitude,
      source: 'gps',
    };
    if (target === 'from') {
      onChangeFrom(ep);
      setFromQuery(ep.label);
    } else {
      onChangeTo(ep);
      setToQuery(ep.label);
    }
    setFocusedField(null);
  };

  const handleSelectSuggestion = (field: EndpointField, loc: SearchResultLocation) => {
    const ep = searchLocToNavEndpoint(loc);
    if (field === 'from') {
      onChangeFrom(ep);
      setFromQuery(ep.label);
    } else {
      onChangeTo(ep);
      setToQuery(ep.label);
    }
    setFocusedField(null);
  };

  const handleSubmitFieldQuery = async (field: EndpointField) => {
    const text = (field === 'from' ? fromQuery : toQuery).trim();
    if (!text) return;
    const coord = parseDirectCoordinates(text);
    if (coord) {
      handleSelectSuggestion(field, coord);
      return;
    }
    if (localMatches.length > 0) {
      handleSelectSuggestion(field, localMatches[0]);
      return;
    }
    if (osmResults.length > 0) {
      handleSelectSuggestion(field, osmResults[0]);
      return;
    }
    const resolved = await resolveTextToEndpoint(text);
    if (resolved) {
      if (field === 'from') {
        onChangeFrom(resolved);
        setFromQuery(resolved.label);
      } else {
        onChangeTo(resolved);
        setToQuery(resolved.label);
      }
      setFocusedField(null);
    }
  };

  const handleVoiceMic = (target: EndpointField | 'command') => {
    setVoiceError(null);
    if (listeningTarget === target) {
      stopVoiceRef.current?.();
      stopVoiceRef.current = null;
      setListeningTarget(null);
      return;
    }

    stopVoiceRef.current?.();
    cancelNavSpeech();
    setListeningTarget(target);

    stopVoiceRef.current = startVoiceDictation({
      onResult: (transcript, isFinal) => {
        if (target === 'from') {
          setFromQuery(transcript);
          setFocusedField('from');
        } else if (target === 'to') {
          setToQuery(transcript);
          setFocusedField('to');
        } else {
          const parsed = parseVoiceNavigationPhrase(transcript);
          if (parsed?.fromQuery) setFromQuery(parsed.fromQuery);
          if (parsed?.toQuery) setToQuery(parsed.toQuery);
          if (!parsed) setToQuery(transcript);
        }

        if (!isFinal) return;

        void (async () => {
          const parsed = parseVoiceNavigationPhrase(transcript);
          if (target === 'command' && parsed) {
            let resolvedFrom = fromEndpoint;
            if (parsed.fromQuery) {
              const f = await resolveTextToEndpoint(parsed.fromQuery);
              if (f) {
                resolvedFrom = f;
                onChangeFrom(f);
              }
            } else if (!resolvedFrom && hasGpsFix && telemetry.latitude !== null && telemetry.longitude !== null) {
              resolvedFrom = {
                id: 'nav-gps-origin',
                label: 'My GPS Location',
                subtitle: `${telemetry.latitude.toFixed(5)}, ${telemetry.longitude.toFixed(5)}`,
                lat: telemetry.latitude,
                lng: telemetry.longitude,
                source: 'gps',
              };
              onChangeFrom(resolvedFrom);
            }

            let resolvedTo = toEndpoint;
            if (parsed.toQuery) {
              const t = await resolveTextToEndpoint(parsed.toQuery);
              if (t) {
                resolvedTo = t;
                onChangeTo(t);
              }
            }

            if (resolvedFrom && resolvedTo) {
              if (voiceEnabled) {
                speakNavInstruction(
                  `Calculating route from ${resolvedFrom.label} to ${resolvedTo.label}.`
                );
              }
              await onCalculateRoute(resolvedFrom, resolvedTo, travelMode);
            } else if (voiceEnabled) {
              speakNavInstruction('Could not match those locations. Please pick from suggestions.');
            }
            return;
          }

          const fieldToResolve: EndpointField = target === 'from' ? 'from' : 'to';
          const ep = await resolveTextToEndpoint(transcript);
          if (ep) {
            if (fieldToResolve === 'from') {
              onChangeFrom(ep);
              setFromQuery(ep.label);
            } else {
              onChangeTo(ep);
              setToQuery(ep.label);
            }
            setFocusedField(null);
            if (voiceEnabled) {
              speakNavInstruction(`${fieldToResolve === 'from' ? 'Start' : 'Destination'} set to ${ep.label}.`);
            }
          }
        })();
      },
      onError: (msg) => {
        setVoiceError(msg);
      },
      onEnd: () => {
        setListeningTarget(null);
        stopVoiceRef.current = null;
      },
    });
  };

  const handleSwapEndpoints = () => {
    const prevFrom = fromEndpoint;
    const prevTo = toEndpoint;
    onChangeFrom(prevTo);
    onChangeTo(prevFrom);
    setFromQuery(prevTo?.label ?? '');
    setToQuery(prevFrom?.label ?? '');
  };

  const handleNavigateToSosPoint = useCallback(
    async (pt: NearestSearchPoint, options?: { enableAutoSwitch?: boolean }) => {
      const origin = resolveSosOrigin();
      if (!origin) {
        setSosError('GPS location unavailable. Enable GPS or select a From location.');
        return;
      }
      const bestDist = pt.routedDistanceMeters ?? pt.distanceMeters;
      const dest: NavEndpoint = {
        id: pt.id,
        label: pt.title,
        subtitle: `${pt.subtitle} · ${formatDistance(bestDist)} ${pt.compassDir}`,
        lat: pt.lat,
        lng: pt.lng,
        source: 'sos',
        isSos: true,
        sosCategory: pt.category,
        sosPhone: pt.phone,
      };
      if (options?.enableAutoSwitch) {
        setAutoSwitchNearest(true);
        lastAutoSwitchCheckRef.current = {
          lat: origin.lat,
          lng: origin.lng,
          at: Date.now(),
        };
      }
      onChangeFrom(origin.endpoint);
      onChangeTo(dest);
      setFromQuery(origin.endpoint.label);
      setToQuery(dest.label);
      setFocusedField(null);
      setSosPanelOpen(false);
      await onCalculateRoute(origin.endpoint, dest, travelMode, { isSos: true });
    },
    [resolveSosOrigin, onChangeFrom, onChangeTo, onCalculateRoute, travelMode]
  );

  const handleAutoNearestShortestNavigate = useCallback(
    async (forceWaitForLiveGps = false) => {
      if (forceWaitForLiveGps && !hasGpsFix) {
        onRequestGpsFix();
        setWaitingGpsForAutoNav(true);
        setSosPanelOpen(true);
        setSosNote('Acquiring live GPS fix to calculate nearest shortest distance...');
        return;
      }
      if (!hasGpsFix) {
        onRequestGpsFix();
      }
      setWaitingGpsForAutoNav(false);
      setSosPanelOpen(true);
      const list = await executeSosSearch(sosCategory, sosCustomQuery);
      if (list.length > 0) {
        await handleNavigateToSosPoint(list[0], { enableAutoSwitch: true });
      }
    },
    [
      hasGpsFix,
      onRequestGpsFix,
      executeSosSearch,
      sosCategory,
      sosCustomQuery,
      handleNavigateToSosPoint,
    ]
  );

  // If user requested Auto Nearest & Shortest while GPS was acquiring, fire the moment GPS locks
  useEffect(() => {
    if (!waitingGpsForAutoNav || !hasGpsFix) return;
    setWaitingGpsForAutoNav(false);
    void handleAutoNearestShortestNavigate(false);
  }, [waitingGpsForAutoNav, hasGpsFix, handleAutoNearestShortestNavigate]);

  // Dynamic Auto-Switch Nearest while moving: re-evaluates shortest distance route when GPS moves >= 150m
  useEffect(() => {
    if (
      !open ||
      !autoSwitchNearest ||
      !activeRoute?.isSos ||
      telemetry.latitude === null ||
      telemetry.longitude === null ||
      isRouting ||
      sosLoading
    ) {
      return;
    }
    const now = Date.now();
    const last = lastAutoSwitchCheckRef.current;
    const movedMeters = last
      ? geodesicDistanceMeters(last.lat, last.lng, telemetry.latitude, telemetry.longitude)
      : Infinity;

    if (last && (movedMeters < 150 || now - last.at < 25000)) {
      return;
    }

    lastAutoSwitchCheckRef.current = {
      lat: telemetry.latitude,
      lng: telemetry.longitude,
      at: now,
    };

    void (async () => {
      const originLat = telemetry.latitude!;
      const originLng = telemetry.longitude!;
      try {
        const res = await searchNearestSosPoints(originLat, originLng, {
          category: sosCategory,
          customQuery: sosCustomQuery,
          maxRadiusMeters: sosRoadRadiusMeters,
          waypoints,
          polygons,
          baseMapSearcher: searchBaseMapSosPoints,
        });
        if (res.points.length === 0) return;
        const ranked = await rankNearestByShortestRoute(
          originLat,
          originLng,
          res.points,
          travelMode,
          undefined,
          {
            maxRoadDistanceMeters: sosRoadRadiusMeters,
            forceRoadNetwork: true,
          }
        );
        const top = ranked[0];
        if (!top || top.id === activeRoute.to.id) return;

        const currentDistToDest = geodesicDistanceMeters(
          originLat,
          originLng,
          activeRoute.to.lat,
          activeRoute.to.lng
        );
        const topDist = top.routedDistanceMeters ?? top.distanceMeters;
        // Only switch automatically if the new nearest candidate is meaningfully closer (>120m shorter)
        if (topDist + 120 < currentDistToDest) {
          setSosResults(ranked);
          await handleNavigateToSosPoint(top, { enableAutoSwitch: true });
        }
      } catch {
        // Ignore transient background refresh errors while moving
      }
    })();
  }, [
    open,
    autoSwitchNearest,
    activeRoute,
    telemetry.latitude,
    telemetry.longitude,
    isRouting,
    sosLoading,
    sosCategory,
    sosCustomQuery,
    sosRoadRadiusMeters,
    waypoints,
    polygons,
    searchBaseMapSosPoints,
    travelMode,
    handleNavigateToSosPoint,
  ]);

  const handleCopySosCoordinates = () => {
    const lat = telemetry.latitude ?? fromEndpoint?.lat;
    const lng = telemetry.longitude ?? fromEndpoint?.lng;
    if (lat === null || lat === undefined || lng === null || lng === undefined) return;
    const acc = telemetry.accuracy !== null ? ` (±${Math.round(telemetry.accuracy)}m)` : '';
    const text = `SOS GPS: ${lat.toFixed(6)}, ${lng.toFixed(6)}${acc} | https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(() => {
        setSosCopiedNotice(true);
        window.setTimeout(() => setSosCopiedNotice(false), 2500);
      });
    }
  };

  if (!open) return null;

  const currentStepIdx = navProgress ? navProgress.activeStepIndex : activeStepIndex;
  const activeStep = activeRoute?.steps[currentStepIdx] ?? activeRoute?.steps[0] ?? null;
  const isSosActive = Boolean(activeRoute?.isSos);

  if (minimized) {
    return (
      <div
        className={`fixed top-14 right-2 left-2 sm:left-auto sm:w-[400px] z-[920] rounded-lg bg-[#0B0E17]/96 border shadow-2xl backdrop-blur-md p-2.5 space-y-2 ${
          isSosActive ? 'border-red-500/80' : 'border-sky-500/60'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <div
              className={`w-7 h-7 rounded border flex items-center justify-center shrink-0 mt-0.5 ${
                isSosActive
                  ? 'bg-red-600/25 border-red-500/60'
                  : 'bg-sky-600/25 border-sky-500/50'
              }`}
            >
              {activeStep ? (
                <ManeuverArrow type={activeStep.maneuverType} modifier={activeStep.modifier} />
              ) : (
                <Navigation className={`w-4 h-4 ${isSosActive ? 'text-red-400' : 'text-sky-400'}`} />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                {isSosActive && (
                  <span className="px-1.5 py-0.5 rounded bg-red-600 text-[9px] font-extrabold tracking-wide text-white uppercase">
                    SOS LIVE
                  </span>
                )}
                <div className="text-xs font-semibold text-white leading-snug line-clamp-2">
                  {activeStep
                    ? activeStep.instruction
                    : activeRoute
                      ? `${activeRoute.from.label} → ${activeRoute.to.label}`
                      : 'Travel Navigation Ready'}
                </div>
              </div>
              {activeRoute && (
                <div
                  className={`text-[10px] font-mono-tabular mt-0.5 ${
                    isSosActive ? 'text-red-200' : 'text-sky-300'
                  }`}
                >
                  {navProgress
                    ? `${formatDistance(navProgress.distanceToNextTurnMeters)} turn · ${formatDistance(
                        navProgress.remainingDistanceMeters
                      )} left (${formatDurationEta(navProgress.remainingDurationSeconds)}) · ${navProgress.compassToDest} ${Math.round(
                        navProgress.bearingToDestDeg
                      )}°`
                    : `${formatDistance(activeRoute.distanceMeters)} · ${formatDurationEta(
                        activeRoute.durationSeconds
                      )}`}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleFollowGps}
              title={followGps ? 'Live GPS Follow ON' : 'Center map on moving GPS'}
              className={`p-1.5 rounded border cursor-pointer ${
                followGps
                  ? 'bg-sky-600/30 border-sky-400 text-sky-200'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
            >
              <LocateFixed className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleVoiceEnabled}
              title={voiceEnabled ? 'Mute voice guidance' : 'Enable voice guidance'}
              className={`p-1.5 rounded border cursor-pointer ${
                voiceEnabled
                  ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
            >
              {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => onChangeMinimized(false)}
              title="Expand Navigation Panel"
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close Travel Navigation"
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {activeRoute && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-slate-800">
            <div className="flex items-center gap-1">
              {activeStep && (
                <button
                  type="button"
                  onClick={() => speakNavInstruction(activeStep.spokenInstruction)}
                  disabled={!speechSynthOk}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-600/20 border border-sky-500/40 text-[10px] font-medium text-sky-200 hover:bg-sky-600/35 disabled:opacity-40 cursor-pointer"
                >
                  <Volume2 className="w-3 h-3" />
                  <span>Speak</span>
                </button>
              )}
              {activeRoute.to.sosPhone && (
                <a
                  href={`tel:${activeRoute.to.sosPhone}`}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-[10px] font-semibold text-white"
                >
                  <Phone className="w-3 h-3" />
                  <span>Call</span>
                </a>
              )}
              <button
                type="button"
                disabled={isRouting || sosLoading}
                onClick={() => void handleAutoNearestShortestNavigate(false)}
                title="Recalculate nearest & shortest-distance point from current GPS and navigate"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-600/85 hover:bg-red-500 disabled:opacity-50 text-[10px] font-semibold text-white cursor-pointer"
              >
                <Zap className="w-3 h-3" />
                <span>Shortest</span>
              </button>
              <button
                type="button"
                onClick={onToggleSimPlayback}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-medium cursor-pointer ${
                  isPlayingSim
                    ? 'bg-amber-600/25 border-amber-500/50 text-amber-200'
                    : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {isPlayingSim ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{isPlayingSim ? 'Stop Sim' : 'Simulate'}</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => void onKeepRouteAsShapefile(false)}
              disabled={isSavingShapefile}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-[10px] font-semibold text-white cursor-pointer"
            >
              <FileArchive className="w-3 h-3" />
              <span>{activeRoute.savedShapefileName ? 'Line SHP Saved' : 'Keep Line SHP'}</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="Travel Navigation Help Engine"
      className="fixed top-12 sm:top-14 right-2 left-2 sm:left-auto sm:w-[410px] max-h-[84dvh] z-[920] flex flex-col rounded-lg bg-[#0B0E17]/97 border border-slate-700/90 shadow-2xl backdrop-blur-md overflow-hidden"
    >
      {/* Header */}
      <div className="px-3 py-2 bg-[#0E131D] border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded bg-sky-600/25 border border-sky-500/50 flex items-center justify-center shrink-0">
            <Navigation className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-display font-bold text-white truncate">
              Travel Navigation Help
            </div>
            <div className="text-[10px] text-slate-400 truncate">
              From &amp; To · Voice Guide · Travel Route Line SHP
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setSosPanelOpen((v) => !v)}
            title="Find nearest SOS emergency or help point by distance from current GPS"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-bold cursor-pointer transition-colors ${
              sosPanelOpen
                ? 'bg-red-600 border-red-400 text-white'
                : 'bg-red-950/70 border-red-500/60 text-red-200 hover:bg-red-900/70'
            }`}
          >
            <AlertTriangle className="w-3 h-3" />
            <span>SOS Nearest</span>
          </button>
          {speechRecOk && (
            <button
              type="button"
              onClick={() => handleVoiceMic('command')}
              title='Voice command: Say "From Origin to Destination"'
              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded border text-[10px] font-medium cursor-pointer transition-colors ${
                listeningTarget === 'command'
                  ? 'bg-rose-600 border-rose-400 text-white animate-pulse'
                  : 'bg-[#111722] border-slate-700 text-sky-300 hover:bg-slate-800'
              }`}
            >
              {listeningTarget === 'command' ? (
                <MicOff className="w-3 h-3" />
              ) : (
                <Mic className="w-3 h-3" />
              )}
              <span className="hidden sm:inline">Voice</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleVoiceEnabled}
            title={voiceEnabled ? 'Voice support ON — click to mute' : 'Voice support muted — click to enable'}
            className={`p-1.5 rounded border cursor-pointer transition-colors ${
              voiceEnabled
                ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300'
                : 'bg-[#111722] border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => onChangeMinimized(true)}
            title="Minimize to compact Live Map HUD"
            className="p-1.5 rounded bg-[#111722] border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close Travel Navigation"
            className="p-1.5 rounded bg-[#111722] border border-slate-700 text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
        {voiceError && (
          <div className="px-2.5 py-1.5 rounded bg-amber-950/60 border border-amber-500/40 text-[11px] text-amber-200 flex items-center justify-between gap-2">
            <span>{voiceError}</span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              className="text-amber-300 hover:text-white cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Auto Nearest & Shortest GPS Navigation Strip / Expanded Finder */}
        {!sosPanelOpen ? (
          <div className="rounded bg-red-950/35 border border-red-500/45 px-2.5 py-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-red-200 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>SOS Nearest &lt; {(sosRoadRadiusMeters / 1000).toFixed(0)} km on Roads</span>
                </div>
                <div className="text-[10px] text-red-200/75 truncate">
                  Finds SOS points &lt; {(sosRoadRadiusMeters / 1000).toFixed(0)} km by road from GPS &amp; navigates
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSosPanelOpen(true)}
                className="px-2 py-1 rounded bg-[#111722] hover:bg-slate-800 border border-red-500/50 text-[10px] font-semibold text-red-200 cursor-pointer shrink-0"
              >
                Search List
              </button>
            </div>
            <button
              type="button"
              disabled={isRouting || sosLoading}
              onClick={() => void handleAutoNearestShortestNavigate(false)}
              title="Automatically find the nearest SOS point < 10 km on roads from current GPS and start turn-by-turn navigation"
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded bg-red-600 hover:bg-red-500 disabled:opacity-50 text-[11px] font-bold text-white cursor-pointer transition-colors"
            >
              {sosLoading || waitingGpsForAutoNav ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Zap className="w-3.5 h-3.5" />
              )}
              <span>
                {waitingGpsForAutoNav
                  ? 'Waiting for Live GPS Lock...'
                  : sosLoading
                    ? `Scanning SOS < ${(sosRoadRadiusMeters / 1000).toFixed(0)} km Roads...`
                    : `Auto-Navigate Nearest SOS (< ${(sosRoadRadiusMeters / 1000).toFixed(0)} km Roads)`}
              </span>
            </button>
          </div>
        ) : (
          <div className="rounded-md bg-red-950/30 border border-red-500/60 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                <span className="text-xs font-bold text-red-200 truncate">
                  SOS Points &lt; {(sosRoadRadiusMeters / 1000).toFixed(0)} km on Roads
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleCopySosCoordinates}
                  disabled={!hasGpsFix && !fromEndpoint}
                  title="Copy current SOS GPS coordinates & share link"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#111722] hover:bg-slate-800 border border-slate-700 disabled:opacity-40 text-[10px] text-slate-200 cursor-pointer"
                >
                  {sosCopiedNotice ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3 text-red-300" />
                  )}
                  <span>{sosCopiedNotice ? 'Copied' : 'Copy GPS'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSosPanelOpen(false)}
                  className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
                  title="Hide SOS Nearest Search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Max Road Distance Filter Pills */}
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] text-red-200/80 font-medium shrink-0">
                Max Road Range:
              </span>
              <div className="grid grid-cols-3 gap-1 flex-1">
                {([5000, 10000, 25000] as const).map((rad) => (
                  <button
                    key={rad}
                    type="button"
                    onClick={() => setSosRoadRadiusMeters(rad)}
                    className={`py-0.5 px-1.5 rounded border text-[10px] font-semibold cursor-pointer transition-colors ${
                      sosRoadRadiusMeters === rad
                        ? 'bg-amber-600 border-amber-400 text-white'
                        : 'bg-[#111722] border-slate-700 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    &lt; {rad / 1000} km Road
                  </button>
                ))}
              </div>
            </div>

            {/* GPS Fix Status Banner */}
            <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#07090E]/90 border border-slate-800 text-[10px]">
              <div className="flex items-center gap-1.5 min-w-0">
                <LocateFixed
                  className={`w-3 h-3 shrink-0 ${hasGpsFix ? 'text-emerald-400' : 'text-amber-400'}`}
                />
                <span className="text-slate-300 font-mono-tabular truncate">
                  {hasGpsFix && telemetry.latitude !== null && telemetry.longitude !== null
                    ? `GPS: ${telemetry.latitude.toFixed(5)}, ${telemetry.longitude.toFixed(5)}${
                        telemetry.accuracy ? ` (±${Math.round(telemetry.accuracy)}m)` : ''
                      }`
                    : fromEndpoint
                      ? `Using Origin: ${fromEndpoint.label}`
                      : 'No live GPS lock — using Map Center'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onRequestGpsFix();
                  void executeSosSearch(sosCategory, sosCustomQuery);
                }}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${sosLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {/* Category Selector */}
            <div className="grid grid-cols-4 gap-1">
              {SOS_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSosCustomQuery('');
                    setSosCategory(cat.id);
                  }}
                  className={`inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded border text-[10px] font-medium cursor-pointer transition-colors ${
                    sosCategory === cat.id && !sosCustomQuery.trim()
                      ? 'bg-red-600 border-red-400 text-white'
                      : 'bg-[#111722] border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {cat.icon}
                  <span className="truncate">{cat.label}</span>
                </button>
              ))}
            </div>

            {/* Custom Nearest Search Bar + First-Word Shorthand Prefix Resolution */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void executeSosSearch(sosCategory, sosCustomQuery);
              }}
              className="flex items-center gap-1.5"
            >
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={sosCustomQuery}
                  onChange={(e) => setSosCustomQuery(e.target.value)}
                  placeholder="Type H=Hospital, F=Fire, P=Police, Fu=Fuel..."
                  className="w-full pl-7 pr-6 py-1 rounded bg-[#07090E] border border-slate-700 focus:border-red-500 text-xs text-white placeholder:text-slate-500 focus:outline-none"
                />
                {sosCustomQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSosCustomQuery('');
                      void executeSosSearch(sosCategory, '');
                    }}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={sosLoading}
                className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 disabled:opacity-50 text-[11px] font-semibold text-white cursor-pointer shrink-0"
              >
                Find
              </button>
            </form>

            {sosCustomQuery.trim() && (
              <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-sky-950/40 border border-sky-500/40 text-[10px] text-sky-200">
                <span className="truncate font-medium">
                  {sosPrefixHint.matchedLabel
                    ? `Shorthand: ${sosPrefixHint.matchedLabel}`
                    : `First-word match: "${sosPrefixHint.firstWord}"`}
                </span>
                <span className="text-sky-300/80 shrink-0 font-mono-tabular">
                  Base Map + Survey WPs &lt; {(sosRoadRadiusMeters / 1000).toFixed(0)} km
                </span>
              </div>
            )}

            {sosError && (
              <div className="px-2 py-1.5 rounded bg-rose-950/70 border border-rose-500/50 text-[11px] text-rose-200">
                {sosError}
              </div>
            )}

            {sosNote && (
              <div className="px-2 py-1 rounded bg-amber-950/50 border border-amber-500/40 text-[10px] text-amber-200">
                {sosNote}
              </div>
            )}

            {/* Ranked Nearest Results */}
            <div className="rounded bg-[#07090E] border border-slate-800 max-h-56 overflow-y-auto divide-y divide-slate-800/80">
              {sosLoading ? (
                <div className="px-3 py-4 text-xs text-red-200 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-red-400" />
                  <span>
                    Searching SOS points &lt; {(sosRoadRadiusMeters / 1000).toFixed(0)} km on roads...
                  </span>
                </div>
              ) : liveRankedSosResults.length === 0 ? (
                <div className="px-3 py-3 text-[11px] text-slate-400 text-center space-y-2">
                  <div>
                    No SOS points found &lt; {(sosRoadRadiusMeters / 1000).toFixed(0)} km by road.
                  </div>
                  {sosRoadRadiusMeters < 25000 && (
                    <button
                      type="button"
                      onClick={() => setSosRoadRadiusMeters(25000)}
                      className="px-2.5 py-1 rounded bg-amber-600/25 border border-amber-500/50 text-[10px] font-semibold text-amber-200 hover:bg-amber-600/40 cursor-pointer"
                    >
                      Widen Search to &lt; 25 km Road
                    </button>
                  )}
                </div>
              ) : (
                liveRankedSosResults.map((pt, idx) => {
                  const displayDist = pt.routedDistanceMeters ?? pt.distanceMeters;
                  const etaMin = pt.routedDurationSeconds
                    ? Math.max(1, Math.round(pt.routedDurationSeconds / 60))
                    : Math.max(
                        1,
                        Math.round(
                          displayDist /
                            (travelMode === 'WALKING' ? 80 : travelMode === 'BICYCLING' ? 250 : 650)
                        )
                      );
                  return (
                    <div
                      key={pt.id}
                      className={`p-2 flex items-start justify-between gap-2 ${
                        idx === 0 ? 'bg-red-950/25' : 'hover:bg-slate-900/60'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-1 py-0.2 rounded text-[9px] font-bold font-mono-tabular shrink-0 ${
                              idx === 0
                                ? 'bg-red-600 text-white'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            #{idx + 1}
                          </span>
                          {idx === 0 && (
                            <span className="px-1 py-0.2 rounded bg-amber-500/25 border border-amber-400/50 text-[8px] font-extrabold text-amber-200 uppercase shrink-0">
                              Shortest Road
                            </span>
                          )}
                          <span className="text-xs font-semibold text-white truncate">
                            {pt.title}
                          </span>
                          <span
                            className={`px-1 py-0.2 rounded text-[8px] font-bold uppercase shrink-0 border ${
                              pt.source === 'waypoint' || pt.source === 'polygon'
                                ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300'
                                : pt.source === 'google'
                                  ? 'bg-sky-950/70 border-sky-500/50 text-sky-300'
                                  : 'bg-slate-800/80 border-slate-600 text-slate-300'
                            }`}
                          >
                            {pt.source === 'waypoint'
                              ? 'Survey WP'
                              : pt.source === 'polygon'
                                ? 'Survey Poly'
                                : pt.source === 'google'
                                  ? 'Google Map'
                                  : 'OSM Map'}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 truncate capitalize">
                          {pt.subtitle}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono-tabular">
                          <span className="text-red-300 font-semibold">
                            {pt.routedDistanceMeters !== undefined
                              ? `${formatDistance(pt.routedDistanceMeters)} on road`
                              : formatDistance(pt.distanceMeters)}
                          </span>
                          {pt.routedDistanceMeters !== undefined && (
                            <span className="text-slate-500">
                              ({formatDistance(pt.distanceMeters)} direct)
                            </span>
                          )}
                          <span className="inline-flex items-center gap-0.5 text-amber-300">
                            <Compass className="w-3 h-3" />
                            <span>
                              {pt.compassDir} {Math.round(pt.bearingDeg)}°
                            </span>
                          </span>
                          <span className="text-slate-400">~{etaMin} min</span>
                          {pt.phone && (
                            <a
                              href={`tel:${pt.phone}`}
                              className="inline-flex items-center gap-0.5 text-emerald-300 hover:underline"
                            >
                              <Phone className="w-3 h-3" />
                              <span>{pt.phone}</span>
                            </a>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isRouting}
                          onClick={() => void handleNavigateToSosPoint(pt)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-bold text-white cursor-pointer ${
                            idx === 0
                              ? 'bg-red-600 hover:bg-red-500'
                              : 'bg-sky-600 hover:bg-sky-500'
                          }`}
                        >
                          <Navigation className="w-3 h-3" />
                          <span>Guide</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onFocusStepLocation(pt.lat, pt.lng, 16)}
                          className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[9px] text-slate-300 cursor-pointer"
                        >
                          Locate
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {liveRankedSosResults.length > 0 && (
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[10px] text-slate-400">
                  {sosUsedOffline
                    ? 'Offline local Survey shortest distance'
                    : `${liveRankedSosResults.length} points · Ranked by shortest route`}
                </span>
                <button
                  type="button"
                  disabled={isRouting}
                  onClick={() =>
                    void handleNavigateToSosPoint(liveRankedSosResults[0], {
                      enableAutoSwitch: true,
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 disabled:opacity-50 text-[10px] font-bold text-white cursor-pointer"
                >
                  <Zap className="w-3 h-3" />
                  <span>Auto-Nav Shortest (#1)</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* From / To Builder */}
        <div className="space-y-2 relative">
          {/* FROM field */}
          <div className="rounded bg-[#111722] border border-slate-700/90 p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-sm bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center">
                  A
                </span>
                <span className="text-[11px] font-semibold text-emerald-300">From (Origin)</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!hasGpsFix}
                  onClick={() => handleUseMyGps('from')}
                  title="Use live GPS location as Origin"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[10px] text-sky-300 cursor-pointer"
                >
                  <LocateFixed className="w-3 h-3" />
                  <span>GPS</span>
                </button>
                <button
                  type="button"
                  onClick={() => onStartPickOnMap('from')}
                  title="Pick From point directly on map"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-emerald-300 cursor-pointer"
                >
                  <Crosshair className="w-3 h-3" />
                  <span>Map</span>
                </button>
                {speechRecOk && (
                  <button
                    type="button"
                    onClick={() => handleVoiceMic('from')}
                    title="Speak Origin place name"
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                      listeningTarget === 'from'
                        ? 'bg-rose-600 text-white animate-pulse'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                    }`}
                  >
                    <Mic className="w-3 h-3" />
                    <span>{listeningTarget === 'from' ? 'Listening' : 'Voice'}</span>
                  </button>
                )}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSubmitFieldQuery('from');
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={fromQuery}
                onFocus={() => setFocusedField('from')}
                onChange={(e) => {
                  setFromQuery(e.target.value);
                  setFocusedField('from');
                }}
                placeholder="Search origin, city, waypoint, or lat, lng..."
                className="flex-1 min-w-0 px-2 py-1 rounded bg-[#07090E] border border-slate-700 focus:border-emerald-500 text-xs text-white placeholder:text-slate-500 focus:outline-none"
              />
              {fromQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setFromQuery('');
                    onChangeFrom(null);
                  }}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                  title="Clear Origin"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>
            {fromEndpoint && (
              <div className="text-[10px] font-mono-tabular text-slate-400 truncate">
                {fromEndpoint.lat.toFixed(5)}, {fromEndpoint.lng.toFixed(5)} · {fromEndpoint.subtitle}
              </div>
            )}
          </div>

          {/* Swap row */}
          <div className="flex items-center justify-center -my-1 relative z-10">
            <button
              type="button"
              onClick={handleSwapEndpoints}
              title="Swap From and To"
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-[#0E131D] border border-slate-700 hover:border-sky-500 text-[10px] font-medium text-slate-300 hover:text-white cursor-pointer shadow"
            >
              <ArrowUpDown className="w-3 h-3 text-sky-400" />
              <span>Swap</span>
            </button>
          </div>

          {/* TO field */}
          <div className="rounded bg-[#111722] border border-slate-700/90 p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-sm bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                  B
                </span>
                <span className="text-[11px] font-semibold text-rose-300">To (Destination)</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onStartPickOnMap('to')}
                  title="Pick Destination directly on map"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-rose-300 cursor-pointer"
                >
                  <Crosshair className="w-3 h-3" />
                  <span>Map</span>
                </button>
                {speechRecOk && (
                  <button
                    type="button"
                    onClick={() => handleVoiceMic('to')}
                    title="Speak Destination place name"
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                      listeningTarget === 'to'
                        ? 'bg-rose-600 text-white animate-pulse'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                    }`}
                  >
                    <Mic className="w-3 h-3" />
                    <span>{listeningTarget === 'to' ? 'Listening' : 'Voice'}</span>
                  </button>
                )}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSubmitFieldQuery('to');
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={toQuery}
                onFocus={() => setFocusedField('to')}
                onChange={(e) => {
                  setToQuery(e.target.value);
                  setFocusedField('to');
                }}
                placeholder="Search destination, city, waypoint, or lat, lng..."
                className="flex-1 min-w-0 px-2 py-1 rounded bg-[#07090E] border border-slate-700 focus:border-rose-500 text-xs text-white placeholder:text-slate-500 focus:outline-none"
              />
              {toQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setToQuery('');
                    onChangeTo(null);
                  }}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                  title="Clear Destination"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>
            {toEndpoint && (
              <div className="text-[10px] font-mono-tabular text-slate-400 truncate">
                {toEndpoint.lat.toFixed(5)}, {toEndpoint.lng.toFixed(5)} · {toEndpoint.subtitle}
              </div>
            )}
          </div>

          {/* Autocomplete Dropdown for focused From / To */}
          {focusedField &&
            (localMatches.length > 0 || osmResults.length > 0 || osmLoading || Boolean(osmError)) && (
              <div className="rounded bg-[#07090E] border border-sky-500/50 shadow-xl max-h-48 overflow-y-auto divide-y divide-slate-800">
                <div className="px-2.5 py-1 bg-[#0E131D] flex items-center justify-between text-[10px] text-slate-400">
                  <span>
                    Suggestions for {focusedField === 'from' ? 'Origin (A)' : 'Destination (B)'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setFocusedField(null)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                {osmLoading && (
                  <div className="px-2.5 py-1.5 text-[11px] text-sky-300 flex items-center gap-1.5">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Searching places...</span>
                  </div>
                )}
                {localMatches.map((loc) => (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => handleSelectSuggestion(focusedField, loc)}
                    className="w-full px-2.5 py-1.5 text-left hover:bg-slate-800 flex items-start gap-2 cursor-pointer"
                  >
                    {loc.source === 'waypoint' ? (
                      <MapPin className="w-3.5 h-3.5 text-rose-400 mt-0.5 shrink-0" />
                    ) : loc.source === 'polygon' ? (
                      <Pentagon className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
                    ) : (
                      <Crosshair className="w-3.5 h-3.5 text-sky-400 mt-0.5 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-white truncate">{loc.title}</div>
                      <div className="text-[10px] text-slate-400 truncate">{loc.subtitle}</div>
                    </div>
                  </button>
                ))}
                {osmResults.map((loc) => (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => handleSelectSuggestion(focusedField, loc)}
                    className="w-full px-2.5 py-1.5 text-left hover:bg-slate-800 flex items-start gap-2 cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-sky-400 mt-0.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-white truncate">{loc.title}</div>
                      <div className="text-[10px] text-slate-400 truncate">{loc.subtitle}</div>
                    </div>
                  </button>
                ))}
                {osmError && (
                  <div className="px-2.5 py-1.5 text-[11px] text-amber-300">{osmError}</div>
                )}
              </div>
            )}
        </div>

        {/* Travel Mode & Auto-Keep Options */}
        <div className="flex items-center justify-between gap-2">
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded bg-[#111722] border border-slate-800 flex-1">
            {(
              [
                { id: 'DRIVING', label: 'Drive', icon: <Car className="w-3.5 h-3.5" /> },
                { id: 'WALKING', label: 'Walk', icon: <Footprints className="w-3.5 h-3.5" /> },
                { id: 'BICYCLING', label: 'Cycle', icon: <Bike className="w-3.5 h-3.5" /> },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeTravelMode(m.id)}
                className={`inline-flex items-center justify-center gap-1 py-1 px-2 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  travelMode === m.id
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {m.icon}
                <span>{m.label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleAutoKeepShapefile}
            title="Automatically keep every calculated route as a Travel Route Line Shapefile in Survey"
            className={`inline-flex items-center gap-1 px-2 py-1.5 rounded border text-[10px] font-medium cursor-pointer shrink-0 ${
              autoKeepShapefile
                ? 'bg-emerald-600/20 border-emerald-500/60 text-emerald-200'
                : 'bg-[#111722] border-slate-700 text-slate-400'
            }`}
          >
            {autoKeepShapefile && <Check className="w-3 h-3 text-emerald-400" />}
            <span>Auto SHP</span>
          </button>
        </div>

        {/* Calculate Route Action */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!fromEndpoint || !toEndpoint || isRouting}
            onClick={() => void onCalculateRoute()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-xs font-semibold text-white cursor-pointer transition-colors"
          >
            {isRouting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Navigation className="w-3.5 h-3.5" />
            )}
            <span>{activeRoute ? 'Recalculate Route' : 'Start Travel Navigation'}</span>
          </button>
          {activeRoute && (
            <button
              type="button"
              onClick={onClearRoute}
              title="Clear active navigation route"
              className="px-2.5 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-300 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {routeError && (
          <div className="px-2.5 py-1.5 rounded bg-rose-950/60 border border-rose-500/50 text-[11px] text-rose-200">
            {routeError}
          </div>
        )}

        {/* Active Route Guidance & Shapefile Persistence */}
        {activeRoute && (
          <div className="space-y-2.5 pt-1 border-t border-slate-800">
            {/* Summary Metrics + Live SOS Real-Time Controls */}
            <div
              className={`rounded p-2.5 space-y-2 border ${
                isSosActive
                  ? 'bg-red-950/25 border-red-500/60'
                  : 'bg-[#111722] border-sky-500/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white min-w-0">
                  {isSosActive ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                  ) : (
                    <Route className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  )}
                  {isSosActive && (
                    <span className="px-1 py-0.2 rounded bg-red-600 text-[9px] font-extrabold text-white shrink-0">
                      SOS
                    </span>
                  )}
                  <span>
                    {formatDistance(
                      navProgress ? navProgress.remainingDistanceMeters : activeRoute.distanceMeters
                    )}
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className="text-emerald-300">
                    {formatDurationEta(
                      navProgress
                        ? navProgress.remainingDurationSeconds
                        : activeRoute.durationSeconds
                    )}
                  </span>
                </div>
                <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono-tabular text-slate-300 shrink-0">
                  {activeRoute.isFallbackDirect ? 'Direct Path' : `${activeRoute.steps.length} turns`}
                </span>
              </div>

              {/* Real-Time GPS Live Bearing, Follow GPS, Auto Re-route & Direct Call */}
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                {navProgress ? (
                  <div className="inline-flex items-center gap-1 text-amber-300 font-mono-tabular">
                    <Compass className="w-3 h-3" />
                    <span>
                      Direct: {formatDistance(navProgress.straightLineToDestMeters)} ·{' '}
                      {navProgress.compassToDest} {Math.round(navProgress.bearingToDestDeg)}°
                    </span>
                  </div>
                ) : (
                  <span className="text-slate-400">Live guidance ready</span>
                )}
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={onToggleFollowGps}
                    title="Auto-center map on live moving GPS position"
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium cursor-pointer ${
                      followGps
                        ? 'bg-sky-600/30 border-sky-400 text-sky-200'
                        : 'bg-[#07090E] border-slate-700 text-slate-400 hover:text-white'
                    }`}
                  >
                    <LocateFixed className="w-3 h-3" />
                    <span>{followGps ? 'Follow ON' : 'Follow GPS'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onToggleAutoReroute}
                    title="Automatically recalculate route from current GPS if off route"
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium cursor-pointer ${
                      autoReroute
                        ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-200'
                        : 'bg-[#07090E] border-slate-700 text-slate-400 hover:text-white'
                    }`}
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{autoReroute ? 'Auto Re-route' : 'Manual Re-route'}</span>
                  </button>
                  {isSosActive && (
                    <button
                      type="button"
                      onClick={() => setAutoSwitchNearest((v) => !v)}
                      title="Automatically switch destination if another point becomes closer while moving"
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium cursor-pointer ${
                        autoSwitchNearest
                          ? 'bg-amber-600/25 border-amber-400 text-amber-200'
                          : 'bg-[#07090E] border-slate-700 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Zap className="w-3 h-3" />
                      <span>{autoSwitchNearest ? 'Auto-Switch ON' : 'Auto-Switch'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isRouting || sosLoading}
                    onClick={() => void handleAutoNearestShortestNavigate(false)}
                    title="Recalculate nearest & shortest-distance destination from current GPS"
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-600/80 hover:bg-red-500 disabled:opacity-40 text-[10px] font-semibold text-white cursor-pointer"
                  >
                    <Zap className="w-3 h-3" />
                    <span>Re-find Nearest</span>
                  </button>
                  {activeRoute.to.sosPhone && (
                    <a
                      href={`tel:${activeRoute.to.sosPhone}`}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-600 hover:bg-red-500 text-[10px] font-bold text-white"
                    >
                      <Phone className="w-3 h-3" />
                      <span>Call</span>
                    </a>
                  )}
                </div>
              </div>

              {navProgress?.offRoute && (
                <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-amber-950/60 border border-amber-500/50 text-[11px] text-amber-200">
                  <span>
                    Off route by {formatDistance(navProgress.nearestDistanceMeters)}
                    {autoReroute ? ' · Auto re-routing...' : ''}
                  </span>
                  {hasGpsFix && (
                    <button
                      type="button"
                      onClick={() => {
                        if (telemetry.latitude === null || telemetry.longitude === null) return;
                        const gpsFrom: NavEndpoint = {
                          id: `nav-reroute-${Date.now()}`,
                          label: 'Current GPS',
                          subtitle: `${telemetry.latitude.toFixed(5)}, ${telemetry.longitude.toFixed(5)}`,
                          lat: telemetry.latitude,
                          lng: telemetry.longitude,
                          source: 'gps',
                        };
                        onChangeFrom(gpsFrom);
                        void onCalculateRoute(gpsFrom, activeRoute.to, travelMode, {
                          isSos: activeRoute.isSos,
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-[10px] font-semibold text-white cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Re-route</span>
                    </button>
                  )}
                </div>
              )}

              {/* Active Step + Voice Controls */}
              {activeStep && (
                <div className="rounded bg-[#07090E] border border-slate-800 p-2 space-y-1.5">
                  <div className="flex items-start gap-2">
                    <div className="mt-0.5">
                      <ManeuverArrow type={activeStep.maneuverType} modifier={activeStep.modifier} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-sky-100 leading-snug">
                        {activeStep.instruction}
                      </div>
                      <div className="text-[10px] font-mono-tabular text-slate-400 mt-0.5">
                        Step {currentStepIdx + 1}/{activeRoute.steps.length}
                        {navProgress
                          ? ` · Turn in ${formatDistance(navProgress.distanceToNextTurnMeters)}`
                          : activeStep.distanceMeters > 0
                            ? ` · ${formatDistance(activeStep.distanceMeters)}`
                            : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      disabled={currentStepIdx <= 0}
                      onClick={() => {
                        const prevIdx = Math.max(0, currentStepIdx - 1);
                        onChangeActiveStepIndex(prevIdx);
                        const st = activeRoute.steps[prevIdx];
                        if (st) {
                          onFocusStepLocation(st.lat, st.lng, 16);
                          if (voiceEnabled) speakNavInstruction(st.spokenInstruction);
                        }
                      }}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[10px] font-medium text-slate-200 cursor-pointer"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={currentStepIdx >= activeRoute.steps.length - 1}
                      onClick={() => {
                        const nextIdx = Math.min(activeRoute.steps.length - 1, currentStepIdx + 1);
                        onChangeActiveStepIndex(nextIdx);
                        const st = activeRoute.steps[nextIdx];
                        if (st) {
                          onFocusStepLocation(st.lat, st.lng, 16);
                          if (voiceEnabled) speakNavInstruction(st.spokenInstruction);
                        }
                      }}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[10px] font-medium text-slate-200 cursor-pointer"
                    >
                      Next
                    </button>
                    <button
                      type="button"
                      disabled={!speechSynthOk}
                      onClick={() => speakNavInstruction(activeStep.spokenInstruction)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-600/25 border border-sky-500/50 hover:bg-sky-600/40 disabled:opacity-40 text-[10px] font-semibold text-sky-200 cursor-pointer"
                    >
                      <Volume2 className="w-3 h-3" />
                      <span>Speak Cue</span>
                    </button>
                    <button
                      type="button"
                      onClick={onToggleSimPlayback}
                      title="Simulate GPS travel along this route with live voice turn cues"
                      className={`ml-auto inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-semibold cursor-pointer ${
                        isPlayingSim
                          ? 'bg-amber-600 border-amber-400 text-white'
                          : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      {isPlayingSim ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                      <span>{isPlayingSim ? 'Stop Travel' : 'Preview Travel'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Keep Path as Travel Route Line Shapefile */}
            <div className="rounded bg-emerald-950/30 border border-emerald-500/40 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1.5">
                  <FileArchive className="w-3.5 h-3.5" />
                  <span>Travel Route Line Shapefile</span>
                </div>
                {activeRoute.savedShapefileName && (
                  <span className="text-[10px] font-mono-tabular text-emerald-300 truncate max-w-[165px]">
                    Saved: {activeRoute.savedShapefileName}
                  </span>
                )}
              </div>
              <div className="text-[10px] text-slate-300">
                Keep this path as a Polyline track in Survey layers &amp; store its ESRI Shapefile (.shp/.shx/.dbf/.prj).
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={isSavingShapefile}
                  onClick={() => void onKeepRouteAsShapefile(false)}
                  className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-[11px] font-semibold text-white cursor-pointer"
                >
                  {isSavingShapefile ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>{activeRoute.savedTrackId ? 'Update Survey SHP' : 'Keep in Survey'}</span>
                </button>
                <button
                  type="button"
                  disabled={isSavingShapefile}
                  onClick={() => void onKeepRouteAsShapefile(true)}
                  className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded bg-[#111722] hover:bg-slate-800 border border-emerald-500/50 disabled:opacity-50 text-[11px] font-semibold text-emerald-200 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .ZIP SHP</span>
                </button>
              </div>
            </div>

            {/* Turn-by-Turn Steps Accordion */}
            <div className="rounded bg-[#111722] border border-slate-800 overflow-hidden">
              <button
                type="button"
                onClick={() => setStepsExpanded((v) => !v)}
                className="w-full px-2.5 py-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-200 hover:bg-slate-800/70 cursor-pointer"
              >
                <span>Turn-by-Turn Directions ({activeRoute.steps.length})</span>
                {stepsExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>
              {stepsExpanded && (
                <div className="max-h-44 overflow-y-auto divide-y divide-slate-800/80 border-t border-slate-800">
                  {activeRoute.steps.map((step) => {
                    const isActive = step.index === currentStepIdx;
                    return (
                      <button
                        key={step.index}
                        type="button"
                        onClick={() => {
                          onChangeActiveStepIndex(step.index);
                          onFocusStepLocation(step.lat, step.lng, 16);
                          if (voiceEnabled) speakNavInstruction(step.spokenInstruction);
                        }}
                        className={`w-full px-2.5 py-1.5 text-left flex items-start gap-2 transition-colors cursor-pointer ${
                          isActive ? 'bg-sky-600/20' : 'hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="mt-0.5">
                          <ManeuverArrow type={step.maneuverType} modifier={step.modifier} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-[11px] leading-snug ${
                              isActive ? 'text-white font-semibold' : 'text-slate-200'
                            }`}
                          >
                            {step.instruction}
                          </div>
                          {step.distanceMeters > 0 && (
                            <div className="text-[10px] font-mono-tabular text-slate-400">
                              {formatDistance(step.distanceMeters)}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
