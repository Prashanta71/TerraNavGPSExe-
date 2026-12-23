import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Check,
  ChevronDown,
  Crosshair,
  Edit3,
  Eye,
  EyeOff,
  FileArchive,
  Loader2,
  MapPin,
  Navigation,
  Palette,
  Pause,
  PencilLine,
  Pentagon,
  Play,
  Redo2,
  Route as RouteIcon,
  Spline,
  Square,
  Table2,
  Trash2,
  Undo2,
  Waves,
  Wrench,
} from 'lucide-react';
import type {
  GpsTelemetry,
  LineFeatureCategory,
  MapInteractionMode,
  SurveyTrack,
  TrackPoint,
} from '../../types/gis';
import { formatDistance, formatDuration, trackDistanceMeters } from '../../utils/gisMath';
import {
  getSvgDashArray,
  isRoundCapLineStyle,
  LINE_STYLE_OPTIONS,
} from '../../utils/layerSymbology';
import {
  bindLongPressProps,
  checkDoubleTap,
  createLongPressTracker,
  createTapTracker,
  shouldSuppressClickAfterLongPress,
} from '../../utils/doubleTap';
import type { RoadTravelMode } from '../../utils/roadRouting';

export interface GpsMotionPlaybackInfo {
  active: boolean;
  trackId: string | null;
  trackName: string;
  progress: number;
  speedKmh: number;
}

interface TracksPanelProps {
  tracks: SurveyTrack[];
  telemetry: GpsTelemetry;
  mode: MapInteractionMode;
  tracePoints: TrackPoint[];
  resolvedTracePoints?: TrackPoint[];
  roadSnapEnabled: boolean;
  onToggleRoadSnap: (enabled: boolean) => void;
  roadTravelMode: RoadTravelMode;
  onChangeRoadTravelMode: (mode: RoadTravelMode) => void;
  isRoutingTrace: boolean;
  isRoutingLiveGps: boolean;
  gpsMotion: GpsMotionPlaybackInfo;
  onPlayTrackMotion: (track: SurveyTrack, recordWhileMoving?: boolean) => void;
  onPlayTraceMotion: () => void;
  onStopGpsMotion: () => void;
  onChangeSimSpeed: (speedKmh: number) => void;
  onSnapTrackToRoad: (track: SurveyTrack) => Promise<void>;
  snappingTrackId: string | null;
  trackStatus: 'idle' | 'recording' | 'paused';
  activePoints: TrackPoint[];
  activeDurationSec: number;
  activeColor: string;
  onChangeActiveColor: (color: string) => void;
  colorBarOpen?: boolean;
  onToggleColorBar?: () => void;
  onStartTrack: () => void;
  onPauseTrack: () => void;
  onResumeTrack: () => void;
  onStopAndSaveTrack: (name: string) => Promise<void>;
  onLogManualTrackPoint: () => void;
  onStartTrace: () => void;
  onUndoTracePoint: () => void;
  onRedoTracePoint?: () => void;
  canRedoTracePoint?: boolean;
  onFinishTrace: (name: string) => Promise<void>;
  onCloseTraceToPolygon?: (name: string) => Promise<void>;
  onCancelTrace: () => void;
  editingLineId?: string | null;
  onStartDrawLine?: (preset?: LineFeatureCategory) => void;
  onCancelDrawLine?: () => void;
  onToggleEditLine?: (trackId: string | null) => void;
  onUpdateTrack: (
    id: string,
    updates: Partial<Pick<SurveyTrack, 'name' | 'color' | 'visible'>>
  ) => Promise<void>;
  onDeleteTrack: (id: string) => Promise<void>;
  onCloseTrackToPolygon?: (track: SurveyTrack) => Promise<void>;
  onZoomTo: (lat: number, lng: number, zoom?: number) => void;
  onOpenAttributeTable?: () => void;
  onOpenSpatialAnalyst?: () => void;
  onOpenSymbology?: (mode?: 'categorized' | 'graduated', featureId?: string | null) => void;
  onOpenPathToPolygon?: (trackId?: string | null) => void;
  onExportSingleShapefile?: (trackId: string) => Promise<void> | void;
  activeSymbologyMode?: 'single' | 'categorized' | 'graduated';
}

const TRACK_COLORS = ['#F97316', '#38BDF8', '#EC4899', '#A855F7', '#22C55E'];

