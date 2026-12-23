import type {
  ColorRampId,
  ContourIntervalMode,
  ContourStyleMode,
  CustomAttributeField,
  ImageOverlayBounds,
  PolygonVertex,
  SpatialAnalysisStats,
  SpatialClipMode,
  SpatialContourLine,
  SpatialInterpolationMethod,
  SpatialLayerTarget,
  SpatialRasterOverlay,
  SurveyAttributesMap,
  SurveyPolygon,
  SurveyTrack,
  VariogramModelType,
  Waypoint,
} from '../types/gis';
import { generateDocId } from './gisMath';

export interface SpatialNumericFieldOption {
  id: string;
  label: string;
  unitLabel: string;
  validCount: number;
}

export interface SpatialSamplePoint {
  lat: number;
  lng: number;
  x: number;
  y: number;
  value: number;
  label: string;
}

export interface SpatialAnalysisConfig {
  layer: SpatialLayerTarget;
  fieldId: string;
  method: SpatialInterpolationMethod;
  gridCols: number;
  paddingRatio: number; // e.g., 0.14
  clipMode?: SpatialClipMode;
  clipPolygonId: string | null;
  clipPolygonIds?: string[];
  filterSamplesToMask?: boolean;
  // IDW / Kriging neighbor params
  idwPower: number;
  maxNeighbors: number;
  // Kriging variogram params
  variogramModel: VariogramModelType;
  autoFitVariogram: boolean;
  nugget: number;
  sill: number;
  rangeMeters: number;
  showUncertainty: boolean;
  // KDE params
  kdeBandwidthMeters: number; // 0 => Silverman/Scott auto heuristic
  // Rendering
  colorRamp: ColorRampId;
  reverseColorRamp?: boolean;
  showRaster?: boolean;
  opacity: number;
  showContours: boolean;
  showContourLabels?: boolean;
  contourStyle?: ContourStyleMode;
  contourMode?: ContourIntervalMode;
  contourIntervalStep?: number;
  contourBaseValue?: number;
  contourIntervals: number;
  title?: string;
}

export const COLOR_RAMPS: Array<{
  id: ColorRampId;
  label: string;
  stops: Array<[number, number, number]>;
}> = [
  {
    id: 'viridis',
    label: 'Viridis',
    stops: [
      [68, 1, 84],
      [59, 82, 139],
      [33, 145, 140],
      [94, 201, 98],
      [253, 231, 37],
    ],
  },
  {
    id: 'terrain',
    label: 'Elevation / Terrain',
    stops: [
      [28, 114, 73],
      [111, 179, 82],
      [230, 217, 122],
      [194, 125, 68],
      [245, 240, 236],
    ],
  },
  {
    id: 'thermal',
    label: 'Thermal (Inferno)',
    stops: [
      [20, 11, 52],
      [132, 32, 107],
      [229, 92, 48],
      [246, 215, 70],
      [252, 255, 164],
    ],
  },
  {
    id: 'spectral',
    label: 'Spectral (Blue-Red)',
    stops: [
      [43, 131, 186],
      [171, 221, 164],
      [255, 255, 191],
      [253, 174, 97],
      [215, 25, 28],
    ],
  },
  {
    id: 'ocean',
    label: 'Oceanic Cyan',
    stops: [
      [8, 29, 88],
      [34, 94, 168],
      [29, 145, 192],
      [127, 205, 187],
      [237, 248, 177],
    ],
  },
];

export function getColorRampStops(
  rampId: ColorRampId,
  reversed = false
): Array<[number, number, number]> {
  const ramp = COLOR_RAMPS.find((r) => r.id === rampId) ?? COLOR_RAMPS[0];
  return reversed ? [...ramp.stops].reverse() : ramp.stops;
}

export function sampleColorRamp(
  rampId: ColorRampId,
  tRaw: number,
  reversed = false
): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, tRaw));
  const t = reversed ? 1 - clamped : clamped;
  const stops = getColorRampStops(rampId, false);
  if (t <= 0) return stops[0];
  if (t >= 1) return stops[stops.length - 1];
  const scaled = t * (stops.length - 1);
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const a = stops[idx];
  const b = stops[Math.min(stops.length - 1, idx + 1)];
  return [
    Math.round(a[0] + (b[0] - a[0]) * frac),
    Math.round(a[1] + (b[1] - a[1]) * frac),
    Math.round(a[2] + (b[2] - a[2]) * frac),
  ];
}

