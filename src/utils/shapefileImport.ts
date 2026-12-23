import JSZip from 'jszip';
import proj4 from 'proj4';
import type {
  FeatureAttributeValue,
  ImageOverlayBounds,
  PolygonVertex,
  SurveyAttributesMap,
  SurveyPolygon,
  SurveyTrack,
  TrackPoint,
  Waypoint,
  WaypointSymbol,
} from '../types/gis';
import {
  generateDocId,
  geodesicPolygonAreaSqMeters,
  geodesicPolygonPerimeterMeters,
  trackDistanceMeters,
} from './gisMath';

export type CrsOverride =
  | { mode: 'auto' }
  | { mode: 'wgs84' }
  | { mode: 'web_mercator' }
  | { mode: 'utm'; zone: number; hemisphere: 'N' | 'S' };

export interface ParsedShapefileLayerSummary {
  layerName: string;
  sourceType: 'shp' | 'geojson' | 'esrijson' | 'arcgis_rest';
  crsLabel: string;
  waypointCount: number;
  polygonCount: number;
  trackCount: number;
  skippedCount: number;
  sampleFields: string[];
}

export interface ArcGisImportBundle {
  waypoints: Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[];
  polygons: Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[];
  tracks: Omit<SurveyTrack, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[];
  layers: ParsedShapefileLayerSummary[];
  bounds: ImageOverlayBounds | null;
  warnings: string[];
}

const VALID_SYMBOLS: WaypointSymbol[] = [
  'survey_point',
  'school',
  'river',
  'mountain',
  'bridge',
  'village',
  'observation_point',
  'sampling_point',
];

const POLY_PALETTE: Array<{ stroke: string; fill: string }> = [
  { stroke: '#FACC15', fill: '#22C55E' },
  { stroke: '#38BDF8', fill: '#0EA5E9' },
  { stroke: '#F97316', fill: '#F97316' },
  { stroke: '#EC4899', fill: '#EC4899' },
  { stroke: '#A855F7', fill: '#A855F7' },
];

const TRACK_PALETTE = ['#F97316', '#38BDF8', '#22C55E', '#EC4899', '#A855F7'];

const WGS84_PROJ4 = '+proj=longlat +datum=WGS84 +no_defs';
const WEB_MERCATOR_PROJ4 =
  '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs';

function sanitizeWaypointCode(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
  return cleaned.length >= 1 ? cleaned : fallback;
}

