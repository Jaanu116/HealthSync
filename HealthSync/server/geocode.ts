import {
  validateGeocodeQuery,
  validateNominatimResponse,
  ValidatedGeocodePayload,
} from './validation.ts';

interface CachedGeocodeEntry {
  expiresAt: number;
  data: ValidatedGeocodePayload;
}

export type GeocodeLookupResult =
  | { ok: true; data: ValidatedGeocodePayload; cached: boolean }
  | { ok: false; status: number; error: string };

const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_SIZE = 200;
const DEFAULT_MIN_INTERVAL_MS = 1100;
const DEFAULT_TIMEOUT_MS = 6000;

export type FetchImpl = typeof fetch;

export interface NominatimServiceOptions {
  fetchImpl?: FetchImpl;
  minIntervalMs?: number;
  timeoutMs?: number;
  userAgent?: string;
  contact?: string;
  appUrl?: string;
}

function isUsableContact(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'MY_APP_URL' || trimmed === 'MY_GEMINI_API_KEY') {
    return false;
  }
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    return false;
  }
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return true;
  }
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed);
}

/**
 * Builds a genuine, configurable User-Agent string for OpenStreetMap Nominatim
 * without inventing placeholder domains or contact addresses.
 */
export function buildNominatimUserAgent(options?: {
  userAgent?: string;
  contact?: string;
  appUrl?: string;
}): string {
  const explicitUa = options?.userAgent ?? process.env.NOMINATIM_USER_AGENT;
  if (explicitUa && explicitUa.trim() && !/[\u0000-\u001F\u007F]/.test(explicitUa)) {
    return explicitUa.trim().slice(0, 200);
  }

  const contact = options?.contact ?? process.env.NOMINATIM_CONTACT;
  if (isUsableContact(contact)) {
    return `HealthSync-Appointment-Demo/1.0 (${contact.trim()})`;
  }

  const appUrl = options?.appUrl ?? process.env.APP_URL;
  if (isUsableContact(appUrl)) {
    return `HealthSync-Appointment-Demo/1.0 (${appUrl.trim()})`;
  }

  return 'HealthSync-Appointment-Demo/1.0';
}

export class NominatimGeocodeService {
  private readonly cache = new Map<string, CachedGeocodeEntry>();
  private readonly inFlightRequests = new Map<string, Promise<GeocodeLookupResult>>();
  private queueTail: Promise<void> = Promise.resolve();
  private lastUpstreamFinishMs = 0;

  private readonly fetchImpl: FetchImpl;
  private readonly minIntervalMs: number;
  private readonly timeoutMs: number;
  private readonly userAgent: string;

  constructor(fetchOrOptions: FetchImpl | NominatimServiceOptions = {}) {
    if (typeof fetchOrOptions === 'function') {
      this.fetchImpl = fetchOrOptions;
      this.minIntervalMs = DEFAULT_MIN_INTERVAL_MS;
      this.timeoutMs = DEFAULT_TIMEOUT_MS;
      this.userAgent = buildNominatimUserAgent();
    } else {
      this.fetchImpl = fetchOrOptions.fetchImpl ?? fetch;
      this.minIntervalMs = Math.max(0, fetchOrOptions.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS);
      this.timeoutMs = Math.max(100, fetchOrOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      this.userAgent = buildNominatimUserAgent({
        userAgent: fetchOrOptions.userAgent,
        contact: fetchOrOptions.contact,
        appUrl: fetchOrOptions.appUrl,
      });
    }
  }

  public getUserAgent(): string {
    return this.userAgent;
  }

  public async lookup(rawQuery: string, nowMs = Date.now()): Promise<GeocodeLookupResult> {
    const queryValidation = validateGeocodeQuery(rawQuery);
    if (!queryValidation.ok) {
      return { ok: false, status: 400, error: queryValidation.error };
    }

    const normalizedQuery = queryValidation.query;
    const cacheKey = normalizedQuery.toLowerCase();

    const cachedEntry = this.cache.get(cacheKey);
    if (cachedEntry && cachedEntry.expiresAt > nowMs) {
      return { ok: true, data: cachedEntry.data, cached: true };
    }
    if (cachedEntry) {
      this.cache.delete(cacheKey);
    }

    // Deduplicate identical concurrent requests before queueing upstream work
    const existingInFlight = this.inFlightRequests.get(cacheKey);
    if (existingInFlight) {
      const sharedResult = await existingInFlight;
      if (sharedResult.ok) {
        return { ok: true, data: sharedResult.data, cached: true };
      }
      return sharedResult;
    }

    const requestPromise = this.enqueueSerialLookup(normalizedQuery, cacheKey);
    this.inFlightRequests.set(cacheKey, requestPromise);

    try {
      return await requestPromise;
    } finally {
      this.inFlightRequests.delete(cacheKey);
    }
  }

  private enqueueSerialLookup(query: string, cacheKey: string): Promise<GeocodeLookupResult> {
    const queuedTask = this.queueTail.then(async (): Promise<GeocodeLookupResult> => {
      // Re-check cache in case an earlier queued request resolved the same query
      const cachedEntry = this.cache.get(cacheKey);
      if (cachedEntry && cachedEntry.expiresAt > Date.now()) {
        return { ok: true, data: cachedEntry.data, cached: true };
      }

      // Guarantee minimum spacing after the previous upstream call finished
      if (this.lastUpstreamFinishMs > 0 && this.minIntervalMs > 0) {
        const elapsed = Date.now() - this.lastUpstreamFinishMs;
        if (elapsed < this.minIntervalMs) {
          await new Promise((resolve) => setTimeout(resolve, this.minIntervalMs - elapsed));
        }
      }

      return this.executeUpstreamRequest(query, cacheKey);
    });

    // Advance the shared serial queue tail regardless of success or error
    this.queueTail = queuedTask.then(
      () => undefined,
      () => undefined
    );

    return queuedTask;
  }

  private async executeUpstreamRequest(
    query: string,
    cacheKey: string
  ): Promise<GeocodeLookupResult> {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('limit', '1');
    url.searchParams.set('q', query);
    if (/^[1-8]\d{5}$/.test(query)) {
      url.searchParams.set('countrycodes', 'in');
    }

    let upstreamRes: Response;
    try {
      upstreamRes = await this.fetchImpl(url.toString(), {
        method: 'GET',
        headers: {
          'User-Agent': this.userAgent,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      // Never auto-retry timeouts or network failures
      this.lastUpstreamFinishMs = Date.now();
      return {
        ok: false,
        status: 503,
        error:
          'Location lookup service could not be reached right now. Please try again shortly or use your browser location.',
      };
    }

    this.lastUpstreamFinishMs = Date.now();

    if (upstreamRes.status === 429) {
      // Never auto-retry HTTP 429 rate limits
      return {
        ok: false,
        status: 429,
        error: 'Location search rate limit reached. Please wait a moment before searching again.',
      };
    }

    if (!upstreamRes.ok) {
      return {
        ok: false,
        status: 502,
        error: 'Location lookup provider returned an unexpected error.',
      };
    }

    let rawJson: unknown;
    try {
      rawJson = await upstreamRes.json();
    } catch {
      return {
        ok: false,
        status: 502,
        error: 'Location lookup provider returned invalid JSON.',
      };
    }

    const validated = validateNominatimResponse(rawJson);
    if (!validated.ok) {
      return validated;
    }

    if (this.cache.size >= MAX_CACHE_SIZE) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data: validated.result,
    });

    return { ok: true, data: validated.result, cached: false };
  }
}
