import type { CoordFormat, PolygonVertex, TrackPoint, Waypoint } from '../types/gis';

// WGS84 Ellipsoid Constants
const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_B = WGS84_A * (1 - WGS84_F);
const WGS84_AUTHALIC_R = 6371007.181; // WGS84 authalic sphere radius in meters
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Computes geodesic distance between two WGS84 points in meters using Vincenty's inverse formula,
 * with Haversine fallback for nearly antipodal points.
 */
export function geodesicDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  if (lat1 === lat2 && lon1 === lon2) return 0;

  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const L = (lon2 - lon1) * DEG_TO_RAD;

  const U1 = Math.atan((1 - WGS84_F) * Math.tan(phi1));
  const U2 = Math.atan((1 - WGS84_F) * Math.tan(phi2));
  const sinU1 = Math.sin(U1);
  const cosU1 = Math.cos(U1);
  const sinU2 = Math.sin(U2);
  const cosU2 = Math.cos(U2);

  let lambda = L;
  let lambdaP = 2 * Math.PI;
  let iterLimit = 100;
  let cosSqAlpha = 0;
  let sinSigma = 0;
  let cos2SigmaM = 0;
  let cosSigma = 0;
  let sigma = 0;

  while (Math.abs(lambda - lambdaP) > 1e-12 && --iterLimit > 0) {
    const sinLambda = Math.sin(lambda);
    const cosLambda = Math.cos(lambda);
    sinSigma = Math.sqrt(
      cosU2 * sinLambda * (cosU2 * sinLambda) +
        (cosU1 * sinU2 - sinU1 * cosU2 * cosLambda) *
          (cosU1 * sinU2 - sinU1 * cosU2 * cosLambda)
    );
    if (sinSigma === 0) return 0;
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
    cosSqAlpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cosSqAlpha !== 0 ? cosSigma - (2 * sinU1 * sinU2) / cosSqAlpha : 0;
    const C = (WGS84_F / 16) * cosSqAlpha * (4 + WGS84_F * (4 - 3 * cosSqAlpha));
    lambdaP = lambda;
    lambda =
      L +
      (1 - C) *
        WGS84_F *
        sinAlpha *
        (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
  }

  if (iterLimit === 0) {
    // Haversine fallback
    const dLat = (lat2 - lat1) * DEG_TO_RAD;
    const dLon = (lon2 - lon1) * DEG_TO_RAD;
    const a = Math.min(
      1,
      Math.max(
        0,
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
      )
    );
    return 2 * WGS84_AUTHALIC_R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  }

  const uSq = (cosSqAlpha * (WGS84_A * WGS84_A - WGS84_B * WGS84_B)) / (WGS84_B * WGS84_B);
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const deltaSigma =
    B *
    sinSigma *
    (cos2SigmaM +
      (B / 4) *
        (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) -
          (B / 6) *
            cos2SigmaM *
            (-3 + 4 * sinSigma * sinSigma) *
            (-3 + 4 * cos2SigmaM * cos2SigmaM)));

  return WGS84_B * A * (sigma - deltaSigma);
}

/**
 * Computes geodesic polygon area in square meters using Chamberlain & Duquette's
 * spherical excess formula over the WGS84 authalic sphere.
 */
export function geodesicPolygonAreaSqMeters(vertices: PolygonVertex[]): number {
  if (vertices.length < 3) return 0;

  let total = 0;
  const len = vertices.length;
  for (let i = 0; i < len; i++) {
    const p1 = vertices[i];
    const p2 = vertices[(i + 1) % len];
    const lon1 = p1.lng * DEG_TO_RAD;
    const lon2 = p2.lng * DEG_TO_RAD;
    const lat1 = p1.lat * DEG_TO_RAD;
    const lat2 = p2.lat * DEG_TO_RAD;
    total += (lon2 - lon1) * (2 + Math.sin(lat1) + Math.sin(lat2));
  }

  const area = Math.abs((total * WGS84_AUTHALIC_R * WGS84_AUTHALIC_R) / 2);
  return Number.isFinite(area) ? area : 0;
}

/**
 * Computes closed polygon perimeter in meters using WGS84 geodesic segment lengths.
 */
export function geodesicPolygonPerimeterMeters(vertices: PolygonVertex[]): number {
  if (vertices.length < 2) return 0;
  let perimeter = 0;
  for (let i = 0; i < vertices.length; i++) {
    const curr = vertices[i];
    const next = vertices[(i + 1) % vertices.length];
    if (vertices.length === 2 && i === 1) break;
    const d = geodesicDistanceMeters(curr.lat, curr.lng, next.lat, next.lng);
    if (Number.isFinite(d)) perimeter += d;
  }
  return Number.isFinite(perimeter) ? perimeter : 0;
}

