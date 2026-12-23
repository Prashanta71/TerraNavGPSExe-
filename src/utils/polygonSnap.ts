import type { PolygonVertex, SurveyPolygon } from '../types/gis';
import { geodesicDistanceMeters } from './gisMath';

export interface PolygonBorderSnapHit {
  lat: number;
  lng: number;
  kind: 'vertex' | 'edge';
  polygonId: string;
  polygonName: string;
  edgeIndex: number;
  t: number;
  vertexIndex?: number;
  distanceMeters: number;
}

export interface PolygonSnapResult {
  lat: number;
  lng: number;
  hit: PolygonBorderSnapHit | null;
  tracedVertices: PolygonVertex[];
}

const DEG_TO_RAD = Math.PI / 180;

export function computeSnapRadiiMeters(lat: number, zoom: number): {
  vertexRadiusMeters: number;
  edgeRadiusMeters: number;
} {
  const safeZoom = Number.isFinite(zoom) ? Math.min(22, Math.max(2, zoom)) : 16;
  const cosLat = Math.max(0.15, Math.cos(lat * DEG_TO_RAD));
  const metersPerPixel = Math.max(0.05, (156543.03392 * cosLat) / Math.pow(2, safeZoom));
  return {
    vertexRadiusMeters: Math.max(0.6, metersPerPixel * 20),
    edgeRadiusMeters: Math.max(0.45, metersPerPixel * 14),
  };
}

function projectPointOnSegmentLocal(
  qLat: number,
  qLng: number,
  a: PolygonVertex,
  b: PolygonVertex
): { lat: number; lng: number; t: number; distMeters: number } {
  const cosLat = Math.max(0.1, Math.cos(qLat * DEG_TO_RAD));
  const mPerDegLat = 111132.92;
  const mPerDegLng = 111412.84 * cosLat;

  const ax = (a.lng - qLng) * mPerDegLng;
  const ay = (a.lat - qLat) * mPerDegLat;
  const bx = (b.lng - qLng) * mPerDegLng;
  const by = (b.lat - qLat) * mPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq <= 1e-9) {
    return {
      lat: a.lat,
      lng: a.lng,
      t: 0,
      distMeters: Math.hypot(ax, ay),
    };
  }

  let t = -(ax * dx + ay * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;

  const px = ax + t * dx;
  const py = ay + t * dy;

  return {
    lat: a.lat + t * (b.lat - a.lat),
    lng: a.lng + t * (b.lng - a.lng),
    t,
    distMeters: Math.hypot(px, py),
  };
}

/**
 * Finds the nearest vertex or border edge of another polygon within zoom-adaptive screen tolerance.
 * Vertices take priority over edge segments so shared corners lock accurately.
 */