function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
    if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed}`;
  }
  return fallback;
}

function mapSymbol(raw: unknown): WaypointSymbol {
  if (typeof raw !== 'string') return 'survey_point';
  const norm = raw.trim().toLowerCase().replace(/\s+/g, '_');
  if (VALID_SYMBOLS.includes(norm as WaypointSymbol)) {
    return norm as WaypointSymbol;
  }
  if (/school|edu|campus|univ/.test(norm)) return 'school';
  if (/river|stream|creek|water|canal/.test(norm)) return 'river';
  if (/mount|peak|hill|summit|ridge/.test(norm)) return 'mountain';
  if (/bridge|culvert|overpass/.test(norm)) return 'bridge';
  if (/village|town|city|hamlet|settlement/.test(norm)) return 'village';
  if (/obs|view|lookout|station/.test(norm)) return 'observation_point';
  if (/sampl|soil|bore|well|test/.test(norm)) return 'sampling_point';
  return 'survey_point';
}

function normalizeFieldLookup(attrs: Record<string, unknown>): Map<string, unknown> {
  const map = new Map<string, unknown>();
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      map.set(k.trim().toUpperCase(), v);
    }
  }
  return map;
}

function pickAttr(lookup: Map<string, unknown>, candidates: string[]): string | null {
  for (const c of candidates) {
    const val = lookup.get(c);
    if (val !== undefined && val !== null) {
      const s = String(val).trim();
      if (s.length > 0) return s;
    }
  }
  return null;
}

function pickNumberAttr(lookup: Map<string, unknown>, candidates: string[]): number | null {
  for (const c of candidates) {
    const val = lookup.get(c);
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '') {
      const parsed = Number(val.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function formatExtraAttrs(attrs: Record<string, unknown>, baseDesc: string | null): string {
  const parts: string[] = [];
  if (baseDesc) parts.push(baseDesc);
  const skipKeys = new Set([
    'NAME',
    'NAME_EN',
    'TITLE',
    'LABEL',
    'DESC',
    'DESCRIPTIO',
    'DESCRIPTION',
    'CODE',
    'SYMBOL',
    'SHAPE_LENG',
    'SHAPE_AREA',
    'SHAPE__AREA',
    'SHAPE__LENGTH',
  ]);
  const extra: string[] = [];
  for (const [k, v] of Object.entries(attrs)) {
    if (skipKeys.has(k.toUpperCase())) continue;
    if (v === null || v === undefined) continue;
    const str = String(v).trim();
    if (!str) continue;
    extra.push(`${k}: ${str}`);
    if (extra.length >= 10) break;
  }
  if (extra.length > 0) {
    parts.push(extra.join(' | '));
  }
  return parts.join(' — ').slice(0, 1000);
}

function sanitizeImportedAttributes(attrs: Record<string, unknown>): SurveyAttributesMap | undefined {
  const out: SurveyAttributesMap = {};
  let count = 0;
  for (const [rawKey, rawVal] of Object.entries(attrs)) {
    if (count >= 40) break;
    const key = rawKey.trim().slice(0, 64);
    if (!key) continue;
    let val: FeatureAttributeValue = null;
    if (typeof rawVal === 'number') {
      val = Number.isFinite(rawVal) ? rawVal : null;
    } else if (typeof rawVal === 'boolean') {
      val = rawVal;
    } else if (typeof rawVal === 'string') {
      const trimmed = rawVal.trim();
      if (trimmed === '') {
        val = null;
      } else {
        val = trimmed.slice(0, 300);
      }
    } else if (rawVal === null || rawVal === undefined) {
      val = null;
    } else {
      val = String(rawVal).slice(0, 300);
    }
    out[key] = val;
    count += 1;
  }
  return count > 0 ? out : undefined;
}

// --- Coordinate Simplification for Firestore Limits ---
function perpendicularDist(p: { lat: number; lng: number }, a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-18) {
    return Math.hypot(p.lng - a.lng, p.lat - a.lat);
  }
  const t = Math.max(0, Math.min(1, ((p.lng - a.lng) * dx + (p.lat - a.lat) * dy) / lenSq));
  const px = a.lng + t * dx;
  const py = a.lat + t * dy;
  return Math.hypot(p.lng - px, p.lat - py);
}

function dpIndices(
  pts: ReadonlyArray<{ lat: number; lng: number }>,
  tol: number
): number[] {
  if (pts.length <= 2) return pts.map((_, i) => i);
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, pts.length - 1]];

  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;
    let maxDist = 0;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const d = perpendicularDist(pts[i], pts[start], pts[end]);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxIdx !== -1 && maxDist > tol) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) out.push(i);
  }
  return out;
}

function simplifyPolygonRing(vertices: PolygonVertex[], maxVertices = 480): PolygonVertex[] {
  // Remove closing duplicate and consecutive duplicates
  const deduped: PolygonVertex[] = [];
  for (const v of vertices) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.abs(prev.lat - v.lat) > 1e-9 || Math.abs(prev.lng - v.lng) > 1e-9) {
      deduped.push(v);
    }
  }
  if (
    deduped.length > 1 &&
    Math.abs(deduped[0].lat - deduped[deduped.length - 1].lat) <= 1e-9 &&
    Math.abs(deduped[0].lng - deduped[deduped.length - 1].lng) <= 1e-9
  ) {
    deduped.pop();
  }
  if (deduped.length <= maxVertices) return deduped;

  let lo = 1e-7;
  let hi = 0.05;
  let best = deduped;
  for (let iter = 0; iter < 18; iter++) {
    const mid = (lo + hi) / 2;
    const idxs = dpIndices(deduped, mid);
    const candidate = idxs.map((i) => deduped[i]);
    if (candidate.length <= maxVertices) {
      best = candidate;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  if (best.length > maxVertices) {
    const step = best.length / maxVertices;
    const sampled: PolygonVertex[] = [];
    for (let i = 0; i < maxVertices; i++) {
      sampled.push(best[Math.floor(i * step)]);
    }
    return sampled;
  }
  return best;
}

function simplifyTrackPath(points: TrackPoint[], maxPoints = 4500): TrackPoint[] {
  if (points.length <= maxPoints) return points;
  let lo = 1e-7;
  let hi = 0.05;
  let best = points;
  for (let iter = 0; iter < 16; iter++) {
    const mid = (lo + hi) / 2;
    const idxs = dpIndices(points, mid);
    const candidate = idxs.map((i) => points[i]);
    if (candidate.length <= maxPoints) {
      best = candidate;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  if (best.length > maxPoints) {
    const step = best.length / maxPoints;
    const sampled: TrackPoint[] = [];
    for (let i = 0; i < maxPoints; i++) {
      sampled.push(best[Math.floor(i * step)]);
    }
    return sampled;
  }
  return best;
}

// --- CRS Projection Resolution ---
interface CoordTransformer {
  label: string;
  toLatLng: (x: number, y: number) => { lat: number; lng: number } | null;
}

function parseWktParam(wkt: string, name: string): number | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`PARAMETER\\["${escaped}"\\s*,\\s*([-+0-9.eE]+)\\]`, 'i');
  const m = re.exec(wkt);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function parseWktLinearUnit(wkt: string): number {
  const projIdx = wkt.toUpperCase().lastIndexOf('UNIT[');
  if (projIdx < 0) return 1;
  const slice = wkt.slice(projIdx);
  const m = /UNIT\["[^"]+"\s*,\s*([-+0-9.eE]+)\]/i.exec(slice);
  if (!m) return 1;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function buildProj4FromEsriWkt(wkt: string): string | null {
  const clean = wkt.replace(/^\uFEFF/, '').trim();
  const upper = clean.toUpperCase();
  if (!upper.includes('PROJCS')) return null;

  const projMatch = /PROJECTION\["([^"]+)"\]/i.exec(clean);
  const projName = (projMatch?.[1] || '').toLowerCase();

  // Check explicit UTM zone in PROJCS name as fast reliable match
  const utmMatch = /UTM[_\s]+ZONE[_\s]+(\d{1,2})([NS])?/i.exec(clean);
  if (utmMatch && projName.includes('transverse_mercator')) {
    const zone = Math.min(60, Math.max(1, Number(utmMatch[1])));
    const south = utmMatch[2]?.toUpperCase() === 'S' || (parseWktParam(clean, 'False_Northing') ?? 0) >= 5_000_000;
    return `+proj=utm +zone=${zone} ${south ? '+south ' : ''}+datum=WGS84 +units=m +no_defs`;
  }

  const spMatch = /SPHEROID\["[^"]+"\s*,\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\]/i.exec(clean);
  const ellpsPart = spMatch
    ? `+a=${spMatch[1]} ${Number(spMatch[2]) > 0 ? `+rf=${spMatch[2]}` : `+b=${spMatch[1]}`}`
    : '+datum=WGS84';

  const lon0 = parseWktParam(clean, 'Central_Meridian') ?? parseWktParam(clean, 'Longitude_Of_Center') ?? 0;
  const lat0 = parseWktParam(clean, 'Latitude_Of_Origin') ?? parseWktParam(clean, 'Latitude_Of_Center') ?? 0;
  const lat1 = parseWktParam(clean, 'Standard_Parallel_1') ?? lat0;
  const lat2 = parseWktParam(clean, 'Standard_Parallel_2') ?? lat1;
  const k0 = parseWktParam(clean, 'Scale_Factor') ?? 1;
  const x0 = parseWktParam(clean, 'False_Easting') ?? 0;
  const y0 = parseWktParam(clean, 'False_Northing') ?? 0;
  const toMeter = parseWktLinearUnit(clean);
  const unitPart = Math.abs(toMeter - 1) < 1e-12 ? '+units=m' : `+to_meter=${toMeter}`;

  // Convert False Easting / Northing to meters when units are non-meter (proj4 expects x_0/y_0 in meters)
  const x0m = x0 * toMeter;
  const y0m = y0 * toMeter;

  let proj = '';
  if (projName.includes('transverse_mercator') || projName.includes('gauss_kruger')) {
    proj = `+proj=tmerc +lat_0=${lat0} +lon_0=${lon0} +k=${k0} +x_0=${x0m} +y_0=${y0m}`;
  } else if (projName.includes('lambert_conformal_conic')) {
    proj = `+proj=lcc +lat_1=${lat1} +lat_2=${lat2} +lat_0=${lat0} +lon_0=${lon0} +k_0=${k0} +x_0=${x0m} +y_0=${y0m}`;
  } else if (projName.includes('albers')) {
    proj = `+proj=aea +lat_1=${lat1} +lat_2=${lat2} +lat_0=${lat0} +lon_0=${lon0} +x_0=${x0m} +y_0=${y0m}`;
  } else if (projName.includes('cylindrical_equal_area')) {
    proj = `+proj=cea +lon_0=${lon0} +lat_ts=${lat1} +x_0=${x0m} +y_0=${y0m}`;
  } else if (projName.includes('sinusoidal')) {
    proj = `+proj=sinu +lon_0=${lon0} +x_0=${x0m} +y_0=${y0m}`;
  } else if (projName.includes('polyconic')) {
    proj = `+proj=poly +lat_0=${lat0} +lon_0=${lon0} +x_0=${x0m} +y_0=${y0m}`;
  } else if (projName.includes('lambert_azimuthal_equal_area')) {
    proj = `+proj=laea +lat_0=${lat0} +lon_0=${lon0} +x_0=${x0m} +y_0=${y0m}`;
  } else if (projName.includes('cassini')) {
    proj = `+proj=cass +lat_0=${lat0} +lon_0=${lon0} +x_0=${x0m} +y_0=${y0m}`;
  } else if (projName.includes('mercator')) {
    proj = `+proj=merc +lon_0=${lon0} +lat_ts=${lat1} +x_0=${x0m} +y_0=${y0m}`;
  } else if (projName.includes('hotine') || projName.includes('rectified_skew_orthomorphic')) {
    const az = parseWktParam(clean, 'Azimuth') ?? 0;
    const gamma = parseWktParam(clean, 'XY_Plane_Rotation') ?? az;
    proj = `+proj=omerc +lat_0=${lat0} +lonc=${lon0} +alpha=${az} +gamma=${gamma} +k=${k0} +x_0=${x0m} +y_0=${y0m}`;
  }

  if (!proj) return null;
  return `${proj} ${ellpsPart} ${unitPart} +towgs84=0,0,0 +no_defs`;
}

function createTransformer(
  prjText: string | null,
  crsOverride: CrsOverride,
  bboxHint?: { xmin: number; ymin: number; xmax: number; ymax: number }
): { transformer: CoordTransformer; warning?: string } {
  if (crsOverride.mode === 'wgs84') {
    return {
      transformer: {
        label: 'WGS84 (EPSG:4326) [Manual]',
        toLatLng: (x, y) => (Number.isFinite(x) && Number.isFinite(y) ? { lat: y, lng: x } : null),
      },
    };
  }

  if (crsOverride.mode === 'web_mercator') {
    const conv = proj4(WEB_MERCATOR_PROJ4, WGS84_PROJ4);
    return {
      transformer: {
        label: 'Web Mercator (EPSG:3857) [Manual]',
        toLatLng: (x, y) => {
          if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
          try {
            const [lng, lat] = conv.forward([x, y]);
            return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
          } catch {
            return null;
          }
        },
      },
    };
  }

  if (crsOverride.mode === 'utm') {
    const zone = Math.min(60, Math.max(1, Math.round(crsOverride.zone)));
    const projStr = `+proj=utm +zone=${zone} ${crsOverride.hemisphere === 'S' ? '+south ' : ''}+datum=WGS84 +units=m +no_defs`;
    const conv = proj4(projStr, WGS84_PROJ4);
    return {
      transformer: {
        label: `WGS84 UTM Zone ${zone}${crsOverride.hemisphere} [Manual]`,
        toLatLng: (x, y) => {
          if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
          try {
            const [lng, lat] = conv.forward([x, y]);
            return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
          } catch {
            return null;
          }
        },
      },
    };
  }

  // Auto mode: Inspect PRJ WKT
  if (prjText && prjText.replace(/^\uFEFF/, '').trim().length > 0) {
    const wkt = prjText.replace(/^\uFEFF/, '').trim();
    const upper = wkt.toUpperCase();

    if (
      upper.includes('WEB_MERCATOR') ||
      upper.includes('MERCATOR_AUXILIARY_SPHERE') ||
      upper.includes('3857') ||
      upper.includes('900913')
    ) {
      const conv = proj4(WEB_MERCATOR_PROJ4, WGS84_PROJ4);
      return {
        transformer: {
          label: 'Web Mercator (EPSG:3857)',
          toLatLng: (x, y) => {
            if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
            try {
              const [lng, lat] = conv.forward([x, y]);
              return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
            } catch {
              return null;
            }
          },
        },
      };
    }

    if (
      upper.startsWith('GEOGCS') &&
      (upper.includes('WGS_1984') || upper.includes('WGS 84') || upper.includes('4326'))
    ) {
      return {
        transformer: {
          label: 'WGS84 (EPSG:4326)',
          toLatLng: (x, y) => (Number.isFinite(x) && Number.isFinite(y) ? { lat: y, lng: x } : null),
        },
      };
    }

    try {
      const conv = proj4(wkt, WGS84_PROJ4);
      const nameMatch = /(?:PROJCS|GEOGCS|COMPD_CS)\["([^"]+)"/i.exec(wkt);
      const crsName = nameMatch ? nameMatch[1].replace(/_/g, ' ') : 'Projected CRS (.prj)';
      return {
        transformer: {
          label: crsName,
          toLatLng: (x, y) => {
            try {
              const [lng, lat] = conv.forward([x, y]);
              return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
            } catch {
              return null;
            }
          },
        },
      };
    } catch {
      const fallbackProj4 = buildProj4FromEsriWkt(wkt);
      if (fallbackProj4) {
        try {
          const conv = proj4(fallbackProj4, WGS84_PROJ4);
          const nameMatch = /(?:PROJCS|GEOGCS|COMPD_CS)\["([^"]+)"/i.exec(wkt);
          const crsName = nameMatch ? nameMatch[1].replace(/_/g, ' ') : 'Projected CRS (.prj)';
          return {
            transformer: {
              label: crsName,
              toLatLng: (x, y) => {
                try {
                  const [lng, lat] = conv.forward([x, y]);
                  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
                } catch {
                  return null;
                }
              },
            },
          };
        } catch {
          // Fall through to bbox heuristic below
        }
      }
    }
  }

  // No readable .prj: inspect bounding box
  if (bboxHint) {
    const looksGeographic =
      bboxHint.xmin >= -180.5 &&
      bboxHint.xmax <= 180.5 &&
      bboxHint.ymin >= -90.5 &&
      bboxHint.ymax <= 90.5;

    if (looksGeographic) {
      return {
        transformer: {
          label: 'Assumed WGS84 (No .prj)',
          toLatLng: (x, y) => (Number.isFinite(x) && Number.isFinite(y) ? { lat: y, lng: x } : null),
        },
        warning: prjText
          ? 'Could not parse .prj WKT; assumed WGS84 (EPSG:4326).'
          : 'No .prj file found; assumed WGS84 (EPSG:4326) from coordinate range.',
      };
    }

    const looksWebMercator =
      Math.abs(bboxHint.xmin) <= 20037509 &&
      Math.abs(bboxHint.xmax) <= 20037509 &&
      Math.abs(bboxHint.ymin) <= 20037509 &&
      Math.abs(bboxHint.ymax) <= 20037509 &&
      (Math.abs(bboxHint.xmin) > 180 || Math.abs(bboxHint.ymax) > 90);

    if (looksWebMercator) {
      const conv = proj4(WEB_MERCATOR_PROJ4, WGS84_PROJ4);
      return {
        transformer: {
          label: 'Auto Web Mercator (No .prj)',
          toLatLng: (x, y) => {
            if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
            try {
              const [lng, lat] = conv.forward([x, y]);
              return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
            } catch {
              return null;
            }
          },
        },
        warning:
          'No valid .prj found and coordinates exceed +/-180 deg; auto-projected from Web Mercator (EPSG:3857). Switch CRS override if this is UTM.',
      };
    }
  }

  return {
    transformer: {
      label: 'WGS84 Fallback',
      toLatLng: (x, y) => (Number.isFinite(x) && Number.isFinite(y) ? { lat: y, lng: x } : null),
    },
    warning: 'Could not determine CRS from .prj; please select UTM or Web Mercator override if features appear misplaced.',
  };
}

// --- Binary DBF Parser ---
function normalizeEncoding(cpgText: string | null): string {
  if (!cpgText) return 'utf-8';
  const raw = cpgText.replace(/^\uFEFF/, '').trim().toLowerCase();
  if (!raw) return 'utf-8';
  if (raw === 'utf8' || raw === 'utf-8' || raw === '65001') return 'utf-8';
  if (raw === '1252' || raw === 'cp1252' || raw === 'windows-1252' || raw === 'ansi 1252') return 'windows-1252';
  if (raw === 'latin1' || raw === 'iso-8859-1' || raw === 'iso8859-1' || raw === '8859-1') {
    return 'iso-8859-1';
  }
  if (/^\d{4}$/.test(raw)) return `windows-${raw}`;
  return raw;
}

function makeDecoder(encoding: string): TextDecoder {
  try {
    return new TextDecoder(encoding);
  } catch {
    return new TextDecoder('utf-8');
  }
}

interface ParsedDbf {
  fieldNames: string[];
  records: Array<Record<string, unknown> | null>;
}

function parseDbfBuffer(buffer: ArrayBuffer, cpgText: string | null): ParsedDbf {
  if (buffer.byteLength < 32) return { fieldNames: [], records: [] };
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  const numRecords = view.getUint32(4, true);
  const headerLength = view.getUint16(8, true);
  const recordLength = view.getUint16(10, true);
  if (headerLength < 33 || recordLength < 1 || headerLength > buffer.byteLength) {
    return { fieldNames: [], records: [] };
  }

  const decoder = makeDecoder(normalizeEncoding(cpgText));
  const asciiDecoder = new TextDecoder('ascii');

  interface FieldDef {
    name: string;
    type: string;
    length: number;
  }

  const fields: FieldDef[] = [];
  let off = 32;
  while (off + 32 <= headerLength && bytes[off] !== 0x0d) {
    const nameSlice = bytes.subarray(off, off + 11);
    const nullIdx = nameSlice.indexOf(0);
    const name = asciiDecoder
      .decode(nullIdx >= 0 ? nameSlice.subarray(0, nullIdx) : nameSlice)
      .trim();
    const type = String.fromCharCode(bytes[off + 11]);
    const length = bytes[off + 16];
    if (length > 0) {
      fields.push({ name: name || `FIELD_${fields.length + 1}`, type, length });
    }
    off += 32;
  }

  const records: Array<Record<string, unknown> | null> = [];
  let recOff = headerLength;

  for (let r = 0; r < numRecords && recOff + recordLength <= bytes.length; r++) {
    const deletedFlag = bytes[recOff];
    if (deletedFlag === 0x2a) {
      records.push(null);
      recOff += recordLength;
      continue;
    }

    const row: Record<string, unknown> = {};
    let fOff = recOff + 1;
    for (const f of fields) {
      const slice = bytes.subarray(fOff, Math.min(bytes.length, fOff + f.length));
      const rawText = decoder.decode(slice).replace(/\0/g, '').trim();
      if (f.type === 'N' || f.type === 'F') {
        if (rawText === '' || /^\*+$/.test(rawText)) {
          row[f.name] = null;
        } else {
          const num = Number(rawText);
          row[f.name] = Number.isFinite(num) ? num : rawText;
        }
      } else if (f.type === 'L') {
        const up = rawText.toUpperCase();
        row[f.name] = up === 'T' || up === 'Y' ? true : up === 'F' || up === 'N' ? false : null;
      } else {
        row[f.name] = rawText;
      }
      fOff += f.length;
    }
    records.push(row);
    recOff += recordLength;
  }

  return {
    fieldNames: fields.map((f) => f.name),
    records,
  };
}

// --- Planar signed area for ESRI Shapefile ring outer/hole classification ---
function ringSignedAreaRaw(ring: Array<{ x: number; y: number }>): number {
  if (ring.length < 3) return 0;
  const x0 = ring[0].x;
  const y0 = ring[0].y;
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area += (a.x - x0) * (b.y - y0) - (b.x - x0) * (a.y - y0);
  }
  return area / 2;
}

function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function sanitizeElevation(z: unknown): number | null {
  if (typeof z !== 'number' || !Number.isFinite(z)) return null;
  if (z === -9999 || z < -12000 || z > 100000) return null;
  return z;
}

function sanitizeTemperature(t: unknown): number | null {
  if (typeof t !== 'number' || !Number.isFinite(t)) return null;
  if (t === -9999 || t < -120 || t > 120) return null;
  return t;
}

function sampleShpRecordsBbox(
  view: DataView,
  byteLength: number
): { xmin: number; ymin: number; xmax: number; ymax: number } | undefined {
  let xmin = Infinity;
  let ymin = Infinity;
  let xmax = -Infinity;
  let ymax = -Infinity;
  let count = 0;
  let offset = 100;

  while (offset + 8 <= byteLength && count < 200) {
    const contentLenWords = view.getInt32(offset + 4, false);
    const contentBytes = contentLenWords * 2;
    const recStart = offset + 8;
    if (contentLenWords <= 0 || recStart + contentBytes > byteLength) break;

    const shapeType = view.getInt32(recStart, true);
    if ((shapeType === 1 || shapeType === 11 || shapeType === 21) && contentBytes >= 20) {
      const x = view.getFloat64(recStart + 4, true);
      const y = view.getFloat64(recStart + 12, true);
      if (Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) < 1e20 && Math.abs(y) < 1e20) {
        xmin = Math.min(xmin, x);
        ymin = Math.min(ymin, y);
        xmax = Math.max(xmax, x);
        ymax = Math.max(ymax, y);
        count++;
      }
    } else if (
      [3, 5, 8, 13, 15, 18, 23, 25, 28].includes(shapeType) &&
      contentBytes >= 36
    ) {
      const rXmin = view.getFloat64(recStart + 4, true);
      const rYmin = view.getFloat64(recStart + 12, true);
      const rXmax = view.getFloat64(recStart + 20, true);
      const rYmax = view.getFloat64(recStart + 28, true);
      if (
        Number.isFinite(rXmin) &&
        Number.isFinite(rYmin) &&
        Number.isFinite(rXmax) &&
        Number.isFinite(rYmax) &&
        Math.abs(rXmin) < 1e20 &&
        Math.abs(rXmax) < 1e20
      ) {
        xmin = Math.min(xmin, rXmin);
        ymin = Math.min(ymin, rYmin);
        xmax = Math.max(xmax, rXmax);
        ymax = Math.max(ymax, rYmax);
        count++;
      }
    }
    offset = recStart + contentBytes;
  }

  return count > 0 ? { xmin, ymin, xmax, ymax } : undefined;
}

// --- Binary SHP Parser ---
interface ShpParsedOutput {
  waypoints: Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[];
  polygons: Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[];
  tracks: Omit<SurveyTrack, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[];
  crsLabel: string;
  skippedCount: number;
  sampleFields: string[];
  warnings: string[];
}

function parseSingleShapefile(
  layerName: string,
  shpBuffer: ArrayBuffer,
  dbfBuffer: ArrayBuffer | null,
  prjText: string | null,
  cpgText: string | null,
  crsOverride: CrsOverride,
  colorIndex: number
): ShpParsedOutput {
  const warnings: string[] = [];
  if (shpBuffer.byteLength < 100) {
    throw new Error(`${layerName}.shp is too small to be a valid ESRI Shapefile.`);
  }

  const view = new DataView(shpBuffer);
  const fileCode = view.getInt32(0, false);
  if (fileCode !== 9994) {
    throw new Error(`${layerName}.shp is not a valid ESRI Shapefile (header code ${fileCode}).`);
  }

  const hdrXmin = view.getFloat64(36, true);
  const hdrYmin = view.getFloat64(44, true);
  const hdrXmax = view.getFloat64(52, true);
  const hdrYmax = view.getFloat64(60, true);
  const headerBboxValid =
    Number.isFinite(hdrXmin) &&
    Number.isFinite(hdrYmin) &&
    Number.isFinite(hdrXmax) &&
    Number.isFinite(hdrYmax) &&
    hdrXmin <= hdrXmax &&
    hdrYmin <= hdrYmax &&
    Math.abs(hdrXmin) < 1e20 &&
    Math.abs(hdrXmax) < 1e20 &&
    !(hdrXmin === 0 && hdrYmin === 0 && hdrXmax === 0 && hdrYmax === 0);

  const bboxHint = headerBboxValid
    ? { xmin: hdrXmin, ymin: hdrYmin, xmax: hdrXmax, ymax: hdrYmax }
    : sampleShpRecordsBbox(view, shpBuffer.byteLength);

  const { transformer, warning: crsWarning } = createTransformer(prjText, crsOverride, bboxHint);
  if (crsWarning) warnings.push(`${layerName}: ${crsWarning}`);

  const dbfData: ParsedDbf = dbfBuffer
    ? parseDbfBuffer(dbfBuffer, cpgText)
    : { fieldNames: [], records: [] };

  const waypoints: Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[] = [];
  const polygons: Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[] = [];
  const tracks: Omit<SurveyTrack, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[] = [];

  const polyColor = POLY_PALETTE[colorIndex % POLY_PALETTE.length];
  const trkColor = TRACK_PALETTE[colorIndex % TRACK_PALETTE.length];

  let skippedCount = 0;
  let offset = 100;
  let recIdx = 0;
  const nowBase = Date.now();

  while (offset + 8 <= shpBuffer.byteLength) {
    const contentLenWords = view.getInt32(offset + 4, false);
    const contentBytes = contentLenWords * 2;
    const recStart = offset + 8;

    if (contentLenWords <= 0 || recStart + contentBytes > shpBuffer.byteLength) {
      break;
    }

    const shapeType = view.getInt32(recStart, true);
    const attrs = dbfData.records[recIdx] ?? {};
    const lookup = normalizeFieldLookup(attrs);

    const featNameBase =
      pickAttr(lookup, [
        'NAME',
        'NAME_EN',
        'LABEL',
        'TITLE',
        'PARCEL',
        'PARCEL_ID',
        'PLOT_NO',
        'ROAD_NAME',
        'SITE_NAME',
        'FEATURE',
      ]) || `${layerName} #${recIdx + 1}`;
    const baseDesc = pickAttr(lookup, [
      'DESCRIPTION',
      'DESCRIPTIO',
      'DESC',
      'NOTES',
      'REMARKS',
      'COMMENT',
      'COMMENTS',
      'TYPE',
      'CLASS',
      'CATEGORY',
    ]);
    const fullDesc = formatExtraAttrs(attrs, baseDesc);
    const cleanAttrs = sanitizeImportedAttributes(attrs);

    if (shapeType === 0) {
      // Null shape: keep DBF index aligned, ignore geometry
    } else if (shapeType === 1 || shapeType === 11 || shapeType === 21) {
      // Point / PointZ / PointM
      if (contentBytes >= 20) {
        const x = view.getFloat64(recStart + 4, true);
        const y = view.getFloat64(recStart + 12, true);
        const zRaw =
          shapeType === 11 && contentBytes >= 28 ? view.getFloat64(recStart + 20, true) : null;
        const pt = transformer.toLatLng(x, y);

        if (pt && isValidLatLng(pt.lat, pt.lng)) {
          const dbfElev = pickNumberAttr(lookup, ['ELEV_M', 'ELEVATION', 'ELEV', 'ELE', 'ALTITUDE', 'ALT', 'Z']);
          const zValid =
            zRaw !== null && Number.isFinite(zRaw) && zRaw > -12000 && zRaw < 100000 && zRaw !== -9999
              ? zRaw
              : null;
          const elev = dbfElev ?? zValid;

          const codeCandidate =
            pickAttr(lookup, ['CODE', 'WP_CODE', 'PT_CODE', 'POINT_ID', 'ID', 'FID', 'OBJECTID']) ||
            `SHP${String(waypoints.length + 1).padStart(3, '0')}`;

          const tempAttr = pickNumberAttr(lookup, ['TEMP_C', 'TEMPERATURE_C', 'TEMPERATURE', 'TEMP', 'T_C']);
          const tempC = sanitizeTemperature(tempAttr);

          waypoints.push({
            id: generateDocId('wp'),
            code: sanitizeWaypointCode(codeCandidate, `SHP${String(waypoints.length + 1).padStart(3, '0')}`),
            name: featNameBase.slice(0, 120),
            description: fullDesc,
            symbol: mapSymbol(pickAttr(lookup, ['SYMBOL', 'SYM', 'TYPE', 'CATEGORY'])),
            latitude: pt.lat,
            longitude: pt.lng,
            elevation: elev !== null && elev >= -12000 && elev <= 100000 ? elev : null,
            temperatureC: tempC,
            accuracy: null,
            source: 'manual',
            ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
          });
        } else {
          skippedCount++;
        }
      }
    } else if (shapeType === 8 || shapeType === 18 || shapeType === 28) {
      // MultiPoint / MultiPointZ / MultiPointM
      if (contentBytes >= 40) {
        const numPoints = view.getInt32(recStart + 36, true);
        let ptOff = recStart + 40;
        const zStart = ptOff + numPoints * 16 + 16; // after points + Zrange[2]

        for (let i = 0; i < numPoints && ptOff + 16 <= recStart + contentBytes; i++) {
          const x = view.getFloat64(ptOff, true);
          const y = view.getFloat64(ptOff + 8, true);
          ptOff += 16;

          const zRaw =
            shapeType === 18 && zStart + (i + 1) * 8 <= recStart + contentBytes
              ? view.getFloat64(zStart + i * 8, true)
              : null;
          const zValid =
            zRaw !== null && Number.isFinite(zRaw) && zRaw > -12000 && zRaw < 100000 && zRaw !== -9999
              ? zRaw
              : null;

          const pt = transformer.toLatLng(x, y);
          if (pt && isValidLatLng(pt.lat, pt.lng)) {
            const label = numPoints > 1 ? `${featNameBase} (${i + 1})` : featNameBase;
            waypoints.push({
              id: generateDocId('wp'),
              code: sanitizeWaypointCode(
                `SHP${String(waypoints.length + 1).padStart(3, '0')}`,
                `SHP${waypoints.length + 1}`
              ),
              name: label.slice(0, 120),
              description: fullDesc,
              symbol: mapSymbol(pickAttr(lookup, ['SYMBOL', 'SYM', 'TYPE', 'CATEGORY'])),
              latitude: pt.lat,
              longitude: pt.lng,
              elevation: zValid,
              temperatureC: sanitizeTemperature(
                pickNumberAttr(lookup, ['TEMP_C', 'TEMPERATURE_C', 'TEMPERATURE', 'TEMP', 'T_C'])
              ),
              accuracy: null,
              source: 'manual',
              ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
            });
          } else {
            skippedCount++;
          }
        }
      }
    } else if (shapeType === 3 || shapeType === 13 || shapeType === 23) {
      // PolyLine / PolyLineZ / PolyLineM -> Tracks
      if (contentBytes >= 44) {
        const numParts = view.getInt32(recStart + 36, true);
        const numPoints = view.getInt32(recStart + 40, true);
        const partsOff = recStart + 44;
        const ptsOff = partsOff + numParts * 4;

        if (numParts > 0 && numPoints >= 2 && ptsOff + numPoints * 16 <= recStart + contentBytes) {
          const partStarts: number[] = [];
          for (let p = 0; p < numParts; p++) {
            partStarts.push(view.getInt32(partsOff + p * 4, true));
          }

          const zBaseOff =
            shapeType === 13 ? ptsOff + numPoints * 16 + 16 : -1;

          const rawColor = pickAttr(lookup, ['COLOR', 'STROKE', 'LINE_COLOR']);
          const color = sanitizeHexColor(rawColor, trkColor);

          for (let p = 0; p < numParts; p++) {
            const startIdx = Math.max(0, Math.min(numPoints, partStarts[p]));
            const rawEnd = p + 1 < numParts ? partStarts[p + 1] : numPoints;
            const endIdx = Math.max(startIdx, Math.min(numPoints, rawEnd));
            const partPts: TrackPoint[] = [];

            for (let i = startIdx; i < endIdx; i++) {
              const pOff = ptsOff + i * 16;
              const x = view.getFloat64(pOff, true);
              const y = view.getFloat64(pOff + 8, true);
              const pt = transformer.toLatLng(x, y);
              if (pt && isValidLatLng(pt.lat, pt.lng)) {
                let zVal: number | null = null;
                if (zBaseOff > 0 && zBaseOff + (i + 1) * 8 <= recStart + contentBytes) {
                  const zr = view.getFloat64(zBaseOff + i * 8, true);
                  if (Number.isFinite(zr) && zr > -12000 && zr < 100000 && zr !== -9999) {
                    zVal = zr;
                  }
                }
                partPts.push({
                  lat: pt.lat,
                  lng: pt.lng,
                  ele: zVal,
                  timestamp: nowBase + i * 1000,
                  speed: null,
                });
              }
            }

            if (partPts.length >= 2) {
              const simplified = simplifyTrackPath(partPts, 4500);
              const dist = trackDistanceMeters(simplified);
              const trkName = numParts > 1 ? `${featNameBase} (Part ${p + 1})` : featNameBase;
              tracks.push({
                id: generateDocId('trk'),
                name: trkName.slice(0, 120),
                color,
                points: simplified,
                distanceMeters: dist,
                durationSeconds: Math.max(0, simplified.length - 1),
                startedAt: simplified[0].timestamp,
                endedAt: simplified[simplified.length - 1].timestamp,
                ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
              });
            } else {
              skippedCount++;
            }
          }
        }
      }
    } else if (shapeType === 5 || shapeType === 15 || shapeType === 25) {
      // Polygon / PolygonZ / PolygonM
      if (contentBytes >= 44) {
        const numParts = view.getInt32(recStart + 36, true);
        const numPoints = view.getInt32(recStart + 40, true);
        const partsOff = recStart + 44;
        const ptsOff = partsOff + numParts * 4;

        if (numParts > 0 && numPoints >= 3 && ptsOff + numPoints * 16 <= recStart + contentBytes) {
          const partStarts: number[] = [];
          for (let p = 0; p < numParts; p++) {
            partStarts.push(view.getInt32(partsOff + p * 4, true));
          }

          const rawRings: Array<{ ringXY: Array<{ x: number; y: number }>; vertices: PolygonVertex[] }> = [];
          for (let p = 0; p < numParts; p++) {
            const startIdx = Math.max(0, Math.min(numPoints, partStarts[p]));
            const rawEnd = p + 1 < numParts ? partStarts[p + 1] : numPoints;
            const endIdx = Math.max(startIdx, Math.min(numPoints, rawEnd));
            const ringXY: Array<{ x: number; y: number }> = [];
            const vertices: PolygonVertex[] = [];

            for (let i = startIdx; i < endIdx; i++) {
              const pOff = ptsOff + i * 16;
              const x = view.getFloat64(pOff, true);
              const y = view.getFloat64(pOff + 8, true);
              ringXY.push({ x, y });
              const pt = transformer.toLatLng(x, y);
              if (pt && isValidLatLng(pt.lat, pt.lng)) {
                vertices.push(pt);
              }
            }
            if (vertices.length >= 3) {
              rawRings.push({ ringXY, vertices });
            }
          }

          // ESRI Shapefile outer rings normally have negative signed area (clockwise); holes have positive.
          // Detect dominant orientation from the largest-area ring so CCW-exported shapefiles also keep outer rings.
          let candidateRings = rawRings;
          if (rawRings.length > 1) {
            let maxAbs = -1;
            let dominantSign = -1;
            for (const r of rawRings) {
              const s = ringSignedAreaRaw(r.ringXY);
              if (Math.abs(s) > maxAbs) {
                maxAbs = Math.abs(s);
                dominantSign = s >= 0 ? 1 : -1;
              }
            }
            const matching = rawRings.filter((r) => {
              const s = ringSignedAreaRaw(r.ringXY);
              return dominantSign < 0 ? s < 0 : s > 0;
            });
            if (matching.length > 0) {
              candidateRings = matching;
            }
          }

          const strokeColor = sanitizeHexColor(
            pickAttr(lookup, ['STROKE', 'STROKE_CLR', 'COLOR']),
            polyColor.stroke
          );
          const fillColor = sanitizeHexColor(
            pickAttr(lookup, ['FILL', 'FILL_COLOR', 'COLOR']),
            polyColor.fill
          );

          let partCounter = 0;
          for (const r of candidateRings) {
            const simplified = simplifyPolygonRing(r.vertices, 480);
            if (simplified.length < 3) {
              skippedCount++;
              continue;
            }
            partCounter++;
            const areaSqMeters = geodesicPolygonAreaSqMeters(simplified);
            const perimeterMeters = geodesicPolygonPerimeterMeters(simplified);
            const polyName =
              candidateRings.length > 1
                ? `${featNameBase} (Part ${partCounter})`
                : featNameBase;

            polygons.push({
              id: generateDocId('poly'),
              name: polyName.slice(0, 120),
              description: fullDesc,
              strokeColor,
              fillColor,
              fillOpacity: 0.28,
              vertices: simplified,
              areaSqMeters,
              perimeterMeters,
              ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
            });
          }
        }
      }
    }

    offset = recStart + contentBytes;
    recIdx++;
  }

  return {
    waypoints,
    polygons,
    tracks,
    crsLabel: transformer.label,
    skippedCount,
    sampleFields: dbfData.fieldNames.slice(0, 8),
    warnings,
  };
}

