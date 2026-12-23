import type {
  GeoImageOverlay,
  GeorefGcp,
  ImageOverlayBounds,
  PolygonVertex,
} from '../types/gis';
import { geodesicDistanceMeters } from './gisMath';

const EARTH_RADIUS_M = 6378137.0;
const MAX_MERCATOR_LAT = 85.05112878;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export interface MercatorPoint {
  x: number;
  y: number;
}

export function latLngToMercator(lat: number, lng: number): MercatorPoint {
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const x = EARTH_RADIUS_M * lng * DEG_TO_RAD;
  const sinLat = Math.sin(clampedLat * DEG_TO_RAD);
  const y = (EARTH_RADIUS_M / 2) * Math.log((1 + sinLat) / (1 - sinLat));
  return { x, y };
}

export function mercatorToLatLng(x: number, y: number): PolygonVertex {
  const lng = (x / EARTH_RADIUS_M) * RAD_TO_DEG;
  const lat = (2 * Math.atan(Math.exp(y / EARTH_RADIUS_M)) - Math.PI / 2) * RAD_TO_DEG;
  return {
    lat: Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat)),
    lng: Math.max(-180, Math.min(180, lng)),
  };
}

export function boundsFromCorners(
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex]
): ImageOverlayBounds {
  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;
  for (const c of corners) {
    if (c.lat > north) north = c.lat;
    if (c.lat < south) south = c.lat;
    if (c.lng > east) east = c.lng;
    if (c.lng < west) west = c.lng;
  }
  return { north, south, east, west };
}

/**
 * Generates rotated 4 corners (TL, TR, BR, BL) and outer axis-aligned bounds
 * from an unrotated bounding box and clockwise rotation angle in degrees.
 */
export function cornersFromBounds(
  baseBounds: ImageOverlayBounds,
  rotationDeg = 0
): {
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex];
  outerBounds: ImageOverlayBounds;
} {
  const nw = latLngToMercator(baseBounds.north, baseBounds.west);
  const se = latLngToMercator(baseBounds.south, baseBounds.east);
  const cx = (nw.x + se.x) / 2;
  const cy = (nw.y + se.y) / 2;
  const halfW = Math.abs(se.x - nw.x) / 2;
  const halfH = Math.abs(nw.y - se.y) / 2;

  // Clockwise screen rotation corresponds to negative math angle in (+x east, +y north)
  const rad = -rotationDeg * DEG_TO_RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const rotateOffset = (dx: number, dy: number): PolygonVertex => {
    const rx = dx * cos - dy * sin;
    const ry = dx * sin + dy * cos;
    return mercatorToLatLng(cx + rx, cy + ry);
  };

  const corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex] = [
    rotateOffset(-halfW, halfH), // TL
    rotateOffset(halfW, halfH), // TR
    rotateOffset(halfW, -halfH), // BR
    rotateOffset(-halfW, -halfH), // BL
  ];

  return {
    corners,
    outerBounds: Math.abs(rotationDeg) < 0.01 ? baseBounds : boundsFromCorners(corners),
  };
}

/**
 * Rotates and scales an existing overlay relative to its Web Mercator center.
 */
export function transformCornersRelative(
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex],
  scaleFactor: number,
  deltaRotationDeg: number,
  shiftMetersX = 0,
  shiftMetersY = 0
): {
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex];
  outerBounds: ImageOverlayBounds;
} {
  const mercs = corners.map((c) => latLngToMercator(c.lat, c.lng));
  const cx = mercs.reduce((s, p) => s + p.x, 0) / 4;
  const cy = mercs.reduce((s, p) => s + p.y, 0) / 4;
  const rad = -deltaRotationDeg * DEG_TO_RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const nextCorners = mercs.map((p) => {
    const dx = (p.x - cx) * scaleFactor;
    const dy = (p.y - cy) * scaleFactor;
    return mercatorToLatLng(
      cx + shiftMetersX + (dx * cos - dy * sin),
      cy + shiftMetersY + (dx * sin + dy * cos)
    );
  }) as [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex];

  return {
    corners: nextCorners,
    outerBounds: boundsFromCorners(nextCorners),
  };
}

