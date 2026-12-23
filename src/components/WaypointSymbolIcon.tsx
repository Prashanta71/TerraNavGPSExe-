import React from 'react';
import type { WaypointSymbol } from '../types/gis';

export function getWaypointSymbolSvgMarkup(symbol: WaypointSymbol, size = 14): string {
  const common = `width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"`;
  switch (symbol) {
    case 'survey_point':
      return `<svg ${common}><polygon points="12 3 21 19 3 19"/><line x1="12" y1="1" x2="12" y2="3"/><circle cx="12" cy="14" r="1.8" fill="currentColor"/></svg>`;
    case 'school':
      return `<svg ${common}><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c0 2 2.7 3 6 3s6-1 6-3v-5"/><circle cx="22" cy="17" r="1" fill="currentColor"/></svg>`;
    case 'river':
      return `<svg ${common}><path d="M2 7c2.2-2 4.3-2 6.5 0s4.3 2 6.5 0 4.3-2 6.5 0"/><path d="M2 12.5c2.2-2 4.3-2 6.5 0s4.3 2 6.5 0 4.3-2 6.5 0"/><path d="M2 18c2.2-2 4.3-2 6.5 0s4.3 2 6.5 0 4.3-2 6.5 0"/></svg>`;
    case 'mountain':
      return `<svg ${common}><path d="m8 4 4.2 8.2 4.3-4.7L22 20H2L8 4z"/><path d="m6.4 10 2.1 1.5L10.3 10"/></svg>`;
    case 'bridge':
      return `<svg ${common}><path d="M2 15h20"/><path d="M4 15v-2.5a8 8 0 0 1 16 0V15"/><path d="M7 15v5M17 15v5M2 11h20"/></svg>`;
    case 'village':
      return `<svg ${common}><path d="M3 20v-7l4.5-3.8L12 13v7z"/><path d="M12 20v-9l4.5-3.5L21 11v9z"/><path d="M6.5 20v-3.5h2V20M15.5 20v-3.5h2V20"/></svg>`;
    case 'observation_point':
      return `<svg ${common}><path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>`;
    case 'sampling_point':
      return `<svg ${common}><path d="M9.5 2v6.2L4.7 16.8A2.2 2.2 0 0 0 6.6 20h10.8a2.2 2.2 0 0 0 1.9-3.2L14.5 8.2V2"/><path d="M8 2h8"/><path d="M6.5 15h11"/></svg>`;
  }
}

export const WaypointSymbolIcon: React.FC<{
  symbol: WaypointSymbol;
  className?: string;
}> = ({ symbol, className = 'w-4 h-4' }) => {
  return (
    <span
      className={`inline-flex items-center justify-center ${className}`}
      dangerouslySetInnerHTML={{ __html: getWaypointSymbolSvgMarkup(symbol, 16) }}
    />
  );
};
