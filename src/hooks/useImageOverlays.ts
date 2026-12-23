import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  GeoImageOverlay,
  GeorefGcp,
  ImageOverlayBounds,
  PolygonVertex,
  RasterClipMask,
  RenderedImageOverlay,
} from '../types/gis';
import {
  boundsFromCorners,
  clipRasterToStandaloneBlob,
  computeClippedOverlayBounds,
  cornersFromBounds,
  doPolygonAndOverlayOverlap,
  parseWorldFile,
  readImageDimensions,
  renderWarpedOverlayBlob,
  solveInitialOverlayPlacement,
  solveOverlayFromGcps,
  transformCornersRelative,
} from '../utils/georeference';
import { generateDocId } from '../utils/gisMath';
import {
  deleteOverlayRecord,
  getOverlayRecord,
  loadAllOverlayRecords,
  saveOverlayRecord,
  type StoredImageOverlayRecord,
} from '../utils/imageOverlayCache';

interface UrlPair {
  imageUrl: string;
  sourceUrl: string;
}

function buildOverlayView(
  record: StoredImageOverlayRecord,
  urlsRef: React.MutableRefObject<Record<string, UrlPair>>
): RenderedImageOverlay {
  const prev = urlsRef.current[record.id];
  if (prev) {
    URL.revokeObjectURL(prev.sourceUrl);
    if (prev.imageUrl !== prev.sourceUrl) {
      URL.revokeObjectURL(prev.imageUrl);
    }
  }
  const sourceUrl = URL.createObjectURL(record.sourceBlob);
  const imageUrl = record.renderedBlob
    ? URL.createObjectURL(record.renderedBlob)
    : sourceUrl;
  urlsRef.current[record.id] = { sourceUrl, imageUrl };
  return {
    ...record.metadata,
    imageUrl,
    sourceUrl,
  };
}

