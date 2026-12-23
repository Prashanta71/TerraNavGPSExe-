import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Check,
  CheckSquare,
  ChevronDown,
  Combine,
  Crop,
  Crosshair,
  Edit3,
  Eye,
  EyeOff,
  FileArchive,
  Palette,
  Pentagon,
  Plus,
  Redo2,
  Route as RouteIcon,
  ScanSearch,
  Scissors,
  Square,
  Table2,
  Trash2,
  Undo2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import type { MapInteractionMode, PolygonVertex, SurveyPolygon } from '../../types/gis';
import {
  formatAreaMetrics,
  formatCompactArea,
  formatDistance,
  geodesicPolygonAreaSqMeters,
  geodesicPolygonPerimeterMeters,
  polygonCentroid,
} from '../../utils/gisMath';
import {
  bindLongPressProps,
  checkDoubleTap,
  createLongPressTracker,
  createTapTracker,
  shouldSuppressClickAfterLongPress,
} from '../../utils/doubleTap';

interface PolygonsPanelProps {
  polygons: SurveyPolygon[];
  mode: MapInteractionMode;
  draftVertices: PolygonVertex[];
  selectedPolygonId: string | null;
  editingPolygonId: string | null;
  onStartDrawPolygon: () => void;
  onUndoDraftVertex: () => void;
  onRedoDraftVertex?: () => void;
  canRedoDraftVertex?: boolean;
  onDeleteDraftVertex: (idx: number) => void;
  onFinishDraftPolygon: () => void;
  onCancelDraftPolygon: () => void;
  onSelectPolygon: (poly: SurveyPolygon) => void;
  onToggleEditVertices: (polyId: string | null) => void;
  onUpdatePolygon: (
    id: string,
    updates: Partial<
      Pick<
        SurveyPolygon,
        | 'name'
        | 'description'
        | 'strokeColor'
        | 'fillColor'
        | 'fillOpacity'
        | 'vertices'
        | 'areaSqMeters'
        | 'perimeterMeters'
        | 'visible'
      >
    >
  ) => Promise<void>;
  cutTargetPolygonId: string | null;
  cutLinePoints: PolygonVertex[];
  cutPreviewPieces: PolygonVertex[][];
  cutPreviewError: string | null;
  joinPolygonIds: string[];
  joinPreviewVertices: PolygonVertex[];
  joinPreviewError: string | null;
  joinBridgeGap: boolean;
  replaceOriginalsOnOp: boolean;
  onChangeReplaceOriginals: (val: boolean) => void;
  onChangeJoinBridgeGap: (val: boolean) => void;
  onStartCutPolygon: (targetPolyId?: string) => void;
  onSelectCutTarget: (polyId: string | null) => void;
  onUndoCutPoint: () => void;
  onRedoCutPoint?: () => void;
  canRedoCutPoint?: boolean;
  onClearCutLine: () => void;
  onApplyCutPolygon: () => Promise<void>;
  onCancelCutPolygon: () => void;
  onStartJoinPolygons: () => void;
  onToggleJoinPolygon: (polyId: string) => void;
  onApplyJoinPolygons: () => Promise<void>;
  onCancelJoinPolygons: () => void;
  onDeletePolygon: (id: string) => Promise<void>;
  onZoomTo: (lat: number, lng: number, zoom?: number) => void;
  onOpenArcGisImport?: () => void;
  onOpenAttributeTable?: () => void;
  onOpenSpatialAnalyst?: () => void;
  onOpenSymbology?: (mode?: 'categorized' | 'graduated', featureId?: string | null) => void;
  onOpenPolygonToPolyline?: (polyId?: string | null) => void;
  onAnalyzePolygonLandUse?: (polyId?: string | null) => void;
  onExportSingleShapefile?: (polygonId: string) => Promise<void> | void;
  hasImageOverlays?: boolean;
  onClipRasterByPolygon?: (polygonId: string) => void;
  activeSymbologyMode?: 'single' | 'categorized' | 'graduated';
}

const STROKE_PRESETS = ['#FACC15', '#38BDF8', '#F97316', '#EF4444', '#A855F7'];
const FILL_PRESETS = ['#22C55E', '#0EA5E9', '#FACC15', '#F97316', '#EC4899'];

