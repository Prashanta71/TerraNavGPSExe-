import JSZip from 'jszip';
import type { SurveyPolygon, SurveyTrack, Waypoint } from '../types/gis';

function escapeXml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeCsv(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exports waypoints, tracks, and polygon boundaries as GPX 1.1 XML.
 */
export function exportGPX(
  waypoints: Waypoint[],
  polygons: SurveyPolygon[],
  tracks: SurveyTrack[]
) {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="TerraNavGPS Premium" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>TerraNavGPS Premium Field Survey Export</name>`,
    `    <time>${new Date().toISOString()}</time>`,
    '  </metadata>',
  ];

  for (const wp of waypoints) {
    lines.push(`  <wpt lat="${wp.latitude.toFixed(7)}" lon="${wp.longitude.toFixed(7)}">`);
    if (wp.elevation !== null) {
      lines.push(`    <ele>${wp.elevation.toFixed(2)}</ele>`);
    }
    lines.push(`    <time>${new Date(wp.createdAtMs).toISOString()}</time>`);
    lines.push(`    <name>${escapeXml(`${wp.code} - ${wp.name}`)}</name>`);
    const gpxDescParts: string[] = [];
    if (wp.elevation !== null && Number.isFinite(wp.elevation)) {
      gpxDescParts.push(`MSL/Elevation: ${wp.elevation.toFixed(2)} m`);
    }
    if (wp.temperatureC !== null && wp.temperatureC !== undefined && Number.isFinite(wp.temperatureC)) {
      gpxDescParts.push(`Temperature: ${wp.temperatureC.toFixed(2)} C`);
    }
    if (wp.description) {
      gpxDescParts.push(wp.description);
    }
    if (gpxDescParts.length > 0) {
      lines.push(`    <desc>${escapeXml(gpxDescParts.join(' | '))}</desc>`);
    }
    lines.push(`    <sym>${escapeXml(wp.symbol)}</sym>`);
    lines.push('  </wpt>');
  }

  for (const trk of tracks) {
    lines.push('  <trk>');
    lines.push(`    <name>${escapeXml(trk.name)}</name>`);
    lines.push('    <trkseg>');
    for (const pt of trk.points) {
      lines.push(`      <trkpt lat="${pt.lat.toFixed(7)}" lon="${pt.lng.toFixed(7)}">`);
      if (pt.ele !== null) {
        lines.push(`        <ele>${pt.ele.toFixed(2)}</ele>`);
      }
      lines.push(`        <time>${new Date(pt.timestamp).toISOString()}</time>`);
      lines.push('      </trkpt>');
    }
    lines.push('    </trkseg>');
    lines.push('  </trk>');
  }

  for (const poly of polygons) {
    if (poly.vertices.length < 3) continue;
    lines.push('  <rte>');
    lines.push(`    <name>${escapeXml(`${poly.name} (Boundary)`)}</name>`);
    lines.push(
      `    <desc>${escapeXml(`Area: ${poly.areaSqMeters.toFixed(2)} m2 | Perimeter: ${poly.perimeterMeters.toFixed(2)} m`)}</desc>`
    );
    const closed = [...poly.vertices, poly.vertices[0]];
    closed.forEach((v, idx) => {
      lines.push(`    <rtept lat="${v.lat.toFixed(7)}" lon="${v.lng.toFixed(7)}">`);
      lines.push(`      <name>V${idx === poly.vertices.length ? 1 : idx + 1}</name>`);
      lines.push('    </rtept>');
    });
    lines.push('  </rte>');
  }

  lines.push('</gpx>');
  const blob = new Blob([lines.join('\n')], { type: 'application/gpx+xml;charset=utf-8' });
  triggerDownload(blob, `terranav-survey-${Date.now()}.gpx`);
}

function hexToKmlColor(hex: string, alpha = 1): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 'ff00ff00';
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  const a = Math.round(Math.min(1, Math.max(0, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `${a}${b}${g}${r}`;
}

/**
 * Exports waypoints, polygons, and tracks as Google Earth KML 2.2.
 */
export function exportKML(
  waypoints: Waypoint[],
  polygons: SurveyPolygon[],
  tracks: SurveyTrack[]
) {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '  <Document>',
    '    <name>TerraNavGPS Premium Field Survey</name>',
    '    <Folder>',
    '      <name>Waypoints</name>',
  ];

  for (const wp of waypoints) {
    const ele = wp.elevation !== null ? wp.elevation : 0;
    const kmlMeta = [
      `Symbol: ${wp.symbol}`,
      wp.elevation !== null && Number.isFinite(wp.elevation)
        ? `MSL / Elevation: ${wp.elevation.toFixed(2)} m`
        : 'MSL / Elevation: N/A',
      wp.temperatureC !== null && wp.temperatureC !== undefined && Number.isFinite(wp.temperatureC)
        ? `Temperature: ${wp.temperatureC.toFixed(2)} °C`
        : 'Temperature: N/A',
    ];
    if (wp.description) kmlMeta.push(wp.description);
    lines.push('      <Placemark>');
    lines.push(`        <name>${escapeXml(`${wp.code}: ${wp.name}`)}</name>`);
    lines.push(
      `        <description>${escapeXml(kmlMeta.join('\n'))}</description>`
    );
    lines.push('        <Point>');
    lines.push(
      `          <coordinates>${wp.longitude.toFixed(7)},${wp.latitude.toFixed(7)},${ele.toFixed(2)}</coordinates>`
    );
    lines.push('        </Point>');
    lines.push('      </Placemark>');
  }

  lines.push('    </Folder>');
  lines.push('    <Folder>');
  lines.push('      <name>Polygons</name>');

  for (const poly of polygons) {
    if (poly.vertices.length < 3) continue;
    const closed = [...poly.vertices, poly.vertices[0]];
    const coordsStr = closed.map((v) => `${v.lng.toFixed(7)},${v.lat.toFixed(7)},0`).join(' ');
    lines.push('      <Placemark>');
    lines.push(`        <name>${escapeXml(poly.name)}</name>`);
    lines.push(
      `        <description>${escapeXml(`Area: ${poly.areaSqMeters.toFixed(2)} m2 | Perimeter: ${poly.perimeterMeters.toFixed(2)} m\n${poly.description}`)}</description>`
    );
    lines.push('        <Style>');
    lines.push(`          <LineStyle><color>${hexToKmlColor(poly.strokeColor, 1)}</color><width>2.5</width></LineStyle>`);
    lines.push(`          <PolyStyle><color>${hexToKmlColor(poly.fillColor, poly.fillOpacity)}</color></PolyStyle>`);
    lines.push('        </Style>');
    lines.push('        <Polygon>');
    lines.push('          <outerBoundaryIs><LinearRing>');
    lines.push(`            <coordinates>${coordsStr}</coordinates>`);
    lines.push('          </LinearRing></outerBoundaryIs>');
    lines.push('        </Polygon>');
    lines.push('      </Placemark>');
  }

  lines.push('    </Folder>');
  lines.push('    <Folder>');
  lines.push('      <name>Tracks</name>');

  for (const trk of tracks) {
    if (trk.points.length === 0) continue;
    const coordsStr = trk.points
      .map((p) => `${p.lng.toFixed(7)},${p.lat.toFixed(7)},${p.ele !== null ? p.ele.toFixed(2) : 0}`)
      .join(' ');
    lines.push('      <Placemark>');
    lines.push(`        <name>${escapeXml(trk.name)}</name>`);
    lines.push(
      `        <description>${escapeXml(`Distance: ${trk.distanceMeters.toFixed(1)} m | Duration: ${trk.durationSeconds}s`)}</description>`
    );
    lines.push('        <Style>');
    lines.push(`          <LineStyle><color>${hexToKmlColor(trk.color, 1)}</color><width>3</width></LineStyle>`);
    lines.push('        </Style>');
    lines.push('        <LineString>');
    lines.push('          <tessellate>1</tessellate>');
    lines.push(`          <coordinates>${coordsStr}</coordinates>`);
    lines.push('        </LineString>');
    lines.push('      </Placemark>');
  }

  lines.push('    </Folder>');
  lines.push('  </Document>');
  lines.push('</kml>');

  const blob = new Blob([lines.join('\n')], {
    type: 'application/vnd.google-earth.kml+xml;charset=utf-8',
  });
  triggerDownload(blob, `terranav-survey-${Date.now()}.kml`);
}

/**
 * Exports all waypoints, polygons, and tracks as RFC 7946 GeoJSON FeatureCollection.
 */
export function exportGeoJSON(
  waypoints: Waypoint[],
  polygons: SurveyPolygon[],
  tracks: SurveyTrack[]
) {
  const features: unknown[] = [];

  for (const wp of waypoints) {
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates:
          wp.elevation !== null
            ? [wp.longitude, wp.latitude, wp.elevation]
            : [wp.longitude, wp.latitude],
      },
      properties: {
        featureType: 'waypoint',
        id: wp.id,
        code: wp.code,
        name: wp.name,
        symbol: wp.symbol,
        description: wp.description,
        elevation_m: wp.elevation,
        msl_elevation_m: wp.elevation,
        temperature_c: wp.temperatureC ?? null,
        accuracy_m: wp.accuracy,
        source: wp.source,
        createdAt: new Date(wp.createdAtMs).toISOString(),
      },
    });
  }

  for (const poly of polygons) {
    if (poly.vertices.length < 3) continue;
    const ring = [...poly.vertices, poly.vertices[0]].map((v) => [v.lng, v.lat]);
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [ring],
      },
      properties: {
        featureType: 'polygon',
        id: poly.id,
        name: poly.name,
        description: poly.description,
        strokeColor: poly.strokeColor,
        fillColor: poly.fillColor,
        fillOpacity: poly.fillOpacity,
        area_m2: Number(poly.areaSqMeters.toFixed(2)),
        area_ha: Number((poly.areaSqMeters / 10000).toFixed(4)),
        perimeter_m: Number(poly.perimeterMeters.toFixed(2)),
        vertexCount: poly.vertices.length,
        createdAt: new Date(poly.createdAtMs).toISOString(),
      },
    });
  }

  for (const trk of tracks) {
    if (trk.points.length < 2) continue;
    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: trk.points.map((p) =>
          p.ele !== null ? [p.lng, p.lat, p.ele] : [p.lng, p.lat]
        ),
      },
      properties: {
        featureType: 'track',
        id: trk.id,
        name: trk.name,
        color: trk.color,
        distance_m: Number(trk.distanceMeters.toFixed(2)),
        duration_s: trk.durationSeconds,
        pointCount: trk.points.length,
        startedAt: new Date(trk.startedAt).toISOString(),
        endedAt: new Date(trk.endedAt).toISOString(),
      },
    });
  }

  const fc = {
    type: 'FeatureCollection',
    name: 'TerraNavGPS_Premium_Field_Survey',
    features,
  };

  const blob = new Blob([JSON.stringify(fc, null, 2)], {
    type: 'application/geo+json;charset=utf-8',
  });
  triggerDownload(blob, `terranav-survey-${Date.now()}.geojson`);
}

/**
 * Exports waypoints and summary attributes as CSV.
 */
export function exportCSV(waypoints: Waypoint[]) {
  const headers = [
    'Code',
    'Name',
    'Symbol',
    'Latitude',
    'Longitude',
    'MSL_Elevation_m',
    'Temperature_C',
    'Accuracy_m',
    'Source',
    'Description',
    'Created_ISO',
  ];
  const rows = [headers.join(',')];

  for (const wp of waypoints) {
    rows.push(
      [
        escapeCsv(wp.code),
        escapeCsv(wp.name),
        escapeCsv(wp.symbol),
        wp.latitude.toFixed(7),
        wp.longitude.toFixed(7),
        wp.elevation !== null ? wp.elevation.toFixed(2) : '',
        wp.temperatureC !== null && wp.temperatureC !== undefined
          ? wp.temperatureC.toFixed(2)
          : '',
        wp.accuracy !== null ? wp.accuracy.toFixed(1) : '',
        escapeCsv(wp.source),
        escapeCsv(wp.description),
        escapeCsv(new Date(wp.createdAtMs).toISOString()),
      ].join(',')
    );
  }

  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, `terranav-waypoints-${Date.now()}.csv`);
}

// --- Pure TypeScript ESRI Shapefile Writer (.shp, .shx, .dbf, .prj) ---
const WGS84_PRJ =
  'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["Degree",0.017453292519943295]]';

interface DbfField {
  name: string;
  type: 'C' | 'N';
  length: number;
  decimals: number;
}

function buildDbf(fields: DbfField[], records: Record<string, string | number>[]): Uint8Array {
  const numRecords = records.length;
  const headerLength = 32 + fields.length * 32 + 1;
  const recordLength = 1 + fields.reduce((acc, f) => acc + f.length, 0);
  const totalLength = headerLength + numRecords * recordLength + 1;
  const buf = new Uint8Array(totalLength);
  const view = new DataView(buf.buffer);

  const now = new Date();
  buf[0] = 0x03; // dBASE III without memo
  buf[1] = now.getFullYear() - 1900;
  buf[2] = now.getMonth() + 1;
  buf[3] = now.getDate();
  view.setUint32(4, numRecords, true);
  view.setUint16(8, headerLength, true);
  view.setUint16(10, recordLength, true);

  const enc = new TextEncoder();
  let offset = 32;
  for (const field of fields) {
    const nameBytes = enc.encode(field.name.slice(0, 10));
    buf.set(nameBytes, offset);
    buf[offset + 11] = field.type.charCodeAt(0);
    buf[offset + 16] = field.length;
    buf[offset + 17] = field.decimals;
    offset += 32;
  }
  buf[offset] = 0x0d; // Header terminator

  let recOffset = headerLength;
  for (const rec of records) {
    buf[recOffset] = 0x20; // Valid record flag
    let fOffset = recOffset + 1;
    for (const field of fields) {
      const rawVal = rec[field.name] ?? '';
      let strVal: string;
      if (field.type === 'N') {
        const num = typeof rawVal === 'number' ? rawVal : Number(rawVal) || 0;
        strVal = num.toFixed(field.decimals).slice(0, field.length).padStart(field.length, ' ');
      } else {
        strVal = String(rawVal).slice(0, field.length).padEnd(field.length, ' ');
      }
      const bytes = enc.encode(strVal);
      for (let i = 0; i < field.length; i++) {
        buf[fOffset + i] = i < bytes.length ? bytes[i] : 0x20;
      }
      fOffset += field.length;
    }
    recOffset += recordLength;
  }
  buf[totalLength - 1] = 0x1a; // EOF marker
  return buf;
}

function writeShpHeader(
  view: DataView,
  byteLength: number,
  shapeType: number,
  xmin: number,
  ymin: number,
  xmax: number,
  ymax: number
) {
  view.setInt32(0, 9994, false);
  view.setInt32(24, byteLength / 2, false);
  view.setInt32(28, 1000, true);
  view.setInt32(32, shapeType, true);
  view.setFloat64(36, xmin, true);
  view.setFloat64(44, ymin, true);
  view.setFloat64(52, xmax, true);
  view.setFloat64(60, ymax, true);
}

const BASE_FIELD_RESERVED = new Set([
  'CODE',
  'NAME',
  'SYMBOL',
  'ELEV_M',
  'TEMP_C',
  'DESC',
  'AREA_M2',
  'AREA_HA',
  'PERIM_M',
  'DIST_M',
  'DUR_S',
]);

export function sanitizeShapefileStem(raw: string, fallback = 'survey_export'): string {
  const cleaned = raw
    .trim()
    .replace(/\.zip$/i, '')
    .replace(/\.(shp|shx|dbf|prj|cpg)$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned.length > 0 ? cleaned : fallback;
}

function normalizeDbfFieldName(rawKey: string, used: Set<string>): string {
  const base = rawKey
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '_')
    .replace(/^_+|_+$/g, '');
  let candidate = (base || 'ATTR').slice(0, 10);
  if (/^[0-9]/.test(candidate)) {
    candidate = `F_${candidate}`.slice(0, 10);
  }
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  for (let i = 1; i <= 99; i++) {
    const suffix = `_${i}`;
    const next = `${candidate.slice(0, 10 - suffix.length)}${suffix}`;
    if (!used.has(next)) {
      used.add(next);
      return next;
    }
  }
  const fallback = `F_${used.size}`.slice(0, 10);
  used.add(fallback);
  return fallback;
}

function collectDynamicDbfFields(
  attrMaps: Array<Record<string, unknown> | undefined>,
  baseFields: DbfField[]
): {
  fields: DbfField[];
  keyMap: Array<{ origKey: string; dbfName: string; type: 'C' | 'N' }>;
} {
  const used = new Set<string>(baseFields.map((f) => f.name.toUpperCase()));

  const keyStats = new Map<
    string,
    { hasNumber: boolean; hasText: boolean; maxLen: number; maxDecimals: number }
  >();

  for (const map of attrMaps) {
    if (!map) continue;
    for (const [k, v] of Object.entries(map)) {
      if (v === null || v === undefined) continue;
      if (BASE_FIELD_RESERVED.has(k.trim().toUpperCase())) continue;
      let stat = keyStats.get(k);
      if (!stat) {
        stat = { hasNumber: false, hasText: false, maxLen: 16, maxDecimals: 0 };
        keyStats.set(k, stat);
      }
      if (typeof v === 'number' && Number.isFinite(v)) {
        stat.hasNumber = true;
        const decPart = String(v).split('.')[1];
        if (decPart) {
          stat.maxDecimals = Math.min(6, Math.max(stat.maxDecimals, decPart.length));
        }
      } else if (typeof v === 'boolean') {
        stat.hasText = true;
        stat.maxLen = Math.max(stat.maxLen, 5);
      } else {
        const s = String(v).trim();
        if (s.length > 0) {
          stat.hasText = true;
          stat.maxLen = Math.min(120, Math.max(stat.maxLen, s.length));
        }
      }
    }
  }

  const keyMap: Array<{ origKey: string; dbfName: string; type: 'C' | 'N' }> = [];
  const extraFields: DbfField[] = [];

  for (const [origKey, stat] of keyStats.entries()) {
    if (extraFields.length >= 24) break;
    const dbfName = normalizeDbfFieldName(origKey, used);
    const isNumeric = stat.hasNumber && !stat.hasText;
    const type: 'C' | 'N' = isNumeric ? 'N' : 'C';
    extraFields.push(
      isNumeric
        ? {
            name: dbfName,
            type: 'N',
            length: 14,
            decimals: Math.min(4, stat.maxDecimals),
          }
        : {
            name: dbfName,
            type: 'C',
            length: Math.max(16, Math.min(120, stat.maxLen)),
            decimals: 0,
          }
    );
    keyMap.push({ origKey, dbfName, type });
  }

  return {
    fields: [...baseFields, ...extraFields],
    keyMap,
  };
}

function populateDynamicAttrs(
  target: Record<string, string | number>,
  source: Record<string, unknown> | undefined,
  keyMap: Array<{ origKey: string; dbfName: string; type: 'C' | 'N' }>
): Record<string, string | number> {
  if (!source) return target;
  for (const entry of keyMap) {
    const val = source[entry.origKey];
    if (val === null || val === undefined) continue;
    if (entry.type === 'N') {
      if (typeof val === 'number' && Number.isFinite(val)) {
        target[entry.dbfName] = val;
      }
    } else {
      target[entry.dbfName] = String(val);
    }
  }
  return target;
}

export type ExportableWaypoint = Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>;
export type ExportablePolygon = Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>;
export type ExportableTrack = Omit<SurveyTrack, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>;

function buildPointShapefile(waypoints: ExportableWaypoint[]) {
  const count = waypoints.length;
  const shpLen = 100 + count * (8 + 20);
  const shxLen = 100 + count * 8;
  const shp = new Uint8Array(shpLen);
  const shx = new Uint8Array(shxLen);
  const shpView = new DataView(shp.buffer);
  const shxView = new DataView(shx.buffer);

  let xmin = 180,
    ymin = 90,
    xmax = -180,
    ymax = -90;
  for (const wp of waypoints) {
    xmin = Math.min(xmin, wp.longitude);
    xmax = Math.max(xmax, wp.longitude);
    ymin = Math.min(ymin, wp.latitude);
    ymax = Math.max(ymax, wp.latitude);
  }
  if (count === 0) {
    xmin = ymin = xmax = ymax = 0;
  }

  writeShpHeader(shpView, shpLen, 1, xmin, ymin, xmax, ymax);
  writeShpHeader(shxView, shxLen, 1, xmin, ymin, xmax, ymax);

  let shpOff = 100;
  let shxOff = 100;
  waypoints.forEach((wp, idx) => {
    shxView.setInt32(shxOff, shpOff / 2, false);
    shxView.setInt32(shxOff + 4, 10, false);
    shxOff += 8;

    shpView.setInt32(shpOff, idx + 1, false);
    shpView.setInt32(shpOff + 4, 10, false);
    shpView.setInt32(shpOff + 8, 1, true); // Point
    shpView.setFloat64(shpOff + 12, wp.longitude, true);
    shpView.setFloat64(shpOff + 20, wp.latitude, true);
    shpOff += 28;
  });

  const baseFields: DbfField[] = [
    { name: 'CODE', type: 'C', length: 16, decimals: 0 },
    { name: 'NAME', type: 'C', length: 64, decimals: 0 },
    { name: 'SYMBOL', type: 'C', length: 24, decimals: 0 },
    { name: 'ELEV_M', type: 'N', length: 12, decimals: 2 },
    { name: 'TEMP_C', type: 'N', length: 10, decimals: 2 },
    { name: 'DESC', type: 'C', length: 100, decimals: 0 },
  ];

  const { fields, keyMap } = collectDynamicDbfFields(
    waypoints.map((wp) => wp.attributes),
    baseFields
  );

  const dbf = buildDbf(
    fields,
    waypoints.map((wp) =>
      populateDynamicAttrs(
        {
          CODE: wp.code,
          NAME: wp.name,
          SYMBOL: wp.symbol,
          ELEV_M: wp.elevation ?? 0,
          TEMP_C: wp.temperatureC ?? 0,
          DESC: wp.description,
        },
        wp.attributes,
        keyMap
      )
    )
  );

  return { shp, shx, dbf, prj: WGS84_PRJ };
}

function buildPolyShapefile(
  items: { points: { lat: number; lng: number }[]; attrs: Record<string, string | number> }[],
  shapeType: 3 | 5,
  fields: DbfField[]
) {
  let contentBytes = 0;
  for (const item of items) {
    // 4 (shapeType) + 32 (bbox) + 4 (numParts) + 4 (numPoints) + 4 (parts[0]) + numPoints * 16
    contentBytes += 8 + 48 + item.points.length * 16;
  }

  const shpLen = 100 + contentBytes;
  const shxLen = 100 + items.length * 8;
  const shp = new Uint8Array(shpLen);
  const shx = new Uint8Array(shxLen);
  const shpView = new DataView(shp.buffer);
  const shxView = new DataView(shx.buffer);

  let gxmin = 180,
    gymin = 90,
    gxmax = -180,
    gymax = -90;
  for (const item of items) {
    for (const pt of item.points) {
      gxmin = Math.min(gxmin, pt.lng);
      gxmax = Math.max(gxmax, pt.lng);
      gymin = Math.min(gymin, pt.lat);
      gymax = Math.max(gymax, pt.lat);
    }
  }
  if (items.length === 0) {
    gxmin = gymin = gxmax = gymax = 0;
  }

  writeShpHeader(shpView, shpLen, shapeType, gxmin, gymin, gxmax, gymax);
  writeShpHeader(shxView, shxLen, shapeType, gxmin, gymin, gxmax, gymax);

  let shpOff = 100;
  let shxOff = 100;
  items.forEach((item, idx) => {
    const numPts = item.points.length;
    const recContentWords = (48 + numPts * 16) / 2;

    shxView.setInt32(shxOff, shpOff / 2, false);
    shxView.setInt32(shxOff + 4, recContentWords, false);
    shxOff += 8;

    let xmin = 180,
      ymin = 90,
      xmax = -180,
      ymax = -90;
    for (const pt of item.points) {
      xmin = Math.min(xmin, pt.lng);
      xmax = Math.max(xmax, pt.lng);
      ymin = Math.min(ymin, pt.lat);
      ymax = Math.max(ymax, pt.lat);
    }

    shpView.setInt32(shpOff, idx + 1, false);
    shpView.setInt32(shpOff + 4, recContentWords, false);
    shpView.setInt32(shpOff + 8, shapeType, true);
    shpView.setFloat64(shpOff + 12, xmin, true);
    shpView.setFloat64(shpOff + 20, ymin, true);
    shpView.setFloat64(shpOff + 28, xmax, true);
    shpView.setFloat64(shpOff + 36, ymax, true);
    shpView.setInt32(shpOff + 44, 1, true); // 1 part
    shpView.setInt32(shpOff + 48, numPts, true);
    shpView.setInt32(shpOff + 52, 0, true); // part 0 starts at 0

    let ptOff = shpOff + 56;
    for (const pt of item.points) {
      shpView.setFloat64(ptOff, pt.lng, true);
      shpView.setFloat64(ptOff + 8, pt.lat, true);
      ptOff += 16;
    }
    shpOff = ptOff;
  });

  const dbf = buildDbf(
    fields,
    items.map((it) => it.attrs)
  );
  return { shp, shx, dbf, prj: WGS84_PRJ };
}

function buildPolygonLayerShapefile(polygons: ExportablePolygon[]) {
  const baseFields: DbfField[] = [
    { name: 'NAME', type: 'C', length: 64, decimals: 0 },
    { name: 'AREA_M2', type: 'N', length: 16, decimals: 2 },
    { name: 'AREA_HA', type: 'N', length: 14, decimals: 4 },
    { name: 'PERIM_M', type: 'N', length: 14, decimals: 2 },
    { name: 'DESC', type: 'C', length: 100, decimals: 0 },
  ];
  const { fields, keyMap } = collectDynamicDbfFields(
    polygons.map((p) => p.attributes),
    baseFields
  );
  return buildPolyShapefile(
    polygons.map((p) => ({
      points: [...p.vertices, p.vertices[0]],
      attrs: populateDynamicAttrs(
        {
          NAME: p.name,
          AREA_M2: p.areaSqMeters,
          AREA_HA: p.areaSqMeters / 10000,
          PERIM_M: p.perimeterMeters,
          DESC: p.description ?? '',
        },
        p.attributes,
        keyMap
      ),
    })),
    5,
    fields
  );
}

function buildTrackLayerShapefile(tracks: ExportableTrack[]) {
  const baseFields: DbfField[] = [
    { name: 'NAME', type: 'C', length: 64, decimals: 0 },
    { name: 'DIST_M', type: 'N', length: 14, decimals: 2 },
    { name: 'DUR_S', type: 'N', length: 12, decimals: 0 },
  ];
  const { fields, keyMap } = collectDynamicDbfFields(
    tracks.map((t) => t.attributes),
    baseFields
  );
  return buildPolyShapefile(
    tracks.map((t) => ({
      points: t.points.map((p) => ({ lat: p.lat, lng: p.lng })),
      attrs: populateDynamicAttrs(
        {
          NAME: t.name,
          DIST_M: t.distanceMeters,
          DUR_S: t.durationSeconds,
        },
        t.attributes,
        keyMap
      ),
    })),
    3,
    fields
  );
}

export type SingleShapefileTarget =
  | { kind: 'waypoint'; id: string }
  | { kind: 'polygon'; id: string }
  | { kind: 'track'; id: string }
  | { kind: 'layer_waypoints' }
  | { kind: 'layer_polygons' }
  | { kind: 'layer_tracks' };

export interface GeneratedShapefilePackage {
  name: string;
  filename: string;
  layerBaseName: string;
  geometryType: 'Point' | 'Polyline' | 'Polygon';
  scopeKind: 'feature' | 'layer';
  sourceLayer: 'waypoint' | 'polygon' | 'track';
  featureCount: number;
  blob: Blob;
  files: {
    shp: Uint8Array;
    shx: Uint8Array;
    dbf: Uint8Array;
    prj: string;
  };
}

export async function buildSingleShapefilePackage(options: {
  target: SingleShapefileTarget;
  waypoints: ExportableWaypoint[];
  polygons: ExportablePolygon[];
  tracks: ExportableTrack[];
  customName?: string;
}): Promise<GeneratedShapefilePackage> {
  const { target, waypoints, polygons, tracks, customName } = options;

  let displayTitle = '';
  let defaultStem = '';
  let geometryType: 'Point' | 'Polyline' | 'Polygon' = 'Point';
  let scopeKind: 'feature' | 'layer' = 'feature';
  let sourceLayer: 'waypoint' | 'polygon' | 'track' = 'waypoint';
  let featureCount = 0;
  let shpFiles: { shp: Uint8Array; shx: Uint8Array; dbf: Uint8Array; prj: string };

  if (target.kind === 'waypoint') {
    const wp = waypoints.find((w) => w.id === target.id);
    if (!wp) throw new Error('Selected waypoint was not found.');
    displayTitle = wp.name || wp.code;
    defaultStem = `${wp.code}_${wp.name}`;
    geometryType = 'Point';
    scopeKind = 'feature';
    sourceLayer = 'waypoint';
    featureCount = 1;
    shpFiles = buildPointShapefile([wp]);
  } else if (target.kind === 'polygon') {
    const poly = polygons.find((p) => p.id === target.id);
    if (!poly || poly.vertices.length < 3) {
      throw new Error('Selected polygon must have at least 3 vertices.');
    }
    displayTitle = poly.name;
    defaultStem = poly.name;
    geometryType = 'Polygon';
    scopeKind = 'feature';
    sourceLayer = 'polygon';
    featureCount = 1;
    shpFiles = buildPolygonLayerShapefile([poly]);
  } else if (target.kind === 'track') {
    const trk = tracks.find((t) => t.id === target.id);
    if (!trk || trk.points.length < 2) {
      throw new Error('Selected line/track must have at least 2 points.');
    }
    displayTitle = trk.name;
    defaultStem = trk.name;
    geometryType = 'Polyline';
    scopeKind = 'feature';
    sourceLayer = 'track';
    featureCount = 1;
    shpFiles = buildTrackLayerShapefile([trk]);
  } else if (target.kind === 'layer_waypoints') {
    if (waypoints.length === 0) throw new Error('No waypoints available to export.');
    displayTitle = 'Waypoints Layer';
    defaultStem = 'waypoints';
    geometryType = 'Point';
    scopeKind = 'layer';
    sourceLayer = 'waypoint';
    featureCount = waypoints.length;
    shpFiles = buildPointShapefile(waypoints);
  } else if (target.kind === 'layer_polygons') {
    const validPolys = polygons.filter((p) => p.vertices.length >= 3);
    if (validPolys.length === 0) throw new Error('No valid polygons available to export.');
    displayTitle = 'Polygons Layer';
    defaultStem = 'polygons';
    geometryType = 'Polygon';
    scopeKind = 'layer';
    sourceLayer = 'polygon';
    featureCount = validPolys.length;
    shpFiles = buildPolygonLayerShapefile(validPolys);
  } else {
    const validTracks = tracks.filter((t) => t.points.length >= 2);
    if (validTracks.length === 0) throw new Error('No valid lines/tracks available to export.');
    displayTitle = 'Tracks & Lines Layer';
    defaultStem = 'tracks_lines';
    geometryType = 'Polyline';
    scopeKind = 'layer';
    sourceLayer = 'track';
    featureCount = validTracks.length;
    shpFiles = buildTrackLayerShapefile(validTracks);
  }

  const cleanDisplayName = customName?.trim() ? customName.trim() : displayTitle;
  const layerBaseName = sanitizeShapefileStem(customName?.trim() || defaultStem, 'shapefile');
  const zip = new JSZip();
  zip.file(`${layerBaseName}.shp`, shpFiles.shp);
  zip.file(`${layerBaseName}.shx`, shpFiles.shx);
  zip.file(`${layerBaseName}.dbf`, shpFiles.dbf);
  zip.file(`${layerBaseName}.prj`, shpFiles.prj);

  const blob = await zip.generateAsync({ type: 'blob' });
  return {
    name: cleanDisplayName,
    filename: `${layerBaseName}.zip`,
    layerBaseName,
    geometryType,
    scopeKind,
    sourceLayer,
    featureCount,
    blob,
    files: shpFiles,
  };
}

export async function exportSingleShapefileZip(options: {
  target: SingleShapefileTarget;
  waypoints: ExportableWaypoint[];
  polygons: ExportablePolygon[];
  tracks: ExportableTrack[];
  customName?: string;
}): Promise<GeneratedShapefilePackage> {
  const pkg = await buildSingleShapefilePackage(options);
  triggerDownload(pkg.blob, pkg.filename);
  return pkg;
}

export function exportSingleShapefileLooseFiles(pkg: GeneratedShapefilePackage): void {
  const base = pkg.layerBaseName;
  const shpCopy = new Uint8Array(pkg.files.shp);
  const shxCopy = new Uint8Array(pkg.files.shx);
  const dbfCopy = new Uint8Array(pkg.files.dbf);
  triggerDownload(new Blob([shpCopy.buffer], { type: 'application/octet-stream' }), `${base}.shp`);
  setTimeout(
    () =>
      triggerDownload(
        new Blob([shxCopy.buffer], { type: 'application/octet-stream' }),
        `${base}.shx`
      ),
    120
  );
  setTimeout(
    () =>
      triggerDownload(
        new Blob([dbfCopy.buffer], { type: 'application/octet-stream' }),
        `${base}.dbf`
      ),
    240
  );
  setTimeout(
    () => triggerDownload(new Blob([pkg.files.prj], { type: 'text/plain;charset=utf-8' }), `${base}.prj`),
    360
  );
}

/**
 * Exports ESRI Shapefiles (.shp, .shx, .dbf, .prj) packaged in a ZIP archive.
 */
export async function exportShapefileZip(
  waypoints: Waypoint[],
  polygons: SurveyPolygon[],
  tracks: SurveyTrack[]
) {
  const zip = new JSZip();

  if (waypoints.length > 0) {
    const wpFiles = buildPointShapefile(waypoints);
    zip.file('waypoints.shp', wpFiles.shp);
    zip.file('waypoints.shx', wpFiles.shx);
    zip.file('waypoints.dbf', wpFiles.dbf);
    zip.file('waypoints.prj', wpFiles.prj);
  }

  const validPolys = polygons.filter((p) => p.vertices.length >= 3);
  if (validPolys.length > 0) {
    const polyFiles = buildPolygonLayerShapefile(validPolys);
    zip.file('polygons.shp', polyFiles.shp);
    zip.file('polygons.shx', polyFiles.shx);
    zip.file('polygons.dbf', polyFiles.dbf);
    zip.file('polygons.prj', polyFiles.prj);
  }

  const validTracks = tracks.filter((t) => t.points.length >= 2);
  if (validTracks.length > 0) {
    const trkFiles = buildTrackLayerShapefile(validTracks);
    zip.file('tracks.shp', trkFiles.shp);
    zip.file('tracks.shx', trkFiles.shx);
    zip.file('tracks.dbf', trkFiles.dbf);
    zip.file('tracks.prj', trkFiles.prj);
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(blob, `terranav-shapefiles-${Date.now()}.zip`);
}