export function findPolygonBorderSnapHit(
  lat: number,
  lng: number,
  polygons: SurveyPolygon[],
  options?: {
    zoom?: number;
    excludePolygonId?: string | null;
    vertexRadiusMeters?: number;
    edgeRadiusMeters?: number;
  }
): PolygonBorderSnapHit | null {
  const radii = computeSnapRadiiMeters(lat, options?.zoom ?? 16);
  const vertexRadiusM = options?.vertexRadiusMeters ?? radii.vertexRadiusMeters;
  const edgeRadiusM = options?.edgeRadiusMeters ?? radii.edgeRadiusMeters;
  const excludeId = options?.excludePolygonId ?? null;

  let bestVertex: PolygonBorderSnapHit | null = null;
  let bestEdge: PolygonBorderSnapHit | null = null;

  for (const poly of polygons) {
    if (poly.visible === false || poly.vertices.length < 3) continue;
    if (excludeId && poly.id === excludeId) continue;

    const verts = poly.vertices;
    const n = verts.length;

    for (let i = 0; i < n; i++) {
      const v = verts[i];
      const vDist = geodesicDistanceMeters(lat, lng, v.lat, v.lng);
      if (vDist <= vertexRadiusM && (!bestVertex || vDist < bestVertex.distanceMeters)) {
        bestVertex = {
          lat: v.lat,
          lng: v.lng,
          kind: 'vertex',
          polygonId: poly.id,
          polygonName: poly.name,
          edgeIndex: i,
          t: 0,
          vertexIndex: i,
          distanceMeters: vDist,
        };
      }

      const nextIdx = (i + 1) % n;
      const next = verts[nextIdx];
      const proj = projectPointOnSegmentLocal(lat, lng, v, next);
      if (proj.distMeters <= edgeRadiusM && (!bestEdge || proj.distMeters < bestEdge.distanceMeters)) {
        if (proj.t <= 0.001) {
          bestEdge = {
            lat: v.lat,
            lng: v.lng,
            kind: 'vertex',
            polygonId: poly.id,
            polygonName: poly.name,
            edgeIndex: i,
            t: 0,
            vertexIndex: i,
            distanceMeters: proj.distMeters,
          };
        } else if (proj.t >= 0.999) {
          bestEdge = {
            lat: next.lat,
            lng: next.lng,
            kind: 'vertex',
            polygonId: poly.id,
            polygonName: poly.name,
            edgeIndex: nextIdx,
            t: 0,
            vertexIndex: nextIdx,
            distanceMeters: proj.distMeters,
          };
        } else {
          bestEdge = {
            lat: proj.lat,
            lng: proj.lng,
            kind: 'edge',
            polygonId: poly.id,
            polygonName: poly.name,
            edgeIndex: i,
            t: proj.t,
            distanceMeters: proj.distMeters,
          };
        }
      }
    }
  }

  return bestVertex ?? bestEdge;
}

function findPointOnPolygonBorder(
  pt: PolygonVertex,
  poly: SurveyPolygon,
  maxDistMeters: number
): PolygonBorderSnapHit | null {
  return findPolygonBorderSnapHit(pt.lat, pt.lng, [poly], {
    vertexRadiusMeters: maxDistMeters,
    edgeRadiusMeters: maxDistMeters,
  });
}

function samePoint(a: PolygonVertex, b: PolygonVertex, tolMeters = 0.05): boolean {
  return geodesicDistanceMeters(a.lat, a.lng, b.lat, b.lng) <= tolMeters;
}

function pathLengthMeters(points: PolygonVertex[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += geodesicDistanceMeters(
      points[i - 1].lat,
      points[i - 1].lng,
      points[i].lat,
      points[i].lng
    );
  }
  return total;
}

/**
 * Computes intermediate boundary vertices when two consecutive polygon vertices snap onto
 * the same neighbor polygon's border, following the shorter shared edge arc.
 */
