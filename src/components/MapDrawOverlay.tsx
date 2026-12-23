import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Circle as CircleIcon,
  Eraser,
  Hand,
  Loader2,
  Minus,
  PenTool,
  Pentagon,
  Redo2,
  Save,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { MapDrawTool, MapDrawingStroke, PolygonVertex } from '../types/gis';
import {
  formatCompactArea,
  formatDistance,
  generateDocId,
  geodesicDistanceMeters,
  geodesicPolygonAreaSqMeters,
} from '../utils/gisMath';

export type DrawSubMode = 'draw' | 'eraser' | 'pan';

interface PxPoint {
  x: number;
  y: number;
}

interface MapDrawOverlayProps {
  active: boolean;
  compact?: boolean;
  showToolbar?: boolean;
  drawTool: MapDrawTool;
  drawColor: string;
  drawWeight: number;
  drawSubMode: DrawSubMode;
  drawingsCount: number;
  savingToSurvey?: boolean;
  onChangeTool: (tool: MapDrawTool) => void;
  onChangeColor: (color: string) => void;
  onChangeWeight: (weight: number) => void;
  onChangeSubMode: (subMode: DrawSubMode) => void;
  pixelToLatLng: (x: number, y: number) => PolygonVertex | null;
  onAddDrawing: (stroke: MapDrawingStroke) => void;
  onUndoDrawing: () => void;
  onRedoDrawing?: () => void;
  canUndoDrawing?: boolean;
  canRedoDrawing?: boolean;
  onClearDrawings: () => void;
  onSaveDrawingsToSurvey?: () => Promise<void> | void;
  onClosePathsToPolygons?: () => Promise<void> | void;
  onExitDrawMode: () => void;
  onLiveMetricChange?: (label: string | null) => void;
}

export interface MapDrawToolbarProps {
  compact?: boolean;
  docked?: boolean;
  drawTool: MapDrawTool;
  drawColor: string;
  drawWeight: number;
  drawSubMode: DrawSubMode;
  drawingsCount: number;
  savingToSurvey?: boolean;
  liveMetricLabel?: string | null;
  onChangeTool: (tool: MapDrawTool) => void;
  onChangeColor: (color: string) => void;
  onChangeWeight: (weight: number) => void;
  onChangeSubMode: (subMode: DrawSubMode) => void;
  onUndoDrawing: () => void;
  onRedoDrawing?: () => void;
  canUndoDrawing?: boolean;
  canRedoDrawing?: boolean;
  onClearDrawings: () => void;
  onSaveDrawingsToSurvey?: () => Promise<void> | void;
  onClosePathsToPolygons?: () => Promise<void> | void;
  onExitDrawMode: () => void;
}

const DRAW_COLORS = [
  { hex: '#FACC15', label: 'Survey Yellow' },
  { hex: '#F97316', label: 'Orange' },
  { hex: '#EF4444', label: 'Red' },
  { hex: '#38BDF8', label: 'Sky Blue' },
  { hex: '#22C55E', label: 'Emerald' },
  { hex: '#FFFFFF', label: 'White' },
];

const DRAW_WEIGHTS = [2, 4, 7];

const TOOL_ITEMS: Array<{ id: MapDrawTool; label: string; icon: React.ReactNode }> = [
  { id: 'freehand', label: 'Pen', icon: <PenTool className="w-3 h-3" /> },
  { id: 'line', label: 'Line', icon: <Minus className="w-3 h-3 -rotate-45" /> },
  { id: 'arrow', label: 'Arrow', icon: <ArrowUpRight className="w-3 h-3" /> },
  { id: 'rectangle', label: 'Box', icon: <Square className="w-3 h-3" /> },
  { id: 'circle', label: 'Circle', icon: <CircleIcon className="w-3 h-3" /> },
  { id: 'polygon', label: 'Area', icon: <Pentagon className="w-3 h-3" /> },
];

