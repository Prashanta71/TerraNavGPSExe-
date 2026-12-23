import React from 'react';
import { X } from 'lucide-react';
import type {
  GpsTelemetry,
  MapDrawingStroke,
  MapLayerVisibility,
  RenderedImageOverlay,
  SpatialRasterOverlay,
  SurveyPolygon,
  SurveyTrack,
  Waypoint,
} from '../types/gis';
import { formatCompactArea, formatDistance } from '../utils/gisMath';
import {
  getSvgDashArray,
  isRoundCapLineStyle,
  resolveTrackStyleFromRule,
  resolveWaypointStyleFromRule,
  type LayerSymbologyRule,
  type SymbologyLayerTarget,
  type SymbologyMode,
} from '../utils/layerSymbology';
import { formatContourValue, getColorRampStops } from '../utils/spatialAnalysis';

interface LiveMapLegendPopoverProps {
  onClose: () => void;
  telemetry: GpsTelemetry;
  layerVisibility: MapLayerVisibility;
  waypoints: Waypoint[];
  polygons: SurveyPolygon[];
  tracks: SurveyTrack[];
  mapDrawings: MapDrawingStroke[];
  imageOverlays: RenderedImageOverlay[];
  spatialOverlay: SpatialRasterOverlay | null;
  waypointSymbologyRule?: LayerSymbologyRule | null;
  polygonSymbologyRule?: LayerSymbologyRule | null;
  trackSymbologyRule?: LayerSymbologyRule | null;
  centerCoords: { lat: number; lng: number };
  zoomLevel: number;
  onOpenSymbology?: (
    layer: SymbologyLayerTarget,
    mode?: SymbologyMode,
    featureId?: string | null
  ) => void;
}

