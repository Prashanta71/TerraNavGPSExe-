export interface SavedShapefileRecord {
  id: string;
  name: string;
  filename: string;
  layerBaseName: string;
  geometryType: 'Point' | 'Polyline' | 'Polygon';
  scopeKind: 'feature' | 'layer';
  sourceLayer: 'waypoint' | 'polygon' | 'track';
  featureCount: number;
  sizeBytes: number;
  createdAtMs: number;
  blob: Blob;
}

const DB_NAME = 'terranav-saved-shapefiles';
const DB_VERSION = 1;
const STORE_NAME = 'shapefiles';

let dbPromise: Promise<IDBDatabase> | null = null;

function openSavedShapefileDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function loadAllSavedShapefiles(): Promise<SavedShapefileRecord[]> {
  try {
    const db = await openSavedShapefileDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const list = (req.result as SavedShapefileRecord[] | undefined) ?? [];
        list.sort((a, b) => b.createdAtMs - a.createdAtMs);
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function saveShapefileRecord(record: SavedShapefileRecord): Promise<void> {
  const db = await openSavedShapefileDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteShapefileRecord(id: string): Promise<void> {
  const db = await openSavedShapefileDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