export function getColorRampCssGradient(rampId: ColorRampId, reversed = false): string {
  const stopsList = getColorRampStops(rampId, reversed);
  const stops = stopsList.map(
    ([r, g, b], i) => `rgb(${r}, ${g}, ${b}) ${Math.round((i / (stopsList.length - 1)) * 100)}%`
  );
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

function parseNumericAttr(attrs: SurveyAttributesMap | undefined, key: string): number | null {
  if (!attrs || !(key in attrs)) return null;
  const raw = attrs[key];
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function discoverNumericFields(
  layer: SpatialLayerTarget,
  waypoints: Waypoint[],
  tracks: SurveyTrack[],
  polygons: SurveyPolygon[],
  schemaFields: CustomAttributeField[] = []
): SpatialNumericFieldOption[] {
  const options: SpatialNumericFieldOption[] = [];
  const customKeys = new Set<string>();
  for (const f of schemaFields) {
    customKeys.add(f.key);
  }

  const collectCustomAttrCounts = (records: Array<{ attributes?: SurveyAttributesMap }>) => {
    const counts = new Map<string, number>();
    for (const key of customKeys) counts.set(key, 0);
    for (const rec of records) {
      if (!rec.attributes) continue;
      for (const key of Object.keys(rec.attributes)) {
        if (parseNumericAttr(rec.attributes, key) !== null) {
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
    }
    return counts;
  };

  if (layer === 'waypoint') {
    const elevCount = waypoints.filter((w) => w.elevation !== null && Number.isFinite(w.elevation)).length;
    const tempCount = waypoints.filter(
      (w) =>
        w.temperatureC !== null &&
        w.temperatureC !== undefined &&
        Number.isFinite(w.temperatureC)
    ).length;
    const accCount = waypoints.filter((w) => w.accuracy !== null && Number.isFinite(w.accuracy)).length;
    options.push({ id: '__elevation', label: 'MSL / Elevation', unitLabel: 'm', validCount: elevCount });
    options.push({ id: '__temperature', label: 'Temperature', unitLabel: '°C', validCount: tempCount });
    options.push({ id: '__accuracy', label: 'GPS Accuracy', unitLabel: 'm', validCount: accCount });
    options.push({ id: '__density', label: 'Point Presence (KDE / Count)', unitLabel: 'pts', validCount: waypoints.length });

    const attrCounts = collectCustomAttrCounts(waypoints);
    for (const [key, count] of attrCounts.entries()) {
      if (count > 0) {
        options.push({ id: `attr:${key}`, label: key, unitLabel: '', validCount: count });
      }
    }
  } else if (layer === 'polygon') {
    options.push({ id: '__area_sqm', label: 'Polygon Area', unitLabel: 'm²', validCount: polygons.length });
    options.push({ id: '__area_ha', label: 'Polygon Area', unitLabel: 'ha', validCount: polygons.length });
    options.push({ id: '__perimeter', label: 'Perimeter', unitLabel: 'm', validCount: polygons.length });

    const attrCounts = collectCustomAttrCounts(polygons);
    for (const [key, count] of attrCounts.entries()) {
      if (count > 0) {
        options.push({ id: `attr:${key}`, label: key, unitLabel: '', validCount: count });
      }
    }
  } else {
    const trackPtElevCount = tracks.reduce(
      (sum, t) => sum + t.points.filter((pt) => pt.ele !== null && Number.isFinite(pt.ele)).length,
      0
    );
    options.push({ id: '__track_ele', label: 'Trace Point Elevation', unitLabel: 'm', validCount: trackPtElevCount });
    options.push({ id: '__distance', label: 'Track Distance', unitLabel: 'm', validCount: tracks.length });
    options.push({ id: '__duration', label: 'Track Duration', unitLabel: 's', validCount: tracks.length });

    const attrCounts = collectCustomAttrCounts(tracks);
    for (const [key, count] of attrCounts.entries()) {
      if (count > 0) {
        options.push({ id: `attr:${key}`, label: key, unitLabel: '', validCount: count });
      }
    }
  }

  return options;
}

// Local metric tangent plane projection centered on survey centroid
function createLocalProjection(originLat: number, originLng: number) {
  const latRad = (originLat * Math.PI) / 180;
  const metersPerDegLat = 111132.92 - 559.82 * Math.cos(2 * latRad);
  const metersPerDegLng = Math.max(1000, 111412.84 * Math.cos(latRad) - 93.5 * Math.cos(3 * latRad));

  return {
    toXY: (lat: number, lng: number) => ({
      x: (lng - originLng) * metersPerDegLng,
      y: (lat - originLat) * metersPerDegLat,
    }),
    toLatLng: (x: number, y: number): PolygonVertex => ({
      lat: originLat + y / metersPerDegLat,
      lng: originLng + x / metersPerDegLng,
    }),
  };
}

export function extractRawSamples(
  layer: SpatialLayerTarget,
  fieldId: string,
  waypoints: Waypoint[],
  tracks: SurveyTrack[],
  polygons: SurveyPolygon[]
): Array<{ lat: number; lng: number; value: number; label: string }> {
  const raw: Array<{ lat: number; lng: number; value: number; label: string }> = [];

  if (layer === 'waypoint') {
    for (const wp of waypoints) {
      let val: number | null = null;
      if (fieldId === '__elevation') val = wp.elevation;
      else if (fieldId === '__temperature') val = wp.temperatureC ?? null;
      else if (fieldId === '__accuracy') val = wp.accuracy;
      else if (fieldId === '__density') val = 1;
      else if (fieldId.startsWith('attr:')) val = parseNumericAttr(wp.attributes, fieldId.slice(5));

      if (val !== null && Number.isFinite(val)) {
        raw.push({ lat: wp.latitude, lng: wp.longitude, value: val, label: wp.code || wp.name });
      }
    }
  } else if (layer === 'polygon') {
    for (const poly of polygons) {
      if (poly.vertices.length < 3) continue;
      const lat = poly.vertices.reduce((s, v) => s + v.lat, 0) / poly.vertices.length;
      const lng = poly.vertices.reduce((s, v) => s + v.lng, 0) / poly.vertices.length;
      let val: number | null = null;
      if (fieldId === '__area_sqm') val = poly.areaSqMeters;
      else if (fieldId === '__area_ha') val = poly.areaSqMeters / 10000;
      else if (fieldId === '__perimeter') val = poly.perimeterMeters;
      else if (fieldId.startsWith('attr:')) val = parseNumericAttr(poly.attributes, fieldId.slice(5));

      if (val !== null && Number.isFinite(val)) {
        raw.push({ lat, lng, value: val, label: poly.name });
      }
    }
  } else {
    for (const trk of tracks) {
      if (trk.points.length === 0) continue;
      if (fieldId === '__track_ele') {
        trk.points.forEach((pt, idx) => {
          if (pt.ele !== null && Number.isFinite(pt.ele)) {
            raw.push({ lat: pt.lat, lng: pt.lng, value: pt.ele, label: `${trk.name} #${idx + 1}` });
          }
        });
      } else {
        const mid = trk.points[Math.floor(trk.points.length / 2)];
        let val: number | null = null;
        if (fieldId === '__distance') val = trk.distanceMeters;
        else if (fieldId === '__duration') val = trk.durationSeconds;
        else if (fieldId.startsWith('attr:')) val = parseNumericAttr(trk.attributes, fieldId.slice(5));

        if (val !== null && Number.isFinite(val)) {
          raw.push({ lat: mid.lat, lng: mid.lng, value: val, label: trk.name });
        }
      }
    }
  }

  return raw;
}

export function pointInRing(lat: number, lng: number, ring: PolygonVertex[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].lng;
    const yi = ring[i].lat;
    const xj = ring[j].lng;
    const yj = ring[j].lat;
    const intersect =
      yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-18) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInAnyRing(lat: number, lng: number, rings: PolygonVertex[][]): boolean {
  for (const ring of rings) {
    if (ring.length >= 3 && pointInRing(lat, lng, ring)) {
      return true;
    }
  }
  return false;
}

export function computeConvexHullVertices(points: PolygonVertex[]): PolygonVertex[] {
  if (points.length < 3) return points;
  const originLat = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const originLng = points.reduce((s, p) => s + p.lng, 0) / points.length;
  const proj = createLocalProjection(originLat, originLng);

  const pts = points.map((p) => {
    const xy = proj.toXY(p.lat, p.lng);
    return { x: xy.x, y: xy.y, lat: p.lat, lng: p.lng };
  });
  pts.sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));

  const unique: typeof pts = [];
  for (const p of pts) {
    const prev = unique[unique.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.05) {
      unique.push(p);
    }
  }
  if (unique.length < 3) return points;

  const cross = (o: (typeof pts)[number], a: (typeof pts)[number], b: (typeof pts)[number]) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: typeof pts = [];
  for (const p of unique) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: typeof pts = [];
  for (let i = unique.length - 1; i >= 0; i--) {
    const p = unique[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return [...lower, ...upper].map((p) => ({ lat: p.lat, lng: p.lng }));
}

export function resolveMaskRings(
  clipMode: SpatialClipMode,
  clipPolygonId: string | null,
  clipPolygonIds: string[] | undefined,
  polygons: SurveyPolygon[]
): { rings: PolygonVertex[][]; summary: string; sourcePolygonCount: number } {
  const validPolys = polygons.filter((p) => p.vertices.length >= 3);
  if (clipMode === 'none' || validPolys.length === 0) {
    return { rings: [], summary: 'Full bounding extent', sourcePolygonCount: 0 };
  }

  const visiblePolys = validPolys.filter((p) => p.visible !== false);
  const poolPolys = visiblePolys.length > 0 ? visiblePolys : validPolys;

  if (clipMode === 'single') {
    const match = clipPolygonId ? validPolys.find((p) => p.id === clipPolygonId) : undefined;
    if (!match) {
      return { rings: [], summary: 'Full bounding extent', sourcePolygonCount: 0 };
    }
    return {
      rings: [match.vertices],
      summary: `Clipped to ${match.name}`,
      sourcePolygonCount: 1,
    };
  }

  if (clipMode === 'selected_polygons') {
    const idSet = new Set(clipPolygonIds || []);
    const chosen = validPolys.filter((p) => idSet.has(p.id));
    if (chosen.length === 0) {
      return { rings: [], summary: 'No polygons selected', sourcePolygonCount: 0 };
    }
    return {
      rings: chosen.map((p) => p.vertices),
      summary:
        chosen.length === 1
          ? `Clipped to ${chosen[0].name}`
          : `Combined mask (${chosen.length} polygons)`,
      sourcePolygonCount: chosen.length,
    };
  }

  if (clipMode === 'convex_hull') {
    const idSet = clipPolygonIds && clipPolygonIds.length > 0 ? new Set(clipPolygonIds) : null;
    const sourcePolys = idSet ? validPolys.filter((p) => idSet.has(p.id)) : poolPolys;
    const targetPolys = sourcePolys.length > 0 ? sourcePolys : poolPolys;
    const allVerts = targetPolys.flatMap((p) => p.vertices);
    const hull = computeConvexHullVertices(allVerts);
    if (hull.length < 3) {
      return {
        rings: targetPolys.map((p) => p.vertices),
        summary: `Combined mask (${targetPolys.length} polygons)`,
        sourcePolygonCount: targetPolys.length,
      };
    }
    return {
      rings: [hull],
      summary: `Unified big polygon (${targetPolys.length} polygons)`,
      sourcePolygonCount: targetPolys.length,
    };
  }

  // 'all_polygons'
  return {
    rings: poolPolys.map((p) => p.vertices),
    summary:
      poolPolys.length === 1
        ? `Clipped to ${poolPolys[0].name}`
        : `Combined mask (${poolPolys.length} polygons)`,
    sourcePolygonCount: poolPolys.length,
  };
}

export function countSamplesInsideMask(
  rawSamples: Array<{ lat: number; lng: number }>,
  rings: PolygonVertex[][]
): number {
  if (rings.length === 0) return rawSamples.length;
  let count = 0;
  for (const s of rawSamples) {
    if (pointInAnyRing(s.lat, s.lng, rings)) count += 1;
  }
  return count;
}

export function variogramGamma(
  h: number,
  model: VariogramModelType,
  nugget: number,
  sill: number,
  rangeMeters: number
): number {
  if (h <= 1e-9) return 0;
  const r = Math.max(1e-3, rangeMeters);
  const partialSill = Math.max(1e-9, sill - nugget);
  if (model === 'spherical') {
    if (h >= r) return nugget + partialSill;
    const ratio = h / r;
    return nugget + partialSill * (1.5 * ratio - 0.5 * ratio * ratio * ratio);
  }
  if (model === 'exponential') {
    return nugget + partialSill * (1 - Math.exp((-3 * h) / r));
  }
  // gaussian
  const hr = h / r;
  return nugget + partialSill * (1 - Math.exp(-3 * hr * hr));
}

export function computeEmpiricalVariogram(
  samples: SpatialSamplePoint[],
  numBins = 10
): Array<{ distMeters: number; semivariance: number; pairs: number }> {
  const n = samples.length;
  if (n < 3) return [];

  // Downsample deterministically if huge so pair count stays fast
  const stride = n > 140 ? Math.ceil(n / 140) : 1;
  const pts: SpatialSamplePoint[] = [];
  for (let i = 0; i < n; i += stride) pts.push(samples[i]);

  let maxPairDist = 0;
  const pairs: Array<{ d: number; gamma: number }> = [];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
      if (d > 1e-6) {
        if (d > maxPairDist) maxPairDist = d;
        const diff = pts[i].value - pts[j].value;
        pairs.push({ d, gamma: 0.5 * diff * diff });
      }
    }
  }

  if (pairs.length === 0 || maxPairDist <= 0) return [];
  const maxLag = maxPairDist * 0.72;
  const lagWidth = maxLag / numBins;
  const sumDist = new Float64Array(numBins);
  const sumGamma = new Float64Array(numBins);
  const counts = new Int32Array(numBins);

  for (const p of pairs) {
    if (p.d > maxLag) continue;
    const bin = Math.min(numBins - 1, Math.floor(p.d / lagWidth));
    sumDist[bin] += p.d;
    sumGamma[bin] += p.gamma;
    counts[bin] += 1;
  }

  const out: Array<{ distMeters: number; semivariance: number; pairs: number }> = [];
  for (let b = 0; b < numBins; b++) {
    if (counts[b] > 0) {
      out.push({
        distMeters: sumDist[b] / counts[b],
        semivariance: sumGamma[b] / counts[b],
        pairs: counts[b],
      });
    }
  }
  return out;
}

export function estimateVariogramParams(
  samples: SpatialSamplePoint[],
  empiricalLags: Array<{ distMeters: number; semivariance: number; pairs: number }>
): { nugget: number; sill: number; rangeMeters: number } {
  const values = samples.map((s) => s.value);
  const mean = values.reduce((s, v) => s + v, 0) / Math.max(1, values.length);
  const variance =
    values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / Math.max(1, values.length - 1);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const s of samples) {
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.y > maxY) maxY = s.y;
  }
  const extentDiag = Math.max(10, Math.hypot(maxX - minX, maxY - minY));

  if (empiricalLags.length === 0) {
    const sill = Math.max(1e-4, variance || 1);
    return { nugget: sill * 0.05, sill, rangeMeters: extentDiag * 0.45 };
  }

  const maxBinGamma = Math.max(...empiricalLags.map((l) => l.semivariance), variance, 1e-4);
  const sill = maxBinGamma;
  const firstGamma = empiricalLags[0].semivariance;
  const nugget = Math.min(sill * 0.45, Math.max(sill * 0.02, firstGamma * 0.4));

  const target85 = nugget + (sill - nugget) * 0.85;
  const reached = empiricalLags.find((l) => l.semivariance >= target85);
  const rangeMeters = Math.max(
    5,
    reached ? reached.distMeters : empiricalLags[empiricalLags.length - 1].distMeters
  );

  return {
    nugget: Number(nugget.toPrecision(4)),
    sill: Number(sill.toPrecision(4)),
    rangeMeters: Number(rangeMeters.toFixed(1)),
  };
}

