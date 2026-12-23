import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Check,
  Compass,
  Crown,
  Download,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  MapPin,
  Palette,
  Play,
  RefreshCw,
  Route,
  Search,
  ShieldCheck,
  Smartphone,
  Table2,
  Tags,
  X,
} from 'lucide-react';
import { APP_BRAND, PREMIUM_CONFIG } from '../config/premium';
import type { SpatialLayerTarget } from '../types/gis';
import {
  BROCHURE_SECTIONS,
  generateDesignBrochurePdf,
  getBrochureStats,
} from '../utils/designBrochurePdf';

export type HelpSectionId = 'spatial' | 'symbology' | 'attributes' | 'workflows' | 'upgrade' | 'brochure';

interface HelpGuideModalProps {
  open: boolean;
  onClose: () => void;
  initialSection?: HelpSectionId;
  onOpenAttributeTable: (layer?: SpatialLayerTarget) => void;
  onOpenSpatialAnalyst: (layer?: SpatialLayerTarget) => void;
  onOpenSymbology?: (
    layer: 'polygon' | 'track' | 'waypoint',
    mode?: 'categorized' | 'graduated'
  ) => void;
  onOpenUpgrade?: () => void;
}

const SPATIAL_STEPS = [
  {
    step: '01',
    title: 'Prepare Vector Features & Numeric Values',
    summary:
      'Spatial interpolation needs at least 3 features with numeric values (or 2+ points for Kernel Density).',
    bullets: [
      'Capture Waypoints via Mark GPS, Click Map, or Import SHP (Waypoints, Polygons, or Tracks).',
      'Use Elevation (m), Accuracy, Area, Distance, or create custom numeric columns (e.g., Soil_pH, Rainfall_mm, Depth_m) via Attribute Table -> + Add Field.',
      'Imported ArcGIS .dbf / GeoJSON numeric attributes appear automatically as selectable Z-value fields.',
    ],
  },
  {
    step: '02',
    title: 'Open Spatial Analyst',
    summary:
      'Launch the Spatial Analyst tool from any of three places depending on your workflow.',
    bullets: [
      'Map Top Bar: Click Spatial (or IDW on compact screens).',
      'Survey Panels: Open Waypoints, Polygons, or Tracks and click Spatial Analyst.',
      'Attribute Table: Inspect a numeric column and click Spatial Analyst (IDW / Kriging) to pre-load that exact layer and field.',
    ],
  },
  {
    step: '03',
    title: 'Choose Input Layer, Z-Field & Study Boundary',
    summary:
      'Pick which vector layer provides sample coordinates and optionally mask the output surface.',
    bullets: [
      'Input Vector Layer: Waypoints use point locations; Polygons use polygon centroids; Tracks use elevation vertices or track midpoints.',
      'Numeric Attribute: Select built-in metrics (Elevation, Area, Distance) or any imported/custom numeric column.',
      'Mask / Clip Base Polygon: Automatically clips interpolation strictly within a single Survey Polygon, combines multiple small polygons into one unified mask/surface, or wraps them into a Single Big Polygon (outer hull).',
    ],
  },
  {
    step: '04',
    title: 'Pick an Interpolation Method & Tune Parameters',
    summary:
      'Select the spatial model that matches your survey data and inspect live diagnostics.',
    bullets: [
      'Ordinary Kriging: Fits an empirical semivariogram (Spherical, Exponential, or Gaussian) with Auto-fit Nugget/Sill/Range. Optionally enable Output Prediction Std Error to map uncertainty.',
      'IDW (Inverse Distance Weighting): Fast local interpolation weighted by distance. Increase Distance Power (1.0-4.0) for sharper local peaks or lower it for smoother trends.',
      'Kernel Density (KDE): Computes spatial hotspot intensity (pts/ha) using a quartic kernel and configurable search radius bandwidth.',
      'Nearest / Voronoi: Assigns each raster cell the exact value of the nearest sampled feature without smoothing.',
    ],
  },
  {
    step: '05',
    title: 'Configure Grid Resolution, Color Ramp & Contours',
    summary:
      'Balance detail and visual clarity before rendering onto the map.',
    bullets: [
      'Grid Resolution: Fast (48 cols), Std (64 cols), or Fine (96 cols) controls cell size in meters.',
      'Symbology: Choose Viridis, Elevation/Terrain, Thermal, Spectral, or Oceanic Cyan and adjust Overlay Opacity.',
      'Contour Isolines: Enable Draw Contour Isolines with 5, 7, or 10 elevation/value intervals.',
    ],
  },
  {
    step: '06',
    title: 'Run, Cross-Validate & Export GIS Outputs',
    summary:
      'Review accuracy metrics and inspect or export the generated surface.',
    bullets: [
      'Click Run Spatial Analysis & Apply to Map to render the raster and contours onto Google Maps or the Offline Leaflet map.',
      'Check Leave-One-Out Cross-Validation (LOOCV RMSE, MAE, and R²) in the Active Map Surface panel.',
      'Use the map bottom-left legend HUD to toggle visibility, re-open settings, or clear the surface. Export Esri ASCII Grid (.asc) or Contours (.geojson) for QGIS/ArcGIS.',
    ],
  },
];

