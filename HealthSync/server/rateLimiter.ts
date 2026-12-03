export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  reason?: string;
}

export interface RateLimiterOptions {
  windowMs: number;
  maxPerWindow: number;
  hourlyWindowMs?: number;
  maxPerHour?: number;
  globalHourlyMax?: number;
}

export class SlidingWindowRateLimiter {
  private readonly windowMs: number;
  private readonly maxPerWindow: number;
  private readonly hourlyWindowMs: number;
  private readonly maxPerHour: number;
  private readonly globalHourlyMax: number;

  private readonly clientShortHits = new Map<string, number[]>();
  private readonly clientHourHits = new Map<string, number[]>();
  private globalHourHits: number[] = [];
  private readonly cleanupTimer: ReturnType<typeof setInterval>;

  constructor(options: RateLimiterOptions) {
    this.windowMs = options.windowMs;
    this.maxPerWindow = options.maxPerWindow;
    this.hourlyWindowMs = options.hourlyWindowMs ?? 60 * 60 * 1000;
    this.maxPerHour = options.maxPerHour ?? 60;
    this.globalHourlyMax = options.globalHourlyMax ?? 500;

    this.cleanupTimer = setInterval(() => this.prune(Date.now()), 5 * 60 * 1000);
    if (typeof this.cleanupTimer.unref === 'function') {
      this.cleanupTimer.unref();
    }
  }

  public check(clientKey: string, nowMs = Date.now()): RateLimitResult {
    const shortCutoff = nowMs - this.windowMs;
    const hourCutoff = nowMs - this.hourlyWindowMs;

    // 1. Global quota shield
    this.globalHourHits = this.globalHourHits.filter((ts) => ts > hourCutoff);
    if (this.globalHourHits.length >= this.globalHourlyMax) {
      const oldest = this.globalHourHits[0] ?? nowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.hourlyWindowMs - nowMs) / 1000));
      return {
        allowed: false,
        retryAfterSeconds,
        reason: 'The AI assistant is experiencing high demand. Please try again shortly or browse the doctor directory directly.',
      };
    }

    // 2. Per-client short window
    const shortHits = (this.clientShortHits.get(clientKey) ?? []).filter((ts) => ts > shortCutoff);
    if (shortHits.length >= this.maxPerWindow) {
      const oldest = shortHits[0] ?? nowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
      this.clientShortHits.set(clientKey, shortHits);
      return {
        allowed: false,
        retryAfterSeconds,
        reason: `Too many requests. Please wait ${retryAfterSeconds}s before sending another message.`,
      };
    }

    // 3. Per-client hourly window
    const hourHits = (this.clientHourHits.get(clientKey) ?? []).filter((ts) => ts > hourCutoff);
    if (hourHits.length >= this.maxPerHour) {
      const oldest = hourHits[0] ?? nowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.hourlyWindowMs - nowMs) / 1000));
      this.clientHourHits.set(clientKey, hourHits);
      return {
        allowed: false,
        retryAfterSeconds,
        reason: 'Hourly assistant request limit reached for your session. Please try again later.',
      };
    }

    // Record hit
    shortHits.push(nowMs);
    hourHits.push(nowMs);
    this.globalHourHits.push(nowMs);
    this.clientShortHits.set(clientKey, shortHits);
    this.clientHourHits.set(clientKey, hourHits);

    return { allowed: true, retryAfterSeconds: 0 };
  }

  public prune(nowMs = Date.now()): void {
    const shortCutoff = nowMs - this.windowMs;
    const hourCutoff = nowMs - this.hourlyWindowMs;

    for (const [key, hits] of this.clientShortHits.entries()) {
      const active = hits.filter((ts) => ts > shortCutoff);
      if (active.length === 0) {
        this.clientShortHits.delete(key);
      } else {
        this.clientShortHits.set(key, active);
      }
    }

    for (const [key, hits] of this.clientHourHits.entries()) {
      const active = hits.filter((ts) => ts > hourCutoff);
      if (active.length === 0) {
        this.clientHourHits.delete(key);
      } else {
        this.clientHourHits.set(key, active);
      }
    }

    this.globalHourHits = this.globalHourHits.filter((ts) => ts > hourCutoff);
  }
}