function solveLinearSystem(A: Float64Array, b: Float64Array, n: number): Float64Array | null {
  const mat = new Float64Array(A);
  const rhs = new Float64Array(b);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(mat[col * n + col]);
    for (let row = col + 1; row < n; row++) {
      const candidate = Math.abs(mat[row * n + col]);
      if (candidate > maxVal) {
        maxVal = candidate;
        pivotRow = row;
      }
    }
    if (maxVal < 1e-12) return null;

    if (pivotRow !== col) {
      for (let k = col; k < n; k++) {
        const tmp = mat[col * n + k];
        mat[col * n + k] = mat[pivotRow * n + k];
        mat[pivotRow * n + k] = tmp;
      }
      const tmpRhs = rhs[col];
      rhs[col] = rhs[pivotRow];
      rhs[pivotRow] = tmpRhs;
    }

    const pivot = mat[col * n + col];
    for (let row = col + 1; row < n; row++) {
      const factor = mat[row * n + col] / pivot;
      if (factor === 0) continue;
      for (let k = col; k < n; k++) {
        mat[row * n + k] -= factor * mat[col * n + k];
      }
      rhs[row] -= factor * rhs[col];
    }
  }

  const sol = new Float64Array(n);
  for (let row = n - 1; row >= 0; row--) {
    let sum = rhs[row];
    for (let col = row + 1; col < n; col++) {
      sum -= mat[row * n + col] * sol[col];
    }
    sol[row] = sum / mat[row * n + row];
  }
  return sol;
}

function selectNearestSamples(
  x: number,
  y: number,
  samples: SpatialSamplePoint[],
  maxNeighbors: number
): Array<{ sample: SpatialSamplePoint; dist: number }> {
  const all = samples.map((sample) => ({
    sample,
    dist: Math.hypot(x - sample.x, y - sample.y),
  }));
  all.sort((a, b) => a.dist - b.dist);
  return all.slice(0, Math.max(2, Math.min(maxNeighbors, all.length)));
}

