import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Building2,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  Image as ImageIcon,
  Layers,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Mountain,
  Navigation,
  PenTool,
  Pentagon,
  Route,
  Signpost,
  Tag,
  X,
} from 'lucide-react';
import type { LiveMapBlendLayer, MapLayerId, MapLayerVisibility } from '../types/gis';

interface MapLayersPopoverProps {
  engine: 'google' | 'osm';
  activeLayer: MapLayerId;
  onChangeLayer: (layer: MapLayerId) => void;
  layerVisibility: MapLayerVisibility;
  onChangeLayerVisibility: (next: MapLayerVisibility) => void;
  liveBlendLayer?: LiveMapBlendLayer;
  liveBlendOpacity?: number;
  onChangeLiveBlendLayer?: (layer: LiveMapBlendLayer) => void;
  onChangeLiveBlendOpacity?: (opacity: number) => void;
  livePoiCount?: number;
  livePoiLoading?: boolean;
  zoomLevel?: number;
  counts: {
    waypoints: number;
    polygons: number;
    visiblePolygons: number;
    tracks: number;
    visibleTracks: number;
    drawings: number;
    imageOverlays: number;
    visibleImageOverlays: number;
    hasSpatialOverlay: boolean;
    spatialTitle?: string;
  };
  hasGpsFix: boolean;
  onOpenLayerPanel?: (target: 'waypoints' | 'polygons' | 'tracks' | 'overlays' | 'spatial') => void;
  onSwitchEngine?: () => void;
  compact?: boolean;
  align?: 'left' | 'right' | 'responsive';
}

const GOOGLE_BASEMAPS: { id: MapLayerId; label: string; icon: React.ReactNode }[] = [
  { id: 'street', label: 'Road', icon: <MapIcon className="w-3 h-3" /> },
  { id: 'satellite', label: 'Satellite', icon: <Globe className="w-3 h-3" /> },
  { id: 'terrain', label: 'Terrain', icon: <Mountain className="w-3 h-3" /> },
];

const OSM_BASEMAPS: { id: MapLayerId; label: string; icon: React.ReactNode }[] = [
  { id: 'street', label: 'Street', icon: <MapIcon className="w-3 h-3" /> },
  { id: 'satellite', label: 'Satellite', icon: <Globe className="w-3 h-3" /> },
  { id: 'terrain', label: 'Terrain', icon: <Mountain className="w-3 h-3" /> },
  { id: 'topo', label: 'Topo', icon: <Layers className="w-3 h-3" /> },
];

const MASTER_KEYS: (keyof MapLayerVisibility)[] = [
  'waypoints',
  'polygons',
  'tracks',
  'drawings',
  'imageOverlays',
  'spatialOverlay',
  'gpsMarker',
];

