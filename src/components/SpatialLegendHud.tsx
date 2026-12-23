import React from 'react';
import { Activity, Eye, EyeOff, Sliders, X } from 'lucide-react';
import type { SpatialRasterOverlay } from '../types/gis';
import { formatContourValue, getColorRampCssGradient } from '../utils/spatialAnalysis';

interface SpatialLegendHudProps {
  overlay: SpatialRasterOverlay;
  compact?: boolean;
  docked?: boolean;
  onToggleVisible?: () => void;
  onOpenAnalyst?: () => void;
  onClear?: () => void;
}

export const SpatialLegendHud: React.FC<SpatialLegendHudProps> = ({
  overlay,
  compact = false,
  docked = false,
  onToggleVisible,
  onOpenAnalyst,
  onClear,
}) => {
  if (docked) {
    return (
      <div className="w-full bg-[#0D131F] border-t border-emerald-500/40 px-2.5 py-1.5 text-[11px] flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="font-display font-semibold text-slate-100 truncate max-w-[180px]">
            {overlay.title}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-1 min-w-[170px] max-w-md">
          <span className="font-mono-tabular text-[10px] text-slate-300 whitespace-nowrap shrink-0">
            {overlay.minValue.toFixed(1)}
            {overlay.unitLabel ? ` ${overlay.unitLabel}` : ''}
          </span>
          {overlay.showRaster !== false ? (
            <div
              className="h-2 flex-1 min-w-[60px] rounded border border-slate-700"
              style={{
                background: getColorRampCssGradient(
                  overlay.colorRamp,
                  Boolean(overlay.reverseColorRamp)
                ),
              }}
            />
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[9px] font-semibold text-amber-200 whitespace-nowrap">
              {overlay.contourStyle === 'topo' ? 'Topo Contours' : 'Contours Only'}
            </span>
          )}
          <span className="font-mono-tabular text-[10px] text-slate-300 whitespace-nowrap shrink-0">
            {overlay.maxValue.toFixed(1)}
            {overlay.unitLabel ? ` ${overlay.unitLabel}` : ''}
          </span>
          {overlay.showContours && overlay.contours.length > 0 && (
            <span className="font-mono-tabular text-[10px] text-sky-300 whitespace-nowrap shrink-0">
              {overlay.contourIntervalStep
                ? `ΔZ ${formatContourValue(overlay.contourIntervalStep, overlay.contourIntervalStep)}`
                : `${overlay.contourLevels?.length ?? new Set(overlay.contours.map((c) => c.level)).size} lvls`}
            </span>
          )}
          {overlay.stats.rmse !== null && (
            <span className="font-mono-tabular text-[10px] text-emerald-300 whitespace-nowrap shrink-0">
              RMSE {overlay.stats.rmse.toFixed(2)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {onToggleVisible && (
            <button
              type="button"
              onClick={onToggleVisible}
              title={overlay.visible ? 'Hide Surface' : 'Show Surface'}
              className="p-1 rounded text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              {overlay.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            </button>
          )}
          {onOpenAnalyst && (
            <button
              type="button"
              onClick={onOpenAnalyst}
              title="Configure Spatial Analyst"
              className="p-1 rounded text-sky-300 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5" />
            </button>
          )}
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              title="Clear Surface"
              className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`absolute ${
        compact
          ? 'left-2 bottom-2 max-w-[205px]'
          : 'left-3 bottom-12 sm:bottom-11 max-w-[245px]'
      } z-[440] bg-[#0B0E17]/92 backdrop-blur-md border border-emerald-500/50 rounded-lg px-2.5 py-2 shadow-xl text-[11px]`}
    >
      <div className="flex items-center justify-between gap-2 mb-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <Activity className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="font-display font-semibold text-slate-100 truncate">
            {overlay.title}
          </span>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {onToggleVisible && (
            <button
              type="button"
              onClick={onToggleVisible}
              title={overlay.visible ? 'Hide Surface' : 'Show Surface'}
              className="p-1 rounded text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              {overlay.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
            </button>
          )}
          {onOpenAnalyst && (
            <button
              type="button"
              onClick={onOpenAnalyst}
              title="Configure Spatial Analyst"
              className="p-1 rounded text-sky-300 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <Sliders className="w-3 h-3" />
            </button>
          )}
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              title="Clear Surface"
              className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {overlay.showRaster !== false ? (
        <div
          className="h-2 w-full rounded border border-slate-700"
          style={{
            background: getColorRampCssGradient(
              overlay.colorRamp,
              Boolean(overlay.reverseColorRamp)
            ),
          }}
        />
      ) : (
        <div className="flex items-center gap-2 py-0.5 text-[10px] text-amber-200">
          <span
            className="inline-block w-6 h-0.5 rounded"
            style={{
              backgroundColor: overlay.contourStyle === 'topo' ? '#9A3412' : '#FFFFFF',
            }}
          />
          <span>
            {overlay.contourStyle === 'topo'
              ? 'Topographic Contours (MSL)'
              : 'Contour Isolines Only'}
          </span>
        </div>
      )}
      <div className="flex items-center justify-between gap-2 mt-1 font-mono-tabular text-[10px] text-slate-300">
        <span>
          {overlay.minValue.toFixed(1)}
          {overlay.unitLabel ? ` ${overlay.unitLabel}` : ''}
        </span>
        {overlay.stats.rmse !== null && (
          <span className="text-emerald-300">RMSE {overlay.stats.rmse.toFixed(2)}</span>
        )}
        <span>
          {overlay.maxValue.toFixed(1)}
          {overlay.unitLabel ? ` ${overlay.unitLabel}` : ''}
        </span>
      </div>
      {overlay.showContours && overlay.contours.length > 0 && (
        <div className="mt-1 pt-1 border-t border-slate-800/80 flex items-center justify-between text-[10px] font-mono-tabular text-sky-300">
          <span>
            Contours:{' '}
            {overlay.contourLevels?.length ??
              new Set(overlay.contours.map((c) => c.level)).size}{' '}
            lvls
          </span>
          {overlay.contourIntervalStep && (
            <span>
              ΔZ {formatContourValue(overlay.contourIntervalStep, overlay.contourIntervalStep)}
              {overlay.unitLabel ? ` ${overlay.unitLabel}` : ''}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
