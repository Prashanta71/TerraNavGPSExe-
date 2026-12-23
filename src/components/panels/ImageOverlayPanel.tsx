import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  ImagePlus,
  Layers,
  LocateFixed,
  Maximize,
  Pentagon,
  RotateCcw,
  RotateCw,
  Scissors,
  Sliders,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  GeoImageOverlay,
  GeorefGcp,
  ImageOverlayBounds,
  MapInteractionMode,
  PolygonVertex,
  RenderedImageOverlay,
  SurveyPolygon,
} from '../../types/gis';
import {
  doPolygonAndOverlayOverlap,
  projectPolygonToOverlayUV,
} from '../../utils/georeference';
import { triggerDownload } from '../../utils/gisExport';
import { generateDocId } from '../../utils/gisMath';

interface ImageOverlayPanelProps {
  overlays: RenderedImageOverlay[];
  polygons: SurveyPolygon[];
  activeOverlayId: string | null;
  onSelectActiveOverlay: (id: string | null) => void;
  preselectedClipPolygon?: { polygonId: string; ts: number } | null;
  draftGcps: GeorefGcp[];
  onChangeDraftGcps: (gcps: GeorefGcp[]) => void;
  pickingGcpId: string | null;
  onStartPickMapCoord: (gcpId: string) => void;
  onCancelPickMapCoord: () => void;
  mode: MapInteractionMode;
  onImportImage: (file: File) => Promise<RenderedImageOverlay>;
  onUpdateMeta: (id: string, patch: Partial<GeoImageOverlay>) => Promise<void>;
  onApplyGcps: (
    id: string,
    gcps: GeorefGcp[]
  ) => Promise<{
    rmsErrorMeters: number;
    pointResiduals: Record<string, number>;
    bounds: ImageOverlayBounds;
  } | null>;
  onApplyManualBounds: (
    id: string,
    bounds: ImageOverlayBounds,
    rotationDeg: number
  ) => Promise<void>;
  onNudgeTransform: (
    id: string,
    opts: {
      scaleFactor?: number;
      deltaRotationDeg?: number;
      shiftMetersX?: number;
      shiftMetersY?: number;
    }
  ) => Promise<void>;
  onApplyWorldFile: (id: string, text: string) => Promise<void>;
  onFitToView: (id: string) => Promise<void>;
  onClipOverlay: (
    id: string,
    polygon: { id?: string; name: string; vertices: PolygonVertex[] },
    options: {
      cropToPolygon: boolean;
      mode: 'apply' | 'new_layer';
      hideSourceOnNew?: boolean;
    }
  ) => Promise<RenderedImageOverlay>;
  onClearOverlayClip: (id: string) => Promise<void>;
  onExportClippedRaster: (
    id: string,
    polygon: { name: string; vertices: PolygonVertex[] },
    cropToPolygon: boolean
  ) => Promise<{
    blob: Blob;
    worldFileText: string;
    baseFileName: string;
  }>;
  onStartDrawPolygon?: () => void;
  onZoomToBounds: (bounds: ImageOverlayBounds) => void;
  onDeleteOverlay: (id: string) => Promise<void>;
}

type GeorefSubTab = 'gcp' | 'adjust' | 'clip';

