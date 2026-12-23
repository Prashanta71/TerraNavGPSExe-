import * as polygonClippingMod from 'polygon-clipping';
import type { PolygonVertex, SurveyPolygon } from '../types/gis';

type PcPair = polygonClippingMod.Pair;
type PcRing = polygonClippingMod.Ring;
type PcPolygon = polygonClippingMod.Polygon;
type PcMultiPolygon = polygonClippingMod.MultiPolygon;
type PcGeom = PcPolygon | PcMultiPolygon;

const pcApi = (
  polygonClippingMod as unknown as {
    default?: {
      union: (geom: PcGeom, ...geoms: PcGeom[]) => PcMultiPolygon;
      difference: (subjectGeom: PcGeom, ...clipGeoms: PcGeom[]) => PcMultiPolygon;
      intersection: (geom: PcGeom, ...geoms: PcGeom[]) => PcMultiPolygon;
    };
    union?: (geom: PcGeom, ...geoms: PcGeom[]) => PcMultiPolygon;
    difference?: (subjectGeom: PcGeom, ...clipGeoms: PcGeom[]) => PcMultiPolygon;
    intersection?: (geom: PcGeom, ...geoms: PcGeom[]) => PcMultiPolygon;
  }
).default ?? (polygonClippingMod as unknown as {
  union: (geom: PcGeom, ...geoms: PcGeom[]) => PcMultiPolygon;
  difference: (subjectGeom: PcGeom, ...clipGeoms: PcGeom[]) => PcMultiPolygon;
  intersection: (geom: PcGeom, ...geoms: PcGeom[]) => PcMultiPolygon;
});

interface XY {
  x: number;
  y: number;
}

const METERS_PER_DEG_LAT = 111319.49079327358;

function createProjection(originLat: number, originLng: number) {
  const cosLat = Math.max(0.05, Math.cos((originLat * Math.PI) / 180));
  const scaleX = METERS_PER_DEG_LAT * cosLat;
  const scaleY = METERS_PER_DEG_LAT;

  return {
    toXY: (pt: PolygonVertex): XY => ({
      x: (pt.lng - originLng) * scaleX,
      y: (pt.lat - originLat) * scaleY,
    }),
    toLatLng: (pt: XY): PolygonVertex => ({
      lat: originLat + pt.y / scaleY,
      lng: originLng + pt.x / scaleX,
    }),
  };
}

function distXY(a: XY, b: XY): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function signedAreaXY(ring: XY[]): number {
  if (ring.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const p1 = ring[i];
    const p2 = ring[(i + 1) % ring.length];
    area += p1.x * p2.y - p2.x * p1.y;
  }
  return area / 2;
}

function cleanOpenRing(ring: XY[], eps = 1e-4): XY[] {
  const out: XY[] = [];
  for (const pt of ring) {
    const prev = out[out.length - 1];
    if (!prev || distXY(prev, pt) > eps) {
      out.push(pt);
    }
  }
  if (out.length > 1 && distXY(out[0], out[out.length - 1]) <= eps) {
    out.pop();
  }
  return out;
}

function ensureCCW(ring: XY[]): XY[] {
  const cleaned = cleanOpenRing(ring);
  if (cleaned.length < 3) return cleaned;
  return signedAreaXY(cleaned) < 0 ? [...cleaned].reverse() : cleaned;
}

function pointInPolygonXY(pt: XY, ring: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-30) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function closestPointOnSegment(
  p: XY,
  a: XY,
  b: XY
): { point: XY; dist: number; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-16) {
    return { point: a, dist: distXY(p, a), t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const proj = { x: a.x + t * dx, y: a.y + t * dy };
  return { point: proj, dist: distXY(p, proj), t };
}

function minDistToPolygonBoundary(pt: XY, ring: XY[]): number {
  let minD = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const d = closestPointOnSegment(pt, a, b).dist;
    if (d < minD) minD = d;
  }
  return minD;
}

