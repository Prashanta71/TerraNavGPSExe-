import type { TrackPoint } from '../types/gis';
import { forwardBearing, geodesicDistanceMeters } from './gisMath';
import type { NearestSearchPoint } from './locationSearch';
import type { RoadTravelMode } from './roadRouting';

export interface NavEndpoint {
  id: string;
  label: string;
  subtitle: string;
  lat: number;
  lng: number;
  source: 'gps' | 'search' | 'map_pick' | 'waypoint' | 'polygon' | 'coordinate' | 'sos';
  isSos?: boolean;
  sosCategory?: string;
  sosPhone?: string;
}

export interface NavManeuverStep {
  index: number;
  instruction: string;
  spokenInstruction: string;
  streetName: string;
  maneuverType: string;
  modifier?: string;
  distanceMeters: number;
  durationSeconds: number;
  lat: number;
  lng: number;
}

export interface TravelRouteResult {
  id: string;
  from: NavEndpoint;
  to: NavEndpoint;
  mode: RoadTravelMode;
  points: TrackPoint[];
  steps: NavManeuverStep[];
  distanceMeters: number;
  durationSeconds: number;
  isFallbackDirect: boolean;
  isSos?: boolean;
  createdAtMs: number;
  savedTrackId?: string | null;
  savedShapefileName?: string | null;
}

export interface NavProgressState {
  nearestPointIndex: number;
  nearestDistanceMeters: number;
  activeStepIndex: number;
  distanceToNextTurnMeters: number;
  remainingDistanceMeters: number;
  remainingDurationSeconds: number;
  completedDistanceMeters: number;
  straightLineToDestMeters: number;
  bearingToDestDeg: number;
  compassToDest: string;
  offRoute: boolean;
  arrived: boolean;
}

interface OsrmManeuver {
  type?: string;
  modifier?: string;
  location?: [number, number];
  exit?: number;
}

interface OsrmStep {
  distance?: number;
  duration?: number;
  name?: string;
  maneuver?: OsrmManeuver;
}

interface OsrmRouteResponse {
  code?: string;
  routes?: Array<{
    distance?: number;
    duration?: number;
    geometry?: {
      coordinates?: [number, number][];
    };
    legs?: Array<{
      steps?: OsrmStep[];
    }>;
  }>;
}

export function compassDirectionFromBearing(deg: number): string {
  const dirs = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export function shortCompassFromBearing(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export function formatDurationEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '< 1 min';
  const totalMins = Math.round(seconds / 60);
  if (totalMins < 1) return '< 1 min';
  if (totalMins < 60) return `${totalMins} min`;
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return mins > 0 ? `${hrs} hr ${mins} min` : `${hrs} hr`;
}

export function formatSpokenDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return 'now';
  if (meters < 1000) {
    const rounded = meters >= 100 ? Math.round(meters / 10) * 10 : Math.round(meters);
    return `${Math.max(10, rounded)} meters`;
  }
  const km = meters / 1000;
  return km >= 10 ? `${Math.round(km)} kilometers` : `${km.toFixed(1)} kilometers`;
}

function formatModifierPhrase(modifier?: string): string {
  switch (modifier) {
    case 'left':
      return 'turn left';
    case 'right':
      return 'turn right';
    case 'slight left':
      return 'keep slightly left';
    case 'slight right':
      return 'keep slightly right';
    case 'sharp left':
      return 'make a sharp left';
    case 'sharp right':
      return 'make a sharp right';
    case 'uturn':
      return 'make a U-turn';
    case 'straight':
    default:
      return 'continue straight';
  }
}

