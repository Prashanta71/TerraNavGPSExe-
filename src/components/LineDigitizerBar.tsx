import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  Crosshair,
  Loader2,
  Palette,
  Pentagon,
  Redo2,
  Route as RouteIcon,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  LINE_FEATURE_PRESETS,
  type LineDashStyle,
  type LineFeatureCategory,
  type PolygonVertex,
} from '../types/gis';
import {
  formatDistance,
  formatDistanceMulti,
  polylineSegmentMetrics,
  polylineSinuosityRatio,
  polylineStraightSpanMeters,
  polylineTotalLengthMeters,
} from '../utils/gisMath';
import { LINE_STYLE_OPTIONS } from '../utils/layerSymbology';

export const QUICK_LINE_COLORS = [
  { hex: '#F97316', label: 'Road Orange' },
  { hex: '#38BDF8', label: 'River Blue' },
  { hex: '#06B6D4', label: 'Canal Cyan' },
  { hex: '#A855F7', label: 'Trail Purple' },
  { hex: '#EF4444', label: 'Pipeline Red' },
  { hex: '#FACC15', label: 'Survey Yellow' },
  { hex: '#22C55E', label: 'Green' },
];

interface LineDigitizerBarProps {
  compact?: boolean;
  lineCategory: LineFeatureCategory;
  lineColor: string;
  lineStyle: LineDashStyle;
  lineName: string;
  lineRoadSnap: boolean;
  canUseRoadSnap?: boolean;
  isRouting?: boolean;
  anchorPoints: PolygonVertex[];
  displayPoints: PolygonVertex[];
  canRedo: boolean;
  colorBarOpen?: boolean;
  onToggleColorBar?: () => void;
  onChangeCategory: (category: LineFeatureCategory) => void;
  onChangeColor: (color: string) => void;
  onChangeLineStyle: (style: LineDashStyle) => void;
  onChangeName: (name: string) => void;
  onToggleRoadSnap?: (enabled: boolean) => void;
  onDropAtCenter: () => void;
  onUndo: () => void;
  onRedo?: () => void;
  onCancel: () => void;
  onFinish: () => void;
  onCloseToPolygon?: () => void;
}

