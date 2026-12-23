import type { SurveyPolygon, Waypoint, WaypointSymbol } from '../types/gis';
import { formatAreaMetrics, formatCompactArea, geodesicDistanceMeters } from './gisMath';
import { pointInRing } from './spatialAnalysis';

export type LandCoverCategoryId =
  | 'built_up'
  | 'vacant_open'
  | 'agricultural'
  | 'forest_trees'
  | 'water'
  | 'roads'
  | 'other';

export type DetectedFeatureCategory =
  | 'house'
  | 'building'
  | 'tree'
  | 'vacant'
  | 'agricultural'
  | 'forest'
  | 'water';

export type TrainingSampleCategory = DetectedFeatureCategory | 'road';

export type SatelliteImagerySourceId =
  | 'auto'
  | 'google_sat'
  | 'esri_clarity'
  | 'bing_aerial'
  | 'esri'
  | 'eox_s2';

export type ConcreteImagerySourceId = Exclude<SatelliteImagerySourceId, 'auto'> | 'wayback';

export const SATELLITE_IMAGERY_SOURCE_OPTIONS: Array<{
  id: SatelliteImagerySourceId;
  label: string;
  shortLabel: string;
  hint: string;
}> = [
  {
    id: 'auto',
    label: 'Auto (Clearer Source)',
    shortLabel: 'Auto Clear',
    hint: 'Automatically checks clarity & switches if default aerial view is blurry/cloudy',
  },
  {
    id: 'esri_clarity',
    label: 'Esri Clarity (Cloudless)',
    shortLabel: 'Esri Clarity',
    hint: 'Sharper cloud-free archive where default aerial view is hazy',
  },
  {
    id: 'bing_aerial',
    label: 'Bing Aerial Imagery',
    shortLabel: 'Bing Aerial',
    hint: 'Independent aerial/Maxar capture for shadowed or missing tiles',
  },
  {
    id: 'esri',
    label: 'Esri World Imagery',
    shortLabel: 'Esri World',
    hint: 'Standard Esri global aerial/satellite mosaic',
  },
  {
    id: 'eox_s2',
    label: 'Sentinel-2 Cloudless',
    shortLabel: 'Sentinel-2',
    hint: 'Copernicus 10m cloudless multispectral mosaic for cloudy zones',
  },
  // end satellite source options
];

const SOURCE_LABELS: Record<ConcreteImagerySourceId, string> = {
  esri: 'Esri World Imagery',
  esri_clarity: 'Esri Clarity (Cloudless)',
  google_sat: 'Esri Clarity (Cloudless)',
  bing_aerial: 'Bing Aerial Imagery',
  eox_s2: 'Sentinel-2 Cloudless (Multispectral)',
  wayback: 'Esri Historical Wayback',
};

export interface LandTrainingSample {
  id: string;
  polygonId: string;
  polygonName: string;
  category: TrainingSampleCategory;
  label: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  lat: number;
  lng: number;
  patchDataUrl: string;
  avgHex: string;
  createdAtMs: number;
}

export interface DetectedPolygonFeature {
  id: string;
  category: DetectedFeatureCategory;
  label: string;
  xPct: number;
  yPct: number;
  lat: number;
  lng: number;
}

export interface LandCoverBreakdownItem {
  category: LandCoverCategoryId;
  label: string;
  percentage: number;
  areaSqMeters: number;
  areaHectares: number;
  areaAcres: number;
  description: string;
}

export interface PolygonFeatureCounts {
  houses: number;
  otherBuildings: number;
  totalStructures: number;
  trees: number;
  agriculturalPlots: number;
  vacantSpaces: number;
  forestPatches: number;
  waterBodies: number;
  roadsOrPaths: number;
}

export interface OsmPolygonSummary {
  available: boolean;
  note?: string;
  buildings: number;
  trees: number;
  forestWoodPolygons: number;
  agriculturalPolygons: number;
  vacantOpenPolygons: number;
  waterFeatures: number;
  roads: number;
}

export interface PolygonLandAnalysisResult {
  polygonId: string;
  polygonName: string;
  areaSqMeters: number;
  perimeterMeters: number;
  analyzedAtMs: number;
  imagerySourceLabel: string;
  imageryQuality: 'high' | 'medium' | 'low';
  clarityScore?: number;
  confidenceNote: string;
  summary: string;
  counts: PolygonFeatureCounts;
  landCover: LandCoverBreakdownItem[];
  detectedFeatures: DetectedPolygonFeature[];
  osmSummary: OsmPolygonSummary;
  surveyWaypointsInsideCount: number;
  trainingSamplesUsedCount: number;
  previewImageDataUrl: string;
  polygonSvgPoints: Array<{ xPct: number; yPct: number }>;
  metersPerPixel: number;
  zoomUsed: number;
}

export interface StitchedPolygonSatelliteCrop {
  previewImageDataUrl: string;
  maskedAnalysisBase64: string;
  polygonSvgPoints: Array<{ xPct: number; yPct: number }>;
  minNx: number;
  maxNx: number;
  minNy: number;
  maxNy: number;
  metersPerPixel: number;
  zoomUsed: number;
  tilesLoaded: number;
  tilesFailed: number;
  sourceId: ConcreteImagerySourceId;
  sourceLabel: string;
  clarityScore: number;
  imageryQuality: 'high' | 'medium' | 'low';
  spectralResolutionNote: string;
  autoSwitchedFrom: string | null;
}

export function lngToNx(lng: number): number {
  return (lng + 180) / 360;
}

export function latToNy(lat: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

export function nxToLng(nx: number): number {
  return nx * 360 - 180;
}

export function nyToLat(ny: number): number {
  const clamped = Math.max(0.0001, Math.min(0.9999, ny));
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * clamped))) * 180) / Math.PI;
}

export function countSurveyWaypointsInsidePolygon(
  polygon: SurveyPolygon,
  waypoints: Waypoint[]
): Waypoint[] {
  if (polygon.vertices.length < 3) return [];
  return waypoints.filter((w) => pointInRing(w.latitude, w.longitude, polygon.vertices));
}

function loadTileImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function createPolygonMaskData(
  size: number,
  polygonSvgPoints: Array<{ xPct: number; yPct: number }>
): Uint8Array {
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = size;
  maskCanvas.height = size;
  const ctx = maskCanvas.getContext('2d');
  const out = new Uint8Array(size * size);
  if (!ctx || polygonSvgPoints.length < 3) return out;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);
  ctx.beginPath();
  polygonSvgPoints.forEach((pt, idx) => {
    const px = (pt.xPct / 100) * size;
    const py = (pt.yPct / 100) * size;
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  const rgba = ctx.getImageData(0, 0, size, size).data;
  for (let i = 0; i < out.length; i++) {
    out[i] = rgba[i * 4] > 127 ? 1 : 0;
  }
  return out;
}

interface ClarityMetrics {
  clarityScore: number;
  imageryQuality: 'high' | 'medium' | 'low';
  spectralResolutionNote: string;
}

function measureCanvasClarityAndSpectralScore(
  previewCanvas: HTMLCanvasElement,
  polygonSvgPoints: Array<{ xPct: number; yPct: number }>,
  tilesLoaded: number,
  tilesFailed: number,
  sourceId: ConcreteImagerySourceId
): ClarityMetrics {
  const sampleSize = 192;
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = sampleSize;
  sampleCanvas.height = sampleSize;
  const sCtx = sampleCanvas.getContext('2d');
  if (!sCtx) {
    return {
      clarityScore: 55,
      imageryQuality: 'medium',
      spectralResolutionNote: 'Standard clarity estimate',
    };
  }
  sCtx.drawImage(previewCanvas, 0, 0, sampleSize, sampleSize);

  const rgba = sCtx.getImageData(0, 0, sampleSize, sampleSize).data;
  const mask = createPolygonMaskData(sampleSize, polygonSvgPoints);

  const lums: number[] = [];
  let edgeSum = 0;
  let chromaSum = 0;
  let flatCount = 0;
  let cloudCount = 0;
  let insideCount = 0;

  for (let y = 1; y < sampleSize - 1; y++) {
    for (let x = 1; x < sampleSize - 1; x++) {
      const idx = y * sampleSize + x;
      if (!mask[idx]) continue;

      const p = idx * 4;
      const r = rgba[p];
      const g = rgba[p + 1];
      const b = rgba[p + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);

      const pL = (idx - 1) * 4;
      const pR = (idx + 1) * 4;
      const pU = (idx - sampleSize) * 4;
      const pD = (idx + sampleSize) * 4;

      const lumL = 0.299 * rgba[pL] + 0.587 * rgba[pL + 1] + 0.114 * rgba[pL + 2];
      const lumR = 0.299 * rgba[pR] + 0.587 * rgba[pR + 1] + 0.114 * rgba[pR + 2];
      const lumU = 0.299 * rgba[pU] + 0.587 * rgba[pU + 1] + 0.114 * rgba[pU + 2];
      const lumD = 0.299 * rgba[pD] + 0.587 * rgba[pD + 1] + 0.114 * rgba[pD + 2];

      const grad = (Math.abs(lumR - lumL) + Math.abs(lumD - lumU)) * 0.5;
      edgeSum += grad;
      chromaSum += chroma;
      lums.push(lum);
      insideCount += 1;

      // Placeholder tile or uniform smear check
      if (grad < 1.15 && Math.abs(r - g) < 5 && Math.abs(g - b) < 5) {
        flatCount += 1;
      }
      // Bright desaturated cloud/haze glare check
      if (lum > 226 && chroma < 18) {
        cloudCount += 1;
      }
    }
  }

  if (insideCount === 0) {
    return {
      clarityScore: 50,
      imageryQuality: 'medium',
      spectralResolutionNote: 'Polygon interior too small for clarity check',
    };
  }

  lums.sort((a, b) => a - b);
  const p5 = lums[Math.floor(lums.length * 0.05)] ?? 0;
  const p95 = lums[Math.min(lums.length - 1, Math.floor(lums.length * 0.95))] ?? 0;
  const dynamicRange = p95 - p5;
  const meanEdge = edgeSum / insideCount;
  const meanChroma = chromaSum / insideCount;
  const flatRatio = flatCount / insideCount;
  const cloudRatio = cloudCount / insideCount;
  const tileRatio = tilesLoaded / Math.max(1, tilesLoaded + tilesFailed);

  // Compute balanced 0-100 clarity + spectral score
  const edgePts = Math.min(44, (meanEdge / 22) * 44);
  const rangePts = Math.min(26, (dynamicRange / 120) * 26);
  const chromaPts = Math.min(20, (meanChroma / 38) * 20);
  const tilePts = tileRatio * 10;

  let penalty = 0;
  if (flatRatio > 0.35) penalty += Math.min(42, (flatRatio - 0.35) * 90);
  if (cloudRatio > 0.25) penalty += Math.min(35, (cloudRatio - 0.25) * 75);
  if (sourceId === 'eox_s2') penalty += 8; // 10m Sentinel-2 has coarser spatial resolution than sub-meter aerial

  const clarityScore = Math.max(
    0,
    Math.min(100, Math.round(edgePts + rangePts + chromaPts + tilePts - penalty))
  );
  const imageryQuality: 'high' | 'medium' | 'low' =
    clarityScore >= 62 ? 'high' : clarityScore >= 38 ? 'medium' : 'low';

  const issues: string[] = [];
  if (cloudRatio > 0.3) issues.push('cloud/glare cover');
  if (flatRatio > 0.4) issues.push('flat/missing aerial tiles');
  if (meanEdge < 6.5) issues.push('soft/low sharpness');
  if (dynamicRange < 40) issues.push('low spectral contrast');

  const spectralResolutionNote =
    issues.length === 0
      ? `Sharp detail (Acuity ${meanEdge.toFixed(1)}, Spectral range ${Math.round(dynamicRange)})`
      : `Reduced clarity (${issues.join(', ')})`;

  return { clarityScore, imageryQuality, spectralResolutionNote };
}

async function prepareCropFromSingleSource(
  polygon: SurveyPolygon,
  sourceId: ConcreteImagerySourceId,
  waybackReleaseId?: string | null
): Promise<StitchedPolygonSatelliteCrop> {
  let rawMinNx = Infinity;
  let rawMaxNx = -Infinity;
  let rawMinNy = Infinity;
  let rawMaxNy = -Infinity;

  for (const v of polygon.vertices) {
    const nx = lngToNx(v.lng);
    const ny = latToNy(v.lat);
    if (nx < rawMinNx) rawMinNx = nx;
    if (nx > rawMaxNx) rawMaxNx = nx;
    if (ny < rawMinNy) rawMinNy = ny;
    if (ny > rawMaxNy) rawMaxNy = ny;
  }

  const centerNx = (rawMinNx + rawMaxNx) / 2;
  const centerNy = (rawMinNy + rawMaxNy) / 2;
  const spanRaw = Math.max(1e-7, rawMaxNx - rawMinNx, rawMaxNy - rawMinNy);
  const paddedSpan = spanRaw * 1.24;

  const minNx = centerNx - paddedSpan / 2;
  const maxNx = centerNx + paddedSpan / 2;
  const minNy = Math.max(0.0001, centerNy - paddedSpan / 2);
  const maxNy = Math.min(0.9999, centerNy + paddedSpan / 2);

  const maxZoomAllowed = sourceId === 'eox_s2' ? 14 : 18;

  let zoom = Math.ceil(Math.log2(640 / (paddedSpan * 256)));
  zoom = Math.max(2, Math.min(maxZoomAllowed, zoom));

  let n = Math.pow(2, zoom);
  let minTx = Math.floor(minNx * n);
  let maxTx = Math.floor(maxNx * n);
  let minTy = Math.floor(minNy * n);
  let maxTy = Math.floor(maxNy * n);

  while ((maxTx - minTx + 1) * (maxTy - minTy + 1) > 25 && zoom > 2) {
    zoom -= 1;
    n = Math.pow(2, zoom);
    minTx = Math.floor(minNx * n);
    maxTx = Math.floor(maxNx * n);
    minTy = Math.floor(minNy * n);
    maxTy = Math.floor(maxNy * n);
  }

  const canvasSize = 768;
  const previewCanvas = document.createElement('canvas');
  previewCanvas.width = canvasSize;
  previewCanvas.height = canvasSize;
  const pCtx = previewCanvas.getContext('2d');
  if (!pCtx) throw new Error('Unable to initialize canvas context.');

  pCtx.fillStyle = '#0B111D';
  pCtx.fillRect(0, 0, canvasSize, canvasSize);

  const queryParams = new URLSearchParams();
  if (sourceId === 'wayback' && waybackReleaseId) {
    queryParams.set('release', waybackReleaseId);
  } else {
    queryParams.set('source', sourceId === 'wayback' ? 'esri' : sourceId);
  }
  const queryStr = `?${queryParams.toString()}`;

  const tileTasks: Array<
    Promise<{ tx: number; ty: number; img: HTMLImageElement | null }>
  > = [];

  for (let tx = minTx; tx <= maxTx; tx++) {
    for (let ty = minTy; ty <= maxTy; ty++) {
      if (ty < 0 || ty >= n) continue;
      const wrappedTx = ((tx % n) + n) % n;
      const url = `/api/tiles/satellite/${zoom}/${ty}/${wrappedTx}${queryStr}`;
      tileTasks.push(loadTileImage(url).then((img) => ({ tx, ty, img })));
    }
  }

  const loadedTiles = await Promise.all(tileTasks);
  let tilesLoaded = 0;
  let tilesFailed = 0;

  for (const t of loadedTiles) {
    if (!t.img) {
      tilesFailed += 1;
      continue;
    }
    tilesLoaded += 1;
    const tMinNx = t.tx / n;
    const tMaxNx = (t.tx + 1) / n;
    const tMinNy = t.ty / n;
    const tMaxNy = (t.ty + 1) / n;

    const dx = ((tMinNx - minNx) / (maxNx - minNx)) * canvasSize;
    const dy = ((tMinNy - minNy) / (maxNy - minNy)) * canvasSize;
    const dw = ((tMaxNx - tMinNx) / (maxNx - minNx)) * canvasSize;
    const dh = ((tMaxNy - tMinNy) / (maxNy - minNy)) * canvasSize;

    pCtx.drawImage(t.img, dx, dy, dw + 0.75, dh + 0.75);
  }

  if (tilesLoaded === 0) {
    throw new Error(`No tiles returned from ${SOURCE_LABELS[sourceId]}.`);
  }

  const previewImageDataUrl = previewCanvas.toDataURL('image/png');

  const polygonSvgPoints = polygon.vertices.map((v) => ({
    xPct: ((lngToNx(v.lng) - minNx) / (maxNx - minNx)) * 100,
    yPct: ((latToNy(v.lat) - minNy) / (maxNy - minNy)) * 100,
  }));

  const clarity = measureCanvasClarityAndSpectralScore(
    previewCanvas,
    polygonSvgPoints,
    tilesLoaded,
    tilesFailed,
    sourceId
  );

  // Create masked visualization image
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = canvasSize;
  maskCanvas.height = canvasSize;
  const mCtx = maskCanvas.getContext('2d');
  if (!mCtx) throw new Error('Unable to initialize mask canvas.');
  mCtx.drawImage(previewCanvas, 0, 0);

  const polyPixels = polygon.vertices.map((v) => ({
    x: ((lngToNx(v.lng) - minNx) / (maxNx - minNx)) * canvasSize,
    y: ((latToNy(v.lat) - minNy) / (maxNy - minNy)) * canvasSize,
  }));

  mCtx.save();
  mCtx.beginPath();
  mCtx.rect(0, 0, canvasSize, canvasSize);
  polyPixels.forEach((pt, idx) => {
    if (idx === 0) mCtx.moveTo(pt.x, pt.y);
    else mCtx.lineTo(pt.x, pt.y);
  });
  mCtx.closePath();
  mCtx.fillStyle = 'rgba(5, 8, 15, 0.74)';
  mCtx.fill('evenodd');
  mCtx.restore();

  mCtx.save();
  mCtx.beginPath();
  polyPixels.forEach((pt, idx) => {
    if (idx === 0) mCtx.moveTo(pt.x, pt.y);
    else mCtx.lineTo(pt.x, pt.y);
  });
  mCtx.closePath();
  mCtx.strokeStyle = '#000000';
  mCtx.lineWidth = 5.5;
  mCtx.stroke();
  mCtx.strokeStyle = '#FACC15';
  mCtx.lineWidth = 3;
  mCtx.stroke();
  mCtx.restore();

  const maskedAnalysisBase64 = maskCanvas.toDataURL('image/png');

  const centerLat = nyToLat((minNy + maxNy) / 2);
  const westLng = nxToLng(minNx);
  const eastLng = nxToLng(maxNx);
  const widthMeters = geodesicDistanceMeters(centerLat, westLng, centerLat, eastLng);
  const metersPerPixel = Math.max(0.05, widthMeters / canvasSize);

  return {
    previewImageDataUrl,
    maskedAnalysisBase64,
    polygonSvgPoints,
    minNx,
    maxNx,
    minNy,
    maxNy,
    metersPerPixel,
    zoomUsed: zoom,
    tilesLoaded,
    tilesFailed,
    sourceId,
    sourceLabel: SOURCE_LABELS[sourceId],
    clarityScore: clarity.clarityScore,
    imageryQuality: clarity.imageryQuality,
    spectralResolutionNote: clarity.spectralResolutionNote,
    autoSwitchedFrom: null,
  };
}

/**
 * Stitches satellite tiles onto an undistorted 1:1 Web Mercator canvas.
 * In 'auto' mode, if the default aerial view has poor clarity, cloud glare, missing tiles,
 * or low spectral contrast, it automatically probes alternative high-resolution & cloudless
 * sources (Google Satellite HD, Esri Clarity, Bing Aerial, Sentinel-2 Cloudless) and selects
 * the source with the sharpest spectral resolution inside the polygon.
 */
export async function preparePolygonSatelliteCrop(
  polygon: SurveyPolygon,
  waybackReleaseId?: string | null,
  sourcePreference: SatelliteImagerySourceId = 'auto'
): Promise<StitchedPolygonSatelliteCrop> {
  if (polygon.vertices.length < 3) {
    throw new Error('Polygon must have at least 3 vertices to analyze.');
  }

  if (waybackReleaseId) {
    return prepareCropFromSingleSource(polygon, 'wayback', waybackReleaseId);
  }

  if (sourcePreference !== 'auto') {
    return prepareCropFromSingleSource(polygon, sourcePreference, null);
  }

  // Auto Clear Mode: try standard Esri aerial first, then check clarity & switch if unclear
  let primaryCrop: StitchedPolygonSatelliteCrop | null = null;
  let primaryFailReason = 'Unavailable';

  try {
    primaryCrop = await prepareCropFromSingleSource(polygon, 'esri', null);
    if (primaryCrop.clarityScore >= 60 && primaryCrop.tilesFailed === 0) {
      return primaryCrop;
    }
    primaryFailReason = `${primaryCrop.sourceLabel} (Clarity ${primaryCrop.clarityScore}/100)`;
  } catch (err) {
    primaryFailReason = err instanceof Error ? err.message : 'Esri World Imagery unavailable';
  }

  // Probe alternative sharper aerial sources in parallel
  const fallbackOrder: ConcreteImagerySourceId[] = [
    'esri_clarity',
    'bing_aerial',
  ];

  const settled = await Promise.allSettled(
    fallbackOrder.map((src) => prepareCropFromSingleSource(polygon, src, null))
  );

  const candidates: StitchedPolygonSatelliteCrop[] = [];
  if (primaryCrop) candidates.push(primaryCrop);
  for (const res of settled) {
    if (res.status === 'fulfilled') {
      candidates.push(res.value);
    }
  }

  // If even all high-res aerial sources are cloudy/unclear (< 42), also check Sentinel-2 Cloudless
  const bestSoFar = candidates.reduce<StitchedPolygonSatelliteCrop | null>(
    (best, cur) => (!best || cur.clarityScore > best.clarityScore ? cur : best),
    null
  );

  if (!bestSoFar || bestSoFar.clarityScore < 42) {
    try {
      const s2Crop = await prepareCropFromSingleSource(polygon, 'eox_s2', null);
      candidates.push(s2Crop);
    } catch {
      // ignore if sentinel-2 unavailable
    }
  }

  if (candidates.length === 0) {
    throw new Error(
      'Unable to download clear satellite imagery from any aerial or spectral source. Check your connection and retry.'
    );
  }

  candidates.sort((a, b) => b.clarityScore - a.clarityScore);
  const winner = candidates[0];

  if (winner.sourceId !== 'esri') {
    return {
      ...winner,
      autoSwitchedFrom: primaryFailReason,
    };
  }

  return winner;
}

const TRAINING_SAMPLES_STORAGE_KEY = 'terranav_land_training_samples_v1';
const MAX_STORED_TRAINING_SAMPLES = 60;

export function loadLandTrainingSamples(): LandTrainingSample[] {
  try {
    const raw = localStorage.getItem(TRAINING_SAMPLES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is LandTrainingSample =>
        Boolean(s) &&
        typeof s.id === 'string' &&
        typeof s.polygonId === 'string' &&
        typeof s.category === 'string' &&
        typeof s.patchDataUrl === 'string' &&
        Number.isFinite(s.xPct) &&
        Number.isFinite(s.yPct)
    );
  } catch {
    return [];
  }
}

export function saveLandTrainingSamples(samples: LandTrainingSample[]): void {
  try {
    const trimmed = samples.slice(0, MAX_STORED_TRAINING_SAMPLES);
    localStorage.setItem(TRAINING_SAMPLES_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export async function captureTrainingSampleFromPreview(params: {
  previewImageDataUrl: string;
  polygon: SurveyPolygon;
  minNx: number;
  maxNx: number;
  minNy: number;
  maxNy: number;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  category: TrainingSampleCategory;
  label: string;
  existingId?: string;
  existingCreatedAtMs?: number;
}): Promise<LandTrainingSample> {
  const {
    previewImageDataUrl,
    polygon,
    minNx,
    maxNx,
    minNy,
    maxNy,
    xPct,
    yPct,
    wPct,
    hPct,
    category,
    label,
    existingId,
    existingCreatedAtMs,
  } = params;

  const clampedX = Math.max(0, Math.min(100, xPct));
  const clampedY = Math.max(0, Math.min(100, yPct));
  const clampedW = Math.max(1.2, Math.min(60, wPct));
  const clampedH = Math.max(1.2, Math.min(60, hPct));

  const nx = minNx + (clampedX / 100) * (maxNx - minNx);
  const ny = minNy + (clampedY / 100) * (maxNy - minNy);
  const lat = nyToLat(ny);
  const lng = nxToLng(nx);

  if (!pointInRing(lat, lng, polygon.vertices)) {
    throw new Error('Please place the training sample inside the yellow polygon boundary.');
  }

  const img = await loadTileImage(previewImageDataUrl);
  if (!img) {
    throw new Error('Satellite preview image is not ready yet.');
  }

  const srcW = img.naturalWidth || img.width || 768;
  const srcH = img.naturalHeight || img.height || 768;
  const cropW = Math.max(12, (clampedW / 100) * srcW);
  const cropH = Math.max(12, (clampedH / 100) * srcH);
  const sx = Math.max(0, Math.min(srcW - cropW, (clampedX / 100) * srcW - cropW / 2));
  const sy = Math.max(0, Math.min(srcH - cropH, (clampedY / 100) * srcH - cropH / 2));

  const patchSize = 112;
  const canvas = document.createElement('canvas');
  canvas.width = patchSize;
  canvas.height = patchSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create training sample patch canvas.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, patchSize, patchSize);

  let avgHex = '#94A3B8';
  try {
    const imgData = ctx.getImageData(0, 0, patchSize, patchSize).data;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    const pixelCount = imgData.length / 4;
    for (let i = 0; i < imgData.length; i += 4) {
      rSum += imgData[i];
      gSum += imgData[i + 1];
      bSum += imgData[i + 2];
    }
    const r = Math.round(rSum / pixelCount).toString(16).padStart(2, '0');
    const g = Math.round(gSum / pixelCount).toString(16).padStart(2, '0');
    const b = Math.round(bSum / pixelCount).toString(16).padStart(2, '0');
    avgHex = `#${r}${g}${b}`.toUpperCase();
  } catch {
    // fallback
  }

  const patchDataUrl = canvas.toDataURL('image/jpeg', 0.88);
  const cleanLabel = label.trim().slice(0, 48) || category;

  return {
    id: existingId || `ts_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    polygonId: polygon.id,
    polygonName: polygon.name,
    category,
    label: cleanLabel,
    xPct: clampedX,
    yPct: clampedY,
    wPct: clampedW,
    hPct: clampedH,
    lat,
    lng,
    patchDataUrl,
    avgHex,
    createdAtMs: existingCreatedAtMs ?? Date.now(),
  };
}

export async function updateTrainingSampleFromPreview(
  existing: LandTrainingSample,
  params: {
    previewImageDataUrl: string;
    polygon: SurveyPolygon;
    minNx: number;
    maxNx: number;
    minNy: number;
    maxNy: number;
    xPct?: number;
    yPct?: number;
    wPct?: number;
    hPct?: number;
    category?: TrainingSampleCategory;
    label?: string;
  }
): Promise<LandTrainingSample> {
  return captureTrainingSampleFromPreview({
    previewImageDataUrl: params.previewImageDataUrl,
    polygon: params.polygon,
    minNx: params.minNx,
    maxNx: params.maxNx,
    minNy: params.minNy,
    maxNy: params.maxNy,
    xPct: params.xPct ?? existing.xPct,
    yPct: params.yPct ?? existing.yPct,
    wPct: params.wPct ?? existing.wPct,
    hPct: params.hPct ?? existing.hPct,
    category: params.category ?? existing.category,
    label: params.label ?? existing.label,
    existingId: existing.id,
    existingCreatedAtMs: existing.createdAtMs,
  });
}

interface SampleSignature {
  category: TrainingSampleCategory;
  label: string;
  fromSamePolygon: boolean;
  rNorm: number;
  gNorm: number;
  bNorm: number;
  lum: number;
  sat: number;
  exg: number;
  ngrdi: number;
  tex: number;
  areaSqM: number;
}

const FINE_CLASSES: TrainingSampleCategory[] = [
  'vacant', // 0
  'house', // 1
  'building', // 2
  'tree', // 3
  'agricultural', // 4
  'forest', // 5
  'water', // 6
  'road', // 7
];

const CLASS_TO_CODE: Record<TrainingSampleCategory, number> = {
  vacant: 0,
  house: 1,
  building: 2,
  tree: 3,
  agricultural: 4,
  forest: 5,
  water: 6,
  road: 7,
};

async function extractSampleSignature(
  sample: LandTrainingSample,
  fromSamePolygon: boolean,
  cropWidthMeters: number
): Promise<SampleSignature | null> {
  const img = await loadTileImage(sample.patchDataUrl);
  if (!img) return null;

  const sz = 28;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, sz, sz);
  const rgba = ctx.getImageData(0, 0, sz, sz).data;

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let texSum = 0;
  let count = 0;

  for (let y = 1; y < sz - 1; y++) {
    for (let x = 1; x < sz - 1; x++) {
      const idx = y * sz + x;
      const p = idx * 4;
      const r = rgba[p];
      const g = rgba[p + 1];
      const b = rgba[p + 2];
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

      const pR = (idx + 1) * 4;
      const pD = (idx + sz) * 4;
      const lumR = (0.299 * rgba[pR] + 0.587 * rgba[pR + 1] + 0.114 * rgba[pR + 2]) / 255;
      const lumD = (0.299 * rgba[pD] + 0.587 * rgba[pD + 1] + 0.114 * rgba[pD + 2]) / 255;
      texSum += (Math.abs(lumR - lum) + Math.abs(lumD - lum)) * 0.5;

      rSum += r;
      gSum += g;
      bSum += b;
      count += 1;
    }
  }

  if (count === 0) return null;
  const mr = rSum / count;
  const mg = gSum / count;
  const mb = bSum / count;
  const maxC = Math.max(mr, mg, mb);
  const minC = Math.min(mr, mg, mb);
  const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
  const lum = (0.299 * mr + 0.587 * mg + 0.114 * mb) / 255;
  const exg = (2 * mg - mr - mb) / (mr + mg + mb + 12);
  const ngrdi = (mg - mr) / (mg + mr + 12);
  const tex = texSum / count;

  const wM = (sample.wPct / 100) * cropWidthMeters;
  const hM = (sample.hPct / 100) * cropWidthMeters;
  const areaSqM = Math.max(8, wM * hM);

  return {
    category: sample.category,
    label: sample.label,
    fromSamePolygon,
    rNorm: mr / 255,
    gNorm: mg / 255,
    bNorm: mb / 255,
    lum,
    sat,
    exg,
    ngrdi,
    tex,
    areaSqM,
  };
}

interface ComponentBlob {
  code: number;
  pixels: number;
  areaSqM: number;
  sumX: number;
  sumY: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function extractConnectedComponents(
  grid: Uint8Array,
  insideMask: Uint8Array,
  size: number,
  targetCodes: number[],
  cellAreaSqM: number
): ComponentBlob[] {
  const visited = new Uint8Array(size * size);
  const targetSet = new Set(targetCodes);
  const blobs: ComponentBlob[] = [];
  const queue = new Int32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const startIdx = y * size + x;
      if (visited[startIdx] || !insideMask[startIdx] || !targetSet.has(grid[startIdx])) {
        continue;
      }

      const code = grid[startIdx];
      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;

      let pixels = 0;
      let sumX = 0;
      let sumY = 0;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % size;
        const cy = (cur - cx) / size;

        pixels += 1;
        sumX += cx;
        sumY += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= size) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            if (nx < 0 || nx >= size) continue;
            const nIdx = ny * size + nx;
            if (!visited[nIdx] && insideMask[nIdx] && targetSet.has(grid[nIdx])) {
              visited[nIdx] = 1;
              queue[tail++] = nIdx;
            }
          }
        }
      }

      blobs.push({
        code,
        pixels,
        areaSqM: pixels * cellAreaSqM,
        sumX,
        sumY,
        minX,
        maxX,
        minY,
        maxY,
      });
    }
  }

  return blobs.sort((a, b) => b.areaSqM - a.areaSqM);
}

/**
 * Simple, fast, unlimited quota-free spectral + training-sample raster analyzer.
 * Never calls Gemini API and never hits quota limits.
 */
async function analyzePolygonPixelsLocally(params: {
  polygon: SurveyPolygon;
  crop: StitchedPolygonSatelliteCrop;
  samePolySamples: LandTrainingSample[];
  selectedSamples: LandTrainingSample[];
  osmSummary: OsmPolygonSummary;
  waypointsInside: Waypoint[];
  imagerySourceLabel: string;
}): Promise<PolygonLandAnalysisResult> {
  const {
    polygon,
    crop,
    samePolySamples,
    selectedSamples,
    osmSummary,
    waypointsInside,
    imagerySourceLabel,
  } = params;

  const img = await loadTileImage(crop.previewImageDataUrl);
  if (!img) {
    throw new Error('Unable to read stitched satellite crop for local analysis.');
  }

  const S = 320;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to initialize local spectral canvas.');
  ctx.drawImage(img, 0, 0, S, S);

  const rgba = ctx.getImageData(0, 0, S, S).data;
  const insideMask = createPolygonMaskData(S, crop.polygonSvgPoints);

  const cropWidthMeters = crop.metersPerPixel * 768;
  const gridMpp = cropWidthMeters / S;
  const cellAreaSqM = Math.max(0.05, gridMpp * gridMpp);

  const sigPromises = selectedSamples.map((sample) =>
    extractSampleSignature(sample, sample.polygonId === polygon.id, cropWidthMeters)
  );
  const signatures = (await Promise.all(sigPromises)).filter(
    (s): s is SampleSignature => s !== null
  );

  // Calibrate typical feature areas from user samples if supplied
  const medianArea = (cat: TrainingSampleCategory, fallback: number, minV: number, maxV: number) => {
    const areas = signatures
      .filter((s) => s.category === cat)
      .map((s) => s.areaSqM)
      .sort((a, b) => a - b);
    if (areas.length === 0) return fallback;
    const mid = areas[Math.floor(areas.length / 2)];
    return Math.max(minV, Math.min(maxV, mid));
  };

  const typicalHouseSqM = medianArea('house', 115, 25, 340);
  const typicalTreeSqM = medianArea('tree', 36, 10, 95);

  // Pass 1: pixel-level spectral classification
  const rawGrid = new Uint8Array(S * S);
  const lumGrid = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) {
    const p = i * 4;
    lumGrid[i] = (0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) / 255;
  }

  let insidePixelCount = 0;

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const idx = y * S + x;
      if (!insideMask[idx]) continue;
      insidePixelCount += 1;

      const p = idx * 4;
      const r = rgba[p];
      const g = rgba[p + 1];
      const b = rgba[p + 2];
      const rNorm = r / 255;
      const gNorm = g / 255;
      const bNorm = b / 255;
      const lum = lumGrid[idx];

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
      const exg = (2 * g - r - b) / (r + g + b + 12);
      const ngrdi = (g - r) / (g + r + 12);
      const bIndex = (b - r) / (b + r + 12);
      const rExcess = (r - g) / (r + g + 12);

      // Local 3x3 gradient texture
      const lumL = x > 0 ? lumGrid[idx - 1] : lum;
      const lumR = x < S - 1 ? lumGrid[idx + 1] : lum;
      const lumU = y > 0 ? lumGrid[idx - S] : lum;
      const lumD = y < S - 1 ? lumGrid[idx + S] : lum;
      const tex = (Math.abs(lumR - lumL) + Math.abs(lumD - lumU)) * 0.5;

      // Check training samples first (nearest spectral+texture prototype)
      let matchedCode = -1;
      if (signatures.length > 0) {
        let bestDist = Infinity;
        let bestSig: SampleSignature | null = null;
        for (const sig of signatures) {
          const dr = rNorm - sig.rNorm;
          const dg = gNorm - sig.gNorm;
          const db = bNorm - sig.bNorm;
          const dExg = (exg - sig.exg) * 1.15;
          const dNgrdi = (ngrdi - sig.ngrdi) * 1.0;
          const dLum = (lum - sig.lum) * 0.75;
          const dTex = (tex - sig.tex) * 0.7;
          const rawDist = Math.sqrt(
            dr * dr + dg * dg + db * db + dExg * dExg + dNgrdi * dNgrdi + dLum * dLum + dTex * dTex
          );
          const weightedDist = sig.fromSamePolygon ? rawDist * 0.92 : rawDist * 1.04;
          if (weightedDist < bestDist) {
            bestDist = weightedDist;
            bestSig = sig;
          }
        }
        const matchThreshold = bestSig?.fromSamePolygon ? 0.24 : 0.2;
        if (bestSig && bestDist <= matchThreshold) {
          matchedCode = CLASS_TO_CODE[bestSig.category];
        }
      }

      if (matchedCode >= 0) {
        rawGrid[idx] = matchedCode;
        continue;
      }

      // General spectral + texture land-cover rules
      if ((bIndex > 0.065 && lum < 0.58) || (lum < 0.15 && sat < 0.3 && tex < 0.055)) {
        rawGrid[idx] = CLASS_TO_CODE.water;
      } else if (exg > 0.055 || ngrdi > 0.038) {
        if (lum < 0.34 && (tex >= 0.045 || exg > 0.08)) {
          rawGrid[idx] = CLASS_TO_CODE.forest;
        } else if (tex >= 0.065) {
          rawGrid[idx] = CLASS_TO_CODE.tree;
        } else {
          rawGrid[idx] = CLASS_TO_CODE.agricultural;
        }
      } else if (
        (lum > 0.73 && sat < 0.2 && tex > 0.025) ||
        (rExcess > 0.095 && sat > 0.2 && lum > 0.25) ||
        (bIndex > 0.11 && sat > 0.24 && lum > 0.25) ||
        (tex > 0.088 && sat < 0.17 && lum >= 0.24 && lum <= 0.7)
      ) {
        rawGrid[idx] = CLASS_TO_CODE.house;
      } else if (sat < 0.15 && exg < 0.025 && lum >= 0.24 && lum <= 0.62 && tex < 0.075) {
        rawGrid[idx] = CLASS_TO_CODE.road;
      } else {
        rawGrid[idx] = CLASS_TO_CODE.vacant;
      }
    }
  }

  // Pass 2: 3x3 majority smoothing inside polygon to suppress isolated 1-px noise
  const cleanGrid = new Uint8Array(rawGrid);
  const votes = new Int32Array(8);
  for (let y = 1; y < S - 1; y++) {
    for (let x = 1; x < S - 1; x++) {
      const idx = y * S + x;
      if (!insideMask[idx]) continue;
      votes.fill(0);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nIdx = (y + dy) * S + (x + dx);
          if (insideMask[nIdx]) {
            votes[rawGrid[nIdx]] += dx === 0 && dy === 0 ? 2 : 1;
          }
        }
      }
      let bestCode = rawGrid[idx];
      let bestVotes = -1;
      for (let c = 0; c < 8; c++) {
        if (votes[c] > bestVotes) {
          bestVotes = votes[c];
          bestCode = c;
        }
      }
      cleanGrid[idx] = bestCode;
    }
  }

  // Reclassify broad land cover percentages
  const broadCounts: Record<LandCoverCategoryId, number> = {
    built_up: 0,
    vacant_open: 0,
    agricultural: 0,
    forest_trees: 0,
    water: 0,
    roads: 0,
    other: 0,
  };

  for (let i = 0; i < S * S; i++) {
    if (!insideMask[i]) continue;
    const code = cleanGrid[i];
    if (code === CLASS_TO_CODE.house || code === CLASS_TO_CODE.building) {
      broadCounts.built_up += 1;
    } else if (code === CLASS_TO_CODE.tree || code === CLASS_TO_CODE.forest) {
      broadCounts.forest_trees += 1;
    } else if (code === CLASS_TO_CODE.agricultural) {
      broadCounts.agricultural += 1;
    } else if (code === CLASS_TO_CODE.vacant) {
      broadCounts.vacant_open += 1;
    } else if (code === CLASS_TO_CODE.water) {
      broadCounts.water += 1;
    } else if (code === CLASS_TO_CODE.road) {
      broadCounts.roads += 1;
    } else {
      broadCounts.other += 1;
    }
  }

  const totalPx = Math.max(1, insidePixelCount);
  const landMeta: Record<LandCoverCategoryId, { label: string; description: string }> = {
    built_up: {
      label: 'Built-Up / Houses & Structures',
      description: 'Roofs, dwellings, sheds, and paved compounds',
    },
    agricultural: {
      label: 'Agricultural & Crop Fields',
      description: 'Cultivated plots, pastures, orchards, and green fields',
    },
    forest_trees: {
      label: 'Forest Lands & Tree Canopy',
      description: 'Individual trees, groves, and dense woodland stands',
    },
    vacant_open: {
      label: 'Vacant Space / Bare & Open Land',
      description: 'Open lots, fallow earth, dry grass, and clearings',
    },
    water: {
      label: 'Water Bodies',
      description: 'Ponds, tanks, canals, or streams inside polygon',
    },
    roads: {
      label: 'Roads & Tracks',
      description: 'Streets, paved lanes, and dirt access paths',
    },
    other: {
      label: 'Other Surface',
      description: 'Mixed surface cover',
    },
  };

  const landCover: LandCoverBreakdownItem[] = (Object.keys(broadCounts) as LandCoverCategoryId[])
    .map((cat) => {
      const pct = (broadCounts[cat] / totalPx) * 100;
      const areaSqM = polygon.areaSqMeters * (pct / 100);
      const metrics = formatAreaMetrics(areaSqM);
      return {
        category: cat,
        label: landMeta[cat].label,
        percentage: Math.round(pct * 10) / 10,
        areaSqMeters: areaSqM,
        areaHectares: metrics.hectares,
        areaAcres: metrics.acres,
        description: landMeta[cat].description,
      };
    })
    .filter((item) => item.percentage >= 0.1)
    .sort((a, b) => b.percentage - a.percentage);

  // Pass 3: Connected-component extraction for discrete feature counting & pins
  const builtBlobs = extractConnectedComponents(
    cleanGrid,
    insideMask,
    S,
    [CLASS_TO_CODE.house, CLASS_TO_CODE.building],
    cellAreaSqM
  );
  const treeBlobs = extractConnectedComponents(
    cleanGrid,
    insideMask,
    S,
    [CLASS_TO_CODE.tree, CLASS_TO_CODE.forest],
    cellAreaSqM
  );
  const agriBlobs = extractConnectedComponents(
    cleanGrid,
    insideMask,
    S,
    [CLASS_TO_CODE.agricultural],
    cellAreaSqM
  );
  const vacantBlobs = extractConnectedComponents(
    cleanGrid,
    insideMask,
    S,
    [CLASS_TO_CODE.vacant],
    cellAreaSqM
  );
  const waterBlobs = extractConnectedComponents(
    cleanGrid,
    insideMask,
    S,
    [CLASS_TO_CODE.water],
    cellAreaSqM
  );
  const roadBlobs = extractConnectedComponents(
    cleanGrid,
    insideMask,
    S,
    [CLASS_TO_CODE.road],
    cellAreaSqM
  );

  let houses = 0;
  let otherBuildings = 0;
  let extraRoads = 0;
  const candidatePins: Array<{
    priority: number;
    category: DetectedFeatureCategory;
    label: string;
    xPct: number;
    yPct: number;
  }> = [];

  const toPctAndPush = (
    blob: ComponentBlob,
    category: DetectedFeatureCategory,
    label: string,
    priority: number
  ) => {
    const cx = blob.sumX / Math.max(1, blob.pixels);
    const cy = blob.sumY / Math.max(1, blob.pixels);
    candidatePins.push({
      priority,
      category,
      label,
      xPct: ((cx + 0.5) / S) * 100,
      yPct: ((cy + 0.5) / S) * 100,
    });
  };

  for (const b of builtBlobs) {
    if (b.areaSqM < 12) continue;
    const bw = Math.max(1, b.maxX - b.minX + 1) * gridMpp;
    const bh = Math.max(1, b.maxY - b.minY + 1) * gridMpp;
    const elongation = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));

    if (elongation > 5.0 && b.areaSqM > 95 && Math.min(bw, bh) < 14 && b.code !== CLASS_TO_CODE.building) {
      extraRoads += 1;
      continue;
    }

    if (b.code === CLASS_TO_CODE.building || b.areaSqM > typicalHouseSqM * 3.4) {
      otherBuildings += 1;
      toPctAndPush(b, 'building', `Building ${otherBuildings}`, 85);
    } else {
      const estCluster =
        b.areaSqM > typicalHouseSqM * 2.1
          ? Math.min(6, Math.round(b.areaSqM / typicalHouseSqM))
          : 1;
      houses += estCluster;
      toPctAndPush(b, 'house', `House ${houses}`, 100);
    }
  }

  let trees = 0;
  let forestPatches = 0;
  for (const b of treeBlobs) {
    if (b.areaSqM < 8) continue;
    if (b.areaSqM >= 550) {
      forestPatches += 1;
      trees += Math.max(4, Math.round(b.areaSqM / (typicalTreeSqM * 1.15)));
      toPctAndPush(b, 'forest', `Forest Stand ${forestPatches}`, 78);
    } else {
      const estTrees =
        b.areaSqM > typicalTreeSqM * 2.2
          ? Math.min(10, Math.round(b.areaSqM / typicalTreeSqM))
          : 1;
      trees += estTrees;
      toPctAndPush(b, 'tree', estTrees > 1 ? `Tree Group (${estTrees})` : `Tree ${trees}`, 72);
    }
  }

  let agriculturalPlots = 0;
  for (const b of agriBlobs) {
    if (b.areaSqM < 90) continue;
    agriculturalPlots += 1;
    toPctAndPush(b, 'agricultural', `Crop Field ${agriculturalPlots}`, 65);
  }

  let vacantSpaces = 0;
  for (const b of vacantBlobs) {
    if (b.areaSqM < 75) continue;
    vacantSpaces += 1;
    toPctAndPush(b, 'vacant', `Vacant Space ${vacantSpaces}`, 60);
  }

  let waterBodies = 0;
  for (const b of waterBlobs) {
    if (b.areaSqM < 45) continue;
    waterBodies += 1;
    toPctAndPush(b, 'water', `Water Body ${waterBodies}`, 68);
  }

  let roadsOrPaths = extraRoads;
  for (const b of roadBlobs) {
    if (b.areaSqM < 55) continue;
    roadsOrPaths += 1;
  }

  // Merge user training sample lower bounds & OpenStreetMap vector cross-check
  const countSampleCat = (cat: TrainingSampleCategory) =>
    samePolySamples.filter((s) => s.category === cat).length;

  const osmBuildings = osmSummary.available ? osmSummary.buildings : 0;
  if (osmBuildings > houses + otherBuildings) {
    houses = Math.max(houses, osmBuildings - otherBuildings);
  }
  houses = Math.max(countSampleCat('house'), houses);
  otherBuildings = Math.max(countSampleCat('building'), otherBuildings);
  trees = Math.max(
    countSampleCat('tree'),
    osmSummary.available ? osmSummary.trees : 0,
    trees
  );
  agriculturalPlots = Math.max(
    countSampleCat('agricultural'),
    osmSummary.available ? osmSummary.agriculturalPolygons : 0,
    agriculturalPlots
  );
  vacantSpaces = Math.max(
    countSampleCat('vacant'),
    osmSummary.available ? osmSummary.vacantOpenPolygons : 0,
    vacantSpaces
  );
  forestPatches = Math.max(
    countSampleCat('forest'),
    osmSummary.available ? osmSummary.forestWoodPolygons : 0,
    forestPatches
  );
  waterBodies = Math.max(
    countSampleCat('water'),
    osmSummary.available ? osmSummary.waterFeatures : 0,
    waterBodies
  );
  roadsOrPaths = Math.max(
    countSampleCat('road'),
    osmSummary.available ? osmSummary.roads : 0,
    roadsOrPaths
  );

  const counts: PolygonFeatureCounts = {
    houses,
    otherBuildings,
    totalStructures: houses + otherBuildings,
    trees,
    agriculturalPlots,
    vacantSpaces,
    forestPatches,
    waterBodies,
    roadsOrPaths,
  };

  // Pick up to 45 best-distributed pinpoint markers verified strictly inside the polygon
  candidatePins.sort((a, b) => b.priority - a.priority);
  const detectedFeatures: DetectedPolygonFeature[] = [];
  for (let i = 0; i < candidatePins.length && detectedFeatures.length < 45; i++) {
    const c = candidatePins[i];
    const nx = crop.minNx + (c.xPct / 100) * (crop.maxNx - crop.minNx);
    const ny = crop.minNy + (c.yPct / 100) * (crop.maxNy - crop.minNy);
    const lat = nyToLat(ny);
    const lng = nxToLng(nx);
    if (!pointInRing(lat, lng, polygon.vertices)) continue;

    detectedFeatures.push({
      id: `det-${i}-${Math.round(c.xPct * 10)}-${Math.round(c.yPct * 10)}`,
      category: c.category,
      label: c.label,
      xPct: c.xPct,
      yPct: c.yPct,
      lat,
      lng,
    });
  }

  // Ensure same-polygon user training samples appear as pins if not already covered within 2.2%
  samePolySamples.forEach((sample, idx) => {
    if (sample.category === 'road') return;
    const alreadyCovered = detectedFeatures.some(
      (det) =>
        det.category === sample.category &&
        Math.hypot(det.xPct - sample.xPct, det.yPct - sample.yPct) < 2.2
    );
    if (!alreadyCovered) {
      detectedFeatures.push({
        id: `trained-${idx}-${sample.id}`,
        category: sample.category as DetectedFeatureCategory,
        label: `${sample.label} (Sample)`,
        xPct: sample.xPct,
        yPct: sample.yPct,
        lat: sample.lat,
        lng: sample.lng,
      });
    }
  });

  const topCoverText = landCover
    .slice(0, 3)
    .map((item) => `${item.percentage.toFixed(0)}% ${item.label.split('/')[0].trim().toLowerCase()}`)
    .join(', ');

  const summary = `Simple spectral scan (${imagerySourceLabel}, Clarity ${crop.clarityScore}/100) inside ${polygon.name} (${formatCompactArea(
    polygon.areaSqMeters
  )}) counted ${houses} house(s), ${trees} tree(s), ${agriculturalPlots} agricultural field(s), and ${vacantSpaces} vacant space(s)${
    topCoverText ? ` (${topCoverText})` : ''
  }.`;

  const confidenceNoteParts: string[] = [
    crop.spectralResolutionNote,
    selectedSamples.length > 0
      ? `Guided by ${selectedSamples.length} visual training sample(s)`
      : 'Spectral + texture segmentation (add Training Samples to fine-tune)',
    osmSummary.available
      ? `Cross-checked with OpenStreetMap (${osmSummary.buildings} mapped buildings)`
      : 'Pure satellite raster analysis (no quota limit)',
  ];

  return {
    polygonId: polygon.id,
    polygonName: polygon.name,
    areaSqMeters: polygon.areaSqMeters,
    perimeterMeters: polygon.perimeterMeters,
    analyzedAtMs: Date.now(),
    imagerySourceLabel,
    imageryQuality: crop.imageryQuality,
    clarityScore: crop.clarityScore,
    confidenceNote: confidenceNoteParts.join(' · '),
    summary,
    counts,
    landCover,
    detectedFeatures,
    osmSummary,
    surveyWaypointsInsideCount: waypointsInside.length,
    trainingSamplesUsedCount: selectedSamples.length,
    previewImageDataUrl: crop.previewImageDataUrl,
    polygonSvgPoints: crop.polygonSvgPoints,
    metersPerPixel: crop.metersPerPixel,
    zoomUsed: crop.zoomUsed,
  };
}

export async function runPolygonLandUseAnalysis(
  polygon: SurveyPolygon,
  waypointsInside: Waypoint[],
  options?: {
    waybackReleaseId?: string | null;
    imagerySourceLabel?: string;
    sourcePreference?: SatelliteImagerySourceId;
    trainingSamples?: LandTrainingSample[];
    preparedCrop?: StitchedPolygonSatelliteCrop | null;
  }
): Promise<PolygonLandAnalysisResult> {
  const crop =
    options?.preparedCrop ??
    (await preparePolygonSatelliteCrop(
      polygon,
      options?.waybackReleaseId,
      options?.sourcePreference ?? 'auto'
    ));

  const incomingSamples = Array.isArray(options?.trainingSamples) ? options.trainingSamples : [];
  const samePolySamples = incomingSamples.filter((s) => s.polygonId === polygon.id);
  const externalSamples = incomingSamples.filter((s) => s.polygonId !== polygon.id);
  const selectedSamples = [...samePolySamples, ...externalSamples].slice(0, 16);

  // Quota-free OpenStreetMap GIS cross-check (never fails analysis if offline/slow)
  let osmSummary: OsmPolygonSummary = {
    available: false,
    note: 'Offline / skipped',
    buildings: 0,
    trees: 0,
    forestWoodPolygons: 0,
    agriculturalPolygons: 0,
    vacantOpenPolygons: 0,
    waterFeatures: 0,
    roads: 0,
  };

  try {
    const res = await fetch('/api/polygon/osm-summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vertices: polygon.vertices }),
    });
    if (res.ok) {
      const json = (await res.json()) as { osmSummary?: OsmPolygonSummary };
      if (json.osmSummary) osmSummary = json.osmSummary;
    }
  } catch {
    // Keep default unavailable osmSummary and continue local analysis cleanly
  }

  return analyzePolygonPixelsLocally({
    polygon,
    crop,
    samePolySamples,
    selectedSamples,
    osmSummary,
    waypointsInside,
    imagerySourceLabel:
      options?.imagerySourceLabel ||
      `${crop.sourceLabel} (Z${crop.zoomUsed})`,
  });
}

export function mapDetectedCategoryToWaypointSymbol(
  category: DetectedFeatureCategory
): WaypointSymbol {
  switch (category) {
    case 'house':
    case 'building':
      return 'village';
    case 'tree':
    case 'forest':
      return 'mountain';
    case 'water':
      return 'river';
    case 'vacant':
    case 'agricultural':
      return 'observation_point';
    default:
      return 'survey_point';
  }
}

export function exportLandAnalysisCsv(result: PolygonLandAnalysisResult): string {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const lines: string[] = [];
  lines.push(['Polygon Land-Use & Feature Count Report', result.polygonName].map(esc).join(','));
  lines.push(
    ['Analyzed At', new Date(result.analyzedAtMs).toISOString()].map(esc).join(',')
  );
  lines.push(['Imagery Source', result.imagerySourceLabel].map(esc).join(','));
  lines.push(
    ['Total Area (m²)', result.areaSqMeters.toFixed(2)].map(esc).join(',')
  );
  lines.push(
    ['Total Area (ha)', (result.areaSqMeters / 10000).toFixed(4)].map(esc).join(',')
  );
  lines.push(
    ['Total Area (acres)', (result.areaSqMeters / 4046.8564224).toFixed(4)]
      .map(esc)
      .join(',')
  );
  lines.push(['Perimeter (m)', result.perimeterMeters.toFixed(2)].map(esc).join(','));
  lines.push(['Summary', result.summary].map(esc).join(','));
  lines.push('');

  lines.push('FEATURE COUNTS INSIDE POLYGON,Spectral Scan Count,OSM Mapped Count');
  lines.push(
    ['Houses / Residential Dwellings', result.counts.houses, result.osmSummary.available ? result.osmSummary.buildings : 'N/A']
      .map(esc)
      .join(',')
  );
  lines.push(['Other Structures / Sheds / Barns', result.counts.otherBuildings, '—'].map(esc).join(','));
  lines.push(['Total Buildings', result.counts.totalStructures, result.osmSummary.available ? result.osmSummary.buildings : 'N/A'].map(esc).join(','));
  lines.push(['Trees (Visible / Canopy Estimate)', result.counts.trees, result.osmSummary.available ? result.osmSummary.trees : 'N/A'].map(esc).join(','));
  lines.push(['Agricultural / Crop Plots', result.counts.agriculturalPlots, result.osmSummary.available ? result.osmSummary.agriculturalPolygons : 'N/A'].map(esc).join(','));
  lines.push(['Vacant Spaces / Open Fields', result.counts.vacantSpaces, result.osmSummary.available ? result.osmSummary.vacantOpenPolygons : 'N/A'].map(esc).join(','));
  lines.push(['Forest / Woodland Patches', result.counts.forestPatches, result.osmSummary.available ? result.osmSummary.forestWoodPolygons : 'N/A'].map(esc).join(','));
  lines.push(['Water Bodies', result.counts.waterBodies, result.osmSummary.available ? result.osmSummary.waterFeatures : 'N/A'].map(esc).join(','));
  lines.push(['Roads / Tracks', result.counts.roadsOrPaths, result.osmSummary.available ? result.osmSummary.roads : 'N/A'].map(esc).join(','));
  lines.push('');

  lines.push('LAND COVER BREAKDOWN,Percentage (%),Area (m²),Area (ha),Area (acres),Notes');
  for (const item of result.landCover) {
    lines.push(
      [
        item.label,
        item.percentage.toFixed(1),
        item.areaSqMeters.toFixed(1),
        item.areaHectares.toFixed(4),
        item.areaAcres.toFixed(4),
        item.description,
      ]
        .map(esc)
        .join(',')
    );
  }

  if (result.detectedFeatures.length > 0) {
    lines.push('');
    lines.push('DETECTED FEATURE PINS,Category,Label,Latitude,Longitude');
    for (const det of result.detectedFeatures) {
      lines.push(
        [det.category, det.label, det.lat.toFixed(6), det.lng.toFixed(6)].map(esc).join(',')
      );
    }
  }

  return lines.join('\n');
}
