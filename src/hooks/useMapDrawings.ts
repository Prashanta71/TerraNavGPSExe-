import { useCallback, useEffect, useRef, useState } from 'react';
import type { MapDrawingStroke } from '../types/gis';

const LS_MAP_DRAWINGS = 'terranav_map_drawings_v1';

function readDrawings(): MapDrawingStroke[] {
  try {
    const raw = localStorage.getItem(LS_MAP_DRAWINGS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function useMapDrawings() {
  const [drawings, setDrawings] = useState<MapDrawingStroke[]>(() => readDrawings());
  const drawingsRef = useRef<MapDrawingStroke[]>(drawings);

  const commitDrawings = useCallback(
    (updater: (prev: MapDrawingStroke[]) => MapDrawingStroke[]) => {
      const next = updater(drawingsRef.current);
      drawingsRef.current = next;
      setDrawings(next);
      return next;
    },
    []
  );

  useEffect(() => {
    drawingsRef.current = drawings;
    try {
      localStorage.setItem(LS_MAP_DRAWINGS, JSON.stringify(drawings));
    } catch {
      // Ignore storage quota errors
    }
  }, [drawings]);

  const addDrawing = useCallback(
    (stroke: MapDrawingStroke) => {
      commitDrawings((prev) => [...prev, stroke]);
    },
    [commitDrawings]
  );

  const deleteDrawing = useCallback(
    (id: string) => {
      commitDrawings((prev) => prev.filter((d) => d.id !== id));
    },
    [commitDrawings]
  );

  const undoDrawing = useCallback(() => {
    commitDrawings((prev) => prev.slice(0, -1));
  }, [commitDrawings]);

  const clearDrawings = useCallback(() => {
    commitDrawings(() => []);
  }, [commitDrawings]);

  const getDrawings = useCallback(() => drawingsRef.current, []);

  const replaceDrawings = useCallback(
    (next: MapDrawingStroke[]) => {
      commitDrawings(() => next);
    },
    [commitDrawings]
  );

  return {
    drawings,
    addDrawing,
    deleteDrawing,
    undoDrawing,
    clearDrawings,
    getDrawings,
    replaceDrawings,
  };
}
