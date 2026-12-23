import L from 'leaflet';
import type { MapLayerId } from '../types/gis';

export interface MapLayerDefinition {
  id: MapLayerId;
  name: string;
  shortName: string;
  urlTemplate: string;
  attribution: string;
  maxZoom: number;
  subdomains?: string;
}

export const MAP_LAYERS: Record<MapLayerId, MapLayerDefinition> = {
  street: {
    id: 'street',
    name: 'Street Map',
    shortName: 'Street',
    urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  satellite: {
    id: 'satellite',
    name: 'Earth Satellite Imagery',
    shortName: 'Earth',
    urlTemplate:
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
    maxZoom: 18,
  },
  terrain: {
    id: 'terrain',
    name: 'Terrain Map',
    shortName: 'Terrain',
    urlTemplate:
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, USGS, NOAA',
    maxZoom: 18,
  },
  topo: {
    id: 'topo',
    name: 'Topographic Map',
    shortName: 'Topo',
    urlTemplate: 'https://tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: 'Map data: &copy; OpenStreetMap, SRTM | Style: &copy; OpenTopoMap',
    maxZoom: 17,
  },
};

export type SatelliteBaseSourceId = 'esri' | 'esri_clarity' | 'eox_s2';

export interface SatelliteBaseSourceDefinition {
  id: SatelliteBaseSourceId;
  cacheKey: string;
  name: string;
  shortName: string;
  urlTemplate: string;
  attribution: string;
  maxZoom: number;
}

export const SATELLITE_BASE_SOURCES: Record<SatelliteBaseSourceId, SatelliteBaseSourceDefinition> = {
  esri: {
    id: 'esri',
    cacheKey: 'satellite',
    name: 'Esri World Imagery',
    shortName: 'Esri',
    urlTemplate:
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
    maxZoom: 18,
  },
  esri_clarity: {
    id: 'esri_clarity',
    cacheKey: 'satellite_clarity',
    name: 'Esri Clarity HD (Cloudless)',
    shortName: 'Clarity',
    urlTemplate:
      'https://clarity.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri Clarity Archive &mdash; Maxar, Earthstar Geographics',
    maxZoom: 18,
  },
  eox_s2: {
    id: 'eox_s2',
    cacheKey: 'satellite_s2',
    name: 'Sentinel-2 Cloudless',
    shortName: 'S2',
    urlTemplate:
      'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2023_3857/default/g/{z}/{y}/{x}.jpg',
    attribution: 'Sentinel-2 cloudless &copy; EOX IT Services GmbH (Copernicus data)',
    maxZoom: 14,
  },
};

export interface LiveOverlayLayerDefinition {
  id: 'live_roads' | 'live_boundaries' | 'live_labels' | 'earth_hillshade';
  name: string;
  urlTemplate: string;
  attribution: string;
  maxZoom: number;
  subdomains?: string;
}

export const LIVE_MAP_OVERLAYS: Record<
  'roads' | 'boundaries' | 'labels' | 'hillshade',
  LiveOverlayLayerDefinition
> = {
  roads: {
    id: 'live_roads',
    name: 'Live Roads & Highways',
    urlTemplate:
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Roads &copy; Esri',
    maxZoom: 18,
  },
  boundaries: {
    id: 'live_boundaries',
    name: 'Locations & Boundaries',
    urlTemplate:
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Places &copy; Esri',
    maxZoom: 18,
  },
  labels: {
    id: 'live_labels',
    name: 'Street & Place Labels',
    urlTemplate:
      'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}.png',
    attribution: '&copy; CARTO',
    maxZoom: 19,
    subdomains: 'abcd',
  },
  hillshade: {
    id: 'earth_hillshade',
    name: 'Earth 3D Terrain Hillshade',
    urlTemplate:
      'https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Hillshade &copy; Esri, USGS, Airbus DS',
    maxZoom: 16,
  },
};

const DB_NAME = 'terranav-offline-tiles';
const STORE_NAME = 'tiles';
const DB_VERSION = 1;

interface StoredTile {
  key: string;
  blob: Blob;
  size: number;
  savedAt: number;
}

function openTileDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getCachedTileBlob(key: string): Promise<Blob | null> {
  try {
    const db = await openTileDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => {
        const res = req.result as StoredTile | undefined;
        resolve(res ? res.blob : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function putCachedTileBlob(key: string, blob: Blob): Promise<void> {
  try {
    const db = await openTileDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const item: StoredTile = {
        key,
        blob,
        size: blob.size,
        savedAt: Date.now(),
      };
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function getTileCacheStats(): Promise<{ count: number; totalBytes: number }> {
  try {
    const db = await openTileDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      let count = 0;
      let totalBytes = 0;
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          count += 1;
          const val = cursor.value as StoredTile;
          totalBytes += val.size || val.blob?.size || 0;
          cursor.continue();
        } else {
          resolve({ count, totalBytes });
        }
      };
      req.onerror = () => resolve({ count: 0, totalBytes: 0 });
    });
  } catch {
    return { count: 0, totalBytes: 0 };
  }
}

export async function clearTileCache(): Promise<void> {
  try {
    const db = await openTileDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

export function resolveTileUrl(
  layer: Pick<MapLayerDefinition, 'urlTemplate' | 'subdomains'>,
  z: number,
  x: number,
  y: number
): string {
  const subs = layer.subdomains || 'abc';
  const sub = subs[Math.abs(x + y) % subs.length] ?? 'a';
  return layer.urlTemplate
    .replace('{s}', sub)
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y));
}

function latLngToTileXY(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const n = Math.pow(2, zoom);
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
  };
}

export function estimateTileCountForBounds(
  bounds: L.LatLngBounds,
  minZoom: number,
  maxZoom: number
): number {
  let total = 0;
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  for (let z = minZoom; z <= maxZoom; z++) {
    const topLeft = latLngToTileXY(ne.lat, sw.lng, z);
    const bottomRight = latLngToTileXY(sw.lat, ne.lng, z);
    const cols = Math.abs(bottomRight.x - topLeft.x) + 1;
    const rows = Math.abs(bottomRight.y - topLeft.y) + 1;
    total += cols * rows;
  }
  return total;
}

export async function downloadBoundingBoxTiles(
  layerId: MapLayerId,
  bounds: L.LatLngBounds,
  minZoom: number,
  maxZoom: number,
  onProgress: (completed: number, total: number) => void,
  signal?: AbortSignal
): Promise<{ cached: number; failed: number }> {
  const layer = MAP_LAYERS[layerId];
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  const jobs: { z: number; x: number; y: number }[] = [];

  for (let z = minZoom; z <= maxZoom; z++) {
    const topLeft = latLngToTileXY(ne.lat, sw.lng, z);
    const bottomRight = latLngToTileXY(sw.lat, ne.lng, z);
    const xStart = Math.min(topLeft.x, bottomRight.x);
    const xEnd = Math.max(topLeft.x, bottomRight.x);
    const yStart = Math.min(topLeft.y, bottomRight.y);
    const yEnd = Math.max(topLeft.y, bottomRight.y);

    for (let x = xStart; x <= xEnd; x++) {
      for (let y = yStart; y <= yEnd; y++) {
        jobs.push({ z, x, y });
        if (jobs.length >= 450) break; // safety cap per batch
      }
      if (jobs.length >= 450) break;
    }
    if (jobs.length >= 450) break;
  }

  let completed = 0;
  let cached = 0;
  let failed = 0;
  const total = jobs.length;
  onProgress(0, total);

  const concurrency = 6;
  let cursor = 0;

  async function worker() {
    while (cursor < jobs.length) {
      if (signal?.aborted) return;
      const job = jobs[cursor++];
      const key = `${layerId}/${job.z}/${job.x}/${job.y}`;
      const existing = await getCachedTileBlob(key);
      if (existing) {
        cached++;
      } else {
        try {
          const url = resolveTileUrl(layer, job.z, job.x, job.y);
          const res = await fetch(url, { signal, mode: 'cors' });
          if (res.ok) {
            const blob = await res.blob();
            await putCachedTileBlob(key, blob);
            cached++;
          } else {
            failed++;
          }
        } catch {
          failed++;
        }
      }
      completed++;
      onProgress(completed, total);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return { cached, failed };
}

/**
 * Custom Leaflet TileLayer backed by IndexedDB offline tile cache.
 * Serves cached tiles immediately offline and caches fetched tiles transparently online.
 */
export function createCachedLeafletLayer(
  layerDef: Pick<MapLayerDefinition, 'urlTemplate' | 'attribution' | 'maxZoom' | 'subdomains'> & {
    id: string;
  },
  options?: { pane?: string; opacity?: number }
): L.TileLayer {
  const CachedLayer = L.TileLayer.extend({
    createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
      const tile = document.createElement('img');
      tile.alt = '';
      tile.setAttribute('role', 'presentation');
      tile.crossOrigin = 'anonymous';

      const key = `${layerDef.id}/${coords.z}/${coords.x}/${coords.y}`;
      const url = resolveTileUrl(layerDef, coords.z, coords.x, coords.y);

      getCachedTileBlob(key).then((cachedBlob) => {
        if (cachedBlob) {
          const objUrl = URL.createObjectURL(cachedBlob);
          tile.onload = () => {
            URL.revokeObjectURL(objUrl);
            done(undefined, tile);
          };
          tile.onerror = () => {
            URL.revokeObjectURL(objUrl);
            done(new Error('Cached tile decode error'), tile);
          };
          tile.src = objUrl;
          return;
        }

        if (!navigator.onLine) {
          done(new Error('Offline and tile not cached'), tile);
          return;
        }

        fetch(url, { mode: 'cors' })
          .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.blob();
          })
          .then((blob) => {
            void putCachedTileBlob(key, blob);
            const objUrl = URL.createObjectURL(blob);
            tile.onload = () => {
              URL.revokeObjectURL(objUrl);
              done(undefined, tile);
            };
            tile.onerror = () => {
              URL.revokeObjectURL(objUrl);
              done(new Error('Tile image decode error'), tile);
            };
            tile.src = objUrl;
          })
          .catch(() => {
            // Fallback to standard src load if CORS blocks fetch
            tile.crossOrigin = '';
            tile.onload = () => done(undefined, tile);
            tile.onerror = () => done(new Error('Tile load failed'), tile);
            tile.src = url;
          });
      });

      return tile;
    },
  });

  const tileLayerOptions: L.TileLayerOptions = {
    attribution: layerDef.attribution,
    maxNativeZoom: layerDef.maxZoom,
    maxZoom: 21,
    opacity: options?.opacity ?? 1,
    ...(options?.pane ? { pane: options.pane } : {}),
  };

  return new (CachedLayer as unknown as new (url: string, opts: L.TileLayerOptions) => L.TileLayer)(
    layerDef.urlTemplate,
    tileLayerOptions
  );
}
