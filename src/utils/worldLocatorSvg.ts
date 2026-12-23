import type { ImageOverlayBounds } from '../types/gis';

export interface WorldLocatorPalette {
  oceanBg: string;
  landFill: string;
  landStroke: string;
  graticuleStroke: string;
  frameBorder: string;
  aoiColor: string;
  textPrimary: string;
  textMuted: string;
  badgeBg: string;
}

export interface WorldLocatorParams {
  x: number;
  y: number;
  w: number;
  h: number;
  aoiBounds: ImageOverlayBounds;
  palette: WorldLocatorPalette;
  clipId?: string;
}

// Simplified WGS 84 [lng, lat] landmass polygons (North America, Greenland, South America,
// Europe, UK/Ireland, Africa, Madagascar, Eurasia, Japan, Indonesia/Borneo, Australia, NZ, Antarctica)
const WORLD_LANDMASS_POLYGONS: Array<Array<[number, number]>> = [
  // North America & Central America
  [
    [-168, 66],
    [-162, 70],
    [-140, 70],
    [-125, 71],
    [-110, 73],
    [-95, 74],
    [-82, 70],
    [-78, 62],
    [-84, 55],
    [-79, 51],
    [-66, 60],
    [-55, 52],
    [-60, 46],
    [-67, 45],
    [-70, 42],
    [-76, 36],
    [-81, 31],
    [-80, 25],
    [-83, 29],
    [-89, 30],
    [-97, 26],
    [-96, 19],
    [-90, 21],
    [-87, 21],
    [-88, 16],
    [-83, 14],
    [-83, 9],
    [-78, 8],
    [-80, 7],
    [-85, 10],
    [-92, 14],
    [-105, 19],
    [-110, 24],
    [-114, 31],
    [-117, 32],
    [-122, 37],
    [-124, 42],
    [-124, 49],
    [-130, 54],
    [-137, 59],
    [-150, 60],
    [-162, 55],
    [-166, 60],
  ],
  // Greenland
  [
    [-56, 60],
    [-44, 60],
    [-34, 68],
    [-20, 75],
    [-18, 81],
    [-35, 83],
    [-54, 82],
    [-68, 77],
    [-55, 70],
    [-52, 64],
  ],
  // South America
  [
    [-78, 9],
    [-75, 11],
    [-68, 11],
    [-61, 10],
    [-52, 5],
    [-48, 0],
    [-35, -6],
    [-38, -14],
    [-41, -22],
    [-48, -26],
    [-53, -34],
    [-58, -38],
    [-65, -42],
    [-67, -50],
    [-69, -55],
    [-74, -52],
    [-74, -42],
    [-72, -33],
    [-70, -20],
    [-77, -12],
    [-81, -5],
    [-79, 2],
  ],
  // UK & Ireland
  [
    [-6, 50],
    [1, 51],
    [1, 53],
    [-2, 58],
    [-6, 58],
    [-8, 54],
    [-10, 52],
    [-5, 50],
  ],
  // Continental Europe
  [
    [-9, 37],
    [-9, 43],
    [-2, 43],
    [-5, 48],
    [2, 51],
    [8, 54],
    [9, 57],
    [5, 60],
    [10, 65],
    [20, 70],
    [30, 70],
    [40, 67],
    [50, 68],
    [60, 68],
    [58, 55],
    [45, 48],
    [39, 46],
    [31, 46],
    [28, 41],
    [24, 38],
    [22, 37],
    [19, 41],
    [16, 40],
    [18, 40],
    [15, 38],
    [12, 42],
    [9, 44],
    [5, 43],
    [2, 41],
    [-5, 36],
  ],
  // Africa
  [
    [-6, 36],
    [10, 37],
    [12, 33],
    [24, 32],
    [32, 31],
    [35, 26],
    [40, 16],
    [43, 12],
    [51, 12],
    [49, 4],
    [41, -2],
    [40, -11],
    [35, -20],
    [33, -26],
    [28, -33],
    [20, -35],
    [17, -30],
    [14, -22],
    [12, -12],
    [9, -1],
    [8, 4],
    [2, 6],
    [-8, 5],
    [-14, 10],
    [-17, 15],
    [-16, 22],
    [-11, 28],
  ],
  // Madagascar
  [
    [44, -25],
    [47, -25],
    [50, -16],
    [49, -12],
    [45, -16],
    [43, -22],
  ],
  // Asia (Arabia, India, SE Asia, East Asia, Siberia)
  [
    [27, 41],
    [36, 37],
    [35, 31],
    [39, 22],
    [44, 13],
    [53, 16],
    [60, 22],
    [56, 26],
    [50, 29],
    [57, 26],
    [67, 25],
    [72, 20],
    [77, 8],
    [82, 16],
    [88, 22],
    [92, 21],
    [97, 16],
    [100, 13],
    [103, 2],
    [104, 10],
    [109, 13],
    [108, 20],
    [114, 22],
    [121, 25],
    [122, 31],
    [119, 36],
    [124, 39],
    [127, 35],
    [129, 38],
    [135, 44],
    [141, 52],
    [156, 51],
    [162, 59],
    [176, 65],
    [170, 69],
    [140, 72],
    [105, 76],
    [80, 73],
    [62, 69],
    [56, 56],
    [45, 48],
    [40, 43],
    [34, 41],
  ],
  // Japan
  [
    [130, 32],
    [135, 34],
    [140, 36],
    [142, 42],
    [145, 44],
    [141, 45],
    [138, 39],
    [132, 35],
  ],
  // Sumatra & Java
  [
    [95, 5],
    [105, -3],
    [114, -8],
    [106, -7],
    [99, 0],
  ],
  // Borneo
  [
    [109, 1],
    [117, 6],
    [118, 0],
    [115, -3],
    [110, -2],
  ],
  // New Guinea
  [
    [131, -2],
    [141, -3],
    [150, -10],
    [143, -8],
    [134, -4],
  ],
  // Australia
  [
    [114, -22],
    [122, -17],
    [131, -12],
    [136, -12],
    [142, -11],
    [146, -18],
    [153, -27],
    [150, -37],
    [140, -38],
    [134, -33],
    [124, -34],
    [115, -34],
    [113, -26],
  ],
  // New Zealand
  [
    [167, -46],
    [172, -43],
    [178, -37],
    [174, -35],
    [173, -41],
    [168, -45],
  ],
  // Antarctica subtle polar rim
  [
    [-180, -64],
    [-120, -64],
    [-62, -63],
    [-55, -64],
    [0, -65],
    [70, -65],
    [140, -65],
    [180, -64],
    [180, -68],
    [-180, -68],
  ],
];