// --- GeoJSON & EsriJSON Parsers (for ArcGIS Online / REST / Exported JSON) ---
function parseGeoJsonCollection(
  layerName: string,
  json: unknown,
  sourceType: 'geojson' | 'arcgis_rest',
  colorIndex: number
): ShpParsedOutput {
  const waypoints: Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[] = [];
  const polygons: Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[] = [];
  const tracks: Omit<SurveyTrack, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[] = [];
  const warnings: string[] = [];
  const sampleFieldSet = new Set<string>();
  let skippedCount = 0;

  const polyColor = POLY_PALETTE[colorIndex % POLY_PALETTE.length];
  const trkColor = TRACK_PALETTE[colorIndex % TRACK_PALETTE.length];
  const nowBase = Date.now();

  const fc = json as { type?: string; features?: Array<{ geometry?: any; properties?: Record<string, unknown> }> };
  const rawFeatures =
    fc?.type === 'FeatureCollection' && Array.isArray(fc.features)
      ? fc.features
      : fc?.type === 'Feature'
        ? [fc as any]
        : [];

  rawFeatures.forEach((feat, idx) => {
    const geom = feat?.geometry;
    const attrs = (feat?.properties && typeof feat.properties === 'object' ? feat.properties : {}) as Record<
      string,
      unknown
    >;
    Object.keys(attrs)
      .slice(0, 8)
      .forEach((k) => sampleFieldSet.add(k));
    if (!geom || !geom.type) {
      skippedCount++;
      return;
    }

    const lookup = normalizeFieldLookup(attrs);
    const featNameBase =
      pickAttr(lookup, ['NAME', 'NAME_EN', 'LABEL', 'TITLE', 'PARCEL', 'PARCEL_ID', 'ROAD_NAME', 'SITE_NAME']) ||
      `${layerName} #${idx + 1}`;
    const baseDesc = pickAttr(lookup, ['DESCRIPTION', 'DESC', 'NOTES', 'REMARKS', 'TYPE', 'CLASS']);
    const fullDesc = formatExtraAttrs(attrs, baseDesc);
    const cleanAttrs = sanitizeImportedAttributes(attrs);

    const pushPoint = (coord: number[], subIdx?: number) => {
      if (!Array.isArray(coord) || coord.length < 2) {
        skippedCount++;
        return;
      }
      const [lng, lat, z] = coord;
      if (!isValidLatLng(lat, lng)) {
        skippedCount++;
        return;
      }
      const label = subIdx !== undefined ? `${featNameBase} (${subIdx + 1})` : featNameBase;
      const codeRaw =
        pickAttr(lookup, ['CODE', 'WP_CODE', 'ID', 'OBJECTID', 'FID']) ||
        `ARC${String(waypoints.length + 1).padStart(3, '0')}`;
      const elev =
        typeof z === 'number' && Number.isFinite(z) && z >= -12000 && z <= 100000
          ? z
          : pickNumberAttr(lookup, ['ELEV_M', 'MSL_ELEVATION_M', 'MSL', 'ELEVATION', 'ELEV', 'ALT']);
      const tempC = sanitizeTemperature(
        pickNumberAttr(lookup, ['TEMP_C', 'TEMPERATURE_C', 'TEMPERATURE', 'TEMP', 'T_C'])
      );

      waypoints.push({
        id: generateDocId('wp'),
        code: sanitizeWaypointCode(codeRaw, `ARC${waypoints.length + 1}`),
        name: label.slice(0, 120),
        description: fullDesc,
        symbol: mapSymbol(pickAttr(lookup, ['SYMBOL', 'SYM', 'TYPE', 'CATEGORY'])),
        latitude: lat,
        longitude: lng,
        elevation: elev !== null && elev >= -12000 && elev <= 100000 ? elev : null,
        temperatureC: tempC,
        accuracy: null,
        source: 'manual',
        ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
      });
    };

    const pushLine = (coords: number[][], subIdx?: number) => {
      if (!Array.isArray(coords)) {
        skippedCount++;
        return;
      }
      const pts: TrackPoint[] = [];
      coords.forEach((c, pIdx) => {
        if (!Array.isArray(c) || c.length < 2) return;
        const [lng, lat, z] = c;
        if (isValidLatLng(lat, lng)) {
          pts.push({
            lat,
            lng,
            ele: typeof z === 'number' && Number.isFinite(z) ? z : null,
            timestamp: nowBase + pIdx * 1000,
            speed: null,
          });
        }
      });
      if (pts.length < 2) {
        skippedCount++;
        return;
      }
      const simplified = simplifyTrackPath(pts, 4500);
      tracks.push({
        id: generateDocId('trk'),
        name: (subIdx !== undefined ? `${featNameBase} (Part ${subIdx + 1})` : featNameBase).slice(0, 120),
        color: sanitizeHexColor(pickAttr(lookup, ['COLOR', 'STROKE']), trkColor),
        points: simplified,
        distanceMeters: trackDistanceMeters(simplified),
        durationSeconds: Math.max(0, simplified.length - 1),
        startedAt: simplified[0].timestamp,
        endedAt: simplified[simplified.length - 1].timestamp,
        ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
      });
    };

    const pushPolygonRings = (rings: number[][][], subIdx?: number) => {
      if (!Array.isArray(rings) || rings.length === 0 || !Array.isArray(rings[0])) return;
      const outer = rings[0]
        .filter((c) => Array.isArray(c) && c.length >= 2 && isValidLatLng(c[1], c[0]))
        .map((c) => ({ lat: c[1], lng: c[0] }));
      const simplified = simplifyPolygonRing(outer, 480);
      if (simplified.length < 3) {
        skippedCount++;
        return;
      }
      polygons.push({
        id: generateDocId('poly'),
        name: (subIdx !== undefined ? `${featNameBase} (Part ${subIdx + 1})` : featNameBase).slice(0, 120),
        description: fullDesc,
        strokeColor: sanitizeHexColor(pickAttr(lookup, ['STROKE', 'COLOR']), polyColor.stroke),
        fillColor: sanitizeHexColor(pickAttr(lookup, ['FILL', 'FILL_COLOR', 'COLOR']), polyColor.fill),
        fillOpacity: 0.28,
        vertices: simplified,
        areaSqMeters: geodesicPolygonAreaSqMeters(simplified),
        perimeterMeters: geodesicPolygonPerimeterMeters(simplified),
        ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
      });
    };

    switch (geom.type) {
      case 'Point':
        if (Array.isArray(geom.coordinates)) pushPoint(geom.coordinates);
        break;
      case 'MultiPoint':
        if (Array.isArray(geom.coordinates)) {
          geom.coordinates.forEach((c: number[], i: number) => pushPoint(c, i));
        }
        break;
      case 'LineString':
        if (Array.isArray(geom.coordinates)) pushLine(geom.coordinates);
        break;
      case 'MultiLineString':
        if (Array.isArray(geom.coordinates)) {
          geom.coordinates.forEach((line: number[][], i: number) => pushLine(line, i));
        }
        break;
      case 'Polygon':
        if (Array.isArray(geom.coordinates)) pushPolygonRings(geom.coordinates);
        break;
      case 'MultiPolygon':
        if (Array.isArray(geom.coordinates)) {
          geom.coordinates.forEach((polyRings: number[][][], i: number) => pushPolygonRings(polyRings, i));
        }
        break;
      default:
        skippedCount++;
    }
  });

  return {
    waypoints,
    polygons,
    tracks,
    crsLabel: 'WGS84 (GeoJSON)',
    skippedCount,
    sampleFields: Array.from(sampleFieldSet).slice(0, 8),
    warnings,
  };
}