const METHOD_COMPARISON = [
  {
    method: 'Ordinary Kriging',
    bestFor: 'Continuous environmental surfaces with uncertainty mapping',
    minSamples: '3+ numeric points',
    keyParams: 'Variogram model, Nugget, Sill, Range',
  },
  {
    method: 'IDW',
    bestFor: 'Rapid deterministic elevation or sample interpolation',
    minSamples: '3+ numeric points',
    keyParams: 'Power (p = 1-4), Max Neighbors',
  },
  {
    method: 'Kernel Density (KDE)',
    bestFor: 'Point clustering & field observation hotspots (pts/ha)',
    minSamples: '2+ features',
    keyParams: 'Bandwidth radius (m)',
  },
  {
    method: 'Nearest / Voronoi',
    bestFor: 'Discrete categorical or exact nearest-zone assignment',
    minSamples: '3+ numeric points',
    keyParams: 'Nearest neighbor distance',
  },
];

const SYMBOLOGY_STEPS = [
  {
    step: '01',
    title: 'Prepare Categorical or Numeric Attributes',
    summary:
      'Symbology styles Polygons, Lines (Tracks), and Waypoints using built-in fields or custom Attribute Table columns.',
    bullets: [
      'Polygons include Area (ha / m² / acres), Perimeter, Vertices, Name, plus imported Shapefile (.dbf) or custom columns.',
      'Lines / Tracks include Distance (m / km), Duration, Point Count, Name, and custom line attributes.',
      'Waypoints include MSL / Elevation (m), Temperature (°C), Waypoint Symbol (8 presets), Capture Source, GPS Accuracy, Code, Name, and custom columns.',
    ],
  },
  {
    step: '02',
    title: 'Open Symbology or Long-Press a Feature',
    summary:
      'Launch Layer Symbology from Survey Panels, or target an individual feature directly on PC or Mobile.',
    bullets: [
      'Direct Feature Launch: Double-click / double-tap on PC or long-press (~480 ms) on Mobile on any Polygon, Line/Track, or Waypoint (on the map or in the Survey list) to open that layer with its dedicated Selected Feature Style editor pinned at the top.',
      'Polygons & Waypoints Panels: Click Symbology (Categories) or Graduated Color for layer-wide thematic shading.',
      'Tracks Panel: Click Line Symbology to apply Categories/Graduated ramps, dash patterns, and stroke width.',
    ],
  },
  {
    step: '03',
    title: 'Categories Mode (Polygons, Lines & Waypoints)',
    summary:
      'Assign distinct or shaded color-ramp swatches to every unique attribute value (e.g., Symbol, LandUse, RoadType, Zone).',
    bullets: [
      'Select Categories as the Symbology Renderer Mode and pick your Value Field from the dropdown.',
      'Choose any of the 10 Color Ramps (Distinct Category Shades, Viridis, Terrain, Thermal, Spectral, Ocean, Greens, Blues, Reds, Purples) and optionally toggle Invert Ramp.',
      'Click any individual class swatch in the table to override its color, line dash pattern, or waypoint symbol manually.',
    ],
  },
  {
    step: '04',
    title: 'Graduated Color Mode (Numeric Ranges)',
    summary:
      'Automatically classify numeric values such as Area, Distance, MSL Elevation (m), or Temperature (°C) into ordered color-ramp classes.',
    bullets: [
      'Switch to Graduated (or click Graduated Color in Polygons / Waypoints) and select a numeric field.',
      'Pick a Classification Method: Natural Breaks (Jenks), Equal Interval, Quantile (Equal Count), or Pretty Breaks across 3–8 classes.',
      'Sequential ramps (Greens, Blues, Reds, Thermal, Viridis) highlight low-to-high magnitude; Spectral highlights diverging midpoints.',
    ],
  },
  {
    step: '05',
    title: 'Tune Top Feature Card, Pins, Outlines & Line Styles',
    summary:
      'Adjust individual feature appearance at the top or layer-wide strokes, pin sizes, and dash patterns on the left.',
    bullets: [
      'Top Selected Feature Style card: Adjust Fill/Border/Opacity (Polygon), Color/Dash Pattern/Width (Track), or Pin Color/8-Symbol Grid/Pin Size (Waypoint), or click Use Individual Feature Style.',
      'For Polygons, adjust Fill Opacity (15%-95%) and Dark Shade, Feature Line, or Custom border outline.',
      'For Lines / Tracks, pick Solid, Dashed, Long Dash, Short Dash, Dotted, Dash-Dot, or Dash-Dot-Dot (1.5-8 px width); for Waypoints, tune Pin Size (18-38 px).',
    ],
  },
  {
    step: '06',
    title: 'Apply, Save Permanently & Export Map Layout',
    summary:
      'Render styles immediately on the live map, Dynamic Legend, and printable Map Layout exports.',
    bullets: [
      'Click Apply Symbology to update Google Maps, the Offline Leaflet map, and Legend swatches immediately.',
      'Optionally click Save Colors to Layer to write computed colors/line styles into your saved records for GeoJSON, KML, and Shapefile exports.',
      'Open Final Map Layout View to include Polygon fills, Line dash patterns, and Waypoint symbology inside your PDF, JPEG, PNG, or SVG Legend.',
    ],
  },
];