function predictIdw(
  x: number,
  y: number,
  samples: SpatialSamplePoint[],
  power: number,
  maxNeighbors: number
): number {
  const nearest = selectNearestSamples(x, y, samples, maxNeighbors);
  if (nearest.length === 0) return NaN;
  if (nearest[0].dist < 1e-6) return nearest[0].sample.value;

  let num = 0;
  let den = 0;
  for (const item of nearest) {
    const w = 1 / Math.pow(item.dist, power);
    num += w * item.sample.value;
    den += w;
  }
  return den > 0 ? num / den : NaN;
}

function predictKriging(
  x: number,
  y: number,
  samples: SpatialSamplePoint[],
  model: VariogramModelType,
  nugget: number,
  sill: number,
  rangeMeters: number,
  maxNeighbors: number
): { estimate: number; stdError: number } {
  const nearest = selectNearestSamples(x, y, samples, Math.min(22, maxNeighbors));
  const k = nearest.length;
  if (k === 0) return { estimate: NaN, stdError: NaN };
  if (nearest[0].dist < 0.05) {
    return { estimate: nearest[0].sample.value, stdError: Math.sqrt(Math.max(0, nugget)) };
  }

  const dim = k + 1;
  const A = new Float64Array(dim * dim);
  const rhs = new Float64Array(dim);
  const effectiveSill = Math.max(sill, nugget + 1e-6);

  // Covariance C(h) = sill - gamma(h), with C(0) = sill + tiny diagonal ridge
  const diagRidge = effectiveSill * 1e-6;
  for (let i = 0; i < k; i++) {
    for (let j = i; j < k; j++) {
      let cVal: number;
      if (i === j) {
        cVal = effectiveSill + diagRidge;
      } else {
        const hij = Math.hypot(
          nearest[i].sample.x - nearest[j].sample.x,
          nearest[i].sample.y - nearest[j].sample.y
        );
        cVal = effectiveSill - variogramGamma(hij, model, nugget, effectiveSill, rangeMeters);
      }
      A[i * dim + j] = cVal;
      A[j * dim + i] = cVal;
    }
    A[i * dim + k] = 1;
    A[k * dim + i] = 1;

    const h0i = nearest[i].dist;
    rhs[i] = effectiveSill - variogramGamma(h0i, model, nugget, effectiveSill, rangeMeters);
  }
  A[k * dim + k] = 0;
  rhs[k] = 1;

  const weights = solveLinearSystem(A, rhs, dim);
  if (!weights) {
    const fallback = predictIdw(x, y, samples, 2, maxNeighbors);
    return { estimate: fallback, stdError: Math.sqrt(effectiveSill) };
  }

  let estimate = 0;
  let covSum = 0;
  for (let i = 0; i < k; i++) {
    estimate += weights[i] * nearest[i].sample.value;
    covSum += weights[i] * rhs[i];
  }
  const mu = weights[k];
  const krigingVar = Math.max(0, effectiveSill - covSum - mu);
  return { estimate, stdError: Math.sqrt(krigingVar) };
}

function predictKde(
  x: number,
  y: number,
  samples: SpatialSamplePoint[],
  bandwidthMeters: number
): number {
  const bwSq = bandwidthMeters * bandwidthMeters;
  if (bwSq <= 0) return 0;
  let densityPerSqM = 0;
  // Quartic kernel (Silverman 1986) normalized so integral = 1 per sample
  const norm = 3 / (Math.PI * bwSq);
  for (const s of samples) {
    const dx = x - s.x;
    const dy = y - s.y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bwSq) {
      const u = 1 - dSq / bwSq;
      densityPerSqM += norm * u * u * Math.max(0, s.value);
    }
  }
  // Return density per hectare (10,000 m²) so values are legible
  return densityPerSqM * 10000;
}

function predictNearest(x: number, y: number, samples: SpatialSamplePoint[]): number {
  let bestDist = Infinity;
  let bestVal = NaN;
  for (const s of samples) {
    const d = Math.hypot(x - s.x, y - s.y);
    if (d < bestDist) {
      bestDist = d;
      bestVal = s.value;
    }
  }
  return bestVal;
}

function computeLOOCV(
  samples: SpatialSamplePoint[],
  config: SpatialAnalysisConfig,
  nugget: number,
  sill: number,
  rangeMeters: number
): { rmse: number | null; mae: number | null; r2: number | null } {
  if (config.method === 'kde' || samples.length < 4) {
    return { rmse: null, mae: null, r2: null };
  }

  // Cap LOOCV evaluations to 120 samples evenly spaced for instant UX
  const stride = samples.length > 120 ? Math.ceil(samples.length / 120) : 1;
  const actuals: number[] = [];
  const preds: number[] = [];

  for (let i = 0; i < samples.length; i += stride) {
    const target = samples[i];
    const subset = samples.filter((_, idx) => idx !== i);
    let pred = NaN;
    if (config.method === 'idw') {
      pred = predictIdw(target.x, target.y, subset, config.idwPower, config.maxNeighbors);
    } else if (config.method === 'kriging') {
      pred = predictKriging(
        target.x,
        target.y,
        subset,
        config.variogramModel,
        nugget,
        sill,
        rangeMeters,
        config.maxNeighbors
      ).estimate;
    } else if (config.method === 'nearest') {
      pred = predictNearest(target.x, target.y, subset);
    }
    if (Number.isFinite(pred)) {
      actuals.push(target.value);
      preds.push(pred);
    }
  }

  if (actuals.length < 3) return { rmse: null, mae: null, r2: null };
  const n = actuals.length;
  let sumSqErr = 0;
  let sumAbsErr = 0;
  const meanAct = actuals.reduce((s, v) => s + v, 0) / n;
  let ssTot = 0;

  for (let i = 0; i < n; i++) {
    const err = preds[i] - actuals[i];
    sumSqErr += err * err;
    sumAbsErr += Math.abs(err);
    const dMean = actuals[i] - meanAct;
    ssTot += dMean * dMean;
  }

  const rmse = Math.sqrt(sumSqErr / n);
  const mae = sumAbsErr / n;
  const r2 = ssTot > 1e-12 ? 1 - sumSqErr / ssTot : null;
  return { rmse, mae, r2 };
}

export function formatContourValue(value: number, stepHint?: number | null): string {
  if (!Number.isFinite(value)) return '0';
  const cleanZero = Math.abs(value) < 1e-9 ? 0 : value;
  const ref = stepHint && stepHint > 0 ? stepHint : Math.max(Math.abs(cleanZero), 1e-4);
  let decimals = 2;
  if (ref >= 10) decimals = 1;
  else if (ref >= 1) decimals = 2;
  else if (ref >= 0.1) decimals = 2;
  else if (ref >= 0.01) decimals = 3;
  else decimals = 4;

  // If step has meaningful decimals (e.g. 0.25 or 2.5), preserve enough precision
  if (stepHint && stepHint > 0) {
    const stepStr = Number(stepHint.toPrecision(4)).toString();
    const dotIdx = stepStr.indexOf('.');
    if (dotIdx >= 0) {
      decimals = Math.max(decimals, Math.min(4, stepStr.length - dotIdx - 1));
    } else if (Number.isInteger(Math.round(cleanZero * 1e6) / 1e6)) {
      decimals = 0;
    }
  }

  const rounded = Number(cleanZero.toFixed(decimals));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export function suggestNiceContourStep(
  minVal: number,
  maxVal: number,
  targetCount = 7
): number {
  const span = maxVal - minVal;
  if (!Number.isFinite(span) || span <= 1e-9) return 1;
  const rough = span / Math.max(2, targetCount);
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / mag;
  const candidates = [1, 2, 2.5, 5, 10];
  let best = candidates[0];
  let bestDiff = Infinity;
  for (const c of candidates) {
    const step = c * mag;
    const estCount = span / step;
    const diff = Math.abs(estCount - targetCount);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = c;
    }
    if (c === norm) break;
  }
  const result = best * mag;
  return Number(result.toPrecision(4));
}