function parseEsriJsonCollection(
  layerName: string,
  json: any,
  crsOverride: CrsOverride,
  colorIndex: number
): ShpParsedOutput {
  const waypoints: Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[] = [];
  const polygons: Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[] = [];
  const tracks: Omit<SurveyTrack, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[] = [];
  const warnings: string[] = [];
  const sampleFieldSet = new Set<string>();
  let skippedCount = 0;

  const wkid = json?.spatialReference?.latestWkid ?? json?.spatialReference?.wkid;
  const wkt = typeof json?.spatialReference?.wkt === 'string' ? json.spatialReference.wkt : null;
  let effectiveCrs: CrsOverride = crsOverride;
  if (crsOverride.mode === 'auto') {
    if (wkid === 3857 || wkid === 102100 || wkid === 102113) {
      effectiveCrs = { mode: 'web_mercator' };
    } else if (wkid === 4326) {
      effectiveCrs = { mode: 'wgs84' };
    }
  }
  const { transformer } = createTransformer(wkt, effectiveCrs);

  const polyColor = POLY_PALETTE[colorIndex % POLY_PALETTE.length];
  const trkColor = TRACK_PALETTE[colorIndex % TRACK_PALETTE.length];
  const nowBase = Date.now();

  const features = Array.isArray(json?.features) ? json.features : [];
  features.forEach((feat: any, idx: number) => {
    const geom = feat?.geometry;
    const attrs = (feat?.attributes && typeof feat.attributes === 'object' ? feat.attributes : {}) as Record<
      string,
      unknown
    >;
    Object.keys(attrs)
      .slice(0, 8)
      .forEach((k) => sampleFieldSet.add(k));
    if (!geom) {
      skippedCount++;
      return;
    }

    const lookup = normalizeFieldLookup(attrs);
    const featNameBase =
      pickAttr(lookup, ['NAME', 'LABEL', 'TITLE', 'PARCEL', 'PARCEL_ID', 'ROAD_NAME', 'SITE_NAME']) ||
      `${layerName} #${idx + 1}`;
    const baseDesc = pickAttr(lookup, ['DESCRIPTION', 'DESC', 'NOTES', 'REMARKS', 'TYPE', 'CLASS']);
    const fullDesc = formatExtraAttrs(attrs, baseDesc);
    const cleanAttrs = sanitizeImportedAttributes(attrs);

    if (typeof geom.x === 'number' && typeof geom.y === 'number') {
      const pt = transformer.toLatLng(geom.x, geom.y);
      if (pt && isValidLatLng(pt.lat, pt.lng)) {
        const codeRaw =
          pickAttr(lookup, ['CODE', 'WP_CODE', 'ID', 'OBJECTID', 'FID']) ||
          `ARC${String(waypoints.length + 1).padStart(3, '0')}`;
        waypoints.push({
          id: generateDocId('wp'),
          code: sanitizeWaypointCode(codeRaw, `ARC${waypoints.length + 1}`),
          name: featNameBase.slice(0, 120),
          description: fullDesc,
          symbol: mapSymbol(pickAttr(lookup, ['SYMBOL', 'SYM', 'TYPE', 'CATEGORY'])),
          latitude: pt.lat,
          longitude: pt.lng,
          elevation: sanitizeElevation(geom.z),
          temperatureC: sanitizeTemperature(
            pickNumberAttr(lookup, ['TEMP_C', 'TEMPERATURE_C', 'TEMPERATURE', 'TEMP', 'T_C'])
          ),
          accuracy: null,
          source: 'manual',
          ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
        });
      } else {
        skippedCount++;
      }
    } else if (Array.isArray(geom.points)) {
      geom.points.forEach((c: number[], i: number) => {
        const pt = transformer.toLatLng(c[0], c[1]);
        if (pt && isValidLatLng(pt.lat, pt.lng)) {
          waypoints.push({
            id: generateDocId('wp'),
            code: sanitizeWaypointCode(`ARC${waypoints.length + 1}`, `ARC${waypoints.length + 1}`),
            name: `${featNameBase} (${i + 1})`.slice(0, 120),
            description: fullDesc,
            symbol: mapSymbol(pickAttr(lookup, ['SYMBOL', 'SYM', 'TYPE', 'CATEGORY'])),
            latitude: pt.lat,
            longitude: pt.lng,
            elevation: sanitizeElevation(c[2]),
            temperatureC: sanitizeTemperature(
              pickNumberAttr(lookup, ['TEMP_C', 'TEMPERATURE_C', 'TEMPERATURE', 'TEMP', 'T_C'])
            ),
            accuracy: null,
            source: 'manual',
            ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
          });
        } else {
          skippedCount++;
        }
      });
    } else if (Array.isArray(geom.paths)) {
      geom.paths.forEach((path: number[][], pIdx: number) => {
        const pts: TrackPoint[] = [];
        path.forEach((c, cIdx) => {
          const pt = transformer.toLatLng(c[0], c[1]);
          if (pt && isValidLatLng(pt.lat, pt.lng)) {
            pts.push({
              lat: pt.lat,
              lng: pt.lng,
              ele: typeof c[2] === 'number' && Number.isFinite(c[2]) ? c[2] : null,
              timestamp: nowBase + cIdx * 1000,
              speed: null,
            });
          }
        });
        if (pts.length >= 2) {
          const simplified = simplifyTrackPath(pts, 4500);
          tracks.push({
            id: generateDocId('trk'),
            name: (geom.paths.length > 1 ? `${featNameBase} (Part ${pIdx + 1})` : featNameBase).slice(0, 120),
            color: sanitizeHexColor(pickAttr(lookup, ['COLOR', 'STROKE']), trkColor),
            points: simplified,
            distanceMeters: trackDistanceMeters(simplified),
            durationSeconds: Math.max(0, simplified.length - 1),
            startedAt: simplified[0].timestamp,
            endedAt: simplified[simplified.length - 1].timestamp,
            ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
          });
        } else {
          skippedCount++;
        }
      });
    } else if (Array.isArray(geom.rings)) {
      const rawRings: Array<{ ringXY: Array<{ x: number; y: number }>; vertices: PolygonVertex[] }> = [];
      for (const ring of geom.rings as number[][][]) {
        const ringXY: Array<{ x: number; y: number }> = [];
        const vertices: PolygonVertex[] = [];
        for (const c of ring) {
          ringXY.push({ x: c[0], y: c[1] });
          const pt = transformer.toLatLng(c[0], c[1]);
          if (pt && isValidLatLng(pt.lat, pt.lng)) vertices.push(pt);
        }
        if (vertices.length >= 3) rawRings.push({ ringXY, vertices });
      }
      // EsriJSON outer rings are clockwise (negative signed area)
      const outerRings = rawRings.filter((r) => ringSignedAreaRaw(r.ringXY) < 0);
      const chosen = outerRings.length > 0 ? outerRings : rawRings.slice(0, 1);
      chosen.forEach((r, rIdx) => {
        const simplified = simplifyPolygonRing(r.vertices, 480);
        if (simplified.length >= 3) {
          polygons.push({
            id: generateDocId('poly'),
            name: (chosen.length > 1 ? `${featNameBase} (Part ${rIdx + 1})` : featNameBase).slice(0, 120),
            description: fullDesc,
            strokeColor: sanitizeHexColor(pickAttr(lookup, ['STROKE', 'COLOR']), polyColor.stroke),
            fillColor: sanitizeHexColor(pickAttr(lookup, ['FILL', 'COLOR']), polyColor.fill),
            fillOpacity: 0.28,
            vertices: simplified,
            areaSqMeters: geodesicPolygonAreaSqMeters(simplified),
            perimeterMeters: geodesicPolygonPerimeterMeters(simplified),
            ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
          });
        } else {
          skippedCount++;
        }
      });
    }
  });

  return {
    waypoints,
    polygons,
    tracks,
    crsLabel: transformer.label,
    skippedCount,
    sampleFields: Array.from(sampleFieldSet).slice(0, 8),
    warnings,
  };
}

