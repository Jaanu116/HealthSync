export interface MapTileConfig {
  tileUrl: string;
  tileAttribution: string;
}

export const OFFICIAL_OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OFFICIAL_OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export function isValidTileUrlTemplate(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 300 || /\s/.test(trimmed)) {
    return false;
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    return false;
  }
  return trimmed.includes('{z}') && trimmed.includes('{x}') && trimmed.includes('{y}');
}

export function sanitizeTileAttribution(value: unknown): string {
  if (typeof value !== 'string') {
    return OFFICIAL_OSM_ATTRIBUTION;
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 300) {
    return OFFICIAL_OSM_ATTRIBUTION;
  }
  if (/<\s*script|on[a-z]+\s*=|javascript:|data:/i.test(trimmed)) {
    return OFFICIAL_OSM_ATTRIBUTION;
  }
  return trimmed;
}

export function resolveMapTileConfig(overrides?: {
  tileUrl?: unknown;
  tileAttribution?: unknown;
}): MapTileConfig {
  const tileUrl = isValidTileUrlTemplate(overrides?.tileUrl)
    ? overrides.tileUrl.trim()
    : OFFICIAL_OSM_TILE_URL;

  const tileAttribution = sanitizeTileAttribution(overrides?.tileAttribution);

  return {
    tileUrl,
    tileAttribution,
  };
}
