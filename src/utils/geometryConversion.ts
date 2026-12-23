import type {
  CustomAttributeField,
  PolygonVertex,
  SurveyAttributesMap,
  SurveyPolygon,
  SurveyTrack,
  TrackPoint,
  Waypoint,
} from '../types/gis';
import { WAYPOINT_SYMBOLS } from '../types/gis';
import {
  generateDocId,
  geodesicDistanceMeters,
  geodesicPolygonAreaSqMeters,
  geodesicPolygonPerimeterMeters,
  trackDistanceMeters,
} from './gisMath';
import { computeConvexHullVertices } from './spatialAnalysis';

export type PointsToPolygonOrderMode = 'convex_hull' | 'radial_ccw' | 'recorded_order';

export interface WaypointGroupFieldOption {
  id: string; // '' | '__symbol' | '__source' | 'attr:<key>'
  label: string;
  groupCount: number;
}

export interface ConvertWaypointsToPolygonsOptions {
  waypoints: Waypoint[];
  orderMode: PointsToPolygonOrderMode;
  groupByField?: string;
  polygonName?: string;
  strokeColor: string;
  fillColor: string;
  fillOpacity: number;
}

export interface ConvertPolygonsToPolylinesOptions {
  polygons: SurveyPolygon[];
  closeLoop: boolean;
  nameSuffix?: string;
  customSingleName?: string;
  colorMode: 'preserve' | 'custom';
  customColor: string;
}

export interface ConvertTracksToPolygonsOptions {
  tracks: SurveyTrack[];
  nameSuffix?: string;
  customSingleName?: string;
  strokeColorMode: 'preserve' | 'custom';
  customStrokeColor: string;
  fillColor: string;
  fillOpacity: number;
}

function readWaypointGroupKey(wp: Waypoint, fieldId: string): string | null {
  if (!fieldId) return null;
  if (fieldId === '__symbol') {
    const meta = WAYPOINT_SYMBOLS.find((s) => s.id === wp.symbol);
    return meta?.label ?? wp.symbol;
  }
  if (fieldId === '__source') {
    return wp.source === 'gps' ? 'GPS' : wp.source === 'map_click' ? 'Map Click' : 'Manual';
  }
  if (fieldId.startsWith('attr:')) {
    const key = fieldId.slice(5);
    const val = wp.attributes?.[key];
    if (val === null || val === undefined) return null;
    const str = String(val).trim();
    return str === '' ? null : str;
  }
  return null;
}