// --- Bounds Helper ---
function computeBundleBounds(
  waypoints: ArcGisImportBundle['waypoints'],
  polygons: ArcGisImportBundle['polygons'],
  tracks: ArcGisImportBundle['tracks']
): ImageOverlayBounds | null {
  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;
  let count = 0;

  const pushPt = (lat: number, lng: number) => {
    if (!isValidLatLng(lat, lng)) return;
    north = Math.max(north, lat);
    south = Math.min(south, lat);
    east = Math.max(east, lng);
    west = Math.min(west, lng);
    count++;
  };

  for (const w of waypoints) pushPt(w.latitude, w.longitude);
  for (const p of polygons) {
    for (const v of p.vertices) pushPt(v.lat, v.lng);
  }
  for (const t of tracks) {
    for (const pt of t.points) pushPt(pt.lat, pt.lng);
  }

  if (count === 0) return null;
  if (Math.abs(north - south) < 1e-4) {
    north = Math.min(89.9, north + 0.002);
    south = Math.max(-89.9, south - 0.002);
  }
  if (Math.abs(east - west) < 1e-4) {
    east = Math.min(179.9, east + 0.002);
    west = Math.max(-179.9, west - 0.002);
  }
  return { north, south, east, west };
}

function finalizeBundle(
  results: Array<{ layerName: string; sourceType: ParsedShapefileLayerSummary['sourceType']; out: ShpParsedOutput }>
): ArcGisImportBundle {
  const waypoints: ArcGisImportBundle['waypoints'] = [];
  const polygons: ArcGisImportBundle['polygons'] = [];
  const tracks: ArcGisImportBundle['tracks'] = [];
  const layers: ParsedShapefileLayerSummary[] = [];
  const warnings: string[] = [];

  for (const item of results) {
    waypoints.push(...item.out.waypoints);
    polygons.push(...item.out.polygons);
    tracks.push(...item.out.tracks);
    warnings.push(...item.out.warnings);
    layers.push({
      layerName: item.layerName,
      sourceType: item.sourceType,
      crsLabel: item.out.crsLabel,
      waypointCount: item.out.waypoints.length,
      polygonCount: item.out.polygons.length,
      trackCount: item.out.tracks.length,
      skippedCount: item.out.skippedCount,
      sampleFields: item.out.sampleFields,
    });
  }

  return {
    waypoints,
    polygons,
    tracks,
    layers,
    bounds: computeBundleBounds(waypoints, polygons, tracks),
    warnings,
  };
}

