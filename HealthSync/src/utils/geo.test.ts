import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_SEARCH_HUBS, FICTIONAL_CLINICS } from '../data/clinics';
import { FICTIONAL_DOCTORS } from '../data/doctors';
import {
  clearManualGeocodeCache,
  LocationLookupError,
  requestBrowserCurrentLocation,
  searchManualLocation,
} from '../services/locationService';
import {
  buildGoogleMapsDirectionsUrl,
  calculateHaversineDistanceKm,
  filterAndSortNearbyClinics,
  formatDistanceKm,
  isValidCoordinates,
  toLeafletLatLng,
} from './geo';
import {
  isValidTileUrlTemplate,
  OFFICIAL_OSM_ATTRIBUTION,
  OFFICIAL_OSM_TILE_URL,
  resolveMapTileConfig,
} from './mapConfig';

describe('Geo Utilities, Filtering & Location Handling', () => {
  describe('Haversine Distance & Coordinates', () => {
    it('validates coordinates bounds strictly', () => {
      expect(isValidCoordinates({ latitude: 12.9716, longitude: 77.5946 })).toBe(true);
      expect(isValidCoordinates({ latitude: 91, longitude: 77 })).toBe(false);
      expect(isValidCoordinates({ latitude: 12, longitude: -181 })).toBe(false);
      expect(isValidCoordinates({ latitude: Number.NaN, longitude: 77 })).toBe(false);
      expect(isValidCoordinates(null)).toBe(false);
    });

    it('calculates straight-line Haversine distance accurately', () => {
      const origin = { latitude: 12.9716, longitude: 77.5946 };
      expect(calculateHaversineDistanceKm(origin, origin)).toBe(0);

      // Bengaluru center to Whitefield (~16.8 km)
      const whitefield = { latitude: 12.9698, longitude: 77.7499 };
      const distKm = calculateHaversineDistanceKm(origin, whitefield);
      expect(distKm).toBeGreaterThan(15);
      expect(distKm).toBeLessThan(19);

      expect(formatDistanceKm(0.05)).toBe('< 0.1 km');
      expect(formatDistanceKm(distKm)).toBe(`${distKm.toFixed(1)} km`);
    });

    it('builds safe Google Maps directions links', () => {
      const url = buildGoogleMapsDirectionsUrl(12.9756, 77.6066);
      expect(url).toBe('https://www.google.com/maps/dir/?api=1&destination=12.975600%2C77.606600');
      expect(buildGoogleMapsDirectionsUrl(200, 0)).toBe('https://www.google.com/maps');
    });
  });

  describe('Clinic Filtering & Nearest-First Sorting', () => {
    const centralOrigin = { latitude: 12.9716, longitude: 77.5946 };

    it('sorts results nearest-first and respects radius limits (2, 5, 10, 25 km)', () => {
      const within2 = filterAndSortNearbyClinics({
        clinics: FICTIONAL_CLINICS,
        doctors: FICTIONAL_DOCTORS,
        searchCoordinates: centralOrigin,
        specialization: 'All',
        maxDistanceKm: 2,
        onlineBookingOnly: false,
      });
      expect(within2.map((r) => r.clinic.clinicId)).toEqual(['clinic-central-mg']);
      // Multi-doctor clinic returns both Cardiology and General Medicine doctors
      expect(within2[0].doctors.length).toBe(2);

      const within5 = filterAndSortNearbyClinics({
        clinics: FICTIONAL_CLINICS,
        doctors: FICTIONAL_DOCTORS,
        searchCoordinates: centralOrigin,
        specialization: 'All',
        maxDistanceKm: 5,
        onlineBookingOnly: false,
      });
      expect(within5.length).toBe(3);

      const within25 = filterAndSortNearbyClinics({
        clinics: FICTIONAL_CLINICS,
        doctors: FICTIONAL_DOCTORS,
        searchCoordinates: centralOrigin,
        specialization: 'All',
        maxDistanceKm: 25,
        onlineBookingOnly: false,
      });
      expect(within25.length).toBe(5);
      for (let i = 1; i < within25.length; i += 1) {
        expect(within25[i - 1].distanceKm).toBeLessThanOrEqual(within25[i].distanceKm);
      }
    });

    it('filters by specialization and online booking availability', () => {
      const cardioOnly = filterAndSortNearbyClinics({
        clinics: FICTIONAL_CLINICS,
        doctors: FICTIONAL_DOCTORS,
        searchCoordinates: centralOrigin,
        specialization: 'Cardiology',
        maxDistanceKm: 25,
        onlineBookingOnly: true,
      });
      expect(cardioOnly.length).toBe(1);
      expect(cardioOnly[0].doctors.map((d) => d.id)).toEqual(['dr-vikram-sharma']);

      const onlineOnly = filterAndSortNearbyClinics({
        clinics: FICTIONAL_CLINICS,
        doctors: FICTIONAL_DOCTORS,
        searchCoordinates: centralOrigin,
        specialization: 'All',
        maxDistanceKm: 25,
        onlineBookingOnly: true,
      });
      expect(onlineOnly.every((item) => item.clinic.onlineBookingEnabled)).toBe(true);
      expect(onlineOnly.length).toBe(4);
    });

    it('supports multi-city discovery across Hyderabad, Vadodara, Mumbai, and Delhi without returning Bengaluru clinics', () => {
      expect(FICTIONAL_DOCTORS.length).toBe(5);

      const citySearchCases = [
        {
          city: 'Hyderabad',
          origin: { latitude: 17.4486, longitude: 78.3908 }, // Madhapur, Hyderabad
          expectedClosest: 'clinic-hyd-madhapur',
          expectedCount25Km: 4,
        },
        {
          city: 'Vadodara',
          origin: { latitude: 22.3106, longitude: 73.1714 }, // Alkapuri, Vadodara
          expectedClosest: 'clinic-vad-alkapuri',
          expectedCount25Km: 4,
        },
        {
          city: 'Mumbai',
          origin: { latitude: 19.1364, longitude: 72.8296 }, // Andheri West, Mumbai
          expectedClosest: 'clinic-mum-andheri',
          expectedCount25Km: 4,
        },
        {
          city: 'Delhi',
          origin: { latitude: 28.6315, longitude: 77.2167 }, // Connaught Place, Delhi
          expectedClosest: 'clinic-del-cp',
          expectedCount25Km: 4,
        },
      ];

      for (const testCase of citySearchCases) {
        const res = filterAndSortNearbyClinics({
          clinics: FICTIONAL_CLINICS,
          doctors: FICTIONAL_DOCTORS,
          searchCoordinates: testCase.origin,
          specialization: 'All',
          maxDistanceKm: 25,
          onlineBookingOnly: false,
        });

        expect(res.length).toBe(testCase.expectedCount25Km);
        expect(res[0].clinic.clinicId).toBe(testCase.expectedClosest);
        expect(res.every((item) => item.clinic.city === testCase.city)).toBe(true);
        expect(res.every((item) => item.clinic.demoLabel === 'Fictional Demo Profile')).toBe(true);
        expect(res.every((item) => item.clinic.contactVerified === false && !item.clinic.phoneNumber)).toBe(true);

        for (let i = 1; i < res.length; i += 1) {
          expect(res[i - 1].distanceKm).toBeLessThanOrEqual(res[i].distanceKm);
        }

        const orthoOnly = filterAndSortNearbyClinics({
          clinics: FICTIONAL_CLINICS,
          doctors: FICTIONAL_DOCTORS,
          searchCoordinates: testCase.origin,
          specialization: 'Orthopedics',
          maxDistanceKm: 25,
          onlineBookingOnly: true,
        });
        expect(orthoOnly.length).toBe(1);
        expect(orthoOnly[0].doctors.map((d) => d.id)).toEqual(['dr-samuel-chen']);
      }
    });

    it('returns empty list when no demo clinics exist near the searched coordinates (no fallback to Bengaluru)', () => {
      const jaipurOrigin = { latitude: 26.9124, longitude: 75.7873 };
      const emptyRes = filterAndSortNearbyClinics({
        clinics: FICTIONAL_CLINICS,
        doctors: FICTIONAL_DOCTORS,
        searchCoordinates: jaipurOrigin,
        specialization: 'All',
        maxDistanceKm: 25,
        onlineBookingOnly: false,
      });
      expect(emptyRes).toEqual([]);
    });
  });

  describe('Browser Geolocation & Manual Search Error Handling', () => {
    const originalNavigator = globalThis.navigator;
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      clearManualGeocodeCache();
    });

    afterEach(() => {
      Object.defineProperty(globalThis, 'navigator', {
        value: originalNavigator,
        configurable: true,
      });
      globalThis.fetch = originalFetch;
      vi.restoreAllMocks();
    });

    it('handles GPS granted, denied, unavailable, timeout, and unsupported states cleanly', async () => {
      // Unsupported
      Object.defineProperty(globalThis, 'navigator', {
        value: {},
        configurable: true,
      });
      await expect(requestBrowserCurrentLocation()).rejects.toMatchObject({
        code: 'UNSUPPORTED',
      });

      // Permission denied
      Object.defineProperty(globalThis, 'navigator', {
        value: {
          geolocation: {
            getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) => {
              err({
                code: 1,
                PERMISSION_DENIED: 1,
                POSITION_UNAVAILABLE: 2,
                TIMEOUT: 3,
                message: 'User denied',
              } as GeolocationPositionError);
            },
          },
        },
        configurable: true,
      });
      await expect(requestBrowserCurrentLocation()).rejects.toMatchObject({
        code: 'PERMISSION_DENIED',
      });

      // Position unavailable
      Object.defineProperty(globalThis, 'navigator', {
        value: {
          geolocation: {
            getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) => {
              err({
                code: 2,
                PERMISSION_DENIED: 1,
                POSITION_UNAVAILABLE: 2,
                TIMEOUT: 3,
                message: 'Unavailable',
              } as GeolocationPositionError);
            },
          },
        },
        configurable: true,
      });
      await expect(requestBrowserCurrentLocation()).rejects.toMatchObject({
        code: 'POSITION_UNAVAILABLE',
      });

      // Timeout
      Object.defineProperty(globalThis, 'navigator', {
        value: {
          geolocation: {
            getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) => {
              err({
                code: 3,
                PERMISSION_DENIED: 1,
                POSITION_UNAVAILABLE: 2,
                TIMEOUT: 3,
                message: 'Timeout',
              } as GeolocationPositionError);
            },
          },
        },
        configurable: true,
      });
      await expect(requestBrowserCurrentLocation()).rejects.toMatchObject({
        code: 'TIMEOUT',
      });

      // Granted
      Object.defineProperty(globalThis, 'navigator', {
        value: {
          geolocation: {
            getCurrentPosition: (ok: PositionCallback) => {
              ok({
                coords: { latitude: 12.9716, longitude: 77.5946 },
              } as GeolocationPosition);
            },
          },
        },
        configurable: true,
      });
      const granted = await requestBrowserCurrentLocation();
      expect(granted.latitude).toBe(12.9716);
      expect(granted.longitude).toBe(77.5946);
    });

    it('validates manual search, caches successful lookups, and fails without inventing coordinates', async () => {
      await expect(searchManualLocation('   ')).rejects.toBeInstanceOf(LocationLookupError);

      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const urlStr = String(input);
        if (urlStr.includes('UnknownXYZ')) {
          return new Response(JSON.stringify({ error: 'No matching city found.' }), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            latitude: 12.9716,
            longitude: 77.5946,
            displayName: 'Bengaluru, Karnataka, India',
            cached: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });
      globalThis.fetch = fetchMock as typeof fetch;

      const first = await searchManualLocation('Bengaluru');
      expect(first.latitude).toBe(12.9716);
      expect(first.displayName).toBe('Bengaluru, Karnataka, India');
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Second identical query uses session memory cache
      const second = await searchManualLocation('bengaluru');
      expect(second.cached).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Unknown query rejects with NOT_FOUND
      await expect(searchManualLocation('UnknownXYZ')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });
  });

  describe('Map Tile Provider Configuration', () => {
    it('defaults to the official standard OpenStreetMap tile URL and attribution', () => {
      const config = resolveMapTileConfig();
      expect(config.tileUrl).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
      expect(config.tileUrl).toBe(OFFICIAL_OSM_TILE_URL);
      expect(config.tileAttribution).toBe(OFFICIAL_OSM_ATTRIBUTION);
    });

    it('accepts valid HTTPS tile templates and rejects unsafe or malformed tile URLs', () => {
      expect(isValidTileUrlTemplate('https://tile.openstreetmap.org/{z}/{x}/{y}.png')).toBe(true);
      expect(isValidTileUrlTemplate('javascript:alert(1)//{z}/{x}/{y}')).toBe(false);
      expect(isValidTileUrlTemplate('https://example.com/missing-coords.png')).toBe(false);

      const custom = resolveMapTileConfig({
        tileUrl: 'https://tiles.example.org/styles/light/{z}/{x}/{y}.png',
        tileAttribution: '&copy; OpenStreetMap contributors',
      });
      expect(custom.tileUrl).toBe('https://tiles.example.org/styles/light/{z}/{x}/{y}.png');
      expect(custom.tileAttribution).toBe('&copy; OpenStreetMap contributors');

      const sanitizedFallback = resolveMapTileConfig({
        tileUrl: 'javascript:alert(1)//{z}/{x}/{y}',
        tileAttribution: '<script>alert(1)</script>',
      });
      expect(sanitizedFallback.tileUrl).toBe(OFFICIAL_OSM_TILE_URL);
      expect(sanitizedFallback.tileAttribution).toBe(OFFICIAL_OSM_ATTRIBUTION);
    });
  });

  describe('Regression Tests: Multi-City Map Coordinates & Sequential Manual Search', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      clearManualGeocodeCache();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
      vi.restoreAllMocks();
    });

    it('always maps all 5 demo cities and clinics to Leaflet [latitude, longitude] within India', () => {
      const expectedHubCities = new Set(['Bengaluru', 'Hyderabad', 'Vadodara', 'Mumbai', 'Delhi']);
      expect(new Set(DEMO_SEARCH_HUBS.map((h) => h.city))).toEqual(expectedHubCities);

      for (const hub of DEMO_SEARCH_HUBS) {
        const [lat, lon] = toLeafletLatLng({ latitude: hub.latitude, longitude: hub.longitude });
        expect(lat).toBe(hub.latitude);
        expect(lon).toBe(hub.longitude);
        // India geographic bounds check prevents [lon, lat] swaps (which fall into 68-90°N)
        expect(lat).toBeGreaterThanOrEqual(8);
        expect(lat).toBeLessThanOrEqual(35);
        expect(lon).toBeGreaterThanOrEqual(68);
        expect(lon).toBeLessThanOrEqual(90);

        // Slippy tile sanity check at z=11 for OSM tile server
        const n = 2 ** 11;
        const tileX = Math.floor(((lon + 180) / 360) * n);
        const latRad = (lat * Math.PI) / 180;
        const tileY = Math.floor(
          ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
        );
        expect(tileX).toBeGreaterThanOrEqual(1430);
        expect(tileX).toBeLessThanOrEqual(1500);
        expect(tileY).toBeGreaterThanOrEqual(850);
        expect(tileY).toBeLessThanOrEqual(970);
      }

      for (const clinic of FICTIONAL_CLINICS) {
        const [lat, lon] = toLeafletLatLng({
          latitude: clinic.latitude,
          longitude: clinic.longitude,
        });
        expect(lat).toBe(clinic.latitude);
        expect(lon).toBe(clinic.longitude);
        expect(lat).toBeGreaterThanOrEqual(8);
        expect(lat).toBeLessThanOrEqual(35);
        expect(lon).toBeGreaterThanOrEqual(68);
        expect(lon).toBeLessThanOrEqual(90);
      }
    });

    it('updates coordinates accurately on consecutive manual searches across Hyderabad, Vadodara, Mumbai, Delhi, and Bengaluru', async () => {
      const mockByCity: Record<string, { lat: number; lon: number; label: string; expectedClinic: string }> = {
        'Madhapur, Hyderabad': {
          lat: 17.4486,
          lon: 78.3908,
          label: 'Madhapur, Hyderabad, Telangana, India',
          expectedClinic: 'clinic-hyd-madhapur',
        },
        'Alkapuri, Vadodara': {
          lat: 22.3106,
          lon: 73.1714,
          label: 'Alkapuri, Vadodara, Gujarat, India',
          expectedClinic: 'clinic-vad-alkapuri',
        },
        'Andheri West, Mumbai': {
          lat: 19.1364,
          lon: 72.8296,
          label: 'Andheri West, Mumbai, Maharashtra, India',
          expectedClinic: 'clinic-mum-andheri',
        },
        'Connaught Place, Delhi': {
          lat: 28.6315,
          lon: 77.2167,
          label: 'Connaught Place, New Delhi, Delhi, India',
          expectedClinic: 'clinic-del-cp',
        },
        'MG Road, Bengaluru': {
          lat: 12.9756,
          lon: 77.6066,
          label: 'MG Road, Bengaluru, Karnataka, India',
          expectedClinic: 'clinic-central-mg',
        },
      };

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const parsedUrl = new URL(String(input), 'http://127.0.0.1');
        const q = parsedUrl.searchParams.get('q') ?? '';
        const match = mockByCity[q];
        return new Response(
          JSON.stringify({
            latitude: match.lat,
            longitude: match.lon,
            displayName: match.label,
            cached: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      for (const [query, expected] of Object.entries(mockByCity)) {
        const res = await searchManualLocation(query);
        const [leafletLat, leafletLon] = toLeafletLatLng(res);
        expect(leafletLat).toBeCloseTo(expected.lat, 4);
        expect(leafletLon).toBeCloseTo(expected.lon, 4);

        const clinics = filterAndSortNearbyClinics({
          clinics: FICTIONAL_CLINICS,
          doctors: FICTIONAL_DOCTORS,
          searchCoordinates: { latitude: leafletLat, longitude: leafletLon },
          specialization: 'All',
          maxDistanceKm: 25,
          onlineBookingOnly: false,
        });
        expect(clinics.length).toBeGreaterThan(0);
        expect(clinics[0].clinic.clinicId).toBe(expected.expectedClinic);
      }
    });
  });
});
