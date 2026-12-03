# HealthSync — Healthcare Appointment Booking (Portfolio Demonstration)

HealthSync is a full-stack healthcare appointment scheduling web application created as a final-year B.Tech Computer Science (Artificial Intelligence) portfolio project.

> **Disclaimer:** HealthSync is strictly an academic portfolio demonstration. All doctors, clinic locations, and schedules are fictional demonstration data. This application is not a clinical medical service, does not claim HIPAA compliance, does not provide medical diagnoses or prescriptions, and must not be used to store real medical records or sensitive patient information.

## Technology Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Leaflet & React Leaflet (OpenStreetMap tiles)
- **Backend:** Node.js with Express (`server.ts`, modularized under `server/`)
- **Authentication:** Firebase Authentication (Google Sign-In + server-side Firebase ID token verification via `firebase-admin/auth`)
- **Database:** Cloud Firestore with hardened security rules (`firestore.rules`) and schema blueprint (`firebase-blueprint.json`)
- **Geocoding & Distance:** Server-side OpenStreetMap Nominatim proxy (`GET /api/geocode`) with TTL caching/throttling + Haversine straight-line distance utility
- **AI Assistant:** Server-side `@google/genai` (`gemini-4-hydrogen`) via rate-limited `POST /api/chat`

## Features

1. **Landing Page:** Responsive hero, clinic overview, Nearby Doctors spotlight, platform capabilities, workflow guide, and clear demonstration disclaimers.
2. **Patient Authentication & Profile Registration:** Secure Google Sign-In via Firebase Auth (`signInWithPopup`) with owner-only Firestore patient profile preferences and verified email matching.
3. **Doctor Directory:** Search and specialization filtering across five fictional specialists (Cardiology, Dermatology, General Medicine, Pediatrics, Orthopedics).
4. **Multi-City Nearby Doctors with Interactive Map:** Dual location search via optional browser GPS (`Use My Current Location`, never requested automatically and never redirected to another city) or manual city/area/PIN search (`GET /api/geocode`) across synthetic demonstration clinics in Bengaluru, Hyderabad, Vadodara, Mumbai, and Delhi, interactive Leaflet/OpenStreetMap view with distinct search/clinic markers and popups, filters by specialization, distance radius (`2 / 5 / 10 / 25 km`), and online booking availability, plus external Google Maps driving directions links.
5. **Live Slot Booking & Validation:** Date picker (today up to 60 days ahead) and time-slot selector backed by `/api/appointments/validate` (verifying Firebase ID token and booking window) plus Firestore `/bookedSlots` atomic `writeBatch` locks to prevent double-booking.
6. **Protected Patient Dashboard:** Real-time Firestore `onSnapshot` view of upcoming and previous/cancelled appointments, with inline cancellation (atomically releasing the slot) and demo visit completion.
7. **Non-Diagnostic AI Scheduling Assistant:** Rate-limited server-side Gemini chatbot that guides users through finding doctors, searching nearby clinics, booking slots, and cancellations while refusing medical diagnosis or medication advice.

## Local Installation & Running Instructions

### Prerequisites

- Node.js 20+ (tested on Node.js 22.23.5) and npm
- Java JDK 21+ (required only if running the local Firebase Firestore Emulator security test suite)
- A configured Firebase project (`firebase-applet-config.json`) with Google Sign-In enabled and `firestore.rules` deployed
- Optional for the AI Scheduling Assistant: `GEMINI_API_KEY` set in `.env` (server-side only)

### Development Setup (Windows & Linux/macOS)

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` (or create `.env` manually on Windows):
   - **Windows PowerShell:** `Copy-Item .env.example .env`
   - **Linux / macOS / Git Bash:** `cp .env.example .env`

   Configure optional/deployment server variables inside `.env` (never prefix private keys with `VITE_` and never commit real credentials):
   - `GEMINI_API_KEY` — optional Gemini API key for the scheduling assistant
   - `FIREBASE_SERVICE_ACCOUNT_JSON` — leave empty locally to use Application Default Credentials (ADC); required on external hosts like Render for Firebase Admin ID token verification
   - `NOMINATIM_CONTACT` — genuine project contact URL or email for OpenStreetMap Nominatim identification
   - `MAP_TILE_URL` / `MAP_TILE_ATTRIBUTION` — optional custom map tile template/attribution (defaults to `https://tile.openstreetmap.org/{z}/{x}/{y}.png`)

3. **Run the development server (Express + Vite middleware on port 3000):**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000` in your browser.

### Cross-Platform Production Build & Start (Windows, Linux & Render)

`package.json` uses `cross-env` in `"start"` (`cross-env NODE_ENV=production node dist/server.js`) so the same commands work identically in Windows PowerShell/CMD, Linux shells, and Render web services.

1. **Build the React frontend (`dist/`) and bundle the Node.js server (`dist/server.js`):**
   ```bash
   npm run build
   ```

2. **Start the production server:**
   ```bash
   npm run start
   ```
   On Render:
   1. Set **Build Command** to `npm install && npm run build` and **Start Command** to `npm run start` (`PORT` is automatically injected by Render; defaults to `3000` locally).
   2. In **Firebase Console → Project Settings → Service accounts**, generate a private key JSON for the same Firebase project configured in `firebase-applet-config.json`.
   3. In the Render dashboard (**Environment → Secret Files / Environment Variables**), add `FIREBASE_SERVICE_ACCOUNT_JSON` with the service account JSON string (never commit this value to your repository), alongside `GEMINI_API_KEY`, `NOMINATIM_CONTACT`, and optionally `MAP_TILE_URL`.
   4. In **Firebase Console → Authentication → Settings → Authorized domains**, add your deployed Render domain (e.g. `<your-service>.onrender.com`) so Google Sign-In popups work on the hosted domain.

   The server serves static assets from `dist/`, rejects unknown `/api/*` paths with JSON `404`, and falls back to `dist/index.html` for SPA routes.

### Verification & Security Tests

- **Type-check:** `npm run lint`
- **Lint Firestore rules:** `npx eslint firestore.rules`
- **Run nearby distance, tile config & location unit tests:** `npm run test:client`
- **Run server validation, geocoding queue/dedup, rate-limit, auth & SPA tests:** `npm run test:server`
- **Run Firestore Emulator security tests (requires JDK 21+ & Firebase CLI):** `npm run test:rules`

## Security & Privacy Notes

- `GEMINI_API_KEY` is accessed exclusively on the Node.js server in `server.ts`.
- Patient browser GPS coordinates are held solely in client memory for the active search session and are never persisted to Firestore or browser storage.
- `GET /api/geocode` enforces query validation, rate limiting, a shared serial `>= 1.1s` Nominatim request queue, concurrent query deduplication, TTL caching, and strict coordinate bounds checking without inventing fallback results or retrying HTTP 429/timeouts in loops.
- `POST /api/chat` enforces per-client sliding-window (12/min, 60/hr) and global hourly rate limits plus strict JSON schema/length validation.
- Protected backend routes (`/api/auth/me`, `/api/appointments/validate`) verify Firebase ID tokens via `firebase-admin/auth` (`verifyIdToken`) using `FIREBASE_SERVICE_ACCOUNT_JSON` (on Render/external hosts) or Application Default Credentials (locally), verify that `project_id` matches the app's Firebase project, require a verified email, and never trust client-supplied UIDs or emails.
- `firestore.rules` enforces owner-only reads/writes, authenticated email matching (`request.auth.token.email`), calendar & 60-day booking window checks against `request.time`, doctor metadata consistency, terminal status locking, and atomic `/bookedSlots/{slotKey}` synchronization.