// --- ZIP & Companion File Grouping ---
interface CompanionGroup {
  stemName: string;
  shp?: ArrayBuffer;
  dbf?: ArrayBuffer;
  prj?: string;
  cpg?: string;
}

function splitStemAndExt(path: string): { key: string; displayName: string; ext: string } {
  const clean = path.replace(/\\/g, '/');
  const dotIdx = clean.lastIndexOf('.');
  if (dotIdx <= 0) return { key: clean.toLowerCase(), displayName: clean, ext: '' };
  const withoutExt = clean.slice(0, dotIdx);
  const ext = clean.slice(dotIdx + 1).toLowerCase();
  const baseName = withoutExt.split('/').pop() || withoutExt;
  return {
    key: withoutExt.toLowerCase(),
    displayName: baseName,
    ext,
  };
}

export async function parseShapefileZipBuffer(
  zipBuffer: ArrayBuffer,
  crsOverride: CrsOverride = { mode: 'auto' }
): Promise<ArcGisImportBundle> {
  const zip = await JSZip.loadAsync(zipBuffer);
  const groups = new Map<string, CompanionGroup>();
  const jsonEntries: Array<{ name: string; text: string }> = [];

  const entries = Object.values(zip.files).filter(
    (f) => !f.dir && !f.name.startsWith('__MACOSX') && !f.name.split('/').pop()?.startsWith('.')
  );

  for (const entry of entries) {
    const { key, displayName, ext } = splitStemAndExt(entry.name);
    if (ext === 'geojson' || ext === 'json') {
      jsonEntries.push({ name: displayName, text: await entry.async('string') });
      continue;
    }
    if (!['shp', 'dbf', 'prj', 'cpg'].includes(ext)) continue;

    let grp = groups.get(key);
    if (!grp) {
      grp = { stemName: displayName };
      groups.set(key, grp);
    }

    if (ext === 'shp') grp.shp = await entry.async('arraybuffer');
    else if (ext === 'dbf') grp.dbf = await entry.async('arraybuffer');
    else if (ext === 'prj') grp.prj = await entry.async('string');
    else if (ext === 'cpg') grp.cpg = await entry.async('string');
  }

  const results: Array<{
    layerName: string;
    sourceType: ParsedShapefileLayerSummary['sourceType'];
    out: ShpParsedOutput;
  }> = [];

  let colorIdx = 0;
  for (const grp of groups.values()) {
    if (!grp.shp) continue;
    const out = parseSingleShapefile(
      grp.stemName,
      grp.shp,
      grp.dbf ?? null,
      grp.prj ?? null,
      grp.cpg ?? null,
      crsOverride,
      colorIdx++
    );
    results.push({ layerName: grp.stemName, sourceType: 'shp', out });
  }

  for (const je of jsonEntries) {
    try {
      const parsed = JSON.parse(je.text);
      if (parsed?.type === 'FeatureCollection' || parsed?.type === 'Feature') {
        const out = parseGeoJsonCollection(je.name, parsed, 'geojson', colorIdx++);
        results.push({ layerName: je.name, sourceType: 'geojson', out });
      } else if (Array.isArray(parsed?.features)) {
        const out = parseEsriJsonCollection(je.name, parsed, crsOverride, colorIdx++);
        results.push({ layerName: je.name, sourceType: 'esrijson', out });
      }
    } catch {
      // Skip non-geographic JSON metadata
    }
  }

  if (results.length === 0) {
    throw new Error('No .shp shapefile layer found inside the ZIP archive.');
  }

  return finalizeBundle(results);
}

