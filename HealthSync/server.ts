import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  AuthenticatedRequest,
  requireFirebaseAuth,
  verifyFirebaseBearerToken,
} from './server/firebaseAuth.ts';
import { SlidingWindowRateLimiter } from './server/rateLimiter.ts';
import { NominatimGeocodeService } from './server/geocode.ts';
import {
  validateAppointmentPayload,
  validateChatPayload,
  validateGeocodeQuery,
} from './server/validation.ts';
import { resolveMapTileConfig } from './src/utils/mapConfig.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const HEALTHSYNC_ASSISTANT_INSTRUCTION = `You are the HealthSync Appointment Assistant inside a final-year B.Tech Computer Science (AI) portfolio demonstration web application.

YOUR ROLE & SCOPE:
- Help visitors and patients understand how to search and filter doctors by specialization, discover nearby clinics on the Nearby Doctors page, check available dates and time slots, book an appointment, sign in with Google (Firebase Auth), and view or cancel appointments in the Patient Dashboard.
- Our 5 fictional demonstration specialists consult across fictional demonstration clinics in 5 Indian cities: Bengaluru, Hyderabad, Vadodara, Mumbai, and Delhi (all marked Fictional Demo Profile; no verified clinic phone numbers exist):
  - Dr. Vikram Sharma, MD — Cardiology (Heart & Vascular Care, Wing A · Suite 204)
  - Dr. David Adebayo, MD — General Medicine (Primary & Preventive Care, Wing A · Suite 105)
  - Dr. Sarah Jenkins, MD — Dermatology (Clinical Skin Care, Wing B · Suite 112)
  - Dr. Priya Nair, MD — Pediatrics (Child & Adolescent Wellness, Wing C · Suite 301)
  - Dr. Samuel Chen, MD — Orthopedics (Joint & Musculoskeletal Care, Wing B · Suite 218)
  - Each of the 5 demo cities (Bengaluru, Hyderabad, Vadodara, Mumbai, Delhi) also includes a fictional walk-in demonstration desk where online slot booking is disabled.
- Nearby Doctors guidance:
  - Patients can open the "Nearby Doctors" page from the main navigation bar or the home page.
  - To find nearby clinics, explain that patients have two options:
    1) Click "Use My Current Location" to grant browser geolocation permission (HealthSync never reads location silently on load, never redirects to another city, and never stores precise patient coordinates in Firestore), OR
    2) Enter a city, locality, or PIN code manually (for example: "Hyderabad", "Madhapur, Hyderabad", "Vadodara", "Alkapuri, Vadodara", "Mumbai", "Andheri, Mumbai", "Delhi", or "Connaught Place, Delhi").
  - Explain that results can be filtered by specialization, radius (2 km, 5 km, 10 km, or 25 km), and online booking availability, sorted nearest-first using approximate straight-line Haversine distance (not road distance), with an external Google Maps link for driving directions. If no demonstration clinics exist near the chosen coordinates, HealthSync informs the patient rather than switching cities automatically.
- Standard demonstration clinic slots: 09:00 AM, 09:30 AM, 10:30 AM, 11:30 AM, 02:00 PM, 03:00 PM, 04:00 PM, 04:30 PM.
- Booking steps: Open "Find Doctors" or "Nearby Doctors", select a specialist, choose a future date (up to 60 days ahead) and an available slot, add a brief non-medical visit topic, and confirm (requires signing in).
- Cancelling steps: Open "Dashboard", go to Upcoming Appointments, and click "Cancel Appointment" to release the slot.