export const ImageOverlayPanel: React.FC<ImageOverlayPanelProps> = ({
  overlays,
  polygons,
  activeOverlayId,
  onSelectActiveOverlay,
  preselectedClipPolygon,
  draftGcps,
  onChangeDraftGcps,
  pickingGcpId,
  onStartPickMapCoord,
  onCancelPickMapCoord,
  mode,
  onImportImage,
  onUpdateMeta,
  onApplyGcps,
  onApplyManualBounds,
  onNudgeTransform,
  onApplyWorldFile,
  onFitToView,
  onClipOverlay,
  onClearOverlayClip,
  onExportClippedRaster,
  onStartDrawPolygon,
  onZoomToBounds,
  onDeleteOverlay,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const worldFileInputRef = useRef<HTMLInputElement | null>(null);

  const [subTab, setSubTab] = useState<GeorefSubTab>('gcp');
  const [selectedGcpId, setSelectedGcpId] = useState<string | null>(null);
  const [nudgeStepM, setNudgeStepM] = useState<number>(25);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [residuals, setResiduals] = useState<Record<string, number>>({});

  const [clipPolygonId, setClipPolygonId] = useState<string>('');
  const [cropToPolygon, setCropToPolygon] = useState<boolean>(true);
  const [hideSourceOnNew, setHideSourceOnNew] = useState<boolean>(true);

  const activeOverlay = overlays.find((o) => o.id === activeOverlayId) || null;
  const validPolygons = polygons.filter(
    (p) => Array.isArray(p.vertices) && p.vertices.length >= 3
  );

  useEffect(() => {
    if (validPolygons.length === 0) {
      setClipPolygonId('');
      return;
    }
    if (
      activeOverlay?.clipMask?.polygonId &&
      validPolygons.some((p) => p.id === activeOverlay.clipMask?.polygonId)
    ) {
      setClipPolygonId(activeOverlay.clipMask.polygonId);
      return;
    }
    if (!validPolygons.some((p) => p.id === clipPolygonId)) {
      const overlapping = activeOverlay
        ? validPolygons.find((p) =>
            doPolygonAndOverlayOverlap(activeOverlay.corners, p.vertices)
          )
        : null;
      setClipPolygonId((overlapping ?? validPolygons[0]).id);
    }
  }, [validPolygons, activeOverlay?.id, activeOverlay?.clipMask?.polygonId, clipPolygonId]);

  useEffect(() => {
    if (!preselectedClipPolygon?.polygonId) return;
    setClipPolygonId(preselectedClipPolygon.polygonId);
    setSubTab('clip');
    if (!activeOverlayId && overlays.length > 0) {
      onSelectActiveOverlay(overlays[0].id);
    }
  }, [preselectedClipPolygon?.polygonId, preselectedClipPolygon?.ts]);

  // Manual bounds form state synced to activeOverlay
  const [northStr, setNorthStr] = useState('');
  const [southStr, setSouthStr] = useState('');
  const [eastStr, setEastStr] = useState('');
  const [westStr, setWestStr] = useState('');
  const [rotStr, setRotStr] = useState('0');
  const [renameStr, setRenameStr] = useState('');

  useEffect(() => {
    if (!activeOverlay) return;
    setNorthStr(activeOverlay.bounds.north.toFixed(6));
    setSouthStr(activeOverlay.bounds.south.toFixed(6));
    setEastStr(activeOverlay.bounds.east.toFixed(6));
    setWestStr(activeOverlay.bounds.west.toFixed(6));
    setRotStr(String(activeOverlay.rotationDeg));
    setRenameStr(activeOverlay.name);
  }, [
    activeOverlay?.id,
    activeOverlay?.bounds.north,
    activeOverlay?.bounds.south,
    activeOverlay?.bounds.east,
    activeOverlay?.bounds.west,
    activeOverlay?.rotationDeg,
    activeOverlay?.name,
  ]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const created = await onImportImage(file);
      onSelectActiveOverlay(created.id);
      onChangeDraftGcps([]);
      setResiduals({});
      setSelectedGcpId(null);
      setSubTab('gcp');
      setStatusMsg(
        `Imported "${created.name}" onto map center. Place Control Points (GCP) or use Adjust to align it.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to import image.');
    } finally {
      setBusy(false);
    }
  };

  const handleWorldFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeOverlay) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const text = await file.text();
      await onApplyWorldFile(activeOverlay.id, text);
      setStatusMsg(`Applied world file "${file.name}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid world file format.');
    } finally {
      setBusy(false);
    }
  };

  const handleImagePreviewClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    // If a GCP with no image point or explicitly selected for reposition exists, update it; otherwise add new GCP
    const targetExisting = selectedGcpId
      ? draftGcps.find((g) => g.id === selectedGcpId)
      : null;

    if (targetExisting) {
      onChangeDraftGcps(
        draftGcps.map((g) =>
          g.id === targetExisting.id ? { ...g, imageX: x, imageY: y } : g
        )
      );
      setSelectedGcpId(null);
      return;
    }

    const nextIdx = draftGcps.length + 1;
    const newGcp: GeorefGcp = {
      id: generateDocId('gcp'),
      label: `G${nextIdx}`,
      imageX: x,
      imageY: y,
      lat: null,
      lng: null,
    };
    onChangeDraftGcps([...draftGcps, newGcp]);
    setStatusMsg(`Placed ${newGcp.label} on image. Tap "Pick Map" to link its base-map coordinate.`);
  };

  const handleSolveGcps = async () => {
    if (!activeOverlay) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const res = await onApplyGcps(activeOverlay.id, draftGcps);
      if (res) {
        setResiduals(res.pointResiduals);
        onZoomToBounds(res.bounds);
        const validCount = draftGcps.filter((g) => g.lat !== null && g.lng !== null).length;
        const modeLabel =
          validCount === 1
            ? '1-pt translation'
            : validCount === 2
              ? '2-pt scale+rotate'
              : `${validCount}-pt affine fit`;
        setStatusMsg(
          `Georeferenced (${modeLabel}) · RMS error ±${res.rmsErrorMeters.toFixed(2)} m`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to georeference image.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyBoundsForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOverlay) return;
    const north = parseFloat(northStr);
    const south = parseFloat(southStr);
    const east = parseFloat(eastStr);
    const west = parseFloat(westStr);
    const rot = parseFloat(rotStr) || 0;
    if ([north, south, east, west].some((n) => Number.isNaN(n))) {
      setErrorMsg('Enter valid decimal coordinates for all 4 bounds.');
      return;
    }
    if (north <= south || east <= west) {
      setErrorMsg('North must exceed South and East must exceed West.');
      return;
    }
    setErrorMsg(null);
    setBusy(true);
    try {
      await onApplyManualBounds(activeOverlay.id, { north, south, east, west }, rot);
      onZoomToBounds({ north, south, east, west });
      setStatusMsg('Updated overlay bounds & rotation.');
    } finally {
      setBusy(false);
    }
  };

  const completeGcpCount = draftGcps.filter(
    (g) => g.lat !== null && g.lng !== null
  ).length;

  const selectedClipPolygon =
    validPolygons.find((p) => p.id === clipPolygonId) || null;
  const clipOverlaps =
    Boolean(activeOverlay && selectedClipPolygon) &&
    doPolygonAndOverlayOverlap(activeOverlay!.corners, selectedClipPolygon!.vertices);
  const clipPreviewUv =
    activeOverlay && selectedClipPolygon
      ? projectPolygonToOverlayUV(activeOverlay.corners, selectedClipPolygon.vertices)
      : [];

  const handleClipAction = async (clipMode: 'apply' | 'new_layer') => {
    if (!activeOverlay || !selectedClipPolygon) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const result = await onClipOverlay(
        activeOverlay.id,
        {
          id: selectedClipPolygon.id,
          name: selectedClipPolygon.name,
          vertices: selectedClipPolygon.vertices,
        },
        {
          cropToPolygon,
          mode: clipMode,
          hideSourceOnNew,
        }
      );
      if (clipMode === 'new_layer') {
        onSelectActiveOverlay(result.id);
        onChangeDraftGcps([]);
        setStatusMsg(
          `Saved new clipped raster "${result.name}" (${result.width}×${result.height} px).`
        );
      } else {
        setStatusMsg(
          `Clipped "${activeOverlay.name}" within "${selectedClipPolygon.name}".`
        );
      }
      onZoomToBounds(result.bounds);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to clip raster image.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearClip = async () => {
    if (!activeOverlay) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      await onClearOverlayClip(activeOverlay.id);
      setStatusMsg(`Restored full unclipped bounds for "${activeOverlay.name}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove clip mask.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadClippedPng = async () => {
    if (!activeOverlay || !selectedClipPolygon) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const pkg = await onExportClippedRaster(
        activeOverlay.id,
        {
          name: selectedClipPolygon.name,
          vertices: selectedClipPolygon.vertices,
        },
        cropToPolygon
      );
      triggerDownload(pkg.blob, `${pkg.baseFileName}.png`);
      setTimeout(() => {
        triggerDownload(
          new Blob([pkg.worldFileText], { type: 'text/plain;charset=utf-8' }),
          `${pkg.baseFileName}.pgw`
        );
      }, 180);
      setStatusMsg(
        `Downloaded ${pkg.baseFileName}.png and ESRI World File (.pgw, EPSG:3857).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export clipped raster.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 overflow-y-auto p-3 space-y-3">
      {/* Hidden File Pickers */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handleFileChange(e)}
        className="hidden"
      />
      <input
        ref={worldFileInputRef}
        type="file"
        accept=".wld,.pgw,.jgw,.tfw,.bpw,.gfw,.txt"
        onChange={(e) => void handleWorldFileUpload(e)}
        className="hidden"
      />

      {/* Import Header Card */}
      <div className="p-3 rounded bg-[#111722] border border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-4 h-4 text-sky-400 shrink-0" />
            <h2 className="font-display text-xs font-semibold text-slate-100 truncate">
              Image Map Overlays
            </h2>
          </div>
          <span className="text-[11px] font-mono-tabular text-slate-400 shrink-0">
            {overlays.length} {overlays.length === 1 ? 'layer' : 'layers'}
          </span>
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          Import aerial photos, drone orthomosaics, cadastral plans, or scanned topo maps and georeference them over the base map.
        </p>

        <button
          type="button"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
          className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
        >
          <ImagePlus className="w-4 h-4" />
          <span>{busy ? 'Processing Image...' : 'Import Image Map (PNG / JPG / WebP)'}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="p-2.5 rounded bg-rose-950/50 border border-rose-500/50 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {statusMsg && (
        <div className="p-2.5 rounded bg-sky-950/40 border border-sky-500/40 text-xs text-sky-200">
          {statusMsg}
        </div>
      )}

      {/* Overlay Layer Stack */}
      {overlays.length === 0 ? (
        <div className="p-4 rounded bg-[#0E131D] border border-slate-800/80 text-center space-y-1.5">
          <div className="text-xs font-medium text-slate-300">No image overlays imported</div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Import a map image above to overlap it with Google Maps or Offline Topo layers, then mark waypoints and polygons directly on top.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {overlays.map((ov) => {
            const isSelected = ov.id === activeOverlayId;
            return (
              <div
                key={ov.id}
                className={`p-2.5 rounded border transition-colors space-y-2 ${
                  isSelected
                    ? 'bg-[#121B2B] border-sky-500/70'
                    : 'bg-[#111722] border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (isSelected) {
                        onSelectActiveOverlay(null);
                      } else {
                        onSelectActiveOverlay(ov.id);
                        onChangeDraftGcps(ov.gcps);
                        setResiduals({});
                        setSelectedGcpId(null);
                      }
                    }}
                    className="text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-white truncate">{ov.name}</div>
                    <div className="text-[11px] font-mono-tabular text-slate-400 mt-0.5">
                      {ov.width}×{ov.height}
                      {' · '}
                      {ov.method === 'gcp'
                        ? `${ov.gcps.filter((g) => g.lat !== null).length} GCPs`
                        : ov.method === 'worldfile'
                          ? 'World File'
                          : 'Bounds'}
                      {ov.rmsErrorMeters !== null
                        ? ` · ±${ov.rmsErrorMeters.toFixed(1)} m`
                        : ''}
                      {ov.clipMask ? ` · Clipped: ${ov.clipMask.polygonName}` : ''}
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void onUpdateMeta(ov.id, { visible: !ov.visible })}
                      title={ov.visible ? 'Hide Overlay' : 'Show Overlay'}
                      className={`p-1.5 rounded transition-colors cursor-pointer ${
                        ov.visible
                          ? 'bg-slate-800 text-sky-400 hover:bg-slate-700'
                          : 'bg-slate-900 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      {ov.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onZoomToBounds(ov.bounds)}
                      title="Zoom Map to Overlay"
                      className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
                    >
                      <LocateFixed className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectActiveOverlay(ov.id);
                        onChangeDraftGcps(ov.gcps);
                        setResiduals({});
                        setSelectedGcpId(null);
                        setSubTab('clip');
                      }}
                      title="Clip Raster by Polygon"
                      className={`p-1.5 rounded transition-colors cursor-pointer ${
                        isSelected && subTab === 'clip'
                          ? 'bg-emerald-600 text-white'
                          : ov.clipMask
                            ? 'bg-emerald-950/70 text-emerald-300 hover:bg-emerald-900/70'
                            : 'bg-slate-800 hover:bg-slate-700 text-emerald-300'
                      }`}
                    >
                      <Scissors className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isSelected && subTab !== 'clip') {
                          onSelectActiveOverlay(null);
                        } else {
                          onSelectActiveOverlay(ov.id);
                          onChangeDraftGcps(ov.gcps);
                          setResiduals({});
                          setSelectedGcpId(null);
                          if (subTab === 'clip') setSubTab('gcp');
                        }
                      }}
                      title="Georeference & Align Overlay"
                      className={`p-1.5 rounded transition-colors cursor-pointer ${
                        isSelected && subTab !== 'clip'
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-800 hover:bg-slate-700 text-amber-300'
                      }`}
                    >
                      <Sliders className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isSelected) onSelectActiveOverlay(null);
                        void onDeleteOverlay(ov.id);
                      }}
                      title="Delete Overlay"
                      className="p-1.5 rounded bg-slate-800 hover:bg-rose-950/70 text-slate-300 hover:text-rose-300 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Live Transparency Blend Slider */}
                <div className="flex items-center gap-2 pt-0.5">
                  <span className="text-[10px] text-slate-400 w-12 shrink-0">Opacity</span>
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={ov.opacity}
                    onChange={(e) =>
                      void onUpdateMeta(ov.id, { opacity: parseFloat(e.target.value) })
                    }
                    className="flex-1 accent-sky-500 h-1.5 bg-slate-800 rounded cursor-pointer"
                  />
                  <span className="text-[11px] font-mono-tabular text-slate-300 w-9 text-right shrink-0">
                    {Math.round(ov.opacity * 100)}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Active Overlay Georeferencing Workspace */}
      {activeOverlay && (
        <div className="p-3 rounded bg-[#0E131D] border border-sky-500/40 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <input
              type="text"
              value={renameStr}
              onChange={(e) => setRenameStr(e.target.value)}
              onBlur={() => {
                const trimmed = renameStr.trim();
                if (trimmed && trimmed !== activeOverlay.name) {
                  void onUpdateMeta(activeOverlay.id, { name: trimmed });
                }
              }}
              aria-label="Overlay Name"
              className="flex-1 min-w-0 px-2 py-1 rounded bg-[#07090E] border border-slate-700 text-xs font-semibold text-white focus:outline-none focus:border-sky-500"
            />
            <button
              type="button"
              onClick={() => void onFitToView(activeOverlay.id)}
              title="Re-center overlay onto current map viewport"
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-sky-300 shrink-0 cursor-pointer"
            >
              <Maximize className="w-3 h-3" />
              <span>Center Here</span>
            </button>
          </div>

          {/* Sub-tab Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded bg-[#07090E] border border-slate-800">
            <button
              type="button"
              onClick={() => setSubTab('gcp')}
              className={`py-1.5 px-1.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                subTab === 'gcp'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              GCP Align
            </button>
            <button
              type="button"
              onClick={() => setSubTab('adjust')}
              className={`py-1.5 px-1.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                subTab === 'adjust'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Nudge / Bounds
            </button>
            <button
              type="button"
              onClick={() => setSubTab('clip')}
              className={`py-1.5 px-1.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                subTab === 'clip'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Clip Polygon
            </button>
          </div>

          {subTab === 'gcp' ? (
            <div className="space-y-2.5">
              <div className="text-[11px] text-slate-300 leading-relaxed">
                1. Tap a landmark on the <span className="text-sky-300 font-medium">image below</span> to place a control point (G1, G2, G3...).{' '}
                2. Tap <span className="text-amber-300 font-medium">Pick Map</span> to match that point on the base map. Use 2+ points to scale &amp; rotate, or 3+ points for affine fit.
              </div>

              {/* Interactive Image Canvas Preview for Image-Space GCP Placement */}
              <div className="rounded bg-[#07090E] border border-slate-700 p-2 flex flex-col items-center space-y-1.5">
                <div
                  onClick={handleImagePreviewClick}
                  className="relative inline-block max-w-full cursor-crosshair select-none overflow-hidden rounded border border-slate-800"
                  title="Click/tap on image to place a Ground Control Point"
                >
                  <img
                    src={activeOverlay.sourceUrl}
                    alt={activeOverlay.name}
                    draggable={false}
                    className="block max-h-48 w-auto object-contain"
                  />
                  {draftGcps.map((g) => {
                    const isRepositioning = selectedGcpId === g.id;
                    const hasMapCoord = g.lat !== null && g.lng !== null;
                    return (
                      <div
                        key={g.id}
                        style={{
                          left: `${g.imageX * 100}%`,
                          top: `${g.imageY * 100}%`,
                          transform: 'translate(-50%, -50%)',
                        }}
                        className={`absolute pointer-events-none px-1.5 py-0.5 rounded-full text-[10px] font-mono-tabular font-bold border shadow-md ${
                          isRepositioning
                            ? 'bg-amber-500 text-slate-950 border-white scale-110'
                            : hasMapCoord
                              ? 'bg-emerald-600 text-white border-white'
                              : 'bg-sky-600 text-white border-white'
                        }`}
                      >
                        {g.label}
                      </div>
                    );
                  })}
                </div>
                <div className="w-full flex items-center justify-between text-[10px] text-slate-400">
                  <span>
                    {selectedGcpId
                      ? 'Tap image to reposition selected GCP'
                      : 'Tap anywhere on image to add a GCP'}
                  </span>
                  {draftGcps.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onChangeDraftGcps([]);
                        setResiduals({});
                        setSelectedGcpId(null);
                      }}
                      className="text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      Clear GCPs
                    </button>
                  )}
                </div>
              </div>

              {/* GCP Table */}
              {draftGcps.length > 0 && (
                <div className="space-y-1.5">
                  {draftGcps.map((g) => {
                    const isPicking = mode === 'pick_georef_map' && pickingGcpId === g.id;
                    const errM = residuals[g.id];
                    return (
                      <div
                        key={g.id}
                        className={`p-2 rounded border text-xs flex items-center justify-between gap-2 ${
                          isPicking
                            ? 'bg-amber-950/40 border-amber-400'
                            : 'bg-[#07090E] border-slate-800'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono-tabular font-bold text-sky-300">
                              {g.label}
                            </span>
                            <span className="text-[10px] font-mono-tabular text-slate-400 truncate">
                              px ({Math.round(g.imageX * activeOverlay.width)},{' '}
                              {Math.round(g.imageY * activeOverlay.height)})
                            </span>
                            {errM !== undefined && (
                              <span className="text-[10px] font-mono-tabular text-emerald-400">
                                ±{errM.toFixed(1)} m
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono-tabular text-slate-300 mt-0.5 truncate">
                            {g.lat !== null && g.lng !== null
                              ? `${g.lat.toFixed(6)}, ${g.lng.toFixed(6)}`
                              : 'Map target not picked yet'}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedGcpId((cur) => (cur === g.id ? null : g.id))
                            }
                            title="Reposition point on image preview"
                            className={`px-1.5 py-1 rounded text-[10px] font-medium cursor-pointer ${
                              selectedGcpId === g.id
                                ? 'bg-amber-500 text-slate-950'
                                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                            }`}
                          >
                            Img
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (isPicking) {
                                onCancelPickMapCoord();
                              } else {
                                onStartPickMapCoord(g.id);
                              }
                            }}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold cursor-pointer ${
                              isPicking
                                ? 'bg-amber-500 text-slate-950'
                                : g.lat !== null
                                  ? 'bg-emerald-700/60 hover:bg-emerald-600/70 text-emerald-100'
                                  : 'bg-sky-600 hover:bg-sky-500 text-white'
                            }`}
                          >
                            <Crosshair className="w-3 h-3" />
                            <span>{isPicking ? 'Picking...' : g.lat !== null ? 'Re-Pick' : 'Pick Map'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onChangeDraftGcps(
                                draftGcps
                                  .filter((item) => item.id !== g.id)
                                  .map((item, i) => ({ ...item, label: `G${i + 1}` }))
                              );
                            }}
                            title="Delete GCP"
                            className="p-1 rounded bg-slate-800 hover:bg-rose-950/70 text-slate-400 hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                disabled={busy || completeGcpCount === 0}
                onClick={() => void handleSolveGcps()}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>
                  {completeGcpCount === 0
                    ? 'Pick at least 1 GCP on Image & Map'
                    : completeGcpCount === 1
                      ? 'Apply Shift (1 GCP)'
                      : completeGcpCount === 2
                        ? 'Georeference: Scale + Rotate (2 GCPs)'
                        : `Georeference: Affine Fit (${completeGcpCount} GCPs)`}
                </span>
              </button>
            </div>
          ) : subTab === 'adjust' ? (
            <div className="space-y-3">
              {/* Quick Fine-Tune Position / Scale / Rotation */}
              <div className="p-2.5 rounded bg-[#07090E] border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-200">
                    Quick Position &amp; Scale Nudge
                  </span>
                  <select
                    value={nudgeStepM}
                    onChange={(e) => setNudgeStepM(Number(e.target.value))}
                    className="px-1.5 py-0.5 rounded bg-[#111722] border border-slate-700 text-[10px] font-mono-tabular text-slate-200"
                  >
                    <option value={5}>5 m step</option>
                    <option value={25}>25 m step</option>
                    <option value={100}>100 m step</option>
                    <option value={500}>500 m step</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {/* D-Pad Shift */}
                  <div className="grid grid-cols-3 gap-1 w-28 mx-auto">
                    <div />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void onNudgeTransform(activeOverlay.id, { shiftMetersY: nudgeStepM })
                      }
                      title="Nudge North"
                      className="p-1.5 rounded bg-[#111722] hover:bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-200 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <div />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void onNudgeTransform(activeOverlay.id, { shiftMetersX: -nudgeStepM })
                      }
                      title="Nudge West"
                      className="p-1.5 rounded bg-[#111722] hover:bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-200 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <div className="flex items-center justify-center text-[9px] font-mono-tabular text-slate-500">
                      {nudgeStepM}m
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void onNudgeTransform(activeOverlay.id, { shiftMetersX: nudgeStepM })
                      }
                      title="Nudge East"
                      className="p-1.5 rounded bg-[#111722] hover:bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-200 cursor-pointer"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <div />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void onNudgeTransform(activeOverlay.id, { shiftMetersY: -nudgeStepM })
                      }
                      title="Nudge South"
                      className="p-1.5 rounded bg-[#111722] hover:bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-200 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <div />
                  </div>

                  {/* Rotate + Scale Controls */}
                  <div className="flex flex-col justify-center gap-1.5">
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void onNudgeTransform(activeOverlay.id, { deltaRotationDeg: -2 })
                        }
                        className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#111722] hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>-2°</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void onNudgeTransform(activeOverlay.id, { deltaRotationDeg: 2 })
                        }
                        className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#111722] hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200 cursor-pointer"
                      >
                        <RotateCw className="w-3 h-3" />
                        <span>+2°</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void onNudgeTransform(activeOverlay.id, { scaleFactor: 0.92 })
                        }
                        className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#111722] hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200 cursor-pointer"
                      >
                        <ZoomOut className="w-3 h-3" />
                        <span>-8%</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void onNudgeTransform(activeOverlay.id, { scaleFactor: 1.08 })
                        }
                        className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#111722] hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200 cursor-pointer"
                      >
                        <ZoomIn className="w-3 h-3" />
                        <span>+8%</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Manual Bounds + Rotation Form */}
              <form
                onSubmit={(e) => void handleApplyBoundsForm(e)}
                className="p-2.5 rounded bg-[#07090E] border border-slate-800 space-y-2"
              >
                <div className="text-[11px] font-semibold text-slate-200">
                  Bounding Box Coordinates (WGS84 DD)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">North Lat</label>
                    <input
                      type="number"
                      step="any"
                      value={northStr}
                      onChange={(e) => setNorthStr(e.target.value)}
                      className="w-full px-2 py-1 rounded bg-[#111722] border border-slate-700 text-[11px] font-mono-tabular text-white focus:outline-none focus:border-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">South Lat</label>
                    <input
                      type="number"
                      step="any"
                      value={southStr}
                      onChange={(e) => setSouthStr(e.target.value)}
                      className="w-full px-2 py-1 rounded bg-[#111722] border border-slate-700 text-[11px] font-mono-tabular text-white focus:outline-none focus:border-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">West Lng</label>
                    <input
                      type="number"
                      step="any"
                      value={westStr}
                      onChange={(e) => setWestStr(e.target.value)}
                      className="w-full px-2 py-1 rounded bg-[#111722] border border-slate-700 text-[11px] font-mono-tabular text-white focus:outline-none focus:border-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">East Lng</label>
                    <input
                      type="number"
                      step="any"
                      value={eastStr}
                      onChange={(e) => setEastStr(e.target.value)}
                      className="w-full px-2 py-1 rounded bg-[#111722] border border-slate-700 text-[11px] font-mono-tabular text-white focus:outline-none focus:border-sky-500"
                    />
                  </div>
                </div>
                <div className="flex items-end gap-2">
                  <div className="w-28">
                    <label className="block text-[10px] text-slate-400 mb-0.5">Rotation (°)</label>
                    <input
                      type="number"
                      step="any"
                      value={rotStr}
                      onChange={(e) => setRotStr(e.target.value)}
                      className="w-full px-2 py-1 rounded bg-[#111722] border border-slate-700 text-[11px] font-mono-tabular text-white focus:outline-none focus:border-sky-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 py-1.5 px-3 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer"
                  >
                    Apply Bounds
                  </button>
                </div>
              </form>

              {/* ESRI World File Import */}
              <button
                type="button"
                disabled={busy}
                onClick={() => worldFileInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded bg-[#111722] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5 text-amber-400" />
                <span>Load ESRI World File (.pgw / .jgw / .tfw / .wld)</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Extract the pixels inside a survey polygon boundary. Pixels outside the polygon become transparent.
              </p>

              {activeOverlay.clipMask && (
                <div className="p-2 rounded bg-emerald-950/35 border border-emerald-500/40 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-emerald-200 truncate">
                    Active mask: {activeOverlay.clipMask.polygonName}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleClearClip()}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-rose-950/70 text-rose-300 text-[10px] font-semibold shrink-0 cursor-pointer"
                  >
                    Remove Clip
                  </button>
                </div>
              )}

              {validPolygons.length === 0 ? (
                <div className="p-3 rounded bg-[#07090E] border border-slate-800 space-y-2 text-center">
                  <div className="text-xs font-medium text-slate-200">
                    No survey polygons available
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Draw or import a polygon over the raster image first, then return here to clip.
                  </p>
                  {onStartDrawPolygon && (
                    <button
                      type="button"
                      onClick={onStartDrawPolygon}
                      className="inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950 cursor-pointer"
                    >
                      <Pentagon className="w-3.5 h-3.5" />
                      <span>Draw Polygon on Map</span>
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className="space-y-1">
                    <label
                      htmlFor="clip-polygon-select"
                      className="block text-[10px] font-medium text-slate-400"
                    >
                      Target Boundary Polygon ({validPolygons.length})
                    </label>
                    <select
                      id="clip-polygon-select"
                      value={clipPolygonId}
                      onChange={(e) => setClipPolygonId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                    >
                      {validPolygons.map((p) => {
                        const overlaps = doPolygonAndOverlayOverlap(
                          activeOverlay.corners,
                          p.vertices
                        );
                        const ha = ((Number.isFinite(p.areaSqMeters) ? p.areaSqMeters : 0) / 10000).toFixed(2);
                        return (
                          <option key={p.id} value={p.id}>
                            {p.name} ({ha} ha){overlaps ? '' : ' — No overlap'}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {/* Live Image Footprint vs Polygon Mask Preview */}
                  {selectedClipPolygon && (
                    <div className="rounded bg-[#07090E] border border-slate-800 p-2 space-y-1.5">
                      <div className="relative mx-auto w-fit max-w-full overflow-hidden rounded border border-slate-800">
                        <img
                          src={activeOverlay.sourceUrl}
                          alt={activeOverlay.name}
                          draggable={false}
                          className="block max-h-40 w-auto object-contain opacity-85"
                        />
                        {clipPreviewUv.length >= 3 && (
                          <svg
                            viewBox="0 0 100 100"
                            preserveAspectRatio="none"
                            className="absolute inset-0 w-full h-full pointer-events-none"
                          >
                            <defs>
                              <mask id={`clip-prev-${activeOverlay.id}`}>
                                <rect x="0" y="0" width="100" height="100" fill="white" />
                                <polygon
                                  points={clipPreviewUv
                                    .map((p) => `${(p.u * 100).toFixed(2)},${(p.v * 100).toFixed(2)}`)
                                    .join(' ')}
                                  fill="black"
                                />
                              </mask>
                            </defs>
                            <rect
                              x="0"
                              y="0"
                              width="100"
                              height="100"
                              fill="rgba(7, 9, 14, 0.62)"
                              mask={`url(#clip-prev-${activeOverlay.id})`}
                            />
                            <polygon
                              points={clipPreviewUv
                                .map((p) => `${(p.u * 100).toFixed(2)},${(p.v * 100).toFixed(2)}`)
                                .join(' ')}
                              fill="rgba(16, 185, 129, 0.12)"
                              stroke="#34D399"
                              strokeWidth="1.5"
                              vectorEffect="non-scaling-stroke"
                            />
                          </svg>
                        )}
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono-tabular">
                        <span
                          className={
                            clipOverlaps ? 'text-emerald-400' : 'text-amber-300'
                          }
                        >
                          {clipOverlaps
                            ? 'Polygon overlaps raster footprint'
                            : 'Polygon outside raster footprint'}
                        </span>
                        <span className="text-slate-400">
                          {selectedClipPolygon.vertices.length} vertices
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5 pt-0.5">
                    <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={cropToPolygon}
                        onChange={(e) => setCropToPolygon(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      <span>Crop bounds tightly to polygon extent</span>
                    </label>
                    <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={hideSourceOnNew}
                        onChange={(e) => setHideSourceOnNew(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      <span>Hide original unclipped layer when saving new</span>
                    </label>
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <button
                      type="button"
                      disabled={busy || !selectedClipPolygon || !clipOverlaps}
                      onClick={() => void handleClipAction('new_layer')}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Scissors className="w-3.5 h-3.5 shrink-0" />
                      <span>{busy ? 'Clipping Raster...' : 'Save as New Clipped Layer'}</span>
                    </button>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={busy || !selectedClipPolygon || !clipOverlaps}
                        onClick={() => void handleClipAction('apply')}
                        className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-[11px] font-medium text-slate-100 whitespace-nowrap cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>Clip This Layer</span>
                      </button>

                      <button
                        type="button"
                        disabled={busy || !selectedClipPolygon || !clipOverlaps}
                        onClick={() => void handleDownloadClippedPng()}
                        className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-[11px] font-medium text-sky-300 whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 shrink-0" />
                        <span>PNG + .pgw</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
