import React, { useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  History,
  Pause,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import type { SatelliteWaybackRelease } from '../utils/satelliteWayback';

interface SatelliteHistoryBarProps {
  releases: SatelliteWaybackRelease[];
  selectedIndex: number;
  loading?: boolean;
  isPlaying?: boolean;
  compact?: boolean;
  onSelectIndex: (index: number) => void;
  onTogglePlay: () => void;
  onClose: () => void;
}

export const SatelliteHistoryBar: React.FC<SatelliteHistoryBarProps> = ({
  releases,
  selectedIndex,
  loading = false,
  isPlaying = false,
  compact = false,
  onSelectIndex,
  onTogglePlay,
  onClose,
}) => {
  const safeIndex = Math.max(0, Math.min(releases.length - 1, selectedIndex));
  const current = releases[safeIndex];
  const isLatest = current?.isLatest ?? safeIndex === releases.length - 1;

  // Build quick-jump anchors: oldest (5Y ago), distinct calendar years, and Recently Published
  const quickAnchors = useMemo(() => {
    if (releases.length === 0) return [];
    const seenYears = new Set<string>();
    const anchors: Array<{ label: string; index: number; isLatest?: boolean }> = [];

    releases.forEach((rel, idx) => {
      if (rel.isLatest) return;
      const year = rel.date.slice(0, 4);
      if (!seenYears.has(year)) {
        seenYears.add(year);
        anchors.push({
          label: idx === 0 ? `${year} (5Y)` : year,
          index: idx,
        });
      }
    });

    const latestIdx = releases.length - 1;
    if (latestIdx >= 0) {
      anchors.push({
        label: 'Recently Published',
        index: latestIdx,
        isLatest: true,
      });
    }
    return anchors;
  }, [releases]);

  if (!current) return null;

  const canStepPrev = safeIndex > 0;
  const canStepNext = safeIndex < releases.length - 1;
  const currentYear = current.isLatest ? 'Recently Published' : current.date.slice(0, 4);

  return (
    <div
      className={`w-full bg-[#0B0E17] border-t border-slate-700/90 ${
        compact ? 'px-2.5 py-1.5' : 'px-3 py-2'
      }`}
    >
      <div className="flex flex-col gap-1.5">
        {/* Top Row: Period Header + Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <History className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-[11px] sm:text-xs font-semibold text-slate-100 whitespace-nowrap">
              Satellite Imagery Period
            </span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span
              className={`text-[11px] sm:text-xs font-mono-tabular font-semibold truncate ${
                isLatest ? 'text-emerald-300' : 'text-amber-300'
              }`}
              title={current.title}
            >
              {current.label}
            </span>
            {!isLatest && (
              <span className="hidden sm:inline text-[10px] font-mono-tabular text-slate-400 whitespace-nowrap">
                ({safeIndex + 1}/{releases.length})
              </span>
            )}
            {loading && (
              <span className="text-[10px] text-slate-400 whitespace-nowrap">
                Loading archive...
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => canStepPrev && onSelectIndex(safeIndex - 1)}
              disabled={!canStepPrev}
              title="Previous Satellite Period"
              aria-label="Previous satellite period"
              className="w-7 h-7 inline-flex items-center justify-center rounded bg-[#111722] border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              disabled={releases.length < 2}
              title={isPlaying ? 'Pause 5-Year Timelapse' : 'Play 5-Year Satellite Timelapse'}
              className={`inline-flex items-center gap-1 px-2 h-7 rounded border text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                isPlaying
                  ? 'bg-amber-500/20 border-amber-400/70 text-amber-200 hover:bg-amber-500/30'
                  : 'bg-[#111722] border-slate-700 text-slate-200 hover:bg-slate-800'
              }`}
            >
              {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span className="hidden sm:inline">{isPlaying ? 'Pause' : 'Play 5Y'}</span>
            </button>

            <button
              type="button"
              onClick={() => canStepNext && onSelectIndex(safeIndex + 1)}
              disabled={!canStepNext}
              title="Next Satellite Period"
              aria-label="Next satellite period"
              className="w-7 h-7 inline-flex items-center justify-center rounded bg-[#111722] border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            {!isLatest && (
              <button
                type="button"
                onClick={() => onSelectIndex(releases.length - 1)}
                title="Jump to Recently Published Satellite View"
                className="inline-flex items-center gap-1 px-2 h-7 rounded bg-emerald-600/20 border border-emerald-500/50 text-emerald-300 hover:bg-emerald-600/35 text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Recent</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              title="Hide Historical Satellite Bar"
              aria-label="Hide historical satellite bar"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Middle Row: Scrubber Slider from 5 Years Ago -> Recently Published */}
        <div className="flex items-center gap-2.5">
          <span className="text-[10px] font-mono-tabular text-slate-400 whitespace-nowrap shrink-0">
            {releases[0]?.date.slice(0, 7) || '5Y Ago'}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(0, releases.length - 1)}
            step={1}
            value={safeIndex}
            aria-label="Satellite imagery release period from last 5 years to recently published"
            onChange={(e) => onSelectIndex(Number(e.target.value))}
            className="flex-1 h-1.5 accent-amber-400 cursor-pointer"
          />
          <span className="text-[10px] font-mono-tabular text-emerald-300 whitespace-nowrap shrink-0">
            Recent
          </span>
        </div>

        {/* Bottom Row: Year Quick-Jump Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {quickAnchors.map((anchor, idx) => {
            const nextAnchor = quickAnchors[idx + 1];
            const isActiveBucket = anchor.isLatest
              ? isLatest
              : !isLatest &&
                safeIndex >= anchor.index &&
                (!nextAnchor || safeIndex < nextAnchor.index);
            const activeYearMatch = !anchor.isLatest && currentYear === anchor.label.slice(0, 4);
            const highlighted = isActiveBucket || activeYearMatch;
            return (
              <button
                key={anchor.label}
                type="button"
                onClick={() => onSelectIndex(anchor.index)}
                className={`px-2 py-0.5 rounded border text-[10px] font-mono-tabular font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  highlighted
                    ? anchor.isLatest
                      ? 'bg-emerald-600/25 border-emerald-400/70 text-emerald-200'
                      : 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                    : 'bg-[#111722] border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                }`}
              >
                {anchor.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
