import type { TrackPoint } from '../types/gis';
import { forwardBearing, geodesicDistanceMeters } from './gisMath';

export type RoadTravelMode = 'DRIVING' | 'WALKING' | 'BICYCLING';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export type RoadSegmentResolver = (
  from: LatLngPoint,
  to: LatLngPoint,
  travelMode: RoadTravelMode
) => Promise<LatLngPoint[]>;

export function pathDistanceMeters(coords: LatLngPoint[]): number {
  if (coords.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += geodesicDistanceMeters(
      coords[i - 1].lat,
      coords[i - 1].lng,
      coords[i].lat,
      coords[i].lng
    );
  }
  return total;
}

export function shouldAcceptRoadPath(
  from: LatLngPoint,
  to: LatLngPoint,
  coords: LatLngPoint[]
): boolean {
  if (coords.length < 2) return false;
  const straight = geodesicDistanceMeters(from.lat, from.lng, to.lat, to.lng);
  if (straight < 1.5) return false;
  const routed = pathDistanceMeters(coords);
  if (straight < 80 && routed > Math.max(straight * 7, 900)) {
    return false;
  }
  return true;
}

export async function fetchOsmRoadSegment(
  from: LatLngPoint,
  to: LatLngPoint,
  travelMode: RoadTravelMode,
  signal?: AbortSignal
): Promise<LatLngPoint[]> {
  const straight = geodesicDistanceMeters(from.lat, from.lng, to.lat, to.lng);
  if (straight < 2) return [from, to];

  const profile =
    travelMode === 'WALKING' ? 'foot' : travelMode === 'BICYCLING' ? 'bike' : 'driving';
  const url = `https://router.project-osrm.org/route/v1/${profile}/${from.lng.toFixed(
    6
  )},${from.lat.toFixed(6)};${to.lng.toFixed(6)},${to.lat.toFixed(
    6
  )}?overview=full&geometries=geojson`;

  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return [from, to];
    const data = (await res.json()) as {
      routes?: Array<{ geometry?: { coordinates?: [number, number][] } }>;
    };
    const raw = data.routes?.[0]?.geometry?.coordinates;
    if (!raw || raw.length < 2) return [from, to];

    const coords: LatLngPoint[] = raw.map(([lng, lat]) => ({ lat, lng }));
    return shouldAcceptRoadPath(from, to, coords) ? coords : [from, to];
  } catch {
    return [from, to];
  }
}

/**
 * Centripetal Catmull-Rom spline smoother for offline / off-road fallback curves.
 */