export async function parseArcGisFiles(
  fileList: FileList | File[],
  crsOverride: CrsOverride = { mode: 'auto' }
): Promise<ArcGisImportBundle> {
  const files = Array.from(fileList);
  if (files.length === 0) {
    throw new Error('Please choose a .shp shapefile (with optional .dbf/.prj/.cpg) or .zip archive.');
  }

  const allResults: Array<{
    layerName: string;
    sourceType: ParsedShapefileLayerSummary['sourceType'];
    out: ShpParsedOutput;
  }> = [];

  const zipBundles: ArcGisImportBundle[] = [];
  const looseGroups = new Map<string, CompanionGroup>();
  let colorIdx = 0;

  for (const file of files) {
    const { key, displayName, ext } = splitStemAndExt(file.name);
    if (ext === 'zip') {
      const zipBundle = await parseShapefileZipBuffer(await file.arrayBuffer(), crsOverride);
      zipBundles.push(zipBundle);
      continue;
    }

    if (ext === 'geojson' || ext === 'json') {
      const parsed = JSON.parse(await file.text());
      if (parsed?.type === 'FeatureCollection' || parsed?.type === 'Feature') {
        const out = parseGeoJsonCollection(displayName, parsed, 'geojson', colorIdx++);
        allResults.push({ layerName: displayName, sourceType: 'geojson', out });
      } else if (Array.isArray(parsed?.features)) {
        const out = parseEsriJsonCollection(displayName, parsed, crsOverride, colorIdx++);
        allResults.push({ layerName: displayName, sourceType: 'esrijson', out });
      } else {
        throw new Error(`${file.name} does not contain valid GeoJSON or ArcGIS EsriJSON features.`);
      }
      continue;
    }

    if (['shp', 'dbf', 'prj', 'cpg'].includes(ext)) {
      let grp = looseGroups.get(key);
      if (!grp) {
        grp = { stemName: displayName };
        looseGroups.set(key, grp);
      }
      if (ext === 'shp') grp.shp = await file.arrayBuffer();
      else if (ext === 'dbf') grp.dbf = await file.arrayBuffer();
      else if (ext === 'prj') grp.prj = await file.text();
      else if (ext === 'cpg') grp.cpg = await file.text();
    }
  }

  // Pair orphan .dbf/.prj/.cpg files cleanly when user picked files with differing stems (e.g. copy suffixes)
  const shpGroups = Array.from(looseGroups.values()).filter((g) => Boolean(g.shp));
  const orphanGroups = Array.from(looseGroups.values()).filter((g) => !g.shp);

  if (shpGroups.length === 1 && orphanGroups.length > 0) {
    const target = shpGroups[0];
    for (const orphan of orphanGroups) {
      if (!target.dbf && orphan.dbf) target.dbf = orphan.dbf;
      if (!target.prj && orphan.prj) target.prj = orphan.prj;
      if (!target.cpg && orphan.cpg) target.cpg = orphan.cpg;
    }
  } else if (shpGroups.length > 1 && orphanGroups.length > 0) {
    const normStem = (name: string) =>
      name
        .toLowerCase()
        .replace(/\s*\(\d+\)\s*$/, '')
        .replace(/[_\s-]+copy\d*$/i, '')
        .trim();
    for (const orphan of orphanGroups) {
      const oKey = normStem(orphan.stemName);
      const exactMatch = shpGroups.find((g) => normStem(g.stemName) === oKey);
      if (exactMatch) {
        if (!exactMatch.dbf && orphan.dbf) exactMatch.dbf = orphan.dbf;
        if (!exactMatch.prj && orphan.prj) exactMatch.prj = orphan.prj;
        if (!exactMatch.cpg && orphan.cpg) exactMatch.cpg = orphan.cpg;
      } else if (orphanGroups.length === 1) {
        // Shared .prj or .cpg for multi-layer folder
        for (const grp of shpGroups) {
          if (!grp.prj && orphan.prj) grp.prj = orphan.prj;
          if (!grp.cpg && orphan.cpg) grp.cpg = orphan.cpg;
        }
      }
    }
  } else if (shpGroups.length === 0 && orphanGroups.length > 0 && zipBundles.length === 0) {
    throw new Error(
      `Selected ${orphanGroups.map((o) => o.stemName).join(', ')}, but no .shp geometry file is loaded yet. Please add the .shp file.`
    );
  }

  for (const grp of shpGroups) {
    if (!grp.shp) continue;
    const out = parseSingleShapefile(
      grp.stemName,
      grp.shp,
      grp.dbf ?? null,
      grp.prj ?? null,
      grp.cpg ?? null,
      crsOverride,
      colorIdx++
    );
    allResults.push({ layerName: grp.stemName, sourceType: 'shp', out });
  }

  if (allResults.length === 0 && zipBundles.length === 1) {
    return zipBundles[0];
  }

  if (allResults.length === 0 && zipBundles.length === 0) {
    throw new Error('No supported shapefile (.shp, .dbf, .prj, .cpg, .zip) or GeoJSON/EsriJSON files were found.');
  }

  const looseBundle = allResults.length > 0 ? finalizeBundle(allResults) : null;
  const combinedWaypoints = [
    ...zipBundles.flatMap((b) => b.waypoints),
    ...(looseBundle?.waypoints ?? []),
  ];
  const combinedPolygons = [
    ...zipBundles.flatMap((b) => b.polygons),
    ...(looseBundle?.polygons ?? []),
  ];
  const combinedTracks = [
    ...zipBundles.flatMap((b) => b.tracks),
    ...(looseBundle?.tracks ?? []),
  ];
  const combinedLayers = [
    ...zipBundles.flatMap((b) => b.layers),
    ...(looseBundle?.layers ?? []),
  ];
  const combinedWarnings = [
    ...zipBundles.flatMap((b) => b.warnings),
    ...(looseBundle?.warnings ?? []),
  ];

  return {
    waypoints: combinedWaypoints,
    polygons: combinedPolygons,
    tracks: combinedTracks,
    layers: combinedLayers,
    bounds: computeBundleBounds(combinedWaypoints, combinedPolygons, combinedTracks),
    warnings: combinedWarnings,
  };
}