export const LiveMapLegendPopover: React.FC<LiveMapLegendPopoverProps> = ({
  onClose,
  telemetry,
  layerVisibility,
  waypoints,
  polygons,
  tracks,
  mapDrawings,
  imageOverlays,
  spatialOverlay,
  waypointSymbologyRule = null,
  polygonSymbologyRule = null,
  trackSymbologyRule = null,
  centerCoords,
  zoomLevel,
  onOpenSymbology,
}) => {
  const showGps =
    layerVisibility.gpsMarker &&
    telemetry.latitude !== null &&
    telemetry.longitude !== null;
  const activeWaypoints = layerVisibility.waypoints ? waypoints : [];
  const activePolygons = layerVisibility.polygons
    ? polygons.filter((p) => p.visible !== false)
    : [];
  const activeTracks = layerVisibility.tracks
    ? tracks.filter((t) => t.visible !== false)
    : [];
  const activeDrawings = layerVisibility.drawings ? mapDrawings : [];
  const activeImages = layerVisibility.imageOverlays
    ? imageOverlays.filter((o) => o.visible)
    : [];
  const activeSpatial =
    layerVisibility.spatialOverlay && spatialOverlay && spatialOverlay.visible
      ? spatialOverlay
      : null;

  const activeLayerCount =
    (showGps ? 1 : 0) +
    (activeWaypoints.length > 0 ? 1 : 0) +
    (activePolygons.length > 0 ? 1 : 0) +
    (activeTracks.length > 0 ? 1 : 0) +
    (activeDrawings.length > 0 ? 1 : 0) +
    (activeImages.length > 0 ? 1 : 0) +
    (activeSpatial ? 1 : 0);

  const totalAreaSqM = activePolygons.reduce((sum, p) => sum + p.areaSqMeters, 0);
  const totalTrackM = activeTracks.reduce((sum, t) => sum + t.distanceMeters, 0);

  const singleWpColor =
    waypointSymbologyRule?.strokeMode === 'custom'
      ? waypointSymbologyRule.customStrokeColor
      : activeWaypoints[0]
        ? resolveWaypointStyleFromRule(activeWaypoints[0], waypointSymbologyRule).color
        : '#EF4444';

  const spatialRampStops = activeSpatial
    ? getColorRampStops(activeSpatial.colorRamp, Boolean(activeSpatial.reverseColorRamp))
    : null;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="fixed left-2 right-2 top-14 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-1.5 z-[520] sm:w-80 max-h-[70dvh] overflow-y-auto rounded-lg bg-[#0B0E17]/98 border border-slate-700 p-2.5 shadow-2xl backdrop-blur-md text-xs space-y-2.5"
    >
      {/* Top Close Header */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="font-display font-semibold text-slate-100 text-xs">
          Map Legend &amp; Info
        </span>
        <button
          type="button"
          onClick={onClose}
          title="Close Legend"
          className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Box 1: Framed Active Layers Legend Box */}
      <div className="rounded border border-slate-600/85 bg-[#07090E]/95 overflow-hidden">
        <div className="px-2.5 py-1.5 bg-[#111722] border-b border-slate-700/80 flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold tracking-wider uppercase text-sky-300">
            Legend
          </span>
          <span className="text-[10px] font-mono-tabular text-slate-400">
            {activeLayerCount} active
          </span>
        </div>

        <div className="p-2.5 space-y-2">
          {activeLayerCount === 0 ? (
            <p className="text-[11px] text-slate-400 leading-relaxed">
              No active layers on map yet. Add waypoints, polygons, lines, drawings, or image overlays and they will appear here automatically.
            </p>
          ) : (
            <>
              {showGps && (
                <div className="flex items-center gap-2 text-[11px] text-slate-200">
                  <svg width="18" height="14" viewBox="0 0 18 14" className="shrink-0">
                    <circle
                      cx="9"
                      cy="7"
                      r="5"
                      fill="#0EA5E9"
                      stroke="#FFFFFF"
                      strokeWidth="1.6"
                    />
                  </svg>
                  <span className="truncate">Current GPS Position</span>
                </div>
              )}

              {activeWaypoints.length > 0 && (() => {
                if (waypointSymbologyRule && waypointSymbologyRule.mode !== 'single') {
                  const wpClasses =
                    waypointSymbologyRule.mode === 'categorized'
                      ? waypointSymbologyRule.categories
                      : waypointSymbologyRule.graduatedClasses;
                  const shownClasses = wpClasses.slice(0, 12);
                  return (
                    <div className="pt-1 border-t border-slate-800/80 first:pt-0 first:border-t-0 space-y-1">
                      <div className="text-[10px] font-semibold text-slate-300 uppercase tracking-wide">
                        Waypoints ({activeWaypoints.length} · {waypointSymbologyRule.mode})
                      </div>
                      <div
                        className={
                          shownClasses.length > 2
                            ? 'grid grid-cols-2 gap-x-2.5 gap-y-1'
                            : 'space-y-1'
                        }
                      >
                        {shownClasses.map((cls, i) => (
                          <div key={i} className="flex items-center gap-1.5 min-w-0 text-[11px] text-slate-300">
                            <svg width="16" height="14" viewBox="0 0 16 14" className="shrink-0">
                              <circle
                                cx="8"
                                cy="7"
                                r="4.2"
                                fill={cls.color}
                                stroke="#FFFFFF"
                                strokeWidth="1.3"
                              />
                            </svg>
                            <span className="truncate">{cls.label}</span>
                          </div>
                        ))}
                      </div>
                      {wpClasses.length > shownClasses.length && (
                        <div className="text-[10px] text-slate-400">
                          + {wpClasses.length - shownClasses.length} more classes
                        </div>
                      )}
                    </div>
                  );
                }

                if (activeWaypoints.length === 1) {
                  const wp = activeWaypoints[0];
                  const wpLabel = wp.code
                    ? `${wp.code}${wp.name ? ` · ${wp.name}` : ''}`
                    : wp.name || 'Survey Waypoint';
                  return (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-200">
                      <div className="flex items-center gap-2 min-w-0">
                        <svg width="18" height="14" viewBox="0 0 18 14" className="shrink-0">
                          <circle
                            cx="9"
                            cy="7"
                            r="4.5"
                            fill={singleWpColor}
                            stroke="#FFFFFF"
                            strokeWidth="1.4"
                          />
                        </svg>
                        <span className="truncate">{wpLabel}</span>
                      </div>
                      <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                        (1)
                      </span>
                    </div>
                  );
                }

                const shownWps = activeWaypoints.slice(0, 12);
                return (
                  <div className="pt-1 border-t border-slate-800/80 first:pt-0 first:border-t-0 space-y-1">
                    <div className="text-[10px] font-semibold text-slate-300 uppercase tracking-wide">
                      Waypoints ({activeWaypoints.length})
                    </div>
                    <div
                      className={
                        shownWps.length > 2
                          ? 'grid grid-cols-2 gap-x-2.5 gap-y-1'
                          : 'space-y-1'
                      }
                    >
                      {shownWps.map((wp) => {
                        const wpColor = resolveWaypointStyleFromRule(
                          wp,
                          waypointSymbologyRule
                        ).color;
                        const wpLabel = wp.code
                          ? wp.name && wp.name !== wp.code
                            ? `${wp.code} · ${wp.name}`
                            : wp.code
                          : wp.name || 'Waypoint';
                        return (
                          <div
                            key={wp.id}
                            className="flex items-center gap-1.5 min-w-0 text-[11px] text-slate-200"
                          >
                            <svg width="16" height="14" viewBox="0 0 16 14" className="shrink-0">
                              <circle
                                cx="8"
                                cy="7"
                                r="4"
                                fill={wpColor}
                                stroke="#FFFFFF"
                                strokeWidth="1.2"
                              />
                            </svg>
                            <span className="truncate">{wpLabel}</span>
                          </div>
                        );
                      })}
                    </div>
                    {activeWaypoints.length > shownWps.length && (
                      <div className="text-[10px] text-slate-400">
                        + {activeWaypoints.length - shownWps.length} more waypoints
                      </div>
                    )}
                  </div>
                );
              })()}

              {activePolygons.length > 0 && (() => {
                if (polygonSymbologyRule && polygonSymbologyRule.mode !== 'single') {
                  const polyClasses =
                    polygonSymbologyRule.mode === 'categorized'
                      ? polygonSymbologyRule.categories
                      : polygonSymbologyRule.graduatedClasses;
                  const shownClasses = polyClasses.slice(0, 12);
                  return (
                    <div className="pt-1 border-t border-slate-800/80 first:pt-0 first:border-t-0 space-y-1">
                      <div className="text-[10px] font-semibold text-slate-300 uppercase tracking-wide">
                        Polygons ({activePolygons.length} · {polygonSymbologyRule.mode})
                      </div>
                      <div
                        className={
                          shownClasses.length > 2
                            ? 'grid grid-cols-2 gap-x-2.5 gap-y-1'
                            : 'space-y-1'
                        }
                      >
                        {shownClasses.map((cls, i) => (
                          <div key={i} className="flex items-center gap-1.5 min-w-0 text-[11px] text-slate-300">
                            <svg width="16" height="14" viewBox="0 0 16 14" className="shrink-0">
                              <rect
                                x="1.5"
                                y="2.5"
                                width="13"
                                height="9"
                                rx="1.5"
                                fill={cls.color}
                                fillOpacity={Math.max(0.45, polygonSymbologyRule.fillOpacity)}
                                stroke="#CBD5E1"
                                strokeWidth="1"
                              />
                            </svg>
                            <span className="truncate">{cls.label}</span>
                          </div>
                        ))}
                      </div>
                      {polyClasses.length > shownClasses.length && (
                        <div className="text-[10px] text-slate-400">
                          + {polyClasses.length - shownClasses.length} more classes
                        </div>
                      )}
                    </div>
                  );
                }

                const shownPolys = activePolygons.slice(0, 12);
                return (
                  <div className="pt-1 border-t border-slate-800/80 first:pt-0 first:border-t-0 space-y-1">
                    {activePolygons.length > 2 && (
                      <div className="text-[10px] font-semibold text-slate-300 uppercase tracking-wide">
                        Polygons ({activePolygons.length})
                      </div>
                    )}
                    <div
                      className={
                        shownPolys.length > 2
                          ? 'grid grid-cols-2 gap-x-2.5 gap-y-1'
                          : 'space-y-1'
                      }
                    >
                      {shownPolys.map((poly) => (
                        <div key={poly.id} className="flex items-center gap-1.5 min-w-0 text-[11px] text-slate-200">
                          <svg width="16" height="14" viewBox="0 0 16 14" className="shrink-0">
                            <rect
                              x="1.5"
                              y="2.5"
                              width="13"
                              height="9"
                              rx="1.5"
                              fill={poly.fillColor}
                              fillOpacity={Math.max(0.38, poly.fillOpacity)}
                              stroke={poly.strokeColor}
                              strokeWidth="1.3"
                            />
                          </svg>
                          <span className="truncate">{poly.name}</span>
                        </div>
                      ))}
                    </div>
                    {activePolygons.length > shownPolys.length && (
                      <div className="text-[10px] text-slate-400">
                        + {activePolygons.length - shownPolys.length} more polygons
                      </div>
                    )}
                  </div>
                );
              })()}

              {activeTracks.length > 0 && (() => {
                if (trackSymbologyRule && trackSymbologyRule.mode !== 'single') {
                  const trkClasses =
                    trackSymbologyRule.mode === 'categorized'
                      ? trackSymbologyRule.categories
                      : trackSymbologyRule.graduatedClasses;
                  const shownClasses = trkClasses.slice(0, 12);
                  return (
                    <div className="pt-1 border-t border-slate-800/80 first:pt-0 first:border-t-0 space-y-1">
                      <div className="text-[10px] font-semibold text-slate-300 uppercase tracking-wide">
                        Lines ({activeTracks.length} · {trackSymbologyRule.mode})
                      </div>
                      <div
                        className={
                          shownClasses.length > 2
                            ? 'grid grid-cols-2 gap-x-2.5 gap-y-1'
                            : 'space-y-1'
                        }
                      >
                        {shownClasses.map((cls, i) => {
                          const ls = cls.lineStyle ?? trackSymbologyRule.lineStyle ?? 'solid';
                          return (
                            <div key={i} className="flex items-center gap-1.5 min-w-0 text-[11px] text-slate-300">
                              <svg width="18" height="10" viewBox="0 0 18 10" className="shrink-0">
                                <line
                                  x1="1"
                                  y1="5"
                                  x2="17"
                                  y2="5"
                                  stroke={cls.color}
                                  strokeWidth="2.3"
                                  strokeDasharray={getSvgDashArray(ls, 2.2)}
                                  strokeLinecap={isRoundCapLineStyle(ls) ? 'round' : 'butt'}
                                />
                              </svg>
                              <span className="truncate">{cls.label}</span>
                            </div>
                          );
                        })}
                      </div>
                      {trkClasses.length > shownClasses.length && (
                        <div className="text-[10px] text-slate-400">
                          + {trkClasses.length - shownClasses.length} more classes
                        </div>
                      )}
                    </div>
                  );
                }

                const shownTracks = activeTracks.slice(0, 12);
                return (
                  <div className="pt-1 border-t border-slate-800/80 first:pt-0 first:border-t-0 space-y-1">
                    {activeTracks.length > 2 && (
                      <div className="text-[10px] font-semibold text-slate-300 uppercase tracking-wide">
                        Lines ({activeTracks.length})
                      </div>
                    )}
                    <div
                      className={
                        shownTracks.length > 2
                          ? 'grid grid-cols-2 gap-x-2.5 gap-y-1'
                          : 'space-y-1'
                      }
                    >
                      {shownTracks.map((trk) => {
                        const trkStyle = resolveTrackStyleFromRule(trk, trackSymbologyRule);
                        return (
                          <div key={trk.id} className="flex items-center gap-1.5 min-w-0 text-[11px] text-slate-200">
                            <svg width="18" height="10" viewBox="0 0 18 10" className="shrink-0">
                              <line
                                x1="1"
                                y1="5"
                                x2="17"
                                y2="5"
                                stroke={trkStyle.color}
                                strokeWidth="2.3"
                                strokeDasharray={getSvgDashArray(trkStyle.lineStyle, 2.2)}
                                strokeLinecap={
                                  isRoundCapLineStyle(trkStyle.lineStyle) ? 'round' : 'butt'
                                }
                              />
                            </svg>
                            <span className="truncate">{trk.name}</span>
                          </div>
                        );
                      })}
                    </div>
                    {activeTracks.length > shownTracks.length && (
                      <div className="text-[10px] text-slate-400">
                        + {activeTracks.length - shownTracks.length} more lines
                      </div>
                    )}
                  </div>
                );
              })()}

              {activeDrawings.length > 0 && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-200">
                  <div className="flex items-center gap-2 min-w-0">
                    <svg width="20" height="10" viewBox="0 0 20 10" className="shrink-0">
                      <line
                        x1="1"
                        y1="5"
                        x2="19"
                        y2="5"
                        stroke="#FACC15"
                        strokeWidth="2.2"
                        strokeDasharray="3 2"
                      />
                    </svg>
                    <span className="truncate">Map Drawings</span>
                  </div>
                  <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                    ({activeDrawings.length})
                  </span>
                </div>
              )}

              {activeImages.length > 0 && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-200">
                  <div className="flex items-center gap-2 min-w-0">
                    <svg width="18" height="14" viewBox="0 0 18 14" className="shrink-0">
                      <rect
                        x="2"
                        y="2"
                        width="14"
                        height="10"
                        fill="none"
                        stroke="#38BDF8"
                        strokeWidth="1.4"
                        strokeDasharray="2.5 2"
                      />
                    </svg>
                    <span className="truncate">
                      {activeImages.length === 1
                        ? activeImages[0].name
                        : 'Image Map Overlays'}
                    </span>
                  </div>
                  {activeImages.length > 1 && (
                    <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                      ({activeImages.length})
                    </span>
                  )}
                </div>
              )}

              {activeSpatial && spatialRampStops && (
                <div className="pt-1 border-t border-slate-800/80 first:pt-0 first:border-t-0 space-y-1">
                  <div className="text-[10px] font-semibold text-slate-200 truncate">
                    {activeSpatial.title}
                  </div>
                  {activeSpatial.showRaster !== false ? (
                    <svg width="100%" height="10" viewBox="0 0 160 10" className="block rounded-xs">
                      <defs>
                        <linearGradient id="liveLegendSpatialRamp" x1="0%" y1="0%" x2="100%" y2="0%">
                          {spatialRampStops.map(([r, g, b], idx) => (
                            <stop
                              key={idx}
                              offset={`${Math.round((idx / (spatialRampStops.length - 1)) * 100)}%`}
                              stopColor={`rgb(${r},${g},${b})`}
                            />
                          ))}
                        </linearGradient>
                      </defs>
                      <rect
                        x="0"
                        y="1"
                        width="160"
                        height="8"
                        rx="1.5"
                        fill="url(#liveLegendSpatialRamp)"
                      />
                    </svg>
                  ) : (
                    <div className="flex items-center gap-2 text-[10px] text-amber-300">
                      <svg width="20" height="8" viewBox="0 0 20 8" className="shrink-0">
                        <line
                          x1="0"
                          y1="4"
                          x2="20"
                          y2="4"
                          stroke={activeSpatial.contourStyle === 'topo' ? '#9A3412' : '#FFFFFF'}
                          strokeWidth="2"
                        />
                      </svg>
                      <span>
                        {activeSpatial.contourIntervalStep
                          ? `ΔZ ${formatContourValue(
                              activeSpatial.contourIntervalStep,
                              activeSpatial.contourIntervalStep
                            )} ${activeSpatial.unitLabel}`.trim()
                          : 'Contour Lines'}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[10px] font-mono-tabular text-slate-400">
                    <span>
                      {activeSpatial.minValue.toFixed(1)} {activeSpatial.unitLabel}
                    </span>
                    <span>
                      {activeSpatial.maxValue.toFixed(1)} {activeSpatial.unitLabel}
                    </span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Box 2: Framed Map Information & Symbology Box */}
      <div className="rounded border border-slate-600/85 bg-[#07090E]/95 overflow-hidden">
        <div className="px-2.5 py-1.5 bg-[#111722] border-b border-slate-700/80 flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold tracking-wider uppercase text-slate-300">
            Map Information
          </span>
          <span className="text-[10px] font-mono-tabular text-slate-500">WGS 84</span>
        </div>

        <div className="p-2.5 space-y-1.5 text-[10.5px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Center:</span>
            <span className="font-mono-tabular text-slate-200">
              {centerCoords.lat.toFixed(4)}, {centerCoords.lng.toFixed(4)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Zoom / CRS:</span>
            <span className="font-mono-tabular text-slate-200">
              Z{zoomLevel} · EPSG:4326
            </span>
          </div>
          {totalAreaSqM > 0 && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Active Area:</span>
              <span className="font-mono-tabular text-emerald-300">
                {formatCompactArea(totalAreaSqM)}
              </span>
            </div>
          )}
          {totalTrackM > 0 && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Active Lines:</span>
              <span className="font-mono-tabular text-amber-300">
                {formatDistance(totalTrackM)}
              </span>
            </div>
          )}

          {onOpenSymbology && (
            <div className="pt-1.5 mt-1 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[10px]">
              <button
                type="button"
                onClick={() => onOpenSymbology('polygon', 'graduated')}
                className="text-teal-300 hover:underline cursor-pointer"
              >
                Polygons
              </button>
              <button
                type="button"
                onClick={() => onOpenSymbology('track', 'categorized')}
                className="text-amber-300 hover:underline cursor-pointer"
              >
                Lines
              </button>
              <button
                type="button"
                onClick={() => onOpenSymbology('waypoint', 'categorized')}
                className="text-rose-300 hover:underline cursor-pointer"
              >
                Waypoints
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