/**
 * Places an image centered at (centerLat, centerLng) preserving its pixel aspect ratio
 * in Web Mercator meters, sized comfortably to the current map view span.
 */
export function solveInitialOverlayPlacement(
  centerLat: number,
  centerLng: number,
  viewLatSpanDeg: number,
  widthPx: number,
  heightPx: number
): {
  bounds: ImageOverlayBounds;
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex];
} {
  const safeSpan = Math.max(0.0005, Math.min(40, viewLatSpanDeg || 0.02));
  const targetNorthLat = Math.min(MAX_MERCATOR_LAT, centerLat + safeSpan * 0.28);
  const targetSouthLat = Math.max(-MAX_MERCATOR_LAT, centerLat - safeSpan * 0.28);

  const mNorth = latLngToMercator(targetNorthLat, centerLng);
  const mSouth = latLngToMercator(targetSouthLat, centerLng);
  const centerM = latLngToMercator(centerLat, centerLng);

  const aspect = widthPx > 0 && heightPx > 0 ? widthPx / heightPx : 1;
  let heightM = Math.max(20, Math.abs(mNorth.y - mSouth.y));
  let widthM = heightM * aspect;

  // Keep extremely wide images within reasonable viewport proportions
  if (aspect > 1.8) {
    widthM = heightM * 1.4;
    heightM = widthM / aspect;
  }

  const halfW = widthM / 2;
  const halfH = heightM / 2;

  const tl = mercatorToLatLng(centerM.x - halfW, centerM.y + halfH);
  const tr = mercatorToLatLng(centerM.x + halfW, centerM.y + halfH);
  const br = mercatorToLatLng(centerM.x + halfW, centerM.y - halfH);
  const bl = mercatorToLatLng(centerM.x - halfW, centerM.y - halfH);
  const corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex] = [tl, tr, br, bl];
  return {
    corners,
    bounds: boundsFromCorners(corners),
  };
}

/**
 * Parses an ESRI World File (.pgw, .jgw, .tfw, .wld) with 6 numeric lines:
 * A (x scale), D (y skew), B (x skew), E (y scale), C (x center UL), F (y center UL).
 * Automatically detects WGS84 degrees vs Web Mercator EPSG:3857 meters.
 */
export function parseWorldFile(
  text: string,
  widthPx: number,
  heightPx: number
): {
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex];
  bounds: ImageOverlayBounds;
  rotationDeg: number;
  crs: 'wgs84' | 'mercator';
} {
  const nums = text
    .trim()
    .split(/\s+/)
    .map((s) => Number(s))
    .filter((n) => Number.isFinite(n));

  if (nums.length < 6) {
    throw new Error('World file must contain 6 numeric lines (A, D, B, E, C, F).');
  }

  const [A, D, B, E, C, F] = nums;
  const isWgs84 = Math.abs(C) <= 180 && Math.abs(F) <= 90 && Math.abs(A) < 1 && Math.abs(E) < 1;

  const pixelToLatLng = (px: number, py: number): PolygonVertex => {
    // Pixel-center convention offset (-0.5)
    const ox = px - 0.5;
    const oy = py - 0.5;
    const x = A * ox + B * oy + C;
    const y = D * ox + E * oy + F;
    if (isWgs84) {
      return {
        lat: Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, y)),
        lng: Math.max(-180, Math.min(180, x)),
      };
    }
    return mercatorToLatLng(x, y);
  };

  const corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex] = [
    pixelToLatLng(0, 0),
    pixelToLatLng(widthPx, 0),
    pixelToLatLng(widthPx, heightPx),
    pixelToLatLng(0, heightPx),
  ];

  const mTL = latLngToMercator(corners[0].lat, corners[0].lng);
  const mTR = latLngToMercator(corners[1].lat, corners[1].lng);
  const rotationDeg = -Math.atan2(mTR.y - mTL.y, mTR.x - mTL.x) * RAD_TO_DEG;

  return {
    corners,
    bounds: boundsFromCorners(corners),
    rotationDeg: Math.round(rotationDeg * 100) / 100,
    crs: isWgs84 ? 'wgs84' : 'mercator',
  };
}