const LAT_MAX = 83;
const LAT_MIN = -67;

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatAoiCoordPair(lat: number, lng: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lngDir = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${latDir}, ${Math.abs(lng).toFixed(2)}°${lngDir}`;
}

export function buildWorldLocatorSvg({
  x,
  y,
  w,
  h,
  aoiBounds,
  palette,
  clipId = 'worldLocatorClip',
}: WorldLocatorParams): string {
  const projectLng = (lng: number): number => {
    const clamped = Math.max(-180, Math.min(180, lng));
    return x + ((clamped + 180) / 360) * w;
  };
  const projectLat = (lat: number): number => {
    const clamped = Math.max(LAT_MIN, Math.min(LAT_MAX, lat));
    return y + ((LAT_MAX - clamped) / (LAT_MAX - LAT_MIN)) * h;
  };

  const parts: string[] = [];
  parts.push(
    `<defs><clipPath id="${escapeXml(clipId)}"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="2" /></clipPath></defs>`
  );

  // Ocean backdrop
  parts.push(
    `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${palette.oceanBg}" />`
  );

  parts.push(`<g clip-path="url(#${escapeXml(clipId)})">`);

  // Subtle global graticule (Equator, Prime Meridian, 30°/60° lines)
  for (const latLine of [-30, 0, 30, 60]) {
    const ly = projectLat(latLine);
    const isEquator = latLine === 0;
    parts.push(
      `<line x1="${x.toFixed(1)}" y1="${ly.toFixed(1)}" x2="${(x + w).toFixed(1)}" y2="${ly.toFixed(1)}" stroke="${palette.graticuleStroke}" stroke-width="${isEquator ? 0.75 : 0.45}" stroke-dasharray="${isEquator ? '3 2' : '1.5 2.5'}" />`
    );
  }
  for (const lngLine of [-120, -60, 0, 60, 120]) {
    const lx = projectLng(lngLine);
    const isPrime = lngLine === 0;
    parts.push(
      `<line x1="${lx.toFixed(1)}" y1="${y.toFixed(1)}" x2="${lx.toFixed(1)}" y2="${(y + h).toFixed(1)}" stroke="${palette.graticuleStroke}" stroke-width="${isPrime ? 0.75 : 0.45}" stroke-dasharray="${isPrime ? '3 2' : '1.5 2.5'}" />`
    );
  }

  // Continent / island landmasses
  for (const poly of WORLD_LANDMASS_POLYGONS) {
    const ptsAttr = poly
      .map(([lng, lat]) => `${projectLng(lng).toFixed(1)},${projectLat(lat).toFixed(1)}`)
      .join(' ');
    parts.push(
      `<polygon points="${ptsAttr}" fill="${palette.landFill}" stroke="${palette.landStroke}" stroke-width="0.55" stroke-linejoin="round" />`
    );
  }

  // Area of Interest (AOI) bounds + crosshair locator
  const aoiLeft = projectLng(aoiBounds.west);
  const aoiRight = projectLng(aoiBounds.east);
  const aoiTop = projectLat(aoiBounds.north);
  const aoiBottom = projectLat(aoiBounds.south);
  const cx = (aoiLeft + aoiRight) / 2;
  const cy = (aoiTop + aoiBottom) / 2;

  const rawW = Math.max(0, aoiRight - aoiLeft);
  const rawH = Math.max(0, aoiBottom - aoiTop);
  const boxW = Math.max(9, rawW);
  const boxH = Math.max(7, rawH);
  const boxX = Math.max(x + 1, Math.min(x + w - boxW - 1, cx - boxW / 2));
  const boxY = Math.max(y + 1, Math.min(y + h - boxH - 1, cy - boxH / 2));

  // Crosshair rays from edges to AOI
  parts.push(
    `<line x1="${x.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${(x + w).toFixed(1)}" y2="${cy.toFixed(1)}" stroke="${palette.aoiColor}" stroke-width="0.65" stroke-opacity="0.45" stroke-dasharray="2.5 2" />`
  );
  parts.push(
    `<line x1="${cx.toFixed(1)}" y1="${y.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${(y + h).toFixed(1)}" stroke="${palette.aoiColor}" stroke-width="0.65" stroke-opacity="0.45" stroke-dasharray="2.5 2" />`
  );

  // AOI Extent Rectangle
  parts.push(
    `<rect x="${boxX.toFixed(1)}" y="${boxY.toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH.toFixed(1)}" rx="1" fill="${palette.aoiColor}" fill-opacity="0.22" stroke="${palette.aoiColor}" stroke-width="1.35" />`
  );

  // Center AOI Pin Beacon
  parts.push(
    `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="2.6" fill="${palette.aoiColor}" stroke="#FFFFFF" stroke-width="0.9" />`
  );

  // Crisp caption inside top-left of locator
  const centerLat = (aoiBounds.north + aoiBounds.south) / 2;
  const centerLng = (aoiBounds.east + aoiBounds.west) / 2;
  const coordText = `AOI: ${formatAoiCoordPair(centerLat, centerLng)}`;
  const badgeW = Math.min(w - 8, Math.max(76, coordText.length * 4.5 + 10));
  const badgeOnBottom = cy < y + h * 0.35;
  const badgeY = badgeOnBottom ? y + h - 14 : y + 3;

  parts.push(
    `<rect x="${(x + 3).toFixed(1)}" y="${badgeY.toFixed(1)}" width="${badgeW.toFixed(1)}" height="11" rx="1.5" fill="${palette.badgeBg}" fill-opacity="0.88" stroke="${palette.frameBorder}" stroke-width="0.5" />`
  );
  parts.push(
    `<text x="${(x + 7).toFixed(1)}" y="${(badgeY + 8).toFixed(1)}" font-family="ui-monospace, monospace" font-size="6.8" font-weight="600" fill="${palette.textPrimary}">${escapeXml(coordText)}</text>`
  );

  parts.push(`</g>`);

  // Outer neatline frame
  parts.push(
    `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="none" stroke="${palette.frameBorder}" stroke-width="0.9" />`
  );

  return parts.join('\n');
}