/**
 * Computes total path distance for a GPS track in meters.
 */
export function trackDistanceMeters(points: TrackPoint[]): number {
  if (points.length < 2) return 0;
  let dist = 0;
  for (let i = 1; i < points.length; i++) {
    const d = geodesicDistanceMeters(
      points[i - 1].lat,
      points[i - 1].lng,
      points[i].lat,
      points[i].lng
    );
    if (Number.isFinite(d)) dist += d;
  }
  return Number.isFinite(dist) ? dist : 0;
}

/**
 * Computes polygon visual centroid for map label placement.
 */
export function polygonCentroid(vertices: PolygonVertex[]): PolygonVertex | null {
  if (vertices.length === 0) return null;
  let sumLat = 0;
  let sumLng = 0;
  for (const v of vertices) {
    sumLat += v.lat;
    sumLng += v.lng;
  }
  return {
    lat: sumLat / vertices.length,
    lng: sumLng / vertices.length,
  };
}

/**
 * Forward azimuth bearing (0°–360°) from point 1 to point 2.
 */
export function forwardBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dLambda = (lon2 - lon1) * DEG_TO_RAD;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const theta = Math.atan2(y, x) * RAD_TO_DEG;
  return (theta + 360) % 360;
}

const CARDINALS = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
];

export function headingToCardinal(degrees: number | null): string {
  if (degrees === null || Number.isNaN(degrees)) return '---';
  const normalized = ((degrees % 360) + 360) % 360;
  const idx = Math.round(normalized / 22.5) % 16;
  return CARDINALS[idx];
}

export function formatAreaMetrics(sqMeters: number) {
  return {
    sqMeters,
    hectares: sqMeters / 10_000,
    acres: sqMeters / 4046.8564224,
    sqKm: sqMeters / 1_000_000,
  };
}

export function formatCompactArea(sqMeters: number): string {
  if (sqMeters < 10_000) {
    return `${sqMeters.toLocaleString(undefined, { maximumFractionDigits: 1 })} m²`;
  }
  if (sqMeters < 1_000_000) {
    return `${(sqMeters / 10_000).toFixed(2)} ha`;
  }
  return `${(sqMeters / 1_000_000).toFixed(3)} km²`;
}

export function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${meters.toFixed(1)} m`;
  }
  return `${(meters / 1000).toFixed(3)} km`;
}

export function formatDistanceMulti(meters: number) {
  const safe = Number.isFinite(meters) && meters > 0 ? meters : 0;
  return {
    meters: safe,
    km: safe / 1000,
    feet: safe * 3.280839895,
    miles: safe / 1609.344,
  };
}

export interface PolylineSegmentMetric {
  index: number;
  lengthMeters: number;
  bearingDeg: number;
  cardinal: string;
  midLat: number;
  midLng: number;
}

export function polylineTotalLengthMeters(
  points: ReadonlyArray<{ lat: number; lng: number }>
): number {
  if (points.length < 2) return 0;
  let dist = 0;
  for (let i = 1; i < points.length; i++) {
    const d = geodesicDistanceMeters(
      points[i - 1].lat,
      points[i - 1].lng,
      points[i].lat,
      points[i].lng
    );
    if (Number.isFinite(d)) dist += d;
  }
  return Number.isFinite(dist) ? dist : 0;
}

export function polylineStraightSpanMeters(
  points: ReadonlyArray<{ lat: number; lng: number }>
): number {
  if (points.length < 2) return 0;
  const first = points[0];
  const last = points[points.length - 1];
  const d = geodesicDistanceMeters(first.lat, first.lng, last.lat, last.lng);
  return Number.isFinite(d) ? d : 0;
}

export function polylineSinuosityRatio(
  points: ReadonlyArray<{ lat: number; lng: number }>
): number | null {
  if (points.length < 2) return null;
  const total = polylineTotalLengthMeters(points);
  const straight = polylineStraightSpanMeters(points);
  if (straight < 0.5 || total < 0.5) return null;
  return Math.max(1, total / straight);
}

export function polylineSegmentMetrics(
  points: ReadonlyArray<{ lat: number; lng: number }>
): PolylineSegmentMetric[] {
  if (points.length < 2) return [];
  const out: PolylineSegmentMetric[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const lengthMeters = geodesicDistanceMeters(a.lat, a.lng, b.lat, b.lng);
    const bearingDeg = forwardBearing(a.lat, a.lng, b.lat, b.lng);
    out.push({
      index: i - 1,
      lengthMeters: Number.isFinite(lengthMeters) ? lengthMeters : 0,
      bearingDeg,
      cardinal: headingToCardinal(bearingDeg),
      midLat: (a.lat + b.lat) / 2,
      midLng: (a.lng + b.lng) / 2,
    });
  }
  return out;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

export function formatDMS(value: number, isLat: boolean): string {
  const hemi = isLat ? (value >= 0 ? 'N' : 'S') : value >= 0 ? 'E' : 'W';
  const abs = Math.abs(value);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = (minFloat - min) * 60;
  return `${deg}° ${String(min).padStart(2, '0')}' ${sec.toFixed(2).padStart(5, '0')}" ${hemi}`;
}