function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivotRow][col])) {
        pivotRow = r;
      }
    }
    if (Math.abs(M[pivotRow][col]) < 1e-12) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let c = col; c <= n; c++) {
      M[col][c] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  return M.map((row) => row[n]);
}

function solveSimilarity2Points(
  p1: { px: number; py: number; mx: number; my: number },
  p2: { px: number; py: number; mx: number; my: number }
): { cx: number[]; cy: number[] } | null {
  const du = p2.px - p1.px;
  const dv = p2.py - p1.py;
  const dx = p2.mx - p1.mx;
  const dy = p2.my - p1.my;

  const imgLenSq = du * du + dv * dv;
  if (imgLenSq < 1e-6) return null;

  // Image py points downward while Mercator my points upward.
  // A clockwise rotation in image space corresponds to similarity with reflection of v axis:
  // mx = c0 + a*px - b*py
  // my = d0 - b*px - a*py
  // Wait: let's solve directly via flipped image y (qy = -py, +y up):
  const dq = -dv;
  const lenSq = du * du + dq * dq;
  const cosScale = (du * dx + dq * dy) / lenSq;
  const sinScale = (du * dy - dq * dx) / lenSq;

  // mx = c0 + cosScale*px + sinScale*py  (since qy = -py => cos*px - sin*qy = cos*px + sin*py)
  // my = d0 + sinScale*px - cosScale*py  (since sin*px + cos*qy = sin*px - cos*py)
  const a1 = cosScale;
  const a2 = sinScale;
  const a0 = p1.mx - (a1 * p1.px + a2 * p1.py);

  const b1 = sinScale;
  const b2 = -cosScale;
  const b0 = p1.my - (b1 * p1.px + b2 * p1.py);

  return { cx: [a0, a1, a2], cy: [b0, b1, b2] };
}

export interface GcpSolveResult {
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex];
  bounds: ImageOverlayBounds;
  rotationDeg: number;
  rmsErrorMeters: number;
  pointResiduals: Record<string, number>;
}

/**
 * Solves georeferencing transform from Ground Control Points in Web Mercator (EPSG:3857):
 * - 1 GCP: translates current overlay footprint so GCP aligns exactly.
 * - 2 GCPs: exact 2D similarity (scale + rotation + translation).
 * - 3+ GCPs: least-squares 6-parameter affine fit with similarity fallback if points are collinear.
 */
