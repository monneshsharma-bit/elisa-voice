import crypto from 'crypto';
import fsSync from 'fs';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

function resolveProjectId(): string {
  const fromEnv = process.env.FIREBASE_PROJECT_ID?.trim();
  if (fromEnv) return fromEnv;
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(process.cwd(), '..', 'firebase-applet-config.json'),
  ];
  for (const file of candidates) {
    if (fsSync.existsSync(file)) {
      try {
        const parsed = JSON.parse(fsSync.readFileSync(file, 'utf-8')) as { projectId?: string };
        if (parsed?.projectId) return parsed.projectId.trim();
      } catch {
        // Ignore parse error
      }
    }
  }
  return '';
}

async function getGoogleCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (Object.keys(cachedCerts).length > 0 && now < certsExpiresAt) {
    return cachedCerts;
  }
  const res = await fetch(GOOGLE_CERTS_URL, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public certificates (${res.status})`);
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await res.json()) as Record<string, string>;
  certsExpiresAt = now + Math.max(300, maxAgeSec) * 1000;
  return cachedCerts;
}

function decodeBase64Url(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

export async function verifyFirebaseIdToken(
  token: string | null | undefined
): Promise<VerifiedFirebaseUser | null> {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;

  const projectId = resolveProjectId();
  if (!projectId) return null;

  try {
    const header = JSON.parse(decodeBase64Url(parts[0]).toString('utf-8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const certs = await getGoogleCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const signatureValid = verifier.verify(certPem, decodeBase64Url(parts[2]));
    if (!signatureValid) return null;

    const payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf-8')) as {
      iss?: string;
      aud?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (payload.aud !== projectId) return null;
    if (!payload.sub || typeof payload.sub !== 'string') return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 120) return null;

    return {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : '',
      emailVerified: payload.email_verified === true,
      name: typeof payload.name === 'string' ? payload.name : undefined,
      picture: typeof payload.picture === 'string' ? payload.picture : undefined,
    };
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request | { headers?: Record<string, string | string[] | undefined> }): string | null {
  const raw = req.headers?.authorization;
  const header = Array.isArray(raw) ? raw[0] : raw;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function isLocalDesktopLoopback(req: Request | { socket?: { remoteAddress?: string } }): boolean {
  if (process.env.ELISA_DESKTOP_APP !== '1') return false;
  const addr = req.socket?.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export async function resolveVerifiedCaller(req: Request): Promise<VerifiedFirebaseUser | null> {
  const token = extractBearerToken(req);
  if (!token) return null;
  return verifyFirebaseIdToken(token);
}

export async function requireVerifiedAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const user = await resolveVerifiedCaller(req);
  if (user && user.emailVerified) {
    (req as Request & { authUser?: VerifiedFirebaseUser }).authUser = user;
    next();
    return;
  }
  if (isLocalDesktopLoopback(req)) {
    next();
    return;
  }
  res.status(401).json({
    error:
      'Login Required! Please sign in with Google to upload files, analyze images, generate media, or use advanced AI tools.',
    code: 'AUTH_REQUIRED',
  });
}
