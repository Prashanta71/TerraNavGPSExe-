import { useCallback, useEffect, useState } from 'react';
import {
  deleteShapefileRecord,
  loadAllSavedShapefiles,
  saveShapefileRecord,
  type SavedShapefileRecord,
} from '../utils/savedShapefileCache';
import type { GeneratedShapefilePackage } from '../utils/gisExport';
import { generateDocId } from '../utils/gisMath';

export function useSavedShapefiles() {
  const [savedShapefiles, setSavedShapefiles] = useState<SavedShapefileRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void loadAllSavedShapefiles().then((records) => {
      if (!active) return;
      setSavedShapefiles(records);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const savePackageInSurvey = useCallback(
    async (pkg: GeneratedShapefilePackage): Promise<SavedShapefileRecord> => {
      const record: SavedShapefileRecord = {
        id: generateDocId('shp'),
        name: pkg.name,
        filename: pkg.filename,
        layerBaseName: pkg.layerBaseName,
        geometryType: pkg.geometryType,
        scopeKind: pkg.scopeKind,
        sourceLayer: pkg.sourceLayer,
        featureCount: pkg.featureCount,
        sizeBytes: pkg.blob.size,
        createdAtMs: Date.now(),
        blob: pkg.blob,
      };
      await saveShapefileRecord(record);
      setSavedShapefiles((prev) => [record, ...prev.filter((r) => r.id !== record.id)]);
      return record;
    },
    []
  );

  const removeSavedShapefile = useCallback(async (id: string) => {
    await deleteShapefileRecord(id);
    setSavedShapefiles((prev) => prev.filter((r) => r.id !== id));
  }, []);

  return {
    savedShapefiles,
    loading,
    savePackageInSurvey,
    removeSavedShapefile,
  };
}