export function solveOverlayFromGcps(
  overlay: Pick<GeoImageOverlay, 'width' | 'height' | 'corners'>,
  gcps: GeorefGcp[]
): GcpSolveResult {
  const valid = gcps.filter(
    (g): g is GeorefGcp & { lat: number; lng: number } =>
      g.lat !== null &&
      g.lng !== null &&
      Number.isFinite(g.lat) &&
      Number.isFinite(g.lng) &&
      Number.isFinite(g.imageX) &&
      Number.isFinite(g.imageY)
  );

  if (valid.length === 0) {
    throw new Error('Add at least 1 Ground Control Point with both an image point and a map point.');
  }

  const W = Math.max(1, overlay.width);
  const H = Math.max(1, overlay.height);

  if (valid.length === 1) {
    const g = valid[0];
    // Bilinear estimate on current corners at (u, v)
    const u = g.imageX;
    const v = g.imageY;
    const cM = overlay.corners.map((c) => latLngToMercator(c.lat, c.lng));
    const curX =
      (1 - u) * (1 - v) * cM[0].x +
      u * (1 - v) * cM[1].x +
      u * v * cM[2].x +
      (1 - u) * v * cM[3].x;
    const curY =
      (1 - u) * (1 - v) * cM[0].y +
      u * (1 - v) * cM[1].y +
      u * v * cM[2].y +
      (1 - u) * v * cM[3].y;

    const targetM = latLngToMercator(g.lat, g.lng);
    const dx = targetM.x - curX;
    const dy = targetM.y - curY;
    const nextCorners = cM.map((p) => mercatorToLatLng(p.x + dx, p.y + dy)) as [
      PolygonVertex,
      PolygonVertex,
      PolygonVertex,
      PolygonVertex,
    ];
    const mTL = latLngToMercator(nextCorners[0].lat, nextCorners[0].lng);
    const mTR = latLngToMercator(nextCorners[1].lat, nextCorners[1].lng);
    const rotationDeg = -Math.atan2(mTR.y - mTL.y, mTR.x - mTL.x) * RAD_TO_DEG;

    return {
      corners: nextCorners,
      bounds: boundsFromCorners(nextCorners),
      rotationDeg: Math.round(rotationDeg * 100) / 100,
      rmsErrorMeters: 0,
      pointResiduals: { [g.id]: 0 },
    };
  }

  const samples = valid.map((g) => {
    const m = latLngToMercator(g.lat, g.lng);
    return {
      id: g.id,
      lat: g.lat,
      lng: g.lng,
      px: g.imageX * W,
      py: g.imageY * H,
      mx: m.x,
      my: m.y,
    };
  });

  let coeffs: { cx: number[]; cy: number[] } | null = null;

  if (samples.length >= 3) {
    // Normal equations X^T X c = X^T y for [1, px, py]
    const xtx = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    const xtxY = [0, 0, 0];
    const xtyX = [0, 0, 0];

    for (const s of samples) {
      const row = [1, s.px, s.py];
      for (let i = 0; i < 3; i++) {
        xtxY[i] += row[i] * s.my;
        xtyX[i] += row[i] * s.mx;
        for (let j = 0; j < 3; j++) {
          xtx[i][j] += row[i] * row[j];
        }
      }
    }

    const cx = solveLinearSystem(xtx, xtyX);
    const cy = solveLinearSystem(xtx, xtxY);
    if (cx && cy) {
      const det = cx[1] * cy[2] - cx[2] * cy[1];
      if (Math.abs(det) > 1e-6) {
        coeffs = { cx, cy };
      }
    }
  }

  if (!coeffs) {
    // Pick farthest two points for robust similarity transform
    let bestA = samples[0];
    let bestB = samples[1];
    let bestDist = -1;
    for (let i = 0; i < samples.length; i++) {
      for (let j = i + 1; j < samples.length; j++) {
        const d = Math.hypot(samples[j].px - samples[i].px, samples[j].py - samples[i].py);
        if (d > bestDist) {
          bestDist = d;
          bestA = samples[i];
          bestB = samples[j];
        }
      }
    }
    coeffs = solveSimilarity2Points(bestA, bestB);
  }

  if (!coeffs) {
    throw new Error('Control points are too close together in the image. Spread GCPs farther apart.');
  }

  const { cx, cy } = coeffs;
  const mapPixel = (px: number, py: number): PolygonVertex => {
    const mx = cx[0] + cx[1] * px + cx[2] * py;
    const my = cy[0] + cy[1] * px + cy[2] * py;
    return mercatorToLatLng(mx, my);
  };

  const corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex] = [
    mapPixel(0, 0),
    mapPixel(W, 0),
    mapPixel(W, H),
    mapPixel(0, H),
  ];

  // Calculate per-GCP residual & RMS error in geodesic meters
  const pointResiduals: Record<string, number> = {};
  let sumSq = 0;
  for (const s of samples) {
    const pred = mapPixel(s.px, s.py);
    const err = geodesicDistanceMeters(s.lat, s.lng, pred.lat, pred.lng);
    pointResiduals[s.id] = err;
    sumSq += err * err;
  }

  const rmsErrorMeters = Math.sqrt(sumSq / samples.length);
  const mTL = latLngToMercator(corners[0].lat, corners[0].lng);
  const mTR = latLngToMercator(corners[1].lat, corners[1].lng);
  const rotationDeg = -Math.atan2(mTR.y - mTL.y, mTR.x - mTL.x) * RAD_TO_DEG;

  return {
    corners,
    bounds: boundsFromCorners(corners),
    rotationDeg: Math.round(rotationDeg * 100) / 100,
    rmsErrorMeters,
    pointResiduals,
  };
}

