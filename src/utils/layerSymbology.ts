import {
  WAYPOINT_SYMBOLS,
  type CustomAttributeField,
  type LineDashStyle,
  type SurveyPolygon,
  type SurveyTrack,
  type Waypoint,
  type WaypointSymbol,
} from '../types/gis';
import { getMergedFieldsForLayer } from '../hooks/useAttributeSchemas';
import { COLOR_RAMPS } from './spatialAnalysis';

export type SymbologyLayerTarget = 'polygon' | 'track' | 'waypoint';
export type SymbologyMode = 'single' | 'categorized' | 'graduated';
export type GraduatedMethod = 'equal_interval' | 'quantile' | 'jenks' | 'pretty';
export type PolygonStrokeMode = 'auto_dark' | 'keep' | 'custom';

export interface LineStyleOption {
  id: LineDashStyle;
  label: string;
  shortLabel: string;
  previewDash: string | undefined;
  roundCap: boolean;
}

export const LINE_STYLE_OPTIONS: LineStyleOption[] = [
  { id: 'solid', label: 'Solid Line', shortLabel: 'Solid', previewDash: undefined, roundCap: true },
  { id: 'dashed', label: 'Dashed Line', shortLabel: 'Dashed', previewDash: '8 5', roundCap: false },
  { id: 'long_dash', label: 'Long Dash', shortLabel: 'Long Dash', previewDash: '13 5', roundCap: false },
  { id: 'short_dash', label: 'Short Dash', shortLabel: 'Short Dash', previewDash: '4 4', roundCap: false },
  { id: 'dotted', label: 'Dotted Line', shortLabel: 'Dotted', previewDash: '0.5 5', roundCap: true },
  { id: 'dash_dot', label: 'Dash-Dot', shortLabel: 'Dash-Dot', previewDash: '9 4 0.5 4', roundCap: true },
  {
    id: 'dash_dot_dot',
    label: 'Dash-Dot-Dot',
    shortLabel: 'Dash-Dot-Dot',
    previewDash: '9 3.5 0.5 3 0.5 3.5',
    roundCap: true,
  },
];

export function isRoundCapLineStyle(style: LineDashStyle | undefined): boolean {
  return (
    style === undefined ||
    style === 'solid' ||
    style === 'dotted' ||
    style === 'dash_dot' ||
    style === 'dash_dot_dot'
  );
}

export function getSvgDashArray(
  style: LineDashStyle | undefined,
  strokeWidth = 2.5
): string | undefined {
  if (!style || style === 'solid') return undefined;
  const w = Math.max(1.5, strokeWidth);
  switch (style) {
    case 'dashed':
      return `${(w * 3.4).toFixed(1)} ${(w * 2.2).toFixed(1)}`;
    case 'long_dash':
      return `${(w * 5.6).toFixed(1)} ${(w * 2.5).toFixed(1)}`;
    case 'short_dash':
      return `${(w * 1.9).toFixed(1)} ${(w * 1.7).toFixed(1)}`;
    case 'dotted':
      return `0.5 ${(w * 2.4).toFixed(1)}`;
    case 'dash_dot':
      return `${(w * 3.8).toFixed(1)} ${(w * 1.9).toFixed(1)} 0.5 ${(w * 1.9).toFixed(1)}`;
    case 'dash_dot_dot':
      return `${(w * 3.8).toFixed(1)} ${(w * 1.7).toFixed(1)} 0.5 ${(w * 1.4).toFixed(1)} 0.5 ${(w * 1.7).toFixed(1)}`;
    default:
      return undefined;
  }
}

export function getLeafletDashArray(
  style: LineDashStyle | undefined,
  strokeWidth = 3.5
): string | undefined {
  const dash = getSvgDashArray(style, strokeWidth);
  return dash ? dash.replace(/\s+/g, ', ') : undefined;
}

export interface GooglePolylineSymbolIcon {
  icon: {
    path: string;
    strokeColor?: string;
    strokeOpacity?: number;
    strokeWeight?: number;
    fillColor?: string;
    fillOpacity?: number;
    scale?: number;
  };
  offset?: string;
  repeat?: string;
}