function buildStepInstructions(
  step: OsrmStep,
  index: number,
  totalSteps: number,
  toLabel: string,
  from: NavEndpoint,
  to: NavEndpoint
): { instruction: string; spokenInstruction: string } {
  const mType = step.maneuver?.type ?? 'continue';
  const mod = step.maneuver?.modifier;
  const street = step.name?.trim() || '';
  const ontoStreet = street ? ` onto ${street}` : '';
  const distText =
    step.distance && step.distance >= 25
      ? ` for ${formatSpokenDistance(step.distance)}`
      : '';

  if (mType === 'arrive' || index === totalSteps - 1) {
    const destText = toLabel || 'your destination';
    return {
      instruction: `Arrive at ${destText}`,
      spokenInstruction: `You have arrived at ${destText}.`,
    };
  }

  if (mType === 'depart' || index === 0) {
    const headingDir = compassDirectionFromBearing(
      forwardBearing(from.lat, from.lng, to.lat, to.lng)
    );
    const road = street ? ` on ${street}` : ` heading ${headingDir}`;
    return {
      instruction: `Start${road}${distText}`,
      spokenInstruction: `Start route${road}${distText}.`,
    };
  }

  if (mType === 'roundabout' || mType === 'rotary') {
    const exitNum = step.maneuver?.exit;
    const exitPhrase = exitNum ? `take exit ${exitNum}` : 'enter the roundabout';
    return {
      instruction: `At roundabout, ${exitPhrase}${ontoStreet}`,
      spokenInstruction: `At the roundabout, ${exitPhrase}${ontoStreet}.`,
    };
  }

  if (mType === 'merge') {
    return {
      instruction: `Merge${ontoStreet}`,
      spokenInstruction: `Merge${ontoStreet}.`,
    };
  }

  if (mType === 'fork' || mType === 'off ramp' || mType === 'on ramp') {
    const action =
      mod === 'left' || mod === 'slight left'
        ? 'Keep left'
        : mod === 'right' || mod === 'slight right'
          ? 'Keep right'
          : 'Take the ramp';
    return {
      instruction: `${action}${ontoStreet}`,
      spokenInstruction: `${action}${ontoStreet}.`,
    };
  }

  const phrase = formatModifierPhrase(mod);
  const capitalized = phrase.charAt(0).toUpperCase() + phrase.slice(1);
  return {
    instruction: `${capitalized}${ontoStreet}`,
    spokenInstruction: `${capitalized}${ontoStreet}${distText}.`,
  };
}

function defaultSpeedMpsForMode(mode: RoadTravelMode): number {
  if (mode === 'WALKING') return 1.38; // ~5 km/h
  if (mode === 'BICYCLING') return 4.4; // ~16 km/h
  return 12.5; // ~45 km/h
}

function buildFallbackDirectRoute(
  from: NavEndpoint,
  to: NavEndpoint,
  mode: RoadTravelMode
): TravelRouteResult {
  const now = Date.now();
  const segments = 12;
  const distM = geodesicDistanceMeters(from.lat, from.lng, to.lat, to.lng);
  const speed = defaultSpeedMpsForMode(mode);
  const durSec = Math.max(1, Math.round(distM / speed));

  const points: TrackPoint[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    points.push({
      lat: from.lat + (to.lat - from.lat) * t,
      lng: from.lng + (to.lng - from.lng) * t,
      ele: null,
      timestamp: now + Math.round(durSec * 1000 * t),
      speed,
    });
  }

  const dir = compassDirectionFromBearing(forwardBearing(from.lat, from.lng, to.lat, to.lng));
  const steps: NavManeuverStep[] = [
    {
      index: 0,
      instruction: `Head ${dir} toward ${to.label}`,
      spokenInstruction: `Direct route ready. Head ${dir} for ${formatSpokenDistance(distM)} toward ${to.label}.`,
      streetName: '',
      maneuverType: 'depart',
      distanceMeters: distM,
      durationSeconds: durSec,
      lat: from.lat,
      lng: from.lng,
    },
    {
      index: 1,
      instruction: `Arrive at ${to.label}`,
      spokenInstruction: `You have arrived at ${to.label}.`,
      streetName: '',
      maneuverType: 'arrive',
      distanceMeters: 0,
      durationSeconds: 0,
      lat: to.lat,
      lng: to.lng,
    },
  ];

  return {
    id: `nav-route-${now}`,
    from,
    to,
    mode,
    points,
    steps,
    distanceMeters: distM,
    durationSeconds: durSec,
    isFallbackDirect: true,
    createdAtMs: now,
  };
}

