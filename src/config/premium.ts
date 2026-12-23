export const APP_BRAND = {
  fullName: 'TerraNavGPS Premium',
  shortName: 'TerraNavGPS',
  tagline: 'Handheld GPS Field Survey & GIS Mapping',
  copyright: 'TerraNavGPS Premium',
} as const;

export const PREMIUM_CONFIG = {
  currency: 'INR',
  currencySymbol: '₹',
  priceAmount: 299,
  priceDisplay: '₹299',
  billingModel: 'One-time lifetime payment',
  billingShort: 'Lifetime · One-time',
  freeTierName: 'Free Access',
  premiumTierName: 'Premium Lifetime',
  skuId: 'terranavgps_premium_lifetime',
  playBillingPaymentMethod: 'https://play.google.com/billing',
} as const;

export type PremiumFeatureId =
  | 'offline_tile_download'
  | 'shapefile_export'
  | 'map_layout_pdf'
  | 'spatial_analyst'
  | 'land_use_analysis'
  | 'custom_symbology'
  | 'georef_overlays'
  | 'cloud_sync';

export interface PlanFeatureItem {
  id: string;
  label: string;
  detail: string;
  tier: 'free' | 'premium';
}

export const PLAN_FEATURES: PlanFeatureItem[] = [
  {
    id: 'live_gps',
    label: 'Live GPS Receiver & Telemetry',
    detail: 'Coordinates (DD / DMS / UTM), accuracy, speed, bearing & elevation',
    tier: 'free',
  },
  {
    id: 'waypoints_basic',
    label: 'Waypoints, Polygons & Track Recording',
    detail: 'Capture pins, draw land parcels, and record breadcrumb GPS routes',
    tier: 'free',
  },
  {
    id: 'dual_maps',
    label: 'Google Maps, Satellite, OSM & Topo',
    detail: 'Switch between road, hybrid satellite, terrain, and open maps',
    tier: 'free',
  },
  {
    id: 'basic_export',
    label: 'Local Storage & Basic GeoJSON / GPX / KML / CSV',
    detail: 'Save survey data offline on device and export standard field formats',
    tier: 'free',
  },
  {
    id: 'offline_tile_download',
    label: 'Offline Map Area Caching',
    detail: 'Pre-download map tile regions for zero-signal field surveys',
    tier: 'premium',
  },
  {
    id: 'shapefile_export',
    label: 'Esri Shapefile (.SHP/.DBF/.PRJ) Import & Export',
    detail: 'Full GIS archive import, save, and ZIP export for ArcGIS & QGIS',
    tier: 'premium',
  },
  {
    id: 'map_layout_pdf',
    label: 'Print-Ready Map Layout Composer (PDF / SVG / JPEG)',
    detail: 'Cartographic titles, legends, scale bars, and north arrow exports',
    tier: 'premium',
  },
  {
    id: 'spatial_analyst',
    label: 'Spatial Analyst & Contour Generation',
    detail: 'Interpolated rasters, IDW heatmaps, and topographic contour lines',
    tier: 'premium',
  },
  {
    id: 'land_use_analysis',
    label: 'Polygon Land-Use & Feature Analysis',
    detail: 'Cross-check buildings, roads, trees, farmland, and water inside parcels',
    tier: 'premium',
  },
  {
    id: 'custom_symbology',
    label: 'Advanced Layer Symbology & Attribute Tables',
    detail: 'Rule-based styling, custom schemas, and spreadsheet-style editing',
    tier: 'premium',
  },
  {
    id: 'georef_overlays',
    label: 'Georeferenced Image Overlays (GCPs)',
    detail: 'Pin scanned maps, drone stills, and cadastral sheets over live imagery',
    tier: 'premium',
  },
  {
    id: 'cloud_sync',
    label: 'Real-Time Cloud Sync Backup',
    detail: 'Sync waypoints, polygons, and tracks securely across devices',
    tier: 'premium',
  },
];