export function traceCommonBorderPath(
  poly: SurveyPolygon,
  fromHit: PolygonBorderSnapHit,
  toHit: PolygonBorderSnapHit
): PolygonVertex[] {
  const verts = poly.vertices;
  const n = verts.length;
  const targetPt: PolygonVertex = { lat: toHit.lat, lng: toHit.lng };
  if (n < 3) return [targetPt];

  const s1 = (fromHit.edgeIndex + fromHit.t) % n;
  const s2 = (toHit.edgeIndex + toHit.t) % n;
  const delta = Math.abs(s2 - s1);
  if (delta < 1e-4 || Math.abs(delta - n) < 1e-4) {
    return [targetPt];
  }

  // Forward perimeter walk (increasing perimeter parameter around ring)
  const forwardInter: PolygonVertex[] = [];
  const fStepDist = (s2 - s1 + n) % n;
  const baseFloor = Math.floor(s1);
  for (let k = 1; k <= n; k++) {
    const vIdx = (baseFloor + k) % n;
    const vStep = (vIdx - s1 + n) % n;
    if (vStep <= 1e-4) continue;
    if (vStep >= fStepDist - 1e-4) break;
    const pt = verts[vIdx];
    if (!samePoint(pt, fromHit) && !samePoint(pt, targetPt)) {
      forwardInter.push({ lat: pt.lat, lng: pt.lng });
    }
  }

  // Backward perimeter walk (decreasing perimeter parameter around ring)
  const backwardInter: PolygonVertex[] = [];
  const bStepDist = (s1 - s2 + n) % n;
  for (let k = 0; k < n; k++) {
    const vIdx = (baseFloor - k + n) % n;
    const vStep = (s1 - vIdx + n) % n;
    if (vStep <= 1e-4) continue;
    if (vStep >= bStepDist - 1e-4) break;
    const pt = verts[vIdx];
    if (!samePoint(pt, fromHit) && !samePoint(pt, targetPt)) {
      backwardInter.push({ lat: pt.lat, lng: pt.lng });
    }
  }

  const forwardArcLen = pathLengthMeters([fromHit, ...forwardInter, targetPt]);
  const backwardArcLen = pathLengthMeters([fromHit, ...backwardInter, targetPt]);

  const chosenInter = forwardArcLen <= backwardArcLen ? forwardInter : backwardInter;
  const chosenArcLen = Math.min(forwardArcLen, backwardArcLen);
  const directChord = geodesicDistanceMeters(fromHit.lat, fromHit.lng, toHit.lat, toHit.lng);

  // Only auto-insert intermediate vertices when genuinely tracing a shared boundary segment
  if (
    chosenInter.length === 0 ||
    chosenInter.length > Math.max(2, Math.floor(n * 0.6)) ||
    chosenArcLen > Math.max(5, directChord * 2.25)
  ) {
    return [targetPt];
  }

  const combined = [...chosenInter, targetPt];
  const deduped: PolygonVertex[] = [];
  for (const pt of combined) {
    const prev = deduped.length > 0 ? deduped[deduped.length - 1] : fromHit;
    if (!samePoint(pt, prev)) {
      deduped.push(pt);
    }
  }
  return deduped.length > 0 ? deduped : [targetPt];
}

/**
 * Snaps a coordinate onto existing polygon vertices/borders and optionally traces intermediate
 * common-border vertices from `prevPoint` along the same neighbor polygon.
 */
export function snapPointToPolygons(
  lat: number,
  lng: number,
  polygons: SurveyPolygon[],
  options?: {
    enabled?: boolean;
    zoom?: number;
    excludePolygonId?: string | null;
    prevPoint?: PolygonVertex | null;
    traceCommonBorder?: boolean;
  }
): PolygonSnapResult {
  if (options?.enabled === false || polygons.length === 0) {
    return {
      lat,
      lng,
      hit: null,
      tracedVertices: [{ lat, lng }],
    };
  }

  const hit = findPolygonBorderSnapHit(lat, lng, polygons, {
    zoom: options?.zoom,
    excludePolygonId: options?.excludePolygonId,
  });

  if (!hit) {
    return {
      lat,
      lng,
      hit: null,
      tracedVertices: [{ lat, lng }],
    };
  }

  let tracedVertices: PolygonVertex[] = [{ lat: hit.lat, lng: hit.lng }];
  if (options?.traceCommonBorder !== false && options?.prevPoint) {
    const targetPoly = polygons.find((p) => p.id === hit.polygonId);
    if (targetPoly) {
      const radii = computeSnapRadiiMeters(lat, options?.zoom ?? 16);
      const prevHit = findPointOnPolygonBorder(
        options.prevPoint,
        targetPoly,
        Math.max(1.2, radii.edgeRadiusMeters * 0.35)
      );
      if (prevHit) {
        tracedVertices = traceCommonBorderPath(targetPoly, prevHit, hit);
      }
    }
  }

  return {
    lat: hit.lat,
    lng: hit.lng,
    hit,
    tracedVertices,
  };
}