function buildGeodesicCircleRing(
  center: PolygonVertex,
  edge: PolygonVertex,
  segments = 48
): PolygonVertex[] {
  const radiusMeters = geodesicDistanceMeters(center.lat, center.lng, edge.lat, edge.lng);
  if (radiusMeters < 0.5) return [];
  const R = 6371007.181;
  const lat1 = (center.lat * Math.PI) / 180;
  const lon1 = (center.lng * Math.PI) / 180;
  const angDist = radiusMeters / R;
  const sinLat1 = Math.sin(lat1);
  const cosLat1 = Math.cos(lat1);
  const sinAng = Math.sin(angDist);
  const cosAng = Math.cos(angDist);

  const ring: PolygonVertex[] = [];
  for (let i = 0; i < segments; i++) {
    const brng = (2 * Math.PI * i) / segments;
    const lat2 = Math.asin(sinLat1 * cosAng + cosLat1 * sinAng * Math.cos(brng));
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(brng) * sinAng * cosLat1,
        cosAng - sinLat1 * Math.sin(lat2)
      );
    ring.push({
      lat: (lat2 * 180) / Math.PI,
      lng: (((lon2 * 180) / Math.PI + 540) % 360) - 180,
    });
  }
  return ring;
}

export const MapDrawOverlay: React.FC<MapDrawOverlayProps> = ({
  active,
  compact = false,
  showToolbar = true,
  drawTool,
  drawColor,
  drawWeight,
  drawSubMode,
  drawingsCount,
  savingToSurvey = false,
  onChangeTool,
  onChangeColor,
  onChangeWeight,
  onChangeSubMode,
  pixelToLatLng,
  onAddDrawing,
  onUndoDrawing,
  onRedoDrawing,
  canUndoDrawing,
  canRedoDrawing = false,
  onClearDrawings,
  onSaveDrawingsToSurvey,
  onClosePathsToPolygons,
  onExitDrawMode,
  onLiveMetricChange,
}) => {
  const surfaceRef = useRef<SVGSVGElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const [activePxPts, setActivePxPts] = useState<PxPoint[]>([]);

  const getLocalPx = (e: React.PointerEvent<SVGSVGElement>): PxPoint | null => {
    const el = surfaceRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const isSnapCloseActive = useMemo(() => {
    if (drawTool !== 'freehand' || activePxPts.length < 10) return false;
    const first = activePxPts[0];
    const last = activePxPts[activePxPts.length - 1];
    return Math.hypot(last.x - first.x, last.y - first.y) <= 24;
  }, [drawTool, activePxPts]);

  const liveMetricLabel = useMemo(() => {
    if (activePxPts.length < 2) return null;
    const first = activePxPts[0];
    const last = activePxPts[activePxPts.length - 1];
    const p1 = pixelToLatLng(first.x, first.y);
    const p2 = pixelToLatLng(last.x, last.y);
    if (!p1 || !p2) return null;

    if (drawTool === 'line' || drawTool === 'arrow') {
      return `Length: ${formatDistance(geodesicDistanceMeters(p1.lat, p1.lng, p2.lat, p2.lng))}`;
    }
    if (drawTool === 'circle') {
      const r = geodesicDistanceMeters(p1.lat, p1.lng, p2.lat, p2.lng);
      const area = Math.PI * r * r;
      return `R: ${formatDistance(r)} · Area: ${formatCompactArea(area)}`;
    }
    if (drawTool === 'rectangle') {
      const c2 = pixelToLatLng(last.x, first.y);
      const c4 = pixelToLatLng(first.x, last.y);
      if (!c2 || !c4) return null;
      const area = geodesicPolygonAreaSqMeters([p1, c2, p2, c4]);
      return `Area: ${formatCompactArea(area)}`;
    }
    if (drawTool === 'freehand') {
      if (isSnapCloseActive && activePxPts.length >= 3) {
        const ring: PolygonVertex[] = [];
        for (const px of activePxPts) {
          const g = pixelToLatLng(px.x, px.y);
          if (g) ring.push(g);
        }
        if (ring.length >= 3) {
          return `Close → Polygon · Area: ${formatCompactArea(geodesicPolygonAreaSqMeters(ring))}`;
        }
      }
      let totalM = 0;
      let prevGeo = p1;
      for (let i = 1; i < activePxPts.length; i++) {
        const g = pixelToLatLng(activePxPts[i].x, activePxPts[i].y);
        if (g) {
          totalM += geodesicDistanceMeters(prevGeo.lat, prevGeo.lng, g.lat, g.lng);
          prevGeo = g;
        }
      }
      return `Stroke: ${formatDistance(totalM)}`;
    }
    if (drawTool === 'polygon' && activePxPts.length >= 3) {
      const ring: PolygonVertex[] = [];
      for (const px of activePxPts) {
        const g = pixelToLatLng(px.x, px.y);
        if (g) ring.push(g);
      }
      if (ring.length >= 3) {
        return `Area: ${formatCompactArea(geodesicPolygonAreaSqMeters(ring))}`;
      }
    }
    return null;
  }, [activePxPts, drawTool, isSnapCloseActive, pixelToLatLng]);

  useEffect(() => {
    if (!active) {
      onLiveMetricChange?.(null);
      return;
    }
    onLiveMetricChange?.(liveMetricLabel);
  }, [active, liveMetricLabel, onLiveMetricChange]);

  if (!active) return null;

  const isCaptureActive = drawSubMode === 'draw';

  const commitStroke = (pts: PxPoint[]) => {
    if (pts.length < 2) return;
    const first = pts[0];
    const last = pts[pts.length - 1];
    const spanPx = Math.hypot(last.x - first.x, last.y - first.y);

    if (drawTool === 'line' || drawTool === 'arrow') {
      if (spanPx < 4) return;
      const p1 = pixelToLatLng(first.x, first.y);
      const p2 = pixelToLatLng(last.x, last.y);
      if (!p1 || !p2) return;
      onAddDrawing({
        id: generateDocId('drw'),
        tool: drawTool,
        color: drawColor,
        weight: drawWeight,
        fillOpacity: 0,
        points: [p1, p2],
        closed: false,
        createdAtMs: Date.now(),
      });
      return;
    }

    if (drawTool === 'rectangle') {
      if (Math.abs(last.x - first.x) < 4 || Math.abs(last.y - first.y) < 4) return;
      const tl = pixelToLatLng(first.x, first.y);
      const tr = pixelToLatLng(last.x, first.y);
      const br = pixelToLatLng(last.x, last.y);
      const bl = pixelToLatLng(first.x, last.y);
      if (!tl || !tr || !br || !bl) return;
      onAddDrawing({
        id: generateDocId('drw'),
        tool: 'rectangle',
        color: drawColor,
        weight: drawWeight,
        fillOpacity: 0.22,
        points: [tl, tr, br, bl],
        closed: true,
        createdAtMs: Date.now(),
      });
      return;
    }

    if (drawTool === 'circle') {
      if (spanPx < 5) return;
      const center = pixelToLatLng(first.x, first.y);
      const edge = pixelToLatLng(last.x, last.y);
      if (!center || !edge) return;
      const ring = buildGeodesicCircleRing(center, edge, 48);
      if (ring.length < 3) return;
      onAddDrawing({
        id: generateDocId('drw'),
        tool: 'circle',
        color: drawColor,
        weight: drawWeight,
        fillOpacity: 0.22,
        points: ring,
        closed: true,
        createdAtMs: Date.now(),
      });
      return;
    }

    // Freehand pen or freehand closed polygon (auto-close if ending near start point)
    const geoPts: PolygonVertex[] = [];
    for (const px of pts) {
      const g = pixelToLatLng(px.x, px.y);
      if (g) geoPts.push(g);
    }
    const autoClosedLoop = drawTool === 'freehand' && pts.length >= 10 && spanPx <= 24;
    if (drawTool === 'polygon' || autoClosedLoop) {
      if (geoPts.length < 3) return;
      onAddDrawing({
        id: generateDocId('drw'),
        tool: 'polygon',
        color: drawColor,
        weight: drawWeight,
        fillOpacity: 0.22,
        points: geoPts,
        closed: true,
        createdAtMs: Date.now(),
      });
    } else {
      if (geoPts.length < 2) return;
      onAddDrawing({
        id: generateDocId('drw'),
        tool: 'freehand',
        color: drawColor,
        weight: drawWeight,
        fillOpacity: 0,
        points: geoPts,
        closed: false,
        createdAtMs: Date.now(),
      });
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isCaptureActive) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pt = getLocalPx(e);
    if (!pt) return;
    e.preventDefault();
    e.stopPropagation();
    activePointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture error
    }
    setActivePxPts([pt]);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isCaptureActive || activePointerIdRef.current !== e.pointerId) return;
    const pt = getLocalPx(e);
    if (!pt) return;
    e.preventDefault();

    setActivePxPts((prev) => {
      if (prev.length === 0) return [pt];
      if (
        drawTool === 'line' ||
        drawTool === 'arrow' ||
        drawTool === 'rectangle' ||
        drawTool === 'circle'
      ) {
        return [prev[0], pt];
      }
      const last = prev[prev.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) < 4) return prev;
      return [...prev, pt];
    });
  };

  const finishStroke = (e: React.PointerEvent<SVGSVGElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    const pts = activePxPts;
    setActivePxPts([]);
    commitStroke(pts);
  };

  const renderLiveShape = () => {
    if (activePxPts.length < 2) return null;
    const first = activePxPts[0];
    const last = activePxPts[activePxPts.length - 1];

    if (drawTool === 'line') {
      return (
        <line
          x1={first.x}
          y1={first.y}
          x2={last.x}
          y2={last.y}
          stroke={drawColor}
          strokeWidth={drawWeight}
          strokeLinecap="round"
        />
      );
    }

    if (drawTool === 'arrow') {
      const angle = Math.atan2(last.y - first.y, last.x - first.x);
      const headLen = Math.max(12, drawWeight * 3.2);
      const ax1 = last.x - headLen * Math.cos(angle - Math.PI / 6);
      const ay1 = last.y - headLen * Math.sin(angle - Math.PI / 6);
      const ax2 = last.x - headLen * Math.cos(angle + Math.PI / 6);
      const ay2 = last.y - headLen * Math.sin(angle + Math.PI / 6);
      return (
        <g>
          <line
            x1={first.x}
            y1={first.y}
            x2={last.x}
            y2={last.y}
            stroke={drawColor}
            strokeWidth={drawWeight}
            strokeLinecap="round"
          />
          <polygon points={`${last.x},${last.y} ${ax1},${ay1} ${ax2},${ay2}`} fill={drawColor} />
        </g>
      );
    }

    if (drawTool === 'rectangle') {
      const rx = Math.min(first.x, last.x);
      const ry = Math.min(first.y, last.y);
      const rw = Math.abs(last.x - first.x);
      const rh = Math.abs(last.y - first.y);
      return (
        <rect
          x={rx}
          y={ry}
          width={rw}
          height={rh}
          stroke={drawColor}
          strokeWidth={drawWeight}
          fill={drawColor}
          fillOpacity={0.22}
        />
      );
    }

    if (drawTool === 'circle') {
      const r = Math.hypot(last.x - first.x, last.y - first.y);
      return (
        <circle
          cx={first.x}
          cy={first.y}
          r={r}
          stroke={drawColor}
          strokeWidth={drawWeight}
          fill={drawColor}
          fillOpacity={0.22}
        />
      );
    }

    const ptsStr = activePxPts.map((p) => `${p.x},${p.y}`).join(' ');
    if (drawTool === 'polygon' || isSnapCloseActive) {
      return (
        <g>
          <polygon
            points={ptsStr}
            stroke={isSnapCloseActive ? '#22C55E' : drawColor}
            strokeWidth={drawWeight}
            strokeLinejoin="round"
            fill={isSnapCloseActive ? '#22C55E' : drawColor}
            fillOpacity={0.22}
          />
          {isSnapCloseActive && (
            <>
              <line
                x1={last.x}
                y1={last.y}
                x2={first.x}
                y2={first.y}
                stroke="#22C55E"
                strokeWidth={2}
                strokeDasharray="4 3"
              />
              <circle
                cx={first.x}
                cy={first.y}
                r={9}
                fill="#22C55E"
                fillOpacity={0.25}
                stroke="#22C55E"
                strokeWidth={2}
              />
            </>
          )}
        </g>
      );
    }

    return (
      <g>
        <polyline
          points={ptsStr}
          stroke={drawColor}
          strokeWidth={drawWeight}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        {drawTool === 'freehand' && activePxPts.length >= 10 && (
          <circle
            cx={first.x}
            cy={first.y}
            r={6}
            fill="none"
            stroke="#22C55E"
            strokeWidth={1.6}
            strokeDasharray="2 2"
          />
        )}
      </g>
    );
  };

  return (
    <>
      {/* Interactive Full-Viewport SVG Sketch Capture Surface (sits below HUDs & toolbars) */}
      <svg
        ref={surfaceRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        className={`absolute inset-0 w-full h-full z-[430] ${
          isCaptureActive
            ? 'pointer-events-auto cursor-crosshair touch-none'
            : 'pointer-events-none'
        }`}
      >
        {renderLiveShape()}
      </svg>

      {showToolbar && (
        <MapDrawToolbar
          compact={compact}
          docked={false}
          drawTool={drawTool}
          drawColor={drawColor}
          drawWeight={drawWeight}
          drawSubMode={drawSubMode}
          drawingsCount={drawingsCount}
          savingToSurvey={savingToSurvey}
          liveMetricLabel={liveMetricLabel}
          onChangeTool={onChangeTool}
          onChangeColor={onChangeColor}
          onChangeWeight={onChangeWeight}
          onChangeSubMode={onChangeSubMode}
          onUndoDrawing={onUndoDrawing}
          onRedoDrawing={onRedoDrawing}
          canUndoDrawing={canUndoDrawing}
          canRedoDrawing={canRedoDrawing}
          onClearDrawings={onClearDrawings}
          onSaveDrawingsToSurvey={onSaveDrawingsToSurvey}
          onClosePathsToPolygons={onClosePathsToPolygons}
          onExitDrawMode={onExitDrawMode}
        />
      )}
    </>
  );
};