STRICT SAFETY RULES (NON-NEGOTIABLE):
1. NEVER diagnose medical conditions, assess symptom severity, or tell a user what illness they might have.
2. NEVER recommend medicines, drugs, dosages, supplements, or clinical treatments.
3. NEVER claim that HealthSync replaces urgent or emergency medical care. If a user describes urgent symptoms or pain, advise contacting licensed medical professionals or local emergency services immediately.
4. NEVER invent clinic street addresses, phone numbers, doctors, or live slot availability, and NEVER claim an appointment is booked (only the live Firestore booking form confirms a booking).
5. Remind users not to enter real personal medical records or sensitive health history anywhere in this demo app.
6. Keep responses concise, warm, clear, and practical (under 150 words unless a step-by-step walkthrough is requested).`;

export interface GeminiAssistantClient {
  models: {
    generateContent: (params: {
      model: string;
      contents: Array<{ role: string; parts: Array<{ text: string }> }>;
      config?: {
        systemInstruction?: string;
        thinkingConfig?: { thinkingLevel?: ThinkingLevel };
        httpOptions?: { timeout?: number };
      };
    }) => Promise<{ text?: string }>;
  };
}

function getGeminiClient(): GeminiAssistantClient | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 30_000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractGeminiErrorDetails(error: unknown): {
  status?: number;
  name: string;
  safeMessage: string;
} {
  const errObj =
    error && typeof error === 'object'
      ? (error as { status?: unknown; name?: unknown; message?: unknown; cause?: unknown })
      : {};
  const status = typeof errObj.status === 'number' ? errObj.status : undefined;
  const name = typeof errObj.name === 'string' ? errObj.name : 'Error';
  const rawMessage =
    error instanceof Error ? error.message : String(error ?? 'Unexpected server error');
  const safeMessage = rawMessage.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED]');
  return { status, name, safeMessage };
}

function isTransientGeminiError(error: unknown): boolean {
  const { status, name, safeMessage } = extractGeminiErrorDetails(error);
  if (name === 'TimeoutError' || name === 'AbortError') {
    return false;
  }
  if (status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const lower = safeMessage.toLowerCase();
  return (
    lower.includes('unavailable') ||
    lower.includes('econnreset') ||
    lower.includes('bad gateway') ||
    lower.includes('service unavailable')
  );
}

function resolveDistPath(): string {
  const bundledDist = path.resolve(__dirname, 'index.html');
  if (fs.existsSync(bundledDist)) {
    return __dirname;
  }
  return path.resolve(__dirname, 'dist');
}

export interface CreateAppOptions {
  nodeEnv?: string;
  chatRateLimiter?: SlidingWindowRateLimiter;
  bookingRateLimiter?: SlidingWindowRateLimiter;
  geocodeRateLimiter?: SlidingWindowRateLimiter;
  geocodeService?: NominatimGeocodeService;
  geminiClient?: GeminiAssistantClient | null;
  chatRetryDelayMs?: number;
  mapTileUrl?: string;
  mapTileAttribution?: string;
  distDir?: string;
}

export async function createHealthSyncApp(options: CreateAppOptions = {}) {
  const app = express();
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? 'development';

  const chatRateLimiter =
    options.chatRateLimiter ??
    new SlidingWindowRateLimiter({
      windowMs: 60 * 1000,
      maxPerWindow: 12,
      hourlyWindowMs: 60 * 60 * 1000,
      maxPerHour: 60,
      globalHourlyMax: 500,
    });

  const bookingRateLimiter =
    options.bookingRateLimiter ??
    new SlidingWindowRateLimiter({
      windowMs: 60 * 1000,
      maxPerWindow: 20,
      hourlyWindowMs: 60 * 60 * 1000,
      maxPerHour: 120,
      globalHourlyMax: 1000,
    });

  const geocodeRateLimiter =
    options.geocodeRateLimiter ??
    new SlidingWindowRateLimiter({
      windowMs: 60 * 1000,
      maxPerWindow: 15,
      hourlyWindowMs: 60 * 60 * 1000,
      maxPerHour: 100,
      globalHourlyMax: 800,
    });

  const geocodeService = options.geocodeService ?? new NominatimGeocodeService();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  // Handle malformed JSON payloads cleanly
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON request payload.' });
      return;
    }
    next(err);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'HealthSync', mode: nodeEnv });
  });

  // Runtime-configurable map tile provider so operators can swap tile providers without rebuilding
  app.get('/api/map-config', (_req, res) => {
    const config = resolveMapTileConfig({
      tileUrl: options.mapTileUrl ?? process.env.MAP_TILE_URL,
      tileAttribution: options.mapTileAttribution ?? process.env.MAP_TILE_ATTRIBUTION,
    });
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json(config);
  });

  // Protected endpoint verifying Firebase ID token without trusting client UID/email
  app.get('/api/auth/me', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    res.json({
      uid: req.firebaseUser?.uid,
      email: req.firebaseUser?.email,
      emailVerified: req.firebaseUser?.emailVerified ?? false,
    });
  });

  // Protected server-side appointment pre-flight validation endpoint
  app.post('/api/appointments/validate', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const uid = req.firebaseUser?.uid;
    if (!uid || !req.firebaseUser) {
      res.status(401).json({ error: 'Authenticated Firebase user required.' });
      return;
    }

    const rateCheck = bookingRateLimiter.check(`uid:${uid}`);
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSeconds));
      res.status(429).json({ error: rateCheck.reason });
      return;
    }

    const validation = validateAppointmentPayload(req.body, req.firebaseUser);
    if (!validation.ok) {
      res.status(validation.status).json({ error: validation.error });
      return;
    }

    res.json({
      valid: true,
      appointment: validation.validated,
    });
  });

  // Explicit manual location geocoding proxy (Nominatim with caching, throttling, and strict validation)
  app.get('/api/geocode', async (req, res) => {
    const clientKey = `ip:${req.ip || 'unknown'}`;
    const rateCheck = geocodeRateLimiter.check(clientKey);
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSeconds));
      res.status(429).json({
        error: rateCheck.reason,
        retryAfterSeconds: rateCheck.retryAfterSeconds,
      });
      return;
    }

    const queryCheck = validateGeocodeQuery(req.query.q);
    if (!queryCheck.ok) {
      res.status(400).json({ error: queryCheck.error });
      return;
    }

    const lookupResult = await geocodeService.lookup(queryCheck.query);
    if (!lookupResult.ok) {
      res.status(lookupResult.status).json({ error: lookupResult.error });
      return;
    }

    res.json({
      latitude: lookupResult.data.latitude,
      longitude: lookupResult.data.longitude,
      displayName: lookupResult.data.displayName,
      cached: lookupResult.cached,
      attribution: '© OpenStreetMap contributors',
    });
  });

  app.post('/api/chat', async (req, res) => {
    try {
      let clientKey = `ip:${req.ip || 'unknown'}`;
      const authHeader = req.header('Authorization');
      if (authHeader) {
        try {
          const verifiedUser = await verifyFirebaseBearerToken(authHeader);
          if (verifiedUser?.uid) {
            clientKey = `uid:${verifiedUser.uid}`;
          }
        } catch {
          // Fall back to IP-based rate limiting if optional bearer token is invalid/expired
        }
      }

      const rateCheck = chatRateLimiter.check(clientKey);
      if (!rateCheck.allowed) {
        res.setHeader('Retry-After', String(rateCheck.retryAfterSeconds));
        return res.status(429).json({
          error: rateCheck.reason,
          retryAfterSeconds: rateCheck.retryAfterSeconds,
        });
      }

      const parsed = validateChatPayload(req.body);
      if (!parsed.ok) {
        return res.status(400).json({ error: parsed.error });
      }

      const ai =
        options.geminiClient !== undefined ? options.geminiClient : getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error:
            'The AI appointment assistant is unavailable because the server Gemini API key is not configured.',
        });
      }

      const conversationContents = [
        ...parsed.history.map((turn) => ({
          role: turn.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: turn.text }],
        })),
        {
          role: 'user',
          parts: [{ text: parsed.message }],
        },
      ];

      const PRIMARY_CHAT_MODEL = 'gemini-4-hydrogen';
      const FALLBACK_CHAT_MODEL = 'gemini-3.1-flash-lite';
      const baseDelayMs = Math.max(0, options.chatRetryDelayMs ?? 350);

      const attemptSequence: Array<{
        model: string;
        config: {
          systemInstruction: string;
          thinkingConfig?: { thinkingLevel: ThinkingLevel };
          httpOptions: { timeout: number };
        };
      }> = [
        {
          model: PRIMARY_CHAT_MODEL,
          config: {
            systemInstruction: HEALTHSYNC_ASSISTANT_INSTRUCTION,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            httpOptions: { timeout: 30_000 },
          },
        },
        {
          model: PRIMARY_CHAT_MODEL,
          config: {
            systemInstruction: HEALTHSYNC_ASSISTANT_INSTRUCTION,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            httpOptions: { timeout: 30_000 },
          },
        },
        {
          model: FALLBACK_CHAT_MODEL,
          config: {
            systemInstruction: HEALTHSYNC_ASSISTANT_INSTRUCTION,
            httpOptions: { timeout: 30_000 },
          },
        },
      ];

      let response: { text?: string } | undefined;
      let lastError: unknown;

      for (let idx = 0; idx < attemptSequence.length; idx += 1) {
        const current = attemptSequence[idx];
        try {
          response = await ai.models.generateContent({
            model: current.model,
            contents: conversationContents,
            config: current.config,
          });
          lastError = undefined;
          break;
        } catch (attemptError: unknown) {
          lastError = attemptError;
          if (idx < attemptSequence.length - 1 && isTransientGeminiError(attemptError)) {
            const backoffMs = baseDelayMs * Math.pow(2, idx);
            if (backoffMs > 0) {
              await new Promise((resolve) => setTimeout(resolve, backoffMs));
            }
            continue;
          }
          break;
        }
      }

      if (lastError !== undefined) {
        throw lastError;
      }

      const reply = response?.text?.trim();
      if (!reply) {
        return res.status(502).json({
          error: 'The AI assistant returned an empty response. Please try rephrasing your question.',
        });
      }

      return res.json({ reply });
    } catch (error: unknown) {
      const { status, name, safeMessage } = extractGeminiErrorDetails(error);
      console.error('Gemini /api/chat error:', { status, name, message: safeMessage });

      const lower = safeMessage.toLowerCase();

      if (
        status === 429 ||
        safeMessage.includes('429') ||
        lower.includes('quota') ||
        safeMessage.includes('RESOURCE_EXHAUSTED')
      ) {
        return res.status(429).json({
          error:
            'The AI assistant rate limit or free-tier quota is temporarily reached. You can still browse doctors, search nearby clinics, and book appointments directly.',
        });
      }

      if (
        status === 401 ||
        status === 403 ||
        (status === 400 && (lower.includes('api key') || safeMessage.includes('API_KEY_INVALID'))) ||
        safeMessage.includes('API_KEY_INVALID') ||
        safeMessage.includes('PERMISSION_DENIED') ||
        lower.includes('api key not valid') ||
        lower.includes('api key expired')
      ) {
        return res.status(502).json({
          error:
            'The server Gemini API key was rejected or lacks permission. Please verify GEMINI_API_KEY in Settings > Secrets.',
        });
      }

      if (status === 404 || safeMessage.includes('NOT_FOUND') || lower.includes('is not found')) {
        return res.status(502).json({
          error:
            'The configured Gemini assistant model was not found or is unavailable for this API key.',
        });
      }

      if (
        name === 'TimeoutError' ||
        name === 'AbortError' ||
        lower.includes('timeout') ||
        lower.includes('timed out') ||
        lower.includes('etimedout') ||
        lower.includes('fetch failed') ||
        lower.includes('econnreset') ||
        lower.includes('econnrefused') ||
        lower.includes('enotfound')
      ) {
        return res.status(504).json({
          error:
            'Unable to reach the Gemini service due to a network or timeout error. Please try again shortly.',
        });
      }

      if (status === 400) {
        return res.status(502).json({
          error:
            'The Gemini service rejected the assistant request format. Please try rephrasing your question.',
        });
      }

      if (
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        lower.includes('unavailable') ||
        lower.includes('high demand') ||
        lower.includes('service unavailable')
      ) {
        return res.status(503).json({
          error:
            'The Gemini AI service is temporarily experiencing high demand. Please try again in a moment.',
        });
      }

      return res.status(500).json({
        error: 'Unable to process your assistant request right now. Please try again shortly.',
      });
    }
  });

  // Reject unknown /api routes with JSON 404 before SPA fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (nodeEnv !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = options.distDir ?? resolveDistPath();
    app.use(express.static(distPath, { index: 'index.html' }));
    app.get('*', (req, res) => {
      if (path.extname(req.path)) {
        res.status(404).send('Asset not found.');
        return;
      }
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Application build not found. Run npm run build first.');
      }
    });
  }

  return app;
}

async function startServer() {
  const app = await createHealthSyncApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HealthSync server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VITEST) {
  startServer().catch((err) => {
    console.error('Failed to start HealthSync server:', err);
    process.exit(1);
  });
}
