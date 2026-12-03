import { GeocodeResult } from '../types/healthsync';
import { isValidCoordinates } from '../utils/geo';

export type LocationErrorCode =
  | 'UNSUPPORTED'
  | 'PERMISSION_DENIED'
  | 'POSITION_UNAVAILABLE'
  | 'TIMEOUT'
  | 'INVALID_QUERY'
  | 'NOT_FOUND'
  | 'NETWORK_ERROR';

export class LocationLookupError extends Error {
  public readonly code: LocationErrorCode;

  constructor(code: LocationErrorCode, message: string) {
    super(message);
    this.name = 'LocationLookupError';
    this.code = code;
  }
}

// Session-only in-memory cache for explicit manual searches (never persisted to storage or Firestore)
const manualSearchMemoryCache = new Map<string, GeocodeResult>();
const MAX_CLIENT_CACHE_ENTRIES = 50;

export function clearManualGeocodeCache(): void {
  manualSearchMemoryCache.clear();
}

export function requestBrowserCurrentLocation(): Promise<GeocodeResult> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(
        new LocationLookupError(
          'UNSUPPORTED',
          'Geolocation is not supported by your browser. Please search by city, area, or PIN code instead.'
        )
      );
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const coords = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        if (!isValidCoordinates(coords)) {
          reject(
            new LocationLookupError(
              'POSITION_UNAVAILABLE',
              'Your browser returned invalid location coordinates. Please try manual search instead.'
            )
          );
          return;
        }
        resolve({
          latitude: coords.latitude,
          longitude: coords.longitude,
          displayName: `Your Current Location (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)})`,
        });
      },
      (geoError) => {
        if (geoError.code === geoError.PERMISSION_DENIED) {
          reject(
            new LocationLookupError(
              'PERMISSION_DENIED',
              'Location permission was denied. You can still search by entering a city, area, or PIN code below.'
            )
          );
          return;
        }
        if (geoError.code === geoError.TIMEOUT) {
          reject(
            new LocationLookupError(
              'TIMEOUT',
              'Location request timed out. Please try again or enter a city, area, or PIN code.'
            )
          );
          return;
        }
        reject(
          new LocationLookupError(
            'POSITION_UNAVAILABLE',
            'Your current location is unavailable right now. Please search manually by city, area, or PIN code.'
          )
        );
      },
      {
        enableHighAccuracy: false,
        timeout: 10_000,
        maximumAge: 60_000,
      }
    );
  });
}

export async function searchManualLocation(rawQuery: string): Promise<GeocodeResult> {
  const trimmed = rawQuery.trim();
  if (trimmed.length < 2 || trimmed.length > 120) {
    throw new LocationLookupError(
      'INVALID_QUERY',
      'Please enter a city, area, or PIN code (2 to 120 characters).'
    );
  }

  const cacheKey = trimmed.toLowerCase();
  const cachedHit = manualSearchMemoryCache.get(cacheKey);
  if (cachedHit) {
    return { ...cachedHit, cached: true };
  }

  let response: Response;
  try {
    response = await fetch(`/api/geocode?q=${encodeURIComponent(trimmed)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new LocationLookupError(
      'NETWORK_ERROR',
      'Unable to reach the location lookup service. Please check your connection and try again.'
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new LocationLookupError(
      'NETWORK_ERROR',
      'Received an invalid response from the location lookup service.'
    );
  }

  if (!response.ok) {
    const errMsg =
      payload && typeof payload === 'object' && typeof (payload as { error?: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : 'Unable to resolve the entered location.';
    throw new LocationLookupError(
      response.status === 404 ? 'NOT_FOUND' : response.status === 400 ? 'INVALID_QUERY' : 'NETWORK_ERROR',
      errMsg
    );
  }

  if (!payload || typeof payload !== 'object') {
    throw new LocationLookupError('NETWORK_ERROR', 'Malformed location response.');
  }

  const data = payload as {
    latitude?: unknown;
    longitude?: unknown;
    displayName?: unknown;
    cached?: unknown;
  };

  if (
    typeof data.latitude !== 'number' ||
    typeof data.longitude !== 'number' ||
    !isValidCoordinates({ latitude: data.latitude, longitude: data.longitude }) ||
    typeof data.displayName !== 'string' ||
    data.displayName.trim().length === 0
  ) {
    throw new LocationLookupError(
      'NETWORK_ERROR',
      'Location lookup service returned invalid coordinate data.'
    );
  }

  const result: GeocodeResult = {
    latitude: data.latitude,
    longitude: data.longitude,
    displayName: data.displayName.trim(),
    cached: Boolean(data.cached),
  };

  if (manualSearchMemoryCache.size >= MAX_CLIENT_CACHE_ENTRIES) {
    const firstKey = manualSearchMemoryCache.keys().next().value;
    if (firstKey !== undefined) {
      manualSearchMemoryCache.delete(firstKey);
    }
  }
  manualSearchMemoryCache.set(cacheKey, result);

  return result;
}