export function getGooglePolylineStyleProps(
  color: string,
  weight: number,
  style: LineDashStyle | undefined
): { strokeOpacity: number; icons?: GooglePolylineSymbolIcon[] } {
  if (!style || style === 'solid') {
    return { strokeOpacity: 0.92, icons: undefined };
  }

  const w = Math.max(2, weight);
  const dotR = Math.max(1.5, w * 0.48);
  const dotPath = `M 0,0 m -${dotR.toFixed(2)},0 a ${dotR.toFixed(2)},${dotR.toFixed(2)} 0 1,0 ${(dotR * 2).toFixed(2)},0 a ${dotR.toFixed(2)},${dotR.toFixed(2)} 0 1,0 -${(dotR * 2).toFixed(2)},0`;

  switch (style) {
    case 'dashed':
      return {
        strokeOpacity: 0,
        icons: [
          {
            icon: {
              path: 'M 0,-5 0,5',
              strokeColor: color,
              strokeOpacity: 0.95,
              strokeWeight: w,
              scale: 1,
            },
            offset: '5px',
            repeat: '17px',
          },
        ],
      };
    case 'long_dash':
      return {
        strokeOpacity: 0,
        icons: [
          {
            icon: {
              path: 'M 0,-9 0,9',
              strokeColor: color,
              strokeOpacity: 0.95,
              strokeWeight: w,
              scale: 1,
            },
            offset: '9px',
            repeat: '26px',
          },
        ],
      };
    case 'short_dash':
      return {
        strokeOpacity: 0,
        icons: [
          {
            icon: {
              path: 'M 0,-2.5 0,2.5',
              strokeColor: color,
              strokeOpacity: 0.95,
              strokeWeight: w,
              scale: 1,
            },
            offset: '3px',
            repeat: '11px',
          },
        ],
      };
    case 'dotted':
      return {
        strokeOpacity: 0,
        icons: [
          {
            icon: {
              path: dotPath,
              fillColor: color,
              fillOpacity: 0.96,
              strokeOpacity: 0,
              scale: 1,
            },
            offset: '4px',
            repeat: `${Math.max(8, Math.round(w * 2.5))}px`,
          },
        ],
      };
    case 'dash_dot':
      return {
        strokeOpacity: 0,
        icons: [
          {
            icon: {
              path: 'M 0,-5.5 0,5.5',
              strokeColor: color,
              strokeOpacity: 0.95,
              strokeWeight: w,
              scale: 1,
            },
            offset: '6px',
            repeat: '26px',
          },
          {
            icon: {
              path: dotPath,
              fillColor: color,
              fillOpacity: 0.96,
              strokeOpacity: 0,
              scale: 1,
            },
            offset: '19px',
            repeat: '26px',
          },
        ],
      };
    case 'dash_dot_dot':
      return {
        strokeOpacity: 0,
        icons: [
          {
            icon: {
              path: 'M 0,-5.5 0,5.5',
              strokeColor: color,
              strokeOpacity: 0.95,
              strokeWeight: w,
              scale: 1,
            },
            offset: '6px',
            repeat: '34px',
          },
          {
            icon: {
              path: dotPath,
              fillColor: color,
              fillOpacity: 0.96,
              strokeOpacity: 0,
              scale: 1,
            },
            offset: '18px',
            repeat: '34px',
          },
          {
            icon: {
              path: dotPath,
              fillColor: color,
              fillOpacity: 0.96,
              strokeOpacity: 0,
              scale: 1,
            },
            offset: '26px',
            repeat: '34px',
          },
        ],
      };
    default:
      return { strokeOpacity: 0.92, icons: undefined };
  }
}

export interface SymbologyRampDef {
  id: string;
  label: string;
  stops: Array<[number, number, number]>;
}

export const SYMBOLOGY_RAMPS: SymbologyRampDef[] = [
  ...COLOR_RAMPS.map((r) => ({ id: r.id, label: r.label, stops: r.stops })),
  {
    id: 'greens',
    label: 'Greens (Choropleth)',
    stops: [
      [237, 248, 233],
      [186, 228, 179],
      [116, 196, 118],
      [49, 163, 84],
      [0, 109, 44],
    ],
  },
  {
    id: 'blues',
    label: 'Blues (Choropleth)',
    stops: [
      [239, 243, 255],
      [189, 215, 231],
      [107, 174, 214],
      [49, 130, 189],
      [8, 81, 156],
    ],
  },
  {
    id: 'reds',
    label: 'Reds (Choropleth)',
    stops: [
      [254, 229, 217],
      [252, 174, 145],
      [251, 106, 74],
      [222, 45, 38],
      [165, 15, 21],
    ],
  },
  {
    id: 'purples',
    label: 'Purples (Choropleth)',
    stops: [
      [242, 240, 247],
      [203, 201, 226],
      [158, 154, 200],
      [117, 107, 177],
      [84, 39, 143],
    ],
  },
  {
    id: 'categorical_vivid',
    label: 'Distinct Category Shades',
    stops: [
      [56, 189, 248],
      [34, 197, 94],
      [250, 204, 21],
      [249, 115, 22],
      [236, 72, 153],
      [168, 85, 247],
    ],
  },
];