function intersectSegmentsXY(
  a: XY,
  b: XY,
  c: XY,
  d: XY
): { point: XY; t: number; u: number } | null {
  const rX = b.x - a.x;
  const rY = b.y - a.y;
  const sX = d.x - c.x;
  const sY = d.y - c.y;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-10) return null;

  const qpx = c.x - a.x;
  const qpy = c.y - a.y;
  const t = (qpx * sY - qpy * sX) / denom;
  const u = (qpx * rY - qpy * rX) / denom;

  if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) return null;
  const ct = Math.max(0, Math.min(1, t));
  const cu = Math.max(0, Math.min(1, u));
  return {
    point: { x: a.x + ct * rX, y: a.y + ct * rY },
    t: ct,
    u: cu,
  };
}

function extendRayPastBoundary(origin: XY, targetDirFrom: XY, ring: XY[]): XY {
  const dx = origin.x - targetDirFrom.x;
  const dy = origin.y - targetDirFrom.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return origin;
  const ux = dx / len;
  const uy = dy / len;

  // Cast a long ray outward from origin along (ux, uy)
  const farEnd: XY = { x: origin.x + ux * 1_000_000, y: origin.y + uy * 1_000_000 };
  const hitTs: number[] = [];

  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const hit = intersectSegmentsXY(origin, farEnd, a, b);
    if (hit) {
      const distAlong = hit.t * 1_000_000;
      if (distAlong > 1e-3) {
        hitTs.push(distAlong);
      }
    }
  }

  if (hitTs.length === 0) return origin;
  hitTs.sort((x, y) => x - y);
  const firstHit = hitTs[0];
  const secondHit = hitTs.find((v) => v > firstHit + 0.05);
  const overshoot = secondHit ? Math.min(0.5, (secondHit - firstHit) * 0.35) : 0.5;
  const totalDist = firstHit + overshoot;
  return {
    x: origin.x + ux * totalDist,
    y: origin.y + uy * totalDist,
  };
}

function splitRingByChain(ringInput: XY[], chain: XY[]): XY[][] | null {
  const ring = ensureCCW(ringInput);
  if (ring.length < 3 || chain.length < 2) return null;

  const startPt = chain[0];
  const endPt = chain[chain.length - 1];
  if (distXY(startPt, endPt) < 1e-2) return null;

  // Locate startPt and endPt on ring boundary
  interface Insertion {
    tag: 'start' | 'end';
    edgeIdx: number;
    t: number;
    pt: XY;
  }

  const locateOnBoundary = (pt: XY, tag: 'start' | 'end'): Insertion | null => {
    let bestEdge = -1;
    let bestT = 0;
    let bestDist = Infinity;
    let bestProj = pt;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const res = closestPointOnSegment(pt, a, b);
      if (res.dist < bestDist) {
        bestDist = res.dist;
        bestEdge = i;
        bestT = res.t;
        bestProj = res.point;
      }
    }
    if (bestEdge < 0 || bestDist > 0.25) return null;
    return { tag, edgeIdx: bestEdge, t: bestT, pt: bestProj };
  };

  const insStart = locateOnBoundary(startPt, 'start');
  const insEnd = locateOnBoundary(endPt, 'end');
  if (!insStart || !insEnd) return null;

  const insertions: Insertion[] = [insStart, insEnd].sort((a, b) =>
    a.edgeIdx !== b.edgeIdx ? a.edgeIdx - b.edgeIdx : a.t - b.t
  );

  // Build augmented ring with start/end boundary indices
  const augRing: XY[] = [];
  let idxStart = -1;
  let idxEnd = -1;

  for (let i = 0; i < ring.length; i++) {
    const vIdx = augRing.length;
    augRing.push(ring[i]);
    for (const ins of insertions) {
      if (ins.edgeIdx === i) {
        if (ins.t <= 1e-5) {
          if (ins.tag === 'start') idxStart = vIdx;
          else idxEnd = vIdx;
        } else if (ins.t >= 1 - 1e-5) {
          // Will match next vertex (or vertex 0 if last edge)
        } else {
          const last = augRing[augRing.length - 1];
          const pIdx =
            last && distXY(last, ins.pt) < 1e-4 ? augRing.length - 1 : augRing.length;
          if (pIdx === augRing.length) augRing.push(ins.pt);
          if (ins.tag === 'start') idxStart = pIdx;
          else idxEnd = pIdx;
        }
      }
    }
    // Check if an insertion snapped to the end of the previous edge (t >= 1 - 1e-5)
    const prevEdge = (i - 1 + ring.length) % ring.length;
    for (const ins of insertions) {
      if (ins.edgeIdx === prevEdge && ins.t >= 1 - 1e-5) {
        if (ins.tag === 'start') idxStart = vIdx;
        else idxEnd = vIdx;
      }
    }
  }

  if (idxStart < 0 || idxEnd < 0 || idxStart === idxEnd) return null;

  const k = augRing.length;
  const arc1: XY[] = [];
  for (let i = idxStart; ; i = (i + 1) % k) {
    arc1.push(augRing[i]);
    if (i === idxEnd) break;
  }

  const arc2: XY[] = [];
  for (let i = idxEnd; ; i = (i + 1) % k) {
    arc2.push(augRing[i]);
    if (i === idxStart) break;
  }

  const interior = chain.slice(1, -1);
  const poly1 = ensureCCW([...arc1, ...[...interior].reverse()]);
  const poly2 = ensureCCW([...arc2, ...interior]);

  if (
    poly1.length < 3 ||
    poly2.length < 3 ||
    Math.abs(signedAreaXY(poly1)) < 0.25 ||
    Math.abs(signedAreaXY(poly2)) < 0.25
  ) {
    return null;
  }

  return [poly1, poly2];
}

