import { jsPDF } from 'jspdf';
import type {
  CustomAttributeField,
  ImageOverlayBounds,
  MapDrawingStroke,
  RenderedImageOverlay,
  SpatialLayerTarget,
  SpatialRasterOverlay,
  SurveyPolygon,
  SurveyTrack,
  Waypoint,
} from '../types/gis';
import { WAYPOINT_SYMBOLS } from '../types/gis';
import { getMergedFieldsForLayer } from '../hooks/useAttributeSchemas';
import {
  formatCompactArea,
  formatDistance,
  geodesicDistanceMeters,
  polygonCentroid,
} from './gisMath';
import { getColorRampStops, selectContourLabelAnchors } from './spatialAnalysis';
import {
  getSvgDashArray,
  isRoundCapLineStyle,
  resolveTrackStyleFromRule,
  resolveWaypointStyleFromRule,
  type LayerSymbologyRule,
} from './layerSymbology';
import { buildWorldLocatorSvg } from './worldLocatorSvg';

export type LayoutPageSizeId =
  | 'a4_landscape'
  | 'a4_portrait'
  | 'a3_landscape'
  | 'letter_landscape'
  | 'square_1_1';

export type LayoutThemeId = 'classic_light' | 'blueprint_dark' | 'minimal_white';
export type LayoutBackdropId = 'none' | 'osm_tiles' | 'topo_tiles';
export type LayoutNorthArrowStyle = 'compass_rose' | 'classic_arrow' | 'minimal_n';
export type LayoutScaleUnits = 'metric' | 'imperial' | 'both';
export type LayoutExtentMode = 'auto_fit' | 'current_view';
export type LabelFontFamilyId = 'sans' | 'serif' | 'mono' | 'display';

export interface LayerLabelConfig {
  enabled: boolean;
  fieldId: string;
  fontFamily: LabelFontFamilyId;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  color: string; // 'auto' or hex color
  haloColor: string; // 'auto' or hex color
  haloWidth: number;
  autoFitScale: boolean;
  textOverrides: Record<string, string>;
}

export type LayoutFeatureLabelsConfig = Record<SpatialLayerTarget, LayerLabelConfig>;

export function createDefaultLayerLabelsConfig(): LayoutFeatureLabelsConfig {
  return {
    polygon: {
      enabled: false,
      fieldId: 'name',
      fontFamily: 'sans',
      fontSize: 10.5,
      fontWeight: 'bold',
      fontStyle: 'normal',
      color: 'auto',
      haloColor: 'auto',
      haloWidth: 2.6,
      autoFitScale: true,
      textOverrides: {},
    },
    track: {
      enabled: false,
      fieldId: 'name',
      fontFamily: 'sans',
      fontSize: 9.5,
      fontWeight: 'bold',
      fontStyle: 'italic',
      color: 'auto',
      haloColor: 'auto',
      haloWidth: 2.5,
      autoFitScale: true,
      textOverrides: {},
    },
    waypoint: {
      enabled: true,
      fieldId: 'code',
      fontFamily: 'sans',
      fontSize: 9.5,
      fontWeight: 'bold',
      fontStyle: 'normal',
      color: 'auto',
      haloColor: 'auto',
      haloWidth: 2.6,
      autoFitScale: true,
      textOverrides: {},
    },
  };
}

export type LegendLayerKey =
  | 'waypoints'
  | 'tracks'
  | 'polygons'
  | 'drawings'
  | 'imageOverlays'
  | 'spatialOverlay';

export const DEFAULT_LEGEND_LAYER_ORDER: LegendLayerKey[] = [
  'waypoints',
  'tracks',
  'polygons',
  'drawings',
  'imageOverlays',
  'spatialOverlay',
];

export interface MapCustomTextItem {
  id: string;
  text: string;
  rx: number;
  ry: number;
  rotationDeg: number;
  fontFamily: LabelFontFamilyId;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  color: string;
  haloColor: string;
  haloWidth: number;
}

export interface LegendHitBox {
  key: string;
  label: string;
  defaultText: string;
  currentText: string;
  x: number;
  y: number;
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
}

export interface MapLayoutOverlayMeta {
  svgWidth: number;
  svgHeight: number;
  mapX: number;
  mapY: number;
  mapW: number;
  mapH: number;
  spanNx: number;
  spanNy: number;
  scaleRatio: number;
  legendHits: LegendHitBox[];
}

export interface MapLegendConfig {
  title: string;
  includedLayers: Record<LegendLayerKey, boolean>;
  layerOrder: LegendLayerKey[];
  layerLabels: Record<LegendLayerKey, string>;
  showFeatureCounts: boolean;
  maxItemsPerGroup: number;
  selectedPolygonIds: string[] | null;
  selectedTrackIds: string[] | null;
  onlyIncludeVisibleMapLayers: boolean;
  textOverrides?: Record<string, string>;
}

export function createDefaultLegendConfig(): MapLegendConfig {
  return {
    title: 'LEGEND',
    includedLayers: {
      waypoints: true,
      tracks: true,
      polygons: true,
      drawings: true,
      imageOverlays: true,
      spatialOverlay: true,
    },
    layerOrder: [...DEFAULT_LEGEND_LAYER_ORDER],
    layerLabels: {
      waypoints: 'Waypoints',
      tracks: 'Lines / Tracks',
      polygons: 'Polygons',
      drawings: 'Map Sketches',
      imageOverlays: 'Georeferenced Map Image',
      spatialOverlay: 'Spatial Analysis Surface',
    },
    showFeatureCounts: true,
    maxItemsPerGroup: 12,
    selectedPolygonIds: null,
    selectedTrackIds: null,
    onlyIncludeVisibleMapLayers: true,
    textOverrides: {},
  };
}

export interface MapLayoutConfig {
  title: string;
  subtitle: string;
  author: string;
  dateText: string;
  notes: string;
  pageSize: LayoutPageSizeId;
  theme: LayoutThemeId;
  backdrop: LayoutBackdropId;
  northArrowStyle: LayoutNorthArrowStyle;
  scaleUnits: LayoutScaleUnits;
  extentMode: LayoutExtentMode;
  mapZoomFactor?: number;
  mapPanNorm?: { dx: number; dy: number };
  showGrid: boolean;
  showLegend: boolean;
  legendConfig: MapLegendConfig;
  showStatsBox: boolean;
  showWorldMap?: boolean;
  showNorthArrow: boolean;
  showScaleBar: boolean;
  showWaypoints: boolean;
  showWaypointLabels: boolean;
  showPolygons: boolean;
  showTracks: boolean;
  showDrawings: boolean;
  showImageOverlays: boolean;
  showSpatialOverlay: boolean;
  featureLabels: LayoutFeatureLabelsConfig;
  customTexts?: MapCustomTextItem[];
  showAttributeTable: boolean;
  attributeTableLayer: SpatialLayerTarget;
  attributeTableTitle: string;
  attributeTableColumns: string[];
  attributeTableSelectedIds: string[] | null;
  attributeTableMaxRows: number;
}

export interface PageSpec {
  id: LayoutPageSizeId;
  label: string;
  widthMm: number;
  heightMm: number;
  orientation: 'landscape' | 'portrait';
  svgWidth: number;
  svgHeight: number;
  layoutSide: 'right' | 'bottom';
}

export const PAGE_SPECS: Record<LayoutPageSizeId, PageSpec> = {
  a4_landscape: {
    id: 'a4_landscape',
    label: 'A4 Landscape (297 × 210 mm)',
    widthMm: 297,
    heightMm: 210,
    orientation: 'landscape',
    svgWidth: 1122,
    svgHeight: 794,
    layoutSide: 'right',
  },
  a4_portrait: {
    id: 'a4_portrait',
    label: 'A4 Portrait (210 × 297 mm)',
    widthMm: 210,
    heightMm: 297,
    orientation: 'portrait',
    svgWidth: 794,
    svgHeight: 1122,
    layoutSide: 'bottom',
  },
  a3_landscape: {
    id: 'a3_landscape',
    label: 'A3 Landscape (420 × 297 mm)',
    widthMm: 420,
    heightMm: 297,
    orientation: 'landscape',
    svgWidth: 1400,
    svgHeight: 990,
    layoutSide: 'right',
  },
  letter_landscape: {
    id: 'letter_landscape',
    label: 'US Letter Landscape (11 × 8.5 in)',
    widthMm: 279.4,
    heightMm: 215.9,
    orientation: 'landscape',
    svgWidth: 1056,
    svgHeight: 816,
    layoutSide: 'right',
  },
  square_1_1: {
    id: 'square_1_1',
    label: 'Square Sheet (240 × 240 mm)',
    widthMm: 240,
    heightMm: 240,
    orientation: 'landscape',
    svgWidth: 1000,
    svgHeight: 1000,
    layoutSide: 'bottom',
  },
};

export interface LayoutThemePalette {
  sheetBg: string;
  panelBg: string;
  mapBg: string;
  borderPrimary: string;
  borderMuted: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  gridLine: string;
  scaleFillDark: string;
  scaleFillLight: string;
  hudBg: string;
}

export const THEMES: Record<LayoutThemeId, LayoutThemePalette> = {
  classic_light: {
    sheetBg: '#F8FAFC',
    panelBg: '#FFFFFF',
    mapBg: '#EEF2F6',
    borderPrimary: '#1E293B',
    borderMuted: '#CBD5E1',
    textPrimary: '#0F172A',
    textSecondary: '#334155',
    textMuted: '#64748B',
    accent: '#0284C7',
    gridLine: 'rgba(100, 116, 139, 0.28)',
    scaleFillDark: '#0F172A',
    scaleFillLight: '#FFFFFF',
    hudBg: 'rgba(255, 255, 255, 0.9)',
  },
  blueprint_dark: {
    sheetBg: '#0B0E17',
    panelBg: '#111722',
    mapBg: '#07090E',
    borderPrimary: '#38BDF8',
    borderMuted: '#1E293B',
    textPrimary: '#F8FAFC',
    textSecondary: '#CBD5E1',
    textMuted: '#94A3B8',
    accent: '#38BDF8',
    gridLine: 'rgba(56, 189, 248, 0.18)',
    scaleFillDark: '#0F172A',
    scaleFillLight: '#F8FAFC',
    hudBg: 'rgba(11, 14, 23, 0.9)',
  },
  minimal_white: {
    sheetBg: '#FFFFFF',
    panelBg: '#FFFFFF',
    mapBg: '#FAFAFA',
    borderPrimary: '#18181B',
    borderMuted: '#E4E4E7',
    textPrimary: '#09090B',
    textSecondary: '#3F3F46',
    textMuted: '#71717A',
    accent: '#18181B',
    gridLine: 'rgba(113, 113, 122, 0.22)',
    scaleFillDark: '#18181B',
    scaleFillLight: '#FFFFFF',
    hudBg: 'rgba(255, 255, 255, 0.92)',
  },
};

export interface LayoutDataset {
  waypoints: Waypoint[];
  polygons: SurveyPolygon[];
  tracks: SurveyTrack[];
  drawings: MapDrawingStroke[];
  imageOverlays: RenderedImageOverlay[];
  spatialOverlay: SpatialRasterOverlay | null;
  polygonSymbology?: LayerSymbologyRule | null;
  trackSymbology?: LayerSymbologyRule | null;
  waypointSymbology?: LayerSymbologyRule | null;
  schemaByLayer?: Record<SpatialLayerTarget, CustomAttributeField[]>;
  currentView?: { center: { lat: number; lng: number }; latSpan: number };
}

export interface LayoutAttributeColumnDef {
  id: string;
  label: string;
  align: 'left' | 'right';
  weight: number;
  isCustom?: boolean;
}

export interface LayoutAttributeRowSummary {
  id: string;
  label: string;
  sublabel: string;
}

export function getAvailableAttributeColumns(
  layer: SpatialLayerTarget,
  data: Pick<LayoutDataset, 'waypoints' | 'polygons' | 'tracks' | 'schemaByLayer'>
): LayoutAttributeColumnDef[] {
  const schemaFields = data.schemaByLayer?.[layer] ?? [];
  const records =
    layer === 'waypoint'
      ? data.waypoints
      : layer === 'polygon'
        ? data.polygons
        : data.tracks;
  const customFields = getMergedFieldsForLayer(layer, schemaFields, records);

  const builtIn: LayoutAttributeColumnDef[] =
    layer === 'waypoint'
      ? [
          { id: 'code', label: 'Code', align: 'left', weight: 0.9 },
          { id: 'name', label: 'Name', align: 'left', weight: 1.5 },
          { id: 'symbol', label: 'Symbol', align: 'left', weight: 1.0 },
          { id: 'latitude', label: 'Latitude', align: 'right', weight: 1.15 },
          { id: 'longitude', label: 'Longitude', align: 'right', weight: 1.15 },
          { id: 'elevation', label: 'MSL / Elev (m)', align: 'right', weight: 0.9 },
          { id: 'temperatureC', label: 'Temp (°C)', align: 'right', weight: 0.85 },
          { id: 'accuracy', label: 'Acc (m)', align: 'right', weight: 0.8 },
          { id: 'source', label: 'Source', align: 'left', weight: 0.85 },
          { id: 'description', label: 'Description', align: 'left', weight: 1.6 },
        ]
      : layer === 'polygon'
        ? [
            { id: 'name', label: 'Name', align: 'left', weight: 1.6 },
            { id: 'areaHa', label: 'Area (ha)', align: 'right', weight: 1.0 },
            { id: 'areaSqMeters', label: 'Area (m²)', align: 'right', weight: 1.1 },
            { id: 'perimeterMeters', label: 'Perimeter', align: 'right', weight: 1.05 },
            { id: 'vertexCount', label: 'Vertices', align: 'right', weight: 0.75 },
            { id: 'description', label: 'Description', align: 'left', weight: 1.6 },
          ]
        : [
            { id: 'name', label: 'Name', align: 'left', weight: 1.6 },
            { id: 'distanceMeters', label: 'Distance', align: 'right', weight: 1.05 },
            { id: 'durationSeconds', label: 'Duration', align: 'right', weight: 0.95 },
            { id: 'pointCount', label: 'Points', align: 'right', weight: 0.75 },
          ];

  const customCols: LayoutAttributeColumnDef[] = customFields.map((cf) => ({
    id: `attr:${cf.key}`,
    label: cf.label,
    align: cf.type === 'number' ? 'right' : 'left',
    weight: cf.type === 'number' ? 1.0 : 1.35,
    isCustom: true,
  }));

  return [...builtIn, ...customCols];
}

export function getDefaultAttributeColumns(
  layer: SpatialLayerTarget,
  data: Pick<LayoutDataset, 'waypoints' | 'polygons' | 'tracks' | 'schemaByLayer'>
): string[] {
  const all = getAvailableAttributeColumns(layer, data);
  const baseDefaults =
    layer === 'waypoint'
      ? ['code', 'name', 'latitude', 'longitude', 'elevation', 'temperatureC']
      : layer === 'polygon'
        ? ['name', 'areaHa', 'perimeterMeters', 'vertexCount']
        : ['name', 'distanceMeters', 'durationSeconds', 'pointCount'];

  const customAdditions = all
    .filter((c) => c.isCustom)
    .slice(0, 2)
    .map((c) => c.id);

  const validSet = new Set(all.map((c) => c.id));
  return [...baseDefaults.filter((id) => validSet.has(id)), ...customAdditions];
}