export function computeContourLevels(
  minVal: number,
  maxVal: number,
  options?: {
    mode?: ContourIntervalMode;
    step?: number;
    baseValue?: number;
    count?: number;
    maxLevels?: number;
  }
): {
  levels: number[];
  effectiveStep: number | null;
  indexMask: boolean[];
  truncated: boolean;
} {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal) || maxVal <= minVal) {
    return { levels: [], effectiveStep: null, indexMask: [], truncated: false };
  }

  const maxLevels = Math.max(5, options?.maxLevels ?? 100);
  const mode: ContourIntervalMode = options?.mode ?? 'count';
  const span = maxVal - minVal;

  if (mode === 'step') {
    const rawStep = options?.step;
    const step =
      rawStep && Number.isFinite(rawStep) && rawStep > 0
        ? rawStep
        : suggestNiceContourStep(minVal, maxVal, options?.count ?? 7);
    const base =
      options?.baseValue !== undefined && Number.isFinite(options.baseValue)
        ? options.baseValue
        : 0;
    const eps = Math.min(step * 1e-4, span * 1e-5);
    const kMin = Math.ceil((minVal + eps - base) / step);
    const kMax = Math.floor((maxVal - eps - base) / step);
    if (kMax < kMin) {
      return { levels: [], effectiveStep: step, indexMask: [], truncated: false };
    }

    const rawCount = kMax - kMin + 1;
    const truncated = rawCount > maxLevels;
    const stride = truncated ? Math.ceil(rawCount / maxLevels) : 1;

    const levels: number[] = [];
    const indexMask: boolean[] = [];
    for (let k = kMin; k <= kMax; k += stride) {
      const val = Number((base + k * step).toPrecision(8));
      levels.push(val);
      indexMask.push(k % 5 === 0);
    }
    if (levels.length > 0 && !indexMask.some(Boolean)) {
      const mid = Math.floor(levels.length / 2);
      indexMask[mid] = true;
    }
    return { levels, effectiveStep: step, indexMask, truncated };
  }

  // Equal count mode
  const count = Math.max(1, Math.min(maxLevels, Math.round(options?.count ?? 7)));
  const stepVal = span / (count + 1);
  const levels: number[] = [];
  const indexMask: boolean[] = [];
  for (let k = 1; k <= count; k++) {
    const val = minVal + stepVal * k;
    levels.push(val);
    indexMask.push(count >= 5 ? k % 5 === 0 || (k === Math.ceil(count / 2) && count < 5) : k === Math.ceil(count / 2));
  }
  return { levels, effectiveStep: stepVal, indexMask, truncated: false };
}

function stitchContourSegments(
  segments: Array<[PolygonVertex, PolygonVertex]>,
  level: number,
  label: string,
  isIndex: boolean
): SpatialContourLine[] {
  if (segments.length === 0) return [];

  const ptKey = (pt: PolygonVertex) =>
    `${Math.round(pt.lat * 1e8)},${Math.round(pt.lng * 1e8)}`;

  const adj = new Map<string, number[]>();
  const segKeys: Array<[string, string]> = [];
  const used = new Uint8Array(segments.length);

  for (let i = 0; i < segments.length; i++) {
    const [a, b] = segments[i];
    const ka = ptKey(a);
    const kb = ptKey(b);
    segKeys.push([ka, kb]);
    if (ka === kb) {
      used[i] = 1;
      continue;
    }
    let listA = adj.get(ka);
    if (!listA) {
      listA = [];
      adj.set(ka, listA);
    }
    listA.push(i);

    let listB = adj.get(kb);
    if (!listB) {
      listB = [];
      adj.set(kb, listB);
    }
    listB.push(i);
  }

  const nextUnusedSeg = (key: string): number | null => {
    const list = adj.get(key);
    if (!list) return null;
    for (let i = 0; i < list.length; i++) {
      const idx = list[i];
      if (used[idx] === 0) return idx;
    }
    return null;
  };

  const polylines: SpatialContourLine[] = [];

  const traceFromSegment = (seedIdx: number) => {
    used[seedIdx] = 1;
    const [a, b] = segments[seedIdx];
    const [ka, kb] = segKeys[seedIdx];

    // Extend forward from kb
    const forwardPts: PolygonVertex[] = [b];
    let curKey = kb;
    while (true) {
      const nxt = nextUnusedSeg(curKey);
      if (nxt === null) break;
      used[nxt] = 1;
      const [sa, sb] = segments[nxt];
      const [ska, skb] = segKeys[nxt];
      if (ska === curKey) {
        forwardPts.push(sb);
        curKey = skb;
      } else {
        forwardPts.push(sa);
        curKey = ska;
      }
      if (curKey === ka) break;
    }

    // Extend backward from ka (unless closed back onto ka)
    const backwardPts: PolygonVertex[] = [];
    if (curKey !== ka) {
      let backKey = ka;
      while (true) {
        const prev = nextUnusedSeg(backKey);
        if (prev === null) break;
        used[prev] = 1;
        const [sa, sb] = segments[prev];
        const [ska, skb] = segKeys[prev];
        if (ska === backKey) {
          backwardPts.push(sb);
          backKey = skb;
        } else {
          backwardPts.push(sa);
          backKey = ska;
        }
      }
    }

    const fullPts = [...backwardPts.reverse(), a, ...forwardPts];
    if (fullPts.length >= 2) {
      polylines.push({
        level,
        label,
        isIndex,
        points: fullPts,
      });
    }
  };

  // Start open endpoints first (degree === 1) so open contours trace end-to-end cleanly
  for (let i = 0; i < segments.length; i++) {
    if (used[i] === 1) continue;
    const [ka, kb] = segKeys[i];
    const degA = adj.get(ka)?.length ?? 0;
    const degB = adj.get(kb)?.length ?? 0;
    if (degA === 1 || degB === 1) {
      traceFromSegment(i);
    }
  }

  // Remaining closed contour loops
  for (let i = 0; i < segments.length; i++) {
    if (used[i] === 1) continue;
    traceFromSegment(i);
  }

  return polylines;
}

