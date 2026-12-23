import React from 'react';
import {
  AlertCircle,
  Crosshair,
  Gauge,
  MapPin,
  Mountain,
  Pentagon,
  RefreshCw,
  Route,
  Satellite,
  Target,
} from 'lucide-react';
import type { CoordFormat, GpsTelemetry } from '../types/gis';
import {
  formatCompactArea,
  formatCoordPair,
  formatDistance,
  headingToCardinal,
} from '../utils/gisMath';

interface GpsDashboardStripProps {
  telemetry: GpsTelemetry;
  coordFormat: CoordFormat;
  onChangeCoordFormat: (fmt: CoordFormat) => void;
  waypointCount: number;
  activePolygonAreaSqM: number;
  activePolygonPerimeterM: number;
  activeTrackDistanceM: number;
  isTracking: boolean;
  onRetryGps: () => void;
  onOpenManualCoords: () => void;
  mobileCompact?: boolean;
}

const CompassDial: React.FC<{ heading: number | null }> = ({ heading }) => {
  const angle = heading ?? 0;
  return (
    <svg viewBox="0 0 36 36" className="w-8 h-8 shrink-0" aria-hidden="true">
      <circle cx="18" cy="18" r="16" fill="#07090E" stroke="#334155" strokeWidth="1.2" />
      <path d="M18 3V6M18 30V33M3 18H6M30 18H33" stroke="#64748B" strokeWidth="1.2" strokeLinecap="round" />
      <text x="18" y="8.5" textAnchor="middle" fill="#FACC15" fontSize="5.5" fontWeight="700" fontFamily="monospace">
        N
      </text>
      <g
        style={{
          transform: `rotate(${angle}deg)`,
          transformOrigin: '18px 18px',
          transition: 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {heading !== null ? (
          <>
            <polygon points="18,7 20.5,18 15.5,18" fill="#EF4444" />
            <polygon points="18,29 20.5,18 15.5,18" fill="#475569" />
          </>
        ) : (
          <circle cx="18" cy="18" r="2.5" fill="#475569" />
        )}
        <circle cx="18" cy="18" r="1.8" fill="#F8FAFC" />
      </g>
    </svg>
  );
};

const AccuracySignalBars: React.FC<{ accuracy: number | null }> = ({ accuracy }) => {
  let bars = 0;
  let activeColor = 'bg-slate-600';
  if (accuracy !== null) {
    if (accuracy <= 10) {
      bars = 4;
      activeColor = 'bg-emerald-400';
    } else if (accuracy <= 25) {
      bars = 3;
      activeColor = 'bg-sky-400';
    } else if (accuracy <= 50) {
      bars = 2;
      activeColor = 'bg-amber-400';
    } else {
      bars = 1;
      activeColor = 'bg-rose-400';
    }
  }

  return (
    <div
      className="flex items-end gap-0.5 h-3.5"
      title={
        accuracy !== null
          ? `Horizontal accuracy signal (±${accuracy.toFixed(1)} m)`
          : 'No active GPS accuracy signal'
      }
    >
      {[1, 2, 3, 4].map((level) => (
        <span
          key={level}
          className={`w-1 rounded-xs transition-colors ${
            level <= bars ? activeColor : 'bg-slate-800'
          }`}
          style={{ height: `${level * 3 + 2}px` }}
        />
      ))}
    </div>
  );
};

export const GpsDashboardStrip: React.FC<GpsDashboardStripProps> = ({
  telemetry,
  coordFormat,
  onChangeCoordFormat,
  waypointCount,
  activePolygonAreaSqM,
  activePolygonPerimeterM,
  activeTrackDistanceM,
  isTracking,
  onRetryGps,
  onOpenManualCoords,
  mobileCompact = false,
}) => {
  const coords = formatCoordPair(telemetry.latitude, telemetry.longitude, coordFormat);
  const effectiveHeading = telemetry.heading ?? telemetry.compassHeading;
  const cardinal = headingToCardinal(effectiveHeading);
  const speedKmh = telemetry.speed !== null ? (telemetry.speed * 3.6).toFixed(1) : '---';

  const statusMeta = (() => {
    switch (telemetry.status) {
      case 'active':
        return { label: 'GPS Lock', cls: 'text-emerald-400', glyph: '●' };
      case 'acquiring':
        return { label: 'Acquiring Fix', cls: 'text-amber-400', glyph: '◐' };
      case 'manual':
        return { label: 'Manual Entry', cls: 'text-sky-400', glyph: '◆' };
      case 'denied':
        return { label: 'GPS Denied', cls: 'text-rose-400', glyph: '✖' };
      case 'unavailable':
        return { label: 'GPS Unavailable', cls: 'text-rose-400', glyph: '✖' };
    }
  })();

  if (mobileCompact) {
    return (
      <section className="lg:hidden bg-[#090D16] border-b border-slate-800 px-3 py-1.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`text-[11px] font-medium shrink-0 ${statusMeta.cls}`}>
            {statusMeta.glyph}
          </span>
          <AccuracySignalBars accuracy={telemetry.accuracy} />
          <div className="font-mono-tabular text-xs font-semibold text-sky-300 truncate">
            {telemetry.latitude !== null && telemetry.longitude !== null
              ? `${coords.primary} · ${coords.secondary}`
              : statusMeta.label}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {telemetry.accuracy !== null && (
            <span className="font-mono-tabular text-[10px] text-slate-400">
              ±{telemetry.accuracy.toFixed(0)}m
            </span>
          )}
          {telemetry.errorMessage && telemetry.status !== 'manual' && (
            <button
              type="button"
              onClick={onOpenManualCoords}
              className="px-2 py-0.5 rounded bg-sky-600 text-[10px] font-semibold text-white cursor-pointer"
            >
              Set Coords
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="bg-[#090D16] border-b border-slate-800 px-3 sm:px-4 py-2.5 shrink-0">
      {/* GPS Error / Permission Alert Bar */}
      {telemetry.errorMessage && telemetry.status !== 'manual' && (
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded bg-rose-950/40 border border-rose-500/30 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{telemetry.errorMessage}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRetryGps}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry GPS</span>
            </button>
            <button
              type="button"
              onClick={onOpenManualCoords}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium transition-colors cursor-pointer"
            >
              <Crosshair className="w-3 h-3" />
              <span>Enter Coordinates</span>
            </button>
          </div>
        </div>
      )}

      {/* Primary Handheld GPS Telemetry Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-12 gap-2.5 items-stretch">
        {/* Large Coordinate Readout Block (spans 4 cols on lg) */}
        <div className="col-span-2 sm:col-span-4 lg:col-span-4 bg-[#0E1420] border border-slate-800 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] rounded px-3 py-2 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px] font-medium text-slate-400">
              <span className={statusMeta.cls}>
                {statusMeta.glyph} {statusMeta.label}
              </span>
              <span aria-hidden="true">·</span>
              <span>WGS84</span>
              <AccuracySignalBars accuracy={telemetry.accuracy} />
            </div>
            <div className="flex items-center gap-0.5 bg-[#07090E] p-0.5 rounded border border-slate-800">
              {(['DD', 'DMS', 'UTM'] as CoordFormat[]).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => onChangeCoordFormat(fmt)}
                  className={`px-2 py-0.5 text-[10px] font-mono-tabular font-semibold rounded transition-colors cursor-pointer ${
                    coordFormat === fmt
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-0.5">
            <div>
              <div className="text-[10px] text-slate-400 flex items-center gap-1">
                <Target className="w-2.5 h-2.5 text-sky-400" />
                <span>{coordFormat === 'UTM' ? 'Zone / Easting' : 'Latitude'}</span>
              </div>
              <div className="font-mono-tabular text-base sm:text-lg font-bold text-sky-300 tracking-tight truncate">
                {coords.primary}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">
                {coordFormat === 'UTM' ? 'Northing' : 'Longitude'}
              </div>
              <div className="font-mono-tabular text-base sm:text-lg font-bold text-sky-300 tracking-tight truncate">
                {coords.secondary}
              </div>
            </div>
          </div>
        </div>

        {/* Elevation & Accuracy */}
        <div className="col-span-1 sm:col-span-1 lg:col-span-2 bg-[#0E1420] border border-slate-800 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] rounded px-3 py-2 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-5 h-5 rounded bg-slate-800/80 border border-slate-700/70 flex items-center justify-center text-sky-400">
                <Mountain className="w-3 h-3" />
              </span>
              <span>Elevation</span>
            </span>
            <span className="text-[10px] text-slate-500">ASL</span>
          </div>
          <div className="font-mono-tabular text-lg font-semibold text-slate-100 mt-1">
            {telemetry.altitude !== null ? telemetry.altitude.toFixed(1) : '---'}
            <span className="text-xs text-slate-400 ml-1">m</span>
          </div>
          <div className="text-[11px] font-mono-tabular text-slate-400">
            Accuracy:{' '}
            <span className="text-slate-200">
              {telemetry.accuracy !== null ? `±${telemetry.accuracy.toFixed(1)} m` : 'N/A'}
            </span>
          </div>
        </div>

        {/* Direction / Compass Dial & Speed + Satellites */}
        <div className="col-span-1 sm:col-span-1 lg:col-span-2 bg-[#0E1420] border border-slate-800 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] rounded px-3 py-2 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] text-slate-400 flex items-center gap-1">
                <span>Heading</span>
                <span className="font-mono-tabular text-amber-300 font-semibold">{cardinal}</span>
              </div>
              <div className="font-mono-tabular text-lg font-semibold text-slate-100 leading-tight mt-0.5">
                {effectiveHeading !== null ? `${Math.round(effectiveHeading)}°` : '---°'}
              </div>
            </div>
            <CompassDial heading={effectiveHeading} />
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 mt-0.5">
            <span className="inline-flex items-center gap-1 font-mono-tabular text-slate-300">
              <Gauge className="w-3 h-3 text-amber-400" />
              <span>{speedKmh} km/h</span>
            </span>
            <span
              className="inline-flex items-center gap-1 truncate"
              title="Web Browsers do not expose raw NMEA satellite counts via standard Geolocation API"
            >
              <Satellite className="w-3 h-3 text-slate-500 shrink-0" />
              <span className="truncate">
                {telemetry.satellitesAvailable && telemetry.satelliteCount !== null
                  ? `${telemetry.satelliteCount} sats`
                  : 'N/A'}
              </span>
            </span>
          </div>
        </div>

        {/* Polygon Area & Perimeter */}
        <div className="col-span-1 sm:col-span-1 lg:col-span-2 bg-[#0E1420] border border-slate-800 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] rounded px-3 py-2 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-5 h-5 rounded bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <Pentagon className="w-3 h-3" />
              </span>
              <span>Polygon</span>
            </span>
            <span className="text-[10px] text-emerald-400 font-mono-tabular">
              {(activePolygonAreaSqM / 10000).toFixed(3)} ha
            </span>
          </div>
          <div className="font-mono-tabular text-lg font-semibold text-emerald-300 truncate mt-1">
            {formatCompactArea(activePolygonAreaSqM)}
          </div>
          <div className="text-[11px] font-mono-tabular text-slate-400 truncate">
            Perim:{' '}
            <span className="text-yellow-300">{formatDistance(activePolygonPerimeterM)}</span>
          </div>
        </div>

        {/* Waypoint Count & Track Distance */}
        <div className="col-span-1 sm:col-span-1 lg:col-span-2 bg-[#0E1420] border border-slate-800 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] rounded px-3 py-2 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-5 h-5 rounded bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400">
                <MapPin className="w-3 h-3" />
              </span>
              <span>Waypoints</span>
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] text-orange-300">
              <Route className="w-3 h-3 text-orange-400" />
              <span>{isTracking ? 'Rec' : 'Track'}</span>
            </span>
          </div>
          <div className="flex items-baseline justify-between mt-1">
            <span className="font-mono-tabular text-lg font-semibold text-rose-400">
              {waypointCount}
            </span>
            <span className="font-mono-tabular text-xs text-orange-300">
              {formatDistance(activeTrackDistanceM)}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 truncate">
            {isTracking ? 'Recording live track' : 'Total track distance'}
          </div>
        </div>
      </div>
    </section>
  );
};