export function getAttributeLayerRows(
  layer: SpatialLayerTarget,
  data: Pick<LayoutDataset, 'waypoints' | 'polygons' | 'tracks'>
): LayoutAttributeRowSummary[] {
  if (layer === 'waypoint') {
    return data.waypoints.map((w) => ({
      id: w.id,
      label: `${w.code} · ${w.name}`,
      sublabel: `${w.latitude.toFixed(4)}, ${w.longitude.toFixed(4)}`,
    }));
  }
  if (layer === 'polygon') {
    return data.polygons.map((p) => ({
      id: p.id,
      label: p.name,
      sublabel: formatCompactArea(p.areaSqMeters),
    }));
  }
  return data.tracks.map((t) => ({
    id: t.id,
    label: t.name,
    sublabel: formatDistance(t.distanceMeters),
  }));
}

function formatDurationCompact(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0s';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

function formatCustomAttributeValue(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '—';
    return Math.abs(val) >= 1000
      ? val.toLocaleString(undefined, { maximumFractionDigits: 2 })
      : Number.isInteger(val)
        ? String(val)
        : val.toFixed(2);
  }
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  return String(val);
}

function readWaypointCell(w: Waypoint, colId: string): string {
  if (colId.startsWith('attr:')) {
    return formatCustomAttributeValue(w.attributes?.[colId.slice(5)]);
  }
  switch (colId) {
    case 'code':
      return w.code || '—';
    case 'name':
      return w.name || '—';
    case 'symbol': {
      const meta = WAYPOINT_SYMBOLS.find((s) => s.id === w.symbol);
      return meta?.label ?? w.symbol;
    }
    case 'latitude':
      return w.latitude.toFixed(5);
    case 'longitude':
      return w.longitude.toFixed(5);
    case 'elevation':
      return w.elevation !== null && Number.isFinite(w.elevation)
        ? w.elevation.toFixed(1)
        : '—';
    case 'temperatureC':
      return w.temperatureC !== null &&
        w.temperatureC !== undefined &&
        Number.isFinite(w.temperatureC)
        ? w.temperatureC.toFixed(1)
        : '—';
    case 'accuracy':
      return w.accuracy !== null && Number.isFinite(w.accuracy)
        ? w.accuracy.toFixed(1)
        : '—';
    case 'source':
      return w.source === 'gps' ? 'GPS' : w.source === 'map_click' ? 'Map' : 'Manual';
    case 'description':
      return w.description?.trim() || '—';
    default:
      return '—';
  }
}

function readPolygonCell(p: SurveyPolygon, colId: string): string {
  if (colId.startsWith('attr:')) {
    return formatCustomAttributeValue(p.attributes?.[colId.slice(5)]);
  }
  switch (colId) {
    case 'name':
      return p.name || '—';
    case 'areaHa':
      return (p.areaSqMeters / 10000).toFixed(2);
    case 'areaSqMeters':
      return Math.round(p.areaSqMeters).toLocaleString();
    case 'perimeterMeters':
      return formatDistance(p.perimeterMeters);
    case 'vertexCount':
      return String(p.vertices.length);
    case 'description':
      return p.description?.trim() || '—';
    default:
      return '—';
  }
}

function readTrackCell(t: SurveyTrack, colId: string): string {
  if (colId.startsWith('attr:')) {
    return formatCustomAttributeValue(t.attributes?.[colId.slice(5)]);
  }
  switch (colId) {
    case 'name':
      return t.name || '—';
    case 'distanceMeters':
      return formatDistance(t.distanceMeters);
    case 'durationSeconds':
      return formatDurationCompact(t.durationSeconds);
    case 'pointCount':
      return String(t.points.length);
    default:
      return '—';
  }
}

function truncateToChars(text: string, maxChars: number): string {
  if (maxChars <= 2) return text.slice(0, Math.max(1, maxChars));
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

export function resolveFeatureLabelText(
  layer: SpatialLayerTarget,
  record: Waypoint | SurveyPolygon | SurveyTrack,
  fieldId: string,
  overrides?: Record<string, string>
): string {
  const override = overrides?.[record.id];
  if (override !== undefined && override.trim() !== '') {
    return override.trim();
  }
  if (layer === 'waypoint') {
    const val = readWaypointCell(record as Waypoint, fieldId);
    return val === '—' ? '' : val;
  }
  if (layer === 'polygon') {
    const val = readPolygonCell(record as SurveyPolygon, fieldId);
    return val === '—' ? '' : val;
  }
  const val = readTrackCell(record as SurveyTrack, fieldId);
  return val === '—' ? '' : val;
}

export const FONT_FAMILY_CSS: Record<LabelFontFamilyId, string> = {
  sans: 'Inter, system-ui, -apple-system, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  display: '"Chakra Petch", "Arial Narrow", Inter, sans-serif',
};

interface RectBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function boxesOverlap(a: RectBox, b: RectBox, pad = 2): boolean {
  return !(
    a.x2 + pad < b.x1 ||
    a.x1 - pad > b.x2 ||
    a.y2 + pad < b.y1 ||
    a.y1 - pad > b.y2
  );
}

function boxInsideFrame(b: RectBox, geom: MapFrameGeometry, margin = 4): boolean {
  return (
    b.x1 >= geom.mapX + margin &&
    b.x2 <= geom.mapX + geom.mapW - margin &&
    b.y1 >= geom.mapY + margin &&
    b.y2 <= geom.mapY + geom.mapH - margin
  );
}

export function estimateLabelWidth(
  text: string,
  fontSize: number,
  fontFamily: LabelFontFamilyId,
  isBold: boolean
): number {
  const charFactor =
    fontFamily === 'mono' ? 0.62 : fontFamily === 'serif' ? 0.56 : 0.55;
  const weightBoost = isBold ? 1.06 : 1;
  return Math.max(8, text.length * fontSize * charFactor * weightBoost);
}

function pointInSvgPolygon(x: number, y: number, pts: Array<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function horizontalSpanInsidePolygonAtY(
  y: number,
  pts: Array<{ x: number; y: number }>
): { width: number; centerX: number } | null {
  const xs: number[] = [];
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
      const ix = a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y || 1e-9);
      xs.push(ix);
    }
  }
  if (xs.length < 2) return null;
  xs.sort((u, v) => u - v);
  let bestWidth = 0;
  let bestCenter = xs[0];
  for (let k = 0; k + 1 < xs.length; k += 2) {
    const w = xs[k + 1] - xs[k];
    if (w > bestWidth) {
      bestWidth = w;
      bestCenter = (xs[k] + xs[k + 1]) / 2;
    }
  }
  return bestWidth > 0 ? { width: bestWidth, centerX: bestCenter } : null;
}

function findBestInteriorLabelPoint(
  pts: Array<{ x: number; y: number }>
): { x: number; y: number; spanW: number; polyHeight: number; polyAreaPx: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let signedArea = 0;
  let cxAcc = 0;
  let cyAcc = 0;

  for (let i = 0; i < pts.length; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % pts.length];
    minX = Math.min(minX, p0.x);
    maxX = Math.max(maxX, p0.x);
    minY = Math.min(minY, p0.y);
    maxY = Math.max(maxY, p0.y);
    const cross = p0.x * p1.y - p1.x * p0.y;
    signedArea += cross;
    cxAcc += (p0.x + p1.x) * cross;
    cyAcc += (p0.y + p1.y) * cross;
  }

  const bboxW = Math.max(1, maxX - minX);
  const bboxH = Math.max(1, maxY - minY);
  const area2 = Math.abs(signedArea);
  const areaPx = area2 / 2;

  let bestX = (minX + maxX) / 2;
  let bestY = (minY + maxY) / 2;
  if (Math.abs(signedArea) > 1e-6) {
    bestX = cxAcc / (3 * signedArea);
    bestY = cyAcc / (3 * signedArea);
  }

  if (pointInSvgPolygon(bestX, bestY, pts)) {
    const span = horizontalSpanInsidePolygonAtY(bestY, pts);
    return {
      x: span ? span.centerX : bestX,
      y: bestY,
      spanW: span ? span.width : bboxW * 0.7,
      polyHeight: bboxH,
      polyAreaPx: areaPx,
    };
  }

  // Fallback for concave shapes: scan 9 horizontal bands to pick widest interior point
  let bestSpanW = 0;
  let scanX = bestX;
  let scanY = bestY;
  for (let s = 1; s <= 9; s++) {
    const testY = minY + (bboxH * s) / 10;
    const span = horizontalSpanInsidePolygonAtY(testY, pts);
    if (span && span.width > bestSpanW) {
      bestSpanW = span.width;
      scanX = span.centerX;
      scanY = testY;
    }
  }

  return {
    x: scanX,
    y: scanY,
    spanW: bestSpanW > 0 ? bestSpanW : bboxW * 0.5,
    polyHeight: bboxH,
    polyAreaPx: areaPx,
  };
}

function samplePolylineMidpointAndAngle(
  pts: Array<{ x: number; y: number }>
): { x: number; y: number; angleDeg: number; totalLen: number } | null {
  if (pts.length < 2) return null;
  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    total += seg;
    cum.push(total);
  }
  if (total < 4) return null;

  const sampleAt = (dist: number) => {
    const target = Math.max(0, Math.min(total, dist));
    for (let i = 1; i < pts.length; i++) {
      if (cum[i] >= target) {
        const segLen = Math.max(1e-6, cum[i] - cum[i - 1]);
        const t = (target - cum[i - 1]) / segLen;
        return {
          x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t,
          y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t,
        };
      }
    }
    return pts[pts.length - 1];
  };

  const midDist = total * 0.5;
  const mid = sampleAt(midDist);
  const chordHalf = Math.min(total * 0.18, 22);
  const pBack = sampleAt(midDist - chordHalf);
  const pFwd = sampleAt(midDist + chordHalf);

  let angleDeg = (Math.atan2(pFwd.y - pBack.y, pFwd.x - pBack.x) * 180) / Math.PI;
  if (angleDeg > 90) angleDeg -= 180;
  if (angleDeg < -90) angleDeg += 180;

  return { x: mid.x, y: mid.y, angleDeg, totalLen: total };
}