// Marching squares contour extraction on row-major top-to-bottom grid
export function extractGridContours(
  gridValues: number[],
  cols: number,
  rows: number,
  bounds: ImageOverlayBounds,
  minVal: number,
  maxVal: number,
  intervals: number,
  contourOptions?: {
    mode?: ContourIntervalMode;
    step?: number;
    baseValue?: number;
    unitLabel?: string;
  }
): SpatialContourLine[] {
  const { levels, effectiveStep, indexMask } = computeContourLevels(minVal, maxVal, {
    mode: contourOptions?.mode ?? 'count',
    step: contourOptions?.step,
    baseValue: contourOptions?.baseValue,
    count: intervals,
  });

  if (levels.length === 0) {
    return [];
  }

  const latStep = (bounds.north - bounds.south) / Math.max(1, rows - 1);
  const lngStep = (bounds.east - bounds.west) / Math.max(1, cols - 1);

  const cellCoord = (cFloat: number, rFloat: number): PolygonVertex => ({
    lat: bounds.north - rFloat * latStep,
    lng: bounds.west + cFloat * lngStep,
  });

  const contours: SpatialContourLine[] = [];

  for (let levelIdx = 0; levelIdx < levels.length; levelIdx++) {
    const level = levels[levelIdx];
    const isIndex = indexMask[levelIdx] ?? false;
    const labelNum = formatContourValue(level, effectiveStep);
    const label = contourOptions?.unitLabel ? `${labelNum} ${contourOptions.unitLabel}` : labelNum;
    const levelSegments: Array<[PolygonVertex, PolygonVertex]> = [];

    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const vTL = gridValues[r * cols + c];
        const vTR = gridValues[r * cols + (c + 1)];
        const vBR = gridValues[(r + 1) * cols + (c + 1)];
        const vBL = gridValues[(r + 1) * cols + c];
        if (
          !Number.isFinite(vTL) ||
          !Number.isFinite(vTR) ||
          !Number.isFinite(vBR) ||
          !Number.isFinite(vBL)
        ) {
          continue;
        }

        const mask =
          (vTL >= level ? 8 : 0) |
          (vTR >= level ? 4 : 0) |
          (vBR >= level ? 2 : 0) |
          (vBL >= level ? 1 : 0);

        if (mask === 0 || mask === 15) continue;

        const interp = (va: number, vb: number): number => {
          const denom = vb - va;
          if (Math.abs(denom) < 1e-12) return 0.5;
          return Math.max(0, Math.min(1, (level - va) / denom));
        };

        const edgeTop = () => cellCoord(c + interp(vTL, vTR), r);
        const edgeRight = () => cellCoord(c + 1, r + interp(vTR, vBR));
        const edgeBottom = () => cellCoord(c + interp(vBL, vBR), r + 1);
        const edgeLeft = () => cellCoord(c, r + interp(vTL, vBL));

        const addSeg = (a: PolygonVertex, b: PolygonVertex) => {
          levelSegments.push([a, b]);
        };

        switch (mask) {
          case 1:
          case 14:
            addSeg(edgeLeft(), edgeBottom());
            break;
          case 2:
          case 13:
            addSeg(edgeBottom(), edgeRight());
            break;
          case 3:
          case 12:
            addSeg(edgeLeft(), edgeRight());
            break;
          case 4:
          case 11:
            addSeg(edgeTop(), edgeRight());
            break;
          case 5: {
            const center = (vTL + vTR + vBR + vBL) / 4;
            if (center >= level) {
              addSeg(edgeLeft(), edgeTop());
              addSeg(edgeBottom(), edgeRight());
            } else {
              addSeg(edgeLeft(), edgeBottom());
              addSeg(edgeTop(), edgeRight());
            }
            break;
          }
          case 6:
          case 9:
            addSeg(edgeTop(), edgeBottom());
            break;
          case 7:
          case 8:
            addSeg(edgeLeft(), edgeTop());
            break;
          case 10: {
            const center = (vTL + vTR + vBR + vBL) / 4;
            if (center >= level) {
              addSeg(edgeTop(), edgeRight());
              addSeg(edgeLeft(), edgeBottom());
            } else {
              addSeg(edgeLeft(), edgeTop());
              addSeg(edgeBottom(), edgeRight());
            }
            break;
          }
        }
      }
    }

    if (levelSegments.length > 0) {
      contours.push(...stitchContourSegments(levelSegments, level, label, isIndex));
    }
  }

  return contours;
}

export function renderGridToDataUrl(
  gridValues: number[],
  cols: number,
  rows: number,
  minVal: number,
  maxVal: number,
  colorRamp: ColorRampId,
  bounds?: ImageOverlayBounds,
  maskRings?: PolygonVertex[][],
  reverseColorRamp = false
): string {
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const hasVectorClip = Boolean(
    bounds &&
      maskRings &&
      maskRings.length > 0 &&
      bounds.east > bounds.west &&
      bounds.north > bounds.south
  );

  const colorSource = hasVectorClip
    ? gridValues.map((val, idx) => {
        if (Number.isFinite(val)) return val;
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        let sum = 0;
        let cnt = 0;
        for (let dr = -1; dr <= 1; dr++) {
          const rr = r + dr;
          if (rr < 0 || rr >= rows) continue;
          for (let dc = -1; dc <= 1; dc++) {
            const cc = c + dc;
            if (cc < 0 || cc >= cols) continue;
            const nv = gridValues[rr * cols + cc];
            if (Number.isFinite(nv)) {
              sum += nv;
              cnt += 1;
            }
          }
        }
        return cnt > 0 ? sum / cnt : NaN;
      })
    : gridValues;

  const imgData = ctx.createImageData(cols, rows);
  const span = Math.max(1e-9, maxVal - minVal);

  for (let i = 0; i < colorSource.length; i++) {
    const val = colorSource[i];
    const pIdx = i * 4;
    if (!Number.isFinite(val)) {
      imgData.data[pIdx + 3] = 0;
      continue;
    }
    const t = (val - minVal) / span;
    const [r, g, b] = sampleColorRamp(colorRamp, t, reverseColorRamp);
    imgData.data[pIdx] = r;
    imgData.data[pIdx + 1] = g;
    imgData.data[pIdx + 2] = b;
    imgData.data[pIdx + 3] = 225;
  }

  ctx.putImageData(imgData, 0, 0);

  // Upscale smoothly for crisp map overlay rendering
  const outCanvas = document.createElement('canvas');
  const scale = Math.max(2, Math.round(360 / Math.max(cols, rows)));
  outCanvas.width = cols * scale;
  outCanvas.height = rows * scale;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return canvas.toDataURL('image/png');

  const canClipVector = Boolean(
    bounds &&
      maskRings &&
      maskRings.length > 0 &&
      bounds.east > bounds.west &&
      bounds.north > bounds.south
  );

  if (
    canClipVector &&
    bounds &&
    maskRings &&
    maskRings.length > 0
  ) {
    outCtx.save();
    outCtx.beginPath();
    const lngSpan = bounds.east - bounds.west;
    const latSpan = bounds.north - bounds.south;
    for (const ring of maskRings) {
      if (ring.length < 3) continue;
      const pts = ring.map((v) => ({
        x: ((v.lng - bounds.west) / lngSpan) * outCanvas.width,
        y: ((bounds.north - v.lat) / latSpan) * outCanvas.height,
      }));
      // Normalize winding to clockwise in canvas coords so overlapping polygons fill cleanly with nonzero rule
      let signedArea2 = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        signedArea2 += a.x * b.y - b.x * a.y;
      }
      if (signedArea2 < 0) {
        pts.reverse();
      }
      outCtx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        outCtx.lineTo(pts[i].x, pts[i].y);
      }
      outCtx.closePath();
    }
    outCtx.clip('nonzero');
  }

  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(canvas, 0, 0, outCanvas.width, outCanvas.height);

  if (canClipVector) {
    outCtx.restore();
  }

  return outCanvas.toDataURL('image/png');
}

