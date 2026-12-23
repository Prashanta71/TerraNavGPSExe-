import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  FileCode2,
  Loader2,
  MapPin,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  WAYPOINT_SYMBOLS,
  type ImageOverlayBounds,
  type Waypoint,
  type WaypointSymbol,
} from '../types/gis';
import {
  buildWaypointsFromKmlRecords,
  parseKmlOrKmzFile,
  selectKmlRecordsForImport,
  type KmlGeometryImportMode,
  type ParsedKmlResult,
} from '../utils/kmlImport';
import { WaypointSymbolIcon } from './WaypointSymbolIcon';

interface KmlImportModalProps {
  open: boolean;
  existingWaypoints: Waypoint[];
  onClose: () => void;
  onImportWaypoints: (
    waypoints: Array<Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>>,
    bounds: ImageOverlayBounds | null,
    onProgress?: (done: number, total: number) => void
  ) => Promise<void>;
}

export const KmlImportModal: React.FC<KmlImportModalProps> = ({
  open,
  existingWaypoints,
  onClose,
  onImportWaypoints,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [sourceTab, setSourceTab] = useState<'file' | 'paste'>('file');
  const [isDragging, setIsDragging] = useState(false);
  const [pastedKml, setPastedKml] = useState('');
  const [loadedFiles, setLoadedFiles] = useState<string[]>([]);
  const [parsedResult, setParsedResult] = useState<ParsedKmlResult | null>(null);

  const [geomMode, setGeomMode] = useState<KmlGeometryImportMode>('points_only');
  const [codePrefix, setCodePrefix] = useState('');
  const [overrideSymbol, setOverrideSymbol] = useState<WaypointSymbol | 'auto'>('auto');

  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedRecords = useMemo(() => {
    if (!parsedResult) return [];
    return selectKmlRecordsForImport(parsedResult, geomMode);
  }, [parsedResult, geomMode]);

  const builtPreview = useMemo(() => {
    if (selectedRecords.length === 0) {
      return { waypoints: [], bounds: null };
    }
    return buildWaypointsFromKmlRecords({
      existingWaypoints,
      records: selectedRecords,
      codePrefix,
      overrideSymbol,
    });
  }, [existingWaypoints, selectedRecords, codePrefix, overrideSymbol]);

  if (!open) return null;

  const mergeParsedResults = (results: ParsedKmlResult[]): ParsedKmlResult => {
    if (results.length === 1) return results[0];
    const folderSet = new Set<string>();
    const warnings: string[] = [];
    for (const r of results) {
      r.folders.forEach((f) => folderSet.add(f));
      warnings.push(...r.warnings);
    }
    return {
      fileName: results.map((r) => r.fileName).join(', '),
      documentName: results.find((r) => r.documentName)?.documentName ?? null,
      folders: Array.from(folderSet),
      pointRecords: results.flatMap((r) => r.pointRecords),
      derivedCentroidRecords: results.flatMap((r) => r.derivedCentroidRecords),
      derivedVertexRecords: results.flatMap((r) => r.derivedVertexRecords),
      skippedCount: results.reduce((sum, r) => sum + r.skippedCount, 0),
      warnings,
    };
  };

  const applyParsedResult = (merged: ParsedKmlResult, fileNames: string[]) => {
    setParsedResult(merged);
    setLoadedFiles(fileNames);
    if (merged.pointRecords.length === 0 && merged.derivedCentroidRecords.length > 0) {
      setGeomMode('points_and_centroids');
    } else {
      setGeomMode('points_only');
    }
  };

  const handleFilesSelected = async (incomingList: FileList | File[]) => {
    const files = Array.from(incomingList).filter((f) => {
      const lower = f.name.trim().toLowerCase();
      return (
        lower.endsWith('.kml') ||
        lower.endsWith('.kmz') ||
        f.type.includes('kml') ||
        f.type.includes('xml')
      );
    });

    if (files.length === 0) {
      setErrorMsg('Please select a valid .kml or .kmz file.');
      return;
    }

    setSourceTab('file');
    setParsing(true);
    setErrorMsg(null);
    setParsedResult(null);

    try {
      const results: ParsedKmlResult[] = [];
      for (const file of files) {
        results.push(await parseKmlOrKmzFile(file));
      }
      const merged = mergeParsedResults(results);
      applyParsedResult(
        merged,
        files.map((f) => f.name)
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse KML/KMZ file.');
      setLoadedFiles([]);
    } finally {
      setParsing(false);
    }
  };

  const handleParsePastedKml = async () => {
    const trimmed = pastedKml.trim();
    if (!trimmed) return;
    setParsing(true);
    setErrorMsg(null);
    setParsedResult(null);
    try {
      const syntheticFile = new File([trimmed], 'pasted-kml.kml', {
        type: 'application/vnd.google-earth.kml+xml',
      });
      const res = await parseKmlOrKmzFile(syntheticFile);
      applyParsedResult(res, ['Pasted KML']);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse pasted KML text.');
    } finally {
      setParsing(false);
    }
  };

  const handleClear = () => {
    setParsedResult(null);
    setLoadedFiles([]);
    setErrorMsg(null);
    setPastedKml('');
  };

  const handleConfirmImport = async () => {
    if (builtPreview.waypoints.length === 0) return;
    setImporting(true);
    setImportProgress({ done: 0, total: builtPreview.waypoints.length });
    setErrorMsg(null);
    try {
      await onImportWaypoints(
        builtPreview.waypoints,
        builtPreview.bounds,
        (done, total) => setImportProgress({ done, total })
      );
      setParsedResult(null);
      setLoadedFiles([]);
      setPastedKml('');
      onClose();
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Failed to import KML waypoints.';
      setErrorMsg(raw);
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const handleClose = () => {
    if (importing) return;
    onClose();
  };

  const totalCandidates = parsedResult
    ? parsedResult.pointRecords.length + parsedResult.derivedVertexRecords.length
    : 0;

  return (
    <div
      className="fixed inset-0 z-[1200] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kml-import-title"
    >
      <div className="w-full max-w-xl max-h-[90dvh] flex flex-col rounded-lg bg-[#0B0E17] border border-slate-700 shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 bg-[#0E131D] border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center shrink-0">
              <FileCode2 className="w-4 h-4 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <h2
                id="kml-import-title"
                className="font-display text-sm font-bold text-white truncate"
              >
                Import KML / KMZ to Waypoints
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Extract Placemarks, coordinates, elevation, temperature &amp; attributes into Waypoints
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
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Upload .kml / .kmz File</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceTab('paste');
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded text-xs font-semibold transition-colors cursor-pointer ${
                sourceTab === 'paste'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Paste KML XML</span>
            </button>
          </div>

          {sourceTab === 'file' ? (
            <div className="space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    void handleFilesSelected(e.target.files);
                  }
                  e.target.value = '';
                }}
                className="hidden"
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    void handleFilesSelected(e.dataTransfer.files);
                  }
                }}
                className={`border-2 border-dashed rounded-lg p-4 text-center transition-colors ${
                  isDragging
                    ? 'border-emerald-400 bg-emerald-950/30'
                    : 'border-slate-700 bg-[#111722]'
                }`}
              >
                <div className="text-xs font-semibold text-slate-200">
                  Select or Drop Google Earth KML (.kml) or KMZ (.kmz)
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  Supports KML 2.2 Placemarks, ExtendedData, Folders, Elevation &amp; Multi-file selection
                </div>
                <div className="mt-3 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Browse .kml / .kmz</span>
                  </button>
                  {loadedFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClear}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded bg-[#07090E] border border-slate-700 hover:border-rose-500/60 text-xs text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>

                {loadedFiles.length > 0 && (
                  <div className="mt-2.5 text-[11px] font-mono-tabular text-emerald-300 truncate">
                    Loaded: {loadedFiles.join(', ')}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2 p-3 rounded bg-[#111722] border border-slate-800">
              <label className="block text-[11px] font-medium text-slate-300">
                Paste KML XML content
              </label>
              <textarea
                rows={5}
                value={pastedKml}
                onChange={(e) => setPastedKml(e.target.value)}
                placeholder={'<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">...'}
                className="w-full px-2.5 py-2 rounded bg-[#07090E] border border-slate-700 text-[11px] font-mono-tabular text-slate-100 placeholder-slate-600 focus:outline-none focus:border-sky-500 resize-y"
              />
              <div className="flex justify-end gap-2">
                {pastedKml && (
                  <button
                    type="button"
                    onClick={handleClear}
                    className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  disabled={!pastedKml.trim() || parsing}
                  onClick={() => void handleParsePastedKml()}
                  className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-xs font-semibold text-white cursor-pointer"
                >
                  Parse KML Text
                </button>
              </div>
            </div>
          )}

          {parsing && (
            <div className="flex items-center justify-center gap-2 py-4 text-xs text-emerald-300">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Parsing KML placemarks &amp; ExtendedData...</span>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded bg-rose-950/50 border border-rose-500/50 text-xs text-rose-200">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {parsedResult && !parsing && (
            <div
              className={`space-y-3 p-3 rounded bg-[#111722] border ${
                builtPreview.waypoints.length > 0
                  ? 'border-emerald-500/40'
                  : 'border-amber-500/50'
              }`}
            >
              {/* Parse Summary */}
              <div className="flex items-center justify-between gap-2">
                {totalCandidates > 0 ? (
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      {parsedResult.documentName || parsedResult.fileName}
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>No Coordinates Found</span>
                  </div>
                )}
                <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                  {parsedResult.pointRecords.length} Point · {parsedResult.derivedCentroidRecords.length} Path/Poly
                </span>
              </div>

              {parsedResult.warnings.length > 0 && (
                <div className="p-2 rounded bg-amber-950/35 border border-amber-500/40 text-[11px] text-amber-200 space-y-1">
                  {parsedResult.warnings.map((w, idx) => (
                    <div key={idx}>{w}</div>
                  ))}
                </div>
              )}

              {/* Geometry Source Option (when lines/polygons exist in KML) */}
              {(parsedResult.derivedCentroidRecords.length > 0 ||
                parsedResult.derivedVertexRecords.length > 0) && (
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                    Placemark Geometry Extraction
                  </label>
                  <select
                    value={geomMode}
                    onChange={(e) => setGeomMode(e.target.value as KmlGeometryImportMode)}
                    className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="points_only">
                      Point Placemarks Only ({parsedResult.pointRecords.length})
                    </option>
                    <option value="points_and_centroids">
                      Points + Line/Polygon Centroids (
                      {parsedResult.pointRecords.length + parsedResult.derivedCentroidRecords.length})
                    </option>
                    <option value="all_vertices">
                      Points + All Line/Polygon Vertices (
                      {parsedResult.pointRecords.length + parsedResult.derivedVertexRecords.length})
                    </option>
                  </select>
                </div>
              )}

              {/* Naming & Symbol Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">
                    Waypoint Code Prefix (optional)
                  </label>
                  <input
                    type="text"
                    value={codePrefix}
                    onChange={(e) => setCodePrefix(e.target.value)}
                    maxLength={12}
                    placeholder="Auto (WP001...) or keep KML"
                    className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs font-mono-tabular text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">
                    Waypoint Symbol
                  </label>
                  <select
                    value={overrideSymbol}
                    onChange={(e) =>
                      setOverrideSymbol(e.target.value as WaypointSymbol | 'auto')
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="auto">Auto-detect from KML Style / Name</option>
                    {WAYPOINT_SYMBOLS.map((sym) => (
                      <option key={sym.id} value={sym.id}>
                        {sym.label} ({sym.shortCode})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Waypoint Preview Table */}
              {builtPreview.waypoints.length > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>
                      Previewing {Math.min(25, builtPreview.waypoints.length)} of{' '}
                      {builtPreview.waypoints.length} waypoints
                    </span>
                    {parsedResult.skippedCount > 0 && (
                      <span className="text-amber-300">
                        {parsedResult.skippedCount} skipped
                      </span>
                    )}
                  </div>
                  <div className="max-h-44 overflow-y-auto rounded border border-slate-800 bg-[#07090E] divide-y divide-slate-800/70">
                    {builtPreview.waypoints.slice(0, 25).map((wp) => (
                      <div
                        key={wp.id}
                        className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-full bg-rose-600/80 text-white flex items-center justify-center shrink-0">
                            <WaypointSymbolIcon symbol={wp.symbol} className="w-3 h-3" />
                          </span>
                          <span className="font-mono-tabular font-bold text-rose-400 shrink-0">
                            {wp.code}
                          </span>
                          <span className="text-slate-100 truncate">{wp.name}</span>
                        </div>
                        <div className="flex items-center gap-2 font-mono-tabular text-[10px] text-slate-400 shrink-0">
                          {wp.elevation !== null && (
                            <span className="text-emerald-300">{wp.elevation.toFixed(1)}m</span>
                          )}
                          {wp.temperatureC !== null && wp.temperatureC !== undefined && (
                            <span className="text-amber-300">{wp.temperatureC.toFixed(1)}°C</span>
                          )}
                          <span className="text-sky-300/90">
                            {wp.latitude.toFixed(4)}, {wp.longitude.toFixed(4)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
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
            disabled={builtPreview.waypoints.length === 0 || importing || parsing}
            onClick={() => void handleConfirmImport()}
            className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            {importing ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>
                  Importing{' '}
                  {importProgress ? `${importProgress.done}/${importProgress.total}` : '...'}
                </span>
              </>
            ) : (
              <>
                <MapPin className="w-3.5 h-3.5" />
                <span>
                  Import{' '}
                  {builtPreview.waypoints.length > 0
                    ? `${builtPreview.waypoints.length} Waypoint${builtPreview.waypoints.length === 1 ? '' : 's'}`
                    : 'Waypoints'}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