export interface EmbeddedTile {
  x: number;
  y: number;
  w: number;
  h: number;
  dataUrl: string;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Web Mercator normalized [0..1]
function lngToNormX(lng: number): number {
  return (lng + 180) / 360;
}

function latToNormY(lat: number): number {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const rad = (clamped * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

function normXToLng(nx: number): number {
  return nx * 360 - 180;
}

function normYToLat(ny: number): number {
  const n = Math.PI - 2 * Math.PI * ny;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

export function computeLayoutBounds(
  config: MapLayoutConfig,
  data: LayoutDataset
): ImageOverlayBounds {
  if (config.extentMode === 'current_view' && data.currentView) {
    const halfLat = Math.max(0.001, data.currentView.latSpan / 2);
    const cosLat = Math.max(0.15, Math.cos((data.currentView.center.lat * Math.PI) / 180));
    const halfLng = halfLat / cosLat;
    return {
      north: Math.min(85, data.currentView.center.lat + halfLat),
      south: Math.max(-85, data.currentView.center.lat - halfLat),
      east: Math.min(180, data.currentView.center.lng + halfLng),
      west: Math.max(-180, data.currentView.center.lng - halfLng),
    };
  }

  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;
  let count = 0;

  const pushPt = (lat: number, lng: number) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    north = Math.max(north, lat);
    south = Math.min(south, lat);
    east = Math.max(east, lng);
    west = Math.min(west, lng);
    count += 1;
  };

  if (config.showWaypoints) {
    for (const w of data.waypoints) pushPt(w.latitude, w.longitude);
  }
  if (config.showPolygons) {
    for (const p of data.polygons) {
      if (p.visible === false) continue;
      for (const v of p.vertices) pushPt(v.lat, v.lng);
    }
  }
  if (config.showTracks) {
    for (const t of data.tracks) {
      if (t.visible === false) continue;
      for (const pt of t.points) pushPt(pt.lat, pt.lng);
    }
  }
  if (config.showDrawings) {
    for (const d of data.drawings) {
      for (const pt of d.points) pushPt(pt.lat, pt.lng);
    }
  }
  if (config.showImageOverlays) {
    for (const ov of data.imageOverlays) {
      if (!ov.visible) continue;
      pushPt(ov.bounds.north, ov.bounds.west);
      pushPt(ov.bounds.south, ov.bounds.east);
    }
  }
  if (config.showSpatialOverlay && data.spatialOverlay && data.spatialOverlay.visible) {
    pushPt(data.spatialOverlay.bounds.north, data.spatialOverlay.bounds.west);
    pushPt(data.spatialOverlay.bounds.south, data.spatialOverlay.bounds.east);
  }

  if (count === 0) {
    if (data.currentView) {
      const halfLat = Math.max(0.005, data.currentView.latSpan / 2);
      return {
        north: Math.min(85, data.currentView.center.lat + halfLat),
        south: Math.max(-85, data.currentView.center.lat - halfLat),
        east: Math.min(180, data.currentView.center.lng + halfLat),
        west: Math.max(-180, data.currentView.center.lng - halfLat),
      };
    }
    return { north: 1.5, south: -1.5, east: 1.5, west: -1.5 };
  }

  const latSpan = Math.max(0.0018, north - south);
  const lngSpan = Math.max(0.0018, east - west);
  const padLat = latSpan * 0.14;
  const padLng = lngSpan * 0.14;

  return {
    north: Math.min(85, north + padLat),
    south: Math.max(-85, south - padLat),
    east: Math.min(180, east + padLng),
    west: Math.max(-180, west - padLng),
  };
}

interface MapFrameGeometry {
  spec: PageSpec;
  outerPad: number;
  headerH: number;
  mapX: number;
  mapY: number;
  mapW: number;
  mapH: number;
  sideX: number;
  sideY: number;
  sideW: number;
  sideH: number;
  tableX: number;
  tableY: number;
  tableW: number;
  tableH: number;
  tableRowH: number;
  tableHeadH: number;
  tableMaxRowsFit: number;
  minNx: number;
  maxNx: number;
  minNy: number;
  maxNy: number;
  project: (lat: number, lng: number) => { x: number; y: number };
  visibleBounds: ImageOverlayBounds;
  metersPerSvgUnit: number;
  scaleRatio: number;
}

function getFilteredAttributeRecordCount(
  config: MapLayoutConfig,
  data: LayoutDataset
): number {
  const rawList =
    config.attributeTableLayer === 'waypoint'
      ? data.waypoints
      : config.attributeTableLayer === 'polygon'
        ? data.polygons
        : data.tracks;
  if (!config.attributeTableSelectedIds) return rawList.length;
  const allow = new Set(config.attributeTableSelectedIds);
  return rawList.filter((item) => allow.has(item.id)).length;
}

function computeFrameGeometry(
  config: MapLayoutConfig,
  data: LayoutDataset
): MapFrameGeometry {
  const spec = PAGE_SPECS[config.pageSize];
  const W = spec.svgWidth;
  const H = spec.svgHeight;
  const outerPad = 28;
  const headerH = 74;
  const gap = 16;
  const gridMargin = config.showGrid ? 24 : 0;

  const hasTable =
    config.showAttributeTable && config.attributeTableColumns.length > 0;
  const filteredCount = hasTable ? getFilteredAttributeRecordCount(config, data) : 0;
  const tableRowH = 19;
  const tableHeadH = 42;
  const tableFooterH =
    hasTable && (filteredCount === 0 || filteredCount > config.attributeTableMaxRows)
      ? 18
      : 6;

  let tableH = 0;
  let tableX = outerPad;
  let tableY = H - outerPad;
  let tableW = W - outerPad * 2;
  let tableMaxRowsFit = 0;

  if (hasTable) {
    const requestedRows = Math.max(
      1,
      Math.min(Math.max(1, filteredCount), Math.max(1, config.attributeTableMaxRows))
    );
    const maxCapRatio = spec.layoutSide === 'bottom' ? 0.27 : 0.34;
    const rawDesiredH = tableHeadH + requestedRows * tableRowH + tableFooterH;
    tableH = Math.min(Math.round(H * maxCapRatio), rawDesiredH);
    tableY = H - outerPad - tableH;
    tableMaxRowsFit = Math.max(
      1,
      Math.floor((tableH - tableHeadH - tableFooterH) / tableRowH)
    );
  }

  const bottomReserved = hasTable ? tableH + gap : 0;

  let mapAreaX = outerPad + gridMargin;
  let mapAreaY = outerPad + headerH + gap + gridMargin;
  let mapAreaW: number;
  let mapAreaH: number;
  let sideX: number;
  let sideY: number;
  let sideW: number;
  let sideH: number;

  if (spec.layoutSide === 'right') {
    sideW = Math.round(W * 0.255);
    mapAreaW = W - outerPad * 2 - sideW - gap - gridMargin * 2;
    mapAreaH = H - outerPad * 2 - headerH - gap - bottomReserved - gridMargin * 2;
    sideX = W - outerPad - sideW;
    sideY = outerPad + headerH + gap;
    sideH = H - outerPad * 2 - headerH - gap - bottomReserved;
  } else {
    const remainingBodyH = H - outerPad * 2 - headerH - gap - bottomReserved;
    sideH = Math.round(remainingBodyH * (hasTable ? 0.26 : 0.3));
    mapAreaW = W - outerPad * 2 - gridMargin * 2;
    mapAreaH = remainingBodyH - gap - sideH - gridMargin * 2;
    sideX = outerPad;
    sideY = H - outerPad - bottomReserved - sideH;
    sideW = W - outerPad * 2;
  }

  mapAreaH = Math.max(160, mapAreaH);

  const rawBounds = computeLayoutBounds(config, data);
  let x0 = lngToNormX(rawBounds.west);
  let x1 = lngToNormX(rawBounds.east);
  let y0 = latToNormY(rawBounds.north);
  let y1 = latToNormY(rawBounds.south);

  const dx = Math.max(1e-7, x1 - x0);
  const dy = Math.max(1e-7, y1 - y0);
  const targetRatio = mapAreaW / mapAreaH;
  const currentRatio = dx / dy;

  if (currentRatio < targetRatio) {
    const newDx = dy * targetRatio;
    const cx = (x0 + x1) / 2;
    x0 = cx - newDx / 2;
    x1 = cx + newDx / 2;
  } else {
    const newDy = dx / targetRatio;
    const cy = (y0 + y1) / 2;
    y0 = cy - newDy / 2;
    y1 = cy + newDy / 2;
  }

  const fitSpanNx = x1 - x0;
  const fitSpanNy = y1 - y0;
  const zoomFactor = Math.max(0.04, Math.min(24, config.mapZoomFactor ?? 1));
  let spanNx = fitSpanNx / zoomFactor;
  let spanNy = fitSpanNy / zoomFactor;

  if (spanNx > 1) {
    spanNx = 1;
    spanNy = spanNx / targetRatio;
  }
  if (spanNy > 1) {
    spanNy = 1;
    spanNx = Math.min(1, spanNy * targetRatio);
  }

  const baseCx = (x0 + x1) / 2;
  const baseCy = (y0 + y1) / 2;
  const panDx = config.mapPanNorm?.dx ?? 0;
  const panDy = config.mapPanNorm?.dy ?? 0;

  const minCx = spanNx / 2;
  const maxCx = 1 - spanNx / 2;
  const minCy = spanNy / 2;
  const maxCy = 1 - spanNy / 2;

  const cx =
    minCx <= maxCx ? Math.max(minCx, Math.min(maxCx, baseCx + panDx)) : 0.5;
  const cy =
    minCy <= maxCy ? Math.max(minCy, Math.min(maxCy, baseCy + panDy)) : 0.5;

  x0 = cx - spanNx / 2;
  x1 = cx + spanNx / 2;
  y0 = cy - spanNy / 2;
  y1 = cy + spanNy / 2;

  const project = (lat: number, lng: number) => ({
    x: mapAreaX + ((lngToNormX(lng) - x0) / spanNx) * mapAreaW,
    y: mapAreaY + ((latToNormY(lat) - y0) / spanNy) * mapAreaH,
  });

  const visibleBounds: ImageOverlayBounds = {
    west: normXToLng(x0),
    east: normXToLng(x1),
    north: normYToLat(y0),
    south: normYToLat(y1),
  };

  const midLat = (visibleBounds.north + visibleBounds.south) / 2;
  const groundWidthMeters = Math.max(
    1,
    geodesicDistanceMeters(midLat, visibleBounds.west, midLat, visibleBounds.east)
  );
  const metersPerSvgUnit = groundWidthMeters / mapAreaW;

  // Map frame physical width in meters on sheet: (mapAreaW / W) * spec.widthMm / 1000
  const physicalMapWidthMeters = ((mapAreaW / W) * spec.widthMm) / 1000;
  const scaleRatio = Math.max(100, Math.round(groundWidthMeters / physicalMapWidthMeters));

  return {
    spec,
    outerPad,
    headerH,
    mapX: mapAreaX,
    mapY: mapAreaY,
    mapW: mapAreaW,
    mapH: mapAreaH,
    sideX,
    sideY,
    sideW,
    sideH,
    tableX,
    tableY,
    tableW,
    tableH,
    tableRowH,
    tableHeadH,
    tableMaxRowsFit,
    minNx: x0,
    maxNx: x1,
    minNy: y0,
    maxNy: y1,
    project,
    visibleBounds,
    metersPerSvgUnit,
    scaleRatio,
  };
}

function niceRoundStep(raw: number): number {
  if (raw <= 0 || !Number.isFinite(raw)) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const frac = raw / pow;
  const nice = frac <= 1.2 ? 1 : frac <= 2.5 ? 2 : frac <= 5.5 ? 5 : 10;
  return nice * pow;
}

function formatScaleDistance(meters: number, unitSystem: 'metric' | 'imperial'): string {
  if (unitSystem === 'imperial') {
    const feet = meters * 3.28084;
    if (feet >= 5280) return `${(feet / 5280).toFixed(feet >= 52800 ? 0 : 1)} mi`;
    return `${Math.round(feet)} ft`;
  }
  if (meters >= 1000) return `${(meters / 1000).toFixed(meters >= 10000 ? 0 : 1)} km`;
  return `${Math.round(meters)} m`;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read tile blob'));
    };
    reader.onerror = () => reject(new Error('Tile read error'));
    reader.readAsDataURL(blob);
  });
}

export async function fetchLayoutBackdropTiles(
  config: MapLayoutConfig,
  data: LayoutDataset
): Promise<EmbeddedTile[]> {
  if (config.backdrop === 'none') return [];
  const geom = computeFrameGeometry(config, data);

  // Pick a zoom level that produces ~4 to 20 tiles covering the extent
  const spanNx = geom.maxNx - geom.minNx;
  let zoom = Math.round(Math.log2(3.5 / Math.max(1e-7, spanNx)));
  zoom = Math.max(1, Math.min(18, zoom));
  const n = Math.pow(2, zoom);

  let minTx = Math.floor(geom.minNx * n);
  let maxTx = Math.floor(geom.maxNx * n);
  let minTy = Math.floor(geom.minNy * n);
  let maxTy = Math.floor(geom.maxNy * n);

  while ((maxTx - minTx + 1) * (maxTy - minTy + 1) > 24 && zoom > 1) {
    zoom -= 1;
    const nz = Math.pow(2, zoom);
    minTx = Math.floor(geom.minNx * nz);
    maxTx = Math.floor(geom.maxNx * nz);
    minTy = Math.floor(geom.minNy * nz);
    maxTy = Math.floor(geom.maxNy * nz);
  }

  const finalN = Math.pow(2, zoom);
  const spanNy = geom.maxNy - geom.minNy;
  const tasks: Array<Promise<EmbeddedTile | null>> = [];

  for (let tx = minTx; tx <= maxTx; tx++) {
    for (let ty = minTy; ty <= maxTy; ty++) {
      if (ty < 0 || ty >= finalN) continue;
      const wrappedTx = ((tx % finalN) + finalN) % finalN;
      const url =
        config.backdrop === 'topo_tiles'
          ? `https://tile.opentopomap.org/${zoom}/${wrappedTx}/${ty}.png`
          : `https://tile.openstreetmap.org/${zoom}/${wrappedTx}/${ty}.png`;

      const tileMinNx = tx / finalN;
      const tileMaxNx = (tx + 1) / finalN;
      const tileMinNy = ty / finalN;
      const tileMaxNy = (ty + 1) / finalN;

      const x = geom.mapX + ((tileMinNx - geom.minNx) / spanNx) * geom.mapW;
      const y = geom.mapY + ((tileMinNy - geom.minNy) / spanNy) * geom.mapH;
      const w = ((tileMaxNx - tileMinNx) / spanNx) * geom.mapW;
      const h = ((tileMaxNy - tileMinNy) / spanNy) * geom.mapH;

      tasks.push(
        fetch(url, { mode: 'cors' })
          .then((res) => (res.ok ? res.blob() : null))
          .then((blob) => (blob ? blobToDataUrl(blob) : null))
          .then((dataUrl) => (dataUrl ? { x, y, w, h, dataUrl } : null))
          .catch(() => null)
      );
    }
  }

  const resolved = await Promise.all(tasks);
  return resolved.filter((t): t is EmbeddedTile => t !== null);
}

export async function fetchEmbeddedOverlayImages(
  config: MapLayoutConfig,
  data: LayoutDataset
): Promise<Record<string, string>> {
  if (!config.showImageOverlays) return {};
  const visible = data.imageOverlays.filter((ov) => ov.visible && ov.imageUrl);
  if (visible.length === 0) return {};

  const entries = await Promise.all(
    visible.map(async (ov) => {
      if (ov.imageUrl.startsWith('data:')) {
        return [ov.id, ov.imageUrl] as const;
      }
      try {
        const res = await fetch(ov.imageUrl);
        if (!res.ok) return null;
        const blob = await res.blob();
        const dataUrl = await blobToDataUrl(blob);
        return [ov.id, dataUrl] as const;
      } catch {
        return null;
      }
    })
  );

  const map: Record<string, string> = {};
  for (const item of entries) {
    if (item) map[item[0]] = item[1];
  }
  return map;
}

export interface BuildMapLayoutOptions {
  omitCustomTexts?: boolean;
}

