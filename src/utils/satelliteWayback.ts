import { MAP_LAYERS, type MapLayerDefinition } from './offlineTileCache';

export interface SatelliteWaybackRelease {
  id: string;
  date: string;
  label: string;
  title: string;
  urlTemplate: string;
  isLatest: boolean;
}

const WAYBACK_CONFIG_URL =
  'https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json';

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const year = parts[0];
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  const mon = MONTH_SHORT[monthIdx] ?? parts[1];
  return `${mon} ${day}, ${year}`;
}

function buildWaybackTileUrl(releaseId: string): string {
  return `https://wayback.maptiles.arcgis.com/arcgis/rest/services/world_imagery/wmts/1.0.0/default028mm/mapserver/tile/${releaseId}/{z}/{y}/{x}`;
}

// Real Esri World Imagery Wayback snapshots across the last 5 years as an offline/network fallback
const FALLBACK_WAYBACK_RELEASES: Array<{ id: string; date: string }> = [
  { id: '26120', date: '2021-12-21' },
  { id: '45134', date: '2022-06-29' },
  { id: '13922', date: '2022-12-14' },
  { id: '33737', date: '2023-06-28' },
  { id: '23421', date: '2023-12-14' },
  { id: '40363', date: '2024-06-27' },
  { id: '47963', date: '2024-12-12' },
  { id: '37890', date: '2025-06-19' },
  { id: '59842', date: '2025-12-18' },
  { id: '3692', date: '2026-11-18' },
];

function createLatestRelease(): SatelliteWaybackRelease {
  const todayIso = new Date().toISOString().slice(0, 10);
  return {
    id: 'latest',
    date: todayIso,
    label: 'Recently Published',
    title: 'Recently Published (Live Satellite Imagery)',
    urlTemplate: MAP_LAYERS.satellite.urlTemplate,
    isLatest: true,
  };
}

function buildFallbackReleases(): SatelliteWaybackRelease[] {
  const items: SatelliteWaybackRelease[] = FALLBACK_WAYBACK_RELEASES.map((entry) => ({
    id: entry.id,
    date: entry.date,
    label: formatShortDate(entry.date),
    title: `World Imagery (${entry.date})`,
    urlTemplate: buildWaybackTileUrl(entry.id),
    isLatest: false,
  }));
  items.push(createLatestRelease());
  return items;
}

let cachedReleases: SatelliteWaybackRelease[] | null = null;
let inflightPromise: Promise<SatelliteWaybackRelease[]> | null = null;

export async function fetchLast5YearsSatelliteReleases(
  signal?: AbortSignal
): Promise<SatelliteWaybackRelease[]> {
  if (cachedReleases && cachedReleases.length > 1) {
    return cachedReleases;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return buildFallbackReleases();
  }
  if (!inflightPromise) {
    inflightPromise = (async () => {
      try {
        const res = await fetch(WAYBACK_CONFIG_URL, { signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const raw = (await res.json()) as Record<
          string,
          { itemTitle?: string; itemURL?: string }
        >;

        const cutoff = new Date();
        cutoff.setFullYear(cutoff.getFullYear() - 5);
        cutoff.setMonth(cutoff.getMonth() - 1);
        const cutoffIso = cutoff.toISOString().slice(0, 10);

        const parsed: SatelliteWaybackRelease[] = [];
        for (const [id, info] of Object.entries(raw)) {
          const title = info?.itemTitle || '';
          const match = title.match(/(\d{4}-\d{2}-\d{2})/);
          if (!match) continue;
          const date = match[1];
          if (date < cutoffIso) continue;
          parsed.push({
            id,
            date,
            label: formatShortDate(date),
            title,
            urlTemplate: buildWaybackTileUrl(id),
            isLatest: false,
          });
        }

        parsed.sort((a, b) => a.date.localeCompare(b.date));
        if (parsed.length === 0) {
          return buildFallbackReleases();
        }
        const combined = [...parsed, createLatestRelease()];
        cachedReleases = combined;
        return combined;
      } catch {
        return buildFallbackReleases();
      } finally {
        inflightPromise = null;
      }
    })();
  }
  return inflightPromise;
}

export function getInitialSatelliteWaybackReleases(): SatelliteWaybackRelease[] {
  return cachedReleases ?? buildFallbackReleases();
}

export function toWaybackMapLayerDef(
  release: SatelliteWaybackRelease
): Pick<MapLayerDefinition, 'urlTemplate' | 'attribution' | 'maxZoom' | 'subdomains'> & {
  id: string;
} {
  if (release.isLatest) {
    return MAP_LAYERS.satellite;
  }
  return {
    id: `wayback_${release.id}`,
    urlTemplate: release.urlTemplate,
    attribution: `Historical Imagery (${release.date}) &copy; Esri Wayback`,
    maxZoom: 18,
  };
}
