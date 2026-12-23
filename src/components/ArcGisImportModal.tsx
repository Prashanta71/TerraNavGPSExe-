import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Download,
  FileArchive,
  FolderOpen,
  Globe,
  Link2,
  Loader2,
  MapPin,
  Pentagon,
  Route,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  fetchAndParseArcGisUrl,
  parseArcGisFiles,
  type ArcGisImportBundle,
  type CrsOverride,
} from '../utils/shapefileImport';
import {
  buildSingleShapefilePackage,
  triggerDownload,
  type GeneratedShapefilePackage,
  type SingleShapefileTarget,
} from '../utils/gisExport';

interface ArcGisImportModalProps {
  open: boolean;
  onClose: () => void;
  onImportBundle: (
    bundle: ArcGisImportBundle,
    selection: { waypoints: boolean; polygons: boolean; tracks: boolean },
    onProgress?: (done: number, total: number) => void
  ) => Promise<void>;
  onSaveSingleShapefileInSurvey?: (pkg: GeneratedShapefilePackage) => Promise<void>;
}

type ImportSourceTab = 'file' | 'url';
type CrsMode = 'auto' | 'wgs84' | 'web_mercator' | 'utm';
type CompanionExt = 'shp' | 'dbf' | 'prj' | 'cpg';

const COMPANION_SLOTS: Array<{
  ext: CompanionExt;
  title: string;
  role: string;
  required?: boolean;
}> = [
  { ext: 'shp', title: '.shp', role: 'Geometry', required: true },
  { ext: 'dbf', title: '.dbf', role: 'Attributes' },
  { ext: 'prj', title: '.prj', role: 'Projection' },
  { ext: 'cpg', title: '.cpg', role: 'Encoding' },
];

function getFileExt(name: string): string {
  const trimmed = name.trim();
  const dot = trimmed.lastIndexOf('.');
  return dot >= 0 ? trimmed.slice(dot + 1).toLowerCase() : '';
}