export function useImageOverlays() {
  const [overlays, setOverlays] = useState<RenderedImageOverlay[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const urlsRef = useRef<Record<string, UrlPair>>({});

  useEffect(() => {
    let cancelled = false;
    void loadAllOverlayRecords().then((records) => {
      if (cancelled) return;
      const views = records.map((r) => buildOverlayView(r, urlsRef));
      setOverlays(views);
      setLoading(false);
    });
    return () => {
      cancelled = true;
      for (const pair of Object.values(urlsRef.current)) {
        URL.revokeObjectURL(pair.sourceUrl);
        if (pair.imageUrl !== pair.sourceUrl) {
          URL.revokeObjectURL(pair.imageUrl);
        }
      }
      urlsRef.current = {};
    };
  }, []);

  const importImageOverlay = useCallback(
    async (
      file: File,
      center: { lat: number; lng: number },
      viewLatSpanDeg = 0.02,
      worldFileText?: string
    ): Promise<RenderedImageOverlay> => {
      const dims = await readImageDimensions(file);
      const now = Date.now();
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'Survey Image Map';

      let bounds: ImageOverlayBounds;
      let corners: GeoImageOverlay['corners'];
      let rotationDeg = 0;
      let method: GeoImageOverlay['method'] = 'bounds';
      let renderedBlob: Blob | null = null;

      if (worldFileText && worldFileText.trim()) {
        const wf = parseWorldFile(worldFileText, dims.width, dims.height);
        bounds = wf.bounds;
        corners = wf.corners;
        rotationDeg = wf.rotationDeg;
        method = 'worldfile';
        renderedBlob = await renderWarpedOverlayBlob(
          file,
          dims.width,
          dims.height,
          corners,
          bounds
        );
      } else {
        const initial = solveInitialOverlayPlacement(
          center.lat,
          center.lng,
          viewLatSpanDeg,
          dims.width,
          dims.height
        );
        bounds = initial.bounds;
        corners = initial.corners;
      }

      const metadata: GeoImageOverlay = {
        id: generateDocId('img'),
        name: baseName,
        fileName: file.name,
        width: dims.width,
        height: dims.height,
        bounds,
        corners,
        rotationDeg,
        opacity: 0.72,
        visible: true,
        method,
        gcps: [],
        rmsErrorMeters: null,
        clipMask: null,
        createdAtMs: now,
        updatedAtMs: now,
      };

      const record: StoredImageOverlayRecord = {
        id: metadata.id,
        metadata,
        sourceBlob: file,
        renderedBlob,
      };

      await saveOverlayRecord(record);
      const view = buildOverlayView(record, urlsRef);
      setOverlays((prev) => [view, ...prev]);
      return view;
    },
    []
  );

  const updateOverlayMeta = useCallback(
    async (
      id: string,
      patch: Partial<GeoImageOverlay>,
      options?: { rewarp?: boolean }
    ) => {
      const record = await getOverlayRecord(id);
      if (!record) return;

      const nextMeta: GeoImageOverlay = {
        ...record.metadata,
        ...patch,
        updatedAtMs: Date.now(),
      };

      let nextRendered = record.renderedBlob;
      if (options?.rewarp) {
        nextRendered = await renderWarpedOverlayBlob(
          record.sourceBlob,
          nextMeta.width,
          nextMeta.height,
          nextMeta.corners,
          nextMeta.bounds,
          nextMeta.clipMask
        );
      }

      const updatedRecord: StoredImageOverlayRecord = {
        ...record,
        metadata: nextMeta,
        renderedBlob: nextRendered,
      };
      await saveOverlayRecord(updatedRecord);

      if (options?.rewarp) {
        const view = buildOverlayView(updatedRecord, urlsRef);
        setOverlays((prev) => prev.map((o) => (o.id === id ? view : o)));
      } else {
        setOverlays((prev) =>
          prev.map((o) =>
            o.id === id
              ? {
                  ...o,
                  ...nextMeta,
                }
              : o
          )
        );
      }
    },
    []
  );

  const resolveBoundsWithOptionalClip = (
    corners: GeoImageOverlay['corners'],
    clipMask?: RasterClipMask | null
  ): { bounds: ImageOverlayBounds; clipMask: RasterClipMask | null } => {
    if (
      clipMask &&
      clipMask.vertices.length >= 3 &&
      doPolygonAndOverlayOverlap(corners, clipMask.vertices)
    ) {
      return {
        bounds: computeClippedOverlayBounds(corners, clipMask),
        clipMask,
      };
    }
    return {
      bounds: boundsFromCorners(corners),
      clipMask: null,
    };
  };

  const applyManualBoundsAndRotation = useCallback(
    async (
      id: string,
      baseBounds: ImageOverlayBounds,
      rotationDeg: number
    ) => {
      const record = await getOverlayRecord(id);
      if (!record) return;
      const { corners, outerBounds } = cornersFromBounds(baseBounds, rotationDeg);
      const resolved = record.metadata.clipMask
        ? resolveBoundsWithOptionalClip(corners, record.metadata.clipMask)
        : { bounds: outerBounds, clipMask: null };

      await updateOverlayMeta(
        id,
        {
          bounds: resolved.bounds,
          corners,
          rotationDeg,
          method: 'bounds',
          rmsErrorMeters: null,
          clipMask: resolved.clipMask,
        },
        { rewarp: true }
      );
    },
    [updateOverlayMeta]
  );

  const nudgeTransform = useCallback(
    async (
      id: string,
      opts: {
        scaleFactor?: number;
        deltaRotationDeg?: number;
        shiftMetersX?: number;
        shiftMetersY?: number;
      }
    ) => {
      const record = await getOverlayRecord(id);
      if (!record) return;
      const { corners } = transformCornersRelative(
        record.metadata.corners,
        opts.scaleFactor ?? 1,
        opts.deltaRotationDeg ?? 0,
        opts.shiftMetersX ?? 0,
        opts.shiftMetersY ?? 0
      );
      const rawRot = record.metadata.rotationDeg + (opts.deltaRotationDeg ?? 0);
      const wrappedRot = ((((rawRot + 180) % 360) + 360) % 360) - 180;
      const nextRot = Math.round(wrappedRot * 100) / 100;
      const resolved = resolveBoundsWithOptionalClip(corners, record.metadata.clipMask);

      await updateOverlayMeta(
        id,
        {
          corners,
          bounds: resolved.bounds,
          rotationDeg: nextRot,
          rmsErrorMeters: null,
          clipMask: resolved.clipMask,
        },
        { rewarp: true }
      );
    },
    [updateOverlayMeta]
  );

  const applyOverlayWorldFile = useCallback(
    async (id: string, worldFileText: string) => {
      const record = await getOverlayRecord(id);
      if (!record) return;
      const wf = parseWorldFile(
        worldFileText,
        record.metadata.width,
        record.metadata.height
      );
      const resolved = resolveBoundsWithOptionalClip(wf.corners, record.metadata.clipMask);
      await updateOverlayMeta(
        id,
        {
          bounds: resolved.bounds,
          corners: wf.corners,
          rotationDeg: wf.rotationDeg,
          method: 'worldfile',
          rmsErrorMeters: null,
          clipMask: resolved.clipMask,
        },
        { rewarp: true }
      );
    },
    [updateOverlayMeta]
  );

  const applyOverlayGcps = useCallback(
    async (
      id: string,
      gcps: GeorefGcp[]
    ): Promise<{
      rmsErrorMeters: number;
      pointResiduals: Record<string, number>;
      bounds: ImageOverlayBounds;
    } | null> => {
      const record = await getOverlayRecord(id);
      if (!record) return null;
      const solved = solveOverlayFromGcps(record.metadata, gcps);
      const resolved = resolveBoundsWithOptionalClip(
        solved.corners,
        record.metadata.clipMask
      );
      await updateOverlayMeta(
        id,
        {
          gcps,
          bounds: resolved.bounds,
          corners: solved.corners,
          rotationDeg: solved.rotationDeg,
          method: 'gcp',
          rmsErrorMeters: solved.rmsErrorMeters,
          clipMask: resolved.clipMask,
        },
        { rewarp: true }
      );
      return {
        rmsErrorMeters: solved.rmsErrorMeters,
        pointResiduals: solved.pointResiduals,
        bounds: resolved.bounds,
      };
    },
    [updateOverlayMeta]
  );

  const fitOverlayToView = useCallback(
    async (
      id: string,
      center: { lat: number; lng: number },
      viewLatSpanDeg = 0.02
    ) => {
      const record = await getOverlayRecord(id);
      if (!record) return;
      const initial = solveInitialOverlayPlacement(
        center.lat,
        center.lng,
        viewLatSpanDeg,
        record.metadata.width,
        record.metadata.height
      );
      await updateOverlayMeta(
        id,
        {
          bounds: initial.bounds,
          corners: initial.corners,
          rotationDeg: 0,
          method: 'bounds',
          rmsErrorMeters: null,
          clipMask: null,
        },
        { rewarp: true }
      );
    },
    [updateOverlayMeta]
  );

  const clipOverlayByPolygon = useCallback(
    async (
      id: string,
      polygon: { id?: string; name: string; vertices: PolygonVertex[] },
      options: {
        cropToPolygon: boolean;
        mode: 'apply' | 'new_layer';
        hideSourceOnNew?: boolean;
      }
    ): Promise<RenderedImageOverlay> => {
      const record = await getOverlayRecord(id);
      if (!record) {
        throw new Error('Overlay record not found.');
      }

      if (options.mode === 'apply') {
        const clipMask: RasterClipMask = {
          polygonId: polygon.id,
          polygonName: polygon.name,
          vertices: polygon.vertices.map((v) => ({ lat: v.lat, lng: v.lng })),
          cropToPolygon: options.cropToPolygon,
        };
        const nextBounds = computeClippedOverlayBounds(record.metadata.corners, clipMask);
        const renderedBlob = await renderWarpedOverlayBlob(
          record.sourceBlob,
          record.metadata.width,
          record.metadata.height,
          record.metadata.corners,
          nextBounds,
          clipMask
        );
        const nextMeta: GeoImageOverlay = {
          ...record.metadata,
          bounds: nextBounds,
          clipMask,
          visible: true,
          updatedAtMs: Date.now(),
        };
        const updatedRecord: StoredImageOverlayRecord = {
          ...record,
          metadata: nextMeta,
          renderedBlob,
        };
        await saveOverlayRecord(updatedRecord);
        const view = buildOverlayView(updatedRecord, urlsRef);
        setOverlays((prev) => prev.map((o) => (o.id === id ? view : o)));
        return view;
      }

      // Bake standalone clipped PNG as a new layer
      const clipped = await clipRasterToStandaloneBlob(
        record.sourceBlob,
        record.metadata.width,
        record.metadata.height,
        record.metadata.corners,
        polygon.vertices,
        options.cropToPolygon
      );
      const now = Date.now();
      const baseSlug = record.metadata.name.replace(/\s+\[Clip:.*\]$/, '');
      const newName = `${baseSlug} [Clip: ${polygon.name}]`.slice(0, 120);
      const newMeta: GeoImageOverlay = {
        id: generateDocId('img'),
        name: newName,
        fileName: `${baseSlug.replace(/[^a-z0-9-_]+/gi, '_')}_clipped.png`,
        width: clipped.width,
        height: clipped.height,
        bounds: clipped.bounds,
        corners: clipped.corners,
        rotationDeg: 0,
        opacity: record.metadata.opacity,
        visible: true,
        method: 'bounds',
        gcps: [],
        rmsErrorMeters: null,
        clipMask: null,
        createdAtMs: now,
        updatedAtMs: now,
      };
      const newRecord: StoredImageOverlayRecord = {
        id: newMeta.id,
        metadata: newMeta,
        sourceBlob: clipped.blob,
        renderedBlob: null,
      };
      await saveOverlayRecord(newRecord);
      const newView = buildOverlayView(newRecord, urlsRef);

      if (options.hideSourceOnNew) {
        await updateOverlayMeta(id, { visible: false });
      }

      setOverlays((prev) => [newView, ...prev]);
      return newView;
    },
    [updateOverlayMeta]
  );

  const clearOverlayClipMask = useCallback(
    async (id: string) => {
      const record = await getOverlayRecord(id);
      if (!record) return;
      const nextBounds = boundsFromCorners(record.metadata.corners);
      await updateOverlayMeta(
        id,
        {
          bounds: nextBounds,
          clipMask: null,
        },
        { rewarp: true }
      );
    },
    [updateOverlayMeta]
  );

  const exportClippedRaster = useCallback(
    async (
      id: string,
      polygon: { name: string; vertices: PolygonVertex[] },
      cropToPolygon: boolean
    ): Promise<{
      blob: Blob;
      worldFileText: string;
      baseFileName: string;
    }> => {
      const record = await getOverlayRecord(id);
      if (!record) {
        throw new Error('Overlay record not found.');
      }
      const clipped = await clipRasterToStandaloneBlob(
        record.sourceBlob,
        record.metadata.width,
        record.metadata.height,
        record.metadata.corners,
        polygon.vertices,
        cropToPolygon
      );
      const cleanOverlay = record.metadata.name.replace(/[^a-z0-9-_]+/gi, '_').replace(/^_+|_+$/g, '') || 'raster';
      const cleanPoly = polygon.name.replace(/[^a-z0-9-_]+/gi, '_').replace(/^_+|_+$/g, '') || 'polygon';
      return {
        blob: clipped.blob,
        worldFileText: clipped.worldFileText,
        baseFileName: `${cleanOverlay}_clip_${cleanPoly}`,
      };
    },
    []
  );

  const deleteOverlay = useCallback(async (id: string) => {
    await deleteOverlayRecord(id);
    const pair = urlsRef.current[id];
    if (pair) {
      URL.revokeObjectURL(pair.sourceUrl);
      if (pair.imageUrl !== pair.sourceUrl) {
        URL.revokeObjectURL(pair.imageUrl);
      }
      delete urlsRef.current[id];
    }
    setOverlays((prev) => prev.filter((o) => o.id !== id));
  }, []);

  return {
    overlays,
    loading,
    importImageOverlay,
    updateOverlayMeta,
    applyManualBoundsAndRotation,
    nudgeTransform,
    applyOverlayWorldFile,
    applyOverlayGcps,
    fitOverlayToView,
    clipOverlayByPolygon,
    clearOverlayClipMask,
    exportClippedRaster,
    deleteOverlay,
  };
}
