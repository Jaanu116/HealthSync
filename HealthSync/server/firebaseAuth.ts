import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import {
  applicationDefault,
  cert,
  getApp,
  getApps,
  initializeApp,
  type App,
  type AppOptions,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export interface AuthenticatedRequest extends Request {
  firebaseUser?: VerifiedFirebaseUser;
}

export function loadFirebaseProjectId(overrideProjectId?: string): string {
  if (overrideProjectId && overrideProjectId.trim() && overrideProjectId !== 'remixed-project-id') {
    return overrideProjectId.trim();
  }
  if (
    process.env.FIREBASE_PROJECT_ID &&
    process.env.FIREBASE_PROJECT_ID.trim() &&
    process.env.FIREBASE_PROJECT_ID !== 'remixed-project-id'
  ) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as { projectId?: string };
  if (!parsed.projectId || parsed.projectId === 'remixed-project-id') {
    throw new Error('Firebase projectId is not configured in firebase-applet-config.json.');
  }
  return parsed.projectId;
}

export function parseFirebaseServiceAccountJson(
  rawJson: string,
  expectedProjectId: string
): Required<ServiceAccount> {
  if (typeof rawJson !== 'string' || !rawJson.trim()) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must be a non-empty JSON string.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.trim());
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON contains invalid JSON.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must parse to a JSON object.');
  }

  const record = parsed as Record<string, unknown>;
  if (typeof record.type === 'string' && record.type !== 'service_account') {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must represent a service_account credential.');
  }

  const projectId =
    typeof record.project_id === 'string'
      ? record.project_id.trim()
      : typeof record.projectId === 'string'
        ? record.projectId.trim()
        : '';
  const clientEmail =
    typeof record.client_email === 'string'
      ? record.client_email.trim()
      : typeof record.clientEmail === 'string'
        ? record.clientEmail.trim()
        : '';
  const rawPrivateKey =
    typeof record.private_key === 'string'
      ? record.private_key
      : typeof record.privateKey === 'string'
        ? record.privateKey
        : '';

  if (!projectId) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is missing a valid project_id field.');
  }
  if (!clientEmail) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is missing a valid client_email field.');
  }
  if (!rawPrivateKey.trim()) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is missing a valid private_key field.');
  }

  if (projectId !== expectedProjectId) {
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT_JSON project_id does not match the configured Firebase project ID.'
    );
  }

  const privateKey = rawPrivateKey.replace(/\\n/g, '\n');

  return {
    projectId,
    clientEmail,
    privateKey,
  };
}

export function buildFirebaseAdminAppOptions(options?: {
  serviceAccountJson?: string;
  projectId?: string;
}): AppOptions {
  const projectId = loadFirebaseProjectId(options?.projectId);
  const rawServiceAccount =
    options && 'serviceAccountJson' in options
      ? options.serviceAccountJson
      : process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  if (typeof rawServiceAccount === 'string' && rawServiceAccount.trim().length > 0) {
    const serviceAccount = parseFirebaseServiceAccountJson(rawServiceAccount, projectId);
    return {
      credential: cert(serviceAccount),
      projectId,
    };
  }

  // Local development / Google Cloud fallback using Application Default Credentials
  return {
    credential: applicationDefault(),
    projectId,
  };
}

export function getFirebaseAdminApp(): App {
  if (getApps().length > 0) {
    return getApp();
  }
  return initializeApp(buildFirebaseAdminAppOptions());
}

function getFirebaseAdminAuth() {
  return getAuth(getFirebaseAdminApp());
}

export function extractBearerToken(authorizationHeader?: string): string | null {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') {
    return null;
  }
  const match = authorizationHeader.match(/^Bearer\s+([^\s]+)$/i);
  return match ? match[1] : null;
}

export async function verifyFirebaseBearerToken(
  authorizationHeader?: string
): Promise<VerifiedFirebaseUser | null> {
  const token = extractBearerToken(authorizationHeader);
  if (!token) {
    return null;
  }
  const decoded = await getFirebaseAdminAuth().verifyIdToken(token);
  return {
    uid: decoded.uid,
    email: typeof decoded.email === 'string' ? decoded.email : '',
    emailVerified: Boolean(decoded.email_verified),
  };
}

export interface FirebaseIdTokenVerifier {
  verifyIdToken: (
    token: string
  ) => Promise<{ uid: string; email?: string; email_verified?: boolean }>;
}

export function createRequireFirebaseAuth(
  getAuthImpl: () => FirebaseIdTokenVerifier = getFirebaseAdminAuth
) {
  return async function requireFirebaseAuthMiddleware(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const token = extractBearerToken(req.header('Authorization'));
    if (!token) {
      res.status(401).json({
        error: 'Authentication required. Missing Bearer Firebase ID token.',
      });
      return;
    }

    let auth: FirebaseIdTokenVerifier;
    try {
      auth = getAuthImpl();
    } catch (err) {
      console.error(
        'Firebase Admin configuration error:',
        err instanceof Error ? err.message : 'Unable to initialize Firebase Admin SDK.'
      );
      res.status(503).json({
        error: 'Firebase authentication service is not properly configured on the server.',
      });
      return;
    }

    try {
      const decoded = await auth.verifyIdToken(token);
      if (!decoded.email_verified || !decoded.email) {
        res.status(403).json({
          error: 'A verified email address is required for patient booking operations.',
        });
        return;
      }

      req.firebaseUser = {
        uid: decoded.uid,
        email: decoded.email,
        emailVerified: true,
      };
      next();
    } catch {
      res.status(401).json({
        error: 'Invalid or expired Firebase authentication token. Please sign in again.',
      });
    }
  };
}

export const requireFirebaseAuth = createRequireFirebaseAuth();