export interface SymbologyFieldOption {
  id: string;
  label: string;
  valueType: 'number' | 'text';
  validCount: number;
  uniqueCount: number;
}

export interface SymbologyCategoryClass {
  valueKey: string;
  label: string;
  color: string;
  lineStyle?: LineDashStyle;
  waypointSymbol?: WaypointSymbol;
  markerSize?: number;
  count: number;
}

export interface SymbologyGraduatedClass {
  min: number;
  max: number;
  label: string;
  color: string;
  lineStyle?: LineDashStyle;
  waypointSymbol?: WaypointSymbol;
  markerSize?: number;
  count: number;
}

export interface LayerSymbologyRule {
  layer: SymbologyLayerTarget;
  mode: SymbologyMode;
  fieldId: string;
  rampId: string;
  invertRamp: boolean;
  graduatedMethod: GraduatedMethod;
  classCount: number;
  fillOpacity: number;
  strokeMode: PolygonStrokeMode;
  customStrokeColor: string;
  lineWidth: number;
  lineStyle?: LineDashStyle;
  markerSize?: number;
  featureColorOverrides?: Record<string, string>;
  featureLineStyles?: Record<string, LineDashStyle>;
  nullColor: string;
  categories: SymbologyCategoryClass[];
  graduatedClasses: SymbologyGraduatedClass[];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function sampleSymbologyRampHex(
  rampId: string,
  t01: number,
  invert = false
): string {
  const ramp = SYMBOLOGY_RAMPS.find((r) => r.id === rampId) ?? SYMBOLOGY_RAMPS[0];
  const stops = ramp.stops;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(t01) ? t01 : 0));
  const t = invert ? 1 - clamped : clamped;

  if (stops.length === 0) return '#22C55E';
  if (stops.length === 1) return rgbToHex(stops[0][0], stops[0][1], stops[0][2]);

  const scaled = t * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = stops[idx];
  const b = stops[idx + 1];
  return rgbToHex(
    a[0] + (b[0] - a[0]) * frac,
    a[1] + (b[1] - a[1]) * frac,
    a[2] + (b[2] - a[2]) * frac
  );
}

export function darkenHex(hex: string, factor = 0.32): string {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#1E293B';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return rgbToHex(r * (1 - factor), g * (1 - factor), b * (1 - factor));
}

export function rampGradientCss(rampId: string, invert = false): string {
  const ramp = SYMBOLOGY_RAMPS.find((r) => r.id === rampId) ?? SYMBOLOGY_RAMPS[0];
  const stops = invert ? [...ramp.stops].reverse() : ramp.stops;
  const cssStops = stops.map(([r, g, b]) => `rgb(${r}, ${g}, ${b})`);
  return `linear-gradient(90deg, ${cssStops.join(', ')})`;
}