const SYMBOLOGY_REFERENCE = [
  {
    mode: 'Direct Feature Edit (Top Card)',
    target: 'Polygon, Line & Waypoint',
    bestFor: 'Instant single-feature styling via PC double-click/tap or Mobile long-press (480ms)',
    controls: 'Fill/Border/Opacity, Line Color/Dash/Width, Pin Color/Symbol/Size (18-38 px)',
  },
  {
    mode: 'Categories',
    target: 'Polygons, Lines & Waypoints',
    bestFor: 'Text labels, zones, waypoint symbols, road classes, or discrete codes',
    controls: 'Value Field, 10 Color Ramps, Line Patterns (7 styles), Waypoint Symbols, Swatch Overrides',
  },
  {
    mode: 'Graduated · Natural Breaks (Jenks)',
    target: 'Polygons, Lines & Waypoints',
    bestFor: 'Minimizing within-class variance for Area, MSL Elevation, Distance, or Temp (°C)',
    controls: 'Numeric Field, 3-8 Classes, Sequential / Diverging Ramp',
  },
  {
    mode: 'Graduated · Equal / Quantile / Pretty',
    target: 'Polygons, Lines & Waypoints',
    bestFor: 'Uniform steps (Equal Interval), balanced counts (Quantile), or clean ticks (Pretty)',
    controls: 'Numeric Field, Class Count, Ramp, Marker Size & Opacity',
  },
];

