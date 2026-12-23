import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Calculator,
  Check,
  Download,
  MapPin,
  Pencil,
  Plus,
  Redo2,
  Search,
  Table2,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type {
  AttributeFieldType,
  CustomAttributeField,
  FeatureAttributeValue,
  SpatialLayerTarget,
  SurveyAttributesMap,
  SurveyPolygon,
  SurveyTrack,
  Waypoint,
} from '../types/gis';
import { getMergedFieldsForLayer } from '../hooks/useAttributeSchemas';
import { formatDistance, polygonCentroid } from '../utils/gisMath';

interface AttributeTableModalProps {
  open: boolean;
  separateScreen?: boolean;
  onClose: () => void;
  layer: SpatialLayerTarget;
  onChangeLayer: (layer: SpatialLayerTarget) => void;
  waypoints: Waypoint[];
  tracks: SurveyTrack[];
  polygons: SurveyPolygon[];
  schemaByLayer: Record<SpatialLayerTarget, CustomAttributeField[]>;
  onAddField: (
    layer: SpatialLayerTarget,
    label: string,
    type: AttributeFieldType
  ) => CustomAttributeField | null;
  onRemoveField: (layer: SpatialLayerTarget, key: string) => void;
  onUpdateWaypoint: (
    id: string,
    updates: Partial<
      Pick<
        Waypoint,
        | 'code'
        | 'name'
        | 'description'
        | 'symbol'
        | 'latitude'
        | 'longitude'
        | 'elevation'
        | 'temperatureC'
        | 'attributes'
      >
    >
  ) => Promise<void>;
  onDeleteWaypoint: (id: string) => Promise<void>;
  onUpdateTrack: (
    id: string,
    updates: Partial<Pick<SurveyTrack, 'name' | 'color' | 'visible' | 'attributes'>>
  ) => Promise<void>;
  onDeleteTrack: (id: string) => Promise<void>;
  onUpdatePolygon: (
    id: string,
    updates: Partial<Pick<SurveyPolygon, 'name' | 'description' | 'attributes'>>
  ) => Promise<void>;
  onDeletePolygon: (id: string) => Promise<void>;
  onZoomTo: (lat: number, lng: number, zoom?: number) => void;
  onZoomToBounds?: (bounds: { north: number; south: number; east: number; west: number }) => void;
  onSelectWaypoint?: (id: string) => void;
  onSelectPolygon?: (id: string) => void;
  onLaunchSpatialAnalyst: (layer: SpatialLayerTarget, fieldId?: string) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  undoLabel?: string | null;
  redoLabel?: string | null;
  onUndo?: () => void;
  onRedo?: () => void;
  onRunWithHistory?: <T>(label: string, fn: () => Promise<T> | T) => Promise<T>;
}

type SortDir = 'asc' | 'desc';

function escapeCsvCell(raw: unknown): string {
  const s = raw === null || raw === undefined ? '' : String(raw);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<unknown>>) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function computePointBounds(
  pts: Array<{ lat: number; lng: number }>
): { north: number; south: number; east: number; west: number } | null {
  if (pts.length === 0) return null;
  let north = -Infinity;
  let south = Infinity;
  let east = -Infinity;
  let west = Infinity;
  for (const pt of pts) {
    if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
    if (pt.lat > north) north = pt.lat;
    if (pt.lat < south) south = pt.lat;
    if (pt.lng > east) east = pt.lng;
    if (pt.lng < west) west = pt.lng;
  }
  if (!Number.isFinite(north)) return null;
  if (north === south && east === west) return null;
  return { north, south, east, west };
}

interface InlineInputProps {
  value: string;
  type?: 'text' | 'number';
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onCommit: (nextRaw: string) => void;
}

const InlineCellInput: React.FC<InlineInputProps> = ({
  value,
  type = 'text',
  placeholder,
  ariaLabel,
  className = '',
  inputRef,
  onCommit,
}) => {
  const [editingVal, setEditingVal] = useState<string | null>(null);
  const displayVal = editingVal !== null ? editingVal : value;

  const commit = () => {
    if (editingVal === null) return;
    const next = editingVal;
    setEditingVal(null);
    if (next !== value) {
      onCommit(next);
    }
  };

  return (
    <input
      ref={inputRef}
      type={type}
      step={type === 'number' ? 'any' : undefined}
      value={displayVal}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onFocus={() => setEditingVal(value)}
      onChange={(e) => setEditingVal(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          (e.currentTarget as HTMLInputElement).blur();
        } else if (e.key === 'Escape') {
          setEditingVal(null);
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      className={`w-full min-w-[78px] px-2 py-1 rounded bg-transparent hover:bg-[#07090E] focus:bg-[#07090E] border border-transparent focus:border-sky-500 text-xs text-slate-100 focus:outline-none ${className}`}
    />
  );
};

interface EditableNameCellProps {
  value: string;
  ariaLabel: string;
  placeholder: string;
  saved: boolean;
  onCommitName: (nextName: string) => void;
}

const EditableNameCell: React.FC<EditableNameCellProps> = ({
  value,
  ariaLabel,
  placeholder,
  saved,
  onCommitName,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="flex items-center gap-1 min-w-[155px] sm:min-w-[175px] rounded bg-[#07090E]/70 border border-slate-700/70 hover:border-slate-500 focus-within:border-sky-500 focus-within:bg-[#07090E] px-1.5 py-0.5 transition-colors"
    >
      <InlineCellInput
        inputRef={inputRef}
        value={value}
        ariaLabel={ariaLabel}
        placeholder={placeholder}
        className="min-w-[115px] flex-1 bg-transparent hover:bg-transparent focus:bg-transparent border-0 px-1 py-0.5 font-medium text-slate-100"
        onCommit={(raw) => {
          const trimmed = raw.trim();
          if (trimmed && trimmed !== value) {
            onCommitName(trimmed);
          }
        }}
      />
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          inputRef.current?.focus();
          inputRef.current?.select();
        }}
        title={saved ? 'Name saved' : 'Edit name'}
        aria-label={ariaLabel}
        className={`p-1 rounded shrink-0 cursor-pointer transition-colors ${
          saved
            ? 'text-emerald-400'
            : 'text-slate-500 hover:text-sky-300 hover:bg-slate-800/80'
        }`}
      >
        {saved ? <Check className="w-3 h-3" /> : <Pencil className="w-3 h-3" />}
      </button>
    </div>
  );
};