export function readFeatureAttributeRaw(
  record: SurveyPolygon | SurveyTrack | Waypoint,
  layer: SymbologyLayerTarget,
  fieldId: string
): string | number | null {
  if (fieldId.startsWith('attr:')) {
    const key = fieldId.slice(5);
    const val = record.attributes?.[key];
    if (val === undefined || val === null || val === '') return null;
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    if (typeof val === 'boolean') return val ? 'Yes' : 'No';
    return String(val);
  }

  if (layer === 'polygon') {
    const p = record as SurveyPolygon;
    switch (fieldId) {
      case 'name':
        return p.name || null;
      case 'areaHa':
        return Number.isFinite(p.areaSqMeters) ? p.areaSqMeters / 10000 : null;
      case 'areaSqMeters':
        return Number.isFinite(p.areaSqMeters) ? p.areaSqMeters : null;
      case 'perimeterMeters':
        return Number.isFinite(p.perimeterMeters) ? p.perimeterMeters : null;
      case 'vertexCount':
        return p.vertices.length;
      case 'description':
        return p.description?.trim() || null;
      default:
        return null;
    }
  } else if (layer === 'track') {
    const t = record as SurveyTrack;
    switch (fieldId) {
      case 'name':
        return t.name || null;
      case 'distanceMeters':
        return Number.isFinite(t.distanceMeters) ? t.distanceMeters : null;
      case 'durationSeconds':
        return Number.isFinite(t.durationSeconds) ? t.durationSeconds : null;
      case 'pointCount':
        return t.points.length;
      default:
        return null;
    }
  } else {
    const w = record as Waypoint;
    switch (fieldId) {
      case 'code':
        return w.code || null;
      case 'name':
        return w.name || null;
      case 'symbol':
        return WAYPOINT_SYMBOLS.find((s) => s.id === w.symbol)?.label || w.symbol;
      case 'elevation':
        return w.elevation !== null && Number.isFinite(w.elevation) ? w.elevation : null;
      case 'temperatureC':
        return w.temperatureC !== null &&
          w.temperatureC !== undefined &&
          Number.isFinite(w.temperatureC)
          ? w.temperatureC
          : null;
      case 'accuracy':
        return w.accuracy !== null && Number.isFinite(w.accuracy) ? w.accuracy : null;
      case 'source':
        return w.source || null;
      case 'description':
        return w.description?.trim() || null;
      default:
        return null;
    }
  }
}

export function readFeatureNumericValue(
  record: SurveyPolygon | SurveyTrack | Waypoint,
  layer: SymbologyLayerTarget,
  fieldId: string
): number | null {
  const raw = readFeatureAttributeRaw(record, layer, fieldId);
  if (raw === null) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const parsed = Number(String(raw).replace(/,/g, '').trim());
  return Number.isFinite(parsed) && String(raw).trim() !== '' ? parsed : null;
}

export function getSymbologyFieldOptions(
  layer: SymbologyLayerTarget,
  polygons: SurveyPolygon[],
  tracks: SurveyTrack[],
  schemaFields: CustomAttributeField[],
  waypoints: Waypoint[] = []
): SymbologyFieldOption[] {
  const records = layer === 'polygon' ? polygons : layer === 'track' ? tracks : waypoints;
  const customFields = getMergedFieldsForLayer(layer, schemaFields, records);

  const builtInIds: Array<{ id: string; label: string; defaultType: 'number' | 'text' }> =
    layer === 'polygon'
      ? [
          { id: 'areaHa', label: 'Area (ha)', defaultType: 'number' },
          { id: 'areaSqMeters', label: 'Area (m²)', defaultType: 'number' },
          { id: 'perimeterMeters', label: 'Perimeter (m)', defaultType: 'number' },
          { id: 'vertexCount', label: 'Vertex Count', defaultType: 'number' },
          { id: 'name', label: 'Name', defaultType: 'text' },
          { id: 'description', label: 'Description', defaultType: 'text' },
        ]
      : layer === 'track'
        ? [
            { id: 'distanceMeters', label: 'Distance (m)', defaultType: 'number' },
            { id: 'durationSeconds', label: 'Duration (s)', defaultType: 'number' },
            { id: 'pointCount', label: 'Point Count', defaultType: 'number' },
            { id: 'name', label: 'Name', defaultType: 'text' },
          ]
        : [
            { id: 'elevation', label: 'MSL / Elevation (m)', defaultType: 'number' },
            { id: 'temperatureC', label: 'Temperature (°C)', defaultType: 'number' },
            { id: 'symbol', label: 'Waypoint Symbol', defaultType: 'text' },
            { id: 'source', label: 'Capture Source', defaultType: 'text' },
            { id: 'accuracy', label: 'GPS Accuracy (m)', defaultType: 'number' },
            { id: 'code', label: 'ID Code', defaultType: 'text' },
            { id: 'name', label: 'Name', defaultType: 'text' },
            { id: 'description', label: 'Field Notes', defaultType: 'text' },
          ];

  const candidates: Array<{ id: string; label: string; defaultType: 'number' | 'text' }> = [
    ...customFields.map((cf) => ({
      id: `attr:${cf.key}`,
      label: cf.label,
      defaultType: cf.type,
    })),
    ...builtInIds,
  ];

  return candidates.map((c) => {
    let validCount = 0;
    let numericCount = 0;
    const unique = new Set<string>();
    for (const rec of records) {
      const val = readFeatureAttributeRaw(rec, layer, c.id);
      if (val !== null) {
        validCount += 1;
        unique.add(String(val));
        if (readFeatureNumericValue(rec, layer, c.id) !== null) {
          numericCount += 1;
        }
      }
    }
    const isNumeric =
      c.defaultType === 'number' || (validCount > 0 && numericCount === validCount);
    return {
      id: c.id,
      label: c.label,
      valueType: isNumeric ? 'number' : 'text',
      validCount,
      uniqueCount: unique.size,
    };
  });
}

