import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Loader2,
  MapPin,
  Pentagon,
  Search,
  X,
} from 'lucide-react';
import type { SurveyPolygon, Waypoint } from '../types/gis';
import {
  parseDirectCoordinates,
  searchLocalSurveyItems,
  searchNominatimLocations,
  type SearchResultLocation,
} from '../utils/locationSearch';

export interface RemotePlaceSuggestion {
  id: string;
  title: string;
  subtitle: string;
  raw: unknown;
}

interface MapSearchBarProps {
  mode: 'google' | 'osm';
  waypoints: Waypoint[];
  polygons: SurveyPolygon[];
  compact?: boolean;
  // Optional Google Places Autocomplete integration (provided inside GoogleGpsMapViewport)
  remoteSuggestions?: RemotePlaceSuggestion[];
  remoteLoading?: boolean;
  remoteError?: string | null;
  onQueryChange?: (query: string) => void;
  onSelectRemoteSuggestion?: (item: RemotePlaceSuggestion) => Promise<void>;
  onSubmitRemoteQuery?: (query: string) => Promise<void>;
  onSelectLocalLocation: (loc: SearchResultLocation) => void;
  fullWidth?: boolean;
  autoFocusInput?: boolean;
  onCloseMobile?: () => void;
}

export const MapSearchBar: React.FC<MapSearchBarProps> = ({
  mode,
  waypoints,
  polygons,
  compact = false,
  remoteSuggestions = [],
  remoteLoading = false,
  remoteError = null,
  onQueryChange,
  onSelectRemoteSuggestion,
  onSubmitRemoteQuery,
  onSelectLocalLocation,
  fullWidth = false,
  autoFocusInput = false,
  onCloseMobile,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [expanded, setExpanded] = useState(!compact);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);

  // OSM state when mode === 'osm'
  const [osmResults, setOsmResults] = useState<SearchResultLocation[]>([]);
  const [osmLoading, setOsmLoading] = useState(false);
  const [osmError, setOsmError] = useState<string | null>(null);

  useEffect(() => {
    setExpanded(!compact || fullWidth);
  }, [compact, fullWidth]);

  useEffect(() => {
    if (autoFocusInput) {
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [autoFocusInput]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Debounced Nominatim fetch when mode === 'osm'
  useEffect(() => {
    if (mode !== 'osm') return;
    const trimmed = query.trim();
    if (trimmed.length < 2 || parseDirectCoordinates(trimmed)) {
      setOsmResults([]);
      setOsmError(null);
      setOsmLoading(false);
      return;
    }

    const controller = new AbortController();
    setOsmLoading(true);
    setOsmError(null);
    const timer = window.setTimeout(() => {
      void searchNominatimLocations(trimmed, controller.signal)
        .then((res) => {
          setOsmResults(res);
          setOsmLoading(false);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setOsmResults([]);
          setOsmError(
            navigator.onLine
              ? 'Location search unavailable right now.'
              : 'Offline — showing local waypoints & polygons only.'
          );
          setOsmLoading(false);
        });
    }, 320);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [mode, query]);

  const localResults = useMemo(() => {
    const list: SearchResultLocation[] = [];
    const coord = parseDirectCoordinates(query);
    if (coord) list.push(coord);
    list.push(...searchLocalSurveyItems(query, waypoints, polygons));
    return list;
  }, [query, waypoints, polygons]);

  const isLoading = mode === 'google' ? remoteLoading : osmLoading;
  const activeError = mode === 'google' ? remoteError : osmError;
  const remoteList: RemotePlaceSuggestion[] = useMemo(() => {
    if (mode === 'google') return remoteSuggestions;
    return osmResults.map((r) => ({
      id: r.id,
      title: r.title,
      subtitle: r.subtitle,
      raw: r,
    }));
  }, [mode, remoteSuggestions, osmResults]);

  const handleInputChange = (val: string) => {
    setQuery(val);
    setOpen(true);
    onQueryChange?.(val);
  };

  const handleClear = () => {
    setQuery('');
    setOsmResults([]);
    setOsmError(null);
    setOpen(false);
    onQueryChange?.('');
    if (compact) setExpanded(false);
    onCloseMobile?.();
  };

  const handlePickLocal = (loc: SearchResultLocation) => {
    setQuery(loc.title);
    setOpen(false);
    onSelectLocalLocation(loc);
  };

  const handlePickRemote = async (item: RemotePlaceSuggestion) => {
    setOpen(false);
    if (mode === 'google') {
      setQuery(item.title);
      await onSelectRemoteSuggestion?.(item);
    } else {
      const loc = item.raw as SearchResultLocation;
      setQuery(loc.title);
      onSelectLocalLocation(loc);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    if (localResults.length > 0 && parseDirectCoordinates(trimmed)) {
      handlePickLocal(localResults[0]);
      return;
    }

    if (remoteList.length > 0) {
      await handlePickRemote(remoteList[0]);
      return;
    }

    if (localResults.length > 0) {
      handlePickLocal(localResults[0]);
      return;
    }

    if (mode === 'google' && onSubmitRemoteQuery) {
      setOpen(false);
      await onSubmitRemoteQuery(trimmed);
    } else if (mode === 'osm') {
      setOsmLoading(true);
      try {
        const res = await searchNominatimLocations(trimmed);
        setOsmResults(res);
        if (res.length > 0) {
          handlePickLocal(res[0]);
        } else {
          setOsmError(`No places found for "${trimmed}".`);
          setOpen(true);
        }
      } catch {
        setOsmError('Unable to reach location search.');
        setOpen(true);
      } finally {
        setOsmLoading(false);
      }
    }
  };

  if (compact && !expanded) {
    return (
      <button
        type="button"
        onClick={() => {
          setExpanded(true);
          setTimeout(() => inputRef.current?.focus(), 40);
        }}
        title="Search location by name"
        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0B0E17]/92 border border-slate-700/80 shadow-lg backdrop-blur-sm text-[10px] font-medium text-sky-300 hover:bg-slate-800 w-fit cursor-pointer"
      >
        <Search className="w-3 h-3" />
        <span>Search Location</span>
      </button>
    );
  }

  const showDropdown =
    open &&
    (query.trim().length > 0 || localResults.length > 0 || remoteList.length > 0 || Boolean(activeError));

  return (
    <div
      ref={rootRef}
      className={fullWidth ? 'relative w-full' : 'relative w-[170px] md:w-[205px] lg:w-[245px] max-w-full'}
    >
      <form
        onSubmit={(e) => void handleFormSubmit(e)}
        className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#111722] border border-slate-700/90 focus-within:border-sky-500"
      >
        {isLoading ? (
          <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin shrink-0" />
        ) : (
          <Search className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        )}
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => handleInputChange(e.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
          placeholder="Search place, city, or waypoint..."
          aria-label="Search location by name"
          className="flex-1 min-w-0 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
        />
        {(query.length > 0 || compact || Boolean(onCloseMobile)) && (
          <button
            type="button"
            onClick={handleClear}
            title="Clear search"
            className="p-0.5 rounded text-slate-400 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </form>

      {showDropdown && (
        <div className="absolute left-0 right-0 mt-1 z-[475] rounded bg-[#0B0E17]/96 border border-slate-700 shadow-2xl max-h-60 overflow-y-auto divide-y divide-slate-800/80 backdrop-blur-md">
          {localResults.map((loc) => (
            <button
              key={loc.id}
              type="button"
              onClick={() => handlePickLocal(loc)}
              className="w-full px-3 py-2 text-left hover:bg-slate-800/80 transition-colors flex items-start gap-2 cursor-pointer"
            >
              {loc.source === 'waypoint' ? (
                <MapPin className="w-3.5 h-3.5 text-rose-400 mt-0.5 shrink-0" />
              ) : loc.source === 'polygon' ? (
                <Pentagon className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
              ) : (
                <Crosshair className="w-3.5 h-3.5 text-sky-400 mt-0.5 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-white truncate">{loc.title}</div>
                <div className="text-[10px] text-slate-400 truncate">{loc.subtitle}</div>
              </div>
            </button>
          ))}

          {remoteList.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => void handlePickRemote(item)}
              className="w-full px-3 py-2 text-left hover:bg-slate-800/80 transition-colors flex items-start gap-2 cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-sky-400 mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-white truncate">{item.title}</div>
                {item.subtitle && (
                  <div className="text-[10px] text-slate-400 truncate">{item.subtitle}</div>
                )}
              </div>
            </button>
          ))}

          {activeError && (
            <div className="px-3 py-2 text-[11px] text-amber-300">{activeError}</div>
          )}

          {!isLoading &&
            !activeError &&
            query.trim().length >= 2 &&
            localResults.length === 0 &&
            remoteList.length === 0 && (
              <div className="px-3 py-2 text-[11px] text-slate-400">
                Press Enter to search for "{query.trim()}"
              </div>
            )}
        </div>
      )}
    </div>
  );
};