export const ArcGisImportModal: React.FC<ArcGisImportModalProps> = ({
  open,
  onClose,
  onImportBundle,
  onSaveSingleShapefileInSurvey,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const slotInputRef = useRef<HTMLInputElement | null>(null);
  const activeSlotExtRef = useRef<CompanionExt | null>(null);

  const [sourceTab, setSourceTab] = useState<ImportSourceTab>('file');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [arcGisUrl, setArcGisUrl] = useState('');
  const [crsMode, setCrsMode] = useState<CrsMode>('auto');
  const [utmZone, setUtmZone] = useState<number>(43);
  const [utmHemi, setUtmHemi] = useState<'N' | 'S'>('N');

  const [isDragging, setIsDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [singleNotice, setSingleNotice] = useState<string | null>(null);
  const [singleBusy, setSingleBusy] = useState(false);
  const [bundle, setBundle] = useState<ArcGisImportBundle | null>(null);

  const [includeWaypoints, setIncludeWaypoints] = useState(true);
  const [includePolygons, setIncludePolygons] = useState(true);
  const [includeTracks, setIncludeTracks] = useState(true);
  const [singleExtractKey, setSingleExtractKey] = useState<string>('');

  useEffect(() => {
    if (!open || sourceTab !== 'file') return;
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute('webkitdirectory', '');
      folderInputRef.current.setAttribute('directory', '');
    }
  }, [open, sourceTab]);

  const buildCrsOverride = (): CrsOverride => {
    if (crsMode === 'wgs84') return { mode: 'wgs84' };
    if (crsMode === 'web_mercator') return { mode: 'web_mercator' };
    if (crsMode === 'utm') return { mode: 'utm', zone: utmZone, hemisphere: utmHemi };
    return { mode: 'auto' };
  };

  // Re-parse selected files automatically whenever files or CRS override changes
  useEffect(() => {
    if (!open || sourceTab !== 'file') return;
    if (selectedFiles.length === 0) {
      setBundle(null);
      setParsing(false);
      return;
    }

    const hasPrimaryGeometry = selectedFiles.some((f) => {
      const ext = getFileExt(f.name);
      return ext === 'shp' || ext === 'zip' || ext === 'geojson' || ext === 'json';
    });

    // Wait calmly until .shp (or .zip/.geojson) is provided if user starts by picking .dbf/.prj/.cpg
    if (!hasPrimaryGeometry) {
      setBundle(null);
      setParsing(false);
      setErrorMsg(null);
      return;
    }

    let cancelled = false;
    const crs = buildCrsOverride();
    setParsing(true);
    setErrorMsg(null);

    void parseArcGisFiles(selectedFiles, crs)
      .then((res) => {
        if (cancelled) return;
        setBundle(res);
        setIncludeWaypoints(res.waypoints.length > 0);
        setIncludePolygons(res.polygons.length > 0);
        setIncludeTracks(res.tracks.length > 0);
      })
      .catch((err) => {
        if (cancelled) return;
        setBundle(null);
        setErrorMsg(err instanceof Error ? err.message : 'Failed to parse Shapefile.');
      })
      .finally(() => {
        if (!cancelled) setParsing(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFiles, crsMode, utmZone, utmHemi, open, sourceTab]);

  const companionStatus = useMemo(() => {
    const byExt: Record<CompanionExt | 'zip' | 'json', File[]> = {
      shp: [],
      dbf: [],
      prj: [],
      cpg: [],
      zip: [],
      json: [],
    };
    for (const f of selectedFiles) {
      const ext = getFileExt(f.name);
      if (ext === 'shp' || ext === 'dbf' || ext === 'prj' || ext === 'cpg' || ext === 'zip') {
        byExt[ext].push(f);
      } else if (ext === 'geojson' || ext === 'json') {
        byExt.json.push(f);
      }
    }
    return byExt;
  }, [selectedFiles]);

  const singleExtractOptions = useMemo(() => {
    if (!bundle) return [] as Array<{ key: string; label: string; target: SingleShapefileTarget }>;
    const opts: Array<{ key: string; label: string; target: SingleShapefileTarget }> = [];
    if (bundle.polygons.length > 0) {
      opts.push({
        key: 'layer_polygons',
        label: `Layer: All Polygons (${bundle.polygons.length})`,
        target: { kind: 'layer_polygons' },
      });
    }
    if (bundle.tracks.length > 0) {
      opts.push({
        key: 'layer_tracks',
        label: `Layer: All Lines / Tracks (${bundle.tracks.length})`,
        target: { kind: 'layer_tracks' },
      });
    }
    if (bundle.waypoints.length > 0) {
      opts.push({
        key: 'layer_waypoints',
        label: `Layer: All Waypoints (${bundle.waypoints.length})`,
        target: { kind: 'layer_waypoints' },
      });
    }
    bundle.polygons.slice(0, 100).forEach((p, idx) => {
      opts.push({
        key: `polygon:${p.id}`,
        label: `Polygon #${idx + 1}: ${p.name}`,
        target: { kind: 'polygon', id: p.id },
      });
    });
    bundle.tracks.slice(0, 100).forEach((t, idx) => {
      opts.push({
        key: `track:${t.id}`,
        label: `Line #${idx + 1}: ${t.name}`,
        target: { kind: 'track', id: t.id },
      });
    });
    bundle.waypoints.slice(0, 100).forEach((w, idx) => {
      opts.push({
        key: `waypoint:${w.id}`,
        label: `Waypoint #${idx + 1}: ${w.code} — ${w.name}`,
        target: { kind: 'waypoint', id: w.id },
      });
    });
    return opts;
  }, [bundle]);

  useEffect(() => {
    if (singleExtractOptions.length === 0) {
      setSingleExtractKey('');
    } else if (!singleExtractOptions.some((o) => o.key === singleExtractKey)) {
      setSingleExtractKey(singleExtractOptions[0].key);
    }
  }, [singleExtractOptions, singleExtractKey]);

  if (!open) return null;

  const handleFileSelection = (
    incomingList: FileList | File[],
    mode: 'merge' | 'replace' = 'merge',
    slotExt: CompanionExt | null = null
  ) => {
    const allowedExts = new Set(['zip', 'shp', 'dbf', 'prj', 'cpg', 'shx', 'geojson', 'json']);
    const incoming = Array.from(incomingList).filter((f) => allowedExts.has(getFileExt(f.name)));
    if (incoming.length === 0) {
      setErrorMsg(
        'No .shp, .dbf, .prj, .cpg, .zip, or GeoJSON files were detected in that selection.'
      );
      return;
    }

    setSourceTab('file');
    setErrorMsg(null);
    setSingleNotice(null);

    if (mode === 'replace') {
      setSelectedFiles(incoming);
      return;
    }

    const incomingHasArchiveOrJson = incoming.some((f) => {
      const ext = getFileExt(f.name);
      return ext === 'zip' || ext === 'geojson' || ext === 'json';
    });

    if (incomingHasArchiveOrJson) {
      setSelectedFiles(incoming);
      return;
    }

    // Merge companion files (.shp, .dbf, .prj, .cpg) smoothly without erasing existing parts
    setSelectedFiles((prev) => {
      const base = prev.filter((f) => {
        const ext = getFileExt(f.name);
        return ext !== 'zip' && ext !== 'geojson' && ext !== 'json';
      });
      const map = new Map<string, File>();
      for (const f of base) {
        map.set(f.name.trim().toLowerCase(), f);
      }
      for (const f of incoming) {
        const fExt = getFileExt(f.name);
        // When user picks via a specific companion slot, replace previous file of that extension if 1 layer is loaded
        const targetExt = slotExt || (incoming.length === 1 ? (fExt as CompanionExt) : null);
        if (targetExt && ['shp', 'dbf', 'prj', 'cpg'].includes(targetExt)) {
          const existingSameExt = Array.from(map.values()).filter(
            (ef) => getFileExt(ef.name) === targetExt
          );
          if (existingSameExt.length === 1) {
            map.delete(existingSameExt[0].name.trim().toLowerCase());
          }
        }
        map.set(f.name.trim().toLowerCase(), f);
      }
      return Array.from(map.values());
    });
  };

  const handleClearFiles = () => {
    setSelectedFiles([]);
    setBundle(null);
    setErrorMsg(null);
    setSingleNotice(null);
    setSingleBusy(false);
  };

  const handleLoadUrl = async () => {
    setParsing(true);
    setErrorMsg(null);
    setSingleNotice(null);
    setBundle(null);
    try {
      const res = await fetchAndParseArcGisUrl(arcGisUrl, buildCrsOverride());
      setBundle(res);
      setIncludeWaypoints(res.waypoints.length > 0);
      setIncludePolygons(res.polygons.length > 0);
      setIncludeTracks(res.tracks.length > 0);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Failed to load ArcGIS layer.';
      if (/failed to fetch|networkerror|cors/i.test(rawMsg)) {
        setErrorMsg(
          'Could not fetch URL directly (CORS or network restriction). Export the layer as a Shapefile (.shp/.dbf/.prj/.cpg or .zip) from ArcGIS and load it under the Import Shapefile tab.'
        );
      } else {
        setErrorMsg(rawMsg);
      }
    } finally {
      setParsing(false);
    }
  };

  const parsedTotalCount = bundle
    ? bundle.waypoints.length + bundle.polygons.length + bundle.tracks.length
    : 0;

  const selectedTotalCount = bundle
    ? (includeWaypoints ? bundle.waypoints.length : 0) +
      (includePolygons ? bundle.polygons.length : 0) +
      (includeTracks ? bundle.tracks.length : 0)
    : 0;

  const handleExtractSingleAction = async (downloadZip: boolean) => {
    if (!bundle) return;
    const chosen = singleExtractOptions.find((o) => o.key === singleExtractKey);
    if (!chosen) return;
    setSingleBusy(true);
    setErrorMsg(null);
    setSingleNotice(null);
    try {
      const pkg = await buildSingleShapefilePackage({
        target: chosen.target,
        waypoints: bundle.waypoints,
        polygons: bundle.polygons,
        tracks: bundle.tracks,
      });

      if (downloadZip) {
        triggerDownload(pkg.blob, pkg.filename);
      }

      if (onSaveSingleShapefileInSurvey) {
        await onSaveSingleShapefileInSurvey(pkg);
      }

      // Also save the extracted single feature/layer into active Survey layers
      const target = chosen.target;
      const filteredBundle: ArcGisImportBundle = {
        waypoints:
          target.kind === 'layer_waypoints'
            ? bundle.waypoints
            : target.kind === 'waypoint'
              ? bundle.waypoints.filter((w) => w.id === target.id)
              : [],
        polygons:
          target.kind === 'layer_polygons'
            ? bundle.polygons
            : target.kind === 'polygon'
              ? bundle.polygons.filter((p) => p.id === target.id)
              : [],
        tracks:
          target.kind === 'layer_tracks'
            ? bundle.tracks
            : target.kind === 'track'
              ? bundle.tracks.filter((t) => t.id === target.id)
              : [],
        layers: bundle.layers,
        bounds: null,
        warnings: [],
      };

      await onImportBundle(filteredBundle, {
        waypoints: filteredBundle.waypoints.length > 0,
        polygons: filteredBundle.polygons.length > 0,
        tracks: filteredBundle.tracks.length > 0,
      });

      setSingleNotice(
        downloadZip
          ? `Exported "${pkg.filename}" & saved ${pkg.featureCount} feature${pkg.featureCount > 1 ? 's' : ''} in Survey.`
          : `Saved "${pkg.filename}" (${pkg.featureCount} feature${pkg.featureCount > 1 ? 's' : ''}) in Survey.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to extract and save single shapefile.'
      );
    } finally {
      setSingleBusy(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!bundle || selectedTotalCount === 0) return;
    setImporting(true);
    setImportProgress({ done: 0, total: selectedTotalCount });
    setErrorMsg(null);
    try {
      await onImportBundle(
        bundle,
        {
          waypoints: includeWaypoints,
          polygons: includePolygons,
          tracks: includeTracks,
        },
        (done, total) => setImportProgress({ done, total })
      );
      setBundle(null);
      setSelectedFiles([]);
      setArcGisUrl('');
      onClose();
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Failed to save imported features.';
      let friendly = raw;
      if (raw.startsWith('{')) {
        try {
          const parsed = JSON.parse(raw) as { error?: string };
          if (parsed?.error) friendly = `Cloud save failed: ${parsed.error}`;
        } catch {
          // Keep raw message
        }
      }
      setErrorMsg(friendly);
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const handleClose = () => {
    if (importing) return;
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[1200] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="arcgis-import-title"
    >
      <div className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-lg bg-[#0B0E17] border border-slate-700 shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 bg-[#0E131D] border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded bg-purple-600/20 border border-purple-500/40 flex items-center justify-center shrink-0">
              <FileArchive className="w-4 h-4 text-purple-300" />
            </div>
            <div className="min-w-0">
              <h2
                id="arcgis-import-title"
                className="font-display text-sm font-bold text-white truncate"
              >
                Import ArcGIS Shapefile
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Access .shp/.dbf/.prj/.cpg files, folders, .zip, or ArcGIS URLs
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={handleClose}
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {/* Source Tabs */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded bg-[#07090E] border border-slate-800">
            <button
              type="button"
              onClick={() => {
                setSourceTab('file');
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded text-xs font-semibold transition-colors cursor-pointer ${
                sourceTab === 'file'
                  ? 'bg-purple-600 text-white'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Shapefile (.shp/.dbf/.prj/.cpg)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceTab('url');
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded text-xs font-semibold transition-colors cursor-pointer ${
                sourceTab === 'url'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <Link2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">ArcGIS Online / REST URL</span>
            </button>
          </div>

          {sourceTab === 'file' ? (
            <div className="space-y-2.5">
              {/* Hidden unrestricted file pickers so OS/mobile dialogs never gray out .shp/.dbf/.prj/.cpg */}
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={(e) => {
                  activeSlotExtRef.current = null;
                  if (e.target.files) handleFileSelection(e.target.files, 'merge');
                  e.target.value = '';
                }}
                className="hidden"
              />
              <input
                ref={folderInputRef}
                type="file"
                multiple
                onChange={(e) => {
                  activeSlotExtRef.current = null;
                  if (e.target.files) handleFileSelection(e.target.files, 'replace');
                  e.target.value = '';
                }}
                className="hidden"
              />
              <input
                ref={slotInputRef}
                type="file"
                multiple
                onChange={(e) => {
                  const slot = activeSlotExtRef.current;
                  activeSlotExtRef.current = null;
                  if (e.target.files) handleFileSelection(e.target.files, 'merge', slot);
                  e.target.value = '';
                }}
                className="hidden"
              />

              {/* Drag-and-Drop Zone + Direct File / Folder Buttons */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  activeSlotExtRef.current = null;
                  if (e.dataTransfer.files) handleFileSelection(e.dataTransfer.files, 'merge');
                }}
                className={`border-2 border-dashed rounded-lg p-3.5 text-center transition-colors ${
                  isDragging
                    ? 'border-purple-400 bg-purple-950/30'
                    : 'border-slate-700 bg-[#111722]'
                }`}
              >
                <div className="text-xs font-semibold text-slate-200">
                  Select or Drop ArcGIS Files (.shp, .dbf, .prj, .cpg, or .zip)
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  Pick multiple files together, select an ArcGIS export folder, or add files one by one
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-purple-600 hover:bg-purple-500 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                    <span>Select .shp / Files</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => folderInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-[#07090E] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
                    title="Select an entire folder exported from ArcGIS"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Select Folder</span>
                  </button>
                </div>
              </div>

              {/* Companion File Quick-Access Slots (.shp / .dbf / .prj / .cpg) */}
              {companionStatus.zip.length > 0 ? (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-[#111722] border border-purple-500/40 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileArchive className="w-4 h-4 text-purple-300 shrink-0" />
                    <span className="font-mono-tabular text-slate-200 truncate">
                      {companionStatus.zip.map((f) => f.name).join(', ')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearFiles}
                    className="p-1 rounded text-slate-400 hover:text-rose-300 cursor-pointer shrink-0"
                    title="Clear selected archive"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-slate-300">
                      Companion Shapefile Components
                    </span>
                    {selectedFiles.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearFiles}
                        className="inline-flex items-center gap-1 text-[10px] text-rose-300 hover:underline cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Clear ({selectedFiles.length})</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {COMPANION_SLOTS.map((slot) => {
                      const matched = companionStatus[slot.ext];
                      const loaded = matched.length > 0;
                      return (
                        <button
                          key={slot.ext}
                          type="button"
                          onClick={() => {
                            activeSlotExtRef.current = slot.ext;
                            slotInputRef.current?.click();
                          }}
                          title={
                            loaded
                              ? `Loaded: ${matched.map((f) => f.name).join(', ')} (click to change)`
                              : `Click to browse for ${slot.title} (${slot.role})`
                          }
                          className={`p-2 rounded border text-left transition-colors cursor-pointer min-w-0 ${
                            loaded
                              ? 'bg-emerald-950/35 border-emerald-500/50 text-emerald-200'
                              : slot.required
                                ? 'bg-[#111722] border-purple-500/40 hover:border-purple-400 text-slate-200'
                                : 'bg-[#07090E] border-slate-800 hover:border-slate-600 text-slate-400'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono-tabular text-xs font-bold">
                              {slot.title}
                            </span>
                            {loaded && <Check className="w-3 h-3 text-emerald-400 shrink-0" />}
                          </div>
                          <div className="text-[10px] truncate opacity-85 mt-0.5">
                            {loaded ? matched[0].name : slot.role}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {selectedFiles.length > 0 &&
                    companionStatus.shp.length === 0 &&
                    companionStatus.zip.length === 0 &&
                    companionStatus.json.length === 0 && (
                      <div className="px-2.5 py-2 rounded bg-amber-950/35 border border-amber-500/40 text-[11px] text-amber-200">
                        Companion file(s) staged — click the <span className="font-mono-tabular font-bold">.shp</span> slot or{' '}
                        <span className="font-semibold">Select .shp / Files</span> to load geometry.
                      </div>
                    )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2 p-3 rounded bg-[#111722] border border-slate-800">
              <label className="block text-[11px] font-medium text-slate-300">
                ArcGIS FeatureServer Layer URL, ArcGIS Item URL, or Shapefile .zip URL
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={arcGisUrl}
                  onChange={(e) => setArcGisUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleLoadUrl();
                  }}
                  placeholder="https://services.arcgis.com/.../FeatureServer/0"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
                />
                <button
                  type="button"
                  disabled={!arcGisUrl.trim() || parsing}
                  onClick={() => void handleLoadUrl()}
                  className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-xs font-semibold text-white inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {parsing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Globe className="w-3.5 h-3.5" />
                  )}
                  <span>Fetch</span>
                </button>
              </div>
              <p className="text-[10px] text-slate-400">
                Public ArcGIS Online layers, FeatureServer/MapServer endpoints, and Hub Shapefile .zip links are queried directly in WGS84.
              </p>
            </div>
          )}

          {/* Coordinate System / CRS Selector */}
          <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-300">
                Coordinate System (CRS)
              </span>
              <span className="text-[10px] text-slate-400">Reprojects to WGS84 GPS</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={crsMode}
                onChange={(e) => setCrsMode(e.target.value as CrsMode)}
                className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
              >
                <option value="auto">Auto-detect from .prj / Spatial Ref</option>
                <option value="wgs84">Force WGS84 Geographic (EPSG:4326)</option>
                <option value="web_mercator">Force Web Mercator (EPSG:3857)</option>
                <option value="utm">Force WGS84 UTM Zone</option>
              </select>

              {crsMode === 'utm' && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={utmZone}
                    onChange={(e) =>
                      setUtmZone(Math.min(60, Math.max(1, Number(e.target.value) || 1)))
                    }
                    className="w-16 px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs font-mono-tabular text-slate-200"
                    title="UTM Zone (1-60)"
                  />
                  <select
                    value={utmHemi}
                    onChange={(e) => setUtmHemi(e.target.value as 'N' | 'S')}
                    className="px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-200"
                  >
                    <option value="N">North</option>
                    <option value="S">South</option>
                  </select>
                </div>
              )}
            </div>
          </div>

          {/* Loading State */}
          {parsing && (
            <div className="flex items-center justify-center gap-2 py-4 text-xs text-sky-300">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Parsing Shapefile geometry &amp; DBF attributes...</span>
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded bg-rose-950/50 border border-rose-500/50 text-xs text-rose-200">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Parsed Bundle Preview */}
          {bundle && !parsing && (
            <div
              className={`space-y-2.5 p-3 rounded bg-[#111722] border ${
                parsedTotalCount > 0 ? 'border-emerald-500/40' : 'border-amber-500/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                {parsedTotalCount > 0 ? (
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      Ready to Import ({bundle.layers.length} layer{bundle.layers.length > 1 ? 's' : ''})
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                    <AlertCircle className="w-4 h-4" />
                    <span>No Valid Features Decoded</span>
                  </div>
                )}
                <span className="text-[10px] font-mono-tabular text-slate-400">
                  {bundle.layers[0]?.crsLabel}
                </span>
              </div>

              {parsedTotalCount === 0 && (
                <div className="p-2 rounded bg-amber-950/40 border border-amber-500/40 text-[11px] text-amber-200">
                  All geometry records failed WGS84 validation or the shapefile is empty. Switch the Coordinate System (CRS) above (e.g. Web Mercator or UTM Zone) to reproject coordinates.
                </div>
              )}

              {/* Layer Details */}
              <div className="space-y-1.5">
                {bundle.layers.map((layer, idx) => (
                  <div
                    key={`${layer.layerName}-${idx}`}
                    className="p-2 rounded bg-[#07090E] border border-slate-800 text-[11px] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200 truncate">
                        {layer.layerName}
                      </span>
                      <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                        {layer.sourceType.toUpperCase()}
                      </span>
                    </div>
                    {layer.sampleFields.length > 0 && (
                      <div className="text-[10px] text-slate-400 truncate">
                        Attributes: {layer.sampleFields.join(', ')}
                      </div>
                    )}
                    {layer.skippedCount > 0 && (
                      <div className="text-[10px] text-amber-300">
                        Skipped {layer.skippedCount} invalid or out-of-range record(s)
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Warnings */}
              {bundle.warnings.length > 0 && (
                <div className="p-2 rounded bg-amber-950/40 border border-amber-500/40 text-[11px] text-amber-200 space-y-1">
                  {bundle.warnings.map((w, idx) => (
                    <div key={idx}>{w}</div>
                  ))}
                </div>
              )}

              {/* Feature Type Toggles */}
              <div className="grid grid-cols-3 gap-2 pt-1">
                <label
                  className={`flex items-center gap-1.5 p-2 rounded border text-xs cursor-pointer ${
                    bundle.waypoints.length === 0
                      ? 'opacity-40 cursor-not-allowed bg-[#07090E] border-slate-800'
                      : includeWaypoints
                        ? 'bg-rose-950/30 border-rose-500/50 text-rose-200'
                        : 'bg-[#07090E] border-slate-800 text-slate-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={bundle.waypoints.length === 0}
                    checked={includeWaypoints}
                    onChange={(e) => setIncludeWaypoints(e.target.checked)}
                    className="accent-rose-500"
                  />
                  <MapPin className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span className="truncate font-mono-tabular">{bundle.waypoints.length} WP</span>
                </label>

                <label
                  className={`flex items-center gap-1.5 p-2 rounded border text-xs cursor-pointer ${
                    bundle.polygons.length === 0
                      ? 'opacity-40 cursor-not-allowed bg-[#07090E] border-slate-800'
                      : includePolygons
                        ? 'bg-emerald-950/30 border-emerald-500/50 text-emerald-200'
                        : 'bg-[#07090E] border-slate-800 text-slate-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={bundle.polygons.length === 0}
                    checked={includePolygons}
                    onChange={(e) => setIncludePolygons(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <Pentagon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate font-mono-tabular">{bundle.polygons.length} Poly</span>
                </label>

                <label
                  className={`flex items-center gap-1.5 p-2 rounded border text-xs cursor-pointer ${
                    bundle.tracks.length === 0
                      ? 'opacity-40 cursor-not-allowed bg-[#07090E] border-slate-800'
                      : includeTracks
                        ? 'bg-orange-950/30 border-orange-500/50 text-orange-200'
                        : 'bg-[#07090E] border-slate-800 text-slate-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={bundle.tracks.length === 0}
                    checked={includeTracks}
                    onChange={(e) => setIncludeTracks(e.target.checked)}
                    className="accent-orange-500"
                  />
                  <Route className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                  <span className="truncate font-mono-tabular">{bundle.tracks.length} Line</span>
                </label>
              </div>

              {/* Single Feature / Single Layer Shapefile Export & Save in Survey */}
              {singleExtractOptions.length > 0 && (
                <div className="p-2.5 rounded bg-[#07090E] border border-purple-500/35 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-purple-200">
                      Single Shapefile Extract &amp; Save
                    </span>
                    <span className="text-[10px] text-slate-400">Pick 1 layer or feature</span>
                  </div>
                  <select
                    value={singleExtractKey}
                    onChange={(e) => setSingleExtractKey(e.target.value)}
                    disabled={singleBusy || importing}
                    className="w-full px-2 py-1.5 rounded bg-[#111722] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-purple-500"
                  >
                    {singleExtractOptions.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={singleBusy || importing || !singleExtractKey}
                      onClick={() => void handleExtractSingleAction(false)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[11px] font-semibold text-white cursor-pointer whitespace-nowrap"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
                      <span>Save Single in Survey</span>
                    </button>
                    <button
                      type="button"
                      disabled={singleBusy || importing || !singleExtractKey}
                      onClick={() => void handleExtractSingleAction(true)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-[11px] font-semibold text-white cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>Export .zip &amp; Save</span>
                    </button>
                  </div>
                  {singleNotice && (
                    <div className="text-[11px] text-emerald-300 bg-emerald-950/40 border border-emerald-500/40 rounded px-2 py-1">
                      {singleNotice}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[#0E131D] border-t border-slate-800 shrink-0">
          <button
            type="button"
            disabled={importing}
            onClick={handleClose}
            className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-medium text-slate-200 cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={!bundle || selectedTotalCount === 0 || importing || parsing}
            onClick={() => void handleConfirmImport()}
            className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            {importing ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>
                  Importing {importProgress ? `${importProgress.done}/${importProgress.total}` : '...'}
                </span>
              </>
            ) : (
              <>
                <Upload className="w-3.5 h-3.5" />
                <span>Import {selectedTotalCount > 0 ? `${selectedTotalCount} Features` : 'Features'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