export function cornersAreAxisAligned(
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex],
  bounds: ImageOverlayBounds
): boolean {
  const tolLat = Math.max(1e-7, (bounds.north - bounds.south) * 0.002);
  const tolLng = Math.max(1e-7, (bounds.east - bounds.west) * 0.002);
  const [tl, tr, br, bl] = corners;
  return (
    Math.abs(tl.lat - bounds.north) <= tolLat &&
    Math.abs(tr.lat - bounds.north) <= tolLat &&
    Math.abs(br.lat - bounds.south) <= tolLat &&
    Math.abs(bl.lat - bounds.south) <= tolLat &&
    Math.abs(tl.lng - bounds.west) <= tolLng &&
    Math.abs(bl.lng - bounds.west) <= tolLng &&
    Math.abs(tr.lng - bounds.east) <= tolLng &&
    Math.abs(br.lng - bounds.east) <= tolLng
  );
}

export function boundsFromVertices(vertices: PolygonVertex[]): ImageOverlayBounds {
  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;
  for (const v of vertices) {
    if (!Number.isFinite(v.lat) || !Number.isFinite(v.lng)) continue;
    if (v.lat > north) north = v.lat;
    if (v.lat < south) south = v.lat;
    if (v.lng > east) east = v.lng;
    if (v.lng < west) west = v.lng;
  }
  return { north, south, east, west };
}

function pointInRing2D(
  px: number,
  py: number,
  ring: Array<{ x: number; y: number }>
): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-18) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function segmentsIntersect2D(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
  d: { x: number; y: number }
): boolean {
  const ccw = (p1: { x: number; y: number }, p2: { x: number; y: number }, p3: { x: number; y: number }) =>
    (p3.y - p1.y) * (p2.x - p1.x) > (p2.y - p1.y) * (p3.x - p1.x);
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
}

export function doPolygonAndOverlayOverlap(
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex],
  polyVertices: PolygonVertex[]
): boolean {
  if (polyVertices.length < 3) return false;
  const ovBounds = boundsFromCorners(corners);
  const polyBounds = boundsFromVertices(polyVertices);
  if (
    polyBounds.north <= ovBounds.south ||
    polyBounds.south >= ovBounds.north ||
    polyBounds.east <= ovBounds.west ||
    polyBounds.west >= ovBounds.east
  ) {
    return false;
  }

  const quad = corners.map((c) => latLngToMercator(c.lat, c.lng));
  const poly = polyVertices.map((v) => latLngToMercator(v.lat, v.lng));

  for (const p of poly) {
    if (pointInRing2D(p.x, p.y, quad)) return true;
  }
  for (const q of quad) {
    if (pointInRing2D(q.x, q.y, poly)) return true;
  }
  for (let i = 0; i < quad.length; i++) {
    const qa = quad[i];
    const qb = quad[(i + 1) % quad.length];
    for (let j = 0; j < poly.length; j++) {
      const pa = poly[j];
      const pb = poly[(j + 1) % poly.length];
      if (segmentsIntersect2D(qa, qb, pa, pb)) return true;
    }
  }
  return false;
}

/**
 * Projects geographic polygon vertices into normalized image-space (u, v) in [0..1]
 * using the overlay's affine corners [TL, TR, BR, BL] for live preview rendering.
 */