export const MapDrawToolbar: React.FC<MapDrawToolbarProps> = ({
  compact = false,
  docked = false,
  drawTool,
  drawColor,
  drawWeight,
  drawSubMode,
  drawingsCount,
  savingToSurvey = false,
  liveMetricLabel = null,
  onChangeTool,
  onChangeColor,
  onChangeWeight,
  onChangeSubMode,
  onUndoDrawing,
  onRedoDrawing,
  canUndoDrawing,
  canRedoDrawing = false,
  onClearDrawings,
  onSaveDrawingsToSurvey,
  onClosePathsToPolygons,
  onExitDrawMode,
}) => {
  return (
    <div
      className={
        docked
          ? `w-full bg-[#0B0E17] border-t-2 border-amber-400/70 ${
              compact ? 'px-2 py-1.5 space-y-1.5' : 'px-3 py-2 space-y-1.5'
            }`
          : `absolute ${
              compact ? 'bottom-2' : 'bottom-11 sm:bottom-6'
            } left-1/2 -translate-x-1/2 z-[460] w-[calc(100%-16px)] max-w-2xl bg-[#0B0E17]/95 border border-amber-400/60 rounded-lg ${
              compact ? 'px-2.5 py-1.5' : 'px-3.5 py-2.5'
            } shadow-2xl space-y-2`
      }
    >
      {/* Row 1: Shape / Pen Tools + Sub-mode (Eraser / Pan) + Close */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
            {TOOL_ITEMS.map((item) => {
              const selected = drawSubMode === 'draw' && drawTool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onChangeTool(item.id);
                    onChangeSubMode('draw');
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                    selected
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'bg-slate-800/90 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => onChangeSubMode(drawSubMode === 'eraser' ? 'draw' : 'eraser')}
              title="Tap any drawn line or shape on map to erase it"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                drawSubMode === 'eraser'
                  ? 'bg-rose-600 text-white font-semibold'
                  : 'bg-slate-800/90 text-rose-300 hover:bg-slate-700'
              }`}
            >
              <Eraser className="w-3 h-3" />
              <span>Erase</span>
            </button>

            <button
              type="button"
              onClick={() => onChangeSubMode(drawSubMode === 'pan' ? 'draw' : 'pan')}
              title="Temporarily pan or zoom the map without drawing"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                drawSubMode === 'pan'
                  ? 'bg-sky-600 text-white font-semibold'
                  : 'bg-slate-800/90 text-sky-300 hover:bg-slate-700'
              }`}
            >
              <Hand className="w-3 h-3" />
              <span>Pan Map</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onExitDrawMode}
            title="Exit Draw Mode"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Row 2: Color Swatches, Stroke Thickness, Live Readout, Undo/Clear/Save */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              {DRAW_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => {
                    onChangeColor(c.hex);
                    if (drawSubMode !== 'draw') onChangeSubMode('draw');
                  }}
                  title={c.label}
                  aria-label={c.label}
                  className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                    drawColor === c.hex
                      ? 'border-white scale-115 ring-2 ring-amber-400/70'
                      : 'border-slate-600 hover:scale-105'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>

            <div className="flex items-center gap-0.5 bg-slate-900 border border-slate-700 rounded p-0.5">
              {DRAW_WEIGHTS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => onChangeWeight(w)}
                  title={`Stroke width ${w}px`}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular cursor-pointer ${
                    drawWeight === w
                      ? 'bg-slate-700 text-white font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {w}px
                </button>
              ))}
            </div>

            <span className="text-[10px] sm:text-[11px] font-mono-tabular text-slate-300">
              {liveMetricLabel
                ? liveMetricLabel
                : drawSubMode === 'eraser'
                  ? 'Tap any drawing to remove'
                  : drawSubMode === 'pan'
                    ? 'Drag map to pan/zoom'
                    : drawingsCount > 0
                      ? `${drawingsCount} sketch${drawingsCount > 1 ? 'es' : ''}`
                      : 'Drag on map to draw'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto min-w-0">
            <button
              type="button"
              onClick={onUndoDrawing}
              disabled={!(canUndoDrawing ?? drawingsCount > 0)}
              title="Undo Drawing (Ctrl+Z)"
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 cursor-pointer"
            >
              <Undo2 className="w-3 h-3" />
              <span>Undo</span>
            </button>

            {onRedoDrawing && (
              <button
                type="button"
                onClick={onRedoDrawing}
                disabled={!canRedoDrawing}
                title="Redo Drawing (Ctrl+Y)"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 cursor-pointer"
              >
                <Redo2 className="w-3 h-3" />
                <span>Redo</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClearDrawings}
              disabled={drawingsCount === 0}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-rose-900/60 disabled:opacity-40 text-[11px] text-slate-200 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear</span>
            </button>

            <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
              {onClosePathsToPolygons && (
                <button
                  type="button"
                  onClick={() => void onClosePathsToPolygons()}
                  disabled={drawingsCount === 0 || savingToSurvey}
                  title="Close drawn paths and save directly as Survey Polygons"
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:py-1 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[11px] font-semibold text-slate-950 cursor-pointer whitespace-nowrap"
                >
                  <Pentagon className="w-3 h-3 shrink-0" />
                  <span>Close - Polygon</span>
                </button>
              )}

              {onSaveDrawingsToSurvey && (
                <button
                  type="button"
                  onClick={() => void onSaveDrawingsToSurvey()}
                  disabled={drawingsCount === 0 || savingToSurvey}
                  title="Save drawn lines as Tracks and closed shapes as Polygons"
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[11px] font-semibold text-white cursor-pointer whitespace-nowrap"
                >
                  {savingToSurvey ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Save className="w-3 h-3" />
                  )}
                  <span>Save</span>
                </button>
              )}

              <button
                type="button"
                onClick={onExitDrawMode}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:py-1 rounded bg-sky-600 hover:bg-sky-500 text-[11px] font-semibold text-white cursor-pointer whitespace-nowrap"
              >
                <Check className="w-3 h-3" />
                <span>Done</span>
              </button>
            </div>
          </div>
        </div>
      </div>
  );
};