export const TracksPanel: React.FC<TracksPanelProps> = ({
  tracks,
  telemetry,
  mode,
  tracePoints,
  resolvedTracePoints,
  roadSnapEnabled,
  onToggleRoadSnap,
  roadTravelMode,
  onChangeRoadTravelMode,
  isRoutingTrace,
  isRoutingLiveGps,
  gpsMotion,
  onPlayTrackMotion,
  onPlayTraceMotion,
  onStopGpsMotion,
  onChangeSimSpeed,
  onSnapTrackToRoad,
  snappingTrackId,
  trackStatus,
  activePoints,
  activeDurationSec,
  activeColor,
  onChangeActiveColor,
  colorBarOpen,
  onToggleColorBar,
  onStartTrack,
  onPauseTrack,
  onResumeTrack,
  onStopAndSaveTrack,
  onLogManualTrackPoint,
  onStartTrace,
  onUndoTracePoint,
  onRedoTracePoint,
  canRedoTracePoint = false,
  onFinishTrace,
  onCloseTraceToPolygon,
  onCancelTrace,
  editingLineId = null,
  onStartDrawLine,
  onCancelDrawLine,
  onToggleEditLine,
  onUpdateTrack,
  onDeleteTrack,
  onCloseTrackToPolygon,
  onZoomTo,
  onOpenAttributeTable,
  onOpenSpatialAnalyst,
  onOpenSymbology,
  onOpenPathToPolygon,
  onExportSingleShapefile,
  activeSymbologyMode = 'single',
}) => {
  const tapTrackerRef = useRef(createTapTracker());
  const longPressTrackerRef = useRef(createLongPressTracker());
  const toolsContainerRef = useRef<HTMLDivElement | null>(null);
  const [trackNameInput, setTrackNameInput] = useState(
    () => `Track ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
  );
  const [traceNameInput, setTraceNameInput] = useState(
    () => `Road Track ${tracks.length + 1}`
  );
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [toolsOpen, setToolsOpen] = useState(false);
  const [localColorBarOpen, setLocalColorBarOpen] = useState(false);

  useEffect(() => {
    if (!toolsOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (toolsContainerRef.current && !toolsContainerRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolsOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [toolsOpen]);

  const activeDistance = trackDistanceMeters(activePoints);
  const displayTracePoints =
    resolvedTracePoints && resolvedTracePoints.length >= 2 ? resolvedTracePoints : tracePoints;
  const traceDistance = trackDistanceMeters(displayTracePoints);
  const hasPosition = telemetry.latitude !== null && telemetry.longitude !== null;

  const handleStopSave = async () => {
    const cleanName =
      trackNameInput.trim() ||
      `Track ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    await onStopAndSaveTrack(cleanName);
    setTrackNameInput(
      `Track ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    );
  };

  const handleFinishTraceSave = async () => {
    const cleanName = traceNameInput.trim() || `Map Trace ${tracks.length + 1}`;
    await onFinishTrace(cleanName);
    setTraceNameInput(`Map Trace ${tracks.length + 2}`);
  };

  const handleCloseTracePolygonSave = async () => {
    if (!onCloseTraceToPolygon) return;
    const cleanName = traceNameInput.trim() || `Traced Area ${tracks.length + 1}`;
    await onCloseTraceToPolygon(cleanName);
  };

  return (
    <div className="flex flex-col h-full">
      {/* Live Track & Line Toolbar — compact single-line actions with collapsible auto-hiding Tools */}
      <div ref={toolsContainerRef} className="p-2 border-b border-slate-800 space-y-1.5 bg-[#111722]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11px] font-mono-tabular min-w-0">
            <span className="font-display font-semibold text-slate-200">Tracks</span>
            <span className="text-orange-300">{formatDistance(activeDistance)}</span>
            <span className="text-slate-500">·</span>
            <span className="text-slate-200">{formatDuration(activeDurationSec)}</span>
            <span className="text-slate-500">·</span>
            <span className="text-sky-300 inline-flex items-center gap-1">
              {activePoints.length}pt
              {isRoutingLiveGps && <Loader2 className="w-2.5 h-2.5 animate-spin text-emerald-400" />}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              if (onToggleColorBar) {
                onToggleColorBar();
              } else {
                setLocalColorBarOpen((v) => !v);
              }
            }}
            aria-expanded={colorBarOpen ?? localColorBarOpen}
            title={(colorBarOpen ?? localColorBarOpen) ? 'Collapse Direct Line & Track Color Bar' : 'Show Direct Line & Track Color Bar'}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-semibold transition-colors cursor-pointer shrink-0 ${
              (colorBarOpen ?? localColorBarOpen)
                ? 'bg-orange-500/20 border-orange-400/70 text-orange-200'
                : 'bg-[#07090E] border-slate-800 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <span
              className="w-2.5 h-2.5 rounded-full border border-white/60 shrink-0"
              style={{ backgroundColor: activeColor }}
            />
            <span>{(colorBarOpen ?? localColorBarOpen) ? 'Hide Color' : 'Line Color'}</span>
            <ChevronDown
              className={`w-3 h-3 transition-transform ${(colorBarOpen ?? localColorBarOpen) ? 'rotate-180' : ''}`}
            />
          </button>
        </div>

        {(colorBarOpen ?? localColorBarOpen) && (
          <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#07090E] border border-slate-800">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Line / Track Color
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {TRACK_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onChangeActiveColor(c)}
                  className={`w-4 h-4 rounded-full border cursor-pointer ${
                    activeColor === c ? 'border-white scale-110 ring-1 ring-orange-400/80' : 'border-slate-700'
                  }`}
                  style={{ backgroundColor: c }}
                  title="Track / Direct Line Color"
                />
              ))}
            </div>
          </div>
        )}

        {/* Road-Network Snapping Control (Single Compact Line) */}
        <div className="flex items-center justify-between gap-1.5 px-2 py-1 rounded bg-[#07090E] border border-slate-800">
          <button
            type="button"
            onClick={() => onToggleRoadSnap(!roadSnapEnabled)}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10.5px] font-semibold transition-colors cursor-pointer ${
              roadSnapEnabled
                ? 'bg-emerald-600/20 border-emerald-500/60 text-emerald-300'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
            title="Snap changing GPS coordinates & traced routes onto road curves"
          >
            <RouteIcon className="w-3 h-3 shrink-0" />
            <span>Road Snap: {roadSnapEnabled ? 'ON' : 'OFF'}</span>
          </button>

          {roadSnapEnabled ? (
            <div className="flex items-center rounded bg-slate-900 border border-slate-700 overflow-hidden text-[10px]">
              {(['DRIVING', 'WALKING', 'BICYCLING'] as RoadTravelMode[]).map((tm) => (
                <button
                  key={tm}
                  type="button"
                  onClick={() => onChangeRoadTravelMode(tm)}
                  className={`px-1.5 py-0.5 cursor-pointer ${
                    roadTravelMode === tm
                      ? 'bg-sky-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tm === 'DRIVING' ? 'Drive' : tm === 'WALKING' ? 'Walk' : 'Bike'}
                </button>
              ))}
            </div>
          ) : (
            <span className="text-[10px] text-slate-500 truncate">Straight geodesic segments</span>
          )}
        </div>

        {/* Active Curved GPS Motion Bar */}
        {gpsMotion.active && (
          <div className="p-2 rounded bg-amber-950/35 border border-amber-500/50 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300 truncate">
                <Navigation className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  GPS Moving: {gpsMotion.trackName} ({Math.round(gpsMotion.progress * 100)}%)
                </span>
              </div>
              <button
                type="button"
                onClick={onStopGpsMotion}
                className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-[10px] font-semibold text-white cursor-pointer shrink-0"
              >
                Stop
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-300">
              <span>Speed:</span>
              <div className="flex items-center gap-1">
                {[15, 35, 65].map((kmh) => (
                  <button
                    key={kmh}
                    type="button"
                    onClick={() => onChangeSimSpeed(kmh)}
                    className={`px-1.5 py-0.5 rounded cursor-pointer ${
                      gpsMotion.speedKmh === kmh
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {kmh} km/h
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {trackStatus !== 'idle' && (
          <input
            type="text"
            value={trackNameInput}
            onChange={(e) => setTrackNameInput(e.target.value)}
            maxLength={120}
            placeholder="Track name..."
            className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white focus:outline-none focus:border-orange-500"
          />
        )}

        {/* Line 1: GPS / Trace / Road / River / Tools on ONE Line */}
        <div className="flex items-center gap-1">
          {trackStatus === 'idle' && (
            <>
              <button
                type="button"
                onClick={() => {
                  setToolsOpen(false);
                  onStartTrack();
                }}
                disabled={!hasPosition}
                title="Start Live GPS Track Recording"
                className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded bg-orange-600 hover:bg-orange-500 disabled:opacity-40 disabled:cursor-not-allowed text-[10.5px] font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3 h-3 shrink-0" />
                <span>GPS</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setToolsOpen(false);
                  if (mode === 'trace_route') onCancelTrace();
                  else onStartTrace();
                }}
                title="Trace Route on Map"
                className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded border text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'trace_route'
                    ? 'bg-sky-600 border-sky-400 text-white'
                    : 'bg-[#07090E] border-slate-700 hover:bg-slate-800 text-sky-300'
                }`}
              >
                <PencilLine className="w-3 h-3 shrink-0" />
                <span>{mode === 'trace_route' ? 'Tracing' : 'Trace'}</span>
              </button>
              {onStartDrawLine && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setToolsOpen(false);
                      if (mode === 'draw_line') onCancelDrawLine?.();
                      else onStartDrawLine('road');
                    }}
                    className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded border text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      mode === 'draw_line'
                        ? 'bg-cyan-600 border-cyan-400 text-white'
                        : 'bg-[#07090E] border-orange-500/45 hover:bg-orange-950/35 text-orange-300'
                    }`}
                    title="Draw Road / Highway Line & Measure Distance"
                  >
                    <Spline className="w-3 h-3 shrink-0" />
                    <span>Road</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setToolsOpen(false);
                      if (mode === 'draw_line') onCancelDrawLine?.();
                      else onStartDrawLine('river');
                    }}
                    className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded border text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      mode === 'draw_line'
                        ? 'bg-cyan-600 border-cyan-400 text-white'
                        : 'bg-[#07090E] border-cyan-500/45 hover:bg-cyan-950/35 text-cyan-300'
                    }`}
                    title="Draw River / Stream Line & Measure Length & Sinuosity"
                  >
                    <Waves className="w-3 h-3 shrink-0" />
                    <span>River</span>
                  </button>
                </>
              )}
            </>
          )}

          {trackStatus === 'recording' && (
            <>
              <button
                type="button"
                onClick={onPauseTrack}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-[11px] font-semibold text-white cursor-pointer"
              >
                <Pause className="w-3 h-3" />
                <span>Pause</span>
              </button>
              <button
                type="button"
                onClick={handleStopSave}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-[11px] font-semibold text-white cursor-pointer"
              >
                <Square className="w-3 h-3" />
                <span>Save</span>
              </button>
              {hasPosition && (
                <button
                  type="button"
                  onClick={onLogManualTrackPoint}
                  title="Log current position immediately as track vertex"
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 hover:bg-slate-800 text-[11px] text-slate-300 cursor-pointer"
                >
                  <MapPin className="w-3 h-3 text-orange-400" />
                  <span>+ Fix</span>
                </button>
              )}
            </>
          )}

          {trackStatus === 'paused' && (
            <>
              <button
                type="button"
                onClick={onResumeTrack}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>Resume</span>
              </button>
              <button
                type="button"
                onClick={handleStopSave}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-[11px] font-semibold text-white cursor-pointer"
              >
                <Square className="w-3 h-3" />
                <span>Save</span>
              </button>
            </>
          )}

          {(onOpenAttributeTable ||
            onOpenSpatialAnalyst ||
            onOpenSymbology ||
            onOpenPathToPolygon) && (
            <button
              type="button"
              onClick={() => setToolsOpen((v) => !v)}
              aria-expanded={toolsOpen}
              title="Toggle Track/Line Analysis, Symbology & Polygon Tools"
              className={`shrink-0 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded border text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                toolsOpen || activeSymbologyMode !== 'single'
                  ? 'bg-sky-600/20 border-sky-500/60 text-sky-200 hover:bg-sky-600/30'
                  : 'bg-[#07090E] border-slate-700 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Wrench className="w-3 h-3 shrink-0" />
              <span>Tools</span>
              <ChevronDown
                className={`w-3 h-3 shrink-0 transition-transform ${toolsOpen ? 'rotate-180' : ''}`}
              />
            </button>
          )}
        </div>

        {/* Interactive Map Route Trace Panel */}
        {mode === 'trace_route' && (
          <div className="bg-[#07090E] border border-sky-500/50 rounded p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                <span>
                  {roadSnapEnabled ? 'Road Trace' : 'Map Trace'} ({tracePoints.length} anchors ·{' '}
                  {displayTracePoints.length} pts · {formatDistance(traceDistance)})
                </span>
                {isRoutingTrace && <Loader2 className="w-3 h-3 animate-spin text-emerald-400" />}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onUndoTracePoint}
                  disabled={tracePoints.length === 0}
                  className="p-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                  title="Undo Last Anchor"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                {onRedoTracePoint && (
                  <button
                    type="button"
                    onClick={onRedoTracePoint}
                    disabled={!canRedoTracePoint}
                    className="p-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                    title="Redo Anchor"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onCancelTrace}
                  className="p-1 rounded bg-slate-800 text-rose-300 hover:bg-rose-950/60 cursor-pointer"
                  title="Cancel Trace"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <input
              type="text"
              value={traceNameInput}
              onChange={(e) => setTraceNameInput(e.target.value)}
              maxLength={120}
              placeholder="Road track name..."
              className="w-full px-2 py-1.5 rounded bg-[#111722] border border-slate-700 text-xs text-white focus:outline-none focus:border-sky-500"
            />

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleFinishTraceSave}
                disabled={tracePoints.length < 2 || isRoutingTrace}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold text-white cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save Track</span>
              </button>
              {onCloseTraceToPolygon && (
                <button
                  type="button"
                  onClick={() => void handleCloseTracePolygonSave()}
                  disabled={displayTracePoints.length < 3 || isRoutingTrace}
                  title="Close traced path into a filled Survey Polygon"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-xs font-semibold text-slate-950 cursor-pointer"
                >
                  <Pentagon className="w-3.5 h-3.5" />
                  <span>Close → Polygon</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => (gpsMotion.active ? onStopGpsMotion() : onPlayTraceMotion())}
                disabled={displayTracePoints.length < 2}
                title="Animate & record changing GPS position along all road curves"
                className={`inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded text-xs font-semibold disabled:opacity-40 cursor-pointer ${
                  gpsMotion.active
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : 'bg-sky-500/20 border border-sky-500/50 hover:bg-sky-500/35 text-sky-200'
                }`}
              >
                {gpsMotion.active ? (
                  <Square className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>{gpsMotion.active ? 'Stop' : 'Move GPS'}</span>
              </button>
            </div>
          </div>
        )}

        {!hasPosition && trackStatus === 'idle' && mode !== 'trace_route' && (
          <p className="text-[11px] text-slate-400">
            GPS awaiting fix — use &ldquo;Trace on Map&rdquo; to trace road curves or enter manual coordinates.
          </p>
        )}

        {/* Auto-Hiding Collapsed Track/Line Tools Strip */}
        {toolsOpen &&
          (onOpenAttributeTable ||
            onOpenSpatialAnalyst ||
            onOpenSymbology ||
            onOpenPathToPolygon) && (
            <div className="flex items-center gap-1 overflow-x-auto pt-0.5">
              {onOpenAttributeTable && (
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    onOpenAttributeTable();
                  }}
                  className="flex-1 min-w-[46px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-[#07090E] hover:bg-slate-800 border border-slate-700 text-[10px] font-medium text-sky-300 transition-colors cursor-pointer whitespace-nowrap"
                  title="Open Traces / Tracks Attribute Table"
                >
                  <Table2 className="w-3 h-3 text-sky-400 shrink-0" />
                  <span>Attr</span>
                </button>
              )}
              {onOpenSpatialAnalyst && (
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    onOpenSpatialAnalyst();
                  }}
                  className="flex-1 min-w-[46px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-emerald-950/40 hover:bg-emerald-950/65 border border-emerald-500/45 text-[10px] font-medium text-emerald-300 transition-colors cursor-pointer whitespace-nowrap"
                  title="Run IDW / Kriging on Trace Elevations or Track Attributes"
                >
                  <Activity className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span>Stat</span>
                </button>
              )}
              {onOpenSymbology && (
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    onOpenSymbology('categorized');
                  }}
                  className={`flex-1 min-w-[46px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded border text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    activeSymbologyMode !== 'single'
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-[#07090E] hover:bg-slate-800 border-slate-700 text-amber-300'
                  }`}
                  title="Layer Properties · Line Symbology with Categories & Graduated Color Ramp"
                >
                  <Palette className="w-3 h-3 text-amber-400 shrink-0" />
                  <span>Sym</span>
                </button>
              )}
              {onOpenPathToPolygon && (
                <button
                  type="button"
                  disabled={tracks.filter((t) => t.points.length >= 3).length === 0}
                  onClick={() => {
                    setToolsOpen(false);
                    onOpenPathToPolygon(null);
                  }}
                  className="flex-1 min-w-[48px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-amber-950/35 hover:bg-amber-950/60 border border-amber-500/45 disabled:opacity-40 text-[10px] font-medium text-amber-200 transition-colors cursor-pointer whitespace-nowrap"
                  title="Close any saved Line / Track path into a Survey Polygon"
                >
                  <Pentagon className="w-3 h-3 text-amber-400 shrink-0" />
                  <span>Poly</span>
                </button>
              )}
            </div>
          )}
      </div>

      {/* Track History */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/80">
        {tracks.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            No saved tracks yet. Start recording to capture movement routes and travel duration.
          </div>
        ) : (
          tracks.map((trk) => {
            const firstPt = trk.points[0];
            const longPressHandlers = bindLongPressProps(
              longPressTrackerRef.current,
              () => {
                if (renamingId === trk.id) return;
                onOpenSymbology?.(undefined, trk.id);
              },
              { ignoreInteractiveChildren: true }
            );
            return (
              <div
                key={trk.id}
                {...longPressHandlers}
                onClick={() => {
                  if (renamingId === trk.id) return;
                  if (shouldSuppressClickAfterLongPress(longPressTrackerRef.current)) return;
                  if (onOpenSymbology && checkDoubleTap(tapTrackerRef.current, trk.id)) {
                    onOpenSymbology(undefined, trk.id);
                    return;
                  }
                  if (firstPt) onZoomTo(firstPt.lat, firstPt.lng, 16);
                }}
                onDoubleClick={(e) => {
                  if (renamingId === trk.id) return;
                  e.stopPropagation();
                  onOpenSymbology?.(undefined, trk.id);
                }}
                title="Click to zoom · Long-press or double-tap to edit symbology"
                style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
                className="p-3 hover:bg-slate-800/30 transition-colors cursor-pointer select-none"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    {renamingId === trk.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void onUpdateTrack(trk.id, { name: renameText });
                          setRenamingId(null);
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <input
                          type="text"
                          value={renameText}
                          onChange={(e) => setRenameText(e.target.value)}
                          maxLength={120}
                          autoFocus
                          className="flex-1 px-2 py-1 rounded bg-[#07090E] border border-sky-500 text-xs text-white focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="px-2 py-1 rounded bg-sky-600 text-[11px] text-white cursor-pointer"
                        >
                          Save
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-center gap-2">
                        <svg width="24" height="8" viewBox="0 0 24 8" className="shrink-0">
                          <line
                            x1="1"
                            y1="4"
                            x2="23"
                            y2="4"
                            stroke={trk.color}
                            strokeWidth="2.5"
                            strokeDasharray={getSvgDashArray(trk.lineStyle ?? 'solid', 2.2)}
                            strokeLinecap={
                              isRoundCapLineStyle(trk.lineStyle ?? 'solid') ? 'round' : 'butt'
                            }
                          />
                        </svg>
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {trk.name}
                        </span>
                        {Boolean(trk.attributes?.featureType) && (
                          <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/40 text-[9px] font-semibold text-cyan-200 shrink-0">
                            {String(trk.attributes?.featureType)}
                          </span>
                        )}
                        {trk.lineStyle && trk.lineStyle !== 'solid' && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[9px] font-mono text-orange-300 shrink-0">
                            {LINE_STYLE_OPTIONS.find((o) => o.id === trk.lineStyle)?.shortLabel}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="font-mono-tabular text-[11px] text-orange-300 mt-1 flex flex-wrap items-center gap-x-1.5">
                      <span>{formatDistance(Number.isFinite(trk.distanceMeters) ? trk.distanceMeters : 0)}</span>
                      {trk.attributes?.sinuosity != null &&
                        Number.isFinite(Number(trk.attributes.sinuosity)) && (
                          <span className="text-amber-300">
                            · {Number(trk.attributes.sinuosity).toFixed(2)}× sinuosity
                          </span>
                        )}
                      {Number.isFinite(trk.durationSeconds) && trk.durationSeconds > 0 && (
                        <span>· {formatDuration(trk.durationSeconds)}</span>
                      )}
                      <span>· {Array.isArray(trk.points) ? trk.points.length : 0} pts</span>
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      {Number.isFinite(trk.startedAt)
                        ? new Date(trk.startedAt).toLocaleString()
                        : 'Timestamp unavailable'}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    {onToggleEditLine && trk.points.length >= 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          onToggleEditLine(editingLineId === trk.id ? null : trk.id)
                        }
                        title={
                          editingLineId === trk.id
                            ? 'Finish Editing Line Vertices'
                            : 'Edit Line Vertices on Map'
                        }
                        className={`p-1.5 rounded cursor-pointer ${
                          editingLineId === trk.id
                            ? 'bg-cyan-600 text-white'
                            : 'text-slate-400 hover:text-cyan-300 hover:bg-slate-800'
                        }`}
                      >
                        <Spline className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onExportSingleShapefile && trk.points.length >= 2 && (
                      <button
                        type="button"
                        onClick={() => void onExportSingleShapefile(trk.id)}
                        title="Export Single Shapefile (.zip) & Save in Survey"
                        className="p-1.5 rounded text-slate-400 hover:text-purple-300 hover:bg-slate-800 cursor-pointer"
                      >
                        <FileArchive className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onOpenSymbology && (
                      <button
                        type="button"
                        onClick={() => onOpenSymbology(undefined, trk.id)}
                        title="Edit Line Symbology"
                        className="p-1.5 rounded text-slate-400 hover:text-amber-300 hover:bg-slate-800 cursor-pointer"
                      >
                        <Palette className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {trk.points.length >= 2 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            gpsMotion.active && gpsMotion.trackId === trk.id
                              ? onStopGpsMotion()
                              : onPlayTrackMotion(trk, false)
                          }
                          title={
                            gpsMotion.active && gpsMotion.trackId === trk.id
                              ? 'Stop Moving GPS Playback'
                              : 'Move GPS Position Along Curves'
                          }
                          className={`p-1.5 rounded cursor-pointer ${
                            gpsMotion.active && gpsMotion.trackId === trk.id
                              ? 'bg-rose-600 text-white'
                              : 'text-amber-400 hover:text-amber-300 hover:bg-slate-800'
                          }`}
                        >
                          {gpsMotion.active && gpsMotion.trackId === trk.id ? (
                            <Square className="w-3.5 h-3.5" />
                          ) : (
                            <Play className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={snappingTrackId === trk.id}
                          onClick={() => void onSnapTrackToRoad(trk)}
                          title="Snap track to road network & fill all curves"
                          className="p-1.5 rounded text-emerald-400 hover:text-emerald-300 hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                        >
                          {snappingTrackId === trk.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RouteIcon className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {trk.points.length >= 3 && onCloseTrackToPolygon && (
                          <button
                            type="button"
                            onClick={() => void onCloseTrackToPolygon(trk)}
                            title="Close this path into a Survey Polygon"
                            className="p-1.5 rounded text-amber-400 hover:text-amber-300 hover:bg-slate-800 cursor-pointer"
                          >
                            <Pentagon className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateTrack(trk.id, { visible: trk.visible === false })
                      }
                      title={trk.visible === false ? 'Show Track' : 'Hide Track'}
                      className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                    >
                      {trk.visible === false ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {firstPt && (
                      <button
                        type="button"
                        onClick={() => onZoomTo(firstPt.lat, firstPt.lng, 16)}
                        title="Zoom to Track"
                        className="p-1.5 rounded text-slate-400 hover:text-sky-400 hover:bg-slate-800 cursor-pointer"
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(trk.id);
                        setRenameText(trk.name);
                      }}
                      title="Rename Track"
                      className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteTrack(trk.id)}
                      title="Delete Track"
                      className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