function perpDist(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-12) return distXY(p, a);
  return Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
}

function simplifyClosedRingDP(ring: XY[], maxVertices = 480): XY[] {
  if (ring.length <= maxVertices) return ring;

  const dp = (pts: XY[], eps: number): XY[] => {
    if (pts.length <= 2) return pts;
    let maxD = 0;
    let idx = 0;
    const first = pts[0];
    const last = pts[pts.length - 1];
    for (let i = 1; i < pts.length - 1; i++) {
      const d = perpDist(pts[i], first, last);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > eps) {
      const left = dp(pts.slice(0, idx + 1), eps);
      const right = dp(pts.slice(idx), eps);
      return [...left.slice(0, -1), ...right];
    }
    return [first, last];
  };

  let eps = 0.05;
  let current = ring;
  for (let attempt = 0; attempt < 10 && current.length > maxVertices; attempt++) {
    const mid = Math.floor(current.length / 2);
    const left = dp(current.slice(0, mid + 1), eps);
    const right = dp([...current.slice(mid), current[0]], eps);
    current = cleanOpenRing([...left.slice(0, -1), ...right.slice(0, -1)]);
    eps *= 2;
  }
  return current.length >= 3 ? current : ring.slice(0, maxVertices);
}

export interface CutPolygonResult {
  ok: boolean;
  pieces: PolygonVertex[][];
  reason?: string;
}

/**
 * Splits a survey polygon along an open cutting polyline (2+ points).
 * Handles both straight chords and multi-segment curved polylines, including
 * concave polygons where a cut line enters/exits multiple arms.
 */
