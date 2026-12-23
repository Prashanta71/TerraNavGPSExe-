import JSZip from 'jszip';
import {
  WAYPOINT_SYMBOLS,
  type FeatureAttributeValue,
  type ImageOverlayBounds,
  type SurveyAttributesMap,
  type Waypoint,
  type WaypointSymbol,
} from '../types/gis';
import { generateDocId } from './gisMath';

export interface ParsedKmlRecord {
  idHint: string;
  codeHint: string | null;
  name: string;
  description: string;
  symbol: WaypointSymbol;
  latitude: number;
  longitude: number;
  elevation: number | null;
  temperatureC: number | null;
  folder: string | null;
  geometryType: 'point' | 'line_centroid' | 'polygon_centroid' | 'vertex';
  attributes?: SurveyAttributesMap;
}

export interface ParsedKmlResult {
  fileName: string;
  documentName: string | null;
  folders: string[];
  pointRecords: ParsedKmlRecord[];
  derivedCentroidRecords: ParsedKmlRecord[];
  derivedVertexRecords: ParsedKmlRecord[];
  skippedCount: number;
  warnings: string[];
}

export type KmlGeometryImportMode = 'points_only' | 'points_and_centroids' | 'all_vertices';

const VALID_SYMBOLS: WaypointSymbol[] = WAYPOINT_SYMBOLS.map((s) => s.id);

function childElementsByLocalName(parent: Element, localName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.localName === localName) {
      out.push(child);
    }
  }
  return out;
}

function firstChildText(parent: Element, localName: string): string | null {
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.localName === localName) {
      return child.textContent ?? '';
    }
  }
  return null;
}

function descendantsByLocalName(root: Element, localName: string): Element[] {
  const out: Element[] = [];
  const walk = (el: Element) => {
    for (let i = 0; i < el.children.length; i++) {
      const child = el.children[i];
      if (child.localName === localName) {
        out.push(child);
      }
      walk(child);
    }
  };
  walk(root);
  return out;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const num = Number(code);
      return Number.isFinite(num) && num > 0 && num < 65536 ? String.fromCharCode(num) : '';
    });
}

function htmlDescriptionToPlainText(raw: string): string {
  if (!raw) return '';
  const withNewlines = raw
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ': ')
    .replace(/<[^>]+>/g, '');

  const decoded = decodeHtmlEntities(withNewlines);
  return decoded
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && arr[idx - 1].length > 0))
    .join('\n')
    .trim();
}

function extractHtmlTableAttributes(rawHtml: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!rawHtml || !/<tr/i.test(rawHtml)) return out;
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(rawHtml)) !== null) {
    const cells: string[] = [];
    const cellRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
      cells.push(htmlDescriptionToPlainText(cellMatch[1]));
    }
    if (cells.length >= 2 && cells[0] && cells[1]) {
      const key = cells[0].replace(/:+$/, '').trim();
      if (key && key.length <= 48 && !/^kml/i.test(key)) {
        out[key] = cells[1].trim();
      }
    }
  }
  return out;
}

function sanitizeWaypointCode(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  return cleaned.length >= 1 && /^[a-zA-Z0-9_-]+$/.test(cleaned) ? cleaned : fallback;
}

function mapSymbolHint(raw: unknown): WaypointSymbol | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!norm) return null;
  if (VALID_SYMBOLS.includes(norm as WaypointSymbol)) {
    return norm as WaypointSymbol;
  }
  if (/school|edu|campus|college|univ/.test(norm)) return 'school';
  if (/river|stream|creek|water|canal|spring|lake/.test(norm)) return 'river';
  if (/mount|peak|hill|summit|ridge|volcano/.test(norm)) return 'mountain';
  if (/bridge|culvert|overpass|crossing/.test(norm)) return 'bridge';
  if (/village|town|city|hamlet|settlement|home|house/.test(norm)) return 'village';
  if (/obs|view|lookout|camera|tower/.test(norm)) return 'observation_point';
  if (/sampl|soil|bore|well|lab|test|sensor|gauge/.test(norm)) return 'sampling_point';
  if (/survey|station|bench|pin|flag|point|marker/.test(norm)) return 'survey_point';
  return null;
}