export function runSpatialInterpolation(
  config: SpatialAnalysisConfig,
  waypoints: Waypoint[],
  tracks: SurveyTrack[],
  polygons: SurveyPolygon[],
  schemaFields: CustomAttributeField[] = []
): SpatialRasterOverlay {
  const effectiveClipMode: SpatialClipMode =
    config.clipMode ?? (config.clipPolygonId ? 'single' : 'none');

  const { rings: maskRings, summary: maskSummary } = resolveMaskRings(
    effectiveClipMode,
    config.clipPolygonId,
    config.clipPolygonIds,
    polygons
  );

  if (effectiveClipMode !== 'none' && maskRings.length === 0) {
    throw new Error('Select at least one valid survey polygon to mask/clip the raster.');
  }

  let rawSamples = extractRawSamples(config.layer, config.fieldId, waypoints, tracks, polygons);
  if (maskRings.length > 0 && config.filterSamplesToMask) {
    rawSamples = rawSamples.filter((s) => pointInAnyRing(s.lat, s.lng, maskRings));
  }

  const minRequired = config.method === 'kde' ? 2 : 3;
  if (rawSamples.length < minRequired) {
    throw new Error(
      config.filterSamplesToMask && maskRings.length > 0
        ? `Need at least ${minRequired} sample features inside the selected polygon mask (found ${rawSamples.length}). Uncheck "Restrict samples inside mask" to include surrounding points.`
        : `Need at least ${minRequired} features with numeric values in this field (found ${rawSamples.length}).`
    );
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  if (maskRings.length > 0) {
    // Fit output raster bounds tightly to the mask polygon(s) so cell resolution packs into the study area
    for (const ring of maskRings) {
      for (const v of ring) {
        minLat = Math.min(minLat, v.lat);
        maxLat = Math.max(maxLat, v.lat);
        minLng = Math.min(minLng, v.lng);
        maxLng = Math.max(maxLng, v.lng);
      }
    }
  } else {
    for (const s of rawSamples) {
      minLat = Math.min(minLat, s.lat);
      maxLat = Math.max(maxLat, s.lat);
      minLng = Math.min(minLng, s.lng);
      maxLng = Math.max(maxLng, s.lng);
    }
  }

  const rawLatSpan = Math.max(0.0004, maxLat - minLat);
  const rawLngSpan = Math.max(0.0004, maxLng - minLng);
  const padRatio = maskRings.length > 0 ? 0.025 : config.paddingRatio;
  const padLat = rawLatSpan * padRatio;
  const padLng = rawLngSpan * padRatio;

  const bounds: ImageOverlayBounds = {
    south: Math.max(-85, minLat - padLat),
    north: Math.min(85, maxLat + padLat),
    west: Math.max(-180, minLng - padLng),
    east: Math.min(180, maxLng + padLng),
  };

  const originLat = (bounds.north + bounds.south) / 2;
  const originLng = (bounds.east + bounds.west) / 2;
  const proj = createLocalProjection(originLat, originLng);

  const samples: SpatialSamplePoint[] = rawSamples.map((s) => {
    const xy = proj.toXY(s.lat, s.lng);
    return { ...s, x: xy.x, y: xy.y };
  });

  const sw = proj.toXY(bounds.south, bounds.west);
  const ne = proj.toXY(bounds.north, bounds.east);
  const widthM = Math.max(10, ne.x - sw.x);
  const heightM = Math.max(10, ne.y - sw.y);

  const cols = Math.max(20, Math.min(140, Math.round(config.gridCols)));
  const rows = Math.max(20, Math.min(140, Math.round((cols * heightM) / widthM)));
  const cellSizeMeters = widthM / cols;

  // Variogram preparation for Ordinary Kriging
  const empiricalLags =
    config.method === 'kriging' ? computeEmpiricalVariogram(samples, 10) : [];
  const fitted =
    config.method === 'kriging'
      ? estimateVariogramParams(samples, empiricalLags)
      : { nugget: 0, sill: 1, rangeMeters: 100 };

  const nugget = config.autoFitVariogram ? fitted.nugget : Math.max(0, config.nugget);
  const sill = config.autoFitVariogram ? fitted.sill : Math.max(nugget + 1e-6, config.sill);
  const rangeMeters = config.autoFitVariogram
    ? fitted.rangeMeters
    : Math.max(5, config.rangeMeters);

  // KDE default bandwidth (Silverman spatial rule)
  const kdeBandwidth =
    config.kdeBandwidthMeters > 0
      ? config.kdeBandwidthMeters
      : Math.max(15, Math.min(widthM, heightM) * 0.18);

  const totalCells = cols * rows;
  const insideMaskGrid = new Uint8Array(totalCells);
  const nearMaskGrid = new Uint8Array(totalCells);

  if (maskRings.length === 0) {
    insideMaskGrid.fill(1);
    nearMaskGrid.fill(1);
  } else {
    for (let r = 0; r < rows; r++) {
      const lat = bounds.north - ((r + 0.5) / rows) * (bounds.north - bounds.south);
      for (let c = 0; c < cols; c++) {
        const lng = bounds.west + ((c + 0.5) / cols) * (bounds.east - bounds.west);
        if (pointInAnyRing(lat, lng, maskRings)) {
          insideMaskGrid[r * cols + c] = 1;
        }
      }
    }
    // Include a 2-cell apron around mask boundaries so bilinear upscaling + vector clip() has zero edge fringe
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (insideMaskGrid[r * cols + c] !== 1) continue;
        const rMin = Math.max(0, r - 2);
        const rMax = Math.min(rows - 1, r + 2);
        const cMin = Math.max(0, c - 2);
        const cMax = Math.min(cols - 1, c + 2);
        for (let rr = rMin; rr <= rMax; rr++) {
          for (let cc = cMin; cc <= cMax; cc++) {
            nearMaskGrid[rr * cols + cc] = 1;
          }
        }
      }
    }
  }

  const gridValues = new Array<number>(totalCells);
  const renderValues = new Array<number>(totalCells);
  let minPred = Infinity;
  let maxPred = -Infinity;
  let sumPred = 0;
  let validCells = 0;

  for (let r = 0; r < rows; r++) {
    const lat = bounds.north - ((r + 0.5) / rows) * (bounds.north - bounds.south);
    for (let c = 0; c < cols; c++) {
      const lng = bounds.west + ((c + 0.5) / cols) * (bounds.east - bounds.west);
      const idx = r * cols + c;

      if (nearMaskGrid[idx] === 0) {
        gridValues[idx] = NaN;
        renderValues[idx] = NaN;
        continue;
      }

      const { x, y } = proj.toXY(lat, lng);
      let val = NaN;
      if (config.method === 'idw') {
        val = predictIdw(x, y, samples, config.idwPower, config.maxNeighbors);
      } else if (config.method === 'kriging') {
        const res = predictKriging(
          x,
          y,
          samples,
          config.variogramModel,
          nugget,
          sill,
          rangeMeters,
          config.maxNeighbors
        );
        val = config.showUncertainty ? res.stdError : res.estimate;
      } else if (config.method === 'kde') {
        val = predictKde(x, y, samples, kdeBandwidth);
      } else {
        val = predictNearest(x, y, samples);
      }

      renderValues[idx] = val;
      if (insideMaskGrid[idx] === 1) {
        gridValues[idx] = val;
        if (Number.isFinite(val)) {
          if (val < minPred) minPred = val;
          if (val > maxPred) maxPred = val;
          sumPred += val;
          validCells += 1;
        }
      } else {
        gridValues[idx] = NaN;
      }
    }
  }

  if (validCells === 0 || !Number.isFinite(minPred) || !Number.isFinite(maxPred)) {
    throw new Error('Could not compute valid raster cells inside the selected polygon mask.');
  }

  const imageUrl = renderGridToDataUrl(
    renderValues,
    cols,
    rows,
    minPred,
    maxPred,
    config.colorRamp,
    bounds,
    maskRings,
    Boolean(config.reverseColorRamp)
  );

  const loocv = computeLOOCV(samples, config, nugget, sill, rangeMeters);
  const sampleVals = samples.map((s) => s.value);
  const minSample = Math.min(...sampleVals);
  const maxSample = Math.max(...sampleVals);
  const meanSample = sampleVals.reduce((s, v) => s + v, 0) / sampleVals.length;

  const fieldOpts = discoverNumericFields(config.layer, waypoints, tracks, polygons, schemaFields);
  const fieldMeta = fieldOpts.find((f) => f.id === config.fieldId);

  const methodNames: Record<SpatialInterpolationMethod, string> = {
    idw: `IDW (p=${config.idwPower})`,
    kriging: config.showUncertainty
      ? `Ordinary Kriging StdErr`
      : `Ordinary Kriging (${config.variogramModel})`,
    kde: `Kernel Density (${Math.round(kdeBandwidth)}m)`,
    nearest: 'Nearest Neighbor',
  };

  const fieldLabel = fieldMeta?.label || config.fieldId.replace(/^attr:/, '');
  const unitLabel =
    config.method === 'kde' ? 'pts/ha' : fieldMeta?.unitLabel || '';

  const contourMode: ContourIntervalMode = config.contourMode ?? 'step';
  const contourPlan = computeContourLevels(minPred, maxPred, {
    mode: contourMode,
    step: config.contourIntervalStep,
    baseValue: config.contourBaseValue,
    count: config.contourIntervals,
  });

  const contours = config.showContours
    ? extractGridContours(
        gridValues,
        cols,
        rows,
        bounds,
        minPred,
        maxPred,
        config.contourIntervals,
        {
          mode: contourMode,
          step: contourPlan.effectiveStep ?? config.contourIntervalStep,
          baseValue: config.contourBaseValue,
          unitLabel,
        }
      )
    : [];

  const stats: SpatialAnalysisStats = {
    sampleCount: samples.length,
    minSample,
    maxSample,
    meanSample,
    minPredicted: minPred,
    maxPredicted: maxPred,
    meanPredicted: sumPred / validCells,
    rmse: loocv.rmse,
    mae: loocv.mae,
    r2: loocv.r2,
    ...(config.method === 'kriging'
      ? {
          variogram: {
            model: config.variogramModel,
            nugget,
            sill,
            rangeMeters,
            empiricalLags,
          },
        }
      : {}),
  };

  const defaultTitle =
    config.showRaster === false && config.contourStyle === 'topo'
      ? `Topo Contours · ${fieldLabel}`
      : `${methodNames[config.method]} · ${fieldLabel}`;

  return {
    id: generateDocId('ras'),
    title: config.title?.trim() || defaultTitle,
    method: config.method,
    fieldLabel,
    unitLabel,
    showUncertainty: config.method === 'kriging' && config.showUncertainty,
    bounds,
    imageUrl,
    opacity: config.opacity,
    visible: true,
    showRaster: config.showRaster ?? true,
    colorRamp: config.colorRamp,
    reverseColorRamp: Boolean(config.reverseColorRamp),
    minValue: minPred,
    maxValue: maxPred,
    cellSizeMeters,
    cols,
    rows,
    gridValues,
    contours,
    showContours: config.showContours,
    showContourLabels: config.showContourLabels ?? true,
    contourStyle: config.contourStyle ?? 'standard',
    contourMode,
    contourIntervalStep: contourPlan.effectiveStep ?? undefined,
    contourBaseValue: config.contourBaseValue ?? 0,
    contourIntervalsCount: config.contourIntervals,
    contourLevels: contourPlan.levels,
    maskRings: maskRings.length > 0 ? maskRings : undefined,
    maskSummary,
    stats,
    createdAtMs: Date.now(),
  };
}