export function projectPolygonToOverlayUV(
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex],
  polyVertices: PolygonVertex[]
): Array<{ u: number; v: number }> {
  if (polyVertices.length < 3) return [];
  const mTL = latLngToMercator(corners[0].lat, corners[0].lng);
  const mTR = latLngToMercator(corners[1].lat, corners[1].lng);
  const mBL = latLngToMercator(corners[3].lat, corners[3].lng);

  const ux = mTR.x - mTL.x;
  const uy = mTR.y - mTL.y;
  const vx = mBL.x - mTL.x;
  const vy = mBL.y - mTL.y;
  const det = ux * vy - uy * vx;
  if (Math.abs(det) < 1e-9) return [];

  return polyVertices.map((pt) => {
    const m = latLngToMercator(pt.lat, pt.lng);
    const dx = m.x - mTL.x;
    const dy = m.y - mTL.y;
    const u = (dx * vy - dy * vx) / det;
    const v = (ux * dy - uy * dx) / det;
    return { u, v };
  });
}

export function computeClippedOverlayBounds(
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex],
  clipMask?: { vertices: PolygonVertex[]; cropToPolygon: boolean } | null
): ImageOverlayBounds {
  const rawBounds = boundsFromCorners(corners);
  if (!clipMask || clipMask.vertices.length < 3) {
    return rawBounds;
  }
  if (!doPolygonAndOverlayOverlap(corners, clipMask.vertices)) {
    throw new Error(
      'Selected polygon does not overlap this raster image. Align the raster overlay over the polygon first.'
    );
  }
  if (!clipMask.cropToPolygon) {
    return rawBounds;
  }
  const polyBounds = boundsFromVertices(clipMask.vertices);
  const north = Math.min(rawBounds.north, polyBounds.north);
  const south = Math.max(rawBounds.south, polyBounds.south);
  const east = Math.min(rawBounds.east, polyBounds.east);
  const west = Math.max(rawBounds.west, polyBounds.west);
  if (north <= south || east <= west) {
    throw new Error('Clipped intersection bounds are empty.');
  }
  return { north, south, east, west };
}

export function buildWorldFileText(
  bounds: ImageOverlayBounds,
  widthPx: number,
  heightPx: number
): string {
  const mNW = latLngToMercator(bounds.north, bounds.west);
  const mSE = latLngToMercator(bounds.south, bounds.east);
  const pxW = Math.max(1, widthPx);
  const pxH = Math.max(1, heightPx);
  const pixelX = (mSE.x - mNW.x) / pxW;
  const pixelY = -(mNW.y - mSE.y) / pxH;
  const ulCenterX = mNW.x + pixelX * 0.5;
  const ulCenterY = mNW.y + pixelY * 0.5;
  return [
    pixelX.toFixed(10),
    '0.0000000000',
    '0.0000000000',
    pixelY.toFixed(10),
    ulCenterX.toFixed(6),
    ulCenterY.toFixed(6),
  ].join('\n');
}

/**
 * Renders a rotated/affine-transformed and optionally polygon-clipped image onto a transparent
 * axis-aligned Web Mercator PNG matching `outerBounds` so both Google Maps GroundOverlay and
 * Leaflet L.imageOverlay align pixel-for-pixel.
 * Returns null when the overlay is already axis-aligned and unclipped (no warp needed).
 */
