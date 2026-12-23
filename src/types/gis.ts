export type FeatureAttributeValue = string | number | boolean | null;
export type SurveyAttributesMap = Record<string, FeatureAttributeValue>;

export type AttributeFieldType = 'text' | 'number';

export interface CustomAttributeField {
  key: string;
  label: string;
  type: AttributeFieldType;
}

export type SpatialLayerTarget = 'waypoint' | 'track' | 'polygon';

export type SpatialInterpolationMethod = 'idw' | 'kriging' | 'kde' | 'nearest';
export type VariogramModelType = 'spherical' | 'exponential' | 'gaussian';
export type ColorRampId = 'viridis' | 'terrain' | 'thermal' | 'spectral' | 'ocean';
export type SpatialClipMode =
  | 'none'
  | 'single'
  | 'all_polygons'
  | 'selected_polygons'
  | 'convex_hull';

export type ContourIntervalMode = 'step' | 'count';
export type ContourStyleMode = 'standard' | 'topo';

export interface SpatialContourLine {
  level: number;
  label?: string;
  isIndex?: boolean;
  points: PolygonVertex[];
}

export interface SpatialAnalysisStats {
  sampleCount: number;
  minSample: number;
  maxSample: number;
  meanSample: number;
  minPredicted: number;
  maxPredicted: number;
  meanPredicted: number;
  rmse: number | null;
  mae: number | null;
  r2: number | null;
  variogram?: {
    model: VariogramModelType;
    nugget: number;
    sill: number;
    rangeMeters: number;
    empiricalLags: Array<{ distMeters: number; semivariance: number; pairs: number }>;
  };
}

export interface SpatialRasterOverlay {
  id: string;
  title: string;
  method: SpatialInterpolationMethod;
  fieldLabel: string;
  unitLabel: string;
  showUncertainty: boolean;
  bounds: ImageOverlayBounds;
  imageUrl: string;
  opacity: number;
  visible: boolean;
  showRaster?: boolean;
  colorRamp: ColorRampId;
  reverseColorRamp?: boolean;
  minValue: number;
  maxValue: number;
  cellSizeMeters: number;
  cols: number;
  rows: number;
  gridValues: number[]; // row-major top-to-bottom, NaN for nodata
  contours: SpatialContourLine[];
  showContours: boolean;
  showContourLabels?: boolean;
  contourStyle?: ContourStyleMode;
  contourMode?: ContourIntervalMode;
  contourIntervalStep?: number;
  contourBaseValue?: number;
  contourIntervalsCount?: number;
  contourLevels?: number[];
  maskRings?: PolygonVertex[][];
  maskSummary?: string;
  stats: SpatialAnalysisStats;
  createdAtMs: number;
}

export type WaypointSymbol =
  | 'survey_point'
  | 'school'
  | 'river'
  | 'mountain'
  | 'bridge'
  | 'village'
  | 'observation_point'
  | 'sampling_point';