export function interpolateSmoothCurve(
  points: LatLngPoint[],
  subdivisionsPerSegment = 6
): LatLngPoint[] {
  if (points.length < 3 || subdivisionsPerSegment < 2) return points;
  const out: LatLngPoint[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    for (let s = 0; s < subdivisionsPerSegment; s++) {
      const t = s / subdivisionsPerSegment;
      const t2 = t * t;
      const t3 = t2 * t;

      const lat =
        0.5 *
        (2 * p1.lat +
          (-p0.lat + p2.lat) * t +
          (2 * p0.lat - 5 * p1.lat + 4 * p2.lat - p3.lat) * t2 +
          (-p0.lat + 3 * p1.lat - 3 * p2.lat + p3.lat) * t3);
      const lng =
        0.5 *
        (2 * p1.lng +
          (-p0.lng + p2.lng) * t +
          (2 * p0.lng - 5 * p1.lng + 4 * p2.lng - p3.lng) * t2 +
          (-p0.lng + 3 * p1.lng - 3 * p2.lng + p3.lng) * t3);
      out.push({ lat, lng });
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

export function interpolateTrackPointsAlongSegment(
  coords: LatLngPoint[],
  startTime: number,
  endTime: number,
  ele: number | null,
  speed: number | null
): TrackPoint[] {
  if (coords.length === 0) return [];
  if (coords.length === 1) {
    return [
      {
        lat: coords[0].lat,
        lng: coords[0].lng,
        ele,
        timestamp: endTime,
        speed,
      },
    ];
  }

  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += geodesicDistanceMeters(
      coords[i - 1].lat,
      coords[i - 1].lng,
      coords[i].lat,
      coords[i].lng
    );
    cum.push(total);
  }

  const span = Math.max(0, endTime - startTime);
  return coords.map((pt, idx) => {
    const ratio = total > 0 ? cum[idx] / total : idx / (coords.length - 1);
    return {
      lat: pt.lat,
      lng: pt.lng,
      ele,
      timestamp: Math.round(startTime + span * ratio),
      speed,
    };
  });
}

export async function resolvePathAcrossAnchors(
  anchors: TrackPoint[],
  resolver: RoadSegmentResolver | null,
  travelMode: RoadTravelMode
): Promise<TrackPoint[]> {
  if (anchors.length < 2) return anchors;
  if (!resolver) return anchors;

  const merged: TrackPoint[] = [];

  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    let segCoords = await resolver(
      { lat: a.lat, lng: a.lng },
      { lat: b.lat, lng: b.lng },
      travelMode
    );
    if (segCoords.length < 2) {
      segCoords = [
        { lat: a.lat, lng: a.lng },
        { lat: b.lat, lng: b.lng },
      ];
    }
    const segTrack = interpolateTrackPointsAlongSegment(
      segCoords,
      a.timestamp,
      b.timestamp,
      b.ele ?? a.ele ?? null,
      b.speed ?? a.speed ?? null
    );
    for (const pt of segTrack) {
      const last = merged[merged.length - 1];
      if (last) {
        const d = geodesicDistanceMeters(last.lat, last.lng, pt.lat, pt.lng);
        if (d < 0.25) continue;
      }
      merged.push(pt);
    }
  }

  return merged.length >= 2 ? merged : anchors;
}

export function extractCurveAnchors(points: TrackPoint[], maxAnchors = 18): TrackPoint[] {
  if (points.length <= maxAnchors) return points;
  const step = (points.length - 1) / (maxAnchors - 1);
  const out: TrackPoint[] = [];
  for (let i = 0; i < maxAnchors - 1; i++) {
    out.push(points[Math.round(i * step)]);
  }
  out.push(points[points.length - 1]);
  return out;
}

export interface TrackSample {
  lat: number;
  lng: number;
  ele: number | null;
  heading: number;
  totalDistance: number;
  progress: number;
}

export function samplePointAlongTrack(
  points: TrackPoint[],
  targetDistanceM: number
): TrackSample | null {
  if (points.length === 0) return null;
  if (points.length === 1) {
    return {
      lat: points[0].lat,
      lng: points[0].lng,
      ele: points[0].ele ?? null,
      heading: 0,
      totalDistance: 0,
      progress: 1,
    };
  }

  const segLengths: number[] = [];
  let totalDistance = 0;
  for (let i = 1; i < points.length; i++) {
    const d = geodesicDistanceMeters(
      points[i - 1].lat,
      points[i - 1].lng,
      points[i].lat,
      points[i].lng
    );
    segLengths.push(d);
    totalDistance += d;
  }

  if (totalDistance <= 0) {
    return {
      lat: points[0].lat,
      lng: points[0].lng,
      ele: points[0].ele ?? null,
      heading: 0,
      totalDistance: 0,
      progress: 1,
    };
  }

  const clamped = Math.min(Math.max(0, targetDistanceM), totalDistance);
  let traversed = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    if (traversed + len >= clamped || i === segLengths.length - 1) {
      const localRatio = len > 0 ? Math.min(1, Math.max(0, (clamped - traversed) / len)) : 1;
      const lat = p1.lat + (p2.lat - p1.lat) * localRatio;
      const lng = p1.lng + (p2.lng - p1.lng) * localRatio;
      const ele =
        p1.ele !== null && p2.ele !== null
          ? p1.ele + (p2.ele - p1.ele) * localRatio
          : p2.ele ?? p1.ele ?? null;
      const heading = forwardBearing(p1.lat, p1.lng, p2.lat, p2.lng);
      return {
        lat,
        lng,
        ele,
        heading,
        totalDistance,
        progress: clamped / totalDistance,
      };
    }
    traversed += len;
  }

  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  return {
    lat: last.lat,
    lng: last.lng,
    ele: last.ele ?? null,
    heading: forwardBearing(prev.lat, prev.lng, last.lat, last.lng),
    totalDistance,
    progress: 1,
  };
}
