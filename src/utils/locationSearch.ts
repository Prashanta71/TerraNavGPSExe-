import type { ImageOverlayBounds, SurveyPolygon, Waypoint } from '../types/gis';
import { forwardBearing, geodesicDistanceMeters, polygonCentroid } from './gisMath';

export interface SearchResultLocation {
  id: string;
  title: string;
  subtitle: string;
  lat: number;
  lng: number;
  bounds?: ImageOverlayBounds;
  source: 'coordinate' | 'waypoint' | 'polygon' | 'google' | 'osm';
}

export type SosCategoryId =
  | 'all_sos'
  | 'hospital'
  | 'police'
  | 'fire'
  | 'pharmacy'
  | 'fuel'
  | 'shelter'
  | 'survey';

export interface NearestSearchPoint {
  id: string;
  title: string;
  subtitle: string;
  category: SosCategoryId | 'custom';
  lat: number;
  lng: number;
  distanceMeters: number;
  routedDistanceMeters?: number;
  routedDurationSeconds?: number;
  isShortestRouted?: boolean;
  bearingDeg: number;
  compassDir: string;
  phone?: string;
  source: 'waypoint' | 'polygon' | 'overpass' | 'osm' | 'google';
}

export type BaseMapSosSearcher = (
  originLat: number,
  originLng: number,
  params: {
    category: SosCategoryId;
    queryText: string;
    maxRadiusMeters: number;
    signal?: AbortSignal;
  }
) => Promise<NearestSearchPoint[]>;

export interface SosPrefixResolution {
  rawQuery: string;
  firstWord: string;
  matchedCategory: SosCategoryId | null;
  matchedLabel: string | null;
  baseMapQuery: string;
}

const SOS_PREFIX_RULES: Array<{
  prefixes: string[];
  category: SosCategoryId;
  label: string;
  baseMapQuery: string;
}> = [
  {
    prefixes: ['ph', 'pha', 'phar', 'pharm', 'pharmacy', 'ch', 'chem', 'chemist'],
    category: 'pharmacy',
    label: 'Ph → Pharmacy',
    baseMapQuery: 'pharmacy',
  },
  {
    prefixes: ['fu', 'fue', 'fuel', 'pe', 'pet', 'petr', 'petrol', 'ga', 'gas', 'di', 'die', 'diesel'],
    category: 'fuel',
    label: 'Fu → Fuel',
    baseMapQuery: 'fuel petrol station',
  },
  {
    prefixes: ['sh', 'she', 'shel', 'shelt', 'shelter', 'ca', 'cam', 'camp', 'rel', 'relief'],
    category: 'shelter',
    label: 'Sh → Shelter',
    baseMapQuery: 'shelter',
  },
  {
    prefixes: ['h', 'ho', 'hos', 'hosp', 'hospi', 'hospital', 'me', 'med', 'medi', 'medical', 'cl', 'cli', 'clinic', 'am', 'amb', 'ambulance', 'do', 'doc', 'doctor'],
    category: 'hospital',
    label: 'H → Hospital',
    baseMapQuery: 'hospital',
  },
  {
    prefixes: ['f', 'fi', 'fir', 'fire', 'res', 'rescue'],
    category: 'fire',
    label: 'F → Fire',
    baseMapQuery: 'fire station',
  },
  {
    prefixes: ['p', 'po', 'pol', 'poli', 'polic', 'police'],
    category: 'police',
    label: 'P → Police',
    baseMapQuery: 'police station',
  },
  {
    prefixes: ['w', 'wp', 'wps', 's', 'su', 'sur', 'surv', 'surve', 'survey'],
    category: 'survey',
    label: 'S/WP → Survey WPs',
    baseMapQuery: 'survey',
  },
];

export function resolveSosPrefixQuery(rawInput: string): SosPrefixResolution {
  const clean = rawInput.trim();
  if (!clean) {
    return {
      rawQuery: '',
      firstWord: '',
      matchedCategory: null,
      matchedLabel: null,
      baseMapQuery: '',
    };
  }
  const lower = clean.toLowerCase();
  const firstWord = (lower.split(/[\s,.-]+/)[0] ?? '').trim();

  for (const rule of SOS_PREFIX_RULES) {
    if (
      rule.prefixes.includes(firstWord) ||
      (rule.category !== 'survey' &&
        rule.prefixes.some((p) => p.length >= 2 && firstWord.startsWith(p)))
    ) {
      return {
        rawQuery: clean,
        firstWord,
        matchedCategory: rule.category,
        matchedLabel: rule.label,
        baseMapQuery: rule.baseMapQuery,
      };
    }
  }

  return {
    rawQuery: clean,
    firstWord,
    matchedCategory: null,
    matchedLabel: null,
    baseMapQuery: clean,
  };
}