export const AttributeTableModal: React.FC<AttributeTableModalProps> = ({
  open,
  separateScreen = false,
  onClose,
  layer,
  onChangeLayer,
  waypoints,
  tracks,
  polygons,
  schemaByLayer,
  onAddField,
  onRemoveField,
  onUpdateWaypoint,
  onDeleteWaypoint,
  onUpdateTrack,
  onDeleteTrack,
  onUpdatePolygon,
  onDeletePolygon,
  onZoomTo,
  onZoomToBounds,
  onSelectWaypoint,
  onSelectPolygon,
  onLaunchSpatialAnalyst,
  canUndo = false,
  canRedo = false,
  undoLabel,
  redoLabel,
  onUndo,
  onRedo,
  onRunWithHistory,
}) => {
  const [search, setSearch] = useState('');
  const [sortCol, setSortCol] = useState<string>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  const [showAddField, setShowAddField] = useState(false);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<AttributeFieldType>('number');

  const [showCalc, setShowCalc] = useState(false);
  const [calcTargetKey, setCalcTargetKey] = useState<string>('');
  const [calcMode, setCalcMode] = useState<'constant' | 'geometry' | 'scale'>('geometry');
  const [calcConstValue, setCalcConstValue] = useState<string>('');
  const [calcGeomMetric, setCalcGeomMetric] = useState<string>('seq');
  const [calcSourceKey, setCalcSourceKey] = useState<string>('');
  const [calcScaleFactor, setCalcScaleFactor] = useState<string>('1');
  const [calcScaleOffset, setCalcScaleOffset] = useState<string>('0');
  const [isApplyingCalc, setIsApplyingCalc] = useState(false);

  const [statsFieldId, setStatsFieldId] = useState<string>('');
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [savedNameId, setSavedNameId] = useState<string | null>(null);
  const lastTapRef = useRef<{ id: string; ts: number } | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  const markNameSaved = (id: string) => {
    setSavedNameId(id);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setSavedNameId((prev) => (prev === id ? null : prev));
      savedTimerRef.current = null;
    }, 1500);
  };

  const viewWaypointOnMap = (w: Waypoint) => {
    lastTapRef.current = null;
    onSelectWaypoint?.(w.id);
    onZoomTo(w.latitude, w.longitude, 17);
    onClose();
  };

  const viewTrackOnMap = (t: SurveyTrack) => {
    lastTapRef.current = null;
    const bounds = computePointBounds(t.points);
    if (bounds && onZoomToBounds) {
      onZoomToBounds(bounds);
      onClose();
      return;
    }
    const firstPt = t.points[0];
    if (firstPt) {
      onZoomTo(firstPt.lat, firstPt.lng, 16);
      onClose();
    }
  };

  const viewPolygonOnMap = (p: SurveyPolygon) => {
    lastTapRef.current = null;
    onSelectPolygon?.(p.id);
    const bounds = computePointBounds(p.vertices);
    if (bounds && onZoomToBounds) {
      onZoomToBounds(bounds);
      onClose();
      return;
    }
    const centroid = polygonCentroid(p.vertices);
    if (centroid) {
      onZoomTo(centroid.lat, centroid.lng, 16);
      onClose();
    }
  };

  const handleRowTap = (id: string, onView: () => void) => {
    const now = Date.now();
    const prev = lastTapRef.current;
    setSelectedRowId(id);
    if (prev && prev.id === id && now - prev.ts < 380) {
      lastTapRef.current = null;
      onView();
    } else {
      lastTapRef.current = { id, ts: now };
    }
  };

  const customFields = useMemo(() => {
    const recs = layer === 'waypoint' ? waypoints : layer === 'track' ? tracks : polygons;
    return getMergedFieldsForLayer(layer, schemaByLayer[layer] || [], recs);
  }, [layer, schemaByLayer, waypoints, tracks, polygons]);

  const numericColumns = useMemo(() => {
    const base: Array<{ id: string; label: string; spatialFieldId?: string }> =
      layer === 'waypoint'
        ? [
            { id: 'elevation', label: 'MSL / Elevation (m)', spatialFieldId: '__elevation' },
            { id: 'temperatureC', label: 'Temperature (°C)', spatialFieldId: '__temperature' },
            { id: 'accuracy', label: 'Accuracy (m)', spatialFieldId: '__accuracy' },
            { id: 'latitude', label: 'Latitude' },
            { id: 'longitude', label: 'Longitude' },
          ]
        : layer === 'track'
          ? [
              { id: 'distanceMeters', label: 'Distance (m)', spatialFieldId: '__distance' },
              { id: 'durationSeconds', label: 'Duration (s)', spatialFieldId: '__duration' },
              { id: 'pointCount', label: 'Points' },
            ]
          : [
              { id: 'areaSqMeters', label: 'Area (m²)', spatialFieldId: '__area_sqm' },
              { id: 'areaHa', label: 'Area (ha)', spatialFieldId: '__area_ha' },
              { id: 'perimeterMeters', label: 'Perimeter (m)', spatialFieldId: '__perimeter' },
              { id: 'vertexCount', label: 'Vertices' },
            ];

    for (const cf of customFields) {
      if (cf.type === 'number') {
        base.push({
          id: `attr:${cf.key}`,
          label: cf.label,
          spatialFieldId: `attr:${cf.key}`,
        });
      }
    }
    return base;
  }, [layer, customFields]);

  const activeStatsCol = useMemo(() => {
    if (numericColumns.some((c) => c.id === statsFieldId)) return statsFieldId;
    return numericColumns[0]?.id || '';
  }, [numericColumns, statsFieldId]);

  const sortedWaypoints = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = waypoints.filter((w) => {
      if (!q) return true;
      if (
        w.code.toLowerCase().includes(q) ||
        w.name.toLowerCase().includes(q) ||
        w.symbol.toLowerCase().includes(q) ||
        w.description.toLowerCase().includes(q)
      ) {
        return true;
      }
      if (w.attributes) {
        return Object.values(w.attributes).some(
          (v) => v !== null && String(v).toLowerCase().includes(q)
        );
      }
      return false;
    });

    const getVal = (w: Waypoint): string | number => {
      if (sortCol === 'code') return w.code;
      if (sortCol === 'name') return w.name;
      if (sortCol === 'symbol') return w.symbol;
      if (sortCol === 'latitude') return w.latitude;
      if (sortCol === 'longitude') return w.longitude;
      if (sortCol === 'elevation') return w.elevation ?? -Infinity;
      if (sortCol === 'temperatureC') return w.temperatureC ?? -Infinity;
      if (sortCol === 'accuracy') return w.accuracy ?? -Infinity;
      if (sortCol.startsWith('attr:')) {
        const v = w.attributes?.[sortCol.slice(5)];
        return typeof v === 'number' ? v : v === null || v === undefined ? '' : String(v);
      }
      return w.createdAtMs;
    };

    return [...list].sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      let cmp = 0;
      if (typeof va === 'number' && typeof vb === 'number') cmp = va - vb;
      else cmp = String(va).localeCompare(String(vb), undefined, { numeric: true });
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [waypoints, search, sortCol, sortDir]);

  const sortedTracks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = tracks.filter((t) => {
      if (!q) return true;
      if (t.name.toLowerCase().includes(q)) return true;
      if (t.attributes) {
        return Object.values(t.attributes).some(
          (v) => v !== null && String(v).toLowerCase().includes(q)
        );
      }
      return false;
    });

    const getVal = (t: SurveyTrack): string | number => {
      if (sortCol === 'name') return t.name;
      if (sortCol === 'distanceMeters') return t.distanceMeters;
      if (sortCol === 'durationSeconds') return t.durationSeconds;
      if (sortCol === 'pointCount') return t.points.length;
      if (sortCol.startsWith('attr:')) {
        const v = t.attributes?.[sortCol.slice(5)];
        return typeof v === 'number' ? v : v === null || v === undefined ? '' : String(v);
      }
      return t.startedAt;
    };

    return [...list].sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      let cmp = 0;
      if (typeof va === 'number' && typeof vb === 'number') cmp = va - vb;
      else cmp = String(va).localeCompare(String(vb), undefined, { numeric: true });
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [tracks, search, sortCol, sortDir]);

  const sortedPolygons = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = polygons.filter((p) => {
      if (!q) return true;
      if (p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)) return true;
      if (p.attributes) {
        return Object.values(p.attributes).some(
          (v) => v !== null && String(v).toLowerCase().includes(q)
        );
      }
      return false;
    });

    const getVal = (p: SurveyPolygon): string | number => {
      if (sortCol === 'name') return p.name;
      if (sortCol === 'areaSqMeters') return p.areaSqMeters;
      if (sortCol === 'perimeterMeters') return p.perimeterMeters;
      if (sortCol === 'vertexCount') return p.vertices.length;
      if (sortCol.startsWith('attr:')) {
        const v = p.attributes?.[sortCol.slice(5)];
        return typeof v === 'number' ? v : v === null || v === undefined ? '' : String(v);
      }
      return p.createdAtMs;
    };

    return [...list].sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      let cmp = 0;
      if (typeof va === 'number' && typeof vb === 'number') cmp = va - vb;
      else cmp = String(va).localeCompare(String(vb), undefined, { numeric: true });
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [polygons, search, sortCol, sortDir]);

  const summaryStats = useMemo(() => {
    if (!activeStatsCol) return null;
    const nums: number[] = [];

    const pushIfFinite = (n: unknown) => {
      if (typeof n === 'number' && Number.isFinite(n)) nums.push(n);
      else if (typeof n === 'string' && n.trim() !== '') {
        const parsed = Number(n.trim());
        if (Number.isFinite(parsed)) nums.push(parsed);
      }
    };

    if (layer === 'waypoint') {
      for (const w of sortedWaypoints) {
        if (activeStatsCol === 'elevation') pushIfFinite(w.elevation);
        else if (activeStatsCol === 'temperatureC') pushIfFinite(w.temperatureC);
        else if (activeStatsCol === 'accuracy') pushIfFinite(w.accuracy);
        else if (activeStatsCol === 'latitude') pushIfFinite(w.latitude);
        else if (activeStatsCol === 'longitude') pushIfFinite(w.longitude);
        else if (activeStatsCol.startsWith('attr:')) {
          pushIfFinite(w.attributes?.[activeStatsCol.slice(5)]);
        }
      }
    } else if (layer === 'track') {
      for (const t of sortedTracks) {
        if (activeStatsCol === 'distanceMeters') pushIfFinite(t.distanceMeters);
        else if (activeStatsCol === 'durationSeconds') pushIfFinite(t.durationSeconds);
        else if (activeStatsCol === 'pointCount') pushIfFinite(t.points.length);
        else if (activeStatsCol.startsWith('attr:')) {
          pushIfFinite(t.attributes?.[activeStatsCol.slice(5)]);
        }
      }
    } else {
      for (const p of sortedPolygons) {
        if (activeStatsCol === 'areaSqMeters') pushIfFinite(p.areaSqMeters);
        else if (activeStatsCol === 'areaHa') pushIfFinite(p.areaSqMeters / 10000);
        else if (activeStatsCol === 'perimeterMeters') pushIfFinite(p.perimeterMeters);
        else if (activeStatsCol === 'vertexCount') pushIfFinite(p.vertices.length);
        else if (activeStatsCol.startsWith('attr:')) {
          pushIfFinite(p.attributes?.[activeStatsCol.slice(5)]);
        }
      }
    }

    if (nums.length === 0) return { count: 0, min: 0, max: 0, mean: 0, sum: 0, std: 0 };
    const sum = nums.reduce((s, v) => s + v, 0);
    const mean = sum / nums.length;
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const variance =
      nums.length > 1 ? nums.reduce((s, v) => s + (v - mean) * (v - mean), 0) / nums.length : 0;
    return { count: nums.length, min, max, mean, sum, std: Math.sqrt(variance) };
  }, [activeStatsCol, layer, sortedWaypoints, sortedTracks, sortedPolygons]);

  if (!open) return null;

  const toggleSort = (colId: string) => {
    if (sortCol === colId) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(colId);
      setSortDir('asc');
    }
  };

  const renderSortIcon = (colId: string) => {
    if (sortCol !== colId) return null;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 inline ml-1 text-sky-400" />
    ) : (
      <ArrowDown className="w-3 h-3 inline ml-1 text-sky-400" />
    );
  };

  const handleUpdateCustomAttr = async (
    recordId: string,
    existingAttrs: SurveyAttributesMap | undefined,
    field: CustomAttributeField,
    rawVal: string
  ) => {
    const nextAttrs: SurveyAttributesMap = { ...(existingAttrs || {}) };
    const trimmed = rawVal.trim();
    if (trimmed === '') {
      nextAttrs[field.key] = null;
    } else if (field.type === 'number') {
      const parsed = Number(trimmed);
      nextAttrs[field.key] = Number.isFinite(parsed) ? parsed : trimmed;
    } else {
      nextAttrs[field.key] = rawVal.slice(0, 300);
    }

    if (layer === 'waypoint') {
      await onUpdateWaypoint(recordId, { attributes: nextAttrs });
    } else if (layer === 'track') {
      await onUpdateTrack(recordId, { attributes: nextAttrs });
    } else {
      await onUpdatePolygon(recordId, { attributes: nextAttrs });
    }
  };

  const handleCreateField = (e: React.FormEvent) => {
    e.preventDefault();
    const created = onAddField(layer, newFieldLabel, newFieldType);
    if (created) {
      setNewFieldLabel('');
      setShowAddField(false);
      setCalcTargetKey(`attr:${created.key}`);
    }
  };

  const effectiveCalcTarget =
    calcTargetKey ||
    (customFields[0] ? `attr:${customFields[0].key}` : layer === 'waypoint' ? 'elevation' : '');

  const handleRunFieldCalculator = async () => {
    if (!effectiveCalcTarget) return;
    setIsApplyingCalc(true);
    try {
      const factor = Number(calcScaleFactor) || 1;
      const offset = Number(calcScaleOffset) || 0;

      const computeRecordValue = (
        idx: number,
        rec: Waypoint | SurveyTrack | SurveyPolygon
      ): FeatureAttributeValue => {
        if (calcMode === 'constant') {
          if (calcConstValue.trim() === '') return null;
          const num = Number(calcConstValue.trim());
          return Number.isFinite(num) &&
            (effectiveCalcTarget === 'elevation' ||
              effectiveCalcTarget === 'temperatureC' ||
              customFields.find((f) => `attr:${f.key}` === effectiveCalcTarget)?.type === 'number')
            ? num
            : calcConstValue.slice(0, 300);
        }

        if (calcMode === 'scale') {
          let srcVal: number | null = null;
          if (calcSourceKey === 'elevation' && 'elevation' in rec) srcVal = rec.elevation;
          else if (calcSourceKey === 'temperatureC' && 'temperatureC' in rec)
            srcVal = rec.temperatureC ?? null;
          else if (calcSourceKey === 'areaSqMeters' && 'areaSqMeters' in rec) srcVal = rec.areaSqMeters;
          else if (calcSourceKey === 'perimeterMeters' && 'perimeterMeters' in rec)
            srcVal = rec.perimeterMeters;
          else if (calcSourceKey === 'distanceMeters' && 'distanceMeters' in rec)
            srcVal = rec.distanceMeters;
          else if (calcSourceKey.startsWith('attr:')) {
            const raw = rec.attributes?.[calcSourceKey.slice(5)];
            const parsed = typeof raw === 'number' ? raw : Number(raw);
            if (Number.isFinite(parsed)) srcVal = parsed;
          }
          return srcVal !== null ? Number((srcVal * factor + offset).toFixed(4)) : null;
        }

        // Geometry / metric expressions
        if (calcGeomMetric === 'seq') return idx + 1;
        if (layer === 'waypoint') {
          const w = rec as Waypoint;
          if (calcGeomMetric === 'lat') return Number(w.latitude.toFixed(6));
          if (calcGeomMetric === 'lng') return Number(w.longitude.toFixed(6));
          if (calcGeomMetric === 'elev') return w.elevation;
          if (calcGeomMetric === 'temp') return w.temperatureC ?? null;
          if (calcGeomMetric === 'acc') return w.accuracy;
        } else if (layer === 'track') {
          const t = rec as SurveyTrack;
          if (calcGeomMetric === 'dist_m') return Number(t.distanceMeters.toFixed(2));
          if (calcGeomMetric === 'dist_km') return Number((t.distanceMeters / 1000).toFixed(4));
          if (calcGeomMetric === 'dur_s') return t.durationSeconds;
          if (calcGeomMetric === 'pts') return t.points.length;
        } else {
          const p = rec as SurveyPolygon;
          if (calcGeomMetric === 'area_sqm') return Number(p.areaSqMeters.toFixed(2));
          if (calcGeomMetric === 'area_ha') return Number((p.areaSqMeters / 10000).toFixed(4));
          if (calcGeomMetric === 'area_ac') return Number((p.areaSqMeters / 4046.8564).toFixed(4));
          if (calcGeomMetric === 'perim_m') return Number(p.perimeterMeters.toFixed(2));
          if (calcGeomMetric === 'verts') return p.vertices.length;
        }
        return null;
      };

      const applyCalcLoop = async () => {
        if (layer === 'waypoint') {
          for (let i = 0; i < sortedWaypoints.length; i++) {
            const w = sortedWaypoints[i];
            const val = computeRecordValue(i, w);
            if (effectiveCalcTarget === 'elevation') {
              if (val === null || (typeof val === 'number' && val >= -12000 && val <= 100000)) {
                await onUpdateWaypoint(w.id, { elevation: val });
              }
            } else if (effectiveCalcTarget === 'temperatureC') {
              if (val === null || (typeof val === 'number' && val >= -120 && val <= 120)) {
                await onUpdateWaypoint(w.id, { temperatureC: val });
              }
            } else if (effectiveCalcTarget.startsWith('attr:')) {
              const key = effectiveCalcTarget.slice(5);
              await onUpdateWaypoint(w.id, {
                attributes: { ...(w.attributes || {}), [key]: val },
              });
            }
          }
        } else if (layer === 'track') {
          for (let i = 0; i < sortedTracks.length; i++) {
            const t = sortedTracks[i];
            const val = computeRecordValue(i, t);
            if (effectiveCalcTarget.startsWith('attr:')) {
              const key = effectiveCalcTarget.slice(5);
              await onUpdateTrack(t.id, {
                attributes: { ...(t.attributes || {}), [key]: val },
              });
            }
          }
        } else {
          for (let i = 0; i < sortedPolygons.length; i++) {
            const p = sortedPolygons[i];
            const val = computeRecordValue(i, p);
            if (effectiveCalcTarget.startsWith('attr:')) {
              const key = effectiveCalcTarget.slice(5);
              await onUpdatePolygon(p.id, {
                attributes: { ...(p.attributes || {}), [key]: val },
              });
            }
          }
        }
      };

      if (onRunWithHistory) {
        await onRunWithHistory(`Field Calculator (${layer})`, applyCalcLoop);
      } else {
        await applyCalcLoop();
      }
      setShowCalc(false);
    } finally {
      setIsApplyingCalc(false);
    }
  };

  const handleExportCsv = () => {
    const customHeaders = customFields.map((f) => f.key);
    if (layer === 'waypoint') {
      const headers = [
        'Code',
        'Name',
        'Symbol',
        'Latitude',
        'Longitude',
        'MSL_Elevation_m',
        'Temperature_C',
        'Accuracy_m',
        'Source',
        'Notes',
        ...customHeaders,
      ];
      const rows = sortedWaypoints.map((w) => [
        w.code,
        w.name,
        w.symbol,
        w.latitude.toFixed(6),
        w.longitude.toFixed(6),
        w.elevation ?? '',
        w.temperatureC ?? '',
        w.accuracy ?? '',
        w.source,
        w.description,
        ...customHeaders.map((k) => w.attributes?.[k] ?? ''),
      ]);
      downloadCsv('waypoints_attributes.csv', headers, rows);
    } else if (layer === 'track') {
      const headers = ['Name', 'Distance_m', 'Duration_s', 'Points', 'AvgSpeed_kmh', 'StartedAt', ...customHeaders];
      const rows = sortedTracks.map((t) => {
        const avgKmh =
          t.durationSeconds > 0 ? ((t.distanceMeters / t.durationSeconds) * 3.6).toFixed(2) : '0';
        return [
          t.name,
          t.distanceMeters.toFixed(2),
          t.durationSeconds,
          t.points.length,
          avgKmh,
          new Date(t.startedAt).toISOString(),
          ...customHeaders.map((k) => t.attributes?.[k] ?? ''),
        ];
      });
      downloadCsv('tracks_attributes.csv', headers, rows);
    } else {
      const headers = ['Name', 'Area_m2', 'Area_ha', 'Perimeter_m', 'Vertices', 'Notes', ...customHeaders];
      const rows = sortedPolygons.map((p) => [
        p.name,
        p.areaSqMeters.toFixed(2),
        (p.areaSqMeters / 10000).toFixed(4),
        p.perimeterMeters.toFixed(2),
        p.vertices.length,
        p.description,
        ...customHeaders.map((k) => p.attributes?.[k] ?? ''),
      ]);
      downloadCsv('polygons_attributes.csv', headers, rows);
    }
  };

  const activeRowCount =
    layer === 'waypoint'
      ? sortedWaypoints.length
      : layer === 'track'
        ? sortedTracks.length
        : sortedPolygons.length;

  const selectedStatSpatialField = numericColumns.find(
    (c) => c.id === activeStatsCol
  )?.spatialFieldId;

  return (
    <div
      className={
        separateScreen
          ? 'flex-1 flex flex-col min-h-0 w-full bg-[#07090E]'
          : 'fixed inset-0 z-[1150] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4'
      }
    >
      <div
        className={
          separateScreen
            ? 'flex-1 flex flex-col min-h-0 w-full bg-[#0B0E17] overflow-hidden'
            : 'w-full max-w-6xl h-[90dvh] bg-[#0B0E17] border border-slate-700 rounded-lg shadow-2xl flex flex-col overflow-hidden'
        }
      >
        {/* Top Header */}
        <div className="px-2.5 sm:px-4 py-2 sm:py-3 border-b border-slate-800 bg-[#0E131D] flex flex-wrap items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded bg-[#131A27] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-sky-300 cursor-pointer shrink-0"
              title="Return to Map View"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Map</span>
            </button>
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded bg-sky-600/20 border border-sky-500/40 hidden sm:flex items-center justify-center text-sky-300 shrink-0">
              <Table2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-xs sm:text-base font-bold text-white truncate">
                Feature Table · Polygon, WP, Track
              </h2>
              <p className="text-[10px] sm:text-[11px] text-slate-400 truncate">
                Edit name inline · Double-tap row or tap View to open on map
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 sm:order-3">
            {onUndo && onRedo && (
              <div className="inline-flex items-center rounded bg-[#07090E] border border-slate-800 p-0.5">
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo}
                  title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Undo (Ctrl+Z)'}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Undo</span>
                </button>
                <button
                  type="button"
                  onClick={onRedo}
                  disabled={!canRedo}
                  title={redoLabel ? `Redo: ${redoLabel} (Ctrl+Y)` : 'Redo (Ctrl+Y)'}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Redo</span>
                </button>
              </div>
            )}

            {!separateScreen && (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Close Attribute Table"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Layer Tabs: Polygon, WP, Track */}
          <div className="w-full lg:w-auto sm:order-2 grid grid-cols-3 sm:inline-flex items-center gap-1 bg-[#07090E] p-1 rounded border border-slate-800">
            {(
              [
                { id: 'polygon', label: `Polygon (${polygons.length})`, short: `Polygon (${polygons.length})` },
                { id: 'waypoint', label: `WP (${waypoints.length})`, short: `WP (${waypoints.length})` },
                { id: 'track', label: `Track (${tracks.length})`, short: `Track (${tracks.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  onChangeLayer(tab.id);
                  setSortCol('name');
                  setCalcTargetKey('');
                }}
                className={`px-2 sm:px-3 py-1.5 sm:py-1 rounded text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer text-center whitespace-nowrap ${
                  layer === tab.id
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="px-2.5 sm:px-4 py-2 border-b border-slate-800 bg-[#111722] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 flex-1 min-w-[200px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search any attribute..."
                className="w-full pl-8 pr-3 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              />
            </div>
            <span className="text-[11px] font-mono-tabular text-slate-400 whitespace-nowrap">
              {activeRowCount} rows · {customFields.length} custom cols
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setShowAddField((v) => !v);
                setShowCalc(false);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#07090E] hover:bg-slate-800 border border-slate-700 text-xs text-sky-300 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Field</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowCalc((v) => !v);
                setShowAddField(false);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#07090E] hover:bg-slate-800 border border-slate-700 text-xs text-amber-300 cursor-pointer"
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>Field Calc</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={activeRowCount === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#07090E] hover:bg-slate-800 border border-slate-700 disabled:opacity-40 text-xs text-slate-200 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() => onLaunchSpatialAnalyst(layer, selectedStatSpatialField)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Spatial Analyst (IDW / Kriging)</span>
            </button>
          </div>
        </div>

        {/* Add Field Sub-Panel */}
        {showAddField && (
          <form
            onSubmit={handleCreateField}
            className="px-4 py-2.5 border-b border-slate-800 bg-[#0E131D] flex flex-wrap items-end gap-2 shrink-0"
          >
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Field Name</label>
              <input
                type="text"
                value={newFieldLabel}
                onChange={(e) => setNewFieldLabel(e.target.value)}
                maxLength={48}
                required
                placeholder="e.g. Soil_pH, Depth_m, Owner"
                className="px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Data Type</label>
              <select
                value={newFieldType}
                onChange={(e) => setNewFieldType(e.target.value as AttributeFieldType)}
                className="px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white"
              >
                <option value="number">Number (for IDW / Kriging)</option>
                <option value="text">Text</option>
              </select>
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer"
            >
              Create Column
            </button>
            <button
              type="button"
              onClick={() => setShowAddField(false)}
              className="px-2.5 py-1.5 rounded bg-slate-800 text-xs text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
          </form>
        )}

        {/* Field Calculator Sub-Panel */}
        {showCalc && (
          <div className="px-4 py-2.5 border-b border-slate-800 bg-[#0E131D] flex flex-wrap items-end gap-2.5 shrink-0">
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Target Column</label>
              <select
                value={effectiveCalcTarget}
                onChange={(e) => setCalcTargetKey(e.target.value)}
                className="px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white min-w-[140px]"
              >
                {layer === 'waypoint' && (
                  <>
                    <option value="elevation">MSL / Elevation (m)</option>
                    <option value="temperatureC">Temperature (°C)</option>
                  </>
                )}
                {customFields.map((cf) => (
                  <option key={cf.key} value={`attr:${cf.key}`}>
                    {cf.label} ({cf.type})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Operation</label>
              <select
                value={calcMode}
                onChange={(e) => setCalcMode(e.target.value as 'constant' | 'geometry' | 'scale')}
                className="px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white"
              >
                <option value="geometry">Calculate Geometry / Sequence</option>
                <option value="constant">Fill Constant Value</option>
                <option value="scale">Scale Numeric Field (x * k + b)</option>
              </select>
            </div>

            {calcMode === 'geometry' && (
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">Metric</label>
                <select
                  value={calcGeomMetric}
                  onChange={(e) => setCalcGeomMetric(e.target.value)}
                  className="px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white"
                >
                  <option value="seq">Row Sequence (1..N)</option>
                  {layer === 'waypoint' && (
                    <>
                      <option value="lat">Latitude</option>
                      <option value="lng">Longitude</option>
                      <option value="elev">MSL / Elevation (m)</option>
                      <option value="temp">Temperature (°C)</option>
                      <option value="acc">Accuracy (m)</option>
                    </>
                  )}
                  {layer === 'track' && (
                    <>
                      <option value="dist_m">Length (m)</option>
                      <option value="dist_km">Length (km)</option>
                      <option value="dur_s">Duration (s)</option>
                      <option value="pts">Vertex Count</option>
                    </>
                  )}
                  {layer === 'polygon' && (
                    <>
                      <option value="area_sqm">Area (m²)</option>
                      <option value="area_ha">Area (ha)</option>
                      <option value="area_ac">Area (acres)</option>
                      <option value="perim_m">Perimeter (m)</option>
                      <option value="verts">Vertex Count</option>
                    </>
                  )}
                </select>
              </div>
            )}

            {calcMode === 'constant' && (
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">Value</label>
                <input
                  type="text"
                  value={calcConstValue}
                  onChange={(e) => setCalcConstValue(e.target.value)}
                  placeholder="Enter value..."
                  className="px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white"
                />
              </div>
            )}

            {calcMode === 'scale' && (
              <>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Source Field</label>
                  <select
                    value={calcSourceKey}
                    onChange={(e) => setCalcSourceKey(e.target.value)}
                    className="px-2.5 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white"
                  >
                    <option value="">Select field...</option>
                    {layer === 'waypoint' && (
                      <>
                        <option value="elevation">MSL / Elevation (m)</option>
                        <option value="temperatureC">Temperature (°C)</option>
                      </>
                    )}
                    {layer === 'polygon' && (
                      <>
                        <option value="areaSqMeters">Area (m²)</option>
                        <option value="perimeterMeters">Perimeter (m)</option>
                      </>
                    )}
                    {layer === 'track' && <option value="distanceMeters">Distance (m)</option>}
                    {customFields.map((cf) => (
                      <option key={cf.key} value={`attr:${cf.key}`}>
                        {cf.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="w-20">
                  <label className="block text-[10px] text-slate-400 mb-1">Factor (k)</label>
                  <input
                    type="number"
                    step="any"
                    value={calcScaleFactor}
                    onChange={(e) => setCalcScaleFactor(e.target.value)}
                    className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white"
                  />
                </div>
                <div className="w-20">
                  <label className="block text-[10px] text-slate-400 mb-1">Offset (b)</label>
                  <input
                    type="number"
                    step="any"
                    value={calcScaleOffset}
                    onChange={(e) => setCalcScaleOffset(e.target.value)}
                    className="w-full px-2 py-1.5 rounded bg-[#07090E] border border-slate-700 text-xs text-white"
                  />
                </div>
              </>
            )}

            <button
              type="button"
              disabled={!effectiveCalcTarget || isApplyingCalc || activeRowCount === 0}
              onClick={() => void handleRunFieldCalculator()}
              className="px-3 py-1.5 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-xs font-semibold text-slate-950 cursor-pointer"
            >
              {isApplyingCalc ? 'Calculating...' : `Apply to ${activeRowCount} Rows`}
            </button>
            {!effectiveCalcTarget && (
              <span className="text-[11px] text-amber-300">
                Click &ldquo;Add Field&rdquo; first to create a target column.
              </span>
            )}
          </div>
        )}

        {/* Data Grid */}
        <div className="flex-1 min-h-0 overflow-auto bg-[#07090E]">
          {activeRowCount === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              No {layer} records match your filter yet.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-[#0E131D] border-b border-slate-800 text-[11px] text-slate-300">
                <tr>
                  <th className="px-3 py-2 font-mono-tabular text-slate-500 w-10">#</th>
                  {layer === 'waypoint' && (
                    <>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('code')}>
                        Code {renderSortIcon('code')}
                      </th>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('name')}>
                        Name {renderSortIcon('name')}
                      </th>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('symbol')}>
                        Symbol {renderSortIcon('symbol')}
                      </th>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('latitude')}>
                        Lat {renderSortIcon('latitude')}
                      </th>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('longitude')}>
                        Lng {renderSortIcon('longitude')}
                      </th>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('elevation')}>
                        MSL / Elev (m) {renderSortIcon('elevation')}
                      </th>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('temperatureC')}>
                        Temp (°C) {renderSortIcon('temperatureC')}
                      </th>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('accuracy')}>
                        Acc (m) {renderSortIcon('accuracy')}
                      </th>
                      <th className="px-2 py-2 whitespace-nowrap">Notes</th>
                    </>
                  )}
                  {layer === 'track' && (
                    <>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('name')}>
                        Track Name {renderSortIcon('name')}
                      </th>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('distanceMeters')}>
                        Distance {renderSortIcon('distanceMeters')}
                      </th>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('durationSeconds')}>
                        Duration {renderSortIcon('durationSeconds')}
                      </th>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('pointCount')}>
                        Points {renderSortIcon('pointCount')}
                      </th>
                      <th className="px-2 py-2 whitespace-nowrap">Avg Speed</th>
                    </>
                  )}
                  {layer === 'polygon' && (
                    <>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('name')}>
                        Polygon Name {renderSortIcon('name')}
                      </th>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('areaSqMeters')}>
                        Area (m²) {renderSortIcon('areaSqMeters')}
                      </th>
                      <th className="px-2 py-2 whitespace-nowrap">Area (ha)</th>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('perimeterMeters')}>
                        Perimeter (m) {renderSortIcon('perimeterMeters')}
                      </th>
                      <th className="px-2 py-2 cursor-pointer whitespace-nowrap" onClick={() => toggleSort('vertexCount')}>
                        Vertices {renderSortIcon('vertexCount')}
                      </th>
                      <th className="px-2 py-2 whitespace-nowrap">Notes</th>
                    </>
                  )}

                  {customFields.map((cf) => (
                    <th
                      key={cf.key}
                      onClick={() => toggleSort(`attr:${cf.key}`)}
                      className="px-2 py-2 cursor-pointer whitespace-nowrap border-l border-slate-800/80"
                    >
                      <span className="text-sky-300">{cf.label}</span>
                      {renderSortIcon(`attr:${cf.key}`)}
                      {schemaByLayer[layer]?.some((s) => s.key === cf.key) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveField(layer, cf.key);
                          }}
                          title="Hide custom column schema"
                          className="ml-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                        >
                          ×
                        </button>
                      )}
                    </th>
                  ))}

                  <th className="px-3 py-2 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-800/70">
                {layer === 'waypoint' &&
                  sortedWaypoints.map((w, idx) => {
                    const isSelected = selectedRowId === w.id;
                    return (
                    <tr
                      key={w.id}
                      onClick={() => handleRowTap(w.id, () => viewWaypointOnMap(w))}
                      onDoubleClick={() => viewWaypointOnMap(w)}
                      title="Double-tap or click View to locate on map"
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-sky-950/45 ring-1 ring-inset ring-sky-500/40'
                          : 'hover:bg-slate-900/50'
                      }`}
                    >
                      <td
                        onClick={(e) => {
                          e.stopPropagation();
                          viewWaypointOnMap(w);
                        }}
                        title="Click to view on map"
                        className="px-3 py-1.5 font-mono-tabular text-sky-400 hover:text-sky-300 underline decoration-dotted underline-offset-2"
                      >
                        {idx + 1}
                      </td>
                      <td className="px-1 py-1 font-mono-tabular">
                        <InlineCellInput
                          value={w.code}
                          ariaLabel="Edit waypoint code"
                          className="font-mono-tabular text-rose-300 font-semibold w-24"
                          onCommit={(val) => {
                            const trimmed = val.trim();
                            if (trimmed && trimmed !== w.code) {
                              void onUpdateWaypoint(w.id, { code: trimmed });
                            }
                          }}
                        />
                      </td>
                      <td className="px-1 py-1">
                        <EditableNameCell
                          value={w.name}
                          ariaLabel="Edit waypoint name"
                          placeholder="Waypoint name"
                          saved={savedNameId === w.id}
                          onCommitName={(nextName) => {
                            void onUpdateWaypoint(w.id, { name: nextName });
                            markNameSaved(w.id);
                          }}
                        />
                      </td>
                      <td className="px-2 py-1.5 text-slate-400 whitespace-nowrap">{w.symbol}</td>
                      <td className="px-2 py-1.5 font-mono-tabular text-sky-300 whitespace-nowrap">
                        {w.latitude.toFixed(6)}
                      </td>
                      <td className="px-2 py-1.5 font-mono-tabular text-sky-300 whitespace-nowrap">
                        {w.longitude.toFixed(6)}
                      </td>
                      <td className="px-1 py-1">
                        <InlineCellInput
                          type="number"
                          value={w.elevation !== null ? String(w.elevation) : ''}
                          placeholder="—"
                          className="font-mono-tabular text-emerald-300 w-24"
                          onCommit={(val) => {
                            const n = val.trim() === '' ? null : Number(val);
                            if (n === null || (Number.isFinite(n) && n >= -12000 && n <= 100000)) {
                              void onUpdateWaypoint(w.id, { elevation: n });
                            }
                          }}
                        />
                      </td>
                      <td className="px-1 py-1">
                        <InlineCellInput
                          type="number"
                          value={
                            w.temperatureC !== null && w.temperatureC !== undefined
                              ? String(w.temperatureC)
                              : ''
                          }
                          placeholder="—"
                          className="font-mono-tabular text-amber-300 w-24"
                          onCommit={(val) => {
                            const n = val.trim() === '' ? null : Number(val);
                            if (n === null || (Number.isFinite(n) && n >= -120 && n <= 120)) {
                              void onUpdateWaypoint(w.id, { temperatureC: n });
                            }
                          }}
                        />
                      </td>
                      <td className="px-2 py-1.5 font-mono-tabular text-slate-400 whitespace-nowrap">
                        {w.accuracy !== null ? `${w.accuracy.toFixed(1)}` : '—'}
                      </td>
                      <td className="px-1 py-1">
                        <InlineCellInput
                          value={w.description}
                          placeholder="Add note..."
                          className="w-40 text-slate-300"
                          onCommit={(val) => void onUpdateWaypoint(w.id, { description: val })}
                        />
                      </td>
                      {customFields.map((cf) => {
                        const raw = w.attributes?.[cf.key];
                        return (
                          <td key={cf.key} className="px-1 py-1 border-l border-slate-800/60">
                            <InlineCellInput
                              type={cf.type}
                              value={raw !== null && raw !== undefined ? String(raw) : ''}
                              placeholder="—"
                              className={cf.type === 'number' ? 'font-mono-tabular text-amber-200' : ''}
                              onCommit={(val) =>
                                void handleUpdateCustomAttr(w.id, w.attributes, cf, val)
                              }
                            />
                          </td>
                        );
                      })}
                      <td
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        className="px-3 py-1.5 text-right whitespace-nowrap"
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            viewWaypointOnMap(w);
                          }}
                          title="View Waypoint on Map"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/40 text-[11px] font-medium text-sky-300 cursor-pointer mr-1"
                        >
                          <MapPin className="w-3 h-3" />
                          <span>View</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onDeleteWaypoint(w.id);
                          }}
                          title="Delete Waypoint"
                          className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 cursor-pointer align-middle"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                    );
                  })}

                {layer === 'track' &&
                  sortedTracks.map((t, idx) => {
                    const hasPoints = t.points.length > 0;
                    const isSelected = selectedRowId === t.id;
                    const avgKmh =
                      t.durationSeconds > 0
                        ? ((t.distanceMeters / t.durationSeconds) * 3.6).toFixed(1)
                        : '0.0';
                    return (
                      <tr
                        key={t.id}
                        onClick={() => handleRowTap(t.id, () => viewTrackOnMap(t))}
                        onDoubleClick={() => viewTrackOnMap(t)}
                        title="Double-tap or click View to locate on map"
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-sky-950/45 ring-1 ring-inset ring-sky-500/40'
                            : 'hover:bg-slate-900/50'
                        }`}
                      >
                        <td
                          onClick={(e) => {
                            e.stopPropagation();
                            if (hasPoints) viewTrackOnMap(t);
                          }}
                          title={hasPoints ? 'Click to view on map' : undefined}
                          className={`px-3 py-1.5 font-mono-tabular ${
                            hasPoints
                              ? 'text-sky-400 hover:text-sky-300 underline decoration-dotted underline-offset-2'
                              : 'text-slate-500'
                          }`}
                        >
                          {idx + 1}
                        </td>
                        <td className="px-1 py-1">
                          <EditableNameCell
                            value={t.name}
                            ariaLabel="Edit track name"
                            placeholder="Track name"
                            saved={savedNameId === t.id}
                            onCommitName={(nextName) => {
                              void onUpdateTrack(t.id, { name: nextName });
                              markNameSaved(t.id);
                            }}
                          />
                        </td>
                        <td className="px-2 py-1.5 font-mono-tabular text-orange-300 whitespace-nowrap">
                          {formatDistance(t.distanceMeters)}
                        </td>
                        <td className="px-2 py-1.5 font-mono-tabular text-slate-300 whitespace-nowrap">
                          {t.durationSeconds} s
                        </td>
                        <td className="px-2 py-1.5 font-mono-tabular text-sky-300 whitespace-nowrap">
                          {t.points.length}
                        </td>
                        <td className="px-2 py-1.5 font-mono-tabular text-slate-400 whitespace-nowrap">
                          {avgKmh} km/h
                        </td>
                        {customFields.map((cf) => {
                          const raw = t.attributes?.[cf.key];
                          return (
                            <td key={cf.key} className="px-1 py-1 border-l border-slate-800/60">
                              <InlineCellInput
                                type={cf.type}
                                value={raw !== null && raw !== undefined ? String(raw) : ''}
                                placeholder="—"
                                className={cf.type === 'number' ? 'font-mono-tabular text-amber-200' : ''}
                                onCommit={(val) =>
                                  void handleUpdateCustomAttr(t.id, t.attributes, cf, val)
                                }
                              />
                            </td>
                          );
                        })}
                        <td
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          className="px-3 py-1.5 text-right whitespace-nowrap"
                        >
                          {hasPoints && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                viewTrackOnMap(t);
                              }}
                              title="View Track on Map"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/40 text-[11px] font-medium text-sky-300 cursor-pointer mr-1"
                            >
                              <MapPin className="w-3 h-3" />
                              <span>View</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onDeleteTrack(t.id);
                            }}
                            title="Delete Trace"
                            className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 cursor-pointer align-middle"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}

                {layer === 'polygon' &&
                  sortedPolygons.map((p, idx) => {
                    const hasVertices = p.vertices.length > 0;
                    const isSelected = selectedRowId === p.id;
                    return (
                      <tr
                        key={p.id}
                        onClick={() => handleRowTap(p.id, () => viewPolygonOnMap(p))}
                        onDoubleClick={() => viewPolygonOnMap(p)}
                        title="Double-tap or click View to locate on map"
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-sky-950/45 ring-1 ring-inset ring-sky-500/40'
                            : 'hover:bg-slate-900/50'
                        }`}
                      >
                        <td
                          onClick={(e) => {
                            e.stopPropagation();
                            if (hasVertices) viewPolygonOnMap(p);
                          }}
                          title={hasVertices ? 'Click to view on map' : undefined}
                          className={`px-3 py-1.5 font-mono-tabular ${
                            hasVertices
                              ? 'text-sky-400 hover:text-sky-300 underline decoration-dotted underline-offset-2'
                              : 'text-slate-500'
                          }`}
                        >
                          {idx + 1}
                        </td>
                        <td className="px-1 py-1">
                          <EditableNameCell
                            value={p.name}
                            ariaLabel="Edit polygon name"
                            placeholder="Polygon name"
                            saved={savedNameId === p.id}
                            onCommitName={(nextName) => {
                              void onUpdatePolygon(p.id, { name: nextName });
                              markNameSaved(p.id);
                            }}
                          />
                        </td>
                        <td className="px-2 py-1.5 font-mono-tabular text-emerald-300 whitespace-nowrap">
                          {p.areaSqMeters.toLocaleString(undefined, { maximumFractionDigits: 1 })}
                        </td>
                        <td className="px-2 py-1.5 font-mono-tabular text-emerald-300 whitespace-nowrap">
                          {(p.areaSqMeters / 10000).toFixed(4)}
                        </td>
                        <td className="px-2 py-1.5 font-mono-tabular text-yellow-300 whitespace-nowrap">
                          {p.perimeterMeters.toFixed(1)}
                        </td>
                        <td className="px-2 py-1.5 font-mono-tabular text-slate-300 whitespace-nowrap">
                          {p.vertices.length}
                        </td>
                        <td className="px-1 py-1">
                          <InlineCellInput
                            value={p.description}
                            placeholder="Add note..."
                            className="w-40 text-slate-300"
                            onCommit={(val) => void onUpdatePolygon(p.id, { description: val })}
                          />
                        </td>
                        {customFields.map((cf) => {
                          const raw = p.attributes?.[cf.key];
                          return (
                            <td key={cf.key} className="px-1 py-1 border-l border-slate-800/60">
                              <InlineCellInput
                                type={cf.type}
                                value={raw !== null && raw !== undefined ? String(raw) : ''}
                                placeholder="—"
                                className={cf.type === 'number' ? 'font-mono-tabular text-amber-200' : ''}
                                onCommit={(val) =>
                                  void handleUpdateCustomAttr(p.id, p.attributes, cf, val)
                                }
                              />
                            </td>
                          );
                        })}
                        <td
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          className="px-3 py-1.5 text-right whitespace-nowrap"
                        >
                          {hasVertices && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                viewPolygonOnMap(p);
                              }}
                              title="View Polygon on Map"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/40 text-[11px] font-medium text-sky-300 cursor-pointer mr-1"
                            >
                              <MapPin className="w-3 h-3" />
                              <span>View</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onDeletePolygon(p.id);
                            }}
                            title="Delete Polygon"
                            className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 cursor-pointer align-middle"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer Column Summary Statistics */}
        <div className="px-4 py-2 border-t border-slate-800 bg-[#0E131D] flex flex-wrap items-center justify-between gap-2 shrink-0 text-[11px]">
          <div className="flex items-center gap-2">
            <span className="text-slate-400">Column Stats:</span>
            <select
              value={activeStatsCol}
              onChange={(e) => setStatsFieldId(e.target.value)}
              className="px-2 py-1 rounded bg-[#07090E] border border-slate-700 text-[11px] text-white"
            >
              {numericColumns.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.label}
                </option>
              ))}
            </select>
          </div>

          {summaryStats && (
            <div className="flex flex-wrap items-center gap-3 font-mono-tabular text-slate-300">
              <span>n={summaryStats.count}</span>
              <span>min={summaryStats.min.toFixed(2)}</span>
              <span>max={summaryStats.max.toFixed(2)}</span>
              <span>mean={summaryStats.mean.toFixed(2)}</span>
              <span>sum={summaryStats.sum.toFixed(2)}</span>
              <span>σ={summaryStats.std.toFixed(2)}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