export const LineDigitizerBar: React.FC<LineDigitizerBarProps> = ({
  compact = false,
  lineCategory,
  lineColor,
  lineStyle,
  lineName,
  lineRoadSnap,
  canUseRoadSnap = true,
  isRouting = false,
  anchorPoints,
  displayPoints,
  canRedo,
  colorBarOpen,
  onToggleColorBar,
  onChangeCategory,
  onChangeColor,
  onChangeLineStyle,
  onChangeName,
  onToggleRoadSnap,
  onDropAtCenter,
  onUndo,
  onRedo,
  onCancel,
  onFinish,
  onCloseToPolygon,
}) => {
  const [localColorBarOpen, setLocalColorBarOpen] = useState<boolean>(false);
  const isColorBarOpen = colorBarOpen ?? localColorBarOpen;
  const handleToggleColorBar = () => {
    if (onToggleColorBar) {
      onToggleColorBar();
    } else {
      setLocalColorBarOpen((v) => !v);
    }
  };

  const activePreset =
    LINE_FEATURE_PRESETS.find((p) => p.id === lineCategory) ?? LINE_FEATURE_PRESETS[0];

  const totalM = polylineTotalLengthMeters(displayPoints);
  const straightM = polylineStraightSpanMeters(displayPoints);
  const sinuosity = polylineSinuosityRatio(displayPoints);
  const segments = polylineSegmentMetrics(displayPoints);
  const lastSeg = segments.length > 0 ? segments[segments.length - 1] : null;
  const multi = formatDistanceMulti(totalM);

  return (
    <div
      className={`w-full bg-[#0B0E17] border-t-2 border-cyan-400/75 space-y-1.5 ${
        compact ? 'px-2 py-1.5' : 'px-3 py-2'
      }`}
    >
      {/* Row 1: Category Presets + Show/Collapse Color Bar + Dash Style + Direct Line Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 min-w-0">
        <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-0.5 min-w-0">
          {LINE_FEATURE_PRESETS.map((preset) => {
            const active = lineCategory === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onChangeCategory(preset.id)}
                title={`${preset.label} preset`}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] sm:text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100 font-semibold'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: preset.defaultColor }}
                />
                <span>{preset.shortLabel}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto min-w-0">
          {/* Show / Collapse Direct Line Color Bar Toggle */}
          <button
            type="button"
            onClick={handleToggleColorBar}
            aria-expanded={isColorBarOpen}
            title={isColorBarOpen ? 'Collapse Direct Line Color Bar' : 'Show Direct Line Color Bar'}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold transition-colors cursor-pointer ${
              isColorBarOpen
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <span
              className="w-2.5 h-2.5 rounded-full border border-white/60 shrink-0"
              style={{ backgroundColor: lineColor }}
            />
            <Palette className="w-3 h-3 text-cyan-300 shrink-0" />
            <span>{isColorBarOpen ? 'Hide Colors' : 'Line Color'}</span>
            <ChevronDown
              className={`w-3 h-3 transition-transform ${isColorBarOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {/* Dash style selector */}
          <select
            value={lineStyle}
            onChange={(e) => onChangeLineStyle(e.target.value as LineDashStyle)}
            title="Line dash pattern"
            aria-label="Line dash pattern"
            className="h-6 px-1.5 rounded bg-slate-900 border border-slate-700 text-[10px] text-slate-200 focus:outline-none focus:border-cyan-400 cursor-pointer"
          >
            {LINE_STYLE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.shortLabel}
              </option>
            ))}
          </select>

          {canUseRoadSnap && onToggleRoadSnap && (
            <button
              type="button"
              onClick={() => onToggleRoadSnap(!lineRoadSnap)}
              title="Snap segments between anchors to road network curves"
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold transition-colors cursor-pointer ${
                lineRoadSnap
                  ? 'bg-emerald-600/25 border-emerald-500/70 text-emerald-300'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              <RouteIcon className="w-3 h-3" />
              <span>{lineRoadSnap ? 'Snap: Road' : 'Direct Line'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Direct Line Color Bar */}
      {isColorBarOpen && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1.5 rounded bg-[#07090E] border border-cyan-500/40">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
              Direct Line Color
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_LINE_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => onChangeColor(c.hex)}
                title={c.label}
                aria-label={c.label}
                className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                  lineColor.toLowerCase() === c.hex.toLowerCase()
                    ? 'border-white scale-110 ring-2 ring-cyan-400/80'
                    : 'border-slate-600 hover:scale-105'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>
        </div>
      )}

      {/* Row 2: Live Measurements + Name Input + Responsive Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-1.5 pt-1 border-t border-slate-800/80 min-w-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-cyan-300">
            <span
              className="w-2.5 h-1 rounded-full shrink-0"
              style={{ backgroundColor: lineColor }}
            />
            <span className="truncate">
              {activePreset.label} · {anchorPoints.length} pts
              {anchorPoints.length >= 2 ? ` · ${Math.max(1, anchorPoints.length - 1)} seg` : ''}
            </span>
            {isRouting && <Loader2 className="w-3 h-3 animate-spin text-emerald-400 shrink-0" />}
          </div>
          <div className="text-[10px] sm:text-[11px] font-mono-tabular text-slate-300 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {displayPoints.length < 2 ? (
              <span>
                Tap map along {activePreset.shortLabel} or Drop at Crosshair (min 2 points)
              </span>
            ) : (
              <>
                <span className="text-cyan-200 font-semibold">
                  Length: {formatDistance(totalM)}
                </span>
                <span className="text-slate-400">
                  ({totalM >= 1000 ? `${multi.miles.toFixed(3)} mi` : `${multi.feet.toFixed(0)} ft`})
                </span>
                <span>Straight: {formatDistance(straightM)}</span>
                {sinuosity !== null && (
                  <span className="text-amber-300">Sinuosity: {sinuosity.toFixed(2)}×</span>
                )}
                {lastSeg && !lineRoadSnap && (
                  <span className="text-slate-400">
                    Last: {formatDistance(lastSeg.lengthMeters)} · {Math.round(lastSeg.bearingDeg)}°{' '}
                    {lastSeg.cardinal}
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto min-w-0">
          <input
            type="text"
            value={lineName}
            onChange={(e) => onChangeName(e.target.value)}
            maxLength={120}
            placeholder={`${activePreset.shortLabel} name...`}
            className="flex-1 min-w-[96px] sm:flex-initial sm:w-36 h-7 px-2 rounded bg-[#07090E] border border-slate-700 text-[11px] text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />

          <button
            type="button"
            onClick={onDropAtCenter}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-cyan-500/20 border border-cyan-400/60 hover:bg-cyan-500/35 text-[11px] font-medium text-cyan-200 transition-colors cursor-pointer"
            title="Add line vertex at center crosshair"
          >
            <Crosshair className="w-3 h-3" />
            <span>Drop</span>
          </button>

          <button
            type="button"
            onClick={onUndo}
            disabled={anchorPoints.length === 0}
            title="Undo Last Vertex (Ctrl+Z)"
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 transition-colors cursor-pointer"
          >
            <Undo2 className="w-3 h-3" />
            <span>Undo</span>
          </button>

          {onRedo && (
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo Vertex (Ctrl+Y)"
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 transition-colors cursor-pointer"
            >
              <Redo2 className="w-3 h-3" />
              <span>Redo</span>
            </button>
          )}

          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-rose-900/60 text-[11px] text-slate-200 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            <span>Cancel</span>
          </button>

          {/* Guaranteed full-width-on-mobile primary action row so Close - Polygon never clips */}
          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            {onCloseToPolygon && (
              <button
                type="button"
                onClick={onCloseToPolygon}
                disabled={displayPoints.length < 3 || isRouting}
                title="Close line path into a Survey Polygon"
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:py-1 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[11px] font-semibold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Pentagon className="w-3 h-3 shrink-0" />
                <span>Close - Polygon</span>
              </button>
            )}

            <button
              type="button"
              onClick={onFinish}
              disabled={displayPoints.length < 2 || isRouting}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[11px] font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Check className="w-3 h-3 shrink-0" />
              <span>Save Line</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