export async function fetchTravelRoute(
  from: NavEndpoint,
  to: NavEndpoint,
  mode: RoadTravelMode,
  signal?: AbortSignal
): Promise<TravelRouteResult> {
  const straight = geodesicDistanceMeters(from.lat, from.lng, to.lat, to.lng);
  if (straight < 3) {
    return buildFallbackDirectRoute(from, to, mode);
  }

  const profile =
    mode === 'WALKING' ? 'foot' : mode === 'BICYCLING' ? 'bike' : 'driving';
  const url = `https://router.project-osrm.org/route/v1/${profile}/${from.lng.toFixed(
    6
  )},${from.lat.toFixed(6)};${to.lng.toFixed(6)},${to.lat.toFixed(
    6
  )}?overview=full&geometries=geojson&steps=true&alternatives=true`;

  try {
    const res = await fetch(url, { signal });
    if (!res.ok) {
      return buildFallbackDirectRoute(from, to, mode);
    }
    const data = (await res.json()) as OsrmRouteResponse;
    const candidateRoutes = (data.routes ?? []).filter(
      (r) => Array.isArray(r.geometry?.coordinates) && r.geometry.coordinates.length >= 2
    );
    if (candidateRoutes.length === 0) {
      return buildFallbackDirectRoute(from, to, mode);
    }
    // Always pick the shortest-distance route among returned alternatives
    const route = candidateRoutes.reduce((shortest, curr) => {
      const shortestDist = typeof shortest.distance === 'number' ? shortest.distance : Infinity;
      const currDist = typeof curr.distance === 'number' ? curr.distance : Infinity;
      return currDist < shortestDist ? curr : shortest;
    });
    const coords = route.geometry?.coordinates;
    if (!coords || coords.length < 2) {
      return buildFallbackDirectRoute(from, to, mode);
    }

    const now = Date.now();
    const totalDistance =
      typeof route.distance === 'number' && route.distance > 0
        ? route.distance
        : straight;
    const totalDuration =
      typeof route.duration === 'number' && route.duration > 0
        ? route.duration
        : Math.max(1, Math.round(totalDistance / defaultSpeedMpsForMode(mode)));

    const rawPoints = coords.map(([lng, lat]) => ({ lat, lng }));
    const cumDistances: number[] = [0];
    let geomTotal = 0;
    for (let i = 1; i < rawPoints.length; i++) {
      geomTotal += geodesicDistanceMeters(
        rawPoints[i - 1].lat,
        rawPoints[i - 1].lng,
        rawPoints[i].lat,
        rawPoints[i].lng
      );
      cumDistances.push(geomTotal);
    }

    const avgSpeed = totalDuration > 0 ? totalDistance / totalDuration : defaultSpeedMpsForMode(mode);
    const points: TrackPoint[] = rawPoints.map((pt, i) => {
      const ratio =
        geomTotal > 0 ? cumDistances[i] / geomTotal : i / Math.max(1, rawPoints.length - 1);
      return {
        lat: pt.lat,
        lng: pt.lng,
        ele: null,
        timestamp: now + Math.round(totalDuration * 1000 * ratio),
        speed: avgSpeed,
      };
    });

    const rawSteps = route.legs?.[0]?.steps ?? [];
    const steps: NavManeuverStep[] = rawSteps.map((st, idx) => {
      const loc = st.maneuver?.location;
      const lat = loc && Number.isFinite(loc[1]) ? loc[1] : idx === 0 ? from.lat : to.lat;
      const lng = loc && Number.isFinite(loc[0]) ? loc[0] : idx === 0 ? from.lng : to.lng;
      const { instruction, spokenInstruction } = buildStepInstructions(
        st,
        idx,
        rawSteps.length,
        to.label,
        from,
        to
      );
      return {
        index: idx,
        instruction,
        spokenInstruction,
        streetName: st.name?.trim() || '',
        maneuverType: st.maneuver?.type ?? 'continue',
        modifier: st.maneuver?.modifier,
        distanceMeters: typeof st.distance === 'number' ? st.distance : 0,
        durationSeconds: typeof st.duration === 'number' ? st.duration : 0,
        lat,
        lng,
      };
    });

    if (steps.length === 0) {
      const fallback = buildFallbackDirectRoute(from, to, mode);
      return {
        ...fallback,
        points,
        distanceMeters: totalDistance,
        durationSeconds: Math.round(totalDuration),
        isFallbackDirect: false,
      };
    }

    return {
      id: `nav-route-${now}`,
      from,
      to,
      mode,
      points,
      steps,
      distanceMeters: totalDistance,
      durationSeconds: Math.round(totalDuration),
      isFallbackDirect: false,
      createdAtMs: now,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return buildFallbackDirectRoute(from, to, mode);
  }
}

interface OsrmTableResponse {
  code?: string;
  distances?: Array<Array<number | null>>;
  durations?: Array<Array<number | null>>;
}

/**
 * Evaluates actual routed travel distance & duration from current GPS position
 * across top geodesic candidates using OSRM Table API, filters strictly by
 * maxRoadDistanceMeters (e.g. < 10,000 m on roads) when set, and re-ranks
 * strictly by shortest routed distance (falling back to geodesic distance offline).
 */
export async function rankNearestByShortestRoute(
  originLat: number,
  originLng: number,
  candidates: NearestSearchPoint[],
  mode: RoadTravelMode,
  signal?: AbortSignal,
  options?: {
    maxRoadDistanceMeters?: number;
    forceRoadNetwork?: boolean;
  }
): Promise<NearestSearchPoint[]> {
  if (candidates.length === 0) return [];

  const maxRoadDist = options?.maxRoadDistanceMeters;
  const sortedByGeodesic = [...candidates]
    .filter((pt) => (maxRoadDist !== undefined ? pt.distanceMeters < maxRoadDist : true))
    .sort((a, b) => a.distanceMeters - b.distanceMeters);

  if (sortedByGeodesic.length === 0) return [];

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return sortedByGeodesic.map((pt, idx) => ({ ...pt, isShortestRouted: idx === 0 }));
  }

  const evalCount = Math.min(25, sortedByGeodesic.length);
  const subset = sortedByGeodesic.slice(0, evalCount);
  const remainder = sortedByGeodesic.slice(evalCount);

  const profile = options?.forceRoadNetwork
    ? 'driving'
    : mode === 'WALKING'
      ? 'foot'
      : mode === 'BICYCLING'
        ? 'bike'
        : 'driving';
  const coordList = [
    `${originLng.toFixed(6)},${originLat.toFixed(6)}`,
    ...subset.map((pt) => `${pt.lng.toFixed(6)},${pt.lat.toFixed(6)}`),
  ].join(';');
  const url = `https://router.project-osrm.org/table/v1/${profile}/${coordList}?sources=0&annotations=distance,duration`;

  try {
    const res = await fetch(url, { signal });
    if (!res.ok) {
      return sortedByGeodesic.map((pt, idx) => ({ ...pt, isShortestRouted: idx === 0 }));
    }
    const data = (await res.json()) as OsrmTableResponse;
    const rowDist = data.distances?.[0];
    const rowDur = data.durations?.[0];
    if (!Array.isArray(rowDist) || rowDist.length < subset.length + 1) {
      return sortedByGeodesic.map((pt, idx) => ({ ...pt, isShortestRouted: idx === 0 }));
    }

    const enrichedSubset = subset
      .map((pt, idx) => {
        const rDist = rowDist[idx + 1];
        const rDur = rowDur?.[idx + 1];
        const validDist =
          typeof rDist === 'number' && Number.isFinite(rDist) && rDist >= 0 ? rDist : undefined;
        const validDur =
          typeof rDur === 'number' && Number.isFinite(rDur) && rDur >= 0 ? rDur : undefined;
        return {
          ...pt,
          routedDistanceMeters: validDist,
          routedDurationSeconds: validDur,
        };
      })
      .filter((pt) => {
        if (maxRoadDist === undefined) return true;
        // When OSRM returned a road distance, strictly enforce < maxRoadDist on roads
        if (pt.routedDistanceMeters !== undefined) {
          return pt.routedDistanceMeters < maxRoadDist;
        }
        // If OSRM returned null (no road access) under forceRoadNetwork, exclude it
        return options?.forceRoadNetwork ? false : pt.distanceMeters < maxRoadDist;
      });

    const filteredRemainder =
      maxRoadDist !== undefined
        ? remainder.filter((pt) => pt.distanceMeters < maxRoadDist)
        : remainder;

    const combined = [...enrichedSubset, ...filteredRemainder].sort((a, b) => {
      const da = a.routedDistanceMeters ?? a.distanceMeters;
      const db = b.routedDistanceMeters ?? b.distanceMeters;
      return da - db;
    });

    return combined.map((pt, idx) => ({
      ...pt,
      isShortestRouted: idx === 0,
    }));
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return sortedByGeodesic.map((pt, idx) => ({ ...pt, isShortestRouted: idx === 0 }));
  }
}

