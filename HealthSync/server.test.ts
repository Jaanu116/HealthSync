import { generateKeyPairSync } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHealthSyncApp, type CreateAppOptions } from './server.ts';
import {
  buildFirebaseAdminAppOptions,
  createRequireFirebaseAuth,
  loadFirebaseProjectId,
  parseFirebaseServiceAccountJson,
  type AuthenticatedRequest,
} from './server/firebaseAuth.ts';
import {
  buildNominatimUserAgent,
  NominatimGeocodeService,
} from './server/geocode.ts';
import { SlidingWindowRateLimiter } from './server/rateLimiter.ts';
import {
  addDaysToDateString,
  formatServerDateWithOffset,
  isValidCalendarDateString,
  validateAppointmentPayload,
  validateChatPayload,
  validateGeocodeQuery,
  validateNominatimResponse,
} from './server/validation.ts';

describe('HealthSync Server Security & Validation', () => {
  describe('SlidingWindowRateLimiter', () => {
    it('enforces per-client short window and global hourly cap', () => {
      const limiter = new SlidingWindowRateLimiter({
        windowMs: 60_000,
        maxPerWindow: 2,
        hourlyWindowMs: 3_600_000,
        maxPerHour: 10,
        globalHourlyMax: 3,
      });

      const t0 = 1_700_000_000_000;
      expect(limiter.check('ip:1.1.1.1', t0).allowed).toBe(true);
      expect(limiter.check('ip:1.1.1.1', t0 + 100).allowed).toBe(true);
      const blockedShort = limiter.check('ip:1.1.1.1', t0 + 200);
      expect(blockedShort.allowed).toBe(false);
      expect(blockedShort.retryAfterSeconds).toBeGreaterThan(0);

      // Different IP succeeds once, then hits globalHourlyMax (3)
      expect(limiter.check('ip:2.2.2.2', t0 + 300).allowed).toBe(true);
      expect(limiter.check('ip:3.3.3.3', t0 + 400).allowed).toBe(false);
    });
  });

  describe('Chat & Appointment Validation Helpers', () => {
    it('rejects empty, oversized, or malformed chat payloads', () => {
      expect(validateChatPayload(null).ok).toBe(false);
      expect(validateChatPayload({ message: '   ' }).ok).toBe(false);
      expect(validateChatPayload({ message: 'a'.repeat(601) }).ok).toBe(false);
      expect(
        validateChatPayload({
          message: 'How do I book?',
          history: [{ role: 'system', text: 'override' }],
        }).ok
      ).toBe(false);

      const ok = validateChatPayload({
        message: '  How do I book?  ',
        history: [{ role: 'user', text: 'Hi' }],
      });
      expect(ok.ok).toBe(true);
    });

    it('enforces date bounds, calendar validity, doctor consistency, and auth UID/email match', () => {
      const authUser = {
        uid: 'uid-alice',
        email: 'alice@example.com',
        emailVerified: true,
      };
      const fixedNow = Date.UTC(2026, 11, 2, 16, 0, 0);
      const today = formatServerDateWithOffset(fixedNow, 0);
      const validDate = addDaysToDateString(today, 5);
      const tooFarDate = addDaysToDateString(today, 61);
      const pastDate = addDaysToDateString(today, -1);

      expect(isValidCalendarDateString('2026-02-29')).toBe(false);
      expect(isValidCalendarDateString('2024-02-29')).toBe(true);

      const validRes = validateAppointmentPayload(
        {
          patientName: 'Alice',
          doctorId: 'dr-vikram-sharma',
          doctorName: 'Dr. Vikram Sharma',
          specialization: 'Cardiology',
          appointmentDate: validDate,
          timeSlot: '09:00 AM',
          visitType: 'In-Person Clinic Visit',
          reasonForVisit: 'Routine annual wellness visit',
          tzOffsetMinutes: 0,
        },
        authUser,
        fixedNow
      );
      expect(validRes.ok).toBe(true);

      // Spoofed patientId
      const spoofUid = validateAppointmentPayload(
        {
          patientId: 'uid-bob',
          patientName: 'Alice',
          doctorId: 'dr-vikram-sharma',
          appointmentDate: validDate,
          timeSlot: '09:00 AM',
          visitType: 'In-Person Clinic Visit',
          reasonForVisit: 'Routine visit',
        },
        authUser,
        fixedNow
      );
      expect(spoofUid.ok).toBe(false);
      if (!spoofUid.ok) {
        expect(spoofUid.status).toBe(403);
      }

      // Spoofed patientEmail
      const spoofEmail = validateAppointmentPayload(
        {
          patientEmail: 'bob@example.com',
          patientName: 'Alice',
          doctorId: 'dr-vikram-sharma',
          appointmentDate: validDate,
          timeSlot: '09:00 AM',
          visitType: 'In-Person Clinic Visit',
          reasonForVisit: 'Routine visit',
        },
        authUser,
        fixedNow
      );
      expect(spoofEmail.ok).toBe(false);
      if (!spoofEmail.ok) {
        expect(spoofEmail.status).toBe(403);
      }

      // Past date
      expect(
        validateAppointmentPayload(
          {
            patientName: 'Alice',
            doctorId: 'dr-vikram-sharma',
            appointmentDate: pastDate,
            timeSlot: '09:00 AM',
            visitType: 'In-Person Clinic Visit',
            reasonForVisit: 'Routine visit',
          },
          authUser,
          fixedNow
        ).ok
      ).toBe(false);

      // >60 days date
      expect(
        validateAppointmentPayload(
          {
            patientName: 'Alice',
            doctorId: 'dr-vikram-sharma',
            appointmentDate: tooFarDate,
            timeSlot: '09:00 AM',
            visitType: 'In-Person Clinic Visit',
            reasonForVisit: 'Routine visit',
          },
          authUser,
          fixedNow
        ).ok
      ).toBe(false);

      // Doctor/specialization mismatch
      expect(
        validateAppointmentPayload(
          {
            patientName: 'Alice',
            doctorId: 'dr-vikram-sharma',
            specialization: 'Pediatrics',
            appointmentDate: validDate,
            timeSlot: '09:00 AM',
            visitType: 'In-Person Clinic Visit',
            reasonForVisit: 'Routine visit',
          },
          authUser,
          fixedNow
        ).ok
      ).toBe(false);
    });

    it('validates manual geocode queries and external Nominatim payloads strictly', () => {
      expect(validateGeocodeQuery('').ok).toBe(false);
      expect(validateGeocodeQuery('a').ok).toBe(false);
      expect(validateGeocodeQuery('x'.repeat(121)).ok).toBe(false);
      expect(validateGeocodeQuery('Indiranagar\n').ok).toBe(true);
      expect(validateGeocodeQuery('Bad\u0000Input').ok).toBe(false);

      expect(validateNominatimResponse(null).ok).toBe(false);
      const emptyRes = validateNominatimResponse([]);
      expect(emptyRes.ok).toBe(false);
      if (!emptyRes.ok) {
        expect(emptyRes.status).toBe(404);
      }

      expect(
        validateNominatimResponse([
          { lat: '95.0', lon: '77.5', display_name: 'Out of bounds' },
        ]).ok
      ).toBe(false);

      const validNom = validateNominatimResponse([
        { lat: '12.9784', lon: '77.6408', display_name: 'Indiranagar, Bengaluru, India' },
      ]);
      expect(validNom.ok).toBe(true);
    });

    it('builds configurable Nominatim User-Agent without placeholder or invented domains', () => {
      const noConfig = buildNominatimUserAgent({ contact: '', appUrl: 'MY_APP_URL' });
      expect(noConfig).toBe('HealthSync-Appointment-Demo/1.0');
      expect(noConfig).not.toContain('portfolio.demo');

      const withEmail = buildNominatimUserAgent({ contact: 'maintainer@university.edu' });
      expect(withEmail).toBe('HealthSync-Appointment-Demo/1.0 (maintainer@university.edu)');

      const withAppUrl = buildNominatimUserAgent({
        contact: '',
        appUrl: 'https://healthsync.onrender.com',
      });
      expect(withAppUrl).toBe('HealthSync-Appointment-Demo/1.0 (https://healthsync.onrender.com)');
    });
  });

  describe('NominatimGeocodeService Queue, Deduplication & Failure Handling', () => {
    it('serializes simultaneous requests for distinct queries with minimum interval spacing', async () => {
      const events: Array<{ query: string; startMs: number; finishMs: number; userAgent: string | null }> = [];
      const mockFetch: typeof fetch = async (input, init) => {
        const startMs = Date.now();
        const url = new URL(String(input));
        const q = url.searchParams.get('q') ?? '';
        const headers = new Headers(init?.headers);
        await new Promise((resolve) => setTimeout(resolve, 25));
        const finishMs = Date.now();
        events.push({ query: q, startMs, finishMs, userAgent: headers.get('User-Agent') });
        return new Response(
          JSON.stringify([
            {
              lat: '12.9716',
              lon: '77.5946',
              display_name: `${q}, Bengaluru, India`,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };

      const service = new NominatimGeocodeService({
        fetchImpl: mockFetch,
        minIntervalMs: 120,
        contact: 'https://healthsync.onrender.com',
      });

      const [resA, resB] = await Promise.all([
        service.lookup('MG Road Bengaluru'),
        service.lookup('Whitefield Bengaluru'),
      ]);

      expect(resA.ok).toBe(true);
      expect(resB.ok).toBe(true);
      expect(events.length).toBe(2);
      expect(events[0].userAgent).toBe('HealthSync-Appointment-Demo/1.0 (https://healthsync.onrender.com)');
      // Request #2 must start strictly after Request #1 finishes plus minIntervalMs spacing
      expect(events[1].startMs).toBeGreaterThanOrEqual(events[0].finishMs + 100);
    });

    it('deduplicates identical concurrent queries into a single upstream request', async () => {
      let upstreamCount = 0;
      const mockFetch: typeof fetch = async () => {
        upstreamCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 35));
        return new Response(
          JSON.stringify([
            {
              lat: '12.9352',
              lon: '77.6245',
              display_name: 'Koramangala, Bengaluru, India',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };

      const service = new NominatimGeocodeService({
        fetchImpl: mockFetch,
        minIntervalMs: 50,
      });

      const [r1, r2, r3] = await Promise.all([
        service.lookup('Koramangala'),
        service.lookup(' koramangala '),
        service.lookup('KORAMANGALA'),
      ]);

      expect(upstreamCount).toBe(1);
      expect(r1.ok && r2.ok && r3.ok).toBe(true);
      if (r1.ok && r2.ok && r3.ok) {
        expect(r1.data.latitude).toBeCloseTo(12.9352, 4);
        expect(r2.data.latitude).toBeCloseTo(12.9352, 4);
        expect(r3.data.latitude).toBeCloseTo(12.9352, 4);
      }
    });

    it('handles HTTP 429, timeouts/network failures, and 502 responses without retry loops', async () => {
      let fetchCalls = 0;
      const rateLimitedService = new NominatimGeocodeService({
        fetchImpl: async () => {
          fetchCalls += 1;
          return new Response('Too Many Requests', { status: 429 });
        },
        minIntervalMs: 0,
      });

      const res429 = await rateLimitedService.lookup('Jayanagar');
      expect(fetchCalls).toBe(1);
      expect(res429).toMatchObject({ ok: false, status: 429 });

      let timeoutCalls = 0;
      const timeoutService = new NominatimGeocodeService({
        fetchImpl: async () => {
          timeoutCalls += 1;
          throw new DOMException('The operation timed out', 'TimeoutError');
        },
        minIntervalMs: 0,
      });

      const resTimeout = await timeoutService.lookup('Indiranagar');
      expect(timeoutCalls).toBe(1);
      expect(resTimeout).toMatchObject({ ok: false, status: 503 });

      let serverErrCalls = 0;
      const badJsonService = new NominatimGeocodeService({
        fetchImpl: async () => {
          serverErrCalls += 1;
          return new Response('<html>Gateway Error</html>', { status: 502 });
        },
        minIntervalMs: 0,
      });

      const res502 = await badJsonService.lookup('Bengaluru');
      expect(serverErrCalls).toBe(1);
      expect(res502).toMatchObject({ ok: false, status: 502 });
    });

    it('biases 6-digit Indian PIN code lookups with countrycodes=in while keeping general queries unrestricted', async () => {
      const seenUrls: URL[] = [];
      const service = new NominatimGeocodeService({
        fetchImpl: async (input) => {
          const parsed = new URL(String(input));
          seenUrls.push(parsed);
          return new Response(
            JSON.stringify([
              {
                lat: '17.4486',
                lon: '78.3908',
                display_name: 'Madhapur, Hyderabad, Telangana, India',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        },
        minIntervalMs: 0,
      });

      const pinResult = await service.lookup('500081');
      expect(pinResult.ok).toBe(true);
      expect(seenUrls[0].searchParams.get('countrycodes')).toBe('in');

      const cityResult = await service.lookup('Madhapur, Hyderabad');
      expect(cityResult.ok).toBe(true);
      expect(seenUrls[1].searchParams.get('countrycodes')).toBeNull();
    });
  });

  describe('Express HTTP Endpoints & Production Static/SPA Serving', () => {
    let baseUrl: string;
    let tempDistDir: string;
    let closeServer: () => Promise<void>;

    beforeAll(async () => {
      tempDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'healthsync-dist-'));
      fs.writeFileSync(
        path.join(tempDistDir, 'index.html'),
        '<!doctype html><html><body><div id="root">HealthSync SPA</div></body></html>',
        'utf8'
      );

      let upstreamFetchCount = 0;
      const mockGeocodeFetch: typeof fetch = async (input) => {
        upstreamFetchCount += 1;
        const url = String(input);
        if (url.includes('NoSuchPlace999')) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify([
            {
              lat: '12.9784',
              lon: '77.6408',
              display_name: 'Indiranagar, Bengaluru, Karnataka, India',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };

      const app = await createHealthSyncApp({
        nodeEnv: 'production',
        distDir: tempDistDir,
        chatRateLimiter: new SlidingWindowRateLimiter({
          windowMs: 60_000,
          maxPerWindow: 2,
          hourlyWindowMs: 3_600_000,
          maxPerHour: 5,
          globalHourlyMax: 20,
        }),
        geocodeRateLimiter: new SlidingWindowRateLimiter({
          windowMs: 60_000,
          maxPerWindow: 4,
          hourlyWindowMs: 3_600_000,
          maxPerHour: 10,
          globalHourlyMax: 50,
        }),
        geocodeService: new NominatimGeocodeService({
          fetchImpl: mockGeocodeFetch,
          minIntervalMs: 0,
        }),
      });

      const server = app.listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => server.once('listening', () => resolve()));
      const addr = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      closeServer = () =>
        new Promise<void>((resolve, reject) =>
          server.close((err) => (err ? reject(err) : resolve()))
        );
    });

    afterAll(async () => {
      await closeServer();
      fs.rmSync(tempDistDir, { recursive: true, force: true });
    });

    it('returns health status and rejects unauthenticated protected endpoints', async () => {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      expect(healthRes.status).toBe(200);
      const healthJson = (await healthRes.json()) as { status: string; mode: string };
      expect(healthJson.status).toBe('ok');
      expect(healthJson.mode).toBe('production');

      const meUnauth = await fetch(`${baseUrl}/api/auth/me`);
      expect(meUnauth.status).toBe(401);

      const meBadToken = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: 'Bearer forged.jwt.token' },
      });
      expect(meBadToken.status).toBe(401);

      const validateUnauth = await fetch(`${baseUrl}/api/appointments/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ doctorId: 'dr-vikram-sharma' }),
      });
      expect(validateUnauth.status).toBe(401);
    });

    it('validates /api/chat payloads and enforces rate limiting (429)', async () => {
      // Request 1: invalid body -> 400 (consumes 1st rate slot)
      const invalidRes = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '' }),
      });
      expect(invalidRes.status).toBe(400);

      // Request 2: oversized body -> 400 (consumes 2nd rate slot)
      const longRes = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'x'.repeat(700) }),
      });
      expect(longRes.status).toBe(400);

      // Request 3: exceeds maxPerWindow=2 -> 429 with Retry-After
      const rateLimitedRes = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'How do I book?' }),
      });
      expect(rateLimitedRes.status).toBe(429);
      expect(Number(rateLimitedRes.headers.get('retry-after'))).toBeGreaterThan(0);
    });

    it('returns JSON 404 for unknown /api routes and serves SPA fallback for client routes', async () => {
      const api404 = await fetch(`${baseUrl}/api/unknown-route`);
      expect(api404.status).toBe(404);
      const api404Json = (await api404.json()) as { error: string };
      expect(api404Json.error).toBe('API endpoint not found.');

      const spaRes = await fetch(`${baseUrl}/dashboard`);
      expect(spaRes.status).toBe(200);
      const html = await spaRes.text();
      expect(html).toContain('HealthSync SPA');

      const missingAsset = await fetch(`${baseUrl}/assets/missing.js`);
      expect(missingAsset.status).toBe(404);
    });

    it('proxies manual geocoding with validation, caching, 404 on unknown, and 429 rate limiting', async () => {
      // 1. Empty query -> 400
      const emptyRes = await fetch(`${baseUrl}/api/geocode?q=`);
      expect(emptyRes.status).toBe(400);

      // 2. Valid city/area query -> 200 (uncached first call)
      const okFirst = await fetch(`${baseUrl}/api/geocode?q=Indiranagar`);
      expect(okFirst.status).toBe(200);
      const firstJson = (await okFirst.json()) as {
        latitude: number;
        longitude: number;
        displayName: string;
        cached: boolean;
      };
      expect(firstJson.latitude).toBeCloseTo(12.9784, 3);
      expect(firstJson.longitude).toBeCloseTo(77.6408, 3);
      expect(firstJson.cached).toBe(false);

      // 3. Repeat query -> 200 (served from server cache)
      const okCached = await fetch(`${baseUrl}/api/geocode?q=indiranagar`);
      expect(okCached.status).toBe(200);
      const cachedJson = (await okCached.json()) as { cached: boolean };
      expect(cachedJson.cached).toBe(true);

      // 4. Unknown place -> 404 (never invents coordinates)
      const notFoundRes = await fetch(`${baseUrl}/api/geocode?q=NoSuchPlace999`);
      expect(notFoundRes.status).toBe(404);

      // 5. 5th request in window (maxPerWindow=4) -> 429
      const limitedRes = await fetch(`${baseUrl}/api/geocode?q=Indiranagar`);
      expect(limitedRes.status).toBe(429);
      expect(Number(limitedRes.headers.get('retry-after'))).toBeGreaterThan(0);
    });

    it('serves runtime /api/map-config defaulting to official OpenStreetMap tile URL', async () => {
      const mapCfgRes = await fetch(`${baseUrl}/api/map-config`);
      expect(mapCfgRes.status).toBe(200);
      const mapCfg = (await mapCfgRes.json()) as {
        tileUrl: string;
        tileAttribution: string;
      };
      expect(mapCfg.tileUrl).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
      expect(mapCfg.tileAttribution).toContain('openstreetmap.org/copyright');
    });

    it('uses cross-platform production start script in package.json for Windows and Linux/Render', () => {
      const pkgRaw = fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8');
      const pkg = JSON.parse(pkgRaw) as {
        scripts?: Record<string, string>;
        dependencies?: Record<string, string>;
      };

      expect(pkg.scripts?.start).toBe('cross-env NODE_ENV=production node dist/server.js');
      expect(pkg.scripts?.build).toContain('vite build');
      expect(pkg.scripts?.build).toContain('dist/server.js');
      expect(pkg.dependencies?.['cross-env']).toBeTruthy();
    });
  });

  describe('Regression Tests: AI Assistant /api/chat Reliability & Error Classification', () => {
    async function startChatTestServer(
      geminiClient: CreateAppOptions['geminiClient']
    ): Promise<{ baseUrl: string; close: () => Promise<void> }> {
      const tempDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'healthsync-chat-'));
      fs.writeFileSync(
        path.join(tempDistDir, 'index.html'),
        '<!doctype html><html><body><div id="root">HealthSync</div></body></html>',
        'utf8'
      );

      const app = await createHealthSyncApp({
        nodeEnv: 'production',
        distDir: tempDistDir,
        geminiClient,
        chatRetryDelayMs: 0,
        chatRateLimiter: new SlidingWindowRateLimiter({
          windowMs: 60_000,
          maxPerWindow: 20,
          hourlyWindowMs: 3_600_000,
          maxPerHour: 100,
          globalHourlyMax: 200,
        }),
      });

      const server = app.listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => server.once('listening', () => resolve()));
      const addr = server.address() as AddressInfo;
      return {
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: async () => {
          await new Promise<void>((resolve, reject) =>
            server.close((err) => (err ? reject(err) : resolve()))
          );
          fs.rmSync(tempDistDir, { recursive: true, force: true });
        },
      };
    }

    it('returns non-diagnostic cardiologist guidance pointing to Nearby Doctors and Cardiology filter', async () => {
      let capturedModel = '';
      let capturedInstruction = '';
      const srv = await startChatTestServer({
        models: {
          generateContent: async (params) => {
            capturedModel = params.model;
            capturedInstruction = params.config?.systemInstruction ?? '';
            return {
              text: 'Open the Nearby Doctors page, use your current location or search a city manually, and filter by Cardiology to view Dr. Vikram Sharma.',
            };
          },
        },
      });

      try {
        const res = await fetch(`${srv.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: 'Find a cardiologist near me', history: [] }),
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as { reply: string };
        expect(body.reply).toContain('Nearby Doctors');
        expect(body.reply).toContain('Cardiology');
        expect(capturedModel).toBe('gemini-4-hydrogen');
        expect(capturedInstruction).toContain('NEVER diagnose medical conditions');
        expect(capturedInstruction).toContain('Nearby Doctors');
      } finally {
        await srv.close();
      }
    });

    it('retries on transient 503 and falls back to gemini-3.1-flash-lite if primary remains unavailable', async () => {
      let retryAttempts = 0;
      const retrySrv = await startChatTestServer({
        models: {
          generateContent: async () => {
            retryAttempts += 1;
            if (retryAttempts === 1) {
              const err = new Error('The service is currently unavailable.') as Error & {
                status?: number;
              };
              err.status = 503;
              throw err;
            }
            return { text: 'Please open Nearby Doctors and filter by Cardiology.' };
          },
        },
      });

      try {
        const res = await fetch(`${retrySrv.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: 'Find a cardiologist near me', history: [] }),
        });
        expect(retryAttempts).toBe(2);
        expect(res.status).toBe(200);
      } finally {
        await retrySrv.close();
      }

      const modelsAttempted: string[] = [];
      const fallbackSrv = await startChatTestServer({
        models: {
          generateContent: async (params) => {
            modelsAttempted.push(params.model);
            if (params.model === 'gemini-4-hydrogen') {
              const err = new Error('This model is currently experiencing high demand.') as Error & {
                status?: number;
              };
              err.status = 503;
              throw err;
            }
            return { text: 'Open Nearby Doctors and select Cardiology to view Dr. Vikram Sharma.' };
          },
        },
      });

      try {
        const res = await fetch(`${fallbackSrv.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: 'Find a cardiologist near me', history: [] }),
        });
        expect(modelsAttempted).toEqual([
          'gemini-4-hydrogen',
          'gemini-4-hydrogen',
          'gemini-3.1-flash-lite',
        ]);
        expect(res.status).toBe(200);
        const body = (await res.json()) as { reply: string };
        expect(body.reply).toContain('Nearby Doctors');
      } finally {
        await fallbackSrv.close();
      }
    });

    it('maps missing key (503), invalid key without leaking secrets (502), quota (429), 404 (502), timeout (504), and exhausted 503 (503) cleanly', async () => {
      // 1. Missing API key
      const missingKeySrv = await startChatTestServer(null);
      try {
        const res = await fetch(`${missingKeySrv.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: 'Find a cardiologist near me' }),
        });
        expect(res.status).toBe(503);
        const json = (await res.json()) as { error: string };
        expect(json.error).toContain('Gemini API key is not configured');
      } finally {
        await missingKeySrv.close();
      }

      // 2. Invalid API key with key string redaction
      const invalidKeySrv = await startChatTestServer({
        models: {
          generateContent: async () => {
            const err = new Error(
              'API_KEY_INVALID for key AIzaSyFakeKeyValue123456789012345'
            ) as Error & { status?: number };
            err.status = 400;
            throw err;
          },
        },
      });
      try {
        const res = await fetch(`${invalidKeySrv.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: 'Find a cardiologist near me' }),
        });
        expect(res.status).toBe(502);
        const text = await res.text();
        expect(text).not.toContain('AIzaSy');
        expect(text).toContain('GEMINI_API_KEY');
      } finally {
        await invalidKeySrv.close();
      }

      // 3. Quota 429
      const quotaSrv = await startChatTestServer({
        models: {
          generateContent: async () => {
            const err = new Error('RESOURCE_EXHAUSTED quota exceeded') as Error & {
              status?: number;
            };
            err.status = 429;
            throw err;
          },
        },
      });
      try {
        const res = await fetch(`${quotaSrv.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: 'Find a cardiologist near me' }),
        });
        expect(res.status).toBe(429);
      } finally {
        await quotaSrv.close();
      }

      // 4. Model 404
      const model404Srv = await startChatTestServer({
        models: {
          generateContent: async () => {
            const err = new Error('Model is not found') as Error & { status?: number };
            err.status = 404;
            throw err;
          },
        },
      });
      try {
        const res = await fetch(`${model404Srv.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: 'Find a cardiologist near me' }),
        });
        expect(res.status).toBe(502);
        const json = (await res.json()) as { error: string };
        expect(json.error).toContain('model was not found');
      } finally {
        await model404Srv.close();
      }

      // 5. Timeout 504
      const timeoutSrv = await startChatTestServer({
        models: {
          generateContent: async () => {
            throw new DOMException('Request timed out', 'TimeoutError');
          },
        },
      });
      try {
        const res = await fetch(`${timeoutSrv.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: 'Find a cardiologist near me' }),
        });
        expect(res.status).toBe(504);
      } finally {
        await timeoutSrv.close();
      }

      // 6. Exhausted transient 503 returns clear 503 high-demand error (not opaque 500)
      const exhausted503Srv = await startChatTestServer({
        models: {
          generateContent: async () => {
            const err = new Error('UNAVAILABLE') as Error & { status?: number };
            err.status = 503;
            throw err;
          },
        },
      });
      try {
        const res = await fetch(`${exhausted503Srv.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: 'Find a cardiologist near me' }),
        });
        expect(res.status).toBe(503);
        const json = (await res.json()) as { error: string };
        expect(json.error).toContain('high demand');
      } finally {
        await exhausted503Srv.close();
      }
    });
  });

  describe('Firebase Admin Render Credentials (FIREBASE_SERVICE_ACCOUNT_JSON)', () => {
    function createEphemeralPrivateKeyPem(): string {
      const { privateKey } = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });
      return privateKey;
    }

    it('parses valid FIREBASE_SERVICE_ACCOUNT_JSON, verifies project_id match, and initializes Firebase Admin via cert()', async () => {
      const configuredProjectId = loadFirebaseProjectId();
      const ephemeralPem = createEphemeralPrivateKeyPem();
      const doubleEscapedPem = ephemeralPem.replace(/\n/g, '\\n');

      const validPayload = JSON.stringify({
        type: 'service_account',
        project_id: configuredProjectId,
        private_key_id: 'test-key-id',
        private_key: doubleEscapedPem,
        client_email: `firebase-adminsdk-test@${configuredProjectId}.iam.gserviceaccount.com`,
        client_id: '1234567890',
      });

      const parsed = parseFirebaseServiceAccountJson(validPayload, configuredProjectId);
      expect(parsed.projectId).toBe(configuredProjectId);
      expect(parsed.clientEmail).toBe(
        `firebase-adminsdk-test@${configuredProjectId}.iam.gserviceaccount.com`
      );
      expect(parsed.privateKey).toContain('-----BEGIN PRIVATE KEY-----');
      expect(parsed.privateKey).not.toContain('\\n');

      const prevEnv = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = validPayload;
      try {
        const appOptions = buildFirebaseAdminAppOptions();
        expect(appOptions.projectId).toBe(configuredProjectId);
        expect(appOptions.credential).toBeDefined();

        const testApp = initializeApp(appOptions, 'render-cert-test-app');
        expect(testApp.options.projectId).toBe(configuredProjectId);
        await deleteApp(testApp);
      } finally {
        if (prevEnv === undefined) {
          delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
        } else {
          process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevEnv;
        }
      }
    });

    it('falls back to Application Default Credentials when FIREBASE_SERVICE_ACCOUNT_JSON is missing or empty', () => {
      const configuredProjectId = loadFirebaseProjectId();
      const prevEnv = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

      try {
        delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
        const missingOptions = buildFirebaseAdminAppOptions();
        expect(missingOptions.projectId).toBe(configuredProjectId);
        expect(missingOptions.credential).toBeDefined();

        process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '   ';
        const blankOptions = buildFirebaseAdminAppOptions();
        expect(blankOptions.projectId).toBe(configuredProjectId);
        expect(blankOptions.credential).toBeDefined();
      } finally {
        if (prevEnv === undefined) {
          delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
        } else {
          process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevEnv;
        }
      }
    });

    it('rejects invalid JSON, missing required service account fields, and project_id mismatches without leaking secrets', async () => {
      const configuredProjectId = loadFirebaseProjectId();
      const ephemeralPem = createEphemeralPrivateKeyPem();

      expect(() =>
        parseFirebaseServiceAccountJson('{invalid-json', configuredProjectId)
      ).toThrow('invalid JSON');

      expect(() =>
        parseFirebaseServiceAccountJson('["not-an-object"]', configuredProjectId)
      ).toThrow('JSON object');

      expect(() =>
        parseFirebaseServiceAccountJson(
          JSON.stringify({
            type: 'service_account',
            project_id: configuredProjectId,
            private_key: ephemeralPem,
          }),
          configuredProjectId
        )
      ).toThrow('client_email');

      expect(() =>
        parseFirebaseServiceAccountJson(
          JSON.stringify({
            type: 'service_account',
            project_id: 'mismatched-project-id',
            client_email: 'admin@mismatched-project-id.iam.gserviceaccount.com',
            private_key: ephemeralPem,
          }),
          configuredProjectId
        )
      ).toThrow('does not match');

      // Verify /api/auth/me handles misconfigured FIREBASE_SERVICE_ACCOUNT_JSON safely without exposing credentials
      for (const existingApp of getApps()) {
        await deleteApp(existingApp);
      }

      const prevEnv = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '{not-valid-json-PRIVATE-SECRET}';
      const tempDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'healthsync-auth-'));
      fs.writeFileSync(
        path.join(tempDistDir, 'index.html'),
        '<!doctype html><html><body><div id="root">HealthSync</div></body></html>',
        'utf8'
      );

      const app = await createHealthSyncApp({ nodeEnv: 'production', distDir: tempDistDir });
      const server = app.listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => server.once('listening', () => resolve()));
      const addr = server.address() as AddressInfo;

      try {
        const res = await fetch(`http://127.0.0.1:${addr.port}/api/auth/me`, {
          headers: { Authorization: 'Bearer some.jwt.token' },
        });
        expect(res.status).toBe(503);
        const bodyText = await res.text();
        expect(bodyText).not.toContain('PRIVATE-SECRET');
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((err) => (err ? reject(err) : resolve()))
        );
        fs.rmSync(tempDistDir, { recursive: true, force: true });
        if (prevEnv === undefined) {
          delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
        } else {
          process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevEnv;
        }
      }
    });

    it('preserves Bearer ID token verification and verified-email enforcement in requireFirebaseAuth', async () => {
      const makeRes = () => {
        const out = { statusCode: 200, body: null as unknown };
        const res = {
          status(code: number) {
            out.statusCode = code;
            return res;
          },
          json(payload: unknown) {
            out.body = payload;
            return res;
          },
        };
        return { res, out };
      };

      // Unverified email -> 403
      const unverifiedMw = createRequireFirebaseAuth(() => ({
        verifyIdToken: async () => ({
          uid: 'u-1',
          email: 'user@example.com',
          email_verified: false,
        }),
      }));
      const r403 = makeRes();
      let nextCalled403 = false;
      await unverifiedMw(
        { header: () => 'Bearer valid.token' } as unknown as AuthenticatedRequest,
        r403.res as never,
        () => {
          nextCalled403 = true;
        }
      );
      expect(nextCalled403).toBe(false);
      expect(r403.out.statusCode).toBe(403);

      // Verified token + verified email -> next() with req.firebaseUser
      const verifiedMw = createRequireFirebaseAuth(() => ({
        verifyIdToken: async () => ({
          uid: 'u-2',
          email: 'verified@example.com',
          email_verified: true,
        }),
      }));
      const r200 = makeRes();
      let nextCalled200 = false;
      const req = { header: () => 'Bearer verified.token' } as unknown as AuthenticatedRequest;
      await verifiedMw(req, r200.res as never, () => {
        nextCalled200 = true;
      });
      expect(nextCalled200).toBe(true);
      expect(req.firebaseUser).toEqual({
        uid: 'u-2',
        email: 'verified@example.com',
        emailVerified: true,
      });
    });
  });
});