export function cutPolygonByPolyline(
  polygonVertices: PolygonVertex[],
  cutLineInput: PolygonVertex[]
): CutPolygonResult {
  if (polygonVertices.length < 3) {
    return { ok: false, pieces: [], reason: 'Target polygon must have at least 3 vertices.' };
  }
  if (cutLineInput.length < 2) {
    return {
      ok: false,
      pieces: [],
      reason: 'Draw at least 2 points across the polygon to cut it.',
    };
  }

  let avgLat = 0;
  let avgLng = 0;
  for (const v of polygonVertices) {
    avgLat += v.lat;
    avgLng += v.lng;
  }
  avgLat /= polygonVertices.length;
  avgLng /= polygonVertices.length;

  const proj = createProjection(avgLat, avgLng);
  const polyXY = ensureCCW(polygonVertices.map(proj.toXY));
  if (polyXY.length < 3 || Math.abs(signedAreaXY(polyXY)) < 0.25) {
    return { ok: false, pieces: [], reason: 'Target polygon area is too small to split.' };
  }

  const cutRawXY: XY[] = [];
  for (const pt of cutLineInput.map(proj.toXY)) {
    const prev = cutRawXY[cutRawXY.length - 1];
    if (!prev || distXY(prev, pt) > 1e-3) {
      cutRawXY.push(pt);
    }
  }
  if (cutRawXY.length < 2) {
    return { ok: false, pieces: [], reason: 'Cut line points are too close together.' };
  }

  // If endpoints were placed strictly inside the polygon, extend rays past the boundary
  const cutXY = [...cutRawXY];
  if (
    pointInPolygonXY(cutXY[0], polyXY) &&
    minDistToPolygonBoundary(cutXY[0], polyXY) > 0.05
  ) {
    cutXY[0] = extendRayPastBoundary(cutXY[0], cutXY[1], polyXY);
  }
  const lastIdx = cutXY.length - 1;
  if (
    pointInPolygonXY(cutXY[lastIdx], polyXY) &&
    minDistToPolygonBoundary(cutXY[lastIdx], polyXY) > 0.05
  ) {
    cutXY[lastIdx] = extendRayPastBoundary(cutXY[lastIdx], cutXY[lastIdx - 1], polyXY);
  }

  // Subdivide each segment of cutXY at all intersections with polyXY
  const subdivided: XY[] = [];
  for (let s = 0; s < cutXY.length - 1; s++) {
    const a = cutXY[s];
    const b = cutXY[s + 1];
    const hits: Array<{ u: number; pt: XY }> = [
      { u: 0, pt: a },
      { u: 1, pt: b },
    ];
    for (let e = 0; e < polyXY.length; e++) {
      const c = polyXY[e];
      const d = polyXY[(e + 1) % polyXY.length];
      const inter = intersectSegmentsXY(a, b, c, d);
      if (inter) {
        hits.push({ u: inter.t, pt: inter.point });
      }
    }
    hits.sort((h1, h2) => h1.u - h2.u);
    for (const h of hits) {
      const prev = subdivided[subdivided.length - 1];
      if (!prev || distXY(prev, h.pt) > 1e-4) {
        subdivided.push(h.pt);
      }
    }
  }

  // Extract maximal contiguous chains inside polyXY
  const chains: XY[][] = [];
  let currentChain: XY[] = [];

  for (let i = 0; i < subdivided.length - 1; i++) {
    const p1 = subdivided[i];
    const p2 = subdivided[i + 1];
    if (distXY(p1, p2) < 1e-4) continue;
    const mid: XY = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    const isInside =
      pointInPolygonXY(mid, polyXY) && minDistToPolygonBoundary(mid, polyXY) > 1e-3;

    if (isInside) {
      if (currentChain.length === 0) {
        currentChain.push(p1, p2);
      } else {
        currentChain.push(p2);
      }
    } else if (currentChain.length >= 2) {
      chains.push(currentChain);
      currentChain = [];
    } else {
      currentChain = [];
    }
  }
  if (currentChain.length >= 2) {
    chains.push(currentChain);
  }

  if (chains.length === 0) {
    return {
      ok: false,
      pieces: [],
      reason: 'Cut line must cross completely from one side of the polygon to another.',
    };
  }

  let currentPieces: XY[][] = [polyXY];
  let didSplit = false;

  for (const chain of chains) {
    const midSegIdx = Math.floor((chain.length - 1) / 2);
    const probe: XY = {
      x: (chain[midSegIdx].x + chain[midSegIdx + 1].x) / 2,
      y: (chain[midSegIdx].y + chain[midSegIdx + 1].y) / 2,
    };

    const nextPieces: XY[][] = [];
    let splitThisChain = false;

    for (const piece of currentPieces) {
      if (!splitThisChain && pointInPolygonXY(probe, piece)) {
        const splitRes = splitRingByChain(piece, chain);
        if (splitRes && splitRes.length === 2) {
          nextPieces.push(splitRes[0], splitRes[1]);
          splitThisChain = true;
          didSplit = true;
          continue;
        }
      }
      nextPieces.push(piece);
    }

    currentPieces = nextPieces;
  }

  if (!didSplit || currentPieces.length < 2) {
    return {
      ok: false,
      pieces: [],
      reason: 'Cut line did not divide the polygon into two valid areas.',
    };
  }

  const piecesLatLng = currentPieces.map((ring) =>
    simplifyClosedRingDP(ring, 480).map(proj.toLatLng)
  );
  return { ok: true, pieces: piecesLatLng };
}