// --- Direct ArcGIS Online / ArcGIS REST Importer ---
function extractArcGisItemId(url: URL): string | null {
  const idParam = url.searchParams.get('id');
  if (idParam && /^[a-f0-9]{32}$/i.test(idParam)) return idParam;
  const pathMatch = /\/items\/([a-f0-9]{32})/i.exec(url.pathname);
  return pathMatch ? pathMatch[1] : null;
}

async function queryArcGisFeatureLayer(
  layerBaseUrl: string,
  crsOverride: CrsOverride
): Promise<ArcGisImportBundle> {
  const cleanBase = layerBaseUrl.replace(/\/+$/, '').replace(/\/query$/i, '');

  // Fetch layer metadata if possible
  let layerName = 'ArcGIS Layer';
  let supportsGeoJson = true;
  try {
    const metaRes = await fetch(`${cleanBase}?f=json`);
    if (metaRes.ok) {
      const meta = await metaRes.json();
      if (typeof meta?.name === 'string' && meta.name.trim()) {
        layerName = meta.name.trim();
      }
      if (typeof meta?.supportedQueryFormats === 'string') {
        supportsGeoJson = meta.supportedQueryFormats.toLowerCase().includes('geojson');
      }
    }
  } catch {
    // Non-fatal metadata lookup
  }

  const queryParams = new URLSearchParams({
    where: '1=1',
    outFields: '*',
    outSR: '4326',
    returnGeometry: 'true',
    resultRecordCount: '1000',
    f: supportsGeoJson ? 'geojson' : 'json',
  });

  const queryRes = await fetch(`${cleanBase}/query?${queryParams.toString()}`);
  if (!queryRes.ok) {
    throw new Error(`ArcGIS REST query failed (${queryRes.status} ${queryRes.statusText}).`);
  }
  const data = await queryRes.json();
  if (data?.error) {
    throw new Error(data.error.message || 'ArcGIS layer returned an error.');
  }

  if (data?.type === 'FeatureCollection' && Array.isArray(data.features)) {
    const out = parseGeoJsonCollection(layerName, data, 'arcgis_rest', 0);
    if (data.exceededTransferLimit) {
      out.warnings.push('ArcGIS layer exceeded single-query limit (1,000 features imported).');
    }
    return finalizeBundle([{ layerName, sourceType: 'arcgis_rest', out }]);
  }

  if (Array.isArray(data?.features)) {
    const out = parseEsriJsonCollection(layerName, data, crsOverride, 0);
    if (data.exceededTransferLimit) {
      out.warnings.push('ArcGIS layer exceeded single-query limit (1,000 features imported).');
    }
    return finalizeBundle([{ layerName, sourceType: 'arcgis_rest', out }]);
  }

  throw new Error('ArcGIS layer returned no spatial features.');
}

export async function fetchAndParseArcGisUrl(
  rawUrl: string,
  crsOverride: CrsOverride = { mode: 'auto' }
): Promise<ArcGisImportBundle> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Enter an ArcGIS Shapefile ZIP URL, ArcGIS Online item URL, or FeatureServer URL.');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format. Include https://...');
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS URLs are supported.');
  }

  // Case 1: ArcGIS Online / Portal Item page or /sharing/rest/content/items/<id>
  const itemId = extractArcGisItemId(parsedUrl);
  if (itemId && !/\/(FeatureServer|MapServer)/i.test(parsedUrl.pathname)) {
    const portalOrigin = `${parsedUrl.protocol}//${parsedUrl.host}`;
    const itemMetaUrl = `${portalOrigin}/sharing/rest/content/items/${itemId}?f=json`;
    const metaRes = await fetch(itemMetaUrl);
    if (!metaRes.ok) {
      throw new Error(`Could not load ArcGIS item metadata (${metaRes.status}). Check public sharing.`);
    }
    const meta = await metaRes.json();
    if (meta?.error) {
      throw new Error(meta.error.message || 'ArcGIS item access denied or private.');
    }

    const itemType = String(meta?.type || '').toLowerCase();
    if (itemType.includes('shapefile') || String(meta?.name || '').toLowerCase().endsWith('.zip')) {
      const dataRes = await fetch(`${portalOrigin}/sharing/rest/content/items/${itemId}/data`);
      if (!dataRes.ok) {
        throw new Error(`Failed to download Shapefile archive (${dataRes.status}).`);
      }
      return parseShapefileZipBuffer(await dataRes.arrayBuffer(), crsOverride);
    }

    if (typeof meta?.url === 'string' && /(FeatureServer|MapServer)/i.test(meta.url)) {
      return fetchAndParseArcGisUrl(meta.url, crsOverride);
    }

    // Fallback: check if data endpoint returns ZIP or GeoJSON
    const dataRes = await fetch(`${portalOrigin}/sharing/rest/content/items/${itemId}/data`);
    if (dataRes.ok) {
      const ctype = (dataRes.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('zip') || ctype.includes('octet-stream')) {
        return parseShapefileZipBuffer(await dataRes.arrayBuffer(), crsOverride);
      }
      const txt = await dataRes.text();
      const parsed = JSON.parse(txt);
      const out = parseGeoJsonCollection(meta?.title || 'ArcGIS Item', parsed, 'arcgis_rest', 0);
      return finalizeBundle([{ layerName: meta?.title || 'ArcGIS Item', sourceType: 'arcgis_rest', out }]);
    }
    throw new Error(`Unsupported ArcGIS item type "${meta?.type || 'Unknown'}".`);
  }

  // Case 2: ArcGIS REST FeatureServer / MapServer
  if (/\/(FeatureServer|MapServer)(\/\d+)?(\/query)?\/?$/i.test(parsedUrl.pathname)) {
    const cleanPath = parsedUrl.pathname.replace(/\/+$/, '');
    if (/\/(FeatureServer|MapServer)$/i.test(cleanPath)) {
      // Service root -> inspect layers[0]
      const svcRes = await fetch(`${parsedUrl.origin}${cleanPath}?f=json`);
      if (!svcRes.ok) {
        throw new Error(`Could not inspect ArcGIS service layers (${svcRes.status}).`);
      }
      const svc = await svcRes.json();
      const firstLayer = Array.isArray(svc?.layers) ? svc.layers[0] : null;
      if (!firstLayer || firstLayer.id === undefined) {
        throw new Error('No vector layers found in this ArcGIS service.');
      }
      return queryArcGisFeatureLayer(`${parsedUrl.origin}${cleanPath}/${firstLayer.id}`, crsOverride);
    }
    return queryArcGisFeatureLayer(`${parsedUrl.origin}${cleanPath}`, crsOverride);
  }

  // Case 3: Direct query URL or ZIP / GeoJSON URL
  const res = await fetch(trimmed);
  if (!res.ok) {
    throw new Error(`Download failed (${res.status} ${res.statusText}).`);
  }
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isZipUrl = /\.zip(\?|$)/i.test(trimmed) || contentType.includes('zip') || contentType.includes('octet-stream');

  if (isZipUrl) {
    return parseShapefileZipBuffer(await res.arrayBuffer(), crsOverride);
  }

  const json = await res.json();
  const urlName = decodeURIComponent(parsedUrl.pathname.split('/').pop() || 'ArcGIS Layer').replace(/\.\w+$/, '');
  if (json?.type === 'FeatureCollection' || json?.type === 'Feature') {
    const out = parseGeoJsonCollection(urlName, json, 'arcgis_rest', 0);
    return finalizeBundle([{ layerName: urlName, sourceType: 'arcgis_rest', out }]);
  }
  if (Array.isArray(json?.features)) {
    const out = parseEsriJsonCollection(urlName, json, crsOverride, 0);
    return finalizeBundle([{ layerName: urlName, sourceType: 'arcgis_rest', out }]);
  }

  throw new Error('URL did not return a Shapefile (.zip), GeoJSON, or ArcGIS FeatureServer response.');
}