export function computeNavProgress(
  route: TravelRouteResult,
  userLat: number,
  userLng: number
): NavProgressState {
  const distToDest = geodesicDistanceMeters(userLat, userLng, route.to.lat, route.to.lng);
  const bearingToDest = forwardBearing(userLat, userLng, route.to.lat, route.to.lng);
  const compassToDest = shortCompassFromBearing(bearingToDest);

  const pts = route.points;
  if (pts.length === 0) {
    return {
      nearestPointIndex: 0,
      nearestDistanceMeters: 0,
      activeStepIndex: 0,
      distanceToNextTurnMeters: 0,
      remainingDistanceMeters: route.distanceMeters,
      remainingDurationSeconds: route.durationSeconds,
      completedDistanceMeters: 0,
      straightLineToDestMeters: distToDest,
      bearingToDestDeg: bearingToDest,
      compassToDest,
      offRoute: false,
      arrived: false,
    };
  }

  const cum: number[] = [0];
  let totalGeomDist = 0;
  for (let i = 1; i < pts.length; i++) {
    totalGeomDist += geodesicDistanceMeters(
      pts[i - 1].lat,
      pts[i - 1].lng,
      pts[i].lat,
      pts[i].lng
    );
    cum.push(totalGeomDist);
  }

  let nearestIdx = 0;
  let nearestDist = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = geodesicDistanceMeters(userLat, userLng, pts[i].lat, pts[i].lng);
    if (d < nearestDist) {
      nearestDist = d;
      nearestIdx = i;
    }
  }

  const completedDistance = cum[nearestIdx] ?? 0;
  const remainingDistance = Math.max(0, totalGeomDist - completedDistance);
  const progressRatio = totalGeomDist > 0 ? Math.min(1, completedDistance / totalGeomDist) : 1;
  const remainingDuration = Math.max(0, Math.round(route.durationSeconds * (1 - progressRatio)));

  const arrived = distToDest <= 32 || (pts.length > 1 && nearestIdx >= pts.length - 1 && nearestDist <= 32);

  // Map each step to its closest point index along the route
  let activeStepIndex = 0;
  let distanceToNextTurn = remainingDistance;

  if (route.steps.length > 0) {
    const stepRouteDistances = route.steps.map((step) => {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < pts.length; i++) {
        const d = geodesicDistanceMeters(step.lat, step.lng, pts[i].lat, pts[i].lng);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      return cum[bestIdx] ?? 0;
    });

    if (arrived) {
      activeStepIndex = route.steps.length - 1;
      distanceToNextTurn = 0;
    } else {
      let nextIdx = route.steps.findIndex((_s, idx) => idx > 0 && stepRouteDistances[idx] > completedDistance + 18);
      if (nextIdx === -1) {
        nextIdx = route.steps.length - 1;
      }
      activeStepIndex = nextIdx;
      distanceToNextTurn = Math.max(0, (stepRouteDistances[nextIdx] ?? totalGeomDist) - completedDistance);
    }
  }

  return {
    nearestPointIndex: nearestIdx,
    nearestDistanceMeters: nearestDist,
    activeStepIndex,
    distanceToNextTurnMeters: distanceToNextTurn,
    remainingDistanceMeters: remainingDistance,
    remainingDurationSeconds: remainingDuration,
    completedDistanceMeters: completedDistance,
    straightLineToDestMeters: distToDest,
    bearingToDestDeg: bearingToDest,
    compassToDest,
    offRoute: nearestDist > 85 && !arrived,
    arrived,
  };
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function cancelNavSpeech(): void {
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore speech synthesis cancel errors
  }
}