const COMPASS_8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export function bearingToCompass8(deg: number): string {
  const norm = ((deg % 360) + 360) % 360;
  return COMPASS_8[Math.round(norm / 45) % 8];
}

export function parseDirectCoordinates(query: string): SearchResultLocation | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const match =
    /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(trimmed);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  return {
    id: `coord-${lat.toFixed(6)}-${lng.toFixed(6)}`,
    title: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
    subtitle: 'Direct WGS84 Coordinates',
    lat,
    lng,
    source: 'coordinate',
  };
}

export function searchLocalSurveyItems(
  query: string,
  waypoints: Waypoint[],
  polygons: SurveyPolygon[]
): SearchResultLocation[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const results: SearchResultLocation[] = [];

  for (const wp of waypoints) {
    if (
      wp.code.toLowerCase().includes(q) ||
      wp.name.toLowerCase().includes(q) ||
      wp.description.toLowerCase().includes(q)
    ) {
      results.push({
        id: `local-wp-${wp.id}`,
        title: `${wp.code} · ${wp.name}`,
        subtitle: `Saved Waypoint · ${wp.latitude.toFixed(5)}, ${wp.longitude.toFixed(5)}`,
        lat: wp.latitude,
        lng: wp.longitude,
        source: 'waypoint',
      });
    }
    if (results.length >= 4) break;
  }

  for (const poly of polygons) {
    if (poly.vertices.length < 3) continue;
    if (
      poly.name.toLowerCase().includes(q) ||
      poly.description.toLowerCase().includes(q)
    ) {
      const c = polygonCentroid(poly.vertices);
      if (!c) continue;
      let north = -90;
      let south = 90;
      let east = -180;
      let west = 180;
      for (const v of poly.vertices) {
        if (v.lat > north) north = v.lat;
        if (v.lat < south) south = v.lat;
        if (v.lng > east) east = v.lng;
        if (v.lng < west) west = v.lng;
      }
      results.push({
        id: `local-poly-${poly.id}`,
        title: poly.name,
        subtitle: `Saved Polygon · ${poly.vertices.length} vertices`,
        lat: c.lat,
        lng: c.lng,
        bounds: { north, south, east, west },
        source: 'polygon',
      });
    }
    if (results.length >= 6) break;
  }

  return results;
}

interface NominatimItem {
  place_id: number;
  lat: string;
  lon: string;
  display_name: string;
  name?: string;
  type?: string;
  boundingbox?: [string, string, string, string]; // [south, north, west, east]
}