function toClosedPcPolygon(ring: XY[]): PcPolygon {
  const ccw = ensureCCW(ring);
  const pairs: PcPair[] = ccw.map((p) => [p.x, p.y]);
  if (pairs.length > 0) {
    pairs.push([pairs[0][0], pairs[0][1]]);
  }
  return [pairs];
}

function fromPcRing(ring: PcRing): XY[] {
  const pts = ring.map(([x, y]) => ({ x, y }));
  return ensureCCW(pts);
}

function closestPairBetweenRings(
  ringA: XY[],
  ringB: XY[]
): { pA: XY; pB: XY; dist: number } {
  let bestDist = Infinity;
  let bestA = ringA[0];
  let bestB = ringB[0];

  for (const a of ringA) {
    for (let j = 0; j < ringB.length; j++) {
      const b1 = ringB[j];
      const b2 = ringB[(j + 1) % ringB.length];
      const res = closestPointOnSegment(a, b1, b2);
      if (res.dist < bestDist) {
        bestDist = res.dist;
        bestA = a;
        bestB = res.point;
      }
    }
  }

  for (const b of ringB) {
    for (let i = 0; i < ringA.length; i++) {
      const a1 = ringA[i];
      const a2 = ringA[(i + 1) % ringA.length];
      const res = closestPointOnSegment(b, a1, a2);
      if (res.dist < bestDist) {
        bestDist = res.dist;
        bestA = res.point;
        bestB = b;
      }
    }
  }

  return { pA: bestA, pB: bestB, dist: bestDist };
}

function snapCloseBoundariesXY(rings: XY[][], snapToleranceM = 2.5): XY[][] {
  if (rings.length < 2) return rings;
  const snapped = rings.map((r) => [...r]);

  for (let i = 0; i < snapped.length; i++) {
    for (let j = i + 1; j < snapped.length; j++) {
      const target = snapped[i];
      const source = snapped[j];

      // 1. Snap source vertices close to target vertices/edges
      for (let sIdx = 0; sIdx < source.length; sIdx++) {
        const pt = source[sIdx];
        let bestPt: XY | null = null;
        let bestDist = snapToleranceM;

        for (const tv of target) {
          const d = distXY(pt, tv);
          if (d < bestDist) {
            bestDist = d;
            bestPt = tv;
          }
        }
        if (bestPt) {
          source[sIdx] = bestPt;
          continue;
        }

        let insertEdge = -1;
        let insertT = 0;
        for (let e = 0; e < target.length; e++) {
          const res = closestPointOnSegment(pt, target[e], target[(e + 1) % target.length]);
          if (res.dist < bestDist) {
            bestDist = res.dist;
            bestPt = res.point;
            insertEdge = e;
            insertT = res.t;
          }
        }
        if (bestPt && insertEdge >= 0) {
          source[sIdx] = bestPt;
          if (insertT > 1e-4 && insertT < 1 - 1e-4) {
            target.splice(insertEdge + 1, 0, bestPt);
          }
        }
      }
    }
  }

  return snapped.map(ensureCCW);
}