export function speakNavInstruction(
  text: string,
  options?: { rate?: number; pitch?: number; interrupt?: boolean }
): boolean {
  if (!isSpeechSynthesisSupported()) return false;
  const clean = text.trim();
  if (!clean) return false;
  try {
    if (options?.interrupt !== false) {
      window.speechSynthesis.cancel();
    }
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.rate = options?.rate ?? 1.0;
    utterance.pitch = options?.pitch ?? 1.0;
    utterance.volume = 1.0;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function startVoiceDictation(callbacks: {
  onResult: (transcript: string, isFinal: boolean) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}): () => void {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onError?.('Voice input is not supported in this browser.');
    callbacks.onEnd?.();
    return () => {};
  }

  let stopped = false;
  const recognition = new Ctor();
  recognition.lang = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US';
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  recognition.continuous = false;

  recognition.onresult = (ev) => {
    let transcript = '';
    let isFinal = false;
    for (let i = 0; i < ev.results.length; i++) {
      const res = ev.results[i];
      if (res[0]?.transcript) {
        transcript += res[0].transcript;
      }
      if (res.isFinal) {
        isFinal = true;
      }
    }
    const clean = transcript.trim();
    if (clean) {
      callbacks.onResult(clean, isFinal);
    }
  };

  recognition.onerror = (ev) => {
    const code = ev.error || 'unknown';
    if (code === 'aborted') return;
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      callbacks.onError?.('Microphone permission denied.');
    } else if (code === 'no-speech') {
      callbacks.onError?.('No speech detected. Please try again.');
    } else {
      callbacks.onError?.(`Voice input error (${code}).`);
    }
  };

  recognition.onend = () => {
    if (!stopped) {
      stopped = true;
      callbacks.onEnd?.();
    }
  };

  try {
    recognition.start();
  } catch {
    callbacks.onError?.('Could not start microphone recognition.');
    callbacks.onEnd?.();
  }

  return () => {
    if (stopped) return;
    stopped = true;
    try {
      recognition.stop();
    } catch {
      // Ignore stop errors
    }
    callbacks.onEnd?.();
  };
}

export function parseVoiceNavigationPhrase(
  transcript: string
): { fromQuery?: string; toQuery?: string } | null {
  const clean = transcript.trim();
  if (!clean) return null;

  const fromToMatch = /(?:navigate|route|directions|go|travel)?\s*from\s+(.+?)\s+to\s+(.+)/i.exec(
    clean
  );
  if (fromToMatch) {
    return {
      fromQuery: fromToMatch[1].trim(),
      toQuery: fromToMatch[2].trim(),
    };
  }

  const toOnlyMatch = /^(?:navigate|route|directions|go|travel)\s+to\s+(.+)/i.exec(clean);
  if (toOnlyMatch) {
    return {
      toQuery: toOnlyMatch[1].trim(),
    };
  }

  return null;
}