export async function searchNominatimLocations(
  query: string,
  signal?: AbortSignal,
  viewboxBias?: { lat: number; lng: number; radiusDeg?: number; limit?: number }
): Promise<SearchResultLocation[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const limit = viewboxBias?.limit ?? 6;
  let url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=${limit}&addressdetails=1&q=${encodeURIComponent(
    q
  )}`;
  if (viewboxBias) {
    const r = viewboxBias.radiusDeg ?? 0.35;
    const west = Math.max(-180, viewboxBias.lng - r).toFixed(5);
    const east = Math.min(180, viewboxBias.lng + r).toFixed(5);
    const north = Math.min(85, viewboxBias.lat + r).toFixed(5);
    const south = Math.max(-85, viewboxBias.lat - r).toFixed(5);
    url += `&viewbox=${west},${north},${east},${south}&bounded=0`;
  }

  const res = await fetch(url, {
    signal,
    headers: {
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`Location lookup failed (${res.status}).`);
  }
  const data = (await res.json()) as NominatimItem[];
  return data
    .map((item): SearchResultLocation | null => {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

      let bounds: ImageOverlayBounds | undefined;
      if (item.boundingbox && item.boundingbox.length === 4) {
        const south = Number(item.boundingbox[0]);
        const north = Number(item.boundingbox[1]);
        const west = Number(item.boundingbox[2]);
        const east = Number(item.boundingbox[3]);
        if ([south, north, west, east].every(Number.isFinite)) {
          bounds = { north, south, east, west };
        }
      }

      const parts = item.display_name.split(',').map((s) => s.trim());
      const title = item.name?.trim() || parts[0] || item.display_name;
      const subtitle =
        parts.length > 1 ? parts.slice(1).join(', ') : item.type || 'OpenStreetMap Place';

      return {
        id: `osm-${item.place_id}`,
        title,
        subtitle,
        lat,
        lng,
        bounds,
        source: 'osm',
      };
    })
    .filter((x): x is SearchResultLocation => x !== null);
}

function classifyLocalText(text: string): SosCategoryId {
  const lower = text.toLowerCase();
  if (/(hospital|clinic|medical|health|doctor|ambulance|first aid)/.test(lower)) return 'hospital';
  if (/(police|station|security|guard|ranger)/.test(lower)) return 'police';
  if (/(fire|rescue|hydrant)/.test(lower)) return 'fire';
  if (/(pharmacy|chemist|drug|medicine)/.test(lower)) return 'pharmacy';
  if (/(fuel|petrol|diesel|gas station|ev|charge)/.test(lower)) return 'fuel';
  if (/(shelter|camp|village|bridge|safe|base|relief)/.test(lower)) return 'shelter';
  return 'survey';
}

function matchesFirstWordOrText(haystack: string, queryLower: string): boolean {
  if (!queryLower) return true;
  const lower = haystack.toLowerCase();
  if (lower.includes(queryLower)) {
    // For single-letter queries, prefer word-boundary / first-word startsWith to avoid noisy mid-word matches
    if (queryLower.length === 1) {
      const words = lower.split(/[\s_\-./,·]+/).filter(Boolean);
      return words.some((w) => w.startsWith(queryLower));
    }
    return true;
  }
  const words = lower.split(/[\s_\-./,·]+/).filter(Boolean);
  const firstQueryWord = queryLower.split(/\s+/)[0] ?? queryLower;
  return words.some((w) => w.startsWith(firstQueryWord));
}

export function findLocalNearestPoints(
  originLat: number,
  originLng: number,
  waypoints: Waypoint[],
  polygons: SurveyPolygon[],
  options?: {
    category?: SosCategoryId;
    query?: string;
    resolvedCategoryFromPrefix?: SosCategoryId | null;
    limit?: number;
  }
): NearestSearchPoint[] {
  const q = options?.query?.trim().toLowerCase() ?? '';
  const catFilter = options?.category ?? 'all_sos';
  const prefixCat = options?.resolvedCategoryFromPrefix ?? null;
  const list: NearestSearchPoint[] = [];

  for (const wp of waypoints) {
    const combined = `${wp.code} ${wp.name} ${wp.description} ${wp.symbol}`;
    const classified = classifyLocalText(combined);

    let include = false;
    if (q) {
      const textHit = matchesFirstWordOrText(combined, q);
      const catHit =
        (prefixCat !== null &&
          prefixCat !== 'survey' &&
          prefixCat !== 'all_sos' &&
          classified === prefixCat) ||
        prefixCat === 'survey';
      include = textHit || catHit;
    } else {
      include =
        catFilter === 'survey' ||
        catFilter === 'all_sos' ||
        classified === catFilter ||
        (catFilter === 'shelter' &&
          (wp.symbol === 'village' || wp.symbol === 'bridge' || wp.symbol === 'observation_point'));
    }
    if (!include) continue;

    const dist = geodesicDistanceMeters(originLat, originLng, wp.latitude, wp.longitude);
    const bearing = forwardBearing(originLat, originLng, wp.latitude, wp.longitude);
    list.push({
      id: `sos-wp-${wp.id}`,
      title: wp.name ? `${wp.code} · ${wp.name}` : wp.code,
      subtitle: wp.description?.trim() || `Survey Waypoint (${wp.symbol.replace(/_/g, ' ')})`,
      category: classified,
      lat: wp.latitude,
      lng: wp.longitude,
      distanceMeters: dist,
      bearingDeg: bearing,
      compassDir: bearingToCompass8(bearing),
      source: 'waypoint',
    });
  }

  for (const poly of polygons) {
    if (poly.vertices.length < 3 || poly.visible === false) continue;
    const combined = `${poly.name} ${poly.description}`;
    const classified = classifyLocalText(combined);

    let include = false;
    if (q) {
      const textHit = matchesFirstWordOrText(combined, q);
      const catHit =
        (prefixCat !== null &&
          prefixCat !== 'survey' &&
          prefixCat !== 'all_sos' &&
          classified === prefixCat) ||
        prefixCat === 'survey';
      include = textHit || catHit;
    } else {
      include =
        catFilter === 'survey' ||
        catFilter === 'all_sos' ||
        catFilter === 'shelter' ||
        classified === catFilter;
    }
    if (!include) continue;

    const c = polygonCentroid(poly.vertices);
    if (!c) continue;
    const dist = geodesicDistanceMeters(originLat, originLng, c.lat, c.lng);
    const bearing = forwardBearing(originLat, originLng, c.lat, c.lng);
    list.push({
      id: `sos-poly-${poly.id}`,
      title: poly.name,
      subtitle: poly.description?.trim() || 'Survey Polygon Center',
      category: classified,
      lat: c.lat,
      lng: c.lng,
      distanceMeters: dist,
      bearingDeg: bearing,
      compassDir: bearingToCompass8(bearing),
      source: 'polygon',
    });
  }

  list.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return list.slice(0, options?.limit ?? 25);
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

function buildOverpassQueryForSos(
  lat: number,
  lng: number,
  category: SosCategoryId,
  radiusMeters: number
): string {
  const latStr = lat.toFixed(6);
  const lngStr = lng.toFixed(6);
  const around = `around:${Math.round(radiusMeters)},${latStr},${lngStr}`;
  let clauses = '';

  switch (category) {
    case 'hospital':
      clauses = `
        node["amenity"~"^(hospital|clinic|doctors)$"](${around});
        way["amenity"~"^(hospital|clinic|doctors)$"](${around});
        node["healthcare"~"^(hospital|clinic|centre)$"](${around});
        way["healthcare"~"^(hospital|clinic|centre)$"](${around});
      `;
      break;
    case 'police':
      clauses = `
        node["amenity"="police"](${around});
        way["amenity"="police"](${around});
      `;
      break;
    case 'fire':
      clauses = `
        node["amenity"="fire_station"](${around});
        way["amenity"="fire_station"](${around});
      `;
      break;
    case 'pharmacy':
      clauses = `
        node["amenity"="pharmacy"](${around});
        way["amenity"="pharmacy"](${around});
      `;
      break;
    case 'fuel':
      clauses = `
        node["amenity"="fuel"](${around});
        way["amenity"="fuel"](${around});
      `;
      break;
    case 'shelter':
      clauses = `
        node["amenity"~"^(shelter|community_centre|social_facility)$"](${around});
        way["amenity"~"^(shelter|community_centre|social_facility)$"](${around});
        node["tourism"="camp_site"](${around});
        way["tourism"="camp_site"](${around});
      `;
      break;
    case 'all_sos':
    default:
      clauses = `
        node["amenity"~"^(hospital|clinic|doctors|police|fire_station|pharmacy|fuel|shelter)$"](${around});
        way["amenity"~"^(hospital|clinic|doctors|police|fire_station|pharmacy|fuel|shelter)$"](${around});
        node["emergency"~"^(phone|ambulance_station)$"](${around});
        node["highway"="emergency_access_point"](${around});
      `;
      break;
  }

  return `[out:json][timeout:9];(${clauses});out center 35;`;
}

function classifyOverpassTags(tags: Record<string, string> | undefined): SosCategoryId {
  const amenity = (tags?.amenity ?? tags?.healthcare ?? '').toLowerCase();
  const emergency = (tags?.emergency ?? '').toLowerCase();
  if (/(hospital|clinic|doctors|centre)/.test(amenity) || emergency === 'ambulance_station') {
    return 'hospital';
  }
  if (amenity === 'police') return 'police';
  if (amenity === 'fire_station') return 'fire';
  if (amenity === 'pharmacy') return 'pharmacy';
  if (amenity === 'fuel') return 'fuel';
  if (/(shelter|community_centre|social_facility)/.test(amenity) || tags?.tourism === 'camp_site') {
    return 'shelter';
  }
  return 'all_sos';
}

function defaultLabelForSosCategory(cat: SosCategoryId): string {
  switch (cat) {
    case 'hospital':
      return 'Hospital / Medical Aid';
    case 'police':
      return 'Police Station';
    case 'fire':
      return 'Fire & Rescue Station';
    case 'pharmacy':
      return 'Pharmacy / First Aid';
    case 'fuel':
      return 'Fuel / Highway Aid';
    case 'shelter':
      return 'Shelter / Safe Camp';
    case 'survey':
      return 'Survey Point';
    default:
      return 'Emergency Point';
  }
}

async function queryOverpassNearest(
  originLat: number,
  originLng: number,
  category: SosCategoryId,
  radiusMeters: number,
  signal?: AbortSignal
): Promise<NearestSearchPoint[]> {
  const ql = buildOverpassQueryForSos(originLat, originLng, category, radiusMeters);
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      Accept: 'application/json',
    },
    body: `data=${encodeURIComponent(ql)}`,
  });
  if (!res.ok) {
    throw new Error(`SOS POI lookup failed (${res.status}).`);
  }
  const json = (await res.json()) as { elements?: OverpassElement[] };
  const elements = json.elements ?? [];
  const results: NearestSearchPoint[] = [];

  for (const el of elements) {
    const ptLat = el.lat ?? el.center?.lat;
    const ptLng = el.lon ?? el.center?.lon;
    if (!Number.isFinite(ptLat) || !Number.isFinite(ptLng) || ptLat === undefined || ptLng === undefined) {
      continue;
    }
    const tags = el.tags ?? {};
    const cat = classifyOverpassTags(tags);
    const roadsideFallback =
      tags.highway === 'emergency_access_point'
        ? `Highway Emergency Point${tags.ref ? ` #${tags.ref}` : ''}`
        : tags.emergency === 'phone'
          ? 'Emergency Road Phone'
          : defaultLabelForSosCategory(cat);
    const title =
      tags.name?.trim() ||
      tags['name:en']?.trim() ||
      tags.operator?.trim() ||
      roadsideFallback;
    const street = [tags['addr:street'], tags['addr:suburb'], tags['addr:city']]
      .filter(Boolean)
      .join(', ');
    const kindLabel = (
      tags.amenity ||
      tags.healthcare ||
      tags.emergency ||
      tags.highway ||
      tags.tourism ||
      cat
    ).replace(/_/g, ' ');
    const subtitle = street ? `${kindLabel} · ${street}` : kindLabel;
    const dist = geodesicDistanceMeters(originLat, originLng, ptLat, ptLng);
    const bearing = forwardBearing(originLat, originLng, ptLat, ptLng);
    const phone = (tags.phone || tags['contact:phone'] || tags['emergency:phone'] || '').trim() || undefined;

    results.push({
      id: `ov-${el.type}-${el.id}`,
      title,
      subtitle,
      category: cat,
      lat: ptLat,
      lng: ptLng,
      distanceMeters: dist,
      bearingDeg: bearing,
      compassDir: bearingToCompass8(bearing),
      phone,
      source: 'overpass',
    });
  }

  results.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return results;
}

const NOMINATIM_SOS_QUERIES: Record<Exclude<SosCategoryId, 'survey'>, string[]> = {
  all_sos: ['hospital', 'police station', 'fire station'],
  hospital: ['hospital', 'clinic'],
  police: ['police station'],
  fire: ['fire station'],
  pharmacy: ['pharmacy'],
  fuel: ['petrol fuel station'],
  shelter: ['shelter'],
};

export async function searchNearestSosPoints(
  originLat: number,
  originLng: number,
  options: {
    category: SosCategoryId;
    customQuery?: string;
    maxRadiusMeters?: number;
    waypoints: Waypoint[];
    polygons: SurveyPolygon[];
    baseMapSearcher?: BaseMapSosSearcher | null;
    signal?: AbortSignal;
  }
): Promise<{
  points: NearestSearchPoint[];
  usedOfflineOnly: boolean;
  resolvedCategory: SosCategoryId;
  resolvedLabel: string | null;
  note?: string;
}> {
  const maxRadiusMeters = options.maxRadiusMeters ?? 10000;
  const cleanQuery = options.customQuery?.trim() ?? '';
  const prefixInfo = resolveSosPrefixQuery(cleanQuery);
  const effectiveCategory = prefixInfo.matchedCategory ?? options.category;

  const localPoints = findLocalNearestPoints(
    originLat,
    originLng,
    options.waypoints,
    options.polygons,
    {
      category: effectiveCategory,
      query: cleanQuery,
      resolvedCategoryFromPrefix: prefixInfo.matchedCategory,
      limit: 25,
    }
  ).filter((pt) => pt.distanceMeters < maxRadiusMeters);

  if (effectiveCategory === 'survey') {
    return {
      points: localPoints,
      usedOfflineOnly: true,
      resolvedCategory: effectiveCategory,
      resolvedLabel: prefixInfo.matchedLabel,
      note:
        localPoints.length === 0
          ? `No Survey WPs found within ${(maxRadiusMeters / 1000).toFixed(0)} km.`
          : undefined,
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      points: localPoints,
      usedOfflineOnly: true,
      resolvedCategory: effectiveCategory,
      resolvedLabel: prefixInfo.matchedLabel,
      note: `Offline — showing saved Survey WPs within ${(maxRadiusMeters / 1000).toFixed(0)} km.`,
    };
  }

  const remotePoints: NearestSearchPoint[] = [];
  const radiusDeg = Math.max(0.03, Math.min(0.4, maxRadiusMeters / 111000));
  const useCategorySearch = !cleanQuery || prefixInfo.matchedCategory !== null;

  const baseMapPromise: Promise<NearestSearchPoint[]> = options.baseMapSearcher
    ? options
        .baseMapSearcher(originLat, originLng, {
          category: effectiveCategory,
          queryText: prefixInfo.matchedCategory ? prefixInfo.baseMapQuery : cleanQuery,
          maxRadiusMeters,
          signal: options.signal,
        })
        .catch(() => [])
    : Promise.resolve([]);

  const osmPromise: Promise<NearestSearchPoint[]> = (async () => {
    const out: NearestSearchPoint[] = [];
    if (!useCategorySearch) {
      // Query Overpass by name/amenity prefix starting with the typed first word (supports 1-char prefixes like B, M, W)
      const safeWord = prefixInfo.firstWord.replace(/[^a-z0-9]/gi, '');
      if (safeWord.length >= 1) {
        try {
          const around = `around:${Math.round(maxRadiusMeters)},${originLat.toFixed(6)},${originLng.toFixed(6)}`;
          const ql = `[out:json][timeout:8];(node["name"~"^${safeWord}",i](${around});way["name"~"^${safeWord}",i](${around}););out center 25;`;
          const res = await fetch('https://overpass-api.de/api/interpreter', {
            method: 'POST',
            signal: options.signal,
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
              Accept: 'application/json',
            },
            body: `data=${encodeURIComponent(ql)}`,
          });
          if (res.ok) {
            const json = (await res.json()) as { elements?: OverpassElement[] };
            for (const el of json.elements ?? []) {
              const ptLat = el.lat ?? el.center?.lat;
              const ptLng = el.lon ?? el.center?.lon;
              if (ptLat === undefined || ptLng === undefined) continue;
              const dist = geodesicDistanceMeters(originLat, originLng, ptLat, ptLng);
              if (dist >= maxRadiusMeters) continue;
              const tags = el.tags ?? {};
              const title = tags.name?.trim() || tags['name:en']?.trim();
              if (!title) continue;
              const bearing = forwardBearing(originLat, originLng, ptLat, ptLng);
              const kind = (tags.amenity || tags.shop || tags.tourism || tags.highway || 'Base Map').replace(/_/g, ' ');
              out.push({
                id: `ov-pfx-${el.type}-${el.id}`,
                title,
                subtitle: [kind, tags['addr:street'], tags['addr:city']].filter(Boolean).join(' · '),
                category: classifyOverpassTags(tags) === 'all_sos' ? 'custom' : classifyOverpassTags(tags),
                lat: ptLat,
                lng: ptLng,
                distanceMeters: dist,
                bearingDeg: bearing,
                compassDir: bearingToCompass8(bearing),
                phone: (tags.phone || tags['contact:phone'] || '').trim() || undefined,
                source: 'overpass',
              });
            }
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') throw err;
        }
      }

      if (cleanQuery.length >= 2) {
        try {
          const osmList = await searchNominatimLocations(cleanQuery, options.signal, {
            lat: originLat,
            lng: originLng,
            radiusDeg,
            limit: 16,
          });
          for (const item of osmList) {
            const dist = geodesicDistanceMeters(originLat, originLng, item.lat, item.lng);
            if (dist >= maxRadiusMeters) continue;
            const bearing = forwardBearing(originLat, originLng, item.lat, item.lng);
            out.push({
              id: item.id,
              title: item.title,
              subtitle: item.subtitle,
              category: 'custom',
              lat: item.lat,
              lng: item.lng,
              distanceMeters: dist,
              bearingDeg: bearing,
              compassDir: bearingToCompass8(bearing),
              source: 'osm',
            });
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') throw err;
        }
      }
      return out;
    }

    try {
      const ov = await queryOverpassNearest(
        originLat,
        originLng,
        effectiveCategory,
        maxRadiusMeters,
        options.signal
      );
      out.push(...ov.filter((pt) => pt.distanceMeters < maxRadiusMeters));
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      // Fallback to Nominatim nearby search if Overpass times out or is unavailable
      const queries = NOMINATIM_SOS_QUERIES[effectiveCategory] ?? ['hospital'];
      for (const q of queries) {
        try {
          const osmList = await searchNominatimLocations(q, options.signal, {
            lat: originLat,
            lng: originLng,
            radiusDeg,
            limit: 8,
          });
          for (const item of osmList) {
            const dist = geodesicDistanceMeters(originLat, originLng, item.lat, item.lng);
            if (dist >= maxRadiusMeters) continue;
            const bearing = forwardBearing(originLat, originLng, item.lat, item.lng);
            out.push({
              id: item.id,
              title: item.title,
              subtitle: item.subtitle,
              category: effectiveCategory,
              lat: item.lat,
              lng: item.lng,
              distanceMeters: dist,
              bearingDeg: bearing,
              compassDir: bearingToCompass8(bearing),
              source: 'osm',
            });
          }
        } catch (innerErr) {
          if (innerErr instanceof DOMException && innerErr.name === 'AbortError') throw innerErr;
        }
      }
    }
    return out;
  })();

  const [baseMapPoints, osmPoints] = await Promise.all([baseMapPromise, osmPromise]);
  remotePoints.push(
    ...baseMapPoints.filter((pt) => pt.distanceMeters < maxRadiusMeters),
    ...osmPoints
  );

  // Merge base map (Google/OSM) + local survey WPs/polygons, deduplicate within 35m, sort by distance
  const combined = [...remotePoints, ...localPoints]
    .filter((pt) => pt.distanceMeters < maxRadiusMeters)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
  const deduped: NearestSearchPoint[] = [];
  for (const pt of combined) {
    const existingIdx = deduped.findIndex(
      (existing) =>
        existing.title.toLowerCase() === pt.title.toLowerCase() &&
        geodesicDistanceMeters(existing.lat, existing.lng, pt.lat, pt.lng) < 35
    );
    if (existingIdx === -1) {
      deduped.push(pt);
    } else if (!deduped[existingIdx].phone && pt.phone) {
      deduped[existingIdx] = { ...deduped[existingIdx], phone: pt.phone };
    }
    if (deduped.length >= 25) break;
  }

  return {
    points: deduped,
    usedOfflineOnly: false,
    resolvedCategory: effectiveCategory,
    resolvedLabel: prefixInfo.matchedLabel,
    note:
      deduped.length === 0
        ? `No SOS points found on base map or Survey WPs within ${(maxRadiusMeters / 1000).toFixed(0)} km.`
        : undefined,
  };
}

export type LivePoiKind =
  | 'medical'
  | 'safety'
  | 'fuel'
  | 'education'
  | 'civic'
  | 'transit'
  | 'landmark';

export interface LiveMapPoiItem {
  id: string;
  name: string;
  categoryLabel: string;
  kind: LivePoiKind;
  lat: number;
  lng: number;
  address?: string;
  phone?: string;
  openingHours?: string;
  website?: string;
  operator?: string;
  elevation?: string;
}

const LIVE_POI_CACHE = new Map<string, { at: number; items: LiveMapPoiItem[] }>();

function classifyLivePoi(tags: Record<string, string>): {
  kind: LivePoiKind;
  label: string;
} {
  const amenity = (tags.amenity || '').toLowerCase();
  const tourism = (tags.tourism || '').toLowerCase();
  const railway = (tags.railway || '').toLowerCase();
  const natural = (tags.natural || '').toLowerCase();
  const highway = (tags.highway || '').toLowerCase();
  const historic = (tags.historic || '').toLowerCase();

  if (/(hospital|clinic|doctors|pharmacy|dentist)/.test(amenity) || tags.healthcare) {
    return { kind: 'medical', label: (amenity || tags.healthcare || 'Medical').replace(/_/g, ' ') };
  }
  if (/(police|fire_station|ranger_station|shelter)/.test(amenity)) {
    return { kind: 'safety', label: amenity.replace(/_/g, ' ') };
  }
  if (amenity === 'fuel' || amenity === 'charging_station') {
    return { kind: 'fuel', label: amenity.replace(/_/g, ' ') };
  }
  if (/(school|college|university|library)/.test(amenity)) {
    return { kind: 'education', label: amenity.replace(/_/g, ' ') };
  }
  if (/(bus_station|ferry_terminal)/.test(amenity) || railway || highway === 'bus_stop') {
    return { kind: 'transit', label: (railway || amenity || highway || 'Transit').replace(/_/g, ' ') };
  }
  if (tourism || historic || natural) {
    return { kind: 'landmark', label: (tourism || historic || natural).replace(/_/g, ' ') };
  }
  return {
    kind: 'civic',
    label: (amenity || tags.office || tags.man_made || 'Place Info').replace(/_/g, ' '),
  };
}

export async function fetchViewportLiveMapInfo(
  bounds: ImageOverlayBounds,
  signal?: AbortSignal
): Promise<LiveMapPoiItem[]> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return [];
  const south = Math.max(-85, Math.min(bounds.south, bounds.north));
  const north = Math.min(85, Math.max(bounds.south, bounds.north));
  const west = Math.max(-180, Math.min(bounds.west, bounds.east));
  const east = Math.min(180, Math.max(bounds.west, bounds.east));
  if (Math.abs(north - south) > 0.35 || Math.abs(east - west) > 0.35) {
    return [];
  }

  const cacheKey = `${south.toFixed(2)},${west.toFixed(2)},${north.toFixed(2)},${east.toFixed(2)}`;
  const cached = LIVE_POI_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.at < 120_000) {
    return cached.items;
  }

  const bbox = `${south.toFixed(5)},${west.toFixed(5)},${north.toFixed(5)},${east.toFixed(5)}`;
  const ql = `[out:json][timeout:8];(
    node["amenity"~"^(hospital|clinic|police|fire_station|pharmacy|fuel|school|college|university|bank|post_office|townhall|bus_station|drinking_water|shelter)$"](${bbox});
    way["amenity"~"^(hospital|clinic|police|fire_station|pharmacy|fuel|school|college|university|townhall|bus_station)$"](${bbox});
    node["tourism"~"^(attraction|viewpoint|information|hotel|camp_site)$"](${bbox});
    node["railway"~"^(station|halt)$"](${bbox});
    node["natural"="peak"](${bbox});
  );out center 55;`;

  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      Accept: 'application/json',
    },
    body: `data=${encodeURIComponent(ql)}`,
  });
  if (!res.ok) {
    throw new Error(`Live map info lookup failed (${res.status}).`);
  }
  const json = (await res.json()) as { elements?: OverpassElement[] };
  const out: LiveMapPoiItem[] = [];
  for (const el of json.elements ?? []) {
    const ptLat = el.lat ?? el.center?.lat;
    const ptLng = el.lon ?? el.center?.lon;
    if (!Number.isFinite(ptLat) || !Number.isFinite(ptLng) || ptLat === undefined || ptLng === undefined) {
      continue;
    }
    const tags = el.tags ?? {};
    const { kind, label } = classifyLivePoi(tags);
    const name =
      tags.name?.trim() ||
      tags['name:en']?.trim() ||
      tags.operator?.trim() ||
      label;
    const addressParts = [
      tags['addr:housenumber'],
      tags['addr:street'],
      tags['addr:suburb'],
      tags['addr:city'],
    ].filter(Boolean);
    out.push({
      id: `live-poi-${el.type}-${el.id}`,
      name,
      categoryLabel: label,
      kind,
      lat: ptLat,
      lng: ptLng,
      address: addressParts.length > 0 ? addressParts.join(', ') : undefined,
      phone: (tags.phone || tags['contact:phone'] || '').trim() || undefined,
      openingHours: tags.opening_hours?.trim() || undefined,
      website: (tags.website || tags['contact:website'] || '').trim() || undefined,
      operator: tags.operator?.trim() || undefined,
      elevation: tags.ele?.trim() ? `${tags.ele.trim()} m` : undefined,
    });
  }

  LIVE_POI_CACHE.set(cacheKey, { at: Date.now(), items: out });
  return out;
}