export const MapLayersPopover: React.FC<MapLayersPopoverProps> = ({
  engine,
  activeLayer,
  onChangeLayer,
  layerVisibility,
  onChangeLayerVisibility,
  liveBlendLayer = 'none',
  liveBlendOpacity = 0.5,
  onChangeLiveBlendLayer,
  onChangeLiveBlendOpacity,
  livePoiCount = 0,
  livePoiLoading = false,
  zoomLevel = 12,
  counts,
  hasGpsFix,
  onOpenLayerPanel,
  onSwitchEngine,
  compact = false,
  align = 'left',
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (ev: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const activeCount = MASTER_KEYS.filter((k) => layerVisibility[k]).length;
  const totalCount = MASTER_KEYS.length;
  const hasHiddenLayers = activeCount < totalCount || !layerVisibility.waypointLabels;

  const toggleKey = (key: keyof MapLayerVisibility) => {
    onChangeLayerVisibility({
      ...layerVisibility,
      [key]: !layerVisibility[key],
    });
  };

  const handleShowAll = () => {
    onChangeLayerVisibility({
      gpsMarker: true,
      waypoints: true,
      waypointLabels: true,
      polygons: true,
      tracks: true,
      drawings: true,
      imageOverlays: true,
      spatialOverlay: true,
      liveRoads: layerVisibility.liveRoads,
      liveLocations: layerVisibility.liveLocations,
      livePoiInfo: layerVisibility.livePoiInfo,
    });
  };

  const handleBasemapOnly = () => {
    onChangeLayerVisibility({
      gpsMarker: true,
      waypoints: false,
      waypointLabels: false,
      polygons: false,
      tracks: false,
      drawings: false,
      imageOverlays: false,
      spatialOverlay: false,
      liveRoads: false,
      liveLocations: false,
      livePoiInfo: false,
    });
    onChangeLiveBlendLayer?.('none');
  };

  const activeLiveOverlapsCount =
    (layerVisibility.liveRoads ? 1 : 0) +
    (layerVisibility.liveLocations ? 1 : 0) +
    (layerVisibility.livePoiInfo ? 1 : 0) +
    (liveBlendLayer !== 'none' ? 1 : 0);

  const basemaps = engine === 'google' ? GOOGLE_BASEMAPS : OSM_BASEMAPS;

  const formatCount = (visibleCount: number, total: number, singular: string) => {
    if (total === 0) return `0 ${singular}`;
    if (visibleCount < total) return `${visibleCount}/${total} active`;
    return `${total} ${singular}`;
  };

  return (
    <div ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="Show / Hide Map Layers (Waypoints, Polygons, Tracks, Drawings, Overlays, Spatial Raster)"
        className={`inline-flex items-center gap-1 ${
          compact
            ? 'h-7 px-1.5 text-[10px]'
            : 'px-2 py-1 sm:px-2.5 text-[11px] sm:text-xs'
        } font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
          open
            ? 'bg-sky-600 border-sky-400 text-white'
            : hasHiddenLayers
              ? 'bg-amber-500/20 border-amber-400/60 text-amber-200 hover:bg-amber-500/30'
              : 'bg-slate-800/80 border-slate-700 text-slate-200 hover:bg-slate-700 hover:text-white'
        }`}
      >
        <Layers className="w-3.5 h-3.5" />
        <span>Layers</span>
        <span
          className={`px-1 rounded text-[9px] font-mono-tabular ${
            open
              ? 'bg-black/25 text-white'
              : hasHiddenLayers
                ? 'bg-amber-400/20 text-amber-200'
                : 'bg-slate-900/90 text-sky-300'
          }`}
        >
          {activeCount}/{totalCount}
          {activeLiveOverlapsCount > 0 ? `+${activeLiveOverlapsCount}` : ''}
        </span>
        <ChevronDown className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <>
          <div
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
            className="md:hidden fixed inset-0 z-[1080] bg-black/55"
          />
          <div
            onClick={(e) => e.stopPropagation()}
            className={`fixed inset-x-2 top-12 mx-auto max-w-md max-h-[82dvh] z-[1090] md:absolute md:inset-x-auto md:top-full md:mx-0 md:max-w-none md:mt-1.5 md:z-[520] md:w-80 md:max-h-[68dvh] ${
              align === 'left' ? 'md:left-0' : 'md:right-0'
            } flex flex-col rounded-lg bg-[#0B0E17]/97 border border-slate-700 shadow-2xl backdrop-blur-md text-xs overflow-hidden`}
          >
            {/* Header */}
            <div className="px-3 py-2 border-b border-slate-800 bg-[#101624] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5 font-display font-semibold text-slate-100 min-w-0">
                <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span className="sm:hidden truncate">Layers</span>
                <span className="hidden sm:inline truncate">Show Map Layers</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleShowAll}
                  className="px-1.5 py-0.5 rounded bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/35 text-[10px] font-medium whitespace-nowrap cursor-pointer"
                >
                  Show All
                </button>
                <button
                  type="button"
                  onClick={handleBasemapOnly}
                  className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 text-[10px] font-medium whitespace-nowrap cursor-pointer"
                >
                  Basemap Only
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close layers menu"
                  className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto p-2.5 space-y-3">
              {/* Basemap Section */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 truncate">
                    Basemap ({engine === 'google' ? 'Google' : 'Satellite / OSM / Topo'})
                  </span>
                  {onSwitchEngine && (
                    <button
                      type="button"
                      onClick={onSwitchEngine}
                      className="inline-flex items-center gap-1 text-[10px] text-sky-300 hover:text-sky-200 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {engine === 'google' ? (
                        <>
                          <HardDrive className="w-3 h-3 text-amber-400" />
                          <span>Use OSM / Topo</span>
                        </>
                      ) : (
                        <>
                          <Globe className="w-3 h-3 text-emerald-400" />
                          <span>Switch Google</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
                <div
                  className={`grid ${
                    basemaps.length === 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
                  } gap-1`}
                >
                  {basemaps.map((bm) => {
                    const selected = activeLayer === bm.id;
                    return (
                      <button
                        key={bm.id}
                        type="button"
                        onClick={() => onChangeLayer(bm.id)}
                        className={`min-w-0 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                          selected
                            ? 'bg-sky-600 border-sky-400 text-white'
                            : 'bg-[#111722] border-slate-800 text-slate-300 hover:bg-slate-800 hover:text-white'
                        }`}
                      >
                        {bm.icon}
                        <span className="truncate">{bm.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live Map Overlaps: Roads, Locations, POI Info & Hybrid Blend */}
              <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-sky-300 truncate">
                    Live Map Overlaps
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {activeLiveOverlapsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          onChangeLayerVisibility({
                            ...layerVisibility,
                            liveRoads: false,
                            liveLocations: false,
                            livePoiInfo: false,
                          });
                          onChangeLiveBlendLayer?.('none');
                        }}
                        className="text-[10px] text-slate-400 hover:text-slate-200 hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onChangeLayerVisibility({
                          ...layerVisibility,
                          liveRoads: true,
                          liveLocations: true,
                          livePoiInfo: true,
                        })
                      }
                      className="text-[10px] text-emerald-300 hover:text-emerald-200 hover:underline cursor-pointer"
                    >
                      Enable All Info
                    </button>
                  </div>
                </div>

                <LayerToggleRow
                  active={layerVisibility.liveRoads}
                  onToggle={() => toggleKey('liveRoads')}
                  icon={<Signpost className="w-3.5 h-3.5 text-amber-300" />}
                  swatchBg="bg-amber-500/15 border-amber-500/40"
                  title="Roads & Highways"
                  subtitle="Live road network overlay"
                />

                <LayerToggleRow
                  active={layerVisibility.liveLocations}
                  onToggle={() => toggleKey('liveLocations')}
                  icon={<Navigation className="w-3.5 h-3.5 text-sky-300" />}
                  swatchBg="bg-sky-500/15 border-sky-500/40"
                  title="Locations & Boundaries"
                  subtitle="Cities, streets, towns & labels"
                />

                <LayerToggleRow
                  active={layerVisibility.livePoiInfo}
                  onToggle={() => toggleKey('livePoiInfo')}
                  icon={<Building2 className="w-3.5 h-3.5 text-emerald-300" />}
                  swatchBg="bg-emerald-500/15 border-emerald-500/40"
                  title="Live Places & Map Info"
                  subtitle={
                    !layerVisibility.livePoiInfo
                      ? 'Hospitals, schools, fuel & details'
                      : zoomLevel < 12
                        ? 'Zoom in (Z12+) to load places'
                        : livePoiLoading
                          ? 'Loading live map info...'
                          : `${livePoiCount} live places visible`
                  }
                />

                {engine === 'osm' && onChangeLiveBlendLayer && (
                  <div className="rounded-md border border-slate-800 bg-[#0D1320] p-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold text-slate-300">
                        Overlap Second Map Layer
                      </span>
                      {liveBlendLayer !== 'none' && (
                        <span className="text-[10px] font-mono-tabular text-sky-300">
                          {Math.round(liveBlendOpacity * 100)}%
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {(
                        [
                          { id: 'none', label: 'Off' },
                          { id: 'street', label: 'Street' },
                          { id: 'satellite', label: 'Sat' },
                          { id: 'terrain', label: 'Terr' },
                          { id: 'topo', label: 'Topo' },
                        ] as { id: LiveMapBlendLayer; label: string }[]
                      ).map((opt) => {
                        const selected = liveBlendLayer === opt.id;
                        const isSameAsBase = opt.id !== 'none' && opt.id === activeLayer;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={isSameAsBase}
                            onClick={() => onChangeLiveBlendLayer(opt.id)}
                            title={
                              isSameAsBase
                                ? 'Already selected as primary basemap'
                                : opt.id === 'none'
                                  ? 'No secondary map overlap'
                                  : `Overlap ${opt.label} onto active map`
                            }
                            className={`px-1 py-1 rounded border text-[10px] font-medium transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                              selected
                                ? 'bg-sky-600 border-sky-400 text-white'
                                : 'bg-[#111722] border-slate-800 text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                    {liveBlendLayer !== 'none' && onChangeLiveBlendOpacity && (
                      <div className="flex items-center gap-2 pt-0.5">
                        <span className="text-[10px] text-slate-400 shrink-0">Opacity</span>
                        <input
                          type="range"
                          min={15}
                          max={85}
                          step={5}
                          value={Math.round(liveBlendOpacity * 100)}
                          onChange={(e) => onChangeLiveBlendOpacity(Number(e.target.value) / 100)}
                          className="flex-1 accent-sky-500 h-1.5 cursor-pointer"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

            {/* Feature Layers Section */}
            <div className="space-y-1 pt-1 border-t border-slate-800/80">
              <div className="px-0.5 text-[10px] uppercase tracking-wider font-semibold text-slate-400">
                Survey & Overlay Layers
              </div>

              {/* Waypoints */}
              <LayerToggleRow
                active={layerVisibility.waypoints}
                onToggle={() => toggleKey('waypoints')}
                icon={<MapPin className="w-3.5 h-3.5 text-rose-400" />}
                swatchBg="bg-rose-500/15 border-rose-500/40"
                title="Waypoints"
                subtitle={formatCount(counts.waypoints, counts.waypoints, 'pts')}
                onOpenPanel={
                  onOpenLayerPanel
                    ? () => {
                        onOpenLayerPanel('waypoints');
                        setOpen(false);
                      }
                    : undefined
                }
              />

              {/* Waypoint Code Labels (child row) */}
              <div className="pl-5">
                <LayerToggleRow
                  active={layerVisibility.waypoints && layerVisibility.waypointLabels}
                  disabled={!layerVisibility.waypoints}
                  onToggle={() => toggleKey('waypointLabels')}
                  icon={<Tag className="w-3 h-3 text-rose-300" />}
                  swatchBg="bg-slate-800/80 border-slate-700"
                  title="Waypoint Code Labels"
                  subtitle={layerVisibility.waypoints ? 'Pin code badges' : 'Enable waypoints first'}
                  compactRow
                />
              </div>

              {/* Polygons */}
              <LayerToggleRow
                active={layerVisibility.polygons}
                onToggle={() => toggleKey('polygons')}
                icon={<Pentagon className="w-3.5 h-3.5 text-emerald-400" />}
                swatchBg="bg-emerald-500/15 border-emerald-500/40"
                title="Survey Polygons"
                subtitle={formatCount(counts.visiblePolygons, counts.polygons, 'areas')}
                onOpenPanel={
                  onOpenLayerPanel
                    ? () => {
                        onOpenLayerPanel('polygons');
                        setOpen(false);
                      }
                    : undefined
                }
              />

              {/* Tracks / Polylines */}
              <LayerToggleRow
                active={layerVisibility.tracks}
                onToggle={() => toggleKey('tracks')}
                icon={<Route className="w-3.5 h-3.5 text-orange-400" />}
                swatchBg="bg-orange-500/15 border-orange-500/40"
                title="Tracks & Polylines"
                subtitle={formatCount(counts.visibleTracks, counts.tracks, 'lines')}
                onOpenPanel={
                  onOpenLayerPanel
                    ? () => {
                        onOpenLayerPanel('tracks');
                        setOpen(false);
                      }
                    : undefined
                }
              />

              {/* Map Drawings */}
              <LayerToggleRow
                active={layerVisibility.drawings}
                onToggle={() => toggleKey('drawings')}
                icon={<PenTool className="w-3.5 h-3.5 text-amber-300" />}
                swatchBg="bg-amber-500/15 border-amber-500/40"
                title="Map Drawings & Sketches"
                subtitle={formatCount(counts.drawings, counts.drawings, 'strokes')}
              />

              {/* Georeferenced Image Overlays */}
              <LayerToggleRow
                active={layerVisibility.imageOverlays}
                onToggle={() => toggleKey('imageOverlays')}
                icon={<ImageIcon className="w-3.5 h-3.5 text-sky-400" />}
                swatchBg="bg-sky-500/15 border-sky-500/40"
                title="Image Map Overlays"
                subtitle={formatCount(counts.visibleImageOverlays, counts.imageOverlays, 'maps')}
                onOpenPanel={
                  onOpenLayerPanel
                    ? () => {
                        onOpenLayerPanel('overlays');
                        setOpen(false);
                      }
                    : undefined
                }
              />

              {/* Spatial Analyst Surface */}
              <LayerToggleRow
                active={layerVisibility.spatialOverlay}
                onToggle={() => toggleKey('spatialOverlay')}
                icon={<Activity className="w-3.5 h-3.5 text-teal-300" />}
                swatchBg="bg-teal-500/15 border-teal-500/40"
                title="Spatial Analyst Raster"
                subtitle={
                  counts.hasSpatialOverlay
                    ? counts.spatialTitle || 'Interpolated surface'
                    : 'No raster generated'
                }
                onOpenPanel={
                  onOpenLayerPanel
                    ? () => {
                        onOpenLayerPanel('spatial');
                        setOpen(false);
                      }
                    : undefined
                }
              />

              {/* GPS Marker & Accuracy */}
              <LayerToggleRow
                active={layerVisibility.gpsMarker}
                onToggle={() => toggleKey('gpsMarker')}
                icon={<LocateFixed className="w-3.5 h-3.5 text-cyan-400" />}
                swatchBg="bg-cyan-500/15 border-cyan-500/40"
                title="GPS Position & Accuracy"
                subtitle={hasGpsFix ? 'Live fix marker & ring' : 'Waiting for GPS fix'}
              />
            </div>
          </div>
        </div>
        </>
      )}
    </div>
  );
};

interface LayerToggleRowProps {
  active: boolean;
  disabled?: boolean;
  onToggle: () => void;
  icon: React.ReactNode;
  swatchBg: string;
  title: string;
  subtitle: string;
  onOpenPanel?: () => void;
  compactRow?: boolean;
}

const LayerToggleRow: React.FC<LayerToggleRowProps> = ({
  active,
  disabled = false,
  onToggle,
  icon,
  swatchBg,
  title,
  subtitle,
  onOpenPanel,
  compactRow = false,
}) => {
  return (
    <div
      className={`flex items-center justify-between gap-2 rounded-md border px-2 ${
        compactRow ? 'py-1' : 'py-1.5'
      } transition-colors ${
        disabled
          ? 'bg-[#0E131E]/60 border-slate-800/60 opacity-50'
          : active
            ? 'bg-[#111724] border-slate-700/80'
            : 'bg-[#0C1019] border-slate-800/70 opacity-75'
      }`}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={onToggle}
        className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer disabled:cursor-not-allowed"
      >
        <span
          className={`shrink-0 flex items-center justify-center rounded border ${
            compactRow ? 'w-5 h-5' : 'w-6 h-6'
          } ${swatchBg}`}
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div
            className={`font-medium truncate ${
              compactRow ? 'text-[11px]' : 'text-xs'
            } ${active && !disabled ? 'text-slate-100' : 'text-slate-400'}`}
          >
            {title}
          </div>
          <div className="text-[10px] text-slate-400 font-mono-tabular truncate">{subtitle}</div>
        </div>
      </button>

      <div className="flex items-center gap-1 shrink-0">
        {onOpenPanel && (
          <button
            type="button"
            onClick={onOpenPanel}
            title={`Open ${title} panel`}
            className="p-1 rounded text-slate-400 hover:text-sky-300 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <ExternalLink className="w-3 h-3" />
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={onToggle}
          title={active ? `Hide ${title}` : `Show ${title}`}
          aria-pressed={active}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed ${
            active && !disabled
              ? 'bg-sky-600/25 border border-sky-400/60 text-sky-200 hover:bg-sky-600/35'
              : 'bg-slate-800 border border-slate-700 text-slate-400 hover:text-slate-200'
          }`}
        >
          {active && !disabled ? (
            <>
              <Eye className="w-3 h-3" />
              <span>On</span>
            </>
          ) : (
            <>
              <EyeOff className="w-3 h-3" />
              <span>Off</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
