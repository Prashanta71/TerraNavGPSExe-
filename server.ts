import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';

const PORT = 3000;

interface PolygonVertexInput {
  lat: number;
  lng: number;
}

interface OsmFeatureSummary {
  available: boolean;
  note?: string;
  buildings: number;
  trees: number;
  forestWoodPolygons: number;
  agriculturalPolygons: number;
  vacantOpenPolygons: number;
  waterFeatures: number;
  roads: number;
}

function tileXYToQuadKey(x: number, y: number, z: number): string {
  let quadKey = '';
  for (let i = z; i > 0; i--) {
    let digit = 0;
    const mask = 1 << (i - 1);
    if ((x & mask) !== 0) digit += 1;
    if ((y & mask) !== 0) digit += 2;
    quadKey += digit.toString();
  }
  return quadKey;
}

async function queryOverpassInsidePolygon(
  vertices: PolygonVertexInput[]
): Promise<OsmFeatureSummary> {
  try {
    if (!Array.isArray(vertices) || vertices.length < 3) {
      return {
        available: false,
        note: 'Invalid polygon vertices',
        buildings: 0,
        trees: 0,
        forestWoodPolygons: 0,
        agriculturalPolygons: 0,
        vacantOpenPolygons: 0,
        waterFeatures: 0,
        roads: 0,
      };
    }

    // Subsample if huge polygon to keep Overpass poly filter compact
    const maxPts = 42;
    const step = vertices.length > maxPts ? Math.ceil(vertices.length / maxPts) : 1;
    const sampled: PolygonVertexInput[] = [];
    for (let i = 0; i < vertices.length; i += step) {
      sampled.push(vertices[i]);
    }
    const polyStr = sampled.map((v) => `${v.lat.toFixed(6)} ${v.lng.toFixed(6)}`).join(' ');

    const query = `
[out:json][timeout:10];
(
  nwr["building"](poly:"${polyStr}");
  nwr["natural"="tree"](poly:"${polyStr}");
  nwr["natural"="tree_row"](poly:"${polyStr}");
  nwr["landuse"="forest"](poly:"${polyStr}");
  nwr["natural"="wood"](poly:"${polyStr}");
  nwr["landuse"~"^(farmland|orchard|vineyard|farmyard|meadow|pasture)$"](poly:"${polyStr}");
  nwr["landuse"~"^(grass|greenfield|brownfield|village_green|recreation_ground)$"](poly:"${polyStr}");
  nwr["natural"~"^(grassland|scrub|heath|bare_rock|sand)$"](poly:"${polyStr}");
  nwr["natural"="water"](poly:"${polyStr}");
  way["waterway"](poly:"${polyStr}");
  way["highway"](poly:"${polyStr}");
);
out tags center;
`.trim();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': 'TerraNavGPS-Premium/1.0',
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      return {
        available: false,
        note: `OpenStreetMap Overpass HTTP ${res.status}`,
        buildings: 0,
        trees: 0,
        forestWoodPolygons: 0,
        agriculturalPolygons: 0,
        vacantOpenPolygons: 0,
        waterFeatures: 0,
        roads: 0,
      };
    }

    const json = (await res.json()) as {
      elements?: Array<{
        type?: string;
        tags?: Record<string, string>;
      }>;
    };

    const elements = Array.isArray(json.elements) ? json.elements : [];
    let buildings = 0;
    let trees = 0;
    let forestWoodPolygons = 0;
    let agriculturalPolygons = 0;
    let vacantOpenPolygons = 0;
    let waterFeatures = 0;
    let roads = 0;

    for (const el of elements) {
      const t = el.tags || {};
      if (t.building) buildings += 1;
      if (t.natural === 'tree' || t.natural === 'tree_row') trees += 1;
      if (t.landuse === 'forest' || t.natural === 'wood') forestWoodPolygons += 1;
      if (
        t.landuse &&
        ['farmland', 'orchard', 'vineyard', 'farmyard', 'meadow', 'pasture'].includes(t.landuse)
      ) {
        agriculturalPolygons += 1;
      }
      if (
        (t.landuse &&
          ['grass', 'greenfield', 'brownfield', 'village_green', 'recreation_ground'].includes(
            t.landuse
          )) ||
        (t.natural && ['grassland', 'scrub', 'heath', 'bare_rock', 'sand'].includes(t.natural))
      ) {
        vacantOpenPolygons += 1;
      }
      if (t.natural === 'water' || t.waterway) waterFeatures += 1;
      if (t.highway) roads += 1;
    }

    return {
      available: true,
      buildings,
      trees,
      forestWoodPolygons,
      agriculturalPolygons,
      vacantOpenPolygons,
      waterFeatures,
      roads,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Overpass lookup failed';
    return {
      available: false,
      note: msg,
      buildings: 0,
      trees: 0,
      forestWoodPolygons: 0,
      agriculturalPolygons: 0,
      vacantOpenPolygons: 0,
      waterFeatures: 0,
      roads: 0,
    };
  }
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Google Play Digital Asset Links endpoint for Trusted Web Activity (TWA) verification
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const candidates = [
      path.resolve(process.cwd(), 'dist', '.well-known', 'assetlinks.json'),
      path.resolve(process.cwd(), 'public', '.well-known', 'assetlinks.json'),
    ];
    const assetLinksFile = candidates.find((p) => fs.existsSync(p));
    if (!assetLinksFile) {
      res.status(404).json({ error: 'assetlinks.json not found' });
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(assetLinksFile);
  });

  // Same-origin multi-source satellite & spectral imagery tile proxy
  // Supports: esri, esri_clarity, bing_aerial, eox_s2 (Sentinel-2 Cloudless), plus Wayback release
  app.get('/api/tiles/satellite/:z/:y/:x', async (req, res) => {
    try {
      const z = Number.parseInt(req.params.z, 10);
      const y = Number.parseInt(req.params.y, 10);
      const x = Number.parseInt(req.params.x, 10);
      const releaseRaw = typeof req.query.release === 'string' ? req.query.release.trim() : '';
      const sourceRaw = typeof req.query.source === 'string' ? req.query.source.trim().toLowerCase() : 'esri';

      if (
        !Number.isInteger(z) ||
        !Number.isInteger(x) ||
        !Number.isInteger(y) ||
        z < 0 ||
        z > 20 ||
        x < 0 ||
        y < 0 ||
        x >= Math.pow(2, z) ||
        y >= Math.pow(2, z)
      ) {
        res.status(400).json({ error: 'Invalid tile coordinates' });
        return;
      }

      let tileUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
      if (releaseRaw && /^\d{1,8}$/.test(releaseRaw)) {
        tileUrl = `https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/${releaseRaw}/${z}/${y}/${x}`;
      } else if (sourceRaw === 'esri_clarity' || sourceRaw === 'google_sat') {
        tileUrl = `https://clarity.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
      } else if (sourceRaw === 'bing_aerial') {
        const qk = tileXYToQuadKey(x, y, z);
        const sub = (x + y) % 4;
        tileUrl = `https://ecn.t${sub}.tiles.virtualearth.net/tiles/a${qk}.jpeg?g=13401`;
      } else if (sourceRaw === 'eox_s2') {
        const clampedZ = Math.min(14, z);
        const shift = z - clampedZ;
        const sx = x >> shift;
        const sy = y >> shift;
        tileUrl = `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2023_3857/default/g/${clampedZ}/${sy}/${sx}.jpg`;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7500);
      const upstream = await fetch(tileUrl, {
        headers: {
          'User-Agent': 'TerraNavGPS-Premium/1.0',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      const arr = await upstream.arrayBuffer();

      // Reject known Bing/Esri empty 1x1 or tiny error placeholders (< 900 bytes)
      if (arr.byteLength < 900) {
        res.status(404).end();
        return;
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(Buffer.from(arr));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Tile proxy error';
      res.status(502).json({ error: msg });
    }
  });

  // Unlimited quota-free OpenStreetMap GIS cross-check endpoint for polygon land-use scanning
  app.post('/api/polygon/osm-summary', async (req, res) => {
    try {
      const body = req.body as { vertices?: PolygonVertexInput[] };
      const vertices = Array.isArray(body?.vertices) ? body.vertices : [];
      if (vertices.length < 3) {
        res.status(400).json({ error: 'A valid polygon with at least 3 vertices is required.' });
        return;
      }
      const osmSummary = await queryOverpassInsidePolygon(vertices);
      res.json({
        osmSummary,
        queriedAtMs: Date.now(),
      });
    } catch (err) {
      res.json({
        osmSummary: {
          available: false,
          note: err instanceof Error ? err.message : 'OSM cross-check unavailable',
          buildings: 0,
          trees: 0,
          forestWoodPolygons: 0,
          agriculturalPolygons: 0,
          vacantOpenPolygons: 0,
          waterFeatures: 0,
          roads: 0,
        },
        queriedAtMs: Date.now(),
      });
    }
  });

  // Legacy endpoint preserved cleanly without any Gemini API call or quota limit
  app.post('/api/polygon/analyze-landuse', async (req, res) => {
    const body = req.body as { vertices?: PolygonVertexInput[] };
    const vertices = Array.isArray(body?.vertices) ? body.vertices : [];
    const osmSummary =
      vertices.length >= 3
        ? await queryOverpassInsidePolygon(vertices)
        : {
            available: false,
            buildings: 0,
            trees: 0,
            forestWoodPolygons: 0,
            agriculturalPolygons: 0,
            vacantOpenPolygons: 0,
            waterFeatures: 0,
            roads: 0,
          };
    res.json({
      mode: 'simple-spectral-local',
      osmSummary,
      analyzedAtMs: Date.now(),
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { dotfiles: 'allow' }));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`TerraNavGPS Premium server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