export function exportSpatialGridToEsriAscii(overlay: SpatialRasterOverlay): string {
  const cellsizeDeg = (overlay.bounds.east - overlay.bounds.west) / overlay.cols;
  const header = [
    `ncols         ${overlay.cols}`,
    `nrows         ${overlay.rows}`,
    `xllcorner     ${overlay.bounds.west.toFixed(7)}`,
    `yllcorner     ${overlay.bounds.south.toFixed(7)}`,
    `cellsize      ${cellsizeDeg.toFixed(8)}`,
    `NODATA_value  -9999`,
  ];

  const rowsOut: string[] = [];
  for (let r = 0; r < overlay.rows; r++) {
    const rowVals: string[] = [];
    for (let c = 0; c < overlay.cols; c++) {
      const val = overlay.gridValues[r * overlay.cols + c];
      rowVals.push(Number.isFinite(val) ? val.toFixed(4) : '-9999');
    }
    rowsOut.push(rowVals.join(' '));
  }

  return [...header, ...rowsOut].join('\n');
}

export interface ContourLabelAnchor {
  lat: number;
  lng: number;
  text: string;
  level: number;
  isIndex: boolean;
}

export function selectContourLabelAnchors(
  overlay: SpatialRasterOverlay,
  maxLabels = 36
): ContourLabelAnchor[] {
  if (!overlay.showContours || overlay.showContourLabels === false || overlay.contours.length === 0) {
    return [];
  }

  const latSpan = Math.max(1e-5, overlay.bounds.north - overlay.bounds.south);
  const lngSpan = Math.max(1e-5, overlay.bounds.east - overlay.bounds.west);
  const minSepLat = latSpan * 0.08;
  const minSepLng = lngSpan * 0.09;

  // Prefer index contours and longer continuous polylines
  const ranked = [...overlay.contours]
    .filter((c) => c.points.length >= 2)
    .sort((a, b) => {
      const idxDiff = (b.isIndex ? 1 : 0) - (a.isIndex ? 1 : 0);
      if (idxDiff !== 0) return idxDiff;
      return b.points.length - a.points.length;
    });

  const anchors: ContourLabelAnchor[] = [];
  const levelCounts = new Map<number, number>();

  for (const seg of ranked) {
    if (anchors.length >= maxLabels) break;
    if (seg.points.length < 3 && ranked.length > 18) continue;

    const perLevel = levelCounts.get(seg.level) ?? 0;
    if (perLevel >= 3) continue;

    const midPt = seg.points[Math.floor(seg.points.length / 2)];
    const tooClose = anchors.some(
      (a) =>
        Math.abs(a.lat - midPt.lat) < minSepLat &&
        Math.abs(a.lng - midPt.lng) < minSepLng
    );
    if (tooClose) continue;

    const text = seg.label ?? formatContourValue(seg.level, overlay.contourIntervalStep);
    anchors.push({
      lat: midPt.lat,
      lng: midPt.lng,
      text,
      level: seg.level,
      isIndex: Boolean(seg.isIndex),
    });
    levelCounts.set(seg.level, perLevel + 1);
  }

  return anchors;
}

export function exportContoursToGeoJson(overlay: SpatialRasterOverlay): string {
  const fc = {
    type: 'FeatureCollection',
    name: overlay.title,
    features: overlay.contours.map((seg, idx) => ({
      type: 'Feature',
      properties: {
        id: idx + 1,
        level: Number(seg.level.toFixed(4)),
        label: seg.label ?? formatContourValue(seg.level, overlay.contourIntervalStep),
        isIndex: Boolean(seg.isIndex),
        intervalStep: overlay.contourIntervalStep ?? null,
        field: overlay.fieldLabel,
        unit: overlay.unitLabel,
        method: overlay.method,
      },
      geometry: {
        type: 'LineString',
        coordinates: seg.points.map((pt) => [
          Number(pt.lng.toFixed(7)),
          Number(pt.lat.toFixed(7)),
        ]),
      },
    })),
  };
  return JSON.stringify(fc, null, 2);
}