export interface Waypoint {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  description: string;
  symbol: WaypointSymbol;
  latitude: number;
  longitude: number;
  elevation: number | null;
  temperatureC?: number | null;
  accuracy: number | null;
  source: 'gps' | 'map_click' | 'manual';
  attributes?: SurveyAttributesMap;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PolygonVertex {
  lat: number;
  lng: number;
}

export interface SurveyPolygon {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  strokeColor: string;
  fillColor: string;
  fillOpacity: number;
  vertices: PolygonVertex[];
  areaSqMeters: number;
  perimeterMeters: number;
  attributes?: SurveyAttributesMap;
  visible?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface TrackPoint {
  lat: number;
  lng: number;
  ele: number | null;
  timestamp: number;
  speed: number | null;
}

export type LineDashStyle =
  | 'solid'
  | 'dashed'
  | 'long_dash'
  | 'short_dash'
  | 'dotted'
  | 'dash_dot'
  | 'dash_dot_dot';

export interface SurveyTrack {
  id: string;
  ownerId: string;
  name: string;
  color: string;
  lineStyle?: LineDashStyle;
  points: TrackPoint[];
  distanceMeters: number;
  durationSeconds: number;
  startedAt: number;
  endedAt: number;
  attributes?: SurveyAttributesMap;
  visible?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export type MapLayerId = 'street' | 'satellite' | 'terrain' | 'topo';
export type LiveMapBlendLayer = MapLayerId | 'none';

export interface MapLayerVisibility {
  gpsMarker: boolean;
  waypoints: boolean;
  waypointLabels: boolean;
  polygons: boolean;
  tracks: boolean;
  drawings: boolean;
  imageOverlays: boolean;
  spatialOverlay: boolean;
  liveRoads: boolean;
  liveLocations: boolean;
  livePoiInfo: boolean;
}

export const DEFAULT_MAP_LAYER_VISIBILITY: MapLayerVisibility = {
  gpsMarker: true,
  waypoints: true,
  waypointLabels: true,
  polygons: true,
  tracks: true,
  drawings: true,
  imageOverlays: true,
  spatialOverlay: true,
  liveRoads: false,
  liveLocations: false,
  livePoiInfo: false,
};

export type MapInteractionMode =
  | 'navigate'
  | 'add_waypoint'
  | 'trace_route'
  | 'draw_line'
  | 'edit_line'
  | 'draw_polygon'
  | 'edit_polygon'
  | 'cut_polygon'
  | 'join_polygons'
  | 'draw'
  | 'pick_georef_map'
  | 'pick_nav_from'
  | 'pick_nav_to';

export type LineFeatureCategory =
  | 'road'
  | 'river'
  | 'stream'
  | 'trail'
  | 'pipeline'
  | 'boundary'
  | 'custom';

export interface LineFeaturePreset {
  id: LineFeatureCategory;
  label: string;
  shortLabel: string;
  defaultColor: string;
  defaultStyle: LineDashStyle;
  allowRoadSnap: boolean;
}

export const LINE_FEATURE_PRESETS: LineFeaturePreset[] = [
  {
    id: 'road',
    label: 'Road / Highway',
    shortLabel: 'Road',
    defaultColor: '#F97316',
    defaultStyle: 'solid',
    allowRoadSnap: true,
  },
  {
    id: 'river',
    label: 'River',
    shortLabel: 'River',
    defaultColor: '#38BDF8',
    defaultStyle: 'solid',
    allowRoadSnap: false,
  },
  {
    id: 'stream',
    label: 'Stream / Canal',
    shortLabel: 'Canal',
    defaultColor: '#06B6D4',
    defaultStyle: 'dashed',
    allowRoadSnap: false,
  },
  {
    id: 'trail',
    label: 'Trail / Footpath',
    shortLabel: 'Trail',
    defaultColor: '#A855F7',
    defaultStyle: 'short_dash',
    allowRoadSnap: false,
  },
  {
    id: 'pipeline',
    label: 'Pipeline / Utility',
    shortLabel: 'Pipe',
    defaultColor: '#EF4444',
    defaultStyle: 'dash_dot',
    allowRoadSnap: false,
  },
  {
    id: 'boundary',
    label: 'Boundary Line',
    shortLabel: 'Bound',
    defaultColor: '#FACC15',
    defaultStyle: 'long_dash',
    allowRoadSnap: false,
  },
  {
    id: 'custom',
    label: 'Custom Line',
    shortLabel: 'Custom',
    defaultColor: '#22C55E',
    defaultStyle: 'solid',
    allowRoadSnap: false,
  },
];

export type MapDrawTool = 'freehand' | 'line' | 'arrow' | 'rectangle' | 'circle' | 'polygon';

export interface MapDrawingStroke {
  id: string;
  tool: MapDrawTool;
  color: string;
  weight: number;
  fillOpacity: number;
  points: PolygonVertex[];
  closed: boolean;
  createdAtMs: number;
}

export interface GeorefGcp {
  id: string;
  label: string;
  imageX: number; // normalized 0..1 left-to-right
  imageY: number; // normalized 0..1 top-to-bottom
  lat: number | null;
  lng: number | null;
}

export interface ImageOverlayBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface RasterClipMask {
  polygonId?: string;
  polygonName: string;
  vertices: PolygonVertex[];
  cropToPolygon: boolean;
}

export interface GeoImageOverlay {
  id: string;
  name: string;
  fileName: string;
  width: number;
  height: number;
  bounds: ImageOverlayBounds;
  corners: [PolygonVertex, PolygonVertex, PolygonVertex, PolygonVertex]; // TL, TR, BR, BL
  rotationDeg: number;
  opacity: number;
  visible: boolean;
  method: 'bounds' | 'gcp' | 'worldfile';
  gcps: GeorefGcp[];
  rmsErrorMeters: number | null;
  clipMask?: RasterClipMask | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface RenderedImageOverlay extends GeoImageOverlay {
  imageUrl: string;
  sourceUrl: string;
}

export type CoordFormat = 'DD' | 'DMS' | 'UTM';

export type GpsStatus = 'acquiring' | 'active' | 'denied' | 'unavailable' | 'manual';

export interface GpsTelemetry {
  latitude: number | null;
  longitude: number | null;
  altitude: number | null;
  accuracy: number | null;
  altitudeAccuracy: number | null;
  speed: number | null; // m/s
  heading: number | null; // degrees 0-360
  compassHeading: number | null; // device orientation degrees 0-360
  satellitesAvailable: boolean;
  satelliteCount: number | null; // only populated if real hardware API provides it; otherwise null
  timestamp: number | null;
  status: GpsStatus;
  errorMessage: string | null;
}

export interface WaypointSymbolMeta {
  id: WaypointSymbol;
  label: string;
  shortCode: string;
}

export const WAYPOINT_SYMBOLS: WaypointSymbolMeta[] = [
  { id: 'survey_point', label: 'Survey Point', shortCode: 'SRV' },
  { id: 'school', label: 'School', shortCode: 'SCH' },
  { id: 'river', label: 'River', shortCode: 'RIV' },
  { id: 'mountain', label: 'Mountain', shortCode: 'MTN' },
  { id: 'bridge', label: 'Bridge', shortCode: 'BRG' },
  { id: 'village', label: 'Village', shortCode: 'VLG' },
  { id: 'observation_point', label: 'Observation Point', shortCode: 'OBS' },
  { id: 'sampling_point', label: 'Sampling Point', shortCode: 'SMP' },
];