function formatCategoryValueLabel(val: string | number): string {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '—';
    return Math.abs(val) >= 100
      ? val.toLocaleString(undefined, { maximumFractionDigits: 1 })
      : Number.isInteger(val)
        ? String(val)
        : val.toFixed(2);
  }
  return val;
}

export function buildCategoryClasses(
  layer: SymbologyLayerTarget,
  fieldId: string,
  rampId: string,
  invertRamp: boolean,
  polygons: SurveyPolygon[],
  tracks: SurveyTrack[],
  waypoints: Waypoint[] = []
): SymbologyCategoryClass[] {
  const records = layer === 'polygon' ? polygons : layer === 'track' ? tracks : waypoints;
  const counts = new Map<string, { label: string; numericVal: number | null; count: number }>();

  for (const rec of records) {
    const raw = readFeatureAttributeRaw(rec, layer, fieldId);
    if (raw === null) continue;
    const key = String(raw);
    const existing = counts.get(key);
    const num = typeof raw === 'number' ? raw : Number(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, {
        label: formatCategoryValueLabel(raw),
        numericVal: Number.isFinite(num) ? num : null,
        count: 1,
      });
    }
  }

  const entries = Array.from(counts.entries()).sort((a, b) => {
    const na = a[1].numericVal;
    const nb = b[1].numericVal;
    if (na !== null && nb !== null) return na - nb;
    return a[1].label.localeCompare(b[1].label, undefined, { numeric: true });
  });

  const capped = entries.slice(0, 32);
  const n = capped.length;
  return capped.map(([valueKey, meta], idx) => {
    const t = n <= 1 ? 0.5 : idx / (n - 1);
    return {
      valueKey,
      label: meta.label,
      color: sampleSymbologyRampHex(rampId, t, invertRamp),
      count: meta.count,
    };
  });
}

function jenksBreaks(sortedValues: number[], k: number): number[] {
  const n = sortedValues.length;
  if (n === 0) return [];
  if (k <= 1 || n <= 1) return [sortedValues[0], sortedValues[n - 1]];
  const actualK = Math.min(k, n);

  // Downsample if huge to keep DP responsive in UI
  let data = sortedValues;
  if (n > 250) {
    data = [];
    for (let i = 0; i < 250; i++) {
      data.push(sortedValues[Math.floor((i * (n - 1)) / 249)]);
    }
  }

  const m = data.length;
  const mat1: number[][] = Array.from({ length: m + 1 }, () => Array(actualK + 1).fill(0));
  const mat2: number[][] = Array.from({ length: m + 1 }, () =>
    Array(actualK + 1).fill(Infinity)
  );

  for (let i = 1; i <= actualK; i++) {
    mat1[1][i] = 1;
    mat2[1][i] = 0;
    for (let j = 2; j <= m; j++) {
      mat2[j][i] = Infinity;
    }
  }

  for (let l = 2; l <= m; l++) {
    let s1 = 0;
    let s2 = 0;
    let w = 0;
    for (let mIdx = 1; mIdx <= l; mIdx++) {
      const lowerClassLimit = l - mIdx + 1;
      const val = data[lowerClassLimit - 1];
      s2 += val * val;
      s1 += val;
      w += 1;
      const variance = s2 - (s1 * s1) / w;
      const i4 = lowerClassLimit - 1;
      if (i4 !== 0) {
        for (let j = 2; j <= actualK; j++) {
          if (mat2[l][j] >= variance + mat2[i4][j - 1]) {
            mat1[l][j] = lowerClassLimit;
            mat2[l][j] = variance + mat2[i4][j - 1];
          }
        }
      }
    }
    mat1[l][1] = 1;
    mat2[l][1] = s2 - (s1 * s1) / w;
  }

  const breaks = Array<number>(actualK + 1).fill(0);
  breaks[actualK] = data[m - 1];
  breaks[0] = data[0];
  let kCursor = m;
  for (let countNum = actualK; countNum >= 2; countNum--) {
    const id = mat1[kCursor][countNum] - 1;
    breaks[countNum - 1] = data[Math.max(0, id - 1)];
    kCursor = Math.max(1, mat1[kCursor][countNum] - 1);
  }
  return breaks;
}