function buildMapLayoutInternal(
  config: MapLayoutConfig,
  data: LayoutDataset,
  embeddedTiles: EmbeddedTile[] = [],
  embeddedOverlayUrls: Record<string, string> = {},
  options: BuildMapLayoutOptions = {}
): { svg: string; meta: MapLayoutOverlayMeta } {
  const geom = computeFrameGeometry(config, data);
  const pal = THEMES[config.theme];
  const W = geom.spec.svgWidth;
  const H = geom.spec.svgHeight;
  const legendHits: LegendHitBox[] = [];

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
  );

  // Defs: Clip path for map frame & spatial gradient if needed
  parts.push(`<defs>`);
  parts.push(
    `<clipPath id="mapFrameClip"><rect x="${geom.mapX.toFixed(2)}" y="${geom.mapY.toFixed(2)}" width="${geom.mapW.toFixed(2)}" height="${geom.mapH.toFixed(2)}" /></clipPath>`
  );
  if (data.spatialOverlay) {
    const stops = getColorRampStops(
      data.spatialOverlay.colorRamp,
      Boolean(data.spatialOverlay.reverseColorRamp)
    );
    parts.push(`<linearGradient id="spatialLegendGrad" x1="0%" y1="0%" x2="100%" y2="0%">`);
    stops.forEach(([r, g, b], idx) => {
      const offset = Math.round((idx / (stops.length - 1)) * 100);
      parts.push(`<stop offset="${offset}%" stop-color="rgb(${r},${g},${b})" />`);
    });
    parts.push(`</linearGradient>`);
  }
  parts.push(`</defs>`);

  // Sheet background & double neatline border
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="${pal.sheetBg}" />`);
  parts.push(
    `<rect x="${geom.outerPad - 8}" y="${geom.outerPad - 8}" width="${W - (geom.outerPad - 8) * 2}" height="${H - (geom.outerPad - 8) * 2}" fill="none" stroke="${pal.borderPrimary}" stroke-width="2" />`
  );
  parts.push(
    `<rect x="${geom.outerPad - 4}" y="${geom.outerPad - 4}" width="${W - (geom.outerPad - 4) * 2}" height="${H - (geom.outerPad - 4) * 2}" fill="none" stroke="${pal.borderMuted}" stroke-width="0.75" />`
  );

  // Header Heading Block
  const headX = geom.outerPad;
  const headY = geom.outerPad;
  const headW = W - geom.outerPad * 2;
  parts.push(
    `<rect x="${headX}" y="${headY}" width="${headW}" height="${geom.headerH}" fill="${pal.panelBg}" stroke="${pal.borderPrimary}" stroke-width="1.25" />`
  );
  parts.push(
    `<rect x="${headX}" y="${headY}" width="5" height="${geom.headerH}" fill="${pal.accent}" />`
  );
  parts.push(
    `<text x="${headX + 18}" y="${headY + 31}" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="22" font-weight="700" fill="${pal.textPrimary}">${escapeXml(config.title.trim() || 'Field Survey Map')}</text>`
  );
  parts.push(
    `<text x="${headX + 18}" y="${headY + 53}" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="12" fill="${pal.textSecondary}">${escapeXml(config.subtitle.trim() || 'WGS 84 Geographic Reference & Survey Extent')}</text>`
  );

  // Right metadata inside header
  const metaRightX = headX + headW - 14;
  parts.push(
    `<text x="${metaRightX}" y="${headY + 28}" text-anchor="end" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="11" font-weight="600" fill="${pal.textPrimary}">${escapeXml(config.author.trim() || 'TerraNavGPS Premium')}</text>`
  );
  parts.push(
    `<text x="${metaRightX}" y="${headY + 48}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" fill="${pal.textMuted}">${escapeXml(config.dateText.trim() || new Date().toLocaleDateString())}  |  Scale 1:${geom.scaleRatio.toLocaleString()}</text>`
  );

  // Map Frame Background
  parts.push(
    `<rect x="${geom.mapX.toFixed(2)}" y="${geom.mapY.toFixed(2)}" width="${geom.mapW.toFixed(2)}" height="${geom.mapH.toFixed(2)}" fill="${pal.mapBg}" />`
  );

  // Map Frame Clipped Layers
  parts.push(`<g clip-path="url(#mapFrameClip)">`);

  // 1. Optional Embedded Basemap Tiles
  for (const tile of embeddedTiles) {
    parts.push(
      `<image href="${tile.dataUrl}" x="${tile.x.toFixed(2)}" y="${tile.y.toFixed(2)}" width="${(tile.w + 0.6).toFixed(2)}" height="${(tile.h + 0.6).toFixed(2)}" preserveAspectRatio="none" />`
    );
  }

  // 2. Georeferenced Image Overlays
  if (config.showImageOverlays) {
    for (const ov of data.imageOverlays) {
      if (!ov.visible || !ov.imageUrl) continue;
      const hrefUrl = embeddedOverlayUrls[ov.id] ?? ov.imageUrl;
      const tl = geom.project(ov.bounds.north, ov.bounds.west);
      const br = geom.project(ov.bounds.south, ov.bounds.east);
      const iw = Math.max(1, br.x - tl.x);
      const ih = Math.max(1, br.y - tl.y);
      parts.push(
        `<image href="${escapeXml(hrefUrl)}" x="${tl.x.toFixed(2)}" y="${tl.y.toFixed(2)}" width="${iw.toFixed(2)}" height="${ih.toFixed(2)}" opacity="${ov.opacity}" preserveAspectRatio="none" />`
      );
    }
  }

  // 3. Spatial Analyst Raster & Contours
  if (config.showSpatialOverlay && data.spatialOverlay && data.spatialOverlay.visible) {
    const sp = data.spatialOverlay;
    if (sp.showRaster !== false && sp.imageUrl) {
      const tl = geom.project(sp.bounds.north, sp.bounds.west);
      const br = geom.project(sp.bounds.south, sp.bounds.east);
      const sw = Math.max(1, br.x - tl.x);
      const sh = Math.max(1, br.y - tl.y);
      parts.push(
        `<image href="${escapeXml(sp.imageUrl)}" x="${tl.x.toFixed(2)}" y="${tl.y.toFixed(2)}" width="${sw.toFixed(2)}" height="${sh.toFixed(2)}" opacity="${sp.opacity}" preserveAspectRatio="none" />`
      );
    }
    if (sp.showContours && sp.contours.length > 0) {
      const isTopo = sp.contourStyle === 'topo';
      for (const seg of sp.contours) {
        if (seg.points.length < 2) continue;
        const ptsAttr = seg.points
          .map((pt) => {
            const p = geom.project(pt.lat, pt.lng);
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          })
          .join(' ');
        if (isTopo) {
          parts.push(
            `<polyline points="${ptsAttr}" fill="none" stroke="${
              seg.isIndex ? '#7C2D12' : '#9A3412'
            }" stroke-opacity="${
              seg.isIndex ? '0.94' : '0.78'
            }" stroke-width="${seg.isIndex ? '1.9' : '0.95'}" />`
          );
        } else {
          parts.push(
            `<polyline points="${ptsAttr}" fill="none" stroke="#FFFFFF" stroke-opacity="${
              seg.isIndex ? '0.92' : '0.72'
            }" stroke-width="${seg.isIndex ? '1.8' : '1'}" />`
          );
        }
      }

      const contourLabels = selectContourLabelAnchors(sp, 32);
      for (const anchor of contourLabels) {
        const p = geom.project(anchor.lat, anchor.lng);
        if (
          p.x < geom.mapX + 12 ||
          p.x > geom.mapX + geom.mapW - 12 ||
          p.y < geom.mapY + 8 ||
          p.y > geom.mapY + geom.mapH - 8
        ) {
          continue;
        }
        parts.push(
          `<text x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="'JetBrains Mono', monospace" font-size="${
            anchor.isIndex ? '8.5' : '7.5'
          }" font-weight="700" fill="${
            isTopo ? '#7C2D12' : '#0F172A'
          }" stroke="#FFFFFF" stroke-width="2.6" paint-order="stroke">${escapeXml(
            anchor.text
          )}</text>`
        );
      }
    }
  }

  // 4. Coordinate Graticule inside Map Frame
  const latTicks: number[] = [];
  const lngTicks: number[] = [];
  if (config.showGrid) {
    const latSpan = geom.visibleBounds.north - geom.visibleBounds.south;
    const lngSpan = geom.visibleBounds.east - geom.visibleBounds.west;
    const latStep = niceRoundStep(latSpan / 4.5);
    const lngStep = niceRoundStep(lngSpan / 5.5);

    const startLat = Math.ceil(geom.visibleBounds.south / latStep) * latStep;
    for (let la = startLat; la <= geom.visibleBounds.north; la += latStep) {
      latTicks.push(la);
      const y = geom.project(la, geom.visibleBounds.west).y;
      parts.push(
        `<line x1="${geom.mapX.toFixed(1)}" y1="${y.toFixed(1)}" x2="${(geom.mapX + geom.mapW).toFixed(1)}" y2="${y.toFixed(1)}" stroke="${pal.gridLine}" stroke-width="0.8" stroke-dasharray="4 3" />`
      );
    }

    const startLng = Math.ceil(geom.visibleBounds.west / lngStep) * lngStep;
    for (let lo = startLng; lo <= geom.visibleBounds.east; lo += lngStep) {
      lngTicks.push(lo);
      const x = geom.project(geom.visibleBounds.north, lo).x;
      parts.push(
        `<line x1="${x.toFixed(1)}" y1="${geom.mapY.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(geom.mapY + geom.mapH).toFixed(1)}" stroke="${pal.gridLine}" stroke-width="0.8" stroke-dasharray="4 3" />`
      );
    }
  }

  // 5. Polygons
  if (config.showPolygons) {
    for (const poly of data.polygons) {
      if (poly.visible === false || poly.vertices.length < 3) continue;
      const pts = poly.vertices
        .map((v) => {
          const p = geom.project(v.lat, v.lng);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        })
        .join(' ');
      parts.push(
        `<polygon points="${pts}" fill="${escapeXml(poly.fillColor)}" fill-opacity="${poly.fillOpacity}" stroke="${escapeXml(poly.strokeColor)}" stroke-width="1.8" stroke-linejoin="round" />`
      );
    }
  }

  // 6. Tracks
  if (config.showTracks) {
    for (const trk of data.tracks) {
      if (trk.visible === false || trk.points.length < 2) continue;
      const trkStyle = resolveTrackStyleFromRule(trk, data.trackSymbology);
      const svgW = Math.max(1.6, trkStyle.lineWidth * 0.68);
      const dash = getSvgDashArray(trkStyle.lineStyle, svgW);
      const cap = isRoundCapLineStyle(trkStyle.lineStyle) ? 'round' : 'butt';
      const pts = trk.points
        .map((pt) => {
          const p = geom.project(pt.lat, pt.lng);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        })
        .join(' ');
      parts.push(
        `<polyline points="${pts}" fill="none" stroke="${escapeXml(trkStyle.color)}" stroke-width="${svgW.toFixed(1)}" stroke-linecap="${cap}" stroke-linejoin="round"${
          dash ? ` stroke-dasharray="${dash}"` : ''
        } />`
      );
    }
  }

  // 7. Map Drawings
  if (config.showDrawings) {
    for (const d of data.drawings) {
      if (d.points.length < 2) continue;
      const pts = d.points
        .map((pt) => {
          const p = geom.project(pt.lat, pt.lng);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        })
        .join(' ');
      if (d.closed && d.points.length >= 3) {
        parts.push(
          `<polygon points="${pts}" fill="${escapeXml(d.color)}" fill-opacity="${d.fillOpacity}" stroke="${escapeXml(d.color)}" stroke-width="2" />`
        );
      } else {
        parts.push(
          `<polyline points="${pts}" fill="none" stroke="${escapeXml(d.color)}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />`
        );
      }
    }
  }

  // 8. Waypoints Geometry
  if (config.showWaypoints) {
    for (const wp of data.waypoints) {
      const p = geom.project(wp.latitude, wp.longitude);
      const wpStyle = resolveWaypointStyleFromRule(wp, data.waypointSymbology);
      const r = Math.max(3.2, Math.min(8, (wpStyle.markerSize || 26) * 0.18));
      parts.push(
        `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r.toFixed(1)}" fill="${escapeXml(wpStyle.color)}" stroke="#FFFFFF" stroke-width="1.5" />`
      );
    }
  }

  // 8b. Feature Labels Over Polygons, Lines & Waypoints (Auto-Fitted to All Scales)
  const placedLabelBoxes: RectBox[] = [];
  if (config.showNorthArrow) {
    const nx = geom.mapX + geom.mapW - 34;
    const ny = geom.mapY + 34;
    placedLabelBoxes.push({ x1: nx - 26, y1: ny - 26, x2: nx + 26, y2: ny + 26 });
  }
  if (config.showScaleBar) {
    const targetBarSvgW = Math.min(180, Math.max(96, geom.mapW * 0.24));
    const bx = geom.mapX + 14;
    const boxH = config.scaleUnits === 'both' ? 40 : 28;
    const boxY = geom.mapY + geom.mapH - boxH - 12;
    placedLabelBoxes.push({
      x1: bx - 10,
      y1: boxY - 4,
      x2: bx + targetBarSvgW + 40,
      y2: boxY + boxH + 4,
    });
  }

  const labelCfg = config.featureLabels ?? createDefaultLayerLabelsConfig();
  const sheetScaleFactor = Math.max(0.84, Math.min(1.18, geom.mapW / 760));

  const renderLabelText = (
    x: number,
    y: number,
    text: string,
    cfg: LayerLabelConfig,
    fontSize: number,
    anchor: 'start' | 'middle' | 'end',
    rotateDeg?: number
  ) => {
    const fontCss = FONT_FAMILY_CSS[cfg.fontFamily] ?? FONT_FAMILY_CSS.sans;
    const textColor = cfg.color === 'auto' ? pal.textPrimary : cfg.color;
    const haloColor = cfg.haloColor === 'auto' ? pal.sheetBg : cfg.haloColor;
    const strokeAttrs =
      cfg.haloWidth > 0
        ? ` stroke="${escapeXml(haloColor)}" stroke-width="${cfg.haloWidth.toFixed(1)}" stroke-linejoin="round" paint-order="stroke"`
        : '';
    const transformAttr =
      rotateDeg !== undefined && Math.abs(rotateDeg) > 0.5
        ? ` transform="rotate(${rotateDeg.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})"`
        : '';
    parts.push(
      `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" dominant-baseline="central" font-family="${escapeXml(fontCss)}" font-size="${fontSize.toFixed(1)}" font-weight="${cfg.fontWeight === 'bold' ? '700' : '400'}" font-style="${cfg.fontStyle}" fill="${escapeXml(textColor)}"${strokeAttrs}${transformAttr}>${escapeXml(text)}</text>`
    );
  };

  // A. Polygon Labels (Auto-fitted inside polygon bounds or smart centroid across scales)
  if (config.showPolygons && labelCfg.polygon.enabled) {
    const pCfg = labelCfg.polygon;
    const polyCandidates = data.polygons
      .filter((poly) => poly.visible !== false && poly.vertices.length >= 3)
      .map((poly) => {
        const pts = poly.vertices.map((v) => geom.project(v.lat, v.lng));
        const info = findBestInteriorLabelPoint(pts);
        return { poly, info };
      })
      .sort((a, b) => b.info.polyAreaPx - a.info.polyAreaPx);

    for (const { poly, info } of polyCandidates) {
      if (
        info.x < geom.mapX - 20 ||
        info.x > geom.mapX + geom.mapW + 20 ||
        info.y < geom.mapY - 20 ||
        info.y > geom.mapY + geom.mapH + 20
      ) {
        continue;
      }
      const rawText = resolveFeatureLabelText('polygon', poly, pCfg.fieldId, pCfg.textOverrides);
      if (!rawText) continue;

      let fontSize = pCfg.fontSize * sheetScaleFactor;
      let labelTxt = rawText;

      if (pCfg.autoFitScale) {
        const availableW = Math.max(18, info.spanW * 0.88);
        const rawW = estimateLabelWidth(
          rawText,
          fontSize,
          pCfg.fontFamily,
          pCfg.fontWeight === 'bold'
        );
        if (rawW > availableW && info.spanW >= 24) {
          const fitRatio = availableW / rawW;
          fontSize = Math.max(6.0, fontSize * fitRatio);
        } else if (info.spanW < 24) {
          fontSize = Math.max(6.2, Math.min(fontSize, 8.2));
        }

        const estW = estimateLabelWidth(
          labelTxt,
          fontSize,
          pCfg.fontFamily,
          pCfg.fontWeight === 'bold'
        );
        if (estW > Math.max(availableW, 44) && info.spanW >= 28) {
          const maxChars = Math.max(
            4,
            Math.floor(Math.max(availableW, 44) / (fontSize * 0.56))
          );
          labelTxt = truncateToChars(labelTxt, maxChars);
        }
      }

      const finalW = estimateLabelWidth(
        labelTxt,
        fontSize,
        pCfg.fontFamily,
        pCfg.fontWeight === 'bold'
      );
      const finalH = fontSize * 1.25;
      const box: RectBox = {
        x1: info.x - finalW / 2,
        y1: info.y - finalH / 2,
        x2: info.x + finalW / 2,
        y2: info.y + finalH / 2,
      };

      if (!boxInsideFrame(box, geom, 2)) continue;
      if (pCfg.autoFitScale && placedLabelBoxes.some((b) => boxesOverlap(b, box, 2))) {
        continue;
      }

      placedLabelBoxes.push(box);
      renderLabelText(info.x, info.y, labelTxt, pCfg, fontSize, 'middle');
    }
  }

  // B. Line / Track Labels (Rotated smoothly along line tangent & fitted to projected length)
  if (config.showTracks && labelCfg.track.enabled) {
    const tCfg = labelCfg.track;
    const trackCandidates = data.tracks
      .filter((trk) => trk.visible !== false && trk.points.length >= 2)
      .map((trk) => {
        const pts = trk.points.map((pt) => geom.project(pt.lat, pt.lng));
        const sample = samplePolylineMidpointAndAngle(pts);
        return { trk, sample };
      })
      .filter(
        (item): item is {
          trk: SurveyTrack;
          sample: NonNullable<ReturnType<typeof samplePolylineMidpointAndAngle>>;
        } => item.sample !== null
      )
      .sort((a, b) => b.sample.totalLen - a.sample.totalLen);

    for (const { trk, sample } of trackCandidates) {
      const rawText = resolveFeatureLabelText('track', trk, tCfg.fieldId, tCfg.textOverrides);
      if (!rawText) continue;

      let fontSize = tCfg.fontSize * sheetScaleFactor;
      let labelTxt = rawText;

      if (tCfg.autoFitScale) {
        const availableLen = Math.max(24, sample.totalLen * 0.85);
        const rawW = estimateLabelWidth(
          rawText,
          fontSize,
          tCfg.fontFamily,
          tCfg.fontWeight === 'bold'
        );
        if (rawW > availableLen) {
          fontSize = Math.max(6.0, fontSize * (availableLen / rawW));
        }
        const estW = estimateLabelWidth(
          labelTxt,
          fontSize,
          tCfg.fontFamily,
          tCfg.fontWeight === 'bold'
        );
        if (estW > availableLen * 1.15) {
          const maxChars = Math.max(4, Math.floor((availableLen * 1.1) / (fontSize * 0.56)));
          labelTxt = truncateToChars(labelTxt, maxChars);
        }
      }

      const rad = (sample.angleDeg * Math.PI) / 180;
      const offsetDist = 5 + fontSize * 0.45;
      const lx = sample.x + Math.sin(rad) * offsetDist;
      const ly = sample.y - Math.cos(rad) * offsetDist;

      const finalW = estimateLabelWidth(
        labelTxt,
        fontSize,
        tCfg.fontFamily,
        tCfg.fontWeight === 'bold'
      );
      const finalH = fontSize * 1.25;
      const box: RectBox = {
        x1: lx - (Math.abs(Math.cos(rad)) * finalW + Math.abs(Math.sin(rad)) * finalH) / 2,
        y1: ly - (Math.abs(Math.sin(rad)) * finalW + Math.abs(Math.cos(rad)) * finalH) / 2,
        x2: lx + (Math.abs(Math.cos(rad)) * finalW + Math.abs(Math.sin(rad)) * finalH) / 2,
        y2: ly + (Math.abs(Math.sin(rad)) * finalW + Math.abs(Math.cos(rad)) * finalH) / 2,
      };

      if (!boxInsideFrame(box, geom, 2)) continue;
      if (tCfg.autoFitScale && placedLabelBoxes.some((b) => boxesOverlap(b, box, 2))) {
        continue;
      }

      placedLabelBoxes.push(box);
      renderLabelText(lx, ly, labelTxt, tCfg, fontSize, 'middle', sample.angleDeg);
    }
  }

  // C. Waypoint Labels (Multi-position collision-avoidant placement fitted to scale/density)
  const waypointLabelEnabled = labelCfg.waypoint.enabled && config.showWaypointLabels;
  if (config.showWaypoints && waypointLabelEnabled) {
    const wCfg = labelCfg.waypoint;
    const wpCount = data.waypoints.length;
    const densityFactor = !wCfg.autoFitScale
      ? 1
      : wpCount > 60
        ? 0.78
        : wpCount > 25
          ? 0.88
          : 1;

    for (const wp of data.waypoints) {
      const p = geom.project(wp.latitude, wp.longitude);
      if (
        p.x < geom.mapX ||
        p.x > geom.mapX + geom.mapW ||
        p.y < geom.mapY ||
        p.y > geom.mapY + geom.mapH
      ) {
        continue;
      }
      const rawText = resolveFeatureLabelText('waypoint', wp, wCfg.fieldId, wCfg.textOverrides);
      if (!rawText) continue;

      const fontSize = Math.max(6.2, wCfg.fontSize * sheetScaleFactor * densityFactor);
      const labelTxt = wCfg.autoFitScale ? truncateToChars(rawText, 28) : rawText;
      const w = estimateLabelWidth(
        labelTxt,
        fontSize,
        wCfg.fontFamily,
        wCfg.fontWeight === 'bold'
      );
      const h = fontSize * 1.2;

      const candidates: Array<{
        x: number;
        y: number;
        anchor: 'start' | 'middle' | 'end';
        box: RectBox;
      }> = [
        {
          x: p.x + 7,
          y: p.y - 4,
          anchor: 'start',
          box: { x1: p.x + 7, y1: p.y - 4 - h / 2, x2: p.x + 7 + w, y2: p.y - 4 + h / 2 },
        },
        {
          x: p.x + 7,
          y: p.y + 6,
          anchor: 'start',
          box: { x1: p.x + 7, y1: p.y + 6 - h / 2, x2: p.x + 7 + w, y2: p.y + 6 + h / 2 },
        },
        {
          x: p.x - 7,
          y: p.y - 4,
          anchor: 'end',
          box: { x1: p.x - 7 - w, y1: p.y - 4 - h / 2, x2: p.x - 7, y2: p.y - 4 + h / 2 },
        },
        {
          x: p.x,
          y: p.y - 9 - h / 2,
          anchor: 'middle',
          box: { x1: p.x - w / 2, y1: p.y - 9 - h, x2: p.x + w / 2, y2: p.y - 9 },
        },
        {
          x: p.x,
          y: p.y + 9 + h / 2,
          anchor: 'middle',
          box: { x1: p.x - w / 2, y1: p.y + 9, x2: p.x + w / 2, y2: p.y + 9 + h },
        },
        {
          x: p.x - 7,
          y: p.y + 6,
          anchor: 'end',
          box: { x1: p.x - 7 - w, y1: p.y + 6 - h / 2, x2: p.x - 7, y2: p.y + 6 + h / 2 },
        },
      ];

      let chosen = candidates.find(
        (c) =>
          boxInsideFrame(c.box, geom, 3) &&
          !placedLabelBoxes.some((b) => boxesOverlap(b, c.box, 2))
      );

      if (!chosen && !wCfg.autoFitScale) {
        chosen = candidates[0];
      }

      if (chosen) {
        placedLabelBoxes.push(chosen.box);
        renderLabelText(chosen.x, chosen.y, labelTxt, wCfg, fontSize, chosen.anchor);
      }
    }
  }

  // 8c. Custom Draggable / Rotatable Map Text Annotations
  if (!options.omitCustomTexts && config.customTexts && config.customTexts.length > 0) {
    for (const item of config.customTexts) {
      const textVal = item.text.trim();
      if (!textVal) continue;
      const cx = geom.mapX + Math.max(0.01, Math.min(0.99, item.rx)) * geom.mapW;
      const cy = geom.mapY + Math.max(0.01, Math.min(0.99, item.ry)) * geom.mapH;
      const fontCss = FONT_FAMILY_CSS[item.fontFamily] ?? FONT_FAMILY_CSS.sans;
      const textColor = item.color === 'auto' ? pal.textPrimary : item.color;
      const haloColor = item.haloColor === 'auto' ? pal.sheetBg : item.haloColor;
      const strokeAttrs =
        item.haloWidth > 0
          ? ` stroke="${escapeXml(haloColor)}" stroke-width="${item.haloWidth.toFixed(1)}" stroke-linejoin="round" paint-order="stroke"`
          : '';
      const transformAttr =
        Math.abs(item.rotationDeg) > 0.2
          ? ` transform="rotate(${item.rotationDeg.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})"`
          : '';
      const lines = textVal.split(/\r?\n/);
      if (lines.length <= 1) {
        parts.push(
          `<text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="${escapeXml(fontCss)}" font-size="${item.fontSize.toFixed(1)}" font-weight="${item.fontWeight === 'bold' ? '700' : '400'}" font-style="${item.fontStyle}" fill="${escapeXml(textColor)}"${strokeAttrs}${transformAttr}>${escapeXml(textVal)}</text>`
        );
      } else {
        const lineHeight = item.fontSize * 1.22;
        const startY = cy - ((lines.length - 1) * lineHeight) / 2;
        const tspans = lines
          .map(
            (ln, idx) =>
              `<tspan x="${cx.toFixed(1)}" y="${(startY + idx * lineHeight).toFixed(1)}">${escapeXml(ln)}</tspan>`
          )
          .join('');
        parts.push(
          `<text text-anchor="middle" dominant-baseline="central" font-family="${escapeXml(fontCss)}" font-size="${item.fontSize.toFixed(1)}" font-weight="${item.fontWeight === 'bold' ? '700' : '400'}" font-style="${item.fontStyle}" fill="${escapeXml(textColor)}"${strokeAttrs}${transformAttr}>${tspans}</text>`
        );
      }
    }
  }

  // 9. North Arrow inside Top-Right of Map Frame
  if (config.showNorthArrow) {
    const nx = geom.mapX + geom.mapW - 34;
    const ny = geom.mapY + 34;
    parts.push(`<g transform="translate(${nx.toFixed(1)}, ${ny.toFixed(1)})">`);
    parts.push(`<circle cx="0" cy="0" r="22" fill="${pal.hudBg}" stroke="${pal.borderPrimary}" stroke-width="1.1" />`);
    if (config.northArrowStyle === 'compass_rose') {
      parts.push(`<polygon points="0,-16 4,-3 0,-5" fill="${pal.textPrimary}" />`);
      parts.push(`<polygon points="0,-16 -4,-3 0,-5" fill="${pal.accent}" />`);
      parts.push(`<polygon points="0,16 3.5,3 0,5 -3.5,3" fill="none" stroke="${pal.textMuted}" stroke-width="1" />`);
      parts.push(`<line x1="-13" y1="0" x2="13" y2="0" stroke="${pal.borderMuted}" stroke-width="1" />`);
      parts.push(`<text x="0" y="-17.5" text-anchor="middle" font-family="Inter, sans-serif" font-size="8" font-weight="800" fill="${pal.textPrimary}">N</text>`);
    } else if (config.northArrowStyle === 'classic_arrow') {
      parts.push(`<polygon points="0,-14 6,8 0,4 -6,8" fill="${pal.textPrimary}" />`);
      parts.push(`<text x="0" y="18" text-anchor="middle" font-family="Inter, sans-serif" font-size="8.5" font-weight="800" fill="${pal.textPrimary}">N</text>`);
    } else {
      parts.push(`<line x1="0" y1="12" x2="0" y2="-10" stroke="${pal.textPrimary}" stroke-width="2" />`);
      parts.push(`<polygon points="0,-14 4,-6 -4,-6" fill="${pal.textPrimary}" />`);
      parts.push(`<text x="0" y="20" text-anchor="middle" font-family="Inter, sans-serif" font-size="8" font-weight="700" fill="${pal.textPrimary}">N</text>`);
    }
    parts.push(`</g>`);
  }

  // 10. Scale Bar inside Bottom-Left of Map Frame
  if (config.showScaleBar) {
    const targetBarSvgW = Math.min(180, Math.max(96, geom.mapW * 0.24));
    const rawMeters = targetBarSvgW * geom.metersPerSvgUnit;
    const niceMeters = niceRoundStep(rawMeters);
    const barW = Math.max(60, Math.min(geom.mapW * 0.45, niceMeters / geom.metersPerSvgUnit));
    const bx = geom.mapX + 14;
    const boxH = config.scaleUnits === 'both' ? 40 : 28;
    const boxY = geom.mapY + geom.mapH - boxH - 12;

    parts.push(
      `<rect x="${bx - 8}" y="${boxY}" width="${(barW + 32).toFixed(1)}" height="${boxH}" rx="3" fill="${pal.hudBg}" stroke="${pal.borderPrimary}" stroke-width="1.1" />`
    );

    const primaryLabel =
      config.scaleUnits === 'imperial'
        ? formatScaleDistance(niceMeters, 'imperial')
        : formatScaleDistance(niceMeters, 'metric');

    const segW = barW / 4;
    const barTop = boxY + 14;
    for (let s = 0; s < 4; s++) {
      const sx = bx + s * segW;
      const fill = s % 2 === 0 ? pal.scaleFillDark : pal.scaleFillLight;
      parts.push(
        `<rect x="${sx.toFixed(1)}" y="${barTop.toFixed(1)}" width="${segW.toFixed(1)}" height="5" fill="${fill}" stroke="${pal.scaleFillDark}" stroke-width="0.8" />`
      );
    }
    parts.push(
      `<text x="${bx}" y="${barTop - 3}" font-family="ui-monospace, monospace" font-size="8.5" font-weight="600" fill="${pal.textPrimary}">0</text>`
    );
    parts.push(
      `<text x="${(bx + barW).toFixed(1)}" y="${barTop - 3}" text-anchor="end" font-family="ui-monospace, monospace" font-size="8.5" font-weight="600" fill="${pal.textPrimary}">${escapeXml(primaryLabel)}</text>`
    );
    if (config.scaleUnits === 'both') {
      const impLabel = formatScaleDistance(niceMeters, 'imperial');
      parts.push(
        `<text x="${(bx + barW / 2).toFixed(1)}" y="${barTop + 16}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="8" fill="${pal.textSecondary}">(${escapeXml(impLabel)} · 1:${geom.scaleRatio.toLocaleString()})</text>`
      );
    }
  }

  parts.push(`</g>`); // End mapFrameClip

  // Map Frame Outer Border & Graticule Coordinate Tick Labels
  parts.push(
    `<rect x="${geom.mapX.toFixed(2)}" y="${geom.mapY.toFixed(2)}" width="${geom.mapW.toFixed(2)}" height="${geom.mapH.toFixed(2)}" fill="none" stroke="${pal.borderPrimary}" stroke-width="1.4" />`
  );

  if (config.showGrid) {
    const dec = geom.visibleBounds.north - geom.visibleBounds.south < 0.05 ? 4 : 3;
    for (const la of latTicks) {
      const y = geom.project(la, geom.visibleBounds.west).y;
      if (y < geom.mapY + 6 || y > geom.mapY + geom.mapH - 6) continue;
      parts.push(
        `<line x1="${geom.mapX - 4}" y1="${y.toFixed(1)}" x2="${geom.mapX}" y2="${y.toFixed(1)}" stroke="${pal.borderPrimary}" stroke-width="1" />`
      );
      parts.push(
        `<text x="${geom.mapX - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-family="ui-monospace, monospace" font-size="8.5" fill="${pal.textMuted}">${la.toFixed(dec)}°</text>`
      );
    }
    for (const lo of lngTicks) {
      const x = geom.project(geom.visibleBounds.north, lo).x;
      if (x < geom.mapX + 16 || x > geom.mapX + geom.mapW - 16) continue;
      parts.push(
        `<line x1="${x.toFixed(1)}" y1="${geom.mapY + geom.mapH}" x2="${x.toFixed(1)}" y2="${geom.mapY + geom.mapH + 4}" stroke="${pal.borderPrimary}" stroke-width="1" />`
      );
      parts.push(
        `<text x="${x.toFixed(1)}" y="${(geom.mapY + geom.mapH + 14).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="8.5" fill="${pal.textMuted}">${lo.toFixed(dec)}°</text>`
      );
    }
  }

  // Marginalia Panels (Separate Framed Boxes around Legend and Map Information)
  const drawMarginalia = () => {
    const sx = geom.sideX;
    const sy = geom.sideY;
    const sw = geom.sideW;
    const sh = geom.sideH;

    if (!config.showLegend && !config.showStatsBox) return;

    const isHorizontalBottom = geom.spec.layoutSide === 'bottom';
    const boxGap = 10;

    let legendBoxX = sx;
    const legendBoxY = sy;
    let legendBoxW = sw;
    let maxLegendBoxH = sh;

    if (config.showLegend && config.showStatsBox) {
      if (isHorizontalBottom) {
        legendBoxW = Math.round(sw * 0.46) - Math.round(boxGap / 2);
        maxLegendBoxH = sh;
      } else {
        const showWorld = config.showWorldMap !== false;
        const minInfoBoxH = showWorld
          ? Math.min(244, Math.round(sh * 0.49))
          : Math.min(168, Math.round(sh * 0.38));
        maxLegendBoxH = Math.max(104, sh - minInfoBoxH - boxGap);
      }
    }

    const legendX = legendBoxX + 12;
    const legendW = legendBoxW - 24;
    let curY = legendBoxY + 23;
    let actualLegendBoxH = 0;

    if (config.showLegend) {
      const legendParts: string[] = [];
      const legendCfg = config.legendConfig ?? createDefaultLegendConfig();
      const overrides = legendCfg.textOverrides ?? {};
      const clipLabel = (raw: string, maxChars: number): string => {
        if (raw.length <= maxChars) return raw;
        return maxChars > 3 ? `${raw.slice(0, maxChars - 1)}…` : raw.slice(0, maxChars);
      };
      const resolveLegendText = (
        hitKey: string,
        labelDesc: string,
        defaultText: string,
        x: number,
        y: number,
        boxX: number,
        boxW: number,
        maxChars = 34
      ): string => {
        const custom = overrides[hitKey];
        const effective = custom !== undefined && custom.trim() !== '' ? custom.trim() : defaultText;
        legendHits.push({
          key: hitKey,
          label: labelDesc,
          defaultText,
          currentText: effective,
          x,
          y,
          boxX,
          boxY: y - 12,
          boxW: Math.max(36, boxW),
          boxH: 16,
        });
        return clipLabel(effective, maxChars);
      };

      const legendTitleRaw = legendCfg.title.trim() || 'LEGEND';
      const maxEntries = Math.max(1, legendCfg.maxItemsPerGroup || 12);
      const showCounts = legendCfg.showFeatureCounts !== false;

      const titleText = resolveLegendText(
        'title',
        'Legend Heading',
        'LEGEND',
        legendX,
        curY,
        legendX,
        legendW,
        32
      );
      const shownHeading = legendTitleRaw ? clipLabel(legendTitleRaw, 32) : titleText;
      if (legendHits.length > 0) {
        legendHits[legendHits.length - 1].currentText = legendTitleRaw;
      }
      legendParts.push(
        `<text x="${legendX}" y="${curY}" font-family="Inter, sans-serif" font-size="11.5" font-weight="700" fill="${pal.textPrimary}">${escapeXml(shownHeading)}</text>`
      );
      curY += 8;
      legendParts.push(
        `<line x1="${legendX}" y1="${curY}" x2="${legendX + legendW}" y2="${curY}" stroke="${pal.borderMuted}" stroke-width="1" />`
      );
      curY += 15;

      const maxLegendY = legendBoxY + maxLegendBoxH - 10;

      interface MultiLegendCell {
        hitKey: string;
        hitLabel: string;
        defaultText: string;
        renderGlyph: (cellX: number, cellY: number) => void;
      }

      const renderMultiRowGrid = (cells: MultiLegendCell[]) => {
        if (cells.length === 0 || curY >= maxLegendY) return;
        const cols =
          cells.length > 2
            ? legendW >= 305 && cells.length >= 6
              ? 3
              : 2
            : 1;
        const colGap = cols > 1 ? 8 : 0;
        const cellW = cols > 1 ? (legendW - (cols - 1) * colGap) / cols : legendW;
        const textOffset = cols > 1 ? 20 : 24;
        const maxChars =
          cols === 1
            ? 28
            : Math.max(10, Math.floor((cellW - textOffset - 2) / 5.0));
        const fontSize = cols > 1 ? 8.8 : 9.8;
        const rowStep = cols > 1 ? 14.5 : 16.5;

        for (let i = 0; i < cells.length; i += cols) {
          if (curY >= maxLegendY) break;
          for (let c = 0; c < cols; c++) {
            const cell = cells[i + c];
            if (!cell) break;
            const cellX = legendX + c * (cellW + colGap);
            cell.renderGlyph(cellX, curY);
            const displayText = resolveLegendText(
              cell.hitKey,
              cell.hitLabel,
              cell.defaultText,
              cellX + textOffset,
              curY,
              cellX,
              cellW,
              maxChars
            );
            legendParts.push(
              `<text x="${(cellX + textOffset).toFixed(1)}" y="${curY.toFixed(1)}" font-family="Inter, sans-serif" font-size="${fontSize}" fill="${pal.textSecondary}">${escapeXml(displayText)}</text>`
            );
          }
          curY += rowStep;
        }
      };

      const renderGroupHeader = (
        hitKey: string,
        hitLabel: string,
        defaultText: string
      ): boolean => {
        if (curY >= maxLegendY) return false;
        const display = resolveLegendText(
          hitKey,
          hitLabel,
          defaultText,
          legendX,
          curY,
          legendX,
          legendW,
          34
        );
        legendParts.push(
          `<text x="${legendX}" y="${curY.toFixed(1)}" font-family="Inter, sans-serif" font-size="9.5" font-weight="600" fill="${pal.textPrimary}">${escapeXml(display)}</text>`
        );
        curY += 13.5;
        return true;
      };

      const orderedKeys =
        legendCfg.layerOrder && legendCfg.layerOrder.length > 0
          ? legendCfg.layerOrder
          : DEFAULT_LEGEND_LAYER_ORDER;
      let renderedAnyLegendEntry = false;

      for (const layerKey of orderedKeys) {
        if (curY >= maxLegendY) break;
        if (!legendCfg.includedLayers[layerKey]) continue;

        if (layerKey === 'waypoints') {
          if (!config.showWaypoints || data.waypoints.length === 0) continue;
          const wpSym = data.waypointSymbology;
          const labelBase = legendCfg.layerLabels.waypoints?.trim() || 'Waypoints';
          if (
            wpSym &&
            wpSym.mode !== 'single' &&
            (wpSym.categories.length > 0 || wpSym.graduatedClasses.length > 0)
          ) {
            const items =
              wpSym.mode === 'categorized'
                ? wpSym.categories.map((c) => ({ label: c.label, color: c.color }))
                : wpSym.graduatedClasses.map((c) => ({ label: c.label, color: c.color }));
            const groupDefault = `${labelBase} (${wpSym.mode === 'graduated' ? 'Graduated' : 'Categories'})`;
            if (!renderGroupHeader('layer:waypoints:group', 'Waypoints Legend Group', groupDefault)) {
              break;
            }
            const shownItems = items.slice(0, maxEntries);
            renderMultiRowGrid(
              shownItems.map((item, idx) => ({
                hitKey: `cat:waypoint:${idx}`,
                hitLabel: `Waypoint Class: ${item.label}`,
                defaultText: item.label,
                renderGlyph: (cx, cy) => {
                  legendParts.push(
                    `<circle cx="${(cx + 8).toFixed(1)}" cy="${(cy - 3.5).toFixed(1)}" r="4" fill="${escapeXml(item.color)}" stroke="#FFFFFF" stroke-width="1.1" />`
                  );
                },
              }))
            );
            if (items.length > shownItems.length && curY < maxLegendY) {
              const moreDefault = `+ ${items.length - shownItems.length} more classes`;
              const moreDisplay = resolveLegendText(
                'more:waypoint',
                'Waypoints Overflow Note',
                moreDefault,
                legendX + 20,
                curY,
                legendX,
                legendW,
                32
              );
              legendParts.push(
                `<text x="${legendX + 20}" y="${curY.toFixed(1)}" font-family="Inter, sans-serif" font-size="8.8" fill="${pal.textMuted}">${escapeXml(moreDisplay)}</text>`
              );
              curY += 13;
            }
            renderedAnyLegendEntry = true;
          } else if (data.waypoints.length === 1) {
            const wp = data.waypoints[0];
            const wpStyle = resolveWaypointStyleFromRule(wp, wpSym);
            const singleLabel = wp.code
              ? `${wp.code}${wp.name ? ` · ${wp.name}` : ''}`
              : wp.name || (showCounts ? `${labelBase} (1)` : labelBase);
            const displayText = resolveLegendText(
              'layer:waypoints',
              'Waypoints Legend Entry',
              singleLabel,
              legendX + 24,
              curY,
              legendX,
              legendW,
              34
            );
            legendParts.push(
              `<circle cx="${legendX + 8}" cy="${(curY - 3.5).toFixed(1)}" r="4.3" fill="${escapeXml(wpStyle.color)}" stroke="#FFFFFF" stroke-width="1.2" />`
            );
            legendParts.push(
              `<text x="${legendX + 24}" y="${curY.toFixed(1)}" font-family="Inter, sans-serif" font-size="10" fill="${pal.textSecondary}">${escapeXml(displayText)}</text>`
            );
            curY += 17;
            renderedAnyLegendEntry = true;
          } else {
            const groupDefault = showCounts
              ? `${labelBase} (${data.waypoints.length})`
              : labelBase;
            if (!renderGroupHeader('layer:waypoints', 'Waypoints Legend Group', groupDefault)) {
              break;
            }
            const shownWps = data.waypoints.slice(0, maxEntries);
            renderMultiRowGrid(
              shownWps.map((wp) => {
                const wpStyle = resolveWaypointStyleFromRule(wp, wpSym);
                const wpLabel = wp.code
                  ? wp.name && wp.name !== wp.code
                    ? `${wp.code} · ${wp.name}`
                    : wp.code
                  : wp.name || 'Waypoint';
                return {
                  hitKey: `wp:${wp.id}`,
                  hitLabel: `Waypoint: ${wpLabel}`,
                  defaultText: wpLabel,
                  renderGlyph: (cx, cy) => {
                    legendParts.push(
                      `<circle cx="${(cx + 8).toFixed(1)}" cy="${(cy - 3.5).toFixed(1)}" r="3.9" fill="${escapeXml(wpStyle.color)}" stroke="#FFFFFF" stroke-width="1.1" />`
                    );
                  },
                };
              })
            );
            if (data.waypoints.length > shownWps.length && curY < maxLegendY) {
              const moreDefault = `+ ${data.waypoints.length - shownWps.length} more waypoints`;
              const moreDisplay = resolveLegendText(
                'more:waypoint',
                'Waypoints Overflow Note',
                moreDefault,
                legendX + 20,
                curY,
                legendX,
                legendW,
                32
              );
              legendParts.push(
                `<text x="${legendX + 20}" y="${curY.toFixed(1)}" font-family="Inter, sans-serif" font-size="8.8" fill="${pal.textMuted}">${escapeXml(moreDisplay)}</text>`
              );
              curY += 13;
            }
            renderedAnyLegendEntry = true;
          }
        } else if (layerKey === 'tracks') {
          if (!config.showTracks) continue;
          const allVisibleTracks = data.tracks.filter((t) => t.visible !== false);
          const visibleTracks =
            legendCfg.selectedTrackIds === null
              ? allVisibleTracks
              : allVisibleTracks.filter((t) => legendCfg.selectedTrackIds?.includes(t.id));
          if (visibleTracks.length === 0) continue;

          const trkSym = data.trackSymbology;
          const groupTitle = legendCfg.layerLabels.tracks?.trim() || 'Lines';
          if (
            trkSym &&
            trkSym.mode !== 'single' &&
            (trkSym.categories.length > 0 || trkSym.graduatedClasses.length > 0)
          ) {
            const items =
              trkSym.mode === 'categorized'
                ? trkSym.categories.map((c) => ({
                    label: c.label,
                    color: c.color,
                    lineStyle: c.lineStyle ?? trkSym.lineStyle ?? 'solid',
                  }))
                : trkSym.graduatedClasses.map((c) => ({
                    label: c.label,
                    color: c.color,
                    lineStyle: c.lineStyle ?? trkSym.lineStyle ?? 'solid',
                  }));
            const groupDefault = `${groupTitle} (${trkSym.mode === 'graduated' ? 'Graduated' : 'Categories'})`;
            if (!renderGroupHeader('layer:tracks:group', 'Lines Legend Group', groupDefault)) {
              break;
            }
            const shownItems = items.slice(0, maxEntries);
            renderMultiRowGrid(
              shownItems.map((item, idx) => {
                const dash = getSvgDashArray(item.lineStyle, 2.2);
                const cap = isRoundCapLineStyle(item.lineStyle) ? 'round' : 'butt';
                return {
                  hitKey: `cat:track:${idx}`,
                  hitLabel: `Line Class: ${item.label}`,
                  defaultText: item.label,
                  renderGlyph: (cx, cy) => {
                    legendParts.push(
                      `<line x1="${(cx + 1).toFixed(1)}" y1="${(cy - 3.5).toFixed(1)}" x2="${(cx + 16).toFixed(1)}" y2="${(cy - 3.5).toFixed(1)}" stroke="${escapeXml(item.color)}" stroke-width="2.3" stroke-linecap="${cap}"${
                        dash ? ` stroke-dasharray="${dash}"` : ''
                      } />`
                    );
                  },
                };
              })
            );
            if (items.length > shownItems.length && curY < maxLegendY) {
              const moreDefault = `+ ${items.length - shownItems.length} more line classes`;
              const moreDisplay = resolveLegendText(
                'more:track',
                'Lines Overflow Note',
                moreDefault,
                legendX + 20,
                curY,
                legendX,
                legendW,
                32
              );
              legendParts.push(
                `<text x="${legendX + 20}" y="${curY.toFixed(1)}" font-family="Inter, sans-serif" font-size="8.8" fill="${pal.textMuted}">${escapeXml(moreDisplay)}</text>`
              );
              curY += 13;
            }
            renderedAnyLegendEntry = true;
          } else {
            const shownTracks = visibleTracks.slice(0, maxEntries);
            if (visibleTracks.length > 2) {
              const groupDefault = showCounts
                ? `${groupTitle} (${visibleTracks.length})`
                : groupTitle;
              if (!renderGroupHeader('layer:tracks:group', 'Lines Legend Group', groupDefault)) {
                break;
              }
            }
            renderMultiRowGrid(
              shownTracks.map((trk) => {
                const trkStyle = resolveTrackStyleFromRule(trk, trkSym);
                const dash = getSvgDashArray(trkStyle.lineStyle, 2.2);
                const cap = isRoundCapLineStyle(trkStyle.lineStyle) ? 'round' : 'butt';
                return {
                  hitKey: `track:${trk.id}`,
                  hitLabel: `Line: ${trk.name}`,
                  defaultText: trk.name,
                  renderGlyph: (cx, cy) => {
                    legendParts.push(
                      `<line x1="${(cx + 1).toFixed(1)}" y1="${(cy - 3.5).toFixed(1)}" x2="${(cx + 16).toFixed(1)}" y2="${(cy - 3.5).toFixed(1)}" stroke="${escapeXml(trkStyle.color)}" stroke-width="2.3" stroke-linecap="${cap}"${
                        dash ? ` stroke-dasharray="${dash}"` : ''
                      } />`
                    );
                  },
                };
              })
            );
            if (visibleTracks.length > shownTracks.length && curY < maxLegendY) {
              const moreDefault = `+ ${visibleTracks.length - shownTracks.length} more lines`;
              const moreDisplay = resolveLegendText(
                'more:track',
                'Tracks Overflow Note',
                moreDefault,
                legendX + 20,
                curY,
                legendX,
                legendW,
                32
              );
              legendParts.push(
                `<text x="${legendX + 20}" y="${curY.toFixed(1)}" font-family="Inter, sans-serif" font-size="8.8" fill="${pal.textMuted}">${escapeXml(moreDisplay)}</text>`
              );
              curY += 13;
            }
            renderedAnyLegendEntry = true;
          }
        } else if (layerKey === 'polygons') {
          if (!config.showPolygons) continue;
          const allVisiblePolys = data.polygons.filter((p) => p.visible !== false);
          const visiblePolys =
            legendCfg.selectedPolygonIds === null
              ? allVisiblePolys
              : allVisiblePolys.filter((p) => legendCfg.selectedPolygonIds?.includes(p.id));
          if (visiblePolys.length === 0) continue;

          const polySym = data.polygonSymbology;
          const groupTitle = legendCfg.layerLabels.polygons?.trim() || 'Polygons';
          if (
            polySym &&
            polySym.mode !== 'single' &&
            (polySym.categories.length > 0 || polySym.graduatedClasses.length > 0)
          ) {
            const items =
              polySym.mode === 'categorized'
                ? polySym.categories.map((c) => ({ label: c.label, color: c.color }))
                : polySym.graduatedClasses.map((c) => ({ label: c.label, color: c.color }));
            const groupDefault = `${groupTitle} (${polySym.mode === 'graduated' ? 'Graduated' : 'Categories'})`;
            if (!renderGroupHeader('layer:polygons:group', 'Polygons Legend Group', groupDefault)) {
              break;
            }
            const shownItems = items.slice(0, maxEntries);
            renderMultiRowGrid(
              shownItems.map((item, idx) => ({
                hitKey: `cat:polygon:${idx}`,
                hitLabel: `Polygon Class: ${item.label}`,
                defaultText: item.label,
                renderGlyph: (cx, cy) => {
                  legendParts.push(
                    `<rect x="${(cx + 2).toFixed(1)}" y="${(cy - 8.5).toFixed(1)}" width="13" height="9" fill="${escapeXml(item.color)}" fill-opacity="${Math.max(0.45, polySym.fillOpacity)}" stroke="${escapeXml(pal.borderPrimary)}" stroke-width="0.9" />`
                  );
                },
              }))
            );
            if (items.length > shownItems.length && curY < maxLegendY) {
              const moreDefault = `+ ${items.length - shownItems.length} more classes`;
              const moreDisplay = resolveLegendText(
                'more:polygon',
                'Polygons Overflow Note',
                moreDefault,
                legendX + 20,
                curY,
                legendX,
                legendW,
                32
              );
              legendParts.push(
                `<text x="${legendX + 20}" y="${curY.toFixed(1)}" font-family="Inter, sans-serif" font-size="8.8" fill="${pal.textMuted}">${escapeXml(moreDisplay)}</text>`
              );
              curY += 13;
            }
            renderedAnyLegendEntry = true;
          } else {
            const shownPolys = visiblePolys.slice(0, maxEntries);
            if (visiblePolys.length > 2) {
              const groupDefault = showCounts
                ? `${groupTitle} (${visiblePolys.length})`
                : groupTitle;
              if (!renderGroupHeader('layer:polygons:group', 'Polygons Legend Group', groupDefault)) {
                break;
              }
            }
            renderMultiRowGrid(
              shownPolys.map((poly) => ({
                hitKey: `polygon:${poly.id}`,
                hitLabel: `Polygon: ${poly.name}`,
                defaultText: poly.name,
                renderGlyph: (cx, cy) => {
                  legendParts.push(
                    `<rect x="${(cx + 2).toFixed(1)}" y="${(cy - 8.5).toFixed(1)}" width="13" height="9" fill="${escapeXml(poly.fillColor)}" fill-opacity="${Math.max(0.35, poly.fillOpacity)}" stroke="${escapeXml(poly.strokeColor)}" stroke-width="1.3" />`
                  );
                },
              }))
            );
            if (visiblePolys.length > shownPolys.length && curY < maxLegendY) {
              const moreDefault = `+ ${visiblePolys.length - shownPolys.length} more polygons`;
              const moreDisplay = resolveLegendText(
                'more:polygon',
                'Polygons Overflow Note',
                moreDefault,
                legendX + 20,
                curY,
                legendX,
                legendW,
                32
              );
              legendParts.push(
                `<text x="${legendX + 20}" y="${curY.toFixed(1)}" font-family="Inter, sans-serif" font-size="8.8" fill="${pal.textMuted}">${escapeXml(moreDisplay)}</text>`
              );
              curY += 13;
            }
            renderedAnyLegendEntry = true;
          }
        } else if (layerKey === 'drawings') {
          if (!config.showDrawings) continue;
          if (data.drawings.length === 0) continue;
          const labelBase = legendCfg.layerLabels.drawings?.trim() || 'Map Sketches';
          const defaultText = showCounts ? `${labelBase} (${data.drawings.length})` : labelBase;
          const displayText = resolveLegendText(
            'layer:drawings',
            'Drawings Legend Entry',
            defaultText,
            legendX + 24,
            curY,
            legendX,
            legendW,
            32
          );
          legendParts.push(
            `<line x1="${legendX + 2}" y1="${curY - 4}" x2="${legendX + 16}" y2="${curY - 4}" stroke="#FACC15" stroke-width="2" stroke-dasharray="3 2" />`
          );
          legendParts.push(
            `<text x="${legendX + 24}" y="${curY}" font-family="Inter, sans-serif" font-size="10" fill="${pal.textSecondary}">${escapeXml(displayText)}</text>`
          );
          curY += 17;
          renderedAnyLegendEntry = true;
        } else if (layerKey === 'imageOverlays') {
          if (!config.showImageOverlays) continue;
          const visibleImgs = data.imageOverlays.filter((o) => o.visible);
          if (visibleImgs.length === 0) continue;
          const labelBase = legendCfg.layerLabels.imageOverlays?.trim() || 'Georeferenced Map Image';
          const defaultText =
            showCounts && visibleImgs.length > 1
              ? `${labelBase} (${visibleImgs.length})`
              : labelBase;
          const displayText = resolveLegendText(
            'layer:imageOverlays',
            'Image Overlays Legend Entry',
            defaultText,
            legendX + 24,
            curY - 1,
            legendX,
            legendW,
            32
          );
          legendParts.push(
            `<rect x="${legendX + 2}" y="${curY - 10}" width="14" height="10" fill="none" stroke="${pal.accent}" stroke-width="1.4" stroke-dasharray="2 2" />`
          );
          legendParts.push(
            `<text x="${legendX + 24}" y="${curY - 1}" font-family="Inter, sans-serif" font-size="10" fill="${pal.textSecondary}">${escapeXml(displayText)}</text>`
          );
          curY += 17;
          renderedAnyLegendEntry = true;
        } else if (layerKey === 'spatialOverlay') {
          if (!config.showSpatialOverlay) continue;
          if (!data.spatialOverlay || !data.spatialOverlay.visible) continue;
          if (curY >= maxLegendY - 22) continue;
          const sp = data.spatialOverlay;
          const customLabel = legendCfg.layerLabels.spatialOverlay?.trim();
          const titleDefault =
            customLabel && customLabel !== 'Spatial Analysis Surface' ? customLabel : sp.title;
          const titleDisplay = resolveLegendText(
            'spatial:title',
            'Spatial Surface Legend Title',
            titleDefault,
            legendX,
            curY,
            legendX,
            legendW,
            32
          );
          legendParts.push(
            `<text x="${legendX}" y="${curY}" font-family="Inter, sans-serif" font-size="10" font-weight="600" fill="${pal.textPrimary}">${escapeXml(titleDisplay)}</text>`
          );
          curY += 7;
          if (sp.showRaster !== false) {
            const barW = Math.min(180, legendW - 4);
            legendParts.push(
              `<rect x="${legendX}" y="${curY}" width="${barW.toFixed(1)}" height="9" rx="1.5" fill="url(#spatialLegendGrad)" stroke="${pal.borderMuted}" stroke-width="0.7" />`
            );
          } else {
            const lineColor = sp.contourStyle === 'topo' ? '#7C2D12' : pal.textPrimary;
            legendParts.push(
              `<line x1="${legendX}" y1="${curY + 4}" x2="${legendX + 26}" y2="${curY + 4}" stroke="${lineColor}" stroke-width="2" />`
            );
            legendParts.push(
              `<text x="${legendX + 32}" y="${curY + 7}" font-family="Inter, sans-serif" font-size="8.5" fill="${pal.textSecondary}">${
                sp.contourStyle === 'topo' ? 'Topographic Index / Minor Contours' : 'Contour Isolines'
              }</text>`
            );
          }
          curY += 20;
          const rangeDefault = `${sp.minValue.toFixed(1)} .. ${sp.maxValue.toFixed(1)} ${sp.unitLabel}`;
          const rangeDisplay = resolveLegendText(
            'spatial:range',
            'Spatial Surface Range',
            rangeDefault,
            legendX,
            curY,
            legendX,
            legendW,
            34
          );
          legendParts.push(
            `<text x="${legendX}" y="${curY}" font-family="ui-monospace, monospace" font-size="9" fill="${pal.textMuted}">${escapeXml(rangeDisplay)}</text>`
          );
          curY += 16;
          renderedAnyLegendEntry = true;
        }
      }

      if (!renderedAnyLegendEntry && curY < maxLegendY) {
        legendParts.push(
          `<text x="${legendX}" y="${curY}" font-family="Inter, sans-serif" font-size="9.5" fill="${pal.textMuted}">No active layers on map</text>`
        );
        curY += 16;
      }

      if (config.showStatsBox && !isHorizontalBottom) {
        actualLegendBoxH = Math.min(maxLegendBoxH, Math.max(76, curY - legendBoxY + 6));
      } else {
        actualLegendBoxH = maxLegendBoxH;
      }

      parts.push(
        `<rect x="${legendBoxX}" y="${legendBoxY}" width="${legendBoxW}" height="${actualLegendBoxH}" fill="${pal.panelBg}" stroke="${pal.borderPrimary}" stroke-width="1.25" />`
      );
      parts.push(
        `<rect x="${legendBoxX}" y="${legendBoxY}" width="${legendBoxW}" height="3" fill="${pal.accent}" />`
      );
      parts.push(...legendParts);
    }

    // Separate Framed Box around Map Information / World Locator Map & Notes
    if (config.showStatsBox) {
      const infoBoxX =
        config.showLegend && isHorizontalBottom ? sx + legendBoxW + boxGap : sx;
      const infoBoxY =
        config.showLegend && !isHorizontalBottom ? sy + actualLegendBoxH + boxGap : sy;
      const infoBoxW =
        config.showLegend && isHorizontalBottom ? sw - legendBoxW - boxGap : sw;
      const infoBoxH =
        config.showLegend && !isHorizontalBottom
          ? Math.max(96, sh - actualLegendBoxH - boxGap)
          : sh;

      parts.push(
        `<rect x="${infoBoxX}" y="${infoBoxY}" width="${infoBoxW}" height="${infoBoxH}" fill="${pal.panelBg}" stroke="${pal.borderPrimary}" stroke-width="1.25" />`
      );
      parts.push(
        `<rect x="${infoBoxX}" y="${infoBoxY}" width="${infoBoxW}" height="3" fill="${pal.accent}" />`
      );

      const infoX = infoBoxX + 12;
      const infoW = infoBoxW - 24;
      let infoY = infoBoxY + 23;

      parts.push(
        `<text x="${infoX}" y="${infoY}" font-family="Inter, sans-serif" font-size="11.5" font-weight="700" fill="${pal.textPrimary}">MAP INFORMATION</text>`
      );
      infoY += 8;
      parts.push(
        `<line x1="${infoX}" y1="${infoY}" x2="${infoX + infoW}" y2="${infoY}" stroke="${pal.borderMuted}" stroke-width="1" />`
      );
      infoY += 12;

      const activePolys = config.showPolygons
        ? data.polygons.filter((p) => p.visible !== false)
        : [];
      const activeTracks = config.showTracks
        ? data.tracks.filter((t) => t.visible !== false)
        : [];
      const activeWaypoints = config.showWaypoints ? data.waypoints : [];
      const activeImgs = config.showImageOverlays
        ? data.imageOverlays.filter((o) => o.visible)
        : [];

      const totalAreaSqM = activePolys.reduce((s, p) => s + p.areaSqMeters, 0);
      const totalTrackM = activeTracks.reduce((s, t) => s + t.distanceMeters, 0);
      const centerLat = (geom.visibleBounds.north + geom.visibleBounds.south) / 2;
      const centerLng = (geom.visibleBounds.east + geom.visibleBounds.west) / 2;

      const specsList: Array<[string, string]> = [
        ['CRS / Datum', 'WGS 84 (EPSG:4326)'],
        ['Map Scale', `1 : ${geom.scaleRatio.toLocaleString()}`],
        ['Center', `${centerLat.toFixed(5)}, ${centerLng.toFixed(5)}`],
        ['Waypoints', `${activeWaypoints.length} stations`],
        ['Polygon Area', totalAreaSqM > 0 ? formatCompactArea(totalAreaSqM) : '—'],
        ['Track Length', totalTrackM > 0 ? formatDistance(totalTrackM) : '—'],
      ];
      if (activeImgs.length > 0) {
        specsList.push(['Map Overlays', `${activeImgs.length} active`]);
      }

      const showWorld = config.showWorldMap !== false;
      const isDarkTheme = config.theme === 'blueprint_dark';
      const worldPalette = {
        oceanBg: isDarkTheme ? '#071324' : '#DCEBFB',
        landFill: isDarkTheme ? '#1E293B' : '#F1F5F9',
        landStroke: isDarkTheme ? '#475569' : '#94A3B8',
        graticuleStroke: isDarkTheme ? 'rgba(148, 163, 184, 0.22)' : 'rgba(100, 116, 139, 0.28)',
        frameBorder: pal.borderMuted,
        aoiColor: isDarkTheme ? '#F43F5E' : '#DC2626',
        textPrimary: pal.textPrimary,
        textMuted: pal.textMuted,
        badgeBg: pal.panelBg,
      };

      const hasNotes = config.notes.trim().length > 0;
      const sideBySideWorld = showWorld && isHorizontalBottom && infoBoxW >= 320 && infoBoxH >= 130;

      if (sideBySideWorld) {
        // Horizontal bottom card: specs + optional notes on left, World AOI Locator Map on right
        const colGap = 12;
        const leftColW = Math.round(infoW * 0.48);
        const rightColX = infoX + leftColW + colGap;
        const rightColW = infoW - leftColW - colGap;
        const notesReserve = hasNotes ? 34 : 8;

        let specY = infoY + 4;
        for (const [k, v] of specsList) {
          if (specY > infoBoxY + infoBoxH - notesReserve) break;
          parts.push(
            `<text x="${infoX}" y="${specY}" font-family="Inter, sans-serif" font-size="9.5" fill="${pal.textMuted}">${escapeXml(k)}:</text>`
          );
          parts.push(
            `<text x="${infoX + leftColW}" y="${specY}" text-anchor="end" font-family="ui-monospace, monospace" font-size="9.5" font-weight="600" fill="${pal.textPrimary}">${escapeXml(v)}</text>`
          );
          specY += 15;
        }

        if (hasNotes && specY <= infoBoxY + infoBoxH - 22) {
          const noteBoxY = specY + 2;
          const noteBoxH = Math.max(22, Math.min(32, infoBoxY + infoBoxH - noteBoxY - 8));
          parts.push(
            `<rect x="${infoX}" y="${noteBoxY}" width="${leftColW}" height="${noteBoxH}" rx="2" fill="${pal.sheetBg}" stroke="${pal.borderMuted}" stroke-width="0.9" />`
          );
          const rawNote = config.notes.trim();
          const line1 = rawNote.slice(0, 32);
          const line2 = rawNote.length > 32 ? rawNote.slice(32, 64) : '';
          parts.push(
            `<text x="${infoX + 6}" y="${noteBoxY + 12}" font-family="Inter, sans-serif" font-size="8.2" fill="${pal.textSecondary}">${escapeXml(line1)}</text>`
          );
          if (line2 && noteBoxH >= 28) {
            parts.push(
              `<text x="${infoX + 6}" y="${noteBoxY + 22}" font-family="Inter, sans-serif" font-size="8.2" fill="${pal.textSecondary}">${escapeXml(line2)}</text>`
            );
          }
        }

        // World Map Label + Locator
        parts.push(
          `<text x="${rightColX}" y="${infoY + 2}" font-family="Inter, sans-serif" font-size="8.5" font-weight="700" fill="${pal.textMuted}">WORLD MAP · AREA OF INTEREST</text>`
        );
        const mapBoxY = infoY + 7;
        const maxMapH = Math.max(58, infoBoxY + infoBoxH - mapBoxY - 8);
        const idealMapH = Math.round(rightColW * 0.43);
        const worldH = Math.min(maxMapH, Math.max(58, idealMapH));
        parts.push(
          buildWorldLocatorSvg({
            x: rightColX,
            y: mapBoxY,
            w: rightColW,
            h: worldH,
            aoiBounds: geom.visibleBounds,
            palette: worldPalette,
            clipId: 'worldLocatorClipSide',
          })
        );
      } else {
        // Vertical sidebar card: World Locator Map at top, specs + notes beneath
        const notesReserve = hasNotes ? 34 : 10;
        const remainingForSpecsAndMap = infoBoxY + infoBoxH - infoY - notesReserve;
        const minSpecsHeight = Math.min(specsList.length * 14.5 + 8, 92);

        if (showWorld && remainingForSpecsAndMap >= 112) {
          parts.push(
            `<text x="${infoX}" y="${infoY + 2}" font-family="Inter, sans-serif" font-size="8.5" font-weight="700" fill="${pal.textMuted}">WORLD MAP · AREA OF INTEREST</text>`
          );
          const worldY = infoY + 7;
          const availWorldH = Math.max(56, remainingForSpecsAndMap - minSpecsHeight - 14);
          const idealWorldH = Math.round(infoW * 0.42);
          const worldH = Math.max(56, Math.min(availWorldH, idealWorldH));
          parts.push(
            buildWorldLocatorSvg({
              x: infoX,
              y: worldY,
              w: infoW,
              h: worldH,
              aoiBounds: geom.visibleBounds,
              palette: worldPalette,
              clipId: 'worldLocatorClipVert',
            })
          );
          infoY = worldY + worldH + 13;
        } else {
          infoY += 4;
        }

        for (const [k, v] of specsList) {
          if (infoY > infoBoxY + infoBoxH - notesReserve) break;
          parts.push(
            `<text x="${infoX}" y="${infoY}" font-family="Inter, sans-serif" font-size="9.5" fill="${pal.textMuted}">${escapeXml(k)}:</text>`
          );
          parts.push(
            `<text x="${infoX + infoW}" y="${infoY}" text-anchor="end" font-family="ui-monospace, monospace" font-size="9.5" font-weight="600" fill="${pal.textPrimary}">${escapeXml(v)}</text>`
          );
          infoY += 15;
        }

        if (hasNotes && infoY <= infoBoxY + infoBoxH - 22) {
          const noteBoxY = infoY + 2;
          const noteBoxH = Math.max(22, Math.min(34, infoBoxY + infoBoxH - noteBoxY - 8));
          parts.push(
            `<rect x="${infoX}" y="${noteBoxY}" width="${infoW}" height="${noteBoxH}" rx="2" fill="${pal.sheetBg}" stroke="${pal.borderMuted}" stroke-width="0.9" />`
          );
          const rawNote = config.notes.trim();
          const line1 = rawNote.slice(0, 42);
          const line2 = rawNote.length > 42 ? rawNote.slice(42, 84) : '';
          parts.push(
            `<text x="${infoX + 6}" y="${noteBoxY + 12}" font-family="Inter, sans-serif" font-size="8.5" fill="${pal.textSecondary}">${escapeXml(line1)}</text>`
          );
          if (line2 && noteBoxH >= 28) {
            parts.push(
              `<text x="${infoX + 6}" y="${noteBoxY + 23}" font-family="Inter, sans-serif" font-size="8.5" fill="${pal.textSecondary}">${escapeXml(line2)}</text>`
            );
          }
        }
      }
    }
  };

  drawMarginalia();

  // Attribute Table Band across bottom of sheet when enabled
  if (geom.tableH > 0 && config.showAttributeTable && config.attributeTableColumns.length > 0) {
    const tx = geom.tableX;
    const ty = geom.tableY;
    const tw = geom.tableW;
    const th = geom.tableH;
    const allCols = getAvailableAttributeColumns(config.attributeTableLayer, data);
    const colById = new Map(allCols.map((c) => [c.id, c]));
    const activeCols = config.attributeTableColumns
      .map((id) => colById.get(id))
      .filter((c): c is LayoutAttributeColumnDef => Boolean(c));

    if (activeCols.length > 0) {
      parts.push(
        `<rect x="${tx}" y="${ty}" width="${tw}" height="${th}" fill="${pal.panelBg}" stroke="${pal.borderPrimary}" stroke-width="1.25" />`
      );
      parts.push(`<rect x="${tx}" y="${ty}" width="4" height="${th}" fill="${pal.accent}" />`);

      const defaultTitle =
        config.attributeTableLayer === 'waypoint'
          ? 'WAYPOINT ATTRIBUTE TABLE'
          : config.attributeTableLayer === 'polygon'
            ? 'POLYGON ATTRIBUTE TABLE'
            : 'TRACK ATTRIBUTE TABLE';
      const tableTitle = config.attributeTableTitle.trim() || defaultTitle;

      const allowSet = config.attributeTableSelectedIds
        ? new Set(config.attributeTableSelectedIds)
        : null;

      let totalFiltered = 0;
      let displayedCells: Array<{ rowValues: string[] }> = [];

      if (config.attributeTableLayer === 'waypoint') {
        const list = allowSet
          ? data.waypoints.filter((w) => allowSet.has(w.id))
          : data.waypoints;
        totalFiltered = list.length;
        displayedCells = list
          .slice(0, Math.min(config.attributeTableMaxRows, geom.tableMaxRowsFit))
          .map((w) => ({
            rowValues: activeCols.map((c) => readWaypointCell(w, c.id)),
          }));
      } else if (config.attributeTableLayer === 'polygon') {
        const list = allowSet
          ? data.polygons.filter((p) => allowSet.has(p.id))
          : data.polygons;
        totalFiltered = list.length;
        displayedCells = list
          .slice(0, Math.min(config.attributeTableMaxRows, geom.tableMaxRowsFit))
          .map((p) => ({
            rowValues: activeCols.map((c) => readPolygonCell(p, c.id)),
          }));
      } else {
        const list = allowSet
          ? data.tracks.filter((t) => allowSet.has(t.id))
          : data.tracks;
        totalFiltered = list.length;
        displayedCells = list
          .slice(0, Math.min(config.attributeTableMaxRows, geom.tableMaxRowsFit))
          .map((t) => ({
            rowValues: activeCols.map((c) => readTrackCell(t, c.id)),
          }));
      }

      // Table Title Bar
      parts.push(
        `<text x="${tx + 14}" y="${ty + 15}" font-family="Inter, sans-serif" font-size="10.5" font-weight="700" fill="${pal.textPrimary}">${escapeXml(tableTitle)}</text>`
      );
      parts.push(
        `<text x="${tx + tw - 12}" y="${ty + 15}" text-anchor="end" font-family="ui-monospace, monospace" font-size="9" fill="${pal.textMuted}">${displayedCells.length} of ${totalFiltered} features · ${activeCols.length} attributes</text>`
      );

      // Column Geometry inside padded table box
      const innerX = tx + 10;
      const innerW = tw - 20;
      const headBandY = ty + 21;
      const headBandH = 20;
      const totalWeight = activeCols.reduce((sum, c) => sum + c.weight, 0);

      parts.push(
        `<rect x="${innerX}" y="${headBandY}" width="${innerW}" height="${headBandH}" fill="${pal.mapBg}" stroke="${pal.borderMuted}" stroke-width="0.8" />`
      );

      let cursorX = innerX;
      const colLayout = activeCols.map((col) => {
        const w = (col.weight / Math.max(0.1, totalWeight)) * innerW;
        const x = cursorX;
        cursorX += w;
        return { col, x, w };
      });

      // Column Header Labels & vertical dividers
      colLayout.forEach(({ col, x, w }, idx) => {
        const maxChars = Math.floor((w - 10) / 5.4);
        const labelTxt = truncateToChars(col.label, maxChars);
        const textX = col.align === 'right' ? x + w - 6 : x + 6;
        const anchor = col.align === 'right' ? 'end' : 'start';
        parts.push(
          `<text x="${textX.toFixed(1)}" y="${headBandY + 13.5}" text-anchor="${anchor}" font-family="Inter, sans-serif" font-size="9" font-weight="700" fill="${pal.textPrimary}">${escapeXml(labelTxt)}</text>`
        );
        if (idx > 0) {
          parts.push(
            `<line x1="${x.toFixed(1)}" y1="${headBandY}" x2="${x.toFixed(1)}" y2="${headBandY + headBandH + displayedCells.length * geom.tableRowH}" stroke="${pal.borderMuted}" stroke-width="0.6" />`
          );
        }
      });

      if (displayedCells.length === 0) {
        parts.push(
          `<text x="${innerX + innerW / 2}" y="${headBandY + headBandH + 14}" text-anchor="middle" font-family="Inter, sans-serif" font-size="9.5" fill="${pal.textMuted}">No matching features in selected table layer.</text>`
        );
      } else {
        displayedCells.forEach((row, rIdx) => {
          const ry = headBandY + headBandH + rIdx * geom.tableRowH;
          if (rIdx % 2 === 1) {
            parts.push(
              `<rect x="${innerX}" y="${ry}" width="${innerW}" height="${geom.tableRowH}" fill="${pal.mapBg}" fill-opacity="0.45" />`
            );
          }
          parts.push(
            `<line x1="${innerX}" y1="${ry + geom.tableRowH}" x2="${innerX + innerW}" y2="${ry + geom.tableRowH}" stroke="${pal.borderMuted}" stroke-width="0.55" />`
          );
          colLayout.forEach(({ col, x, w }, cIdx) => {
            const maxChars = Math.floor((w - 10) / 5.1);
            const valTxt = truncateToChars(row.rowValues[cIdx] ?? '—', maxChars);
            const textX = col.align === 'right' ? x + w - 6 : x + 6;
            const anchor = col.align === 'right' ? 'end' : 'start';
            const fontFamily =
              col.align === 'right'
                ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
                : 'Inter, system-ui, sans-serif';
            parts.push(
              `<text x="${textX.toFixed(1)}" y="${ry + 13}" text-anchor="${anchor}" font-family="${fontFamily}" font-size="8.8" fill="${pal.textSecondary}">${escapeXml(valTxt)}</text>`
            );
          });
        });

        // Re-draw vertical column dividers cleanly over rows
        colLayout.slice(1).forEach(({ x }) => {
          parts.push(
            `<line x1="${x.toFixed(1)}" y1="${headBandY}" x2="${x.toFixed(1)}" y2="${headBandY + headBandH + displayedCells.length * geom.tableRowH}" stroke="${pal.borderMuted}" stroke-width="0.55" />`
          );
        });

        // Outer table grid outline
        parts.push(
          `<rect x="${innerX}" y="${headBandY}" width="${innerW}" height="${headBandH + displayedCells.length * geom.tableRowH}" fill="none" stroke="${pal.borderMuted}" stroke-width="0.8" />`
        );

        if (totalFiltered > displayedCells.length) {
          parts.push(
            `<text x="${innerX}" y="${headBandY + headBandH + displayedCells.length * geom.tableRowH + 12}" font-family="Inter, sans-serif" font-size="8.2" fill="${pal.textMuted}">Showing first ${displayedCells.length} of ${totalFiltered} selected records (adjust Max Rows or filter rows in Attr Table settings)</text>`
          );
        }
      }
    }
  }

  // Unused helper reference safeguard for polygonCentroid if needed later
  void polygonCentroid;

  parts.push(`</svg>`);
  return {
    svg: parts.join('\n'),
    meta: {
      svgWidth: W,
      svgHeight: H,
      mapX: geom.mapX,
      mapY: geom.mapY,
      mapW: geom.mapW,
      mapH: geom.mapH,
      spanNx: geom.maxNx - geom.minNx,
      spanNy: geom.maxNy - geom.minNy,
      scaleRatio: geom.scaleRatio,
      legendHits,
    },
  };
}