export const HelpGuideModal: React.FC<HelpGuideModalProps> = ({
  open,
  onClose,
  initialSection = 'spatial',
  onOpenAttributeTable,
  onOpenSpatialAnalyst,
  onOpenSymbology,
  onOpenUpgrade,
}) => {
  const [section, setSection] = useState<HelpSectionId>(initialSection);
  const [brochureQuery, setBrochureQuery] = useState('');
  const [expandedChapterId, setExpandedChapterId] = useState<string>('telemetry');
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfDownloadNotice, setPdfDownloadNotice] = useState<string | null>(null);

  const brochureStats = getBrochureStats();

  useEffect(() => {
    if (open) {
      setSection(initialSection);
      setPdfDownloadNotice(null);
    }
  }, [open, initialSection]);

  const handleDownloadBrochurePdf = () => {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    setPdfDownloadNotice(null);
    try {
      const res = generateDesignBrochurePdf();
      setPdfDownloadNotice(`Downloaded ${res.filename} (${res.pageCount} pages, A4)`);
    } finally {
      setDownloadingPdf(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[2100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-4xl max-h-[90dvh] bg-[#0B0E17] border border-slate-700 rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 bg-[#0E131D] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded bg-sky-600/20 border border-sky-500/40 flex items-center justify-center text-sky-300 shrink-0">
              <HelpCircle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-white truncate">
                TerraNavGPS Premium Help Menu
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Step-by-step Spatial Analyst, Symbology, Attribute Table, and Field GIS Workflows
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 bg-[#07090E] p-1 rounded border border-slate-800">
            {(
              [
                { id: 'spatial', label: 'Spatial Analyst' },
                { id: 'symbology', label: 'Symbology' },
                { id: 'attributes', label: 'Attribute Table' },
                { id: 'workflows', label: 'Field GIS Guide' },
                { id: 'upgrade', label: 'Upgrade App' },
                { id: 'brochure', label: 'Design Brochure (PDF)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  section === tab.id
                    ? tab.id === 'symbology'
                      ? 'bg-amber-600 text-white'
                      : tab.id === 'upgrade'
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : tab.id === 'brochure'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-sky-600 text-white'
                    : tab.id === 'upgrade'
                      ? 'text-amber-300 hover:text-amber-200'
                      : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label="Close Help Menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {section === 'upgrade' && (
            <div className="space-y-4">
              {/* Simple Hero Callout */}
              <div className="p-4 rounded-lg bg-gradient-to-r from-amber-500/15 via-[#111722] to-sky-500/10 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
                    <Crown className="w-4 h-4" />
                    <span>Simple Guide · How to Upgrade</span>
                  </div>
                  <h3 className="font-display text-base sm:text-lg font-bold text-white">
                    Unlock {APP_BRAND.fullName} in 4 Easy Steps
                  </h3>
                  <p className="text-xs text-slate-300 max-w-xl leading-relaxed">
                    Pay once — <strong className="text-amber-300">{PREMIUM_CONFIG.priceDisplay}</strong>{' '}
                    for life. No monthly fees, no yearly renewal, and all your saved surveys stay safe.
                  </p>
                </div>
                {onOpenUpgrade && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenUpgrade();
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shadow whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Crown className="w-4 h-4" />
                    <span>Open Upgrade ({PREMIUM_CONFIG.priceDisplay})</span>
                  </button>
                )}
              </div>

              {/* 4 Simple Steps */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    step: '1',
                    title: `Tap "Premium ${PREMIUM_CONFIG.priceDisplay}" at the Top`,
                    desc: 'Look at the top bar of the app and tap the gold crown button showing Premium and the price. This opens the upgrade window.',
                    icon: <Crown className="w-4 h-4 text-amber-400" />,
                  },
                  {
                    step: '2',
                    title: 'Review Free vs. Lifetime Features',
                    desc: `Compare what is free forever and what unlocks with the one-time ${PREMIUM_CONFIG.priceDisplay} lifetime plan (offline maps, Shapefile ZIP, Print PDF, Spatial Analyst, Cloud Sync).`,
                    icon: <Check className="w-4 h-4 text-emerald-400" />,
                  },
                  {
                    step: '3',
                    title: `Tap "Upgrade ${PREMIUM_CONFIG.priceDisplay} Lifetime"`,
                    desc: 'On Android (Google Play app), Google Play opens your secure checkout where you can pay easily using UPI, Debit/Credit Card, Net Banking, or Play Balance.',
                    icon: <Smartphone className="w-4 h-4 text-sky-400" />,
                  },
                  {
                    step: '4',
                    title: 'Start Using All Pro Tools Forever',
                    desc: 'As soon as payment completes, your lifetime upgrade unlocks automatically. No need to enter a license key or pay again.',
                    icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
                  },
                ].map((item) => (
                  <div
                    key={item.step}
                    className="p-3.5 rounded-lg bg-[#111722] border border-slate-800 flex items-start gap-3"
                  >
                    <div className="w-8 h-8 rounded-full bg-amber-500/15 border border-amber-400/40 flex items-center justify-center font-display text-sm font-bold text-amber-300 shrink-0">
                      {item.step}
                    </div>
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                        {item.icon}
                        <span>{item.title}</span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">{item.desc}</p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Restore Purchase Card */}
              <div className="p-3.5 rounded-lg bg-[#0E131D] border border-sky-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <RefreshCw className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-white">
                      Bought before or switched to a new phone?
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      Sign in with the same Google account in Google Play, open the{' '}
                      <strong className="text-amber-300">Premium {PREMIUM_CONFIG.priceDisplay}</strong>{' '}
                      window, and tap <strong className="text-sky-300">Restore Google Play Purchase</strong>.
                      You will never be charged twice.
                    </p>
                  </div>
                </div>
              </div>

              {/* Free vs Paid Simple Check */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-lg bg-[#111722] border border-slate-800 space-y-2">
                  <div className="text-xs font-bold text-emerald-300">Always Free (₹0)</div>
                  <ul className="space-y-1.5 text-[11px] text-slate-300">
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      Live GPS coordinates, speed, accuracy &amp; elevation
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      Waypoints, polygon drawing &amp; track recording
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      Google Maps, Satellite, OSM &amp; Topo map layers
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      Basic GPX, KML, GeoJSON &amp; CSV exports
                    </li>
                  </ul>
                </div>

                <div className="p-3.5 rounded-lg bg-[#141926] border border-amber-500/40 space-y-2">
                  <div className="text-xs font-bold text-amber-300">
                    Unlocks with {PREMIUM_CONFIG.priceDisplay} Lifetime
                  </div>
                  <ul className="space-y-1.5 text-[11px] text-slate-300">
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      Offline map area caching for zero-signal areas
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      Shapefile (.SHP/.DBF/.PRJ) import &amp; ZIP export
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      Printable Map Layout PDF / SVG / JPEG composer
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      Spatial Analyst, contours, land analysis &amp; Cloud Sync
                    </li>
                  </ul>
                </div>
              </div>

              {/* Simple FAQ */}
              <div className="p-3.5 rounded-lg bg-[#111722] border border-slate-800 space-y-2.5">
                <div className="text-xs font-bold text-white">Quick Questions &amp; Answers</div>
                <div className="space-y-2 text-[11px]">
                  <div>
                    <div className="font-semibold text-slate-100">
                      Is {PREMIUM_CONFIG.priceDisplay} a monthly payment?
                    </div>
                    <p className="text-slate-400">
                      No. It is a single one-time payment for lifetime access.
                    </p>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-100">
                      Will I lose my saved waypoints, polygons, or tracks?
                    </div>
                    <p className="text-slate-400">
                      Never. Upgrading only unlocks extra tools — all your existing survey data stays untouched.
                    </p>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-100">
                      Why don&apos;t I see Google Play checkout in my web browser?
                    </div>
                    <p className="text-slate-400">
                      Google Play checkout appears automatically inside the Android app installed from Google Play.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {section === 'spatial' && (
            <>
              {/* Quick Launch Bar */}
              <div className="p-3 rounded bg-[#111722] border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-display font-semibold text-white">
                    Spatial Analyst Quick Start
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Interpolate Waypoint, Polygon, or Track numeric values into rasters and contours.
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAttributeTable('waypoint');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#07090E] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-sky-300 cursor-pointer"
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    <span>Open Attribute Table</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSpatialAnalyst('waypoint');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Launch Spatial Analyst</span>
                  </button>
                </div>
              </div>

              {/* 6-Step Spatial Analyst Walkthrough */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {SPATIAL_STEPS.map((item) => (
                  <div
                    key={item.step}
                    className="p-3.5 rounded bg-[#111722] border border-slate-800 space-y-2"
                  >
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono-tabular text-xs font-bold text-emerald-400">
                        {item.step}.
                      </span>
                      <h3 className="font-display text-xs sm:text-sm font-semibold text-white">
                        {item.title}
                      </h3>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">{item.summary}</p>
                    <ul className="space-y-1.5 text-[11px] text-slate-400 list-disc pl-4">
                      {item.bullets.map((b, i) => (
                        <li key={i} className="leading-relaxed">
                          {b}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              {/* Method Comparison Table */}
              <div className="rounded bg-[#111722] border border-slate-800 overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#0E131D] flex items-center gap-2">
                  <Activity className="w-3.5 h-3.5 text-emerald-400" />
                  <h3 className="font-display text-xs font-semibold text-white">
                    Interpolation Method Reference
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#07090E] text-[11px] text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="px-3 py-2 font-medium">Method</th>
                        <th className="px-3 py-2 font-medium">Best Used For</th>
                        <th className="px-3 py-2 font-medium">Minimum Data</th>
                        <th className="px-3 py-2 font-medium">Key Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 text-[11px]">
                      {METHOD_COMPARISON.map((row) => (
                        <tr key={row.method} className="hover:bg-slate-900/40">
                          <td className="px-3 py-2 font-semibold text-sky-300 whitespace-nowrap">
                            {row.method}
                          </td>
                          <td className="px-3 py-2 text-slate-300">{row.bestFor}</td>
                          <td className="px-3 py-2 font-mono-tabular text-emerald-300 whitespace-nowrap">
                            {row.minSamples}
                          </td>
                          <td className="px-3 py-2 text-slate-400">{row.keyParams}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {section === 'symbology' && (
            <>
              {/* Quick Launch Bar */}
              <div className="p-3 rounded bg-[#111722] border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-display font-semibold text-white flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5 text-amber-400" />
                    <span>Symbology &amp; Graduated Color Quick Start</span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Style Polygons, Lines (Tracks), and Waypoints using categorical ramps, Graduated breaks, or direct PC double-click / Mobile long-press.
                  </div>
                </div>
                {onOpenSymbology && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSymbology('polygon', 'categorized');
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-xs font-medium text-amber-200 cursor-pointer"
                    >
                      <Tags className="w-3.5 h-3.5" />
                      <span>Polygon Symbology</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSymbology('polygon', 'graduated');
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>Graduated Color</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSymbology('track', 'categorized');
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#07090E] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-orange-300 cursor-pointer"
                    >
                      <Route className="w-3.5 h-3.5" />
                      <span>Line Symbology</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSymbology('waypoint', 'categorized');
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-xs font-medium text-rose-200 cursor-pointer"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Waypoint Symbology</span>
                    </button>
                  </div>
                )}
              </div>

              {/* 6-Step Symbology Walkthrough */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {SYMBOLOGY_STEPS.map((item) => (
                  <div
                    key={item.step}
                    className="p-3.5 rounded bg-[#111722] border border-slate-800 space-y-2"
                  >
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono-tabular text-xs font-bold text-amber-400">
                        {item.step}.
                      </span>
                      <h3 className="font-display text-xs sm:text-sm font-semibold text-white">
                        {item.title}
                      </h3>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">{item.summary}</p>
                    <ul className="space-y-1.5 text-[11px] text-slate-400 list-disc pl-4">
                      {item.bullets.map((b, i) => (
                        <li key={i} className="leading-relaxed">
                          {b}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              {/* Renderer & Classification Comparison Table */}
              <div className="rounded bg-[#111722] border border-slate-800 overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#0E131D] flex items-center gap-2">
                  <Palette className="w-3.5 h-3.5 text-amber-400" />
                  <h3 className="font-display text-xs font-semibold text-white">
                    Symbology Renderer &amp; Classification Reference
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#07090E] text-[11px] text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="px-3 py-2 font-medium">Mode / Method</th>
                        <th className="px-3 py-2 font-medium">Layers</th>
                        <th className="px-3 py-2 font-medium">Best Used For</th>
                        <th className="px-3 py-2 font-medium">Key Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 text-[11px]">
                      {SYMBOLOGY_REFERENCE.map((row) => (
                        <tr key={row.mode} className="hover:bg-slate-900/40">
                          <td className="px-3 py-2 font-semibold text-amber-300 whitespace-nowrap">
                            {row.mode}
                          </td>
                          <td className="px-3 py-2 text-emerald-300 whitespace-nowrap">
                            {row.target}
                          </td>
                          <td className="px-3 py-2 text-slate-300">{row.bestFor}</td>
                          <td className="px-3 py-2 text-slate-400">{row.controls}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {section === 'attributes' && (
            <div className="space-y-3">
              <div className="p-3.5 rounded bg-[#111722] border border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-white">
                    Managing Feature Attribute Tables
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAttributeTable('waypoint');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    <span>Open Table</span>
                  </button>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Every Waypoint, Trace/Track, and Polygon supports structured attributes synced with
                  your survey records and imported ESRI Shapefile (.dbf) or GeoJSON tables.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3.5 rounded bg-[#111722] border border-slate-800 space-y-1.5">
                  <h4 className="font-display text-xs font-semibold text-sky-300">
                    01. Inline Editing &amp; Custom Columns
                  </h4>
                  <ul className="space-y-1.5 text-[11px] text-slate-400 list-disc pl-4">
                    <li>Click any editable cell (Code, Name, MSL / Elevation, Temp °C, Notes, or custom columns) to edit values directly; press Enter or click away to save.</li>
                    <li>Click + Add Field and select Number to create quantitative fields usable in Spatial Analyst.</li>
                    <li>Use the layer tabs (Waypoints, Traces, Polygons) at the top of the table to switch tables anytime.</li>
                  </ul>
                </div>

                <div className="p-3.5 rounded bg-[#111722] border border-slate-800 space-y-1.5">
                  <h4 className="font-display text-xs font-semibold text-amber-300">
                    02. Field Calculator &amp; Summary Stats
                  </h4>
                  <ul className="space-y-1.5 text-[11px] text-slate-400 list-disc pl-4">
                    <li>Open Field Calc to batch-populate columns using Geometry metrics (Area m²/ha/acres, Perimeter, Distance, Lat/Lng, MSL/Elevation, Temp °C, Row Sequence), constant fills, or linear scaling (x * k + b).</li>
                    <li>Select any numeric column in the bottom footer to inspect n, min, max, mean, sum, and standard deviation (σ).</li>
                    <li>Click CSV to export the filtered table, or Crosshair on any row to zoom directly to that feature on the map.</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {section === 'workflows' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-3.5 rounded bg-[#111722] border border-slate-800 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-display font-semibold text-rose-300">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Waypoints, GPS &amp; Location Search</span>
                </div>
                <ul className="space-y-1.5 text-[11px] text-slate-400 list-disc pl-4">
                  <li>Use Mark GPS, Click Map, or Import KML (.kml/.kmz) to log stations with MSL / Elevation (m) and Temperature (°C), or long-press / double-tap any waypoint to customize pin style.</li>
                  <li>Use the map Search bar to locate places by name or coordinates (DD, DMS, UTM) and save them as waypoints.</li>
                </ul>
              </div>

              <div className="p-3.5 rounded bg-[#111722] border border-slate-800 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-display font-semibold text-emerald-300">
                  <Compass className="w-3.5 h-3.5" />
                  <span>Polygons, Draw Line (Roads/Rivers) &amp; Tracing</span>
                </div>
                <ul className="space-y-1.5 text-[11px] text-slate-400 list-disc pl-4">
                  <li>Use Draw Line (Road, River, Canal, Trail, Pipeline, Boundary) to measure linear features with segment lengths, bearings &amp; sinuosity, or close any path to a Survey Polygon.</li>
                  <li>Digitize Survey Polygons, Cut / Join boundaries, or enable Road Network ON (All Curves) to snap routes cleanly along road curves; double-click or long-press to style directly.</li>
                </ul>
              </div>

              <div className="p-3.5 rounded bg-[#111722] border border-slate-800 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-display font-semibold text-sky-300">
                  <Layers className="w-3.5 h-3.5" />
                  <span>Georeferenced Images, KML &amp; ArcGIS Shapefiles</span>
                </div>
                <ul className="space-y-1.5 text-[11px] text-slate-400 list-disc pl-4">
                  <li>Import drone/scanned map images via Image Map Overlays and align them with Ground Control Points (GCPs), World Files, or manual bounds.</li>
                  <li>Import KML/KMZ directly to Waypoints, or load ArcGIS shapefiles (.zip or .shp/.dbf/.prj/.cpg) and FeatureServer URLs with automatic coordinate reprojection.</li>
                </ul>
              </div>

              <div className="p-3.5 rounded bg-[#111722] border border-slate-800 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-display font-semibold text-purple-300">
                  <Download className="w-3.5 h-3.5" />
                  <span>Map Drawing &amp; GIS Exports</span>
                </div>
                <ul className="space-y-1.5 text-[11px] text-slate-400 list-disc pl-4">
                  <li>Use Draw on the map for freehand sketches, arrows, boxes, circles, and areas, then save strokes directly to Survey Polygons/Tracks.</li>
                  <li>Export surveys as GeoJSON, KML, GPX, CSV, or Spatial Analyst ASCII Grids (.asc) and Contours (.geojson).</li>
                </ul>
              </div>
            </div>
          )}
          {section === 'brochure' && (
            <div className="space-y-4">
              {/* Top Brochure Action & Specification Summary */}
              <div className="p-4 rounded bg-[#111722] border border-slate-800 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-sm font-display font-bold text-white">
                    <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Complete Fields &amp; Subfields Design Brochure</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
                    Architectural specification documenting every data model field, UI subfield,
                    enumeration, calculation rule, and export format across all application modules.
                  </p>
                  <div className="text-[11px] font-mono-tabular text-slate-400 flex flex-wrap items-center gap-2 pt-0.5">
                    <span>{brochureStats.totalChapters} Modules</span>
                    <span aria-hidden="true">·</span>
                    <span>{brochureStats.totalGroups} Subsystems</span>
                    <span aria-hidden="true">·</span>
                    <span>{brochureStats.totalFields} Fields</span>
                    <span aria-hidden="true">·</span>
                    <span>{brochureStats.totalSubfields} Subfields</span>
                    <span aria-hidden="true">·</span>
                    <span>A4 Vector PDF</span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={handleDownloadBrochurePdf}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {downloadingPdf ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>Download Brochure (PDF)</span>
                </button>
              </div>

              {pdfDownloadNotice && (
                <div className="px-3.5 py-2 rounded bg-emerald-950/40 border border-emerald-500/40 flex items-center gap-2 text-xs text-emerald-200">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{pdfDownloadNotice}</span>
                </div>
              )}

              {/* Search Fields & Subfields */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={brochureQuery}
                  onChange={(e) => setBrochureQuery(e.target.value)}
                  placeholder="Filter specification by module, field name, enum value, or subfield..."
                  className="w-full pl-9 pr-3 py-2 rounded bg-[#07090E] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* Chapter Reference List */}
              {(() => {
                const q = brochureQuery.trim().toLowerCase();
                const filteredSections = BROCHURE_SECTIONS.map((sec) => {
                  if (!q) return sec;
                  const secMatch =
                    sec.title.toLowerCase().includes(q) ||
                    sec.overview.toLowerCase().includes(q);
                  if (secMatch) return sec;
                  const matchingGroups = sec.groups
                    .map((g) => {
                      const grpMatch =
                        g.groupTitle.toLowerCase().includes(q) ||
                        g.uiLocation.toLowerCase().includes(q);
                      if (grpMatch) return g;
                      const matchingFields = g.fields.filter(
                        (f) =>
                          f.name.toLowerCase().includes(q) ||
                          f.label.toLowerCase().includes(q) ||
                          f.typeAndValues.toLowerCase().includes(q) ||
                          f.description.toLowerCase().includes(q) ||
                          f.subfields.some((sf) => sf.toLowerCase().includes(q))
                      );
                      return matchingFields.length > 0 ? { ...g, fields: matchingFields } : null;
                    })
                    .filter((g): g is NonNullable<typeof g> => g !== null);
                  return matchingGroups.length > 0 ? { ...sec, groups: matchingGroups } : null;
                }).filter((s): s is NonNullable<typeof s> => s !== null);

                if (filteredSections.length === 0) {
                  return (
                    <div className="p-6 rounded bg-[#111722] border border-slate-800 text-center text-xs text-slate-400">
                      No fields or subfields matched &ldquo;{brochureQuery}&rdquo;. Clear the filter or download the full PDF brochure above.
                    </div>
                  );
                }

                return (
                  <div className="space-y-3">
                    {filteredSections.map((sec) => {
                      const isExpanded = Boolean(q) || expandedChapterId === sec.id;
                      const fieldTotal = sec.groups.reduce((s, g) => s + g.fields.length, 0);
                      const subTotal = sec.groups.reduce(
                        (s, g) => s + g.fields.reduce((a, f) => a + f.subfields.length, 0),
                        0
                      );

                      return (
                        <div
                          key={sec.id}
                          className="rounded bg-[#111722] border border-slate-800 overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedChapterId((prev) => (prev === sec.id ? '' : sec.id))
                            }
                            className="w-full px-3.5 py-2.5 bg-[#0E131D] hover:bg-slate-900/60 flex items-center justify-between gap-3 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="font-mono-tabular text-[11px] font-bold px-1.5 py-0.5 rounded text-white shrink-0"
                                style={{ backgroundColor: sec.accentHex }}
                              >
                                {sec.chapter}
                              </span>
                              <div className="min-w-0">
                                <div className="font-display text-xs sm:text-sm font-semibold text-white truncate">
                                  {sec.title}
                                </div>
                                <div className="text-[11px] text-slate-400 truncate">
                                  {sec.overview}
                                </div>
                              </div>
                            </div>
                            <div className="text-[11px] font-mono-tabular text-slate-400 whitespace-nowrap shrink-0">
                              {fieldTotal} fields · {subTotal} subfields
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="divide-y divide-slate-800 border-t border-slate-800">
                              {sec.groups.map((grp) => (
                                <div key={grp.groupTitle} className="p-3.5 space-y-2.5">
                                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                                    <h4 className="font-display text-xs font-semibold text-slate-100">
                                      {grp.groupTitle}
                                    </h4>
                                    <span className="text-[11px] text-sky-300">
                                      {grp.uiLocation}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-400">{grp.summary}</p>
                                  <div className="overflow-x-auto border border-slate-800 rounded bg-[#07090E]">
                                    <table className="w-full text-left text-[11px] border-collapse">
                                      <thead className="bg-[#0B0E17] text-slate-400 border-b border-slate-800">
                                        <tr>
                                          <th className="px-2.5 py-1.5 font-medium w-[24%]">
                                            Field
                                          </th>
                                          <th className="px-2.5 py-1.5 font-medium w-[38%]">
                                            Type &amp; Subfields
                                          </th>
                                          <th className="px-2.5 py-1.5 font-medium w-[38%]">
                                            Detailed Behavior
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-800/70 align-top">
                                        {grp.fields.map((f) => (
                                          <tr key={f.name} className="hover:bg-slate-900/40">
                                            <td className="px-2.5 py-2">
                                              <div className="font-mono-tabular font-semibold text-slate-100">
                                                {f.name}
                                              </div>
                                              <div className="text-[10px] text-emerald-300 mt-0.5">
                                                {f.label}
                                              </div>
                                            </td>
                                            <td className="px-2.5 py-2 space-y-1">
                                              <div className="font-medium text-slate-200">
                                                {f.typeAndValues}
                                              </div>
                                              <ul className="list-disc pl-4 space-y-0.5 text-slate-400">
                                                {f.subfields.map((sf) => (
                                                  <li key={sf}>{sf}</li>
                                                ))}
                                              </ul>
                                            </td>
                                            <td className="px-2.5 py-2 text-slate-300 leading-relaxed">
                                              {f.description}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-slate-800 bg-[#0E131D] flex flex-wrap items-center justify-between gap-2 shrink-0 text-[11px] text-slate-400">
          <div className="flex items-center gap-1.5 min-w-0">
            <BookOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="truncate">
              Tip: All Spatial Analyst tools also launch directly from any Attribute Table.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={downloadingPdf}
              onClick={handleDownloadBrochurePdf}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-xs font-medium text-emerald-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {downloadingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>Design Brochure PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