function niceNumber(val: number): number {
  if (!Number.isFinite(val) || val === 0) return 0;
  const exp = Math.floor(Math.log10(Math.abs(val)));
  const f = Math.abs(val) / Math.pow(10, exp);
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return Math.sign(val) * nf * Math.pow(10, exp);
}

function formatBreakNumber(v: number, span: number): string {
  if (!Number.isFinite(v)) return '0';
  if (span >= 1000) return Math.round(v).toLocaleString();
  if (span >= 20) return v.toFixed(1);
  if (span >= 1) return v.toFixed(2);
  return v.toFixed(3);
}

export function buildGraduatedClasses(
  layer: SymbologyLayerTarget,
  fieldId: string,
  method: GraduatedMethod,
  classCount: number,
  rampId: string,
  invertRamp: boolean,
  polygons: SurveyPolygon[],
  tracks: SurveyTrack[],
  waypoints: Waypoint[] = []
): SymbologyGraduatedClass[] {
  const records = layer === 'polygon' ? polygons : layer === 'track' ? tracks : waypoints;
  const nums: number[] = [];
  for (const rec of records) {
    const v = readFeatureNumericValue(rec, layer, fieldId);
    if (v !== null) nums.push(v);
  }

  if (nums.length === 0) return [];
  const sorted = [...nums].sort((a, b) => a - b);
  const minVal = sorted[0];
  const maxVal = sorted[sorted.length - 1];
  const span = maxVal - minVal;

  if (span <= 1e-12) {
    const lbl = formatBreakNumber(minVal, 1);
    return [
      {
        min: minVal,
        max: maxVal,
        label: `${lbl}`,
        color: sampleSymbologyRampHex(rampId, 0.5, invertRamp),
        count: sorted.length,
      },
    ];
  }

  const k = Math.max(2, Math.min(8, classCount));
  let edges: number[] = [];

  if (method === 'equal_interval') {
    const step = span / k;
    edges = Array.from({ length: k + 1 }, (_, i) =>
      i === k ? maxVal : minVal + step * i
    );
  } else if (method === 'quantile') {
    edges = [minVal];
    for (let i = 1; i < k; i++) {
      const idx = Math.min(sorted.length - 1, Math.floor((i * sorted.length) / k));
      edges.push(sorted[idx]);
    }
    edges.push(maxVal);
  } else if (method === 'pretty') {
    const roughStep = span / k;
    const step = Math.max(1e-6, niceNumber(roughStep));
    const start = Math.floor(minVal / step) * step;
    edges = [minVal];
    for (let i = 1; i < k; i++) {
      const candidate = start + step * i;
      if (candidate > minVal && candidate < maxVal) {
        edges.push(candidate);
      }
    }
    edges.push(maxVal);
  } else {
    // Jenks Natural Breaks
    edges = jenksBreaks(sorted, k);
  }

  // Ensure strictly non-decreasing bounds & clean duplicate inner edges if any
  const classes: SymbologyGraduatedClass[] = [];
  const numClasses = Math.max(1, edges.length - 1);
  for (let i = 0; i < numClasses; i++) {
    const lo = edges[i];
    const hi = edges[i + 1];
    const isLast = i === numClasses - 1;
    let count = 0;
    for (const v of sorted) {
      if (isLast ? v >= lo && v <= hi : v >= lo && v < hi) {
        count += 1;
      }
    }
    const t = numClasses <= 1 ? 0.5 : i / (numClasses - 1);
    classes.push({
      min: lo,
      max: hi,
      label: `${formatBreakNumber(lo, span)} – ${formatBreakNumber(hi, span)}`,
      color: sampleSymbologyRampHex(rampId, t, invertRamp),
      count,
    });
  }
  return classes;
}