export const PolygonsPanel: React.FC<PolygonsPanelProps> = ({
  polygons,
  mode,
  draftVertices,
  selectedPolygonId,
  editingPolygonId,
  onStartDrawPolygon,
  onUndoDraftVertex,
  onRedoDraftVertex,
  canRedoDraftVertex = false,
  onDeleteDraftVertex,
  onFinishDraftPolygon,
  onCancelDraftPolygon,
  onSelectPolygon,
  onToggleEditVertices,
  onUpdatePolygon,
  cutTargetPolygonId,
  cutLinePoints,
  cutPreviewPieces,
  cutPreviewError,
  joinPolygonIds,
  joinPreviewVertices,
  joinPreviewError,
  joinBridgeGap,
  replaceOriginalsOnOp,
  onChangeReplaceOriginals,
  onChangeJoinBridgeGap,
  onStartCutPolygon,
  onSelectCutTarget,
  onUndoCutPoint,
  onRedoCutPoint,
  canRedoCutPoint = false,
  onClearCutLine,
  onApplyCutPolygon,
  onCancelCutPolygon,
  onStartJoinPolygons,
  onToggleJoinPolygon,
  onApplyJoinPolygons,
  onCancelJoinPolygons,
  onDeletePolygon,
  onZoomTo,
  onOpenArcGisImport,
  onOpenAttributeTable,
  onOpenSpatialAnalyst,
  onOpenSymbology,
  onOpenPolygonToPolyline,
  onAnalyzePolygonLandUse,
  onExportSingleShapefile,
  hasImageOverlays = false,
  onClipRasterByPolygon,
  activeSymbologyMode = 'single',
}) => {
  const tapTrackerRef = useRef(createTapTracker());
  const longPressTrackerRef = useRef(createLongPressTracker());
  const toolsContainerRef = useRef<HTMLDivElement | null>(null);
  const [editingMetaId, setEditingMetaId] = useState<string | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);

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

  const selectedPoly = polygons.find((p) => p.id === selectedPolygonId) || null;
  const cutTargetPoly = polygons.find((p) => p.id === cutTargetPolygonId) || null;
  const draftArea = geodesicPolygonAreaSqMeters(draftVertices);
  const draftPerim = geodesicPolygonPerimeterMeters(draftVertices);
  const draftMetrics = formatAreaMetrics(draftArea);
  const joinPreviewArea = geodesicPolygonAreaSqMeters(joinPreviewVertices);

  const handleDeleteSavedVertex = async (poly: SurveyPolygon, idx: number) => {
    if (poly.vertices.length <= 3) return;
    const nextVertices = poly.vertices.filter((_, i) => i !== idx);
    await onUpdatePolygon(poly.id, {
      vertices: nextVertices,
      areaSqMeters: geodesicPolygonAreaSqMeters(nextVertices),
      perimeterMeters: geodesicPolygonPerimeterMeters(nextVertices),
    });
  };

  return (
    <div className="flex flex-col h-full">
      {/* Top Toolbar — single compact line with collapsible auto-hiding Tools */}
      <div ref={toolsContainerRef} className="p-2 border-b border-slate-800 space-y-1.5">
        {mode !== 'draw_polygon' && mode !== 'cut_polygon' && mode !== 'join_polygons' ? (
          <>
            {/* Line 1: Draw Polygon | Cut | Join | Tools */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setToolsOpen(false);
                  onStartDrawPolygon();
                }}
                title="Draw a New Survey Polygon"
                className="flex-[1.2] min-w-0 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">New Poly</span>
              </button>
              <button
                type="button"
                disabled={polygons.length === 0}
                onClick={() => {
                  setToolsOpen(false);
                  onStartCutPolygon(selectedPoly?.id);
                }}
                className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded bg-[#111722] hover:bg-rose-950/50 border border-slate-700 hover:border-rose-500/60 disabled:opacity-40 text-[11px] font-medium text-rose-300 transition-colors cursor-pointer whitespace-nowrap"
                title="Split a polygon across a cut line"
              >
                <Scissors className="w-3 h-3 text-rose-400 shrink-0" />
                <span>Cut</span>
              </button>
              <button
                type="button"
                disabled={polygons.length < 2}
                onClick={() => {
                  setToolsOpen(false);
                  onStartJoinPolygons();
                }}
                className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded bg-[#111722] hover:bg-sky-950/50 border border-slate-700 hover:border-sky-500/60 disabled:opacity-40 text-[11px] font-medium text-sky-300 transition-colors cursor-pointer whitespace-nowrap"
                title="Merge two or more polygons into one"
              >
                <Combine className="w-3 h-3 text-sky-400 shrink-0" />
                <span>Join</span>
              </button>
              {(onOpenPolygonToPolyline ||
                onOpenArcGisImport ||
                onOpenAttributeTable ||
                onOpenSpatialAnalyst ||
                onOpenSymbology) && (
                <button
                  type="button"
                  onClick={() => setToolsOpen((v) => !v)}
                  aria-expanded={toolsOpen}
                  title="Toggle Polygon Analysis, Import, Symbology & Conversion Tools"
                  className={`shrink-0 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    toolsOpen || activeSymbologyMode !== 'single'
                      ? 'bg-sky-600/20 border-sky-500/60 text-sky-200 hover:bg-sky-600/30'
                      : 'bg-[#111722] border-slate-700 text-slate-300 hover:bg-slate-800'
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

            {/* Auto-Hiding Collapsed Polygon Tools Strip */}
            {toolsOpen &&
              (onOpenPolygonToPolyline ||
                onOpenArcGisImport ||
                onOpenAttributeTable ||
                onOpenSpatialAnalyst ||
                onOpenSymbology) && (
                <div className="flex items-center gap-1 overflow-x-auto pt-0.5">
                  {onAnalyzePolygonLandUse && (
                    <button
                      type="button"
                      disabled={polygons.length === 0}
                      onClick={() => {
                        setToolsOpen(false);
                        onAnalyzePolygonLandUse(selectedPoly?.id ?? null);
                      }}
                      className="flex-1 min-w-[50px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-emerald-950/50 hover:bg-emerald-950/80 border border-emerald-500/55 disabled:opacity-40 text-[10px] font-semibold text-emerald-200 transition-colors cursor-pointer whitespace-nowrap"
                      title="Count Houses, Trees, Vacant Spaces, Agricultural & Forest Lands within Polygon"
                    >
                      <ScanSearch className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span>Count</span>
                    </button>
                  )}
                  {onOpenPolygonToPolyline && (
                    <button
                      type="button"
                      disabled={polygons.length === 0}
                      onClick={() => {
                        setToolsOpen(false);
                        onOpenPolygonToPolyline(selectedPoly?.id ?? null);
                      }}
                      className="flex-1 min-w-[46px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-sky-950/35 hover:bg-sky-950/60 border border-sky-500/45 disabled:opacity-40 text-[10px] font-medium text-sky-200 transition-colors cursor-pointer whitespace-nowrap"
                      title="Convert Survey Polygon boundary to Polyline / Track"
                    >
                      <RouteIcon className="w-3 h-3 text-sky-400 shrink-0" />
                      <span>Line</span>
                    </button>
                  )}
                  {onOpenArcGisImport && (
                    <button
                      type="button"
                      onClick={() => {
                        setToolsOpen(false);
                        onOpenArcGisImport();
                      }}
                      className="flex-1 min-w-[44px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-purple-950/35 hover:bg-purple-950/55 border border-purple-500/45 text-[10px] font-medium text-purple-200 transition-colors cursor-pointer whitespace-nowrap"
                      title="Import ArcGIS Shapefile (.shp, .zip) or ArcGIS Online layer"
                    >
                      <Upload className="w-3 h-3 text-purple-300 shrink-0" />
                      <span>SHP</span>
                    </button>
                  )}
                  {onOpenAttributeTable && (
                    <button
                      type="button"
                      onClick={() => {
                        setToolsOpen(false);
                        onOpenAttributeTable();
                      }}
                      className="flex-1 min-w-[44px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-[#111722] hover:bg-slate-800 border border-slate-700 text-[10px] font-medium text-sky-300 transition-colors cursor-pointer whitespace-nowrap"
                      title="Open Polygons Attribute Table"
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
                      className="flex-1 min-w-[44px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded bg-emerald-950/40 hover:bg-emerald-950/65 border border-emerald-500/45 text-[10px] font-medium text-emerald-300 transition-colors cursor-pointer whitespace-nowrap"
                      title="Run IDW, Ordinary Kriging, or Density on Polygon Attributes"
                    >
                      <Activity className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span>Stat</span>
                    </button>
                  )}
                  {onOpenSymbology && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setToolsOpen(false);
                          onOpenSymbology('categorized');
                        }}
                        className={`flex-1 min-w-[44px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded border text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          activeSymbologyMode === 'categorized'
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : 'bg-[#111722] hover:bg-slate-800 border-slate-700 text-amber-300'
                        }`}
                        title="Layer Properties · Symbology with Categories Color Ramp"
                      >
                        <Palette className="w-3 h-3 text-amber-400 shrink-0" />
                        <span>Sym</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setToolsOpen(false);
                          onOpenSymbology('graduated');
                        }}
                        className={`flex-1 min-w-[44px] inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded border text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          activeSymbologyMode === 'graduated'
                            ? 'bg-teal-500/25 border-teal-400 text-teal-100'
                            : 'bg-teal-950/40 hover:bg-teal-950/65 border-teal-500/45 text-teal-300'
                        }`}
                        title="Graduated Color Symbology on Polygons based on numeric attribute value"
                      >
                        <BarChart3 className="w-3 h-3 text-teal-400 shrink-0" />
                        <span>Grad</span>
                      </button>
                    </>
                  )}
                </div>
              )}
          </>
        ) : mode === 'cut_polygon' ? (
          <div className="bg-[#111722] border border-rose-500/60 rounded p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-300">
                <Scissors className="w-3.5 h-3.5" />
                <span>Cut Polygon Tool</span>
              </div>
              <button
                type="button"
                onClick={onCancelCutPolygon}
                className="p-1 rounded bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
                title="Cancel Cut"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {!cutTargetPoly ? (
              <div className="text-[11px] text-slate-300 bg-[#07090E] p-2 rounded border border-slate-800">
                Tap a polygon on the map or select one from the list below to start cutting.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 text-[11px] bg-[#07090E] px-2 py-1.5 rounded border border-slate-800">
                  <span className="text-slate-200 font-medium truncate">
                    Target: <span className="text-rose-300">{cutTargetPoly.name}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectCutTarget(null)}
                    className="text-[10px] text-sky-400 hover:underline shrink-0 cursor-pointer"
                  >
                    Change
                  </button>
                </div>

                <div className="text-[11px] text-slate-300 leading-snug">
                  Tap 2+ points across <span className="text-white font-medium">{cutTargetPoly.name}</span> on the map ({cutLinePoints.length} cut pts).
                </div>

                {cutPreviewPieces.length >= 2 && (
                  <div className="bg-[#07090E] p-2 rounded border border-emerald-500/40 space-y-1 text-[11px] font-mono-tabular">
                    <div className="text-emerald-300 font-semibold">
                      Preview: {cutPreviewPieces.length} Split Pieces
                    </div>
                    {cutPreviewPieces.map((piece, idx) => (
                      <div key={idx} className="text-slate-300">
                        Part {idx + 1}: {formatCompactArea(geodesicPolygonAreaSqMeters(piece))}
                      </div>
                    ))}
                  </div>
                )}

                {cutPreviewError && cutLinePoints.length >= 2 && (
                  <div className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-500/40 rounded px-2 py-1.5">
                    {cutPreviewError}
                  </div>
                )}

                <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={replaceOriginalsOnOp}
                    onChange={(e) => onChangeReplaceOriginals(e.target.checked)}
                    className="accent-rose-500"
                  />
                  <span>Replace original polygon</span>
                </label>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onUndoCutPoint}
                    disabled={cutLinePoints.length === 0}
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 cursor-pointer"
                  >
                    <Undo2 className="w-3 h-3" />
                    <span>Undo</span>
                  </button>
                  {onRedoCutPoint && (
                    <button
                      type="button"
                      onClick={onRedoCutPoint}
                      disabled={!canRedoCutPoint}
                      title="Redo Cut Point"
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 cursor-pointer"
                    >
                      <Redo2 className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClearCutLine}
                    disabled={cutLinePoints.length === 0}
                    className="px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-200 cursor-pointer"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => void onApplyCutPolygon()}
                    disabled={cutPreviewPieces.length < 2}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    <span>Cut Polygon</span>
                  </button>
                </div>
              </>
            )}
          </div>
        ) : mode === 'join_polygons' ? (
          <div className="bg-[#111722] border border-sky-500/60 rounded p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                <Combine className="w-3.5 h-3.5" />
                <span>Join Polygons ({joinPolygonIds.length} selected)</span>
              </div>
              <button
                type="button"
                onClick={onCancelJoinPolygons}
                className="p-1 rounded bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
                title="Cancel Join"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="text-[11px] text-slate-300 leading-snug">
              Tap 2 or more polygons on the map or select them in the list below to merge boundaries.
            </div>

            {joinPreviewVertices.length >= 3 && (
              <div className="bg-[#07090E] p-2 rounded border border-emerald-500/40 text-[11px] font-mono-tabular text-emerald-300">
                Merged Area: {formatCompactArea(joinPreviewArea)} · {joinPreviewVertices.length} vertices
              </div>
            )}

            {joinPreviewError && joinPolygonIds.length >= 2 && (
              <div className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-500/40 rounded px-2 py-1.5">
                {joinPreviewError}
              </div>
            )}

            <div className="space-y-1">
              <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={joinBridgeGap}
                  onChange={(e) => onChangeJoinBridgeGap(e.target.checked)}
                  className="accent-sky-500"
                />
                <span>Bridge gap if polygons do not touch</span>
              </label>
              <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={replaceOriginalsOnOp}
                  onChange={(e) => onChangeReplaceOriginals(e.target.checked)}
                  className="accent-sky-500"
                />
                <span>Replace original polygons</span>
              </label>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onCancelJoinPolygons}
                className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void onApplyJoinPolygons()}
                disabled={joinPolygonIds.length < 2 || joinPreviewVertices.length < 3}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-xs font-semibold text-white cursor-pointer"
              >
                <Combine className="w-3.5 h-3.5" />
                <span>Join ({joinPolygonIds.length})</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-[#111722] border border-yellow-400/50 rounded p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-yellow-300">
                Active Digitizer ({draftVertices.length} vertices)
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onUndoDraftVertex}
                  disabled={draftVertices.length === 0}
                  className="p-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                  title="Undo Last Vertex"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                {onRedoDraftVertex && (
                  <button
                    type="button"
                    onClick={onRedoDraftVertex}
                    disabled={!canRedoDraftVertex}
                    className="p-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                    title="Redo Vertex"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onCancelDraftPolygon}
                  className="p-1 rounded bg-slate-800 text-rose-300 hover:bg-rose-950/60 cursor-pointer"
                  title="Cancel Drawing"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {draftVertices.length >= 3 && (
              <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono-tabular bg-[#07090E] p-2 rounded border border-slate-800">
                <div>m²: {draftMetrics.sqMeters.toFixed(1)}</div>
                <div>ha: {draftMetrics.hectares.toFixed(4)}</div>
                <div>ac: {draftMetrics.acres.toFixed(4)}</div>
                <div>km²: {draftMetrics.sqKm.toFixed(5)}</div>
                <div className="col-span-2 text-yellow-300">
                  Perimeter: {formatDistance(draftPerim)}
                </div>
              </div>
            )}

            {draftVertices.length > 0 && (
              <div className="max-h-24 overflow-y-auto space-y-1">
                {draftVertices.map((v, idx) => (
                  <div
                    key={`${idx}-${v.lat}`}
                    className="flex items-center justify-between text-[11px] font-mono-tabular text-slate-300 px-1.5 py-0.5 rounded bg-[#07090E]"
                  >
                    <span>
                      V{idx + 1}: {v.lat.toFixed(5)}, {v.lng.toFixed(5)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteDraftVertex(idx)}
                      className="text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={onFinishDraftPolygon}
              disabled={draftVertices.length < 3}
              className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold text-white cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Finish Polygon</span>
            </button>
          </div>
        )}
      </div>

      {/* Selected Polygon Measurements & Styling Inspector */}
      {selectedPoly && mode !== 'cut_polygon' && mode !== 'join_polygons' && (
        <div className="p-3 border-b border-slate-800 bg-[#111722] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Pentagon className="w-4 h-4 shrink-0" style={{ color: selectedPoly.strokeColor }} />
              <span className="font-display text-xs font-semibold text-white truncate">
                {selectedPoly.name}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {onExportSingleShapefile && (
                <button
                  type="button"
                  onClick={() => void onExportSingleShapefile(selectedPoly.id)}
                  className="inline-flex items-center gap-1 px-1.5 py-1 rounded bg-slate-800 hover:bg-purple-950/60 text-purple-300 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer"
                  title="Export this polygon as a single Shapefile (.zip) & Save in Survey"
                >
                  <FileArchive className="w-3 h-3" />
                  <span>SHP</span>
                </button>
              )}
              {onAnalyzePolygonLandUse && (
                <button
                  type="button"
                  onClick={() => onAnalyzePolygonLandUse(selectedPoly.id)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-950/55 hover:bg-emerald-900/60 border border-emerald-500/45 text-emerald-300 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer"
                  title="Analyze & Count Houses, Trees, Vacant Space, Crops & Forest inside this Polygon"
                >
                  <ScanSearch className="w-3 h-3" />
                  <span>Count</span>
                </button>
              )}
              {onOpenPolygonToPolyline && (
                <button
                  type="button"
                  onClick={() => onOpenPolygonToPolyline(selectedPoly.id)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-sky-950/60 text-sky-300 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer"
                  title="Convert this polygon boundary to a Polyline track"
                >
                  <RouteIcon className="w-3 h-3" />
                  <span>To Line</span>
                </button>
              )}
              {hasImageOverlays && onClipRasterByPolygon && (
                <button
                  type="button"
                  onClick={() => onClipRasterByPolygon(selectedPoly.id)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-emerald-950/60 text-emerald-300 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer"
                  title="Clip a raster image overlay within this polygon"
                >
                  <Crop className="w-3 h-3" />
                  <span>Clip Raster</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onStartCutPolygon(selectedPoly.id)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-rose-950/60 text-rose-300 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer"
                title="Cut this polygon"
              >
                <Scissors className="w-3 h-3" />
                <span>Cut</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onToggleEditVertices(
                    editingPolygonId === selectedPoly.id ? null : selectedPoly.id
                  )
                }
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  editingPolygonId === selectedPoly.id
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {editingPolygonId === selectedPoly.id ? 'Done Vertices' : 'Edit Vertices'}
              </button>
            </div>
          </div>

          {/* 4-Unit Geodesic Area + Perimeter Readout */}
          {(() => {
            const m = formatAreaMetrics(selectedPoly.areaSqMeters);
            return (
              <div className="grid grid-cols-2 gap-1.5 p-2 rounded bg-[#07090E] border border-slate-800 font-mono-tabular text-[11px]">
                <div>
                  <span className="text-slate-500">m²:</span>{' '}
                  <span className="text-emerald-300">
                    {m.sqMeters.toLocaleString(undefined, { maximumFractionDigits: 1 })}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">ha:</span>{' '}
                  <span className="text-emerald-300">{m.hectares.toFixed(4)}</span>
                </div>
                <div>
                  <span className="text-slate-500">ac:</span>{' '}
                  <span className="text-emerald-300">{m.acres.toFixed(4)}</span>
                </div>
                <div>
                  <span className="text-slate-500">km²:</span>{' '}
                  <span className="text-emerald-300">{m.sqKm.toFixed(5)}</span>
                </div>
                <div className="col-span-2 pt-1 border-t border-slate-800/80 text-yellow-300">
                  Perimeter: {selectedPoly.perimeterMeters.toFixed(1)} m (
                  {(selectedPoly.perimeterMeters / 1000).toFixed(3)} km)
                </div>
              </div>
            );
          })()}

          {/* Name, Boundary Color, Fill Color & Transparency */}
          {editingMetaId === selectedPoly.id && (
            <div className="space-y-2 pt-1">
              <input
                type="text"
                value={selectedPoly.name}
                maxLength={120}
                onChange={(e) =>
                  void onUpdatePolygon(selectedPoly.id, { name: e.target.value })
                }
                className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white focus:outline-none focus:border-sky-500"
                placeholder="Polygon name"
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="text-[10px] text-slate-400 mb-1">Boundary Color</div>
                  <div className="flex items-center gap-1">
                    {STROKE_PRESETS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() =>
                          void onUpdatePolygon(selectedPoly.id, { strokeColor: c })
                        }
                        className={`w-5 h-5 rounded border cursor-pointer ${
                          selectedPoly.strokeColor === c ? 'border-white scale-110' : 'border-slate-700'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 mb-1">Fill Color</div>
                  <div className="flex items-center gap-1">
                    {FILL_PRESETS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() =>
                          void onUpdatePolygon(selectedPoly.id, { fillColor: c })
                        }
                        className={`w-5 h-5 rounded border cursor-pointer ${
                          selectedPoly.fillColor === c ? 'border-white scale-110' : 'border-slate-700'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
              </div>
              <div>
                <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                  <span>Fill Transparency</span>
                  <span className="font-mono-tabular">
                    {Math.round(selectedPoly.fillOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.85}
                  step={0.05}
                  value={selectedPoly.fillOpacity}
                  onChange={(e) =>
                    void onUpdatePolygon(selectedPoly.id, {
                      fillOpacity: parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-emerald-500"
                />
              </div>

              {/* Vertex Table */}
              <div>
                <div className="text-[10px] text-slate-400 mb-1">
                  Vertices ({selectedPoly.vertices.length})
                </div>
                <div className="max-h-24 overflow-y-auto space-y-1">
                  {selectedPoly.vertices.map((v, idx) => (
                    <div
                      key={`${idx}-${v.lat}`}
                      className="flex items-center justify-between text-[11px] font-mono-tabular text-slate-300 bg-[#07090E] px-2 py-0.5 rounded"
                    >
                      <span>
                        V{idx + 1}: {v.lat.toFixed(5)}, {v.lng.toFixed(5)}
                      </span>
                      {selectedPoly.vertices.length > 3 && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteSavedVertex(selectedPoly, idx)}
                          title="Delete Vertex"
                          className="text-slate-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Saved Polygons List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/80">
        {polygons.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            No polygons digitized yet. Click "New Survey Polygon" and tap vertices on the map to measure boundary & area.
          </div>
        ) : (
          polygons.map((poly) => {
            const isSelected = poly.id === selectedPolygonId;
            const isCutTarget = mode === 'cut_polygon' && poly.id === cutTargetPolygonId;
            const isJoinChecked = mode === 'join_polygons' && joinPolygonIds.includes(poly.id);
            const centroid = polygonCentroid(poly.vertices);
            const longPressHandlers = bindLongPressProps(
              longPressTrackerRef.current,
              () => {
                if (mode !== 'join_polygons' && mode !== 'cut_polygon') {
                  onOpenSymbology?.(undefined, poly.id);
                }
              },
              { ignoreInteractiveChildren: true }
            );
            return (
              <div
                key={poly.id}
                {...longPressHandlers}
                onClick={() => {
                  if (shouldSuppressClickAfterLongPress(longPressTrackerRef.current)) return;
                  if (mode === 'join_polygons') {
                    onToggleJoinPolygon(poly.id);
                    return;
                  }
                  if (mode === 'cut_polygon') {
                    onSelectCutTarget(poly.id);
                    if (centroid) onZoomTo(centroid.lat, centroid.lng, 16);
                    return;
                  }
                  if (onOpenSymbology && checkDoubleTap(tapTrackerRef.current, poly.id)) {
                    onOpenSymbology(undefined, poly.id);
                    return;
                  }
                  onSelectPolygon(poly);
                  if (centroid) onZoomTo(centroid.lat, centroid.lng, 16);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (mode !== 'join_polygons' && mode !== 'cut_polygon') {
                    onOpenSymbology?.(undefined, poly.id);
                  }
                }}
                title="Click to select · Long-press or double-tap to edit symbology"
                style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
                className={`p-3 transition-colors cursor-pointer select-none ${
                  isCutTarget
                    ? 'bg-rose-950/40 ring-1 ring-inset ring-rose-500/60'
                    : isJoinChecked
                      ? 'bg-sky-950/40 ring-1 ring-inset ring-sky-400/60'
                      : isSelected
                        ? 'bg-slate-800/60'
                        : 'hover:bg-slate-800/30'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {mode === 'join_polygons' ? (
                        isJoinChecked ? (
                          <CheckSquare className="w-4 h-4 text-sky-400 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-500 shrink-0" />
                        )
                      ) : (
                        <span
                          className="w-3 h-3 rounded-sm border shrink-0"
                          style={{
                            backgroundColor: poly.fillColor,
                            borderColor: poly.strokeColor,
                          }}
                        />
                      )}
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {poly.name}
                      </span>
                    </div>
                    <div className="font-mono-tabular text-[11px] text-emerald-300 mt-1">
                      {((Number.isFinite(poly.areaSqMeters) ? poly.areaSqMeters : 0) / 10000).toFixed(3)} ha ·{' '}
                      {(Number.isFinite(poly.areaSqMeters) ? poly.areaSqMeters : 0).toLocaleString(undefined, {
                        maximumFractionDigits: 0,
                      })}{' '}
                      m²
                    </div>
                    <div className="font-mono-tabular text-[11px] text-slate-400 mt-0.5">
                      Perim {formatDistance(Number.isFinite(poly.perimeterMeters) ? poly.perimeterMeters : 0)} ·{' '}
                      {Array.isArray(poly.vertices) ? poly.vertices.length : 0} vertices
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    {onExportSingleShapefile && (
                      <button
                        type="button"
                        onClick={() => void onExportSingleShapefile(poly.id)}
                        title="Export Single Shapefile (.zip) & Save in Survey"
                        className="p-1.5 rounded text-slate-400 hover:text-purple-300 hover:bg-slate-800 cursor-pointer"
                      >
                        <FileArchive className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onOpenSymbology && (
                      <button
                        type="button"
                        onClick={() => onOpenSymbology(undefined, poly.id)}
                        title="Edit Polygon Symbology"
                        className="p-1.5 rounded text-slate-400 hover:text-amber-300 hover:bg-slate-800 cursor-pointer"
                      >
                        <Palette className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onAnalyzePolygonLandUse && (
                      <button
                        type="button"
                        onClick={() => onAnalyzePolygonLandUse(poly.id)}
                        title="Count Houses, Trees, Vacant Space, Agricultural & Forest Land in Polygon"
                        className="p-1.5 rounded text-slate-400 hover:text-emerald-300 hover:bg-slate-800 cursor-pointer"
                      >
                        <ScanSearch className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onOpenPolygonToPolyline && (
                      <button
                        type="button"
                        onClick={() => onOpenPolygonToPolyline(poly.id)}
                        title="Convert Polygon to Polyline"
                        className="p-1.5 rounded text-slate-400 hover:text-sky-300 hover:bg-slate-800 cursor-pointer"
                      >
                        <RouteIcon className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onStartCutPolygon(poly.id)}
                      title="Cut Polygon"
                      className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 cursor-pointer"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdatePolygon(poly.id, { visible: poly.visible === false })
                      }
                      title={poly.visible === false ? 'Show Polygon' : 'Hide Polygon'}
                      className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                    >
                      {poly.visible === false ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {centroid && (
                      <button
                        type="button"
                        onClick={() => onZoomTo(centroid.lat, centroid.lng, 16)}
                        title="Center on Map"
                        className="p-1.5 rounded text-slate-400 hover:text-sky-400 hover:bg-slate-800 cursor-pointer"
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectPolygon(poly);
                        setEditingMetaId(editingMetaId === poly.id ? null : poly.id);
                      }}
                      title="Style & Vertices"
                      className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeletePolygon(poly.id)}
                      title="Delete Polygon"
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