function sanitizeAttributesMap(attrs: Record<string, unknown>): SurveyAttributesMap | undefined {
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
      if (!trimmed) continue;
      val = trimmed.slice(0, 300);
    } else if (rawVal !== null && rawVal !== undefined) {
      val = String(rawVal).trim().slice(0, 300);
    } else {
      continue;
    }
    out[key] = val;
    count += 1;
  }
  return count > 0 ? out : undefined;
}

function parseKmlCoordinateTuples(
  rawText: string
): Array<{ lat: number; lng: number; ele: number | null }> {
  const out: Array<{ lat: number; lng: number; ele: number | null }> = [];
  const tokens = rawText.trim().split(/\s+/);
  for (const token of tokens) {
    if (!token) continue;
    const parts = token.split(',');
    if (parts.length < 2) continue;
    const lng = Number(parts[0]);
    const lat = Number(parts[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
    let ele: number | null = null;
    if (parts.length >= 3 && parts[2] !== '') {
      const parsedEle = Number(parts[2]);
      if (Number.isFinite(parsedEle) && parsedEle >= -12000 && parsedEle <= 100000) {
        ele = parsedEle;
      }
    }
    out.push({ lat, lng, ele });
  }
  return out;
}

function parseExtendedData(placemark: Element): Record<string, string | number | boolean> {
  const result: Record<string, string | number | boolean> = {};
  const extNodes = descendantsByLocalName(placemark, 'ExtendedData');
  for (const ext of extNodes) {
    const dataNodes = childElementsByLocalName(ext, 'Data');
    for (const dataEl of dataNodes) {
      const key = dataEl.getAttribute('name')?.trim();
      const valText = firstChildText(dataEl, 'value')?.trim() ?? dataEl.textContent?.trim() ?? '';
      if (key && valText !== '') {
        const num = Number(valText);
        result[key] = Number.isFinite(num) && !/^0\d+/.test(valText) ? num : valText;
      }
    }

    const schemaDataNodes = childElementsByLocalName(ext, 'SchemaData');
    for (const sd of schemaDataNodes) {
      const simpleNodes = childElementsByLocalName(sd, 'SimpleData');
      for (const sEl of simpleNodes) {
        const key = sEl.getAttribute('name')?.trim();
        const valText = sEl.textContent?.trim() ?? '';
        if (key && valText !== '') {
          const num = Number(valText);
          result[key] = Number.isFinite(num) && !/^0\d+/.test(valText) ? num : valText;
        }
      }
    }
  }
  return result;
}

function pickAttrByKey(
  attrs: Record<string, unknown>,
  candidates: string[]
): string | number | boolean | null {
  const entries = Object.entries(attrs);
  for (const candidate of candidates) {
    const target = candidate.toLowerCase();
    for (const [k, v] of entries) {
      if (k.trim().toLowerCase() === target && v !== null && v !== undefined && String(v).trim() !== '') {
        return v as string | number | boolean;
      }
    }
  }
  return null;
}

function parseNumericCandidate(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[^\d.+-]/g, ' ').trim().split(/\s+/)[0];
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function extractTerraNavDescriptionMeta(plainDesc: string): {
  symbol: WaypointSymbol | null;
  elevation: number | null;
  temperatureC: number | null;
  cleanedDesc: string;
} {
  if (!plainDesc) {
    return { symbol: null, elevation: null, temperatureC: null, cleanedDesc: '' };
  }
  let symbol: WaypointSymbol | null = null;
  let elevation: number | null = null;
  let temperatureC: number | null = null;
  const keptLines: string[] = [];

  for (const line of plainDesc.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const symMatch = /^symbol\s*:\s*(.+)$/i.exec(trimmed);
    if (symMatch) {
      symbol = mapSymbolHint(symMatch[1]) ?? symbol;
      continue;
    }

    const eleMatch = /^(?:msl\s*\/\s*elevation|msl|elevation|altitude|elev)\s*:\s*(.+)$/i.exec(
      trimmed
    );
    if (eleMatch) {
      if (!/^n\/?a$/i.test(eleMatch[1].trim())) {
        const parsed = parseNumericCandidate(eleMatch[1]);
        if (parsed !== null && parsed >= -12000 && parsed <= 100000) {
          elevation = parsed;
        }
      }
      continue;
    }

    const tempMatch = /^(?:temperature|temp|temp\s*c)\s*:\s*(.+)$/i.exec(trimmed);
    if (tempMatch) {
      if (!/^n\/?a$/i.test(tempMatch[1].trim())) {
        const parsed = parseNumericCandidate(tempMatch[1]);
        if (parsed !== null && parsed >= -120 && parsed <= 120) {
          temperatureC = parsed;
        }
      }
      continue;
    }

    keptLines.push(trimmed);
  }

  return {
    symbol,
    elevation,
    temperatureC,
    cleanedDesc: keptLines.join('\n').trim().slice(0, 1000),
  };
}

function computeCentroid(coords: Array<{ lat: number; lng: number; ele: number | null }>): {
  lat: number;
  lng: number;
  ele: number | null;
} | null {
  if (coords.length === 0) return null;
  let pts = coords;
  if (
    coords.length > 3 &&
    Math.abs(coords[0].lat - coords[coords.length - 1].lat) < 1e-8 &&
    Math.abs(coords[0].lng - coords[coords.length - 1].lng) < 1e-8
  ) {
    pts = coords.slice(0, -1);
  }
  let latSum = 0;
  let lngSum = 0;
  let eleSum = 0;
  let eleCount = 0;
  for (const p of pts) {
    latSum += p.lat;
    lngSum += p.lng;
    if (p.ele !== null && p.ele !== 0) {
      eleSum += p.ele;
      eleCount += 1;
    }
  }
  return {
    lat: latSum / pts.length,
    lng: lngSum / pts.length,
    ele: eleCount > 0 ? eleSum / eleCount : null,
  };
}

function parseKmlXmlDocument(
  xmlText: string,
  fileName: string
): Omit<ParsedKmlResult, 'fileName'> {
  const cleanedXml = xmlText.replace(/^\uFEFF/, '').trim();
  const parser = new DOMParser();
  let doc = parser.parseFromString(cleanedXml, 'text/xml');

  if (doc.getElementsByTagName('parsererror').length > 0) {
    // Fallback: sanitize stray unescaped ampersands often found in Google Earth exports
    const fixedAmp = cleanedXml.replace(
      /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g,
      '&amp;'
    );
    doc = parser.parseFromString(fixedAmp, 'text/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) {
      throw new Error(`Invalid KML XML syntax in "${fileName}".`);
    }
  }

  const root = doc.documentElement;
  if (!root || root.localName !== 'kml') {
    const hasPlacemark = descendantsByLocalName(root || doc.body, 'Placemark').length > 0;
    if (!hasPlacemark) {
      throw new Error(`"${fileName}" does not appear to be a valid KML document.`);
    }
  }

  const docEl = descendantsByLocalName(root, 'Document')[0];
  const documentName = docEl ? firstChildText(docEl, 'name')?.trim() || null : null;

  const folderSet = new Set<string>();
  const pointRecords: ParsedKmlRecord[] = [];
  const derivedCentroidRecords: ParsedKmlRecord[] = [];
  const derivedVertexRecords: ParsedKmlRecord[] = [];
  const warnings: string[] = [];
  let skippedCount = 0;
  let placemarkCounter = 0;

  const visitContainer = (el: Element, folderStack: string[]) => {
    for (let i = 0; i < el.children.length; i++) {
      const child = el.children[i];
      if (child.localName === 'Document') {
        visitContainer(child, folderStack);
      } else if (child.localName === 'Folder') {
        const fName = firstChildText(child, 'name')?.trim();
        const nextStack = fName ? [...folderStack, fName] : folderStack;
        if (fName) folderSet.add(nextStack.join(' / '));
        visitContainer(child, nextStack);
      } else if (child.localName === 'Placemark') {
        placemarkCounter += 1;
        const folderLabel = folderStack.length > 0 ? folderStack.join(' / ') : null;

        const rawNameText = firstChildText(child, 'name')?.trim() || '';
        const rawDescText = firstChildText(child, 'description') ?? '';
        const styleUrl = firstChildText(child, 'styleUrl')?.trim() || '';
        const iconHref =
          descendantsByLocalName(child, 'Icon')[0]
            ? firstChildText(descendantsByLocalName(child, 'Icon')[0], 'href')?.trim() || ''
            : '';

        const extData = parseExtendedData(child);
        const tableData = extractHtmlTableAttributes(rawDescText);
        const mergedAttrsRaw: Record<string, unknown> = {
          ...tableData,
          ...extData,
        };
        if (folderLabel && !mergedAttrsRaw.folder) {
          mergedAttrsRaw.folder = folderLabel;
        }

        const plainDesc = htmlDescriptionToPlainText(rawDescText);
        const descMeta = extractTerraNavDescriptionMeta(plainDesc);

        // Parse TerraNav "CODE: Name" pattern if present
        let codeHint: string | null = null;
        let resolvedName = rawNameText;
        const codeAttr = pickAttrByKey(mergedAttrsRaw, ['code', 'wp_code', 'id_code', 'station_id']);
        if (codeAttr !== null) {
          codeHint = String(codeAttr).trim();
        } else {
          const prefixMatch = /^([A-Za-z0-9_-]{2,20})\s*:\s+(.+)$/.exec(rawNameText);
          if (prefixMatch) {
            codeHint = prefixMatch[1];
            resolvedName = prefixMatch[2].trim();
          }
        }
        if (!resolvedName) {
          resolvedName =
            (pickAttrByKey(mergedAttrsRaw, ['name', 'title', 'label']) as string | null) ||
            `KML Point ${placemarkCounter}`;
        }

        const symAttr = pickAttrByKey(mergedAttrsRaw, ['symbol', 'sym', 'type', 'category', 'icon']);
        const resolvedSymbol: WaypointSymbol =
          descMeta.symbol ??
          mapSymbolHint(symAttr) ??
          mapSymbolHint(styleUrl) ??
          mapSymbolHint(iconHref) ??
          mapSymbolHint(folderLabel) ??
          mapSymbolHint(resolvedName) ??
          'survey_point';

        const eleAttr = pickAttrByKey(mergedAttrsRaw, [
          'elevation',
          'ele',
          'msl',
          'altitude',
          'alt',
          'elevation_m',
          'msl_m',
        ]);
        const attrEle = parseNumericCandidate(eleAttr);

        const tempAttr = pickAttrByKey(mergedAttrsRaw, [
          'temperaturec',
          'temperature',
          'temp_c',
          'temp',
          'deg_c',
        ]);
        const attrTemp = parseNumericCandidate(tempAttr);
        const resolvedTemp =
          descMeta.temperatureC !== null
            ? descMeta.temperatureC
            : attrTemp !== null && attrTemp >= -120 && attrTemp <= 120
              ? attrTemp
              : null;

        const sanitizedAttrs = sanitizeAttributesMap(mergedAttrsRaw);

        // Extract geometries inside this Placemark
        const pointNodes = descendantsByLocalName(child, 'Point');
        const lineNodes = descendantsByLocalName(child, 'LineString');
        const polygonNodes = descendantsByLocalName(child, 'Polygon');
        const gxTrackNodes = descendantsByLocalName(child, 'Track');

        let hadAnyGeometry = false;

        if (pointNodes.length > 0) {
          pointNodes.forEach((ptEl, ptIdx) => {
            const coordText = firstChildText(ptEl, 'coordinates') ?? '';
            const altitudeMode = firstChildText(ptEl, 'altitudeMode')?.trim() || '';
            const coords = parseKmlCoordinateTuples(coordText);
            if (coords.length === 0) {
              skippedCount += 1;
              return;
            }
            hadAnyGeometry = true;
            const c = coords[0];
            const coordEle =
              c.ele !== null && (c.ele !== 0 || altitudeMode === 'absolute') ? c.ele : null;
            const resolvedEle =
              descMeta.elevation !== null
                ? descMeta.elevation
                : attrEle !== null && attrEle >= -12000 && attrEle <= 100000
                  ? attrEle
                  : coordEle;

            pointRecords.push({
              idHint: `pt_${placemarkCounter}_${ptIdx}`,
              codeHint: pointNodes.length > 1 && codeHint ? `${codeHint}_${ptIdx + 1}` : codeHint,
              name: (pointNodes.length > 1 ? `${resolvedName} (${ptIdx + 1})` : resolvedName).slice(
                0,
                120
              ),
              description: descMeta.cleanedDesc,
              symbol: resolvedSymbol,
              latitude: c.lat,
              longitude: c.lng,
              elevation: resolvedEle,
              temperatureC: resolvedTemp,
              folder: folderLabel,
              geometryType: 'point',
              attributes: sanitizedAttrs,
            });
          });
        }

        // LineStrings -> optional centroid & vertices
        lineNodes.forEach((lineEl, lIdx) => {
          const coords = parseKmlCoordinateTuples(firstChildText(lineEl, 'coordinates') ?? '');
          if (coords.length === 0) return;
          hadAnyGeometry = true;
          const mid = coords[Math.floor(coords.length / 2)];
          derivedCentroidRecords.push({
            idHint: `line_c_${placemarkCounter}_${lIdx}`,
            codeHint: codeHint ? `${codeHint}_L${lIdx + 1}` : null,
            name: (lineNodes.length > 1 ? `${resolvedName} #${lIdx + 1}` : resolvedName).slice(
              0,
              120
            ),
            description: descMeta.cleanedDesc,
            symbol: resolvedSymbol,
            latitude: mid.lat,
            longitude: mid.lng,
            elevation: descMeta.elevation ?? attrEle ?? (mid.ele && mid.ele !== 0 ? mid.ele : null),
            temperatureC: resolvedTemp,
            folder: folderLabel,
            geometryType: 'line_centroid',
            attributes: sanitizedAttrs,
          });
          coords.forEach((pt, vIdx) => {
            derivedVertexRecords.push({
              idHint: `line_v_${placemarkCounter}_${lIdx}_${vIdx}`,
              codeHint: null,
              name: `${resolvedName} Pt ${vIdx + 1}`.slice(0, 120),
              description: descMeta.cleanedDesc,
              symbol: resolvedSymbol,
              latitude: pt.lat,
              longitude: pt.lng,
              elevation:
                descMeta.elevation ?? attrEle ?? (pt.ele && pt.ele !== 0 ? pt.ele : null),
              temperatureC: resolvedTemp,
              folder: folderLabel,
              geometryType: 'vertex',
              attributes: sanitizedAttrs,
            });
          });
        });

        // Polygons -> optional centroid & vertices
        polygonNodes.forEach((polyEl, pIdx) => {
          const outerEl = descendantsByLocalName(polyEl, 'outerBoundaryIs')[0] ?? polyEl;
          const ringEl = descendantsByLocalName(outerEl, 'LinearRing')[0] ?? outerEl;
          const coords = parseKmlCoordinateTuples(firstChildText(ringEl, 'coordinates') ?? '');
          if (coords.length === 0) return;
          hadAnyGeometry = true;
          const centroid = computeCentroid(coords);
          if (centroid) {
            derivedCentroidRecords.push({
              idHint: `poly_c_${placemarkCounter}_${pIdx}`,
              codeHint: codeHint ? `${codeHint}_P${pIdx + 1}` : null,
              name: (polygonNodes.length > 1
                ? `${resolvedName} #${pIdx + 1}`
                : resolvedName
              ).slice(0, 120),
              description: descMeta.cleanedDesc,
              symbol: resolvedSymbol,
              latitude: centroid.lat,
              longitude: centroid.lng,
              elevation: descMeta.elevation ?? attrEle ?? centroid.ele,
              temperatureC: resolvedTemp,
              folder: folderLabel,
              geometryType: 'polygon_centroid',
              attributes: sanitizedAttrs,
            });
          }
          const uniqueEnd =
            coords.length > 3 &&
            Math.abs(coords[0].lat - coords[coords.length - 1].lat) < 1e-8 &&
            Math.abs(coords[0].lng - coords[coords.length - 1].lng) < 1e-8
              ? coords.slice(0, -1)
              : coords;
          uniqueEnd.forEach((pt, vIdx) => {
            derivedVertexRecords.push({
              idHint: `poly_v_${placemarkCounter}_${pIdx}_${vIdx}`,
              codeHint: null,
              name: `${resolvedName} V${vIdx + 1}`.slice(0, 120),
              description: descMeta.cleanedDesc,
              symbol: resolvedSymbol,
              latitude: pt.lat,
              longitude: pt.lng,
              elevation:
                descMeta.elevation ?? attrEle ?? (pt.ele && pt.ele !== 0 ? pt.ele : null),
              temperatureC: resolvedTemp,
              folder: folderLabel,
              geometryType: 'vertex',
              attributes: sanitizedAttrs,
            });
          });
        });

        // gx:Track -> coordinate tuples use "lng lat ele" inside <gx:coord>
        gxTrackNodes.forEach((trkEl, tIdx) => {
          const coordEls = childElementsByLocalName(trkEl, 'coord');
          const trackPts: Array<{ lat: number; lng: number; ele: number | null }> = [];
          for (const cEl of coordEls) {
            const parts = (cEl.textContent ?? '').trim().split(/\s+/);
            if (parts.length < 2) continue;
            const lng = Number(parts[0]);
            const lat = Number(parts[1]);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
            if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
            const parsedEle = parts.length >= 3 ? Number(parts[2]) : NaN;
            const ele =
              Number.isFinite(parsedEle) && parsedEle >= -12000 && parsedEle <= 100000
                ? parsedEle
                : null;
            trackPts.push({ lat, lng, ele });
          }
          if (trackPts.length === 0) return;
          hadAnyGeometry = true;
          const mid = trackPts[Math.floor(trackPts.length / 2)];
          derivedCentroidRecords.push({
            idHint: `gx_c_${placemarkCounter}_${tIdx}`,
            codeHint: null,
            name: resolvedName.slice(0, 120),
            description: descMeta.cleanedDesc,
            symbol: resolvedSymbol,
            latitude: mid.lat,
            longitude: mid.lng,
            elevation: descMeta.elevation ?? attrEle ?? (mid.ele && mid.ele !== 0 ? mid.ele : null),
            temperatureC: resolvedTemp,
            folder: folderLabel,
            geometryType: 'line_centroid',
            attributes: sanitizedAttrs,
          });
          trackPts.forEach((pt, vIdx) => {
            derivedVertexRecords.push({
              idHint: `gx_v_${placemarkCounter}_${tIdx}_${vIdx}`,
              codeHint: null,
              name: `${resolvedName} Trk ${vIdx + 1}`.slice(0, 120),
              description: descMeta.cleanedDesc,
              symbol: resolvedSymbol,
              latitude: pt.lat,
              longitude: pt.lng,
              elevation:
                descMeta.elevation ?? attrEle ?? (pt.ele && pt.ele !== 0 ? pt.ele : null),
              temperatureC: resolvedTemp,
              folder: folderLabel,
              geometryType: 'vertex',
              attributes: sanitizedAttrs,
            });
          });
        });

        if (!hadAnyGeometry && pointNodes.length === 0) {
          skippedCount += 1;
        }
      } else {
        visitContainer(child, folderStack);
      }
    }
  };

  if (root) {
    visitContainer(root, []);
  }

  if (placemarkCounter === 0) {
    warnings.push('No <Placemark> elements were found in this KML file.');
  } else if (pointRecords.length === 0 && derivedCentroidRecords.length > 0) {
    warnings.push(
      `No <Point> placemarks were found, but ${derivedCentroidRecords.length} Line/Polygon feature(s) can be converted to Waypoints.`
    );
  }

  return {
    documentName,
    folders: Array.from(folderSet),
    pointRecords,
    derivedCentroidRecords,
    derivedVertexRecords,
    skippedCount,
    warnings,
  };
}

export async function parseKmlOrKmzFile(file: File): Promise<ParsedKmlResult> {
  const lower = file.name.trim().toLowerCase();
  if (lower.endsWith('.kmz')) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const entries = Object.values(zip.files).filter(
      (entry) => !entry.dir && entry.name.toLowerCase().endsWith('.kml')
    );
    if (entries.length === 0) {
      throw new Error(`No .kml file found inside "${file.name}".`);
    }
    // Prioritize doc.kml at root, else parse all .kml entries in archive
    entries.sort((a, b) => {
      const aDoc = /(^|\/)doc\.kml$/i.test(a.name) ? 0 : 1;
      const bDoc = /(^|\/)doc\.kml$/i.test(b.name) ? 0 : 1;
      return aDoc - bDoc || a.name.localeCompare(b.name);
    });

    const combined: ParsedKmlResult = {
      fileName: file.name,
      documentName: null,
      folders: [],
      pointRecords: [],
      derivedCentroidRecords: [],
      derivedVertexRecords: [],
      skippedCount: 0,
      warnings: [],
    };
    const folderSet = new Set<string>();
    for (const entry of entries) {
      const kmlText = await entry.async('string');
      const parsed = parseKmlXmlDocument(kmlText, entry.name);
      if (!combined.documentName && parsed.documentName) {
        combined.documentName = parsed.documentName;
      }
      parsed.folders.forEach((f) => folderSet.add(f));
      combined.pointRecords.push(...parsed.pointRecords);
      combined.derivedCentroidRecords.push(...parsed.derivedCentroidRecords);
      combined.derivedVertexRecords.push(...parsed.derivedVertexRecords);
      combined.skippedCount += parsed.skippedCount;
      combined.warnings.push(...parsed.warnings);
    }
    combined.folders = Array.from(folderSet);
    return combined;
  }

  if (lower.endsWith('.kml') || file.type.includes('kml') || file.type.includes('xml')) {
    const text = await file.text();
    const parsed = parseKmlXmlDocument(text, file.name);
    return {
      fileName: file.name,
      ...parsed,
    };
  }

  throw new Error('Unsupported file format. Please select a .kml or .kmz file.');
}

export function selectKmlRecordsForImport(
  parsed: ParsedKmlResult,
  geomMode: KmlGeometryImportMode
): ParsedKmlRecord[] {
  if (geomMode === 'points_only') {
    return parsed.pointRecords;
  }
  if (geomMode === 'points_and_centroids') {
    return [...parsed.pointRecords, ...parsed.derivedCentroidRecords];
  }
  return [...parsed.pointRecords, ...parsed.derivedVertexRecords];
}

export interface BuildWaypointsFromKmlOptions {
  existingWaypoints: Waypoint[];
  records: ParsedKmlRecord[];
  codePrefix?: string; // empty = auto WP### or preserve valid KML code
  overrideSymbol?: WaypointSymbol | 'auto';
}

export function buildWaypointsFromKmlRecords(options: BuildWaypointsFromKmlOptions): {
  waypoints: Array<Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>>;
  bounds: ImageOverlayBounds | null;
} {
  const { existingWaypoints, records, codePrefix = '', overrideSymbol = 'auto' } = options;

  const usedCodes = new Set(existingWaypoints.map((w) => w.code.trim().toUpperCase()));
  let maxWpNum = 0;
  for (const wp of existingWaypoints) {
    const m = /^WP(\d+)$/i.exec(wp.code.trim());
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxWpNum) maxWpNum = n;
    }
  }

  const cleanPrefix = codePrefix.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12);
  let customCounter = 0;

  const waypoints: Array<Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>> = [];

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const rec of records) {
    if (
      !Number.isFinite(rec.latitude) ||
      !Number.isFinite(rec.longitude) ||
      rec.latitude < -90 ||
      rec.latitude > 90 ||
      rec.longitude < -180 ||
      rec.longitude > 180
    ) {
      continue;
    }

    let finalCode = '';
    if (cleanPrefix) {
      do {
        customCounter += 1;
        finalCode = sanitizeWaypointCode(
          `${cleanPrefix}_${String(customCounter).padStart(3, '0')}`,
          `KML${customCounter}`
        );
      } while (usedCodes.has(finalCode.toUpperCase()));
    } else if (rec.codeHint) {
      const candidate = sanitizeWaypointCode(rec.codeHint, '');
      if (candidate && !usedCodes.has(candidate.toUpperCase())) {
        finalCode = candidate;
      }
    }

    if (!finalCode) {
      do {
        maxWpNum += 1;
        finalCode = `WP${String(maxWpNum).padStart(3, '0')}`;
      } while (usedCodes.has(finalCode.toUpperCase()));
    }
    usedCodes.add(finalCode.toUpperCase());

    const symbol: WaypointSymbol =
      overrideSymbol === 'auto' ? rec.symbol : overrideSymbol;

    waypoints.push({
      id: generateDocId('wp'),
      code: finalCode,
      name: (rec.name.trim() || finalCode).slice(0, 120),
      description: rec.description.slice(0, 1000),
      symbol,
      latitude: rec.latitude,
      longitude: rec.longitude,
      elevation:
        rec.elevation !== null &&
        Number.isFinite(rec.elevation) &&
        rec.elevation >= -12000 &&
        rec.elevation <= 100000
          ? Number(rec.elevation.toFixed(2))
          : null,
      temperatureC:
        rec.temperatureC !== null &&
        Number.isFinite(rec.temperatureC) &&
        rec.temperatureC >= -120 &&
        rec.temperatureC <= 120
          ? Number(rec.temperatureC.toFixed(2))
          : null,
      accuracy: null,
      source: 'manual',
      ...(rec.attributes ? { attributes: rec.attributes } : {}),
    });

    minLat = Math.min(minLat, rec.latitude);
    maxLat = Math.max(maxLat, rec.latitude);
    minLng = Math.min(minLng, rec.longitude);
    maxLng = Math.max(maxLng, rec.longitude);
  }

  let bounds: ImageOverlayBounds | null = null;
  if (waypoints.length > 0 && Number.isFinite(minLat)) {
    const latPad = Math.max(0.001, (maxLat - minLat) * 0.12);
    const lngPad = Math.max(0.001, (maxLng - minLng) * 0.12);
    bounds = {
      south: Math.max(-85, minLat - latPad),
      north: Math.min(85, maxLat + latPad),
      west: Math.max(-180, minLng - lngPad),
      east: Math.min(180, maxLng + lngPad),
    };
  }

  return { waypoints, bounds };
}