export function createDefaultSymbologyRule(
  layer: SymbologyLayerTarget,
  mode: SymbologyMode = 'single'
): LayerSymbologyRule {
  return {
    layer,
    mode,
    fieldId:
      layer === 'polygon'
        ? 'areaHa'
        : layer === 'track'
          ? 'distanceMeters'
          : mode === 'graduated'
            ? 'elevation'
            : 'symbol',
    rampId:
      layer === 'polygon'
        ? 'greens'
        : layer === 'waypoint'
          ? mode === 'graduated'
            ? 'thermal'
            : 'categorical_vivid'
          : 'spectral',
    invertRamp: false,
    graduatedMethod: 'jenks',
    classCount: 5,
    fillOpacity: 0.45,
    strokeMode: layer === 'polygon' ? 'auto_dark' : 'keep',
    customStrokeColor:
      layer === 'polygon' ? '#1E293B' : layer === 'track' ? '#F97316' : '#EF4444',
    lineWidth: 4,
    lineStyle: 'solid',
    markerSize: 26,
    nullColor: '#64748B',
    categories: [],
    graduatedClasses: [],
  };
}

export function resolvePolygonColorFromRule(
  poly: SurveyPolygon,
  rule: LayerSymbologyRule | null | undefined
): { fillColor: string; strokeColor: string; fillOpacity: number } {
  if (!rule || rule.mode === 'single') {
    return {
      fillColor: poly.fillColor || '#22C55E',
      strokeColor: poly.strokeColor || '#FACC15',
      fillOpacity: poly.fillOpacity ?? 0.25,
    };
  }

  let fillColor = rule.nullColor || '#64748B';

  if (rule.mode === 'categorized') {
    const raw = readFeatureAttributeRaw(poly, 'polygon', rule.fieldId);
    if (raw !== null) {
      const key = String(raw);
      const match = rule.categories.find((c) => c.valueKey === key);
      if (match) fillColor = match.color;
    }
  } else if (rule.mode === 'graduated') {
    const val = readFeatureNumericValue(poly, 'polygon', rule.fieldId);
    if (val !== null && rule.graduatedClasses.length > 0) {
      const classes = rule.graduatedClasses;
      for (let i = 0; i < classes.length; i++) {
        const cls = classes[i];
        const isLast = i === classes.length - 1;
        if (isLast ? val >= cls.min && val <= cls.max : val >= cls.min && val < cls.max) {
          fillColor = cls.color;
          break;
        }
      }
      // Fallback if value slightly outside rounded min/max
      if (val < classes[0].min) fillColor = classes[0].color;
      else if (val > classes[classes.length - 1].max) {
        fillColor = classes[classes.length - 1].color;
      }
    }
  }

  const strokeColor =
    rule.strokeMode === 'keep'
      ? poly.strokeColor || '#FACC15'
      : rule.strokeMode === 'custom'
        ? rule.customStrokeColor || '#1E293B'
        : darkenHex(fillColor, 0.35);

  return {
    fillColor,
    strokeColor,
    fillOpacity: rule.fillOpacity,
  };
}

export function resolveTrackStyleFromRule(
  track: SurveyTrack,
  rule: LayerSymbologyRule | null | undefined
): { color: string; lineStyle: LineDashStyle; lineWidth: number } {
  const perFeatureLineStyle = rule?.featureLineStyles?.[track.id];
  const baseLineStyle: LineDashStyle =
    perFeatureLineStyle ?? rule?.lineStyle ?? track.lineStyle ?? 'solid';
  const lineWidth = rule?.lineWidth ?? 3.5;

  if (!rule || rule.mode === 'single') {
    const singleColor =
      rule && rule.strokeMode === 'custom'
        ? rule.customStrokeColor || track.color || '#F97316'
        : track.color || '#F97316';
    return {
      color: singleColor,
      lineStyle: perFeatureLineStyle ?? track.lineStyle ?? baseLineStyle,
      lineWidth,
    };
  }

  if (rule.mode === 'categorized') {
    const raw = readFeatureAttributeRaw(track, 'track', rule.fieldId);
    if (raw !== null) {
      const key = String(raw);
      const match = rule.categories.find((c) => c.valueKey === key);
      if (match) {
        return {
          color: match.color,
          lineStyle: match.lineStyle ?? baseLineStyle,
          lineWidth,
        };
      }
    }
  } else if (rule.mode === 'graduated') {
    const val = readFeatureNumericValue(track, 'track', rule.fieldId);
    if (val !== null && rule.graduatedClasses.length > 0) {
      const classes = rule.graduatedClasses;
      for (let i = 0; i < classes.length; i++) {
        const cls = classes[i];
        const isLast = i === classes.length - 1;
        if (isLast ? val >= cls.min && val <= cls.max : val >= cls.min && val < cls.max) {
          return {
            color: cls.color,
            lineStyle: cls.lineStyle ?? baseLineStyle,
            lineWidth,
          };
        }
      }
      if (val < classes[0].min) {
        return {
          color: classes[0].color,
          lineStyle: classes[0].lineStyle ?? baseLineStyle,
          lineWidth,
        };
      }
      if (val > classes[classes.length - 1].max) {
        const lastCls = classes[classes.length - 1];
        return {
          color: lastCls.color,
          lineStyle: lastCls.lineStyle ?? baseLineStyle,
          lineWidth,
        };
      }
    }
  }

  return {
    color: rule.nullColor || '#64748B',
    lineStyle: baseLineStyle,
    lineWidth,
  };
}