function findInwardAnchor(ring: XY[], boundaryPt: XY, towardPt: XY): XY {
  // Prefer a small nudge inside the ring near boundaryPt; fallback to ring centroid direction
  let cx = 0;
  let cy = 0;
  for (const p of ring) {
    cx += p.x;
    cy += p.y;
  }
  cx /= ring.length;
  cy /= ring.length;

  const dx = cx - boundaryPt.x;
  const dy = cy - boundaryPt.y;
  const len = Math.hypot(dx, dy);
  if (len > 1e-5) {
    for (const step of [0.35, 0.15, 0.05]) {
      const candidate = {
        x: boundaryPt.x + (dx / len) * Math.min(step, len * 0.45),
        y: boundaryPt.y + (dy / len) * Math.min(step, len * 0.45),
      };
      if (pointInPolygonXY(candidate, ring)) return candidate;
    }
  }

  // Try perpendicular/reverse of bridge ray
  const bx = boundaryPt.x - towardPt.x;
  const by = boundaryPt.y - towardPt.y;
  const bLen = Math.hypot(bx, by);
  if (bLen > 1e-5) {
    const candidate = { x: boundaryPt.x + (bx / bLen) * 0.25, y: boundaryPt.y + (by / bLen) * 0.25 };
    if (pointInPolygonXY(candidate, ring)) return candidate;
  }
  return { x: cx, y: cy };
}

function createBridgeQuad(a: XY, b: XY, halfWidthM = 0.08): PcPolygon {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.max(1e-6, Math.hypot(dx, dy));
  const nx = (-dy / len) * halfWidthM;
  const ny = (dx / len) * halfWidthM;
  const quad: XY[] = [
    { x: a.x + nx, y: a.y + ny },
    { x: b.x + nx, y: b.y + ny },
    { x: b.x - nx, y: b.y - ny },
    { x: a.x - nx, y: a.y - ny },
  ];
  return toClosedPcPolygon(quad);
}

export interface JoinPolygonsResult {
  ok: boolean;
  vertices: PolygonVertex[];
  gapMeters?: number;
  snappedOrBridged?: boolean;
  reason?: string;
}

/**
 * Joins 2 or more survey polygons into a single continuous polygon boundary.
 * - Uses exact Martinez-Rueda union when polygons overlap or share boundaries.
 * - Automatically snaps minor digitizing gaps (< 2.5 m) between adjacent edges.
 * - Optionally bridges disconnected polygons across their closest edge gap.
 */
