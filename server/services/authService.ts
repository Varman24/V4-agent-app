import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { NextFunction, Request, Response } from 'express';

interface AppletFirebaseConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

const SERVICE_DIR = path.dirname(fileURLToPath(import.meta.url));

function loadFirebaseConfig(): AppletFirebaseConfig {
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(SERVICE_DIR, '../../firebase-applet-config.json'),
  ];
  const cfgPath = candidates.find((p) => fs.existsSync(p)) ?? candidates[0];
  const raw = fs.readFileSync(cfgPath, 'utf-8');
  return JSON.parse(raw) as AppletFirebaseConfig;
}

const firebaseConfig = loadFirebaseConfig();

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });

const adminAuth = getAuth(adminApp);

export interface AuthenticatedRequest extends Request {
  authUser?: {
    uid: string;
    email: string;
    emailVerified: boolean;
    name?: string;
    isBootstrapHod: boolean;
  };
}

export function getBootstrapHodEmail(): string {
  return (process.env.BOOTSTRAP_HOD_EMAIL || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim()
    .toLowerCase();
}

export function getEmailConfigStatus(): { configured: boolean } {
  const user = (process.env.GMAIL_USER || '').trim();
  const pass = (process.env.GMAIL_APP_PASSWORD || '').trim();
  return { configured: Boolean(user && pass) };
}

/**
 * Verifies Firebase ID token cryptographically (requires no IAM role).
 * Rejects unverified emails and missing/invalid bearer tokens.
 */
export async function requireVerifiedAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Authorization Bearer token.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Empty ID token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email || '').trim().toLowerCase();
    if (!email || !decoded.email_verified) {
      res.status(403).json({ error: 'A verified Google email is required to access V4.' });
      return;
    }

    const bootstrapHod = getBootstrapHodEmail();
    req.authUser = {
      uid: decoded.uid,
      email,
      emailVerified: Boolean(decoded.email_verified),
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
      isBootstrapHod: Boolean(bootstrapHod && email === bootstrapHod),
    };
    next();
  } catch (err) {
    console.error('Token verification failed:', err instanceof Error ? err.message : 'invalid token');
    res.status(401).json({ error: 'Invalid or expired sign-in token.' });
  }
}