export function discoverWaypointGroupFields(
  waypoints: Waypoint[],
  schemaFields: CustomAttributeField[] = []
): WaypointGroupFieldOption[] {
  const options: WaypointGroupFieldOption[] = [];

  const collectGroupCount = (fieldId: string) => {
    const counts = new Map<string, number>();
    for (const wp of waypoints) {
      const k = readWaypointGroupKey(wp, fieldId);
      if (!k) continue;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    let eligible = 0;
    for (const c of counts.values()) {
      if (c >= 3) eligible += 1;
    }
    return eligible;
  };

  options.push({
    id: '__symbol',
    label: 'Waypoint Symbol',
    groupCount: collectGroupCount('__symbol'),
  });
  options.push({
    id: '__source',
    label: 'Capture Source',
    groupCount: collectGroupCount('__source'),
  });

  const keys = new Set<string>(schemaFields.map((f) => f.key));
  for (const wp of waypoints) {
    if (!wp.attributes) continue;
    for (const k of Object.keys(wp.attributes)) {
      keys.add(k);
    }
  }

  for (const key of keys) {
    const fieldId = `attr:${key}`;
    const label = schemaFields.find((f) => f.key === key)?.label || key;
    options.push({
      id: fieldId,
      label,
      groupCount: collectGroupCount(fieldId),
    });
  }

  return options;
}

function deduplicateVertices(raw: PolygonVertex[], minSpacingMeters = 0.05): PolygonVertex[] {
  const out: PolygonVertex[] = [];
  for (const v of raw) {
    const prev = out[out.length - 1];
    if (!prev || geodesicDistanceMeters(prev.lat, prev.lng, v.lat, v.lng) > minSpacingMeters) {
      out.push({ lat: v.lat, lng: v.lng });
    }
  }
  if (
    out.length > 2 &&
    geodesicDistanceMeters(out[0].lat, out[0].lng, out[out.length - 1].lat, out[out.length - 1].lng) <=
      minSpacingMeters
  ) {
    out.pop();
  }
  return out;
}

function orderRadialCCW(points: PolygonVertex[]): PolygonVertex[] {
  if (points.length < 3) return points;
  const originLat = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const originLng = points.reduce((s, p) => s + p.lng, 0) / points.length;
  const cosLat = Math.max(0.05, Math.cos((originLat * Math.PI) / 180));

  const sorted = [...points].sort((a, b) => {
    const ax = (a.lng - originLng) * cosLat;
    const ay = a.lat - originLat;
    const bx = (b.lng - originLng) * cosLat;
    const by = b.lat - originLat;
    const angA = Math.atan2(ay, ax);
    const angB = Math.atan2(by, bx);
    if (Math.abs(angA - angB) > 1e-10) return angA - angB;
    return Math.hypot(ax, ay) - Math.hypot(bx, by);
  });

  return sorted;
}

export function buildPolygonVerticesFromWaypoints(
  waypoints: Waypoint[],
  orderMode: PointsToPolygonOrderMode
): PolygonVertex[] {
  const uniqueRaw = deduplicateVertices(
    waypoints.map((w) => ({ lat: w.latitude, lng: w.longitude }))
  );
  if (uniqueRaw.length < 3) return [];

  let ordered: PolygonVertex[];
  if (orderMode === 'convex_hull') {
    ordered = computeConvexHullVertices(uniqueRaw);
  } else if (orderMode === 'radial_ccw') {
    ordered = orderRadialCCW(uniqueRaw);
  } else {
    ordered = uniqueRaw;
  }

  const finalVerts = deduplicateVertices(ordered).slice(0, 500);
  if (finalVerts.length < 3) return [];
  const area = geodesicPolygonAreaSqMeters(finalVerts);
  if (area <= 1e-4) return [];
  return finalVerts;
}

export function convertWaypointsToPolygons(
  options: ConvertWaypointsToPolygonsOptions
): Array<Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>> {
  const {
    waypoints,
    orderMode,
    groupByField = '',
    polygonName,
    strokeColor,
    fillColor,
    fillOpacity,
  } = options;

  if (!groupByField) {
    const vertices = buildPolygonVerticesFromWaypoints(waypoints, orderMode);
    if (vertices.length < 3) return [];

    const areaSqMeters = geodesicPolygonAreaSqMeters(vertices);
    const perimeterMeters = geodesicPolygonPerimeterMeters(vertices);
    const cleanName = polygonName?.trim() || `Points Polygon (${waypoints.length} pts)`;

    return [
      {
        id: generateDocId('poly'),
        name: cleanName,
        description: `Converted from ${waypoints.length} waypoints (${orderMode.replace('_', ' ')})`,
        strokeColor,
        fillColor,
        fillOpacity,
        vertices,
        areaSqMeters,
        perimeterMeters,
        visible: true,
      },
    ];
  }

  // Group by field value
  const groups = new Map<string, Waypoint[]>();
  for (const wp of waypoints) {
    const key = readWaypointGroupKey(wp, groupByField);
    if (!key) continue;
    const list = groups.get(key) || [];
    list.push(wp);
    groups.set(key, list);
  }

  const out: Array<Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>> = [];
  const basePrefix = polygonName?.trim();

  for (const [groupVal, groupWps] of groups.entries()) {
    if (groupWps.length < 3) continue;
    const vertices = buildPolygonVerticesFromWaypoints(groupWps, orderMode);
    if (vertices.length < 3) continue;

    const areaSqMeters = geodesicPolygonAreaSqMeters(vertices);
    const perimeterMeters = geodesicPolygonPerimeterMeters(vertices);
    const attrs: SurveyAttributesMap = {};
    if (groupByField.startsWith('attr:')) {
      attrs[groupByField.slice(5)] = groupVal;
    }

    out.push({
      id: generateDocId('poly'),
      name: basePrefix ? `${basePrefix} - ${groupVal}` : groupVal,
      description: `Converted from ${groupWps.length} waypoints (${groupVal})`,
      strokeColor,
      fillColor,
      fillOpacity,
      vertices,
      areaSqMeters,
      perimeterMeters,
      ...(Object.keys(attrs).length > 0 ? { attributes: attrs } : {}),
      visible: true,
    });
  }

  return out;
}

export function convertPolygonsToPolylines(
  options: ConvertPolygonsToPolylinesOptions
): Array<Omit<SurveyTrack, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>> {
  const {
    polygons,
    closeLoop,
    nameSuffix = 'Boundary',
    customSingleName,
    colorMode,
    customColor,
  } = options;

  const baseTs = Date.now();
  const suffixClean = nameSuffix.trim();

  return polygons
    .filter((p) => p.vertices.length >= 2)
    .map((poly, polyIdx) => {
      const pts: TrackPoint[] = poly.vertices.map((v, idx) => ({
        lat: v.lat,
        lng: v.lng,
        ele: null,
        timestamp: baseTs + polyIdx * 10000 + idx * 1000,
        speed: null,
      }));

      if (closeLoop && pts.length >= 2) {
        const first = pts[0];
        const last = pts[pts.length - 1];
        if (first.lat !== last.lat || first.lng !== last.lng) {
          pts.push({
            lat: first.lat,
            lng: first.lng,
            ele: null,
            timestamp: baseTs + polyIdx * 10000 + pts.length * 1000,
            speed: null,
          });
        }
      }

      const distanceMeters = trackDistanceMeters(pts);
      const startedAt = pts[0]?.timestamp ?? baseTs;
      const endedAt = pts[pts.length - 1]?.timestamp ?? startedAt;
      const lineName =
        polygons.length === 1 && customSingleName?.trim()
          ? customSingleName.trim()
          : suffixClean
            ? `${poly.name} ${suffixClean}`
            : `${poly.name} Line`;

      return {
        id: generateDocId('trk'),
        name: lineName.slice(0, 120),
        color: colorMode === 'preserve' ? poly.strokeColor : customColor,
        points: pts,
        distanceMeters,
        durationSeconds: Math.max(0, Math.round((endedAt - startedAt) / 1000)),
        startedAt,
        endedAt,
        ...(poly.attributes ? { attributes: { ...poly.attributes } } : {}),
        visible: true,
      };
    });
}

function normalizeHexColor(input: string | undefined, fallback = '#FACC15'): string {
  const trimmed = (input || '').trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9A-Fa-f]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

/**
 * Converts an open or looped path of coordinates into a clean closed polygon ring
 * safe for geodesic calculations and Firestore's 500-vertex limit.
 */
export function closePathToPolygonVertices(
  rawPoints: Array<{ lat: number; lng: number }>,
  maxVertices = 480
): PolygonVertex[] {
  const deduped: PolygonVertex[] = [];
  for (const pt of rawPoints) {
    if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
    const prev = deduped[deduped.length - 1];
    if (
      !prev ||
      geodesicDistanceMeters(prev.lat, prev.lng, pt.lat, pt.lng) >= 0.15
    ) {
      deduped.push({ lat: pt.lat, lng: pt.lng });
    }
  }

  // Drop explicit closing vertex if it snaps back onto the start point
  if (deduped.length >= 4) {
    const first = deduped[0];
    const last = deduped[deduped.length - 1];
    if (geodesicDistanceMeters(first.lat, first.lng, last.lat, last.lng) < 1.5) {
      deduped.pop();
    }
  }

  if (deduped.length < 3) return [];

  let sampled = deduped;
  if (deduped.length > maxVertices) {
    sampled = [];
    const step = (deduped.length - 1) / (maxVertices - 1);
    for (let i = 0; i < maxVertices; i++) {
      const idx = Math.min(deduped.length - 1, Math.round(i * step));
      const candidate = deduped[idx];
      const prev = sampled[sampled.length - 1];
      if (!prev || candidate.lat !== prev.lat || candidate.lng !== prev.lng) {
        sampled.push(candidate);
      }
    }
  }

  if (sampled.length < 3) return [];
  const area = geodesicPolygonAreaSqMeters(sampled);
  if (area <= 1e-4) return [];
  return sampled;
}

export function convertTracksToPolygons(
  options: ConvertTracksToPolygonsOptions
): Array<Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>> {
  const {
    tracks,
    nameSuffix = 'Area',
    customSingleName,
    strokeColorMode,
    customStrokeColor,
    fillColor,
    fillOpacity,
  } = options;

  const suffixClean = nameSuffix.trim();
  const safeFill = normalizeHexColor(fillColor, '#22C55E');
  const safeCustomStroke = normalizeHexColor(customStrokeColor, '#FACC15');

  const results: Array<Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>> = [];

  for (const trk of tracks) {
    const vertices = closePathToPolygonVertices(trk.points, 480);
    if (vertices.length < 3) continue;

    const areaSqMeters = geodesicPolygonAreaSqMeters(vertices);
    const perimeterMeters = geodesicPolygonPerimeterMeters(vertices);
    const polyName =
      tracks.length === 1 && customSingleName?.trim()
        ? customSingleName.trim()
        : suffixClean
          ? `${trk.name} ${suffixClean}`
          : `${trk.name} Polygon`;

    results.push({
      id: generateDocId('poly'),
      name: polyName.slice(0, 120),
      description: `Closed path from ${trk.name} (${vertices.length} vertices)`,
      strokeColor:
        strokeColorMode === 'preserve'
          ? normalizeHexColor(trk.color, '#FACC15')
          : safeCustomStroke,
      fillColor: safeFill,
      fillOpacity: Math.max(0.05, Math.min(0.9, fillOpacity)),
      vertices,
      areaSqMeters,
      perimeterMeters,
      ...(trk.attributes ? { attributes: { ...trk.attributes } } : {}),
      visible: true,
    });
  }

  return results;
}