export function joinPolygons(
  polygons: Pick<SurveyPolygon, 'vertices'>[],
  options?: { bridgeIfDisjoint?: boolean; snapToleranceMeters?: number }
): JoinPolygonsResult {
  if (polygons.length < 2) {
    return {
      ok: false,
      vertices: [],
      reason: 'Select at least 2 polygons to join.',
    };
  }

  let avgLat = 0;
  let avgLng = 0;
  let totalCount = 0;
  for (const poly of polygons) {
    for (const v of poly.vertices) {
      avgLat += v.lat;
      avgLng += v.lng;
      totalCount++;
    }
  }
  if (totalCount < 6) {
    return { ok: false, vertices: [], reason: 'Selected polygons are invalid.' };
  }
  avgLat /= totalCount;
  avgLng /= totalCount;

  const proj = createProjection(avgLat, avgLng);
  const rawRingsXY = polygons
    .map((p) => ensureCCW(p.vertices.map(proj.toXY)))
    .filter((r) => r.length >= 3 && Math.abs(signedAreaXY(r)) >= 0.1);

  if (rawRingsXY.length < 2) {
    return {
      ok: false,
      vertices: [],
      reason: 'At least 2 valid polygons are required to join.',
    };
  }

  const runUnion = (rings: XY[][]): PcMultiPolygon => {
    const geoms = rings.map(toClosedPcPolygon);
    return pcApi.union(geoms[0], ...geoms.slice(1));
  };

  let resultMulti = runUnion(rawRingsXY);
  let usedSnapOrBridge = false;

  if (resultMulti.length > 1) {
    const snapTol = options?.snapToleranceMeters ?? 2.5;
    const snappedRings = snapCloseBoundariesXY(rawRingsXY, snapTol);
    const snappedUnion = runUnion(snappedRings);
    if (snappedUnion.length === 1) {
      resultMulti = snappedUnion;
      usedSnapOrBridge = true;
    } else if (snappedUnion.length < resultMulti.length) {
      resultMulti = snappedUnion;
    }
  }

  if (resultMulti.length > 1) {
    // Compute minimum separation across disconnected components
    let minGap = Infinity;
    let bestPair: { idxA: number; idxB: number; pA: XY; pB: XY } | null = null;

    const components = resultMulti.map((p) => fromPcRing(p[0])).filter((r) => r.length >= 3);
    for (let i = 0; i < components.length; i++) {
      for (let j = i + 1; j < components.length; j++) {
        const pair = closestPairBetweenRings(components[i], components[j]);
        if (pair.dist < minGap) {
          minGap = pair.dist;
          bestPair = { idxA: i, idxB: j, pA: pair.pA, pB: pair.pB };
        }
      }
    }

    if (!options?.bridgeIfDisjoint) {
      return {
        ok: false,
        vertices: [],
        gapMeters: Number.isFinite(minGap) ? minGap : undefined,
        reason: `Polygons are separated by ${minGap.toFixed(1)} m. Overlap/touch them or enable "Bridge Gap" to merge.`,
      };
    }

    // Bridge disconnected components iteratively until 1 polygon remains
    usedSnapOrBridge = true;
    let working: PcMultiPolygon = resultMulti;
    let guard = 0;
    while (working.length > 1 && guard < 20) {
      guard++;
      const comps = working.map((p) => fromPcRing(p[0])).filter((r) => r.length >= 3);
      if (comps.length <= 1) break;

      let closest = { i: 0, j: 1, pA: comps[0][0], pB: comps[1][0], dist: Infinity };
      for (let i = 0; i < comps.length; i++) {
        for (let j = i + 1; j < comps.length; j++) {
          const pair = closestPairBetweenRings(comps[i], comps[j]);
          if (pair.dist < closest.dist) {
            closest = { i, j, ...pair };
          }
        }
      }

      const inA = findInwardAnchor(comps[closest.i], closest.pA, closest.pB);
      const inB = findInwardAnchor(comps[closest.j], closest.pB, closest.pA);
      const bridge = createBridgeQuad(inA, inB, 0.12);
      working = pcApi.union(working, bridge);
    }

    if (working.length !== 1 && bestPair) {
      return {
        ok: false,
        vertices: [],
        gapMeters: minGap,
        reason: 'Could not merge disconnected polygons into one ring.',
      };
    }
    resultMulti = working;
  }

  if (resultMulti.length === 0 || resultMulti[0].length === 0) {
    return { ok: false, vertices: [], reason: 'Union produced an empty polygon.' };
  }

  const mergedOuter = simplifyClosedRingDP(fromPcRing(resultMulti[0][0]), 480);
  if (mergedOuter.length < 3) {
    return { ok: false, vertices: [], reason: 'Merged polygon has fewer than 3 vertices.' };
  }

  return {
    ok: true,
    vertices: mergedOuter.map(proj.toLatLng),
    snappedOrBridged: usedSnapOrBridge,
  };
}