export function latLngToUTM(lat: number, lng: number): {
  zone: number;
  band: string;
  easting: number;
  northing: number;
} {
  const a = WGS84_A;
  const eccSquared = 0.00669438;
  const k0 = 0.9996;

  const lonTemp = ((lng + 180) - Math.floor((lng + 180) / 360) * 360) - 180;
  const latRad = lat * DEG_TO_RAD;
  const lonRad = lonTemp * DEG_TO_RAD;

  const zone = Math.floor((lonTemp + 180) / 6) + 1;
  const lonOrigin = (zone - 1) * 6 - 180 + 3;
  const lonOriginRad = lonOrigin * DEG_TO_RAD;

  const eccPrimeSquared = eccSquared / (1 - eccSquared);
  const N = a / Math.sqrt(1 - eccSquared * Math.sin(latRad) * Math.sin(latRad));
  const T = Math.tan(latRad) * Math.tan(latRad);
  const C = eccPrimeSquared * Math.cos(latRad) * Math.cos(latRad);
  const A = Math.cos(latRad) * (lonRad - lonOriginRad);

  const M =
    a *
    ((1 - eccSquared / 4 - (3 * eccSquared * eccSquared) / 64 - (5 * Math.pow(eccSquared, 3)) / 256) *
      latRad -
      ((3 * eccSquared) / 8 +
        (3 * eccSquared * eccSquared) / 32 +
        (45 * Math.pow(eccSquared, 3)) / 1024) *
        Math.sin(2 * latRad) +
      ((15 * eccSquared * eccSquared) / 256 + (45 * Math.pow(eccSquared, 3)) / 1024) *
        Math.sin(4 * latRad) -
      ((35 * Math.pow(eccSquared, 3)) / 3072) * Math.sin(6 * latRad));

  const easting =
    k0 *
      N *
      (A +
        ((1 - T + C) * Math.pow(A, 3)) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * eccPrimeSquared) * Math.pow(A, 5)) / 120) +
    500000.0;

  let northing =
    k0 *
    (M +
      N *
        Math.tan(latRad) *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4)) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * eccPrimeSquared) * Math.pow(A, 6)) / 720));

  if (lat < 0) {
    northing += 10000000.0;
  }

  const bands = 'CDEFGHJKLMNPQRSTUVWXX';
  const bandIdx = Math.min(Math.max(Math.floor((lat + 80) / 8), 0), bands.length - 1);
  const band = bands[bandIdx] || 'N';

  return {
    zone,
    band,
    easting: Math.round(easting),
    northing: Math.round(northing),
  };
}

export function formatCoordPair(
  lat: number | null,
  lng: number | null,
  format: CoordFormat
): { primary: string; secondary: string } {
  if (lat === null || lng === null) {
    return { primary: '---.------°', secondary: '---.------°' };
  }
  if (format === 'DD') {
    const latDir = lat >= 0 ? 'N' : 'S';
    const lngDir = lng >= 0 ? 'E' : 'W';
    return {
      primary: `${Math.abs(lat).toFixed(6)}° ${latDir}`,
      secondary: `${Math.abs(lng).toFixed(6)}° ${lngDir}`,
    };
  }
  if (format === 'DMS') {
    return {
      primary: formatDMS(lat, true),
      secondary: formatDMS(lng, false),
    };
  }
  const utm = latLngToUTM(lat, lng);
  return {
    primary: `${utm.zone}${utm.band} ${utm.easting} E`,
    secondary: `${utm.northing} N`,
  };
}

export function generateNextWaypointCode(existing: Waypoint[]): string {
  let maxNum = 0;
  for (const wp of existing) {
    const match = /^WP(\d+)$/i.exec(wp.code.trim());
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  const next = maxNum + 1;
  return `WP${String(next).padStart(3, '0')}`;
}

let docIdCounter = 0;

export function generateDocId(prefix: string): string {
  docIdCounter = (docIdCounter + 1) % 1_000_000;
  const rand = Math.random().toString(36).slice(2, 7);
  const seq = docIdCounter.toString(36);
  return `${prefix}_${Date.now()}_${seq}_${rand}`;
}