export function buildMapLayoutSvg(
  config: MapLayoutConfig,
  data: LayoutDataset,
  embeddedTiles: EmbeddedTile[] = [],
  embeddedOverlayUrls: Record<string, string> = {},
  options: BuildMapLayoutOptions = {}
): string {
  return buildMapLayoutInternal(config, data, embeddedTiles, embeddedOverlayUrls, options).svg;
}

export function getMapLayoutOverlayMeta(
  config: MapLayoutConfig,
  data: LayoutDataset
): MapLayoutOverlayMeta {
  return buildMapLayoutInternal(config, data, [], {}, { omitCustomTexts: true }).meta;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportLayoutSvgFile(
  config: MapLayoutConfig,
  data: LayoutDataset,
  filename = 'terranav_map_layout.svg'
) {
  const [tiles, overlayUrls] = await Promise.all([
    fetchLayoutBackdropTiles(config, data),
    fetchEmbeddedOverlayImages(config, data),
  ]);
  const svg = buildMapLayoutSvg(config, data, tiles, overlayUrls);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  triggerBlobDownload(blob, filename);
}

async function renderSvgToCanvas(
  svgString: string,
  targetWidth: number,
  targetHeight: number,
  bgFill: string
): Promise<HTMLCanvasElement> {
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to rasterize SVG layout'));
      el.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    ctx.fillStyle = bgFill;
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    return canvas;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export async function exportLayoutRasterFile(
  config: MapLayoutConfig,
  data: LayoutDataset,
  format: 'jpeg' | 'png' | 'webp',
  scaleFactor = 2.4,
  filename?: string
) {
  const spec = PAGE_SPECS[config.pageSize];
  const pal = THEMES[config.theme];
  const [tiles, overlayUrls] = await Promise.all([
    fetchLayoutBackdropTiles(config, data),
    fetchEmbeddedOverlayImages(config, data),
  ]);
  const svg = buildMapLayoutSvg(config, data, tiles, overlayUrls);

  const canvas = await renderSvgToCanvas(
    svg,
    Math.round(spec.svgWidth * scaleFactor),
    Math.round(spec.svgHeight * scaleFactor),
    pal.sheetBg
  );

  const mime =
    format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
  const ext = format === 'jpeg' ? 'jpg' : format;

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error(`Failed to encode ${format}`))),
      mime,
      0.95
    );
  });
  triggerBlobDownload(blob, filename ?? `terranav_map_layout.${ext}`);
}