export async function renderWarpedOverlayBlob(
  sourceBlob: Blob,
  widthPx: number,
  heightPx: number,
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex],
  outerBounds: ImageOverlayBounds,
  clipMask?: { vertices: PolygonVertex[]; cropToPolygon?: boolean } | null
): Promise<Blob | null> {
  const hasClip = Boolean(clipMask && clipMask.vertices.length >= 3);
  if (!hasClip && cornersAreAxisAligned(corners, outerBounds)) {
    return null;
  }

  const mNW = latLngToMercator(outerBounds.north, outerBounds.west);
  const mSE = latLngToMercator(outerBounds.south, outerBounds.east);
  const spanX = Math.max(1e-3, mSE.x - mNW.x);
  const spanY = Math.max(1e-3, mNW.y - mSE.y);

  // Preserve crisp native source pixel density inside cropped bounds
  const fullBounds = boundsFromCorners(corners);
  const mFullNW = latLngToMercator(fullBounds.north, fullBounds.west);
  const mFullSE = latLngToMercator(fullBounds.south, fullBounds.east);
  const fullSpanX = Math.max(1e-3, mFullSE.x - mFullNW.x);
  const fullSpanY = Math.max(1e-3, mFullNW.y - mFullSE.y);
  const estNativeW = Math.round((spanX / fullSpanX) * Math.max(1, widthPx));
  const estNativeH = Math.round((spanY / fullSpanY) * Math.max(1, heightPx));

  const MAX_DIM = 2048;
  const aspect = spanX / spanY;
  const targetMajor = Math.min(MAX_DIM, Math.max(320, Math.round(Math.max(estNativeW, estNativeH) * 1.15)));
  let canvasW: number;
  let canvasH: number;
  if (aspect >= 1) {
    canvasW = targetMajor;
    canvasH = Math.max(64, Math.round(canvasW / aspect));
  } else {
    canvasH = targetMajor;
    canvasW = Math.max(64, Math.round(canvasH * aspect));
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const cornerCanvas = corners.map((c) => {
    const m = latLngToMercator(c.lat, c.lng);
    return {
      x: ((m.x - mNW.x) / spanX) * canvasW,
      y: ((mNW.y - m.y) / spanY) * canvasH,
    };
  });

  const [cTL, cTR, , cBL] = cornerCanvas;
  const a = (cTR.x - cTL.x) / Math.max(1, widthPx);
  const b = (cTR.y - cTL.y) / Math.max(1, widthPx);
  const c = (cBL.x - cTL.x) / Math.max(1, heightPx);
  const d = (cBL.y - cTL.y) / Math.max(1, heightPx);
  const e = cTL.x;
  const f = cTL.y;

  const imgUrl = URL.createObjectURL(sourceBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode overlay image for processing.'));
      el.src = imgUrl;
    });

    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.save();

    if (clipMask && clipMask.vertices.length >= 3) {
      ctx.beginPath();
      clipMask.vertices.forEach((v, idx) => {
        const m = latLngToMercator(v.lat, v.lng);
        const px = ((m.x - mNW.x) / spanX) * canvasW;
        const py = ((mNW.y - m.y) / spanY) * canvasH;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.clip();
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(a, b, c, d, e, f);
    ctx.drawImage(img, 0, 0, widthPx, heightPx);
    ctx.restore();

    return await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    });
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

export async function clipRasterToStandaloneBlob(
  sourceBlob: Blob,
  widthPx: number,
  heightPx: number,
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex],
  polyVertices: PolygonVertex[],
  cropToPolygon = true
): Promise<{
  blob: Blob;
  bounds: ImageOverlayBounds;
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex];
  width: number;
  height: number;
  worldFileText: string;
}> {
  const outerBounds = computeClippedOverlayBounds(corners, {
    vertices: polyVertices,
    cropToPolygon,
  });
  const blob = await renderWarpedOverlayBlob(
    sourceBlob,
    widthPx,
    heightPx,
    corners,
    outerBounds,
    { vertices: polyVertices, cropToPolygon }
  );
  if (!blob) {
    throw new Error('Could not generate clipped raster PNG.');
  }
  const dims = await readImageDimensions(blob);
  const aligned = cornersFromBounds(outerBounds, 0);
  return {
    blob,
    bounds: aligned.outerBounds,
    corners: aligned.corners,
    width: dims.width,
    height: dims.height,
    worldFileText: buildWorldFileText(aligned.outerBounds, dims.width, dims.height),
  };
}

export async function readImageDimensions(
  blob: Blob
): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () =>
        resolve({
          width: img.naturalWidth || img.width || 512,
          height: img.naturalHeight || img.height || 512,
        });
      img.onerror = () => reject(new Error('Could not read image file dimensions.'));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