export function resolveTrackColorFromRule(
  track: SurveyTrack,
  rule: LayerSymbologyRule | null | undefined
): string {
  return resolveTrackStyleFromRule(track, rule).color;
}

export function resolveWaypointStyleFromRule(
  waypoint: Waypoint,
  rule: LayerSymbologyRule | null | undefined
): { color: string; symbol: WaypointSymbol; markerSize: number } {
  const baseSize = Math.max(18, Math.min(38, rule?.markerSize ?? 26));
  const featureColor = rule?.featureColorOverrides?.[waypoint.id];

  if (!rule || rule.mode === 'single') {
    const singleColor =
      featureColor ??
      (rule && rule.strokeMode === 'custom'
        ? rule.customStrokeColor || '#EF4444'
        : '#EF4444');
    return {
      color: singleColor,
      symbol: waypoint.symbol,
      markerSize: baseSize,
    };
  }

  if (rule.mode === 'categorized') {
    const raw = readFeatureAttributeRaw(waypoint, 'waypoint', rule.fieldId);
    if (raw !== null) {
      const key = String(raw);
      const match = rule.categories.find((c) => c.valueKey === key);
      if (match) {
        return {
          color: match.color,
          symbol: match.waypointSymbol ?? waypoint.symbol,
          markerSize: match.markerSize ?? baseSize,
        };
      }
    }
  } else if (rule.mode === 'graduated') {
    const val = readFeatureNumericValue(waypoint, 'waypoint', rule.fieldId);
    if (val !== null && rule.graduatedClasses.length > 0) {
      const classes = rule.graduatedClasses;
      for (let i = 0; i < classes.length; i++) {
        const cls = classes[i];
        const isLast = i === classes.length - 1;
        if (isLast ? val >= cls.min && val <= cls.max : val >= cls.min && val < cls.max) {
          return {
            color: cls.color,
            symbol: cls.waypointSymbol ?? waypoint.symbol,
            markerSize: cls.markerSize ?? baseSize,
          };
        }
      }
      if (val < classes[0].min) {
        return {
          color: classes[0].color,
          symbol: classes[0].waypointSymbol ?? waypoint.symbol,
          markerSize: classes[0].markerSize ?? baseSize,
        };
      }
      if (val > classes[classes.length - 1].max) {
        const lastCls = classes[classes.length - 1];
        return {
          color: lastCls.color,
          symbol: lastCls.waypointSymbol ?? waypoint.symbol,
          markerSize: lastCls.markerSize ?? baseSize,
        };
      }
    }
  }

  return {
    color: featureColor ?? rule.nullColor ?? '#64748B',
    symbol: waypoint.symbol,
    markerSize: baseSize,
  };
}

export function applySymbologyToPolygons(
  polygons: SurveyPolygon[],
  rule: LayerSymbologyRule | null | undefined
): SurveyPolygon[] {
  if (!rule || rule.mode === 'single') return polygons;
  return polygons.map((p) => {
    const style = resolvePolygonColorFromRule(p, rule);
    return {
      ...p,
      fillColor: style.fillColor,
      strokeColor: style.strokeColor,
      fillOpacity: style.fillOpacity,
    };
  });
}

export function applySymbologyToTracks(
  tracks: SurveyTrack[],
  rule: LayerSymbologyRule | null | undefined
): SurveyTrack[] {
  if (!rule) return tracks;
  return tracks.map((t) => {
    const style = resolveTrackStyleFromRule(t, rule);
    return {
      ...t,
      color: style.color,
      lineStyle: style.lineStyle,
    };
  });
}
