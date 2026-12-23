import { useCallback, useRef, useState } from 'react';
import type { MapDrawingStroke, SurveyPolygon, SurveyTrack, Waypoint } from '../types/gis';
import type { LayerSymbologyRule } from '../utils/layerSymbology';

export interface AppHistorySnapshot {
  waypoints: Waypoint[];
  polygons: SurveyPolygon[];
  tracks: SurveyTrack[];
  drawings: MapDrawingStroke[];
  polygonSymbology: LayerSymbologyRule | null;
  trackSymbology: LayerSymbologyRule | null;
  waypointSymbology?: LayerSymbologyRule | null;
}

export interface HistoryEntry {
  id: string;
  label: string;
  before: AppHistorySnapshot;
  after: AppHistorySnapshot;
  timestamp: number;
}

const MAX_HISTORY_ENTRIES = 50;

function cloneData<T>(val: T): T {
  try {
    return structuredClone(val);
  } catch {
    return JSON.parse(JSON.stringify(val)) as T;
  }
}

export function cloneAppSnapshot(snap: AppHistorySnapshot): AppHistorySnapshot {
  return cloneData(snap);
}

interface UseAppHistoryOptions {
  captureSnapshot: () => AppHistorySnapshot;
  restoreSnapshot: (target: AppHistorySnapshot) => Promise<void> | void;
}

export function useAppHistory({ captureSnapshot, restoreSnapshot }: UseAppHistoryOptions) {
  const [undoStack, setUndoStack] = useState<HistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([]);
  const [isApplying, setIsApplying] = useState(false);

  const undoStackRef = useRef<HistoryEntry[]>([]);
  const redoStackRef = useRef<HistoryEntry[]>([]);
  const inTransactionDepthRef = useRef<number>(0);
  const isApplyingRef = useRef<boolean>(false);

  const captureRef = useRef(captureSnapshot);
  captureRef.current = captureSnapshot;

  const restoreRef = useRef(restoreSnapshot);
  restoreRef.current = restoreSnapshot;

  const commitStacks = useCallback((nextUndo: HistoryEntry[], nextRedo: HistoryEntry[]) => {
    undoStackRef.current = nextUndo;
    redoStackRef.current = nextRedo;
    setUndoStack(nextUndo);
    setRedoStack(nextRedo);
  }, []);

  const recordTransition = useCallback(
    (label: string, before: AppHistorySnapshot, after: AppHistorySnapshot) => {
      if (isApplyingRef.current) return;
      if (JSON.stringify(before) === JSON.stringify(after)) return;
      const entry: HistoryEntry = {
        id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        label,
        before: cloneAppSnapshot(before),
        after: cloneAppSnapshot(after),
        timestamp: Date.now(),
      };
      const nextUndo = [...undoStackRef.current.slice(-(MAX_HISTORY_ENTRIES - 1)), entry];
      commitStacks(nextUndo, []);
    },
    [commitStacks]
  );

  const runWithHistory = useCallback(
    async <T,>(label: string, fn: () => Promise<T> | T): Promise<T> => {
      if (isApplyingRef.current) {
        return await fn();
      }
      const isOuter = inTransactionDepthRef.current === 0;
      const before = isOuter ? cloneAppSnapshot(captureRef.current()) : null;
      inTransactionDepthRef.current += 1;
      try {
        return await fn();
      } finally {
        inTransactionDepthRef.current = Math.max(0, inTransactionDepthRef.current - 1);
        if (isOuter && before) {
          const after = cloneAppSnapshot(captureRef.current());
          recordTransition(label, before, after);
        }
      }
    },
    [recordTransition]
  );

  const undo = useCallback(async () => {
    if (isApplyingRef.current || undoStackRef.current.length === 0) return null;
    const entry = undoStackRef.current[undoStackRef.current.length - 1];
    const nextUndo = undoStackRef.current.slice(0, -1);
    const nextRedo = [...redoStackRef.current.slice(-(MAX_HISTORY_ENTRIES - 1)), entry];
    commitStacks(nextUndo, nextRedo);

    isApplyingRef.current = true;
    setIsApplying(true);
    try {
      await restoreRef.current(cloneAppSnapshot(entry.before));
      return entry.label;
    } finally {
      isApplyingRef.current = false;
      setIsApplying(false);
    }
  }, [commitStacks]);

  const redo = useCallback(async () => {
    if (isApplyingRef.current || redoStackRef.current.length === 0) return null;
    const entry = redoStackRef.current[redoStackRef.current.length - 1];
    const nextRedo = redoStackRef.current.slice(0, -1);
    const nextUndo = [...undoStackRef.current.slice(-(MAX_HISTORY_ENTRIES - 1)), entry];
    commitStacks(nextUndo, nextRedo);

    isApplyingRef.current = true;
    setIsApplying(true);
    try {
      await restoreRef.current(cloneAppSnapshot(entry.after));
      return entry.label;
    } finally {
      isApplyingRef.current = false;
      setIsApplying(false);
    }
  }, [commitStacks]);

  const clearHistory = useCallback(() => {
    commitStacks([], []);
  }, [commitStacks]);

  const topUndo = undoStack[undoStack.length - 1] ?? null;
  const topRedo = redoStack[redoStack.length - 1] ?? null;

  return {
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    undoCount: undoStack.length,
    redoCount: redoStack.length,
    undoLabel: topUndo?.label ?? null,
    redoLabel: topRedo?.label ?? null,
    isApplying,
    runWithHistory,
    recordTransition,
    undo,
    redo,
    clearHistory,
  };
}