export async function exportLayoutPdfFile(
  config: MapLayoutConfig,
  data: LayoutDataset,
  filename = 'terranav_map_layout.pdf'
) {
  const spec = PAGE_SPECS[config.pageSize];
  const pal = THEMES[config.theme];
  const [tiles, overlayUrls] = await Promise.all([
    fetchLayoutBackdropTiles(config, data),
    fetchEmbeddedOverlayImages(config, data),
  ]);
  const svg = buildMapLayoutSvg(config, data, tiles, overlayUrls);

  // Render at high print resolution (~2600px) onto Canvas then embed cleanly in exact-mm PDF page
  const scaleFactor = 2.4;
  const canvas = await renderSvgToCanvas(
    svg,
    Math.round(spec.svgWidth * scaleFactor),
    Math.round(spec.svgHeight * scaleFactor),
    pal.sheetBg
  );
  const dataUrl = canvas.toDataURL('image/jpeg', 0.96);

  const pdf = new jsPDF({
    orientation: spec.orientation,
    unit: 'mm',
    format: [spec.widthMm, spec.heightMm],
    compress: true,
  });

  pdf.addImage(dataUrl, 'JPEG', 0, 0, spec.widthMm, spec.heightMm, undefined, 'FAST');
  pdf.save(filename);
}
