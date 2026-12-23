import type { GeoImageOverlay } from '../types/gis';

const DB_NAME = 'terranav-georef-overlays';
const DB_VERSION = 1;
const STORE_NAME = 'overlays';

export interface StoredImageOverlayRecord {
  id: string;
  metadata: GeoImageOverlay;
  sourceBlob: Blob;
  renderedBlob: Blob | null;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openOverlayDb(): Promise<IDBDatabase> {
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

export async function loadAllOverlayRecords(): Promise<StoredImageOverlayRecord[]> {
  try {
    const db = await openOverlayDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const list = (req.result as StoredImageOverlayRecord[] | undefined) ?? [];
        list.sort((a, b) => b.metadata.createdAtMs - a.metadata.createdAtMs);
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function getOverlayRecord(
  id: string
): Promise<StoredImageOverlayRecord | null> {
  try {
    const db = await openOverlayDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as StoredImageOverlayRecord | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveOverlayRecord(record: StoredImageOverlayRecord): Promise<void> {
  const db = await openOverlayDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteOverlayRecord(id: string): Promise<void> {
  const db = await openOverlayDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
