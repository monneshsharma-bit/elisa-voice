import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';
import fsSync from 'fs';
import fs from 'fs/promises';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  type LiveServerMessage,
} from '@google/genai';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  isLocalDesktopLoopback,
  requireVerifiedAuth,
  resolveVerifiedCaller,
  verifyFirebaseIdToken,
} from './server/firebaseAuthVerify.js';
import {
  MAX_MASK_UPLOAD_BYTES,
  MAX_PROMPT_LENGTH,
  checkPromptSafety,
  classifyGeminiImageError,
  deleteUserHistoryMetadata,
  getAllImageModelCandidates,
  getDailyQuotaStatus,
  getImageCapabilities,
  listUserHistoryMetadata,
  recordHistoryMetadata,
  recordVerifiedModelStatus,
  runGeminiImageOperation,
  validateImageDataUrl,
  verifyLiveImageQuota,
  type AttemptedModelDiagnostic,
  type ImageModelId,
  type SupportedOutputFormat,
} from './server/geminiImageService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT =
  path.basename(__dirname) === 'dist-server' ? path.resolve(__dirname, '..') : __dirname;

for (const candidate of [
  path.resolve(process.cwd(), '.env'),
  path.resolve(PROJECT_ROOT, '.env'),
  path.resolve(__dirname, '.env'),
  path.resolve(process.cwd(), '.env.txt'),
  path.resolve(process.cwd(), 'env.txt'),
  path.resolve(process.cwd(), 'env key.txt'),
]) {
  const current = process.env.GEMINI_API_KEY?.trim();
  if (!current || current === 'MY_GEMINI_API_KEY') {
    if (fsSync.existsSync(candidate)) {
      dotenv.config({ path: candidate, override: true });
      const afterDotenv = process.env.GEMINI_API_KEY?.trim();
      if (!afterDotenv || afterDotenv === 'MY_GEMINI_API_KEY') {
        const rawLines = fsSync
          .readFileSync(candidate, 'utf-8')
          .replace(/^\uFEFF/, '')
          .split(/\r?\n/)
          .map((l) => l.trim().replace(/^["']|["']$/g, ''))
          .filter((l) => l && !l.startsWith('#') && !l.includes('='));
        if (rawLines.length === 1 && rawLines[0].length > 20) {
          process.env.GEMINI_API_KEY = rawLines[0];
        }
      }
    }
  }
}

const PORT = Number(process.env.PORT) || 3000;
const DIST_DIR = process.env.ELISA_DIST_DIR
  ? path.resolve(process.env.ELISA_DIST_DIR)
  : path.resolve(PROJECT_ROOT, 'dist');
const HAS_BUILT_DIST = fsSync.existsSync(path.join(DIST_DIR, 'index.html'));
const IS_RUNNING_UNDER_TSX = process.execArgv.some((arg) => arg.includes('tsx'));
const IS_PRODUCTION =
  process.env.NODE_ENV === 'production' ||
  process.env.npm_lifecycle_event === 'start' ||
  (!IS_RUNNING_UNDER_TSX && HAS_BUILT_DIST);
let DATA_DIR = process.env.ELISA_DATA_DIR
  ? path.resolve(process.env.ELISA_DATA_DIR)
  : path.resolve(PROJECT_ROOT, '.data');
let SHARES_DIR = path.resolve(DATA_DIR, 'shares');

const PRIMARY_FAST_MODEL = 'gemini-3.5-flash-lite';
const PRIMARY_DEEP_MODEL = 'gemini-4-hydrogen';
const LIVE_VOICE_MODEL = 'gemini-4-live';
const IMAGE_GEN_MODEL =
  process.env.GEMINI_IMAGE_MODEL?.trim() || 'gemini-3.1-flash-lite-image';
const IMAGE_EDIT_MODEL =
  process.env.GEMINI_IMAGE_EDIT_MODEL?.trim() || 'gemini-nano-banana-3';
const VIDEO_GEN_MODEL = 'gemini-omni-1.2-flash';
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
const ALLOWED_GEMINI_MODELS = new Set([PRIMARY_FAST_MODEL, PRIMARY_DEEP_MODEL]);
const OPENAI_MODELS = new Set(['gpt-4o-mini', 'gpt-4o']);
const ANTHROPIC_MODELS = new Set(['claude-3-5-haiku-latest', 'claude-sonnet-4-20250514']);
const WORKSPACE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const SHARE_ID_RE = /^[a-zA-Z0-9_-]{8,32}$/;
const FALLBACK_PUBLIC_URL =
  'https://ais-pre-bv6os7lbuby3pfjjbnr5rg-452689178807.asia-northeast1.run.app';
const LISTEN_HOST = process.env.ELISA_HOST?.trim() || '0.0.0.0';
let geminiImageFreeTierCooldownUntil = 0;
let lastImageKeyFingerprint = '';
let cachedImageBetaClient: GoogleGenAI | null = null;
let cachedImageBetaKey = '';

// Secure per-user multi-turn image editing session map (never trust unverified client interaction IDs!)
const imageEditSessions = new Map<
  string,
  { interactionId: string; ownerKey: string; model: string; updatedAt: number }
>();

function pruneImageEditSessions(): void {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  for (const [sid, entry] of imageEditSessions.entries()) {
    if (entry.updatedAt < cutoff) imageEditSessions.delete(sid);
  }
}

function getCallerKey(req: Request): string {
  const user = (req as Request & { authUser?: { uid?: string; email?: string } }).authUser;
  if (user?.uid) return `uid:${user.uid}`;
  if (user?.email) return `email:${user.email}`;
  return `ip:${req.ip || 'local'}`;
}

function getImageKeyFingerprint(apiKey: string): string {
  return crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 12);
}

interface ChatAttachmentPayload {
  name: string;
  mimeType: string;
  content: string;
  isImage: boolean;
}

interface ChatMessagePayload {
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachmentPayload[];
}

interface WebSource {
  title: string;
  uri: string;
}

function loadEnvCandidates(): void {
  const candidates = [
    process.env.ELISA_ENV_PATH ? path.resolve(process.env.ELISA_ENV_PATH) : '',
    path.resolve(process.cwd(), '.env'),
    path.resolve(PROJECT_ROOT, '.env'),
    path.resolve(__dirname, '.env'),
    path.resolve(process.cwd(), '.env.txt'),
    path.resolve(process.cwd(), 'env.txt'),
    path.resolve(process.cwd(), 'env key.txt'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    const current = process.env.GEMINI_API_KEY?.trim();
    if (!current || current === 'MY_GEMINI_API_KEY') {
      if (fsSync.existsSync(candidate)) {
        dotenv.config({ path: candidate, override: true });
        const afterDotenv = process.env.GEMINI_API_KEY?.trim();
        if (!afterDotenv || afterDotenv === 'MY_GEMINI_API_KEY') {
          const rawLines = fsSync
            .readFileSync(candidate, 'utf-8')
            .replace(/^\uFEFF/, '')
            .split(/\r?\n/)
            .map((l) => l.trim().replace(/^["']|["']$/g, ''))
            .filter((l) => l && !l.startsWith('#') && !l.includes('='));
          if (rawLines.length === 1 && rawLines[0].length > 20) {
            process.env.GEMINI_API_KEY = rawLines[0];
          }
        }
      }
    }
  }
}

let cachedAiClient: GoogleGenAI | null = null;
let cachedAiKey = '';
let cachedTtsClient: GoogleGenAI | null = null;
let cachedTtsKey = '';
let cachedLiveClient: GoogleGenAI | null = null;
let cachedLiveKey = '';
let searchQuotaCooldownUntil = 0;

function resolveServerGeminiKey(): string | null {
  let apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    loadEnvCandidates();
    apiKey = process.env.GEMINI_API_KEY?.trim();
  }
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return apiKey;
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = resolveServerGeminiKey();
  if (!apiKey) return null;
  if (cachedAiClient && cachedAiKey === apiKey) {
    return cachedAiClient;
  }
  cachedAiKey = apiKey;
  cachedAiClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedAiClient;
}

function createGeminiImageBetaClient(): GoogleGenAI | null {
  const apiKey = resolveServerGeminiKey();
  if (!apiKey) return null;
  // Reset cooldown immediately if user upgrades / changes their API key!
  const fp = getImageKeyFingerprint(apiKey);
  if (fp !== lastImageKeyFingerprint) {
    lastImageKeyFingerprint = fp;
    geminiImageFreeTierCooldownUntil = 0;
  }
  if (cachedImageBetaClient && cachedImageBetaKey === apiKey) {
    return cachedImageBetaClient;
  }
  cachedImageBetaKey = apiKey;
  cachedImageBetaClient = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      timeout: 300_000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedImageBetaClient;
}

function createTtsClient(): GoogleGenAI | null {
  const apiKey = resolveServerGeminiKey();
  if (!apiKey) return null;
  if (cachedTtsClient && cachedTtsKey === apiKey) {
    return cachedTtsClient;
  }
  cachedTtsKey = apiKey;
  cachedTtsClient = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedTtsClient;
}

function createLiveGeminiClient(): GoogleGenAI | null {
  const apiKey = resolveServerGeminiKey();
  if (!apiKey) return null;
  if (cachedLiveClient && cachedLiveKey === apiKey) {
    return cachedLiveClient;
  }
  cachedLiveKey = apiKey;
  cachedLiveClient = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedLiveClient;
}

let cachedMediaBetaClient: GoogleGenAI | null = null;
let cachedMediaBetaKey = '';
function createMediaBetaClient(): GoogleGenAI | null {
  const apiKey = resolveServerGeminiKey();
  if (!apiKey) return null;
  if (cachedMediaBetaClient && cachedMediaBetaKey === apiKey) {
    return cachedMediaBetaClient;
  }
  cachedMediaBetaKey = apiKey;
  cachedMediaBetaClient = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      timeout: 300_000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedMediaBetaClient;
}

let cachedAudioClient: GoogleGenAI | null = null;
let cachedAudioKey = '';
function createAudioClient(): GoogleGenAI | null {
  const apiKey = resolveServerGeminiKey();
  if (!apiKey) return null;
  if (cachedAudioClient && cachedAudioKey === apiKey) {
    return cachedAudioClient;
  }
  cachedAudioKey = apiKey;
  cachedAudioClient = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedAudioClient;
}

type LanguageCode = 'auto' | 'en' | 'hi' | 'hinglish';

function buildLanguageDirective(lang: LanguageCode | undefined): string {
  if (lang === 'hi') {
    return 'Language Preference: Respond warmly and clearly in natural Hindi (use clean Devanagari Hindi for explanations, keeping technical terms clear).';
  }
  if (lang === 'en') {
    return 'Language Preference: Respond clearly and concisely in natural, fluent English.';
  }
  if (lang === 'hinglish') {
    return 'Language Preference: Respond in natural, friendly Hinglish (conversational Hindi + English in easy Roman script, e.g., "Haan bilkul, main check karti hoon").';
  }
  return 'Language Preference: Automatically match the user’s language (Hindi, English, or natural Hinglish) effortlessly and accurately.';
}

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const ipRateBuckets = new Map<string, number[]>();

function getClientIp(req: { ip?: string; headers?: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } }): string {
  const xff = req.headers?.['x-forwarded-for'];
  const firstForwarded = Array.isArray(xff) ? xff[0] : typeof xff === 'string' ? xff.split(',')[0] : '';
  return (firstForwarded || req.ip || req.socket?.remoteAddress || 'unknown').trim().slice(0, 80);
}

function checkAiRateLimit(ip: string): { allowed: boolean; retryAfterSec: number; remaining: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const recent = (ipRateBuckets.get(ip) ?? []).filter((ts) => ts > cutoff);

  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipRateBuckets.set(ip, recent);
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSec, remaining: 0 };
  }

  recent.push(now);
  ipRateBuckets.set(ip, recent);
  if (ipRateBuckets.size > 2000) {
    for (const [k, list] of ipRateBuckets.entries()) {
      const kept = list.filter((ts) => ts > cutoff);
      if (kept.length === 0) ipRateBuckets.delete(k);
      else ipRateBuckets.set(k, kept);
    }
  }
  return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, RATE_LIMIT_MAX_REQUESTS - recent.length) };
}

function aiRateLimitMiddleware(req: Request, res: Response, next: () => void): void {
  const ip = getClientIp(req);
  const status = checkAiRateLimit(ip);
  res.setHeader('X-RateLimit-Limit', String(RATE_LIMIT_MAX_REQUESTS));
  res.setHeader('X-RateLimit-Remaining', String(status.remaining));
  if (!status.allowed) {
    res.setHeader('Retry-After', String(status.retryAfterSec));
    res.status(429).json({
      error: `Rate limit exceeded: max ${RATE_LIMIT_MAX_REQUESTS} AI requests per minute per user. Please wait ${status.retryAfterSec}s.`,
      code: 'RATE_LIMIT_EXCEEDED',
      retryAfterSec: status.retryAfterSec,
    });
    return;
  }
  next();
}

function resolveWorkspacePath(workspaceId: string): string | null {
  if (!WORKSPACE_ID_RE.test(workspaceId)) return null;
  const target = path.resolve(DATA_DIR, `${workspaceId}.json`);
  if (!target.startsWith(DATA_DIR + path.sep)) return null;
  return target;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getSafeLocalRuntimeUrl(raw: string | undefined, defaultUrl: string): string | null {
  const candidate = (raw || defaultUrl).trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(candidate);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === '127.0.0.1' ||
        parsed.hostname === 'localhost' ||
        parsed.hostname === '::1')
    ) {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchOllamaModels(): Promise<{
  reachable: boolean;
  baseUrl: string;
  models: string[];
}> {
  const baseUrl = getSafeLocalRuntimeUrl(process.env.OLLAMA_BASE_URL, 'http://127.0.0.1:11434');
  if (!baseUrl) {
    return { reachable: false, baseUrl: 'http://127.0.0.1:11434', models: [] };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1100);
  try {
    const res = await fetch(`${baseUrl}/api/tags`, { signal: controller.signal });
    if (!res.ok) {
      return { reachable: false, baseUrl, models: [] };
    }
    const data = (await res.json()) as { models?: Array<{ name?: string }> };
    const models = Array.isArray(data.models)
      ? data.models.map((m) => (typeof m.name === 'string' ? m.name.trim() : '')).filter(Boolean).slice(0, 20)
      : [];
    return { reachable: true, baseUrl, models };
  } catch {
    return { reachable: false, baseUrl, models: [] };
  } finally {
    clearTimeout(timer);
  }
}

function stripSensitivePatterns(text: string): string {
  return text
    .replace(/\b(?:AIza[0-9A-Za-z\-_]{20,}|sk-[0-9A-Za-z\-_]{16,}|ghp_[0-9A-Za-z]{20,}|xox[baprs]-[0-9A-Za-z-]{12,})\b/g, '[REDACTED_SECRET]')
    .trim();
}

function scryptHashPassword(password: string, saltHex: string): Promise<string> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, saltHex, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey.toString('hex'));
    });
  });
}

function resolveSharePath(shareId: string): string | null {
  if (!SHARE_ID_RE.test(shareId)) return null;
  const target = path.resolve(SHARES_DIR, `${shareId}.json`);
  if (!target.startsWith(SHARES_DIR + path.sep)) return null;
  return target;
}

function getPublicAppUrl(req: Request): string {
  const reqHost = req.get('host')?.trim();
  if (
    reqHost &&
    !reqHost.startsWith('localhost') &&
    !reqHost.startsWith('127.0.0.1') &&
    !reqHost.startsWith('ais-dev-')
  ) {
    return `https://${reqHost}`;
  }

  const configured = process.env.APP_URL?.trim();
  const rawBase =
    configured && configured !== 'MY_APP_URL' && isSafeHttpUrl(configured)
      ? configured
      : reqHost
        ? `${req.protocol || 'https'}://${reqHost}`
        : FALLBACK_PUBLIC_URL;

  try {
    const parsed = new URL(rawBase);
    if (parsed.hostname.startsWith('ais-dev-')) {
      parsed.hostname = parsed.hostname.replace(/^ais-dev-/, 'ais-pre-');
      parsed.protocol = 'https:';
    }
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return FALLBACK_PUBLIC_URL;
    }
    return parsed.origin;
  } catch {
    return FALLBACK_PUBLIC_URL;
  }
}

async function startServer() {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.mkdir(SHARES_DIR, { recursive: true });
  } catch {
    DATA_DIR = path.resolve('/tmp', 'elisa-data');
    SHARES_DIR = path.resolve(DATA_DIR, 'shares');
    try {
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.mkdir(SHARES_DIR, { recursive: true });
    } catch {
      // Proceed even if local ephemeral filesystem is unavailable
    }
  }

  const app = express();
  app.set('trust proxy', 1);
  const extraAllowedOrigins = new Set(
    (process.env.ELISA_ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  app.use((req: Request, res: Response, next) => {
    const origin = req.headers.origin;
    const isAllowedOrigin =
      origin &&
      (origin === 'capacitor://localhost' ||
        origin === 'https://localhost' ||
        origin === 'http://localhost' ||
        origin.startsWith('http://localhost:') ||
        origin.startsWith('http://127.0.0.1') ||
        origin.startsWith('http://192.168.') ||
        origin.startsWith('http://10.') ||
        origin.startsWith('https://ais-') ||
        origin.endsWith('.netlify.app') ||
        origin.endsWith('.vercel.app') ||
        origin.endsWith('.web.app') ||
        origin.endsWith('.firebaseapp.com') ||
        extraAllowedOrigins.has(origin));
    if (isAllowedOrigin && origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Firebase-AppCheck');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '30mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'elisa-voice', timestamp: Date.now() });
  });

  app.get('/api/capabilities', (_req: Request, res: Response) => {
    const geminiConfigured = Boolean(resolveServerGeminiKey());
    res.json({
      authRequiredForAdvanced: process.env.ELISA_DESKTOP_APP !== '1',
      geminiConfigured,
      models: {
        chatFast: { id: PRIMARY_FAST_MODEL, available: geminiConfigured, paidNotice: false },
        chatDeep: { id: PRIMARY_DEEP_MODEL, available: geminiConfigured, paidNotice: false },
        imageGen: {
          id: IMAGE_GEN_MODEL,
          available: geminiConfigured,
          paidNotice: true,
          warning: 'Requires a billing-enabled Gemini API key. Costs vary per generated image.',
        },
        videoGen: {
          id: VIDEO_GEN_MODEL,
          available: geminiConfigured,
          paidNotice: true,
          warning: 'Requires a billing-enabled Gemini API key. Video generation carries per-second API cost.',
        },
        tts: { id: TTS_MODEL, available: geminiConfigured, paidNotice: false },
        transcribe: { id: TRANSCRIBE_MODEL, available: geminiConfigured, paidNotice: false },
        liveVoice: { id: LIVE_VOICE_MODEL, available: geminiConfigured, paidNotice: false },
        songStudio: { id: 'lyria-4', available: geminiConfigured, paidNotice: true },
        deepResearch: { id: PRIMARY_DEEP_MODEL, available: geminiConfigured, paidNotice: false },
      },
      guestAllowed: ['text-chat', 'general-questions'],
      registeredRequired: [
        'attachments',
        'image-analysis',
        'image-generation',
        'image-editing',
        'video-generation',
        'audio-generation',
        'advanced-voice',
        'deep-research',
        'document-generation',
        'code-projects',
        'maps',
        'jobs',
      ],
    });
  });

  app.get('/api/connectivity', async (req: Request, res: Response) => {
    const geminiConfigured = Boolean(
      process.env.GEMINI_API_KEY &&
        process.env.GEMINI_API_KEY.trim() !== '' &&
        process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY'
    );
    const ollama = await fetchOllamaModels();
    res.json({
      online: true,
      desktopMode: process.env.ELISA_DESKTOP_APP === '1',
      webSearchReady: geminiConfigured,
      localOllamaReady: ollama.reachable,
      localOllamaModels: ollama.models,
      serverSaveReady: true,
      publicUrl: getPublicAppUrl(req),
    });
  });

  app.get('/api/providers', async (_req: Request, res: Response) => {
    const geminiConfigured = Boolean(
      process.env.GEMINI_API_KEY &&
        process.env.GEMINI_API_KEY.trim() !== '' &&
        process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY'
    );
    const openaiConfigured = Boolean(process.env.OPENAI_API_KEY?.trim());
    const anthropicConfigured = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
    const ollama = await fetchOllamaModels();

    res.json({
      providers: [
        {
          id: 'gemini',
          name: 'Google Gemini',
          configured: geminiConfigured,
          phaseNotice: 'Free tier supported with Gemini key',
          models: [
            {
              id: PRIMARY_FAST_MODEL,
              label: 'Gemini 3.5 Flash Lite (Instant)',
              description: 'Fastest zero-think streaming for instant replies',
              available: geminiConfigured,
            },
            {
              id: PRIMARY_DEEP_MODEL,
              label: 'Gemini 4 Hydrogen',
              description: 'Deep reasoning, multimodal & live web search',
              available: geminiConfigured,
            },
          ],
        },
        {
          id: 'ollama',
          name: 'Local Open-Source AI (Ollama)',
          configured: ollama.reachable && ollama.models.length > 0,
          phaseNotice: ollama.reachable
            ? `${ollama.models.length} local model(s) ready offline at ${ollama.baseUrl}`
            : '100% Free offline local AI — start Ollama on 127.0.0.1:11434',
          models:
            ollama.models.length > 0
              ? ollama.models.map((name) => ({
                  id: `ollama:${name}`,
                  label: `Local: ${name}`,
                  description: 'Runs offline on your Windows PC via Ollama (no API key required)',
                  available: true,
                }))
              : [
                  {
                    id: 'ollama:llama3.2',
                    label: 'Local Ollama (Not Detected)',
                    description: 'Install Ollama from ollama.com and run a model locally',
                    available: false,
                  },
                ],
        },
        {
          id: 'openai',
          name: 'OpenAI GPT',
          configured: openaiConfigured,
          phaseNotice: openaiConfigured
            ? 'Connected via encrypted vault / server key'
            : 'Requires your own OpenAI API key (paid API)',
          models: [
            {
              id: 'gpt-4o-mini',
              label: 'GPT-4o Mini',
              description: 'Fast OpenAI chat & document model (uses your OpenAI key)',
              available: openaiConfigured,
            },
            {
              id: 'gpt-4o',
              label: 'GPT-4o',
              description: 'Flagship OpenAI multimodal reasoning (uses your OpenAI key)',
              available: openaiConfigured,
            },
          ],
        },
        {
          id: 'anthropic',
          name: 'Anthropic Claude',
          configured: anthropicConfigured,
          phaseNotice: anthropicConfigured
            ? 'Connected via encrypted vault / server key'
            : 'Requires your own Anthropic API key (paid API)',
          models: [
            {
              id: 'claude-3-5-haiku-latest',
              label: 'Claude 3.5 Haiku',
              description: 'Fast Anthropic chat & analysis (uses your Anthropic key)',
              available: anthropicConfigured,
            },
            {
              id: 'claude-sonnet-4-20250514',
              label: 'Claude Sonnet 4',
              description: 'Deep Anthropic coding & writing (uses your Anthropic key)',
              available: anthropicConfigured,
            },
          ],
        },
      ],
    });
  });

  app.post('/api/providers/test', async (req: Request, res: Response) => {
    const provider = String((req.body as { provider?: string })?.provider || req.query.provider || '');

    try {
      if (provider === 'gemini') {
        const ai = createGeminiClient();
        if (!ai) {
          res.json({ ok: false, message: 'No Gemini API key configured.' });
          return;
        }
        const reply = await ai.models.generateContent({
          model: PRIMARY_FAST_MODEL,
          contents: 'Reply with exactly OK',
          config: { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } },
        });
        res.json({
          ok: Boolean(reply.text),
          message: reply.text ? 'Google Gemini connected and responding.' : 'Gemini returned empty output.',
        });
        return;
      }

      if (provider === 'openai') {
        const key = process.env.OPENAI_API_KEY?.trim();
        if (!key) {
          res.json({ ok: false, message: 'No OpenAI API key stored in vault.' });
          return;
        }
        const r = await fetch('https://api.openai.com/v1/models', {
          headers: { Authorization: `Bearer ${key}` },
        });
        if (!r.ok) {
          res.json({ ok: false, message: `OpenAI rejected key (HTTP ${r.status}).` });
          return;
        }
        res.json({ ok: true, message: 'OpenAI API key verified.' });
        return;
      }

      if (provider === 'anthropic') {
        const key = process.env.ANTHROPIC_API_KEY?.trim();
        if (!key) {
          res.json({ ok: false, message: 'No Anthropic API key stored in vault.' });
          return;
        }
        const r = await fetch('https://api.anthropic.com/v1/models', {
          headers: {
            'x-api-key': key,
            'anthropic-version': '2023-06-01',
          },
        });
        if (!r.ok) {
          res.json({ ok: false, message: `Anthropic rejected key (HTTP ${r.status}).` });
          return;
        }
        res.json({ ok: true, message: 'Anthropic Claude API key verified.' });
        return;
      }

      if (provider === 'ollama' || provider === 'ollamaUrl') {
        const ollama = await fetchOllamaModels();
        res.json({
          ok: ollama.reachable,
          models: ollama.models,
          message: ollama.reachable
            ? `Ollama connected at ${ollama.baseUrl} (${ollama.models.length} models installed).`
            : `Ollama not reachable at ${ollama.baseUrl}. Start Ollama app and pull a model.`,
        });
        return;
      }

      if (provider === 'sd' || provider === 'sdUrl') {
        const sdUrl = getSafeLocalRuntimeUrl(process.env.SD_WEBUI_URL, 'http://127.0.0.1:7860');
        if (!sdUrl) {
          res.json({ ok: false, message: 'Local Stable Diffusion URL must use localhost or 127.0.0.1.' });
          return;
        }
        const r = await fetch(`${sdUrl}/sdapi/v1/sd-models`);
        res.json({
          ok: r.ok,
          message: r.ok
            ? `Local Stable Diffusion API reachable at ${sdUrl}.`
            : `Local Stable Diffusion API returned HTTP ${r.status}.`,
        });
        return;
      }

      res.status(400).json({ ok: false, message: 'Unknown provider.' });
    } catch (err: unknown) {
      res.json({
        ok: false,
        message: err instanceof Error ? err.message : 'Provider connection test failed.',
      });
    }
  });

  const lockFilePath = path.resolve(DATA_DIR, 'profile-lock.json');

  app.get('/api/profile-lock/status', async (_req: Request, res: Response) => {
    try {
      const raw = await fs.readFile(lockFilePath, 'utf-8');
      const parsed = JSON.parse(raw) as { hash?: string; salt?: string };
      res.json({ enabled: Boolean(parsed.hash && parsed.salt) });
    } catch {
      res.json({ enabled: false });
    }
  });

  app.post('/api/profile-lock/set', async (req: Request, res: Response) => {
    const body = req.body as { password?: string; currentPassword?: string };
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 4 || password.length > 128) {
      res.status(400).json({ error: 'Password must be 4 to 128 characters.' });
      return;
    }

    try {
      if (fsSync.existsSync(lockFilePath)) {
        const existingRaw = await fs.readFile(lockFilePath, 'utf-8');
        const existing = JSON.parse(existingRaw) as { hash?: string; salt?: string };
        if (existing.hash && existing.salt) {
          const currentPwd = typeof body.currentPassword === 'string' ? body.currentPassword : '';
          const candidateHash = await scryptHashPassword(currentPwd, existing.salt);
          const a = Buffer.from(candidateHash, 'hex');
          const b = Buffer.from(existing.hash, 'hex');
          if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
            res.status(403).json({ error: 'Current password is incorrect.' });
            return;
          }
        }
      }

      const salt = crypto.randomBytes(16).toString('hex');
      const hash = await scryptHashPassword(password, salt);
      await fs.writeFile(
        lockFilePath,
        JSON.stringify({ salt, hash, updatedAt: Date.now() }),
        'utf-8'
      );
      res.json({ enabled: true });
    } catch {
      res.status(500).json({ error: 'Failed to save profile lock.' });
    }
  });

  app.post('/api/profile-lock/verify', async (req: Request, res: Response) => {
    const password = typeof (req.body as { password?: string })?.password === 'string'
      ? (req.body as { password: string }).password
      : '';
    try {
      const raw = await fs.readFile(lockFilePath, 'utf-8');
      const parsed = JSON.parse(raw) as { hash?: string; salt?: string };
      if (!parsed.hash || !parsed.salt) {
        res.json({ valid: true, enabled: false });
        return;
      }
      const candidateHash = await scryptHashPassword(password, parsed.salt);
      const a = Buffer.from(candidateHash, 'hex');
      const b = Buffer.from(parsed.hash, 'hex');
      const valid = a.length === b.length && crypto.timingSafeEqual(a, b);
      if (!valid) {
        res.status(403).json({ valid: false, error: 'Incorrect password.' });
        return;
      }
      res.json({ valid: true, enabled: true });
    } catch {
      res.json({ valid: true, enabled: false });
    }
  });

  app.post('/api/profile-lock/remove', async (req: Request, res: Response) => {
    const body = (req.body || {}) as { password?: string; currentPassword?: string };
    const password =
      typeof body.currentPassword === 'string'
        ? body.currentPassword
        : typeof body.password === 'string'
          ? body.password
          : '';
    try {
      if (fsSync.existsSync(lockFilePath)) {
        const raw = await fs.readFile(lockFilePath, 'utf-8');
        const parsed = JSON.parse(raw) as { hash?: string; salt?: string };
        if (parsed.hash && parsed.salt) {
          const candidateHash = await scryptHashPassword(password, parsed.salt);
          const a = Buffer.from(candidateHash, 'hex');
          const b = Buffer.from(parsed.hash, 'hex');
          if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
            res.status(403).json({ error: 'Current password is incorrect.' });
            return;
          }
        }
        await fs.unlink(lockFilePath);
      }
      res.json({ enabled: false });
    } catch {
      res.status(500).json({ error: 'Failed to remove profile lock.' });
    }
  });

  // Server-side workspace persistence endpoints (Save & Load)
  app.get('/api/workspace/:workspaceId', async (req: Request, res: Response) => {
    const workspaceId = String(req.params.workspaceId || '');
    const filePath = resolveWorkspacePath(workspaceId);
    if (!filePath) {
      res.status(400).json({ error: 'Invalid workspace identifier.' });
      return;
    }
    try {
      const raw = await fs.readFile(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      res.json({
        conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
        userProfile: parsed.userProfile ?? null,
        libraryVisuals: Array.isArray(parsed.libraryVisuals) ? parsed.libraryVisuals : [],
        scheduledTasks: Array.isArray(parsed.scheduledTasks) ? parsed.scheduledTasks : [],
        pluginSettings:
          parsed.pluginSettings && typeof parsed.pluginSettings === 'object'
            ? parsed.pluginSettings
            : null,
        sidebarPrefs:
          parsed.sidebarPrefs && typeof parsed.sidebarPrefs === 'object'
            ? parsed.sidebarPrefs
            : null,
        updatedAt: parsed.updatedAt ?? null,
      });
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        res.json({
          conversations: [],
          userProfile: null,
          libraryVisuals: [],
          scheduledTasks: [],
          pluginSettings: null,
          sidebarPrefs: null,
          updatedAt: null,
        });
        return;
      }
      res.status(500).json({ error: 'Failed to load saved workspace data.' });
    }
  });

  app.put('/api/workspace/:workspaceId', async (req: Request, res: Response) => {
    const workspaceId = String(req.params.workspaceId || '');
    const filePath = resolveWorkspacePath(workspaceId);
    if (!filePath) {
      res.status(400).json({ error: 'Invalid workspace identifier.' });
      return;
    }

    const body = req.body as {
      conversations?: unknown;
      userProfile?: unknown;
      libraryVisuals?: unknown;
      scheduledTasks?: unknown;
      pluginSettings?: unknown;
      sidebarPrefs?: unknown;
    };

    if (!Array.isArray(body.conversations)) {
      res.status(400).json({ error: 'Conversations array is required.' });
      return;
    }

    const payload = {
      conversations: body.conversations.slice(0, 200),
      userProfile:
        body.userProfile && typeof body.userProfile === 'object' ? body.userProfile : null,
      libraryVisuals: Array.isArray(body.libraryVisuals) ? body.libraryVisuals.slice(0, 100) : [],
      scheduledTasks: Array.isArray(body.scheduledTasks) ? body.scheduledTasks.slice(0, 50) : [],
      pluginSettings:
        body.pluginSettings && typeof body.pluginSettings === 'object' ? body.pluginSettings : null,
      sidebarPrefs:
        body.sidebarPrefs && typeof body.sidebarPrefs === 'object' ? body.sidebarPrefs : null,
      updatedAt: Date.now(),
    };

    try {
      const tmpPath = `${filePath}.${Date.now()}.tmp`;
      await fs.writeFile(tmpPath, JSON.stringify(payload), 'utf-8');
      await fs.rename(tmpPath, filePath);
      res.json({ saved: true, updatedAt: payload.updatedAt });
    } catch {
      res.status(500).json({ error: 'Failed to save workspace data.' });
    }
  });

  // Public shareable conversation snapshots (accessible worldwide without login)
  app.post('/api/shares', async (req: Request, res: Response) => {
    const body = req.body as {
      title?: unknown;
      model?: unknown;
      messages?: unknown;
    };

    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      res.status(400).json({ error: 'Cannot share an empty conversation.' });
      return;
    }

    const sanitizedMessages = body.messages.slice(0, 100).map((rawMsg, index) => {
      const m = (rawMsg && typeof rawMsg === 'object' ? rawMsg : {}) as Record<string, unknown>;
      const role = m.role === 'assistant' ? 'assistant' : 'user';
      const content = typeof m.content === 'string' ? m.content.slice(0, 32000) : '';
      const sources = Array.isArray(m.sources)
        ? m.sources
            .slice(0, 12)
            .filter(
              (s): s is WebSource =>
                Boolean(s && typeof s === 'object') &&
                typeof (s as WebSource).uri === 'string' &&
                isSafeHttpUrl((s as WebSource).uri)
            )
            .map((s) => ({
              uri: s.uri,
              title: typeof s.title === 'string' && s.title.trim() ? s.title.trim().slice(0, 140) : s.uri,
            }))
        : undefined;

      return {
        id: typeof m.id === 'string' ? m.id.slice(0, 64) : `shared-${index}`,
        role,
        content,
        createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
        model: typeof m.model === 'string' ? m.model.slice(0, 64) : undefined,
        webSearchUsed: Boolean(m.webSearchUsed),
        sources: sources && sources.length > 0 ? sources : undefined,
      };
    });

    const shareId = crypto.randomBytes(8).toString('base64url').slice(0, 12);
    const filePath = resolveSharePath(shareId);
    if (!filePath) {
      res.status(500).json({ error: 'Failed to allocate share link.' });
      return;
    }

    const shareDoc = {
      id: shareId,
      title:
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 120)
          : 'Shared ELISA Conversation',
      model: typeof body.model === 'string' ? body.model.slice(0, 64) : 'gemini-4-hydrogen',
      createdAt: Date.now(),
      messages: sanitizedMessages,
    };

    try {
      await fs.writeFile(filePath, JSON.stringify(shareDoc), 'utf-8');
      const publicOrigin = getPublicAppUrl(req);
      res.status(201).json({
        id: shareId,
        url: `${publicOrigin}/?share=${encodeURIComponent(shareId)}`,
        createdAt: shareDoc.createdAt,
      });
    } catch {
      res.status(500).json({ error: 'Failed to publish shared conversation.' });
    }
  });

  app.get('/api/shares/:shareId', async (req: Request, res: Response) => {
    const shareId = String(req.params.shareId || '');
    const filePath = resolveSharePath(shareId);
    if (!filePath) {
      res.status(400).json({ error: 'Invalid share link identifier.' });
      return;
    }

    try {
      const raw = await fs.readFile(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      res.json(parsed);
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        res.status(404).json({ error: 'This shared conversation was not found or expired.' });
        return;
      }
      res.status(500).json({ error: 'Failed to load shared conversation.' });
    }
  });

  app.post('/api/chat', aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const body = req.body as {
      messages?: ChatMessagePayload[];
      model?: string;
      systemInstruction?: string;
      userName?: string;
      language?: LanguageCode;
      webSearch?: boolean;
      urlContext?: boolean;
      deepResearch?: boolean;
      memories?: Array<{ category?: string; content?: string }>;
    };

    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      res.status(400).json({ error: 'Messages array is required.', code: 'INVALID_REQUEST' });
      return;
    }

    // Strict server-side Guest vs Logged-in access enforcement
    const hasRestrictedPayload =
      Boolean(body.deepResearch) ||
      body.messages.some(
        (m) =>
          Array.isArray(m.attachments) &&
          m.attachments.length > 0 &&
          m.attachments.some((a) => typeof a?.content === 'string' && a.content.trim().length > 0)
      );

    if (hasRestrictedPayload) {
      const caller = await resolveVerifiedCaller(req);
      const allowed = Boolean((caller && caller.emailVerified) || isLocalDesktopLoopback(req));
      if (!allowed) {
        res.status(401).json({
          error:
            'Login Required! Please sign in with Google to upload files, analyze images, use Deep Research, or access advanced AI tools.',
          code: 'AUTH_REQUIRED',
        });
        return;
      }
    }

    const requestedModel = typeof body.model === 'string' ? body.model.trim() : PRIMARY_FAST_MODEL;
    const isOllama = requestedModel.startsWith('ollama:');
    const isOpenAI = OPENAI_MODELS.has(requestedModel);
    const isAnthropic = ANTHROPIC_MODELS.has(requestedModel);

    const cleanUserName =
      typeof body.userName === 'string' &&
      body.userName.trim().length > 0 &&
      body.userName.trim().toLowerCase() !== 'workspace user'
        ? body.userName.trim().slice(0, 48)
        : '';

    const baseSystem =
      typeof body.systemInstruction === 'string' && body.systemInstruction.trim().length > 0
        ? body.systemInstruction.trim().slice(0, 3600)
        : 'You are ELISA, a warm, fast, helpful, and precise female AI assistant on ELISA-VOICE. Reply directly and clearly with clean Markdown and fenced code blocks where useful. Never claim you are strictly text-only or tell users to copy prompts into Bing Image Creator, Midjourney, or DALL-E; ELISA-VOICE includes built-in Create Image and Edit Image features in the Tools menu and Images & Video Studio.';

    const memoryLines = Array.isArray(body.memories)
      ? body.memories
          .slice(0, 20)
          .map((m) => {
            const text = typeof m?.content === 'string' ? stripSensitivePatterns(m.content).slice(0, 260) : '';
            const cat = typeof m?.category === 'string' ? m.category.slice(0, 24) : 'fact';
            return text ? `- [${cat}] ${text}` : '';
          })
          .filter(Boolean)
      : [];

    const memoryBlock =
      memoryLines.length > 0
        ? `\n\nSaved User Memory (apply naturally when relevant):\n${memoryLines.join('\n')}`
        : '';

    const langBlock = `\n\n${buildLanguageDirective(body.language)}`;

    const sanitizedSystem = (cleanUserName
      ? `${baseSystem}\n\nPersonalization: The user's name is "${cleanUserName}". Always remember their name and address "${cleanUserName}" naturally by name (for example, greeting them warmly as "${cleanUserName}") when appropriate.`
      : baseSystem) + langBlock + memoryBlock;

    const initSse = () => {
      res.socket?.setNoDelay?.(true);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
      res.write(': connected\n\n');
    };

    let clientDisconnected = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
      }
    });

    // 1. Route to Local Open-Source AI (Ollama)
    if (isOllama) {
      const ollamaModel = requestedModel.slice('ollama:'.length).trim() || 'llama3.2';
      const baseUrl = getSafeLocalRuntimeUrl(process.env.OLLAMA_BASE_URL, 'http://127.0.0.1:11434');
      if (!baseUrl) {
        res.status(400).json({ error: 'Invalid local Ollama URL (must be localhost / 127.0.0.1).' });
        return;
      }

      initSse();
      try {
        const ollamaMessages: Array<{ role: string; content: string; images?: string[] }> = [
          { role: 'system', content: sanitizedSystem },
        ];
        for (const msg of body.messages.slice(-16)) {
          const textParts: string[] = [];
          const images: string[] = [];
          if (Array.isArray(msg.attachments)) {
            for (const att of msg.attachments.slice(0, 4)) {
              if (att.isImage && typeof att.content === 'string') {
                const b64 = att.content.includes(',') ? att.content.split(',')[1] : att.content;
                if (b64) images.push(b64);
              } else if (!att.isImage && typeof att.content === 'string') {
                textParts.push(`[Attached file: ${att.name}]\n\`\`\`\n${att.content.slice(0, 24000)}\n\`\`\``);
              }
            }
          }
          if (typeof msg.content === 'string' && msg.content.trim()) {
            textParts.push(msg.content);
          }
          ollamaMessages.push({
            role: msg.role === 'assistant' ? 'assistant' : 'user',
            content: textParts.join('\n\n') || ' ',
            ...(images.length > 0 ? { images } : {}),
          });
        }

        const upstream = await fetch(`${baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: ollamaModel, messages: ollamaMessages, stream: true }),
        });

        if (!upstream.ok || !upstream.body) {
          const errBody = await upstream.text().catch(() => '');
          throw new Error(
            errBody || `Ollama returned HTTP ${upstream.status}. Run "ollama pull ${ollamaModel}" and retry.`
          );
        }

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        let totalTokens = 0;

        while (!clientDisconnected) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split('\n');
          buf = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const parsed = JSON.parse(line) as {
                message?: { content?: string };
                error?: string;
                done?: boolean;
                eval_count?: number;
                prompt_eval_count?: number;
              };
              if (parsed.error) throw new Error(parsed.error);
              if (parsed.message?.content) {
                res.write(`data: ${JSON.stringify({ text: parsed.message.content })}\n\n`);
              }
              if (parsed.done) {
                totalTokens = (parsed.prompt_eval_count ?? 0) + (parsed.eval_count ?? 0);
              }
            } catch (e) {
              if (e instanceof Error && !e.message.includes('JSON')) throw e;
            }
          }
        }

        if (!clientDisconnected && !res.writableEnded) {
          res.write(
            `data: ${JSON.stringify({
              done: true,
              usage: totalTokens > 0 ? { promptTokens: 0, outputTokens: 0, totalTokens } : undefined,
              webSearchUsed: false,
            })}\n\n`
          );
        }
      } catch (err: unknown) {
        if (!clientDisconnected && !res.writableEnded) {
          res.write(
            `data: ${JSON.stringify({
              error:
                err instanceof Error
                  ? `Local Ollama error: ${err.message}`
                  : 'Unable to reach local Ollama server at 127.0.0.1:11434.',
            })}\n\n`
          );
        }
      } finally {
        if (!res.writableEnded) res.end();
      }
      return;
    }

    // 2. Route to OpenAI GPT (User Key Required)
    if (isOpenAI) {
      const openaiKey = process.env.OPENAI_API_KEY?.trim();
      if (!openaiKey) {
        res.status(503).json({
          error: 'OpenAI API key is not configured. Add your OpenAI API key inside Settings > API Keys (Windows DPAPI Vault).',
          code: 'API_KEY_NOT_CONFIGURED',
        });
        return;
      }

      initSse();
      try {
        const openaiMessages: Array<{ role: string; content: unknown }> = [
          { role: 'system', content: sanitizedSystem },
        ];
        for (const msg of body.messages.slice(-16)) {
          const contentBlocks: Array<Record<string, unknown>> = [];
          if (Array.isArray(msg.attachments)) {
            for (const att of msg.attachments.slice(0, 5)) {
              if (att.isImage && typeof att.content === 'string') {
                contentBlocks.push({ type: 'image_url', image_url: { url: att.content } });
              } else if (!att.isImage && typeof att.content === 'string') {
                contentBlocks.push({
                  type: 'text',
                  text: `[Attached file: ${att.name}]\n\`\`\`\n${att.content.slice(0, 30000)}\n\`\`\``,
                });
              }
            }
          }
          if (typeof msg.content === 'string' && msg.content.trim()) {
            contentBlocks.push({ type: 'text', text: msg.content });
          }
          openaiMessages.push({
            role: msg.role === 'assistant' ? 'assistant' : 'user',
            content:
              contentBlocks.length === 1 && contentBlocks[0].type === 'text'
                ? contentBlocks[0].text
                : contentBlocks,
          });
        }

        const upstream = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${openaiKey}`,
          },
          body: JSON.stringify({
            model: requestedModel,
            messages: openaiMessages,
            stream: true,
          }),
        });

        if (!upstream.ok || !upstream.body) {
          const errText = await upstream.text().catch(() => '');
          throw new Error(`OpenAI API error (${upstream.status}): ${errText.slice(0, 220)}`);
        }

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        while (!clientDisconnected) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split('\n');
          buf = lines.pop() ?? '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const rawData = trimmed.slice(5).trim();
            if (rawData === '[DONE]') continue;
            try {
              const parsed = JSON.parse(rawData) as {
                choices?: Array<{ delta?: { content?: string } }>;
              };
              const delta = parsed.choices?.[0]?.delta?.content;
              if (delta) {
                res.write(`data: ${JSON.stringify({ text: delta })}\n\n`);
              }
            } catch {
              // Ignore partial chunk
            }
          }
        }
        if (!clientDisconnected && !res.writableEnded) {
          res.write(`data: ${JSON.stringify({ done: true, webSearchUsed: false })}\n\n`);
        }
      } catch (err: unknown) {
        if (!clientDisconnected && !res.writableEnded) {
          res.write(
            `data: ${JSON.stringify({
              error: err instanceof Error ? err.message : 'OpenAI request failed.',
            })}\n\n`
          );
        }
      } finally {
        if (!res.writableEnded) res.end();
      }
      return;
    }

    // 3. Route to Anthropic Claude (User Key Required)
    if (isAnthropic) {
      const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim();
      if (!anthropicKey) {
        res.status(503).json({
          error: 'Anthropic API key is not configured. Add your Anthropic key inside Settings > API Keys (Windows DPAPI Vault).',
          code: 'API_KEY_NOT_CONFIGURED',
        });
        return;
      }

      initSse();
      try {
        const claudeMessages: Array<{ role: 'user' | 'assistant'; content: unknown }> = [];
        for (const msg of body.messages.slice(-16)) {
          const blocks: Array<Record<string, unknown>> = [];
          if (Array.isArray(msg.attachments)) {
            for (const att of msg.attachments.slice(0, 5)) {
              if (att.isImage && typeof att.content === 'string' && att.mimeType.startsWith('image/')) {
                const b64 = att.content.includes(',') ? att.content.split(',')[1] : att.content;
                if (b64) {
                  blocks.push({
                    type: 'image',
                    source: { type: 'base64', media_type: att.mimeType, data: b64 },
                  });
                }
              } else if (!att.isImage && typeof att.content === 'string') {
                blocks.push({
                  type: 'text',
                  text: `[Attached file: ${att.name}]\n\`\`\`\n${att.content.slice(0, 30000)}\n\`\`\``,
                });
              }
            }
          }
          if (typeof msg.content === 'string' && msg.content.trim()) {
            blocks.push({ type: 'text', text: msg.content });
          }
          claudeMessages.push({
            role: msg.role === 'assistant' ? 'assistant' : 'user',
            content: blocks.length > 0 ? blocks : [{ type: 'text', text: ' ' }],
          });
        }

        const upstream = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': anthropicKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: requestedModel,
            max_tokens: 4096,
            system: sanitizedSystem,
            messages: claudeMessages,
            stream: true,
          }),
        });

        if (!upstream.ok || !upstream.body) {
          const errText = await upstream.text().catch(() => '');
          throw new Error(`Anthropic API error (${upstream.status}): ${errText.slice(0, 220)}`);
        }

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        while (!clientDisconnected) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split('\n');
          buf = lines.pop() ?? '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            try {
              const parsed = JSON.parse(trimmed.slice(5).trim()) as {
                type?: string;
                delta?: { text?: string };
              };
              if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
                res.write(`data: ${JSON.stringify({ text: parsed.delta.text })}\n\n`);
              }
            } catch {
              // Ignore partial chunk
            }
          }
        }
        if (!clientDisconnected && !res.writableEnded) {
          res.write(`data: ${JSON.stringify({ done: true, webSearchUsed: false })}\n\n`);
        }
      } catch (err: unknown) {
        if (!clientDisconnected && !res.writableEnded) {
          res.write(
            `data: ${JSON.stringify({
              error: err instanceof Error ? err.message : 'Anthropic Claude request failed.',
            })}\n\n`
          );
        }
      } finally {
        if (!res.writableEnded) res.end();
      }
      return;
    }

    // 4. Default Route: Google Gemini
    const ai = createGeminiClient();
    if (!ai) {
      const envHint = process.env.ELISA_DESKTOP_APP === '1'
        ? 'Open Settings > API Keys to store your Gemini key in Windows DPAPI Vault, or switch to a Local Ollama model.'
        : process.env.ELISA_ENV_PATH
          ? `Add GEMINI_API_KEY="your_key" inside "${process.env.ELISA_ENV_PATH}" and restart ELISA-VOICE.`
          : process.env.K_SERVICE || (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL')
            ? 'Add GEMINI_API_KEY in Settings > Secrets to enable live AI responses.'
            : 'Create a .env file in the project folder with GEMINI_API_KEY="your_key" (get one at https://aistudio.google.com/apikey) and restart START-WEBSITE.bat.';
      res.status(503).json({
        error: `Google Gemini API credentials are not configured on the server. ${envHint}`,
        code: 'API_KEY_NOT_CONFIGURED',
      });
      return;
    }

    const normalizedRequested =
      requestedModel === 'gemini-3.1-flash-lite' ? PRIMARY_FAST_MODEL : requestedModel;
    const model = ALLOWED_GEMINI_MODELS.has(normalizedRequested)
      ? normalizedRequested
      : PRIMARY_FAST_MODEL;

    const contents = body.messages.slice(-16).map((msg) => {
      const parts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [];

      if (Array.isArray(msg.attachments)) {
        for (const att of msg.attachments.slice(0, 6)) {
          if (typeof att.content === 'string' && att.content.startsWith('data:')) {
            const commaIdx = att.content.indexOf(',');
            const header = commaIdx >= 0 ? att.content.slice(5, commaIdx) : '';
            const mimeFromHeader = header.split(';')[0]?.trim();
            const resolvedMime = (mimeFromHeader || att.mimeType || '').toLowerCase();
            const base64 = commaIdx >= 0 ? att.content.slice(commaIdx + 1) : '';
            const supportsInline =
              resolvedMime.startsWith('image/') ||
              resolvedMime.startsWith('audio/') ||
              resolvedMime.startsWith('video/') ||
              resolvedMime === 'application/pdf';
            if (base64 && supportsInline) {
              parts.push({
                inlineData: {
                  mimeType: resolvedMime,
                  data: base64,
                },
              });
              parts.push({
                text: `[Attached media/file: ${att.name} (${resolvedMime})]`,
              });
            }
          } else if (att.isImage && typeof att.content === 'string' && att.mimeType.startsWith('image/')) {
            const base64 = att.content.includes(',') ? att.content.split(',')[1] : att.content;
            if (base64) {
              parts.push({
                inlineData: {
                  mimeType: att.mimeType,
                  data: base64,
                },
              });
            }
          } else if (!att.isImage && typeof att.content === 'string' && att.content.trim()) {
            parts.push({
              text: `[Attached document: ${att.name}]\n\`\`\`\n${att.content.slice(0, 45000)}\n\`\`\`\nPlease answer accurately based on the contents of this attached file and the user's message.`,
            });
          }
        }
      }

      if (typeof msg.content === 'string' && msg.content.trim().length > 0) {
        parts.push({ text: msg.content });
      } else if (parts.length > 0) {
        parts.push({
          text: 'Please analyze the attached file(s) and explain clearly.',
        });
      } else {
        parts.push({ text: ' ' });
      }

      return {
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts,
      };
    });

    initSse();

    const lastUserText =
      [...body.messages]
        .reverse()
        .find((m) => m.role === 'user')?.content
        ?.trim() ?? '';
    const hasUrl = /https?:\/\/\S+/i.test(lastUserText);
    const wantsLiveWeb =
      hasUrl ||
      /\b(today|latest|news|weather|price|rate|score|current|live|search|online|2025|2026|aaj|taaza|khabar|mausam|bhav)\b/i.test(
        lastUserText
      );

    const activeTools: Array<Record<string, unknown>> = [];
    if (body.webSearch !== false && wantsLiveWeb && Date.now() > searchQuotaCooldownUntil) {
      activeTools.push({ googleSearch: {} });
    }
    if (body.urlContext !== false && hasUrl && Date.now() > searchQuotaCooldownUntil) {
      activeTools.push({ urlContext: {} });
    }

    const runStreamPass = async (targetModel: string, withTools: boolean) => {
      const config: Record<string, unknown> = {
        systemInstruction: sanitizedSystem,
        thinkingConfig: {
          thinkingLevel:
            targetModel === PRIMARY_FAST_MODEL ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
        },
        ...(withTools && activeTools.length > 0 ? { tools: activeTools } : {}),
      };
      const stream = await ai.models.generateContentStream({
        model: targetModel,
        contents,
        config,
      });

      let usageMetadata: Record<string, number> | undefined;
      const sourceMap = new Map<string, WebSource>();
      let emittedAnyText = false;

      for await (const chunk of stream) {
        if (clientDisconnected) {
          break;
        }
        const delta = chunk.text;
        if (delta) {
          emittedAnyText = true;
          res.write(`data: ${JSON.stringify({ text: delta })}\n\n`);
        }

        const groundingChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (Array.isArray(groundingChunks)) {
          for (const gc of groundingChunks) {
            const uri = gc?.web?.uri;
            const title = gc?.web?.title;
            if (typeof uri === 'string' && isSafeHttpUrl(uri) && !sourceMap.has(uri)) {
              sourceMap.set(uri, {
                uri,
                title: typeof title === 'string' && title.trim() ? title.trim() : uri,
              });
            }
          }
        }

        if (chunk.usageMetadata) {
          usageMetadata = {
            promptTokens: chunk.usageMetadata.promptTokenCount ?? 0,
            outputTokens: chunk.usageMetadata.candidatesTokenCount ?? 0,
            totalTokens: chunk.usageMetadata.totalTokenCount ?? 0,
          };
        }
      }

      return { usageMetadata, sourceMap, emittedAnyText, usedTools: withTools && activeTools.length > 0 };
    };

    try {
      const altModel = model === PRIMARY_DEEP_MODEL ? PRIMARY_FAST_MODEL : PRIMARY_DEEP_MODEL;
      const attempts: Array<{ model: string; withTools: boolean }> = [
        { model, withTools: activeTools.length > 0 },
      ];
      if (activeTools.length > 0) {
        attempts.push({ model, withTools: false });
      }
      attempts.push({ model: altModel, withTools: activeTools.length > 0 });
      if (activeTools.length > 0) {
        attempts.push({ model: altModel, withTools: false });
      }

      let result:
        | {
            usageMetadata: Record<string, number> | undefined;
            sourceMap: Map<string, WebSource>;
            emittedAnyText: boolean;
            usedTools: boolean;
          }
        | undefined;
      let lastErr: unknown;

      for (const attempt of attempts) {
        if (clientDisconnected) break;
        try {
          result = await runStreamPass(attempt.model, attempt.withTools);
          if (result.emittedAnyText || result.sourceMap.size > 0) {
            break;
          }
        } catch (err: unknown) {
          lastErr = err;
          const msg = err instanceof Error ? err.message : '';
          if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
            searchQuotaCooldownUntil = Date.now() + 60_000;
          }
          const retryable =
            msg.includes('503') ||
            msg.includes('UNAVAILABLE') ||
            msg.includes('429') ||
            msg.includes('RESOURCE_EXHAUSTED') ||
            msg.includes('404') ||
            msg.includes('NOT_FOUND') ||
            msg.includes('400') ||
            msg.includes('INVALID_ARGUMENT');
          if (!retryable) {
            throw err;
          }
        }
      }

      if (!result && lastErr) {
        throw lastErr;
      }

      if (!clientDisconnected && !res.writableEnded && result) {
        const sources = Array.from(result.sourceMap.values());
        res.write(
          `data: ${JSON.stringify({
            done: true,
            usage: result.usageMetadata,
            webSearchUsed: result.usedTools && sources.length > 0,
            sources: sources.length > 0 ? sources : undefined,
          })}\n\n`
        );
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'An upstream AI provider error occurred.';
      const statusHint =
        message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
          ? 'API key rejected. Please verify GEMINI_API_KEY in Settings > Secrets.'
          : message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
            ? 'Rate limit or quota reached. Please wait briefly or review your API quota.'
            : message.includes('503') || message.includes('UNAVAILABLE')
              ? 'AI model is experiencing temporary high demand. Please click Regenerate in a moment.'
              : message;

      if (!clientDisconnected && !res.writableEnded) {
        res.write(`data: ${JSON.stringify({ error: statusHint })}\n\n`);
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // AI-Powered Multimodal Intent Classifier (handles English, Hindi & Hinglish natural language for types A-G)
  app.post('/api/chat/classify', aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const body = req.body as {
      text?: string;
      hasAttachedImages?: boolean;
      hasActiveImage?: boolean;
      activeImageTitle?: string;
      recentContext?: Array<{ role?: string; content?: string; hadImage?: boolean }>;
    };
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 1500) : '';
    if (!text) {
      res.json({ intent: 'text_chat', aspectRatio: '1:1', prompt: '' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.json({ intent: 'text_chat', aspectRatio: '1:1', prompt: text, fallback: true });
      return;
    }

    const contextSummary = Array.isArray(body.recentContext)
      ? body.recentContext
          .slice(-6)
          .map(
            (m) =>
              `${m?.role === 'assistant' ? 'ELISA' : 'User'}${m?.hadImage ? ' [with image]' : ''}: ${String(
                m?.content || ''
              )
                .replace(/\s+/g, ' ')
                .slice(0, 160)}`
          )
          .join('\n')
      : '';

    const classifierPrompt = [
      'You are a strict intent router for ELISA-VOICE, a multimodal AI assistant like Google Gemini.',
      'Classify the latest User message into EXACTLY ONE intent:',
      '- "text_chat": Ordinary text question, coding, math, essay, conversation, greeting, or explanation NOT needing a generated/edited image.',
      '- "image_generate": User wants a BRAND NEW image/photo/poster/logo/mockup/design/illustration/diagram/visualization created (even if phrased naturally like "Design a 5-star hotel interior", "Create a futuristic electric car", "A movie poster for...", "Generate an electrical substation layout", "Make a temple photograph"). Also pick this for a brand-new unrelated image even when an active image exists.',
      '- "image_edit": User attached image(s) RIGHT NOW and wants the image modified/edited/restyled/restored/combined (e.g. "add a person on this chair", "remove background", "change clothes", "convert to cinematic", "combine these two images").',
      '- "image_analyze": User attached image(s) RIGHT NOW and ONLY asks to explain/describe/read OCR/analyze/answer a question about the image(s), with NO editing requested.',
      '- "image_explain_and_edit": User attached image(s) (or references the active image) and asks BOTH for a text explanation/analysis AND to generate an edited/redrawn image.',
      '- "image_followup_edit": NO new image attached right now, BUT hasActiveImage is true, AND the message is a modification/follow-up edit to that active image (e.g. "add a swimming pool", "add two palm trees beside the pool", "change the house color to white", "make it nighttime", "remove the car", "yes" after offering an edit, "make it brighter"). ALSO pick this if the user complains a requested object/person is missing or not visible (e.g., "lakin aadmi ya koi person es photo mai nahi hai", "still empty", "no man visible", "dobara banao") — in that case, rewrite "prompt" into a CLEAR POSITIVE edit instruction from the recent chat (NEVER include "nahi hai", "missing", or "no person") and set "preferOriginalUpload": true!',
      '',
      'State:',
      `- hasAttachedImages: ${Boolean(body.hasAttachedImages)}`,
      `- hasActiveImage: ${Boolean(body.hasActiveImage)}`,
      `- activeImageTitle: ${body.activeImageTitle ? String(body.activeImageTitle).slice(0, 80) : 'none'}`,
      contextSummary ? `Recent chat:\n${contextSummary}` : 'Recent chat: (empty)',
      `Latest User message: "${text}"`,
      '',
      'Also pick the best aspectRatio ("1:1", "16:9", "4:3", or "3:4"): movie poster/portrait/vertical -> "3:4"; banner/landscape/website UI/hotel/house/plant/cinematic/widescreen -> "16:9"; presentation/substation diagram -> "4:3"; logo/icon/square/default -> "1:1".',
      'Return ONLY valid JSON: {"intent":"...","aspectRatio":"1:1","style":"Photorealistic","prompt":"positive, complete image instruction without complaints or negations","explanationQuery":"if image_explain_and_edit, the question part, else empty string","preferOriginalUpload":false}',
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: PRIMARY_FAST_MODEL,
        contents: classifierPrompt,
        config: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });
      const raw = (response.text || '').trim();
      const parsed = JSON.parse(raw) as {
        intent?: string;
        aspectRatio?: string;
        style?: string;
        prompt?: string;
        explanationQuery?: string;
        preferOriginalUpload?: boolean;
      };
      const allowedIntents = new Set([
        'text_chat',
        'image_generate',
        'image_edit',
        'image_analyze',
        'image_explain_and_edit',
        'image_followup_edit',
      ]);
      const allowedAspects = new Set(['1:1', '16:9', '4:3', '3:4']);
      const intent = allowedIntents.has(parsed.intent || '') ? parsed.intent! : 'text_chat';
      const aspectRatio = allowedAspects.has(parsed.aspectRatio || '')
        ? (parsed.aspectRatio as '1:1' | '16:9' | '4:3' | '3:4')
        : '1:1';
      res.json({
        intent,
        aspectRatio,
        style: typeof parsed.style === 'string' && parsed.style.trim() ? parsed.style.trim().slice(0, 60) : 'Photorealistic',
        prompt: typeof parsed.prompt === 'string' && parsed.prompt.trim() ? parsed.prompt.trim().slice(0, 1200) : text,
        explanationQuery:
          typeof parsed.explanationQuery === 'string' ? parsed.explanationQuery.trim().slice(0, 500) : '',
        preferOriginalUpload: Boolean(parsed.preferOriginalUpload),
      });
    } catch {
      res.json({ intent: 'text_chat', aspectRatio: '1:1', prompt: text, fallback: true });
    }
  });

  // Localized Edit Mask Detector: inspects the EXACT uploaded photo bytes and locates only the region(s) to edit
  app.post('/api/images/detect-mask', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const body = req.body as { imageDataUrl?: string; mimeType?: string; instruction?: string };
    const dataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
    const instruction = typeof body.instruction === 'string' ? body.instruction.trim().slice(0, 1200) : '';
    if (!dataUrl || !instruction) {
      res.status(400).json({ error: 'Source image and editing instruction are required.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.json({
        editScope: 'global',
        hasHuman: false,
        targetObject: instruction.slice(0, 48),
        editPrompt: `${instruction}. Preserve the exact original person identity, face, hair, skin tone, clothing, pose, lighting, and background everywhere not explicitly requested to change.`,
        regions: [],
        verificationChecklist: instruction.slice(0, 120),
      });
      return;
    }

    const commaIdx = dataUrl.indexOf(',');
    const header = commaIdx >= 0 ? dataUrl.slice(5, commaIdx) : '';
    const mimeType = (header.split(';')[0] || body.mimeType || 'image/png').trim();
    const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1).trim() : dataUrl;
    if (!b64 || !mimeType.startsWith('image/')) {
      res.status(400).json({ error: 'Invalid source image data.' });
      return;
    }

    try {
      const detectRes = await ai.models.generateContent({
        model: PRIMARY_FAST_MODEL,
        contents: {
          parts: [
            { inlineData: { mimeType, data: b64 } },
            {
              text: [
                `You are a precision localized image-editing mask planner.`,
                `Inspect the attached original photograph carefully.`,
                `User editing request (English, Hindi, or Hinglish): "${instruction}".`,
                ``,
                `Determine:`,
                `1. "hasHuman": true if any real person/face is present in the photograph.`,
                `2. "editScope":`,
                `   - "localized": user changes/removes/adds a specific object, accessory (e.g. sunglasses, glasses, hat, watch), clothing color/item (e.g. shirt), furniture, vehicle, or specific area.`,
                `   - "background": user asks to remove/replace/change the background behind the main subject(s).`,
                `   - "global": user asks to relight, color-grade, or restore the ENTIRE photo uniformly.`,
                `3. "regions": Array of tight bounding boxes in normalized 0..1000 [ymin, xmin, ymax, xmax] coordinates:`,
                `   - For "localized" removal/edit (e.g., "remove sunglasses"): box ONLY the sunglasses/eye-frame area (NOT the entire face or head!), use shape "ellipse" for rounded face accessories/eyes/faces or "rect" for shirts/cars/objects.`,
                `   - For "localized" addition (e.g., "add a man sitting on a chair"): box ONLY the target chair/empty seating spot where the new object/person should be placed.`,
                `   - For "background" replacement: box the FOREGROUND PERSON(S)/MAIN SUBJECT(S) tightly with "invert": true so everything OUTSIDE stays editable and the person stays protected!`,
                `   - For "global": return [].`,
                `4. "targetObject": short 1-5 word name of the modified target (e.g. "sunglasses", "shirt", "background", "empty chair").`,
                `5. "editPrompt": clear, identity-preserving English edit instruction naming ONLY what to change inside the mask while explicitly stating: preserve the exact same person's face, facial structure, eyes/eyebrows, skin tone, nose, lips, hair, age, pose, unmentioned clothing, camera perspective, and lighting from the original image. ZERO replacement of the person.`,
                `6. "verificationChecklist": short 4-12 word description of the requested change (e.g. "sunglasses removed and natural eyes visible").`,
                ``,
                `Return ONLY valid JSON: {"editScope":"localized","hasHuman":true,"targetObject":"...","editPrompt":"...","regions":[{"box_2d":[ymin,xmin,ymax,xmax],"shape":"ellipse","label":"...","invert":false}],"verificationChecklist":"..."}`,
              ].join('\n'),
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });

      const parsed = JSON.parse((detectRes.text || '').trim()) as {
        editScope?: 'localized' | 'background' | 'global';
        hasHuman?: boolean;
        targetObject?: string;
        editPrompt?: string;
        regions?: Array<{
          box_2d?: number[];
          shape?: 'ellipse' | 'rect';
          label?: string;
          invert?: boolean;
        }>;
        verificationChecklist?: string;
      };

      const validScope =
        parsed.editScope === 'localized' || parsed.editScope === 'background' || parsed.editScope === 'global'
          ? parsed.editScope
          : 'localized';

      const cleanRegions = Array.isArray(parsed.regions)
        ? parsed.regions
            .filter(
              (r) =>
                Array.isArray(r?.box_2d) &&
                r.box_2d.length === 4 &&
                r.box_2d.every((n) => typeof n === 'number' && Number.isFinite(n))
            )
            .slice(0, 6)
            .map((r) => ({
              box_2d: [
                Math.max(0, Math.min(1000, r.box_2d![0])),
                Math.max(0, Math.min(1000, r.box_2d![1])),
                Math.max(0, Math.min(1000, r.box_2d![2])),
                Math.max(0, Math.min(1000, r.box_2d![3])),
              ] as [number, number, number, number],
              shape: (r.shape === 'ellipse' ? 'ellipse' : 'rect') as 'ellipse' | 'rect',
              label: typeof r.label === 'string' ? r.label.slice(0, 48) : '',
              invert: Boolean(r.invert),
            }))
        : [];

      res.json({
        editScope: cleanRegions.length === 0 && validScope !== 'global' ? 'global' : validScope,
        hasHuman: Boolean(parsed.hasHuman),
        targetObject:
          typeof parsed.targetObject === 'string' && parsed.targetObject.trim()
            ? parsed.targetObject.trim().slice(0, 60)
            : instruction.slice(0, 48),
        editPrompt:
          typeof parsed.editPrompt === 'string' && parsed.editPrompt.trim()
            ? parsed.editPrompt.trim().slice(0, 700)
            : `${instruction}. Preserve the original person's exact identity, face, hair, skin tone, clothing, pose, lighting, and background.`,
        regions: cleanRegions,
        verificationChecklist:
          typeof parsed.verificationChecklist === 'string' && parsed.verificationChecklist.trim()
            ? parsed.verificationChecklist.trim().slice(0, 180)
            : instruction.slice(0, 120),
      });
    } catch {
      res.json({
        editScope: 'global',
        hasHuman: true,
        targetObject: instruction.slice(0, 48),
        editPrompt: `${instruction}. Preserve the original person's exact identity, face, hair, skin tone, clothing, pose, lighting, and background.`,
        regions: [],
        verificationChecklist: instruction.slice(0, 120),
      });
    }
  });

  // Free Tier Vision Seat/Chair Locator (uses gemini-3.5-flash-lite at ₹0 cost):
  // Finds the best empty chair/seat bounding box so a real person photo can be composited right onto it.
  app.post('/api/images/locate-seat', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const body = req.body as { imageDataUrl?: string; mimeType?: string; instruction?: string };
    const dataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
    const instruction = typeof body.instruction === 'string' ? body.instruction.trim().slice(0, 400) : 'empty chair or seat';
    const fallback = { found: false, xPct: 50, yPct: 58, scalePct: 62, label: 'chair' };
    if (!dataUrl) {
      res.status(400).json(fallback);
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.json(fallback);
      return;
    }

    const commaIdx = dataUrl.indexOf(',');
    const header = commaIdx >= 0 ? dataUrl.slice(5, commaIdx) : '';
    const mimeType = (header.split(';')[0] || body.mimeType || 'image/png').trim();
    const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1).trim() : dataUrl;
    if (!b64 || !mimeType.startsWith('image/')) {
      res.json(fallback);
      return;
    }

    try {
      const seatRes = await ai.models.generateContent({
        model: PRIMARY_FAST_MODEL,
        contents: {
          parts: [
            { inlineData: { mimeType, data: b64 } },
            {
              text: [
                `Inspect this room/scene photo carefully.`,
                `The user wants to place a person/object here: "${instruction}".`,
                `Find the single BEST visible empty chair, sofa, bench, or placement spot where a seated person's torso and legs should naturally be centered.`,
                `Return ONLY valid JSON with normalized 0..100 coordinates:`,
                `{"found":true,"xPct":50,"yPct":58,"scalePct":55,"label":"office chair"}`,
                `- xPct: horizontal center of the seat (8..92).`,
                `- yPct: vertical center of where a seated person sits (head slightly above chair back, hips on seat; 20..88).`,
                `- scalePct: recommended height of the seated person as percentage of image height (25..90).`,
                `- If no clear chair/seat exists, return found: false with best centered placement spot.`,
              ].join('\n'),
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });
      const parsed = JSON.parse((seatRes.text || '').trim()) as {
        found?: boolean;
        xPct?: number;
        yPct?: number;
        scalePct?: number;
        label?: string;
      };
      res.json({
        found: Boolean(parsed.found),
        xPct:
          typeof parsed.xPct === 'number' && Number.isFinite(parsed.xPct)
            ? Math.max(8, Math.min(92, Math.round(parsed.xPct)))
            : 50,
        yPct:
          typeof parsed.yPct === 'number' && Number.isFinite(parsed.yPct)
            ? Math.max(15, Math.min(90, Math.round(parsed.yPct)))
            : 58,
        scalePct:
          typeof parsed.scalePct === 'number' && Number.isFinite(parsed.scalePct)
            ? Math.max(20, Math.min(95, Math.round(parsed.scalePct)))
            : 62,
        label: typeof parsed.label === 'string' && parsed.label.trim() ? parsed.label.trim().slice(0, 40) : 'chair',
      });
    } catch {
      res.json(fallback);
    }
  });

  // Strict Side-by-Side Source vs Edited Vision QA check:
  // Verifies (1) requested edit was applied, (2) EXACT SAME PERSON identity (never swapped!), (3) unrequested areas preserved
  app.post('/api/images/verify', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const body = req.body as {
      sourceImageDataUrl?: string;
      imageDataUrl?: string;
      requirement?: string;
      editScope?: 'localized' | 'background' | 'global';
      hasHuman?: boolean;
    };
    const requirement = typeof body.requirement === 'string' ? body.requirement.trim().slice(0, 400) : '';
    const dataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
    const sourceDataUrl = typeof body.sourceImageDataUrl === 'string' ? body.sourceImageDataUrl.trim() : '';
    if (!requirement || !dataUrl) {
      res.json({ passed: true, editApplied: true, samePersonIdentity: true, unrelatedAreasPreserved: true, reason: '' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.json({ passed: true, editApplied: true, samePersonIdentity: true, unrelatedAreasPreserved: true, reason: '' });
      return;
    }

    const parseDataUrl = (url: string) => {
      const commaIdx = url.indexOf(',');
      const header = commaIdx >= 0 ? url.slice(5, commaIdx) : '';
      const mimeType = (header.split(';')[0] || 'image/png').trim();
      const b64 = commaIdx >= 0 ? url.slice(commaIdx + 1).trim() : url;
      if (!b64 || !mimeType.startsWith('image/')) return null;
      return { mimeType, b64 };
    };

    const edited = parseDataUrl(dataUrl);
    if (!edited) {
      res.json({ passed: false, editApplied: false, samePersonIdentity: false, unrelatedAreasPreserved: false, reason: 'Invalid output image format.' });
      return;
    }

    const source = sourceDataUrl ? parseDataUrl(sourceDataUrl) : null;

    try {
      if (source) {
        const checkRes = await ai.models.generateContent({
          model: PRIMARY_FAST_MODEL,
          contents: {
            parts: [
              { text: 'IMAGE 1 (ORIGINAL SOURCE PHOTOGRAPH):' },
              { inlineData: { mimeType: source.mimeType, data: source.b64 } },
              { text: 'IMAGE 2 (EDITED RESULT PHOTOGRAPH):' },
              { inlineData: { mimeType: edited.mimeType, data: edited.b64 } },
              {
                text: [
                  `You are a strict forensic image-edit validator.`,
                  `Compare IMAGE 1 (original) and IMAGE 2 (edited) for the requested edit: "${requirement}".`,
                  `Edit scope: "${body.editScope || 'localized'}". Contains human: ${Boolean(body.hasHuman)}.`,
                  ``,
                  `Verify strictly:`,
                  `1. "editApplied": true ONLY if the requested change is clearly completed in IMAGE 2.`,
                  `2. "samePersonIdentity": ${body.hasHuman ? 'true ONLY if the person in IMAGE 2 is unmistakably the EXACT SAME individual from IMAGE 1 (same facial bone structure, nose, lips, jawline, skin tone, hairline, age, pose). If IMAGE 2 shows a different person or noticeably altered face, set FALSE!' : 'true (no human identity conflict).'}`,
                  `3. "unrelatedAreasPreserved": true if unrequested areas (composition, clothes, lighting, background if not asked to replace) remain faithful to IMAGE 1.`,
                  `4. "passed": true ONLY if ALL three booleans above are true.`,
                  ``,
                  `Return ONLY valid JSON: {"passed":true,"editApplied":true,"samePersonIdentity":true,"unrelatedAreasPreserved":true,"reason":"short 1-sentence verdict"}`,
                ].join('\n'),
              },
            ],
          },
          config: {
            responseMimeType: 'application/json',
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          },
        });
        const parsed = JSON.parse((checkRes.text || '').trim()) as {
          passed?: boolean;
          editApplied?: boolean;
          samePersonIdentity?: boolean;
          unrelatedAreasPreserved?: boolean;
          reason?: string;
        };
        const editApplied = typeof parsed.editApplied === 'boolean' ? parsed.editApplied : true;
        const samePersonIdentity = typeof parsed.samePersonIdentity === 'boolean' ? parsed.samePersonIdentity : true;
        const unrelatedAreasPreserved =
          typeof parsed.unrelatedAreasPreserved === 'boolean' ? parsed.unrelatedAreasPreserved : true;
        const passed = editApplied && samePersonIdentity && unrelatedAreasPreserved;
        res.json({
          passed,
          editApplied,
          samePersonIdentity,
          unrelatedAreasPreserved,
          reason: typeof parsed.reason === 'string' ? parsed.reason.trim().slice(0, 220) : '',
        });
        return;
      }

      // Single-image QA check for newly generated (non-edit) images
      const checkRes = await ai.models.generateContent({
        model: PRIMARY_FAST_MODEL,
        contents: {
          parts: [
            { inlineData: { mimeType: edited.mimeType, data: edited.b64 } },
            {
              text:
                `Inspect this image strictly. Does it clearly show: "${requirement}"? ` +
                `Return ONLY JSON: {"passed":true,"reason":"short 1-sentence reason"} or {"passed":false,"reason":"short 1-sentence reason of what is missing"}.`,
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });
      const parsed = JSON.parse((checkRes.text || '').trim()) as { passed?: boolean; reason?: string };
      res.json({
        passed: typeof parsed.passed === 'boolean' ? parsed.passed : true,
        editApplied: typeof parsed.passed === 'boolean' ? parsed.passed : true,
        samePersonIdentity: true,
        unrelatedAreasPreserved: true,
        reason: typeof parsed.reason === 'string' ? parsed.reason.trim().slice(0, 220) : '',
      });
    } catch {
      res.json({ passed: true, editApplied: true, samePersonIdentity: true, unrelatedAreasPreserved: true, reason: '' });
    }
  });

  // =========================================================================
  // DEDICATED ELISA AI IMAGE STUDIO ENDPOINTS (Zero-Cost & Source Image Lock)
  // =========================================================================

  // Honest live model capabilities, billing/quota check & zero-cost policy status
  app.get('/api/images/capabilities', requireVerifiedAuth, async (req: Request, res: Response) => {
    try {
      const ownerKey = getCallerKey(req);
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const capabilities = await getImageCapabilities({
        apiKey: resolveServerGeminiKey(),
        ownerKey,
        forceRefresh,
      });
      res.json(capabilities);
    } catch (err: unknown) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to check image capabilities.',
      });
    }
  });

  // Explicit user-triggered live quota verification across all official Gemini image models
  app.post('/api/images/capabilities/verify', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    try {
      const ownerKey = getCallerKey(req);
      const verification = await verifyLiveImageQuota({
        apiKey: resolveServerGeminiKey(),
        ownerKey,
      });
      res.json(verification);
    } catch (err: unknown) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to verify live Gemini image access.',
      });
    }
  });

  // Per-user isolated editing history metadata (no raw private images stored on server!)
  app.get('/api/images/history', requireVerifiedAuth, (req: Request, res: Response) => {
    const ownerKey = getCallerKey(req);
    res.json({
      items: listUserHistoryMetadata(ownerKey),
      quota: getDailyQuotaStatus(ownerKey),
    });
  });

  // DPDP Act 2023 Right to Erasure: delete one or all image history metadata & edit sessions for caller
  app.delete('/api/images/history', requireVerifiedAuth, (req: Request, res: Response) => {
    const ownerKey = getCallerKey(req);
    const removed = deleteUserHistoryMetadata(ownerKey);
    res.json({ ok: true, removed });
  });

  app.delete('/api/images/history/:id', requireVerifiedAuth, (req: Request, res: Response) => {
    const ownerKey = getCallerKey(req);
    const id = typeof req.params.id === 'string' ? req.params.id.trim().slice(0, 80) : '';
    if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ error: 'Invalid history record ID.' });
      return;
    }
    const removed = deleteUserHistoryMetadata(ownerKey, id);
    res.json({ ok: true, removed });
  });

  // 1. Dedicated Text-to-Image Generation Endpoint (strictly separate from editing)
  app.post('/api/images/generate', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const body = req.body as {
      prompt?: string;
      model?: string;
      style?: string;
      aspectRatio?: string;
      imageSize?: string;
      outputFormat?: SupportedOutputFormat;
    };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, MAX_PROMPT_LENGTH) : '';
    if (!prompt) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'A text prompt is required to generate an image.' });
      return;
    }
    const style = typeof body.style === 'string' && body.style.trim() ? body.style.trim().slice(0, 60) : '';
    const fullPrompt = style && !prompt.toLowerCase().includes(style.toLowerCase()) ? `${prompt}. Style: ${style}.` : prompt;

    const result = await runGeminiImageOperation({
      apiKey: resolveServerGeminiKey(),
      ownerKey: getCallerKey(req),
      operation: 'generate',
      prompt: fullPrompt,
      requestedModel: typeof body.model === 'string' ? body.model.trim() : undefined,
      aspectRatio: typeof body.aspectRatio === 'string' ? body.aspectRatio.trim() : '1:1',
      imageSize: typeof body.imageSize === 'string' ? body.imageSize.trim() : '1K',
      outputFormat: body.outputFormat,
    });

    if (!result.ok) {
      res.status(result.httpStatus).json(result.payload);
      return;
    }
    res.json({
      mode: 'generate',
      title: prompt.slice(0, 64),
      style: style || 'Photorealistic',
      aspectRatio: body.aspectRatio || '1:1',
      imageDataUrl: result.imageDataUrl,
      mimeType: result.mimeType,
      engineUsed: result.modelUsed,
      isAiGenerated: true,
      quota: getDailyQuotaStatus(getCallerKey(req)),
    });
  });

  // 2. Dedicated Source-Locked Photo Editing Endpoint (NEVER substitutes another person or FLUX/Qwen!)
  app.post('/api/images/edit', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const body = req.body as {
      imageDataUrl?: string;
      maskDataUrl?: string;
      referenceImages?: Array<{ dataUrl?: string }>;
      prompt?: string;
      model?: string;
      imageSize?: string;
      outputFormat?: SupportedOutputFormat;
      hasHuman?: boolean;
      editScope?: 'localized' | 'background' | 'global';
      editSessionId?: string;
    };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, MAX_PROMPT_LENGTH) : '';
    if (!prompt) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Editing instructions are required.', originalPreserved: true });
      return;
    }
    const validatedSource = validateImageDataUrl(body.imageDataUrl);
    if (!validatedSource.ok) {
      res.status(400).json(validatedSource.error);
      return;
    }
    let validatedMask = undefined;
    if (typeof body.maskDataUrl === 'string' && body.maskDataUrl.trim()) {
      const mRes = validateImageDataUrl(body.maskDataUrl, MAX_MASK_UPLOAD_BYTES);
      if (!mRes.ok) {
        res.status(400).json(mRes.error);
        return;
      }
      validatedMask = mRes.image;
    }
    const validRefs = [];
    if (Array.isArray(body.referenceImages)) {
      for (const item of body.referenceImages.slice(0, 3)) {
        const r = validateImageDataUrl(item?.dataUrl);
        if (r.ok) validRefs.push(r.image);
      }
    }

    const result = await runGeminiImageOperation({
      apiKey: resolveServerGeminiKey(),
      ownerKey: getCallerKey(req),
      operation: 'edit',
      prompt,
      requestedModel: typeof body.model === 'string' ? body.model.trim() : undefined,
      imageSize: typeof body.imageSize === 'string' ? body.imageSize.trim() : '1K',
      outputFormat: body.outputFormat,
      sourceImage: validatedSource.image,
      maskImage: validatedMask,
      referenceImages: validRefs,
      hasHuman: body.hasHuman !== false,
      editScope: body.editScope || 'localized',
      editSessionId: typeof body.editSessionId === 'string' ? body.editSessionId.trim() : undefined,
    });

    if (!result.ok) {
      res.status(result.httpStatus).json(result.payload);
      return;
    }
    res.json({
      mode: 'edit',
      title: `Edited: ${prompt.slice(0, 52)}`,
      imageDataUrl: result.imageDataUrl,
      mimeType: result.mimeType,
      engineUsed: result.usedHardMask ? `${result.modelUsed}-hardmask` : result.modelUsed,
      usedHardMask: result.usedHardMask,
      editSessionId: result.editSessionId,
      sourceImageLock: true,
      isAiGenerated: true,
      quota: getDailyQuotaStatus(getCallerKey(req)),
    });
  });

  // 3. Dedicated Enhance & Upscale Endpoint
  app.post('/api/images/enhance', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const body = req.body as {
      imageDataUrl?: string;
      prompt?: string;
      imageSize?: string;
      outputFormat?: SupportedOutputFormat;
    };
    const validatedSource = validateImageDataUrl(body.imageDataUrl);
    if (!validatedSource.ok) {
      res.status(400).json(validatedSource.error);
      return;
    }
    const result = await runGeminiImageOperation({
      apiKey: resolveServerGeminiKey(),
      ownerKey: getCallerKey(req),
      operation: 'enhance',
      prompt: typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 500) : 'Enhance clarity, sharpness, and natural lighting.',
      imageSize: body.imageSize === '4K' ? '4K' : '2K',
      outputFormat: body.outputFormat,
      sourceImage: validatedSource.image,
      hasHuman: true,
    });
    if (!result.ok) {
      res.status(result.httpStatus).json(result.payload);
      return;
    }
    res.json({
      mode: 'enhance',
      title: 'Enhanced Image',
      imageDataUrl: result.imageDataUrl,
      mimeType: result.mimeType,
      engineUsed: `${result.modelUsed}-upscale`,
      sourceImageLock: true,
      isAiGenerated: true,
      quota: getDailyQuotaStatus(getCallerKey(req)),
    });
  });

  // 4. Dedicated Background Removal Endpoint (returns transparent RGBA PNG)
  app.post('/api/images/remove-background', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const body = req.body as { imageDataUrl?: string };
    const validatedSource = validateImageDataUrl(body.imageDataUrl);
    if (!validatedSource.ok) {
      res.status(400).json(validatedSource.error);
      return;
    }
    const result = await runGeminiImageOperation({
      apiKey: resolveServerGeminiKey(),
      ownerKey: getCallerKey(req),
      operation: 'remove-background',
      prompt: 'Remove background and make transparent RGBA PNG while keeping the exact foreground subject intact.',
      outputFormat: 'image/png',
      sourceImage: validatedSource.image,
      hasHuman: true,
    });
    if (!result.ok) {
      res.status(result.httpStatus).json(result.payload);
      return;
    }
    res.json({
      mode: 'remove-background',
      title: 'Background Removed',
      imageDataUrl: result.imageDataUrl,
      mimeType: 'image/png',
      engineUsed: `${result.modelUsed}-transparent`,
      sourceImageLock: true,
      isAiGenerated: true,
      quota: getDailyQuotaStatus(getCallerKey(req)),
    });
  });

  // Record safe local-tool history metadata (never stores raw image bytes)
  app.post('/api/images/history/local', requireVerifiedAuth, (req: Request, res: Response) => {
    const body = req.body as { operation?: string; prompt?: string; model?: string };
    const allowedOps = new Set(['edit', 'enhance', 'remove-background']);
    const operation = (allowedOps.has(body.operation || '') ? body.operation : 'edit') as
      | 'edit'
      | 'enhance'
      | 'remove-background';
    const rec = recordHistoryMetadata(getCallerKey(req), {
      operation,
      prompt: typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 240) : operation,
      model: typeof body.model === 'string' ? body.model.trim().slice(0, 60) : 'local-pixel-tool',
      isAiGenerated: false,
      isLocalTool: true,
    });
    res.json({ ok: true, item: rec });
  });

  // Unified Image Studio compatibility route (chat & legacy clients)
  // NOTE: In Edit Mode, unsafe FLUX/Qwen / text-to-image fallbacks are strictly disabled!
  app.post('/api/images/studio', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const body = req.body as {
      mode?: 'generate' | 'edit' | 'analyze';
      engine?: 'auto' | 'free-ai' | 'gemini-image' | 'gemini-svg' | 'local-sd' | 'openai';
      prompt?: string;
      style?: string;
      aspectRatio?: '1:1' | '16:9' | '4:3' | '3:4';
      imageDataUrl?: string;
      maskDataUrl?: string;
      editScope?: 'localized' | 'background' | 'global';
      hasHuman?: boolean;
      targetObject?: string;
      editPrompt?: string;
      editSessionId?: string;
      referenceImages?: Array<{ dataUrl: string; mimeType?: string }>;
      mimeType?: string;
      explainAndEdit?: boolean;
      explanationQuery?: string;
    };

    try {
      if (body.mode === 'analyze' && typeof body.imageDataUrl === 'string') {
        const ai = createGeminiClient();
        if (!ai) {
          res.status(503).json({
            error: 'Gemini API key is required for Vision image analysis. Configure GEMINI_API_KEY in Settings > API Keys.',
            code: 'API_KEY_NOT_CONFIGURED',
          });
          return;
        }
        const base64 = body.imageDataUrl.includes(',')
          ? body.imageDataUrl.split(',')[1]
          : body.imageDataUrl;
        const mimeType =
          typeof body.mimeType === 'string' && body.mimeType.startsWith('image/')
            ? body.mimeType
            : 'image/png';
        const promptText =
          typeof body.prompt === 'string' && body.prompt.trim()
            ? body.prompt.trim().slice(0, 1500)
            : 'Describe this image in rich detail, extract any visible text, and suggest design or prompt refinements.';

        const response = await ai.models.generateContent({
          model: PRIMARY_FAST_MODEL,
          contents: {
            parts: [
              { inlineData: { mimeType, data: base64 } },
              { text: promptText },
            ],
          },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          },
        });
        res.json({ mode: 'analyze', analysis: response.text ?? 'No analysis returned.' });
        return;
      }

      const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 1500) : '';
      if (!prompt) {
        res.status(400).json({ error: 'A visual prompt is required.' });
        return;
      }

      const aspectRatio = body.aspectRatio || '1:1';
      const dims =
        aspectRatio === '16:9'
          ? { w: 960, h: 540 }
          : aspectRatio === '4:3'
            ? { w: 800, h: 600 }
            : aspectRatio === '3:4'
              ? { w: 600, h: 800 }
              : { w: 720, h: 720 };
      const freeDims =
        aspectRatio === '16:9'
          ? { w: 768, h: 432 }
          : aspectRatio === '4:3'
            ? { w: 640, h: 480 }
            : aspectRatio === '3:4'
              ? { w: 480, h: 640 }
              : { w: 640, h: 640 };
      const style = typeof body.style === 'string' && body.style.trim() ? body.style.trim() : 'Photorealistic';
      const requestedEngine = body.engine || 'auto';
      const isEditMode = body.mode === 'edit';

      const refs: Array<{ dataUrl: string; mimeType?: string }> = [];
      if (typeof body.imageDataUrl === 'string' && body.imageDataUrl.trim()) {
        refs.push({ dataUrl: body.imageDataUrl, mimeType: body.mimeType });
      }
      if (Array.isArray(body.referenceImages)) {
        for (const r of body.referenceImages.slice(0, 4)) {
          if (typeof r?.dataUrl === 'string' && r.dataUrl.trim()) {
            refs.push(r);
          }
        }
      }
      const parsedRefs: Array<{ mime: string; b64: string }> = [];
      for (const ref of refs) {
        const commaIdx = ref.dataUrl.indexOf(',');
        const header = commaIdx >= 0 ? ref.dataUrl.slice(5, commaIdx) : '';
        const mime = (header.split(';')[0] || ref.mimeType || 'image/png').trim();
        const b64 = commaIdx >= 0 ? ref.dataUrl.slice(commaIdx + 1).trim() : ref.dataUrl.trim();
        if (b64 && mime.startsWith('image/')) {
          parsedRefs.push({ mime, b64 });
        }
      }

      if (isEditMode && parsedRefs.length === 0) {
        res.status(400).json({
          error: 'Please upload a source image to edit.',
          code: 'IMAGE_REQUIRED',
          originalPreserved: true,
        });
        return;
      }

      // Enforce cybersecurity & legal compliance safety filter on every request
      const safetyCheck = checkPromptSafety(prompt);
      if (!safetyCheck.allowed && safetyCheck.refusal) {
        res.status(400).json(safetyCheck.refusal);
        return;
      }

      // Validate source image magic bytes & size limit strictly in Edit Mode
      if (isEditMode && typeof body.imageDataUrl === 'string') {
        const srcValidation = validateImageDataUrl(body.imageDataUrl);
        if (!srcValidation.ok) {
          res.status(400).json(srcValidation.error);
          return;
        }
      }

      // Optional Type E: generate text explanation alongside the edited image using free Gemini 3.5 Vision
      let explanationText: string | undefined;
      if (isEditMode && body.explainAndEdit && parsedRefs.length > 0) {
        const aiExplain = createGeminiClient();
        if (aiExplain) {
          try {
            const explainRes = await aiExplain.models.generateContent({
              model: PRIMARY_FAST_MODEL,
              contents: {
                parts: [
                  ...parsedRefs.map((r) => ({ inlineData: { mimeType: r.mime, data: r.b64 } })),
                  {
                    text:
                      (body.explanationQuery?.trim() || prompt) +
                      ' (Explain clearly and concisely in the same language the user used; the edited image will be shown right below your explanation.)',
                  },
                ],
              },
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              },
            });
            if (explainRes.text?.trim()) {
              explanationText = explainRes.text.trim();
            }
          } catch {
            // Non-blocking: still return the edited image
          }
        }
      }

      // Helper: Free-of-cost real raster photo generation & TRUE pixel-level editing
      // Uses Gemini 3.5 Vision to produce: (1) direct positive editInstruction for FLUX.1-Kontext / Qwen-Image-Edit,
      // (2) subject-first prompt for FLUX.1-Schnell / Pollinations, (3) stronger retryPrompt, and (4) positiveRequirement for Vision QA!
      const runFreeRasterImage = async (fallbackReason?: string) => {
        const hfDims =
          aspectRatio === '16:9'
            ? { w: 1024, h: 576 }
            : aspectRatio === '4:3'
              ? { w: 896, h: 640 }
              : aspectRatio === '3:4'
                ? { w: 640, h: 896 }
                : { w: 768, h: 768 };

        let positiveRequirement = prompt.slice(0, 260);
        let editInstruction = `${prompt}. Keep the rest of the original photo, lighting, perspective, and colors unchanged.`;
        let finalFreePrompt = `${prompt}, ${style}, clearly visible in the foreground, natural daylight, photorealistic`;
        let retryPrompt = `Prominent medium-shot photograph clearly showing ${prompt} front and center, ${style}, natural daylight, sharp focus`;

        const aiForPrompt = createGeminiClient();
        if (aiForPrompt) {
          try {
            if (isEditMode && parsedRefs.length > 0) {
              const visionRes = await aiForPrompt.models.generateContent({
                model: PRIMARY_FAST_MODEL,
                contents: {
                  parts: [
                    ...parsedRefs.map((r) => ({ inlineData: { mimeType: r.mime, data: r.b64 } })),
                    {
                      text: [
                        `You are an expert photorealistic image-editing prompt engineer.`,
                        `Inspect the attached reference image(s) carefully (overall brightness — bright vs dark, walls, windows, furniture, plants, objects, camera angle, colors, lighting, people).`,
                        `User instruction (may be English, Hindi, or Hinglish; if it complains something is missing like "aadmi nahi hai", convert it into a POSITIVE instruction to clearly add that subject): "${prompt}".`,
                        `Target style: ${style}.`,
                        ``,
                        `STRICT RULES:`,
                        `1. NEVER use negative words or complaint phrases ("empty", "no person", "no man", "nahi hai", "missing", "absent", "without"). Describe ONLY what MUST be visible!`,
                        `2. For "editInstruction" (for FLUX.1-Kontext / Qwen-Image-Edit pixel-level editing): Write 1-2 crisp sentences telling the editor exactly what to add/change inside THIS exact photo while keeping the room brightness, windows, furniture, plant, and perspective unchanged.`,
                        `3. For "subjectFirstPrompt" (for FLUX.1-Schnell / text-to-image): ALWAYS put the newly added or changed main subject in the FIRST 12 WORDS, clearly visible in the foreground/midground! Then in the rest of the 35-60 word prompt, describe the matching bright/dark lighting, windows, table, furniture, plants, and colors of the reference photo.`,
                        `4. For "retryPrompt": Make the subject even larger and closer (medium shot, front and center), still matching the exact scene brightness and background details.`,
                        `5. For "positiveRequirement": Short 4-10 word check covering ONLY the user's core requested subject/action (e.g., "a man clearly sitting on a chair"), NOT minor background prop positions.`,
                        ``,
                        `Return ONLY valid JSON: {"positiveRequirement":"...","editInstruction":"...","subjectFirstPrompt":"...","retryPrompt":"..."}`,
                      ].join('\n'),
                    },
                  ],
                },
                config: {
                  responseMimeType: 'application/json',
                  thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
                },
              });
              const parsed = JSON.parse((visionRes.text || '').trim()) as {
                positiveRequirement?: string;
                editInstruction?: string;
                subjectFirstPrompt?: string;
                retryPrompt?: string;
              };
              if (parsed.positiveRequirement?.trim()) {
                positiveRequirement = parsed.positiveRequirement.trim().slice(0, 260);
              }
              if (parsed.editInstruction?.trim()) {
                editInstruction = parsed.editInstruction.trim().slice(0, 560);
              }
              if (parsed.subjectFirstPrompt?.trim()) {
                finalFreePrompt = parsed.subjectFirstPrompt.trim().slice(0, 560);
              }
              if (parsed.retryPrompt?.trim()) {
                retryPrompt = parsed.retryPrompt.trim().slice(0, 560);
              }
            } else {
              const translateRes = await aiForPrompt.models.generateContent({
                model: PRIMARY_FAST_MODEL,
                contents: [
                  `Convert this visual request (English, Hindi, or Hinglish) into structured image-generation prompts. Target style: ${style}.`,
                  `Request: "${prompt}".`,
                  `STRICT RULES: Put the MAIN subject in the FIRST 12 words. NEVER use complaint/negative words ("nahi hai", "missing", "no person"). Keep all details, actions, text/labels, lighting, and camera angle.`,
                  `Return ONLY valid JSON: {"positiveRequirement":"short 5-15 word check","subjectFirstPrompt":"max 60 words, subject first","retryPrompt":"max 60 words, closer medium shot clearly showing main subject"}`,
                ].join('\n'),
                config: {
                  responseMimeType: 'application/json',
                  thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
                },
              });
              const parsed = JSON.parse((translateRes.text || '').trim()) as {
                positiveRequirement?: string;
                subjectFirstPrompt?: string;
                retryPrompt?: string;
              };
              if (parsed.positiveRequirement?.trim()) {
                positiveRequirement = parsed.positiveRequirement.trim().slice(0, 260);
              }
              if (parsed.subjectFirstPrompt?.trim()) {
                finalFreePrompt = parsed.subjectFirstPrompt.trim().slice(0, 560);
              }
              if (parsed.retryPrompt?.trim()) {
                retryPrompt = parsed.retryPrompt.trim().slice(0, 560);
              }
            }
          } catch {
            // Keep clean fallback prompts if Vision prompt refinement has a transient hiccup
          }
        }

        const seed = Math.floor(Math.random() * 999999) + 1;
        const safeEncoded = encodeURIComponent(finalFreePrompt.slice(0, 560));
        const freeUrl = `https://image.pollinations.ai/prompt/${safeEncoded}?width=${freeDims.w}&height=${freeDims.h}&nologo=true&seed=${seed}`;
        const engineUsed = isEditMode ? 'free-vision-edit' : 'free-ai-flux';

        // If a free Hugging Face token is configured on the server, try watermark-free FLUX.1-Schnell server-side first!
        const hfToken = process.env.HF_TOKEN?.trim();
        if (hfToken && !isEditMode) {
          try {
            const callRes = await fetch('https://black-forest-labs-flux-1-schnell.hf.space/gradio_api/call/infer', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${hfToken}`,
              },
              body: JSON.stringify({ data: [finalFreePrompt, 0, true, hfDims.w, hfDims.h, 4] }),
              signal: AbortSignal.timeout(10000),
            });
            if (callRes.ok) {
              const { event_id: eventId } = (await callRes.json()) as { event_id?: string };
              if (eventId) {
                const sseRes = await fetch(`https://black-forest-labs-flux-1-schnell.hf.space/gradio_api/call/infer/${eventId}`, {
                  headers: { Authorization: `Bearer ${hfToken}` },
                  signal: AbortSignal.timeout(25000),
                });
                const sseText = await sseRes.text();
                const urlMatch = sseText.match(/"url"\s*:\s*"([^"]+)"/);
                if (urlMatch?.[1]) {
                  const imgRes = await fetch(urlMatch[1], {
                    headers: { Authorization: `Bearer ${hfToken}` },
                    signal: AbortSignal.timeout(15000),
                  });
                  const ct = imgRes.headers.get('content-type') || '';
                  if (imgRes.ok && ct.startsWith('image/')) {
                    const buf = Buffer.from(await imgRes.arrayBuffer());
                    if (buf.byteLength > 1000) {
                      const mimeOut = ct.split(';')[0].trim() || 'image/webp';
                      res.json({
                        mode: 'generate',
                        engineUsed: 'flux-1-schnell',
                        title: positiveRequirement.slice(0, 64),
                        aspectRatio,
                        style,
                        mimeType: mimeOut,
                        imageDataUrl: `data:${mimeOut};base64,${buf.toString('base64')}`,
                        enhancedPrompt: finalFreePrompt,
                        explanation: explanationText,
                        notice: 'Generated free of cost with FLUX.1-Schnell (no watermark).',
                      });
                      return;
                    }
                  }
                }
              }
            }
          } catch {
            // Fall through to client HF ZeroGPU handoff
          }
        }

        // Hand off ONLY TRUE PIXEL-INPUT editors when isEditMode === true!
        // STRICT SOURCE IMAGE LOCK: NEVER send text-to-image fallback URLs or FLUX.1-Schnell for Edit Mode!
        res.status(200).json({
          mode: isEditMode ? 'edit' : 'generate',
          engineUsed,
          needsClientHfRender: true,
          sourceImageLock: isEditMode,
          allowTextToImageFallback: !isEditMode,
          requiresPaidModelUpgrade: isEditMode && Boolean(fallbackReason),
          title: positiveRequirement.slice(0, 64),
          aspectRatio,
          style,
          mimeType: isEditMode ? 'image/png' : 'image/webp',
          enhancedPrompt: finalFreePrompt,
          editInstruction: body.editPrompt?.trim() || editInstruction,
          retryPrompt,
          verifyRequirement: positiveRequirement,
          hfWidth: hfDims.w,
          hfHeight: hfDims.h,
          clientFallbackUrl: isEditMode ? undefined : freeUrl,
          explanation: explanationText,
          notice: fallbackReason
            ? isEditMode
              ? 'Source Image Lock active — using pixel-level editor only (never replacing the original person).'
              : 'Preparing free FLUX.1-Schnell image generation...'
            : undefined,
        });
      };

      // Explicit Free AI engine (works out of the box with zero billing / zero paid API key)
      if (requestedEngine === 'free-ai') {
        await runFreeRasterImage();
        return;
      }

      // PRIORITY 1: Official Gemini Nano Banana 3 (v1beta) with Hard Binary Mask Editing & Multi-Turn Thought/Context Preservation!
      // Falls back to Gemini 3.1 Flash Lite Image (still passing exact binary source image bytes!),
      // and in Edit Mode STRICTLY FORBIDS text-to-image person replacement!
      if (requestedEngine === 'gemini-image' || requestedEngine === 'auto' || isEditMode) {
        const imageBetaAi = createGeminiImageBetaClient();
        const ai = createGeminiClient();
        const geminiSkippedByCooldown = Date.now() < geminiImageFreeTierCooldownUntil;

        if ((imageBetaAi || ai) && !geminiSkippedByCooldown) {
          const callerKey = getCallerKey(req);
          pruneImageEditSessions();
          const requestedSessionId =
            typeof body.editSessionId === 'string' && body.editSessionId.trim()
              ? body.editSessionId.trim().slice(0, 80)
              : '';
          const priorSession =
            requestedSessionId && imageEditSessions.has(requestedSessionId)
              ? imageEditSessions.get(requestedSessionId)
              : undefined;
          const verifiedPriorInteractionId =
            priorSession && priorSession.ownerKey === callerKey ? priorSession.interactionId : undefined;

          // Parse optional same-size binary PNG mask (WHITE = edit region, BLACK = preserve verbatim)
          let parsedMask: { mime: string; b64: string } | null = null;
          if (isEditMode && typeof body.maskDataUrl === 'string' && body.maskDataUrl.trim()) {
            const mComma = body.maskDataUrl.indexOf(',');
            const mB64 = mComma >= 0 ? body.maskDataUrl.slice(mComma + 1).trim() : body.maskDataUrl.trim();
            if (mB64) {
              parsedMask = { mime: 'image/png', b64: mB64 };
            }
          }

          const strictIdentityDirective = isEditMode
            ? [
                `SOURCE IMAGE LOCK (HIGHEST PRIORITY): Edit ONLY the provided original photograph.`,
                `Requested modification: ${body.editPrompt?.trim() || prompt}.`,
                body.hasHuman
                  ? `IDENTITY PRESERVATION: Preserve the exact same person's face, facial bone structure, eyes, eyebrows, nose, lips, skin tone, hairline, hairstyle, age appearance, body shape, pose, and all unmentioned clothing from the original photograph. NEVER replace the person with another person.`
                  : `PRESERVATION: Keep all unmentioned objects, textures, composition, camera perspective, and lighting identical to the original photograph.`,
                parsedMask
                  ? `MASK INSTRUCTIONS: Edit ONLY inside the WHITE region of the provided binary mask. Keep the entire BLACK region identical pixel-for-pixel and blend naturally at the boundary.`
                  : `Modify ONLY the specific requested object or area while keeping everything else unchanged.`,
                style ? `Match original photo realism and lighting (${style}).` : '',
              ]
                .filter(Boolean)
                .join(' ')
            : style
              ? `${prompt}. Style: ${style}.`
              : prompt;

          type InteractionInputPart =
            | { type: 'text'; text: string }
            | {
                type: 'image';
                mime_type: string;
                data: string;
                annotations?: Array<{ type: 'image_metadata'; reference_type: 'base_image' | 'mask' }>;
              };

          const extractInteractionImage = (interaction: {
            id?: string;
            output_image?: { data?: string; mime_type?: string };
            steps?: Array<{
              type?: string;
              content?: Array<{ type?: string; data?: string; mime_type?: string }>;
            }>;
          }): { data?: string; mime?: string; id?: string } => {
            let imgData = interaction?.output_image?.data;
            let imgMime = interaction?.output_image?.mime_type;
            if (!imgData && Array.isArray(interaction?.steps)) {
              for (const step of interaction.steps) {
                if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
                for (const block of step.content) {
                  if (block?.type === 'image' && block.data) {
                    imgData = block.data;
                    imgMime = block.mime_type;
                  }
                }
              }
            }
            return { data: imgData, mime: imgMime, id: interaction?.id };
          };

          const isQuotaOrBillingErr = (msg: string) => {
            const lower = msg.toLowerCase();
            return (
              msg.includes('429') ||
              msg.includes('RESOURCE_EXHAUSTED') ||
              lower.includes('free tier') ||
              lower.includes('limit: 0') ||
              lower.includes('billing') ||
              lower.includes('upgrade your tier')
            );
          };

          const attempts: Array<{
            client: GoogleGenAI;
            model: ImageModelId;
            apiVersion: 'v1' | 'v1beta';
            useMask: boolean;
            usePrevId: boolean;
          }> = [];

          const registeredModels = getAllImageModelCandidates();
          const clientForVer = (ver: 'v1' | 'v1beta') => (ver === 'v1beta' ? imageBetaAi : ai);

          if (isEditMode) {
            if (imageBetaAi) {
              if (parsedMask) {
                attempts.push({
                  client: imageBetaAi,
                  model: IMAGE_EDIT_MODEL as ImageModelId,
                  apiVersion: 'v1beta',
                  useMask: true,
                  usePrevId: false,
                });
              }
              if (verifiedPriorInteractionId && priorSession?.model === IMAGE_EDIT_MODEL) {
                attempts.push({
                  client: imageBetaAi,
                  model: IMAGE_EDIT_MODEL as ImageModelId,
                  apiVersion: 'v1beta',
                  useMask: false,
                  usePrevId: true,
                });
              }
              attempts.push({
                client: imageBetaAi,
                model: IMAGE_EDIT_MODEL as ImageModelId,
                apiVersion: 'v1beta',
                useMask: false,
                usePrevId: false,
              });
            }
            for (const cand of registeredModels) {
              if (cand.id === IMAGE_EDIT_MODEL) continue;
              const cli = clientForVer(cand.apiVersion);
              if (cli) {
                attempts.push({
                  client: cli,
                  model: cand.id,
                  apiVersion: cand.apiVersion,
                  useMask: false,
                  usePrevId: false,
                });
              }
            }
          } else {
            if (ai) {
              attempts.push({
                client: ai,
                model: IMAGE_GEN_MODEL as ImageModelId,
                apiVersion: 'v1',
                useMask: false,
                usePrevId: false,
              });
            }
            if (imageBetaAi && IMAGE_EDIT_MODEL !== IMAGE_GEN_MODEL) {
              attempts.push({
                client: imageBetaAi,
                model: IMAGE_EDIT_MODEL as ImageModelId,
                apiVersion: 'v1beta',
                useMask: false,
                usePrevId: false,
              });
            }
          }

          let sawQuotaError = false;
          const attemptedModels: AttemptedModelDiagnostic[] = [];
          const seenFailedModel = new Set<string>();
          for (const attempt of attempts) {
            if (seenFailedModel.has(attempt.model)) continue;
            try {
              const inputParts: InteractionInputPart[] = [];
              if (isEditMode) {
                if (attempt.usePrevId && verifiedPriorInteractionId) {
                  // Multi-turn continuation preserves exact thought signatures & prior visual parts on the server!
                  inputParts.push({
                    type: 'image',
                    mime_type: parsedRefs[0].mime,
                    data: parsedRefs[0].b64,
                  });
                } else if (attempt.useMask && parsedMask) {
                  inputParts.push({
                    type: 'image',
                    mime_type: parsedRefs[0].mime,
                    data: parsedRefs[0].b64,
                    annotations: [{ type: 'image_metadata', reference_type: 'base_image' }],
                  });
                  inputParts.push({
                    type: 'image',
                    mime_type: 'image/png',
                    data: parsedMask.b64,
                    annotations: [{ type: 'image_metadata', reference_type: 'mask' }],
                  });
                  for (const extra of parsedRefs.slice(1)) {
                    inputParts.push({ type: 'image', mime_type: extra.mime, data: extra.b64 });
                  }
                } else {
                  for (const r of parsedRefs) {
                    inputParts.push({ type: 'image', mime_type: r.mime, data: r.b64 });
                  }
                }
              }
              inputParts.push({ type: 'text', text: strictIdentityDirective });

              const responseFormat: Record<string, unknown> = { type: 'image' };
              if (!isEditMode && aspectRatio) {
                responseFormat.aspect_ratio = aspectRatio;
              }
              if (attempt.model === 'gemini-nano-banana-3') {
                responseFormat.image_size = '1K';
              }

              const reqPayload: Record<string, unknown> = {
                model: attempt.model,
                input: !isEditMode && parsedRefs.length === 0 ? strictIdentityDirective : inputParts,
                response_format: responseFormat,
                store: isEditMode && attempt.model === IMAGE_EDIT_MODEL,
              };
              if (attempt.usePrevId && verifiedPriorInteractionId) {
                reqPayload.previous_interaction_id = verifiedPriorInteractionId;
              }

              const interaction = (await attempt.client.interactions.create(
                reqPayload as Parameters<typeof attempt.client.interactions.create>[0]
              )) as {
                id?: string;
                output_image?: { data?: string; mime_type?: string };
                steps?: Array<{
                  type?: string;
                  content?: Array<{ type?: string; data?: string; mime_type?: string }>;
                }>;
              };

              const extracted = extractInteractionImage(interaction);
              if (extracted.data) {
                const mimeType = extracted.mime || 'image/png';
                recordVerifiedModelStatus(attempt.model, 'available', `Verified live via ${isEditMode ? 'edit' : 'generate'} request.`);
                const nextSessionId = requestedSessionId || crypto.randomBytes(12).toString('hex');
                if (isEditMode && extracted.id && attempt.model === IMAGE_EDIT_MODEL) {
                  imageEditSessions.set(nextSessionId, {
                    interactionId: extracted.id,
                    ownerKey: callerKey,
                    model: attempt.model,
                    updatedAt: Date.now(),
                  });
                }
                res.json({
                  mode: isEditMode ? 'edit' : 'generate',
                  engineUsed: attempt.useMask ? `${attempt.model}-hardmask` : attempt.model,
                  usedHardMask: attempt.useMask,
                  sourceImageLock: isEditMode,
                  editSessionId: isEditMode ? nextSessionId : undefined,
                  title: prompt.slice(0, 64),
                  aspectRatio,
                  style,
                  mimeType,
                  explanation: explanationText,
                  imageDataUrl: `data:${mimeType};base64,${extracted.data}`,
                });
                return;
              }
            } catch (imgErr: unknown) {
              const msg = imgErr instanceof Error ? imgErr.message : '';
              const classified = classifyGeminiImageError(imgErr, attempt.model);
              const cleanDetail = msg.replace(/\s+/g, ' ').slice(0, 220) || classified.message;
              recordVerifiedModelStatus(attempt.model, classified.status, cleanDetail);
              attemptedModels.push({
                model: attempt.model,
                apiVersion: attempt.apiVersion,
                status: classified.status,
                code: classified.code,
                detail: cleanDetail,
              });
              if (
                classified.status === 'billing_required' ||
                classified.status === 'not_found' ||
                classified.status === 'auth_invalid'
              ) {
                seenFailedModel.add(attempt.model);
              }
              if (isQuotaOrBillingErr(msg)) {
                sawQuotaError = true;
              }
            }
          }

          if (sawQuotaError) {
            geminiImageFreeTierCooldownUntil = Date.now() + 2 * 60 * 1000;
          }

          // Return structured per-model diagnostics immediately in Edit Mode!
          if (isEditMode) {
            const hasKey = Boolean(resolveServerGeminiKey());
            const billingBlocked = attemptedModels.some((m) => m.status === 'billing_required');
            res.status(hasKey ? 429 : 503).json({
              code: hasKey ? (billingBlocked ? 'BILLING_REQUIRED' : 'QUOTA_EXHAUSTED') : 'KEY_NOT_CONFIGURED',
              error: hasKey
                ? 'Generative AI photo editing (Gemini image models) is locked at Free Tier limit: 0 on this key. Your original photo is safe — use the free tools right in ELISA instead (₹0 cost).'
                : 'GEMINI_API_KEY is not configured on the server. Your original photograph is preserved untouched.',
              attemptedModels,
              originalPreserved: true,
              sourceImageLock: true,
              recommendedLocalTools: true,
              localToolAvailable: true,
              localToolHint:
                'Click "Open in Local Free Editor" to edit at ₹0 cost: Photo Layer Composite (place a real person onto a chair with Vision auto-position), Recolor, Text/Object Heal, Blur, Brighten, Remove BG, Crop, Resize, Upscale 2x, and Overlays.',
            });
            return;
          }
        }

        // STRICT SOURCE IMAGE LOCK & ZERO-COST SAFETY RULE (covers cooldown path too):
        // NEVER silently fall back to FLUX, Qwen, or text-to-image when editing a user's photograph!
        if (isEditMode) {
          const hasKey = Boolean(resolveServerGeminiKey());
          res.status(hasKey ? 429 : 503).json({
            code: hasKey ? 'BILLING_REQUIRED' : 'KEY_NOT_CONFIGURED',
            error: hasKey
              ? 'Generative AI photo editing (Gemini image models) is locked at Free Tier limit: 0 on this key. Your original photo is safe — use the free tools right in ELISA instead (₹0 cost).'
              : 'GEMINI_API_KEY is not configured on the server. Your original photograph is preserved untouched.',
            originalPreserved: true,
            sourceImageLock: true,
            recommendedLocalTools: true,
            localToolAvailable: true,
            localToolHint:
              'Click "Open in Local Free Editor" to edit at ₹0 cost: Photo Layer Composite (place a real person onto a chair with Vision auto-position), Recolor, Text/Object Heal, Blur, Brighten, Remove BG, Crop, Resize, Upscale 2x, and Overlays.',
          });
          return;
        }

        await runFreeRasterImage('gemini-free-tier-fallback');
        return;
      }

      // Optional Local Stable Diffusion WebUI (AUTOMATIC1111 / Forge on 127.0.0.1:7860)
      if (requestedEngine === 'local-sd') {
        const sdUrl = getSafeLocalRuntimeUrl(process.env.SD_WEBUI_URL, 'http://127.0.0.1:7860');
        if (!sdUrl) {
          res.status(400).json({ error: 'Invalid SD_WEBUI_URL (must be localhost / 127.0.0.1).' });
          return;
        }
        const sdRes = await fetch(`${sdUrl}/sdapi/v1/txt2img`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: `${prompt}, ${style}, highly detailed`,
            width: Math.min(1024, Math.round(dims.w / 64) * 64),
            height: Math.min(1024, Math.round(dims.h / 64) * 64),
            steps: 20,
          }),
        });
        if (!sdRes.ok) {
          res.status(502).json({
            error: `Local Stable Diffusion WebUI returned HTTP ${sdRes.status}. Ensure AUTOMATIC1111/Forge is started with --api at ${sdUrl}.`,
          });
          return;
        }
        const sdJson = (await sdRes.json()) as { images?: string[] };
        const imgB64 = sdJson.images?.[0];
        if (!imgB64) {
          res.status(502).json({ error: 'Local Stable Diffusion did not return an image frame.' });
          return;
        }
        res.json({
          mode: 'generate',
          engineUsed: 'local-sd',
          title: prompt.slice(0, 64),
          aspectRatio,
          style,
          imageDataUrl: imgB64.startsWith('data:') ? imgB64 : `data:image/png;base64,${imgB64}`,
        });
        return;
      }

      // Optional OpenAI Image Generation (requires user OPENAI_API_KEY)
      if (requestedEngine === 'openai') {
        const openaiKey = process.env.OPENAI_API_KEY?.trim();
        if (!openaiKey) {
          res.status(503).json({
            error: 'OpenAI API key is not configured. Add your OpenAI key in Settings > API Keys (Windows DPAPI Vault).',
            code: 'API_KEY_NOT_CONFIGURED',
          });
          return;
        }
        const size =
          aspectRatio === '16:9'
            ? '1536x1024'
            : aspectRatio === '3:4'
              ? '1024x1536'
              : '1024x1024';
        const oaRes = await fetch('https://api.openai.com/v1/images/generations', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${openaiKey}`,
          },
          body: JSON.stringify({
            model: 'gpt-image-1',
            prompt: `${prompt}. Style: ${style}`,
            size,
          }),
        });
        if (!oaRes.ok) {
          const errText = await oaRes.text().catch(() => '');
          res.status(oaRes.status).json({ error: `OpenAI Images error (${oaRes.status}): ${errText.slice(0, 220)}` });
          return;
        }
        const oaJson = (await oaRes.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
        const first = oaJson.data?.[0];
        if (!first?.b64_json && !first?.url) {
          res.status(502).json({ error: 'OpenAI Images API did not return image data.' });
          return;
        }
        res.json({
          mode: 'generate',
          engineUsed: 'openai',
          title: prompt.slice(0, 64),
          aspectRatio,
          style,
          imageDataUrl: first.b64_json ? `data:image/png;base64,${first.b64_json}` : first.url,
        });
        return;
      }

      // Default Zero-Cost Engine: Gemini Structured Vector / SVG Artwork (exported as PNG or JPG client-side)
      const ai = createGeminiClient();
      if (!ai) {
        const envHint = process.env.ELISA_DESKTOP_APP === '1'
          ? 'Open Settings > API Keys to store your Gemini key in Windows DPAPI Vault, or select Local Stable Diffusion.'
          : process.env.ELISA_ENV_PATH
            ? `Add GEMINI_API_KEY="your_key" inside "${process.env.ELISA_ENV_PATH}" and restart ELISA-VOICE.`
            : 'Add GEMINI_API_KEY in Settings > Secrets to enable Image Studio.';
        res.status(503).json({
          error: `Google Gemini API credentials are not configured on the server. ${envHint}`,
          code: 'API_KEY_NOT_CONFIGURED',
        });
        return;
      }

      const response = await ai.models.generateContent({
        model: PRIMARY_FAST_MODEL,
        contents: `Create a rich, layered, high-craft SVG illustration for: "${prompt}".
Style direction: ${style}.
Canvas viewBox must be strictly "0 0 ${dims.w} ${dims.h}" with width="${dims.w}" height="${dims.h}".
Requirements:
- Return ONLY raw valid SVG markup starting with <svg and ending with </svg>. No markdown fences, no commentary.
- Use rich <defs> gradients (<linearGradient>, <radialGradient>), crisp geometric/organic shapes, balanced lighting, depth layers, and clean typography if appropriate.
- Do not include <script>, event attributes (onload/onclick), or external href/xlink:href URLs.`,
        config: {
          systemInstruction:
            'You are a master vector illustrator and digital designer. Always output clean, safe, standalone SVG XML with rich visual composition.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });

      const rawText = (response.text ?? '').trim();
      const svgMatch = rawText.match(/<svg[\s\S]*<\/svg>/i);
      if (!svgMatch) {
        res.status(502).json({ error: 'Model did not return valid visual artwork. Please try refining your prompt.' });
        return;
      }

      const safeSvg = svgMatch[0]
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '');

      res.json({
        mode: 'generate',
        engineUsed: 'gemini-svg',
        title: prompt.slice(0, 64),
        aspectRatio,
        style,
        svg: safeSvg,
      });
    } catch (err: unknown) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to process Image Studio request.',
      });
    }
  });

  // Live Video Generation & Image-to-Video (gemini-omni-1.2-flash on v1beta)
  app.post('/api/video/generate', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const mediaBetaAi = createMediaBetaClient();
    if (!mediaBetaAi) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server.',
        code: 'API_KEY_NOT_CONFIGURED',
      });
      return;
    }
    const body = req.body as {
      prompt?: string;
      imageDataUrl?: string;
      mimeType?: string;
      aspectRatio?: '16:9' | '9:16';
      duration?: string;
      resolution?: '360p' | '720p' | '1080p';
    };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 1200) : '';
    if (!prompt) {
      res.status(400).json({ error: 'A video prompt is required.' });
      return;
    }
    const aspectRatio = body.aspectRatio === '9:16' ? '9:16' : '16:9';
    const resolution =
      body.resolution === '360p' || body.resolution === '1080p' ? body.resolution : '720p';
    const durationNum = Math.min(10, Math.max(3, Number(String(body.duration || '5').replace(/[^0-9]/g, '')) || 5));
    const duration = `${durationNum}s`;

    let input: string | Array<{ type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }> =
      prompt;
    if (typeof body.imageDataUrl === 'string' && body.imageDataUrl.startsWith('data:image/')) {
      const commaIdx = body.imageDataUrl.indexOf(',');
      const header = commaIdx >= 0 ? body.imageDataUrl.slice(5, commaIdx) : '';
      const mime = (header.split(';')[0] || body.mimeType || 'image/png').trim();
      const b64 = commaIdx >= 0 ? body.imageDataUrl.slice(commaIdx + 1).trim() : '';
      if (b64) {
        input = [
          { type: 'image', mime_type: mime, data: b64 },
          { type: 'text', text: prompt },
        ];
      }
    }

    try {
      const interaction = await mediaBetaAi.interactions.create(
        {
          model: VIDEO_GEN_MODEL,
          input,
          background: false,
          store: false,
          stream: false,
          response_format: {
            type: 'video',
            aspect_ratio: aspectRatio,
            duration,
            resolution,
          },
        },
        { timeout: 300_000 }
      );
      const videoPart = interaction.output_video;
      let videoBuffer: Buffer | null = null;
      if (videoPart?.data) {
        videoBuffer = Buffer.from(videoPart.data, 'base64');
      } else if (videoPart?.uri) {
        const parsedUri = new URL(videoPart.uri);
        if (
          parsedUri.protocol !== 'https:' ||
          parsedUri.hostname !== 'generativelanguage.googleapis.com'
        ) {
          throw new Error(`Unexpected video output host: ${parsedUri.origin}`);
        }
        const upstream = await fetch(parsedUri, {
          headers: { 'x-goog-api-key': resolveServerGeminiKey() ?? '' },
        });
        if (!upstream.ok) {
          throw new Error(`Video download failed: HTTP ${upstream.status}`);
        }
        videoBuffer = Buffer.from(await upstream.arrayBuffer());
      }
      if (!videoBuffer) {
        res.status(502).json({
          error: `No video output returned (status: ${interaction.status ?? 'unknown'}).`,
        });
        return;
      }
      res.setHeader('Content-Type', videoPart?.mime_type || 'video/mp4');
      res.setHeader('X-Elisa-Model', VIDEO_GEN_MODEL);
      res.send(videoBuffer);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Video generation failed.';
      const isPaidGate =
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('403') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.toLowerCase().includes('billing');
      res.status(isPaidGate ? 402 : 502).json({
        error: isPaidGate
          ? `Video generation (${VIDEO_GEN_MODEL}) requires a billing-enabled Gemini API key. (${msg})`
          : msg,
        code: isPaidGate ? 'PAID_API_REQUIRED' : 'VIDEO_GEN_FAILED',
      });
    }
  });

  // Real Text-to-Speech Generation (gemini-3.8-flash-lite-tts on v1beta)
  app.post('/api/audio/tts', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const audioAi = createAudioClient();
    if (!audioAi) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }
    const body = req.body as { text?: string; voice?: string; style?: string; language?: string };
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 3000) : '';
    if (!text) {
      res.status(400).json({ error: 'Text is required for audio generation.' });
      return;
    }
    const allowedVoices = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);
    const voice = typeof body.voice === 'string' && allowedVoices.has(body.voice) ? body.voice : 'Kore';
    const langCode = body.language === 'hi' ? 'hi-IN' : 'en-US';
    try {
      const interaction = await audioAi.interactions.create({
        model: TTS_MODEL,
        input: [
          {
            type: 'text',
            text,
            annotations: [
              {
                type: 'speech_metadata',
                style: typeof body.style === 'string' && body.style.trim() ? body.style.trim().slice(0, 120) : 'Natural, warm, clear narrator',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: langCode, voice }],
        },
        store: false,
      });
      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'TTS model returned no audio data.' });
        return;
      }
      const wavBuffer = Buffer.from(audio.data, 'base64');
      res.setHeader('Content-Type', audio.mime_type || 'audio/wav');
      res.setHeader('X-Elisa-Model', TTS_MODEL);
      res.send(wavBuffer);
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Audio generation failed.',
      });
    }
  });

  // Real Audio Transcription (gemini-3.5-transcribe on v1beta)
  app.post('/api/audio/transcribe', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const audioAi = createAudioClient();
    if (!audioAi) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }
    const body = req.body as { audioDataUrl?: string; mimeType?: string };
    const rawUrl = typeof body.audioDataUrl === 'string' ? body.audioDataUrl : '';
    if (!rawUrl.startsWith('data:')) {
      res.status(400).json({ error: 'A valid base64 audio data URL is required.' });
      return;
    }
    const commaIdx = rawUrl.indexOf(',');
    const header = commaIdx >= 0 ? rawUrl.slice(5, commaIdx) : '';
    const mimeType = (header.split(';')[0] || body.mimeType || 'audio/mpeg').trim();
    const b64 = commaIdx >= 0 ? rawUrl.slice(commaIdx + 1).trim() : '';
    if (!b64) {
      res.status(400).json({ error: 'Audio payload is empty.' });
      return;
    }
    try {
      const interaction = await audioAi.interactions.create({
        model: TRANSCRIBE_MODEL,
        input: [
          { type: 'audio', data: b64, mime_type: mimeType },
          { type: 'text', text: 'Transcribe this audio accurately with clean punctuation.' },
        ],
        store: false,
      });
      res.json({ transcript: interaction.output_text ?? '', model: TRANSCRIBE_MODEL });
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Audio transcription failed.',
      });
    }
  });

  // Grounded Deep Research Endpoint (Protected, SSE progress + citations)
  app.post('/api/deep-research', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }
    const body = req.body as { topic?: string; language?: LanguageCode };
    const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 1200) : '';
    if (!topic) {
      res.status(400).json({ error: 'A research topic is required.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const langDirective = buildLanguageDirective(body.language);
    try {
      res.write(`data: ${JSON.stringify({ status: 'Searching web sources and cross-checking facts...' })}\n\n`);
      const responseStream = await ai.models.generateContentStream({
        model: PRIMARY_DEEP_MODEL,
        contents: `Conduct an in-depth, well-structured Deep Research report on:\n"${topic}"\n\nInclude:\n1. Executive Summary\n2. Key Findings & Evidence\n3. Detailed Breakdown / Comparison Table (Markdown)\n4. Risks, Caveats & Data Gaps\n5. Actionable Recommendations\n\nCite real web sources returned by search grounding.\n${langDirective}`,
        config: {
          systemInstruction:
            'You are ELISA Deep Research Analyst. Produce accurate, source-grounded, comprehensive Markdown reports. Never fabricate citations.',
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const sourceMap = new Map<string, WebSource>();
      for await (const chunk of responseStream) {
        if (chunk.text) {
          res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
        }
        const chunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (Array.isArray(chunks)) {
          for (const gc of chunks) {
            const uri = gc?.web?.uri;
            const title = gc?.web?.title;
            if (typeof uri === 'string' && isSafeHttpUrl(uri) && !sourceMap.has(uri)) {
              sourceMap.set(uri, { uri, title: typeof title === 'string' && title.trim() ? title.trim() : uri });
            }
          }
        }
      }
      res.write(
        `data: ${JSON.stringify({ done: true, webSearchUsed: sourceMap.size > 0, sources: Array.from(sourceMap.values()) })}\n\n`
      );
    } catch (err: unknown) {
      res.write(
        `data: ${JSON.stringify({ error: err instanceof Error ? err.message : 'Deep Research failed.' })}\n\n`
      );
    } finally {
      res.end();
    }
  });

  // Live Google Maps Grounding Endpoint
  app.post('/api/maps/search', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      const envHint = process.env.ELISA_ENV_PATH
        ? `Add GEMINI_API_KEY="your_key" inside "${process.env.ELISA_ENV_PATH}" and restart ELISA-VOICE.`
        : 'Add GEMINI_API_KEY in Settings > Secrets to enable live Maps search.';
      res.status(503).json({
        error: `Google Gemini API credentials are not configured on the server. ${envHint}`,
        code: 'API_KEY_NOT_CONFIGURED',
      });
      return;
    }

    const body = req.body as {
      query?: string;
      latitude?: number;
      longitude?: number;
    };
    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 600) : '';
    if (!query) {
      res.status(400).json({ error: 'Search query is required.' });
      return;
    }

    try {
      const hasCoords =
        typeof body.latitude === 'number' &&
        Number.isFinite(body.latitude) &&
        typeof body.longitude === 'number' &&
        Number.isFinite(body.longitude);

      const response = await ai.models.generateContent({
        model: PRIMARY_FAST_MODEL,
        contents: query,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          tools: [{ googleMaps: {} }],
          ...(hasCoords
            ? {
                toolConfig: {
                  retrievalConfig: {
                    latLng: {
                      latitude: body.latitude as number,
                      longitude: body.longitude as number,
                    },
                  },
                },
              }
            : {}),
        },
      });

      const placesMap = new Map<
        string,
        { title: string; uri: string; snippets: string[] }
      >();
      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
      if (Array.isArray(chunks)) {
        for (const chunk of chunks) {
          const mapInfo = chunk?.maps as
            | {
                uri?: string;
                title?: string;
                placeAnswerSources?: { reviewSnippets?: Array<{ content?: string }> };
              }
            | undefined;
          const uri = mapInfo?.uri;
          if (typeof uri === 'string' && isSafeHttpUrl(uri)) {
            const snippets = Array.isArray(mapInfo?.placeAnswerSources?.reviewSnippets)
              ? mapInfo.placeAnswerSources.reviewSnippets
                  .map((r) => (typeof r?.content === 'string' ? r.content.trim() : ''))
                  .filter(Boolean)
                  .slice(0, 2)
              : [];
            placesMap.set(uri, {
              uri,
              title:
                typeof mapInfo?.title === 'string' && mapInfo.title.trim()
                  ? mapInfo.title.trim()
                  : uri,
              snippets,
            });
          }
        }
      }

      res.json({
        text: response.text ?? '',
        places: Array.from(placesMap.values()),
      });
    } catch (err: unknown) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Maps grounding search failed.',
      });
    }
  });

  // Live Song Lyrics Generator (Original Hindi or English compositions from theme/title or user's lyrics)
  app.post('/api/song', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    const body = req.body as {
      query?: string;
      userName?: string;
      language?: 'auto' | 'hi-IN' | 'en-US';
      customLyrics?: string;
      voiceGender?: 'female' | 'male';
    };
    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 240) : '';
    const customLyricsRaw =
      typeof body.customLyrics === 'string' ? body.customLyrics.trim().slice(0, 1800) : '';
    const userName =
      typeof body.userName === 'string' && body.userName.trim() ? body.userName.trim().slice(0, 40) : '';
    const requestedLang =
      body.language === 'hi-IN' || body.language === 'en-US' ? body.language : 'auto';

    if (!query && !customLyricsRaw) {
      res.status(400).json({ error: 'Song request, theme, or original lyrics are required.' });
      return;
    }

    if (customLyricsRaw) {
      const parsedLines = customLyricsRaw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 12);
      if (parsedLines.length > 0) {
        const hasDevanagariOrHindi = /[\u0900-\u097F]|\b(?:dil|pyar|ishq|zindagi|raat|chaand|mohabbat|tum|hum|sanam)\b/i.test(
          customLyricsRaw
        );
        res.json({
          title: query || parsedLines[0].slice(0, 48),
          mood: 'romantic',
          lang: requestedLang !== 'auto' ? requestedLang : hasDevanagariOrHindi ? 'hi-IN' : 'en-US',
          lines: parsedLines,
        });
        return;
      }
    }

    if (!ai) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }

    const langDirective =
      requestedLang === 'hi-IN'
        ? 'Write in warm, lyrical Hindi (clear natural Romanized Hinglish letters so singing vocal synthesis pronounces every syllable smoothly).'
        : requestedLang === 'en-US'
          ? 'Write in melodic, rhythmic English.'
          : 'Match the language of the request (clear Romanized Hinglish for Hindi/Indian themes, or English for English requests).';

    const promptText = `User ${userName ? `(${userName}) ` : ''}requested an original song for: "${query}".
${langDirective}
Compose 6 short, poetic, rhythmic, melodically singable original verse/chorus lines inspired by this theme or title (do NOT reproduce copyrighted commercial song lyrics verbatim; create an original heartfelt composition).
Return ONLY valid JSON: {"title":"Song Title","mood":"romantic|upbeat|lullaby|folk","lang":"hi-IN|en-US","lines":["line 1","line 2","line 3","line 4","line 5","line 6"]}`;

    const candidateModels = [PRIMARY_FAST_MODEL, PRIMARY_DEEP_MODEL];
    let lastError: unknown = null;

    for (const modelName of candidateModels) {
      try {
        const config: {
          responseMimeType: string;
          systemInstruction: string;
          thinkingConfig?: { thinkingLevel: ThinkingLevel };
        } = {
          responseMimeType: 'application/json',
          systemInstruction:
            'You are a gifted Hindi and English songwriter and vocalist. Given any song theme, title, or mood, compose 6 original, melodic, rhythmic, singable lines as strictly valid JSON without reproducing copyrighted commercial lyrics.',
        };
        if (modelName === PRIMARY_FAST_MODEL) {
          config.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL };
        }

        const response = await ai.models.generateContent({
          model: modelName,
          contents: promptText,
          config,
        });
        const raw = (response.text ?? '').trim();
        const parsed = JSON.parse(raw) as {
          title?: string;
          mood?: string;
          lang?: string;
          lines?: string[];
        };
        const lines = Array.isArray(parsed.lines)
          ? parsed.lines.map((l) => String(l).trim()).filter(Boolean).slice(0, 10)
          : [];
        if (lines.length === 0) {
          throw new Error('Empty song lines');
        }
        res.json({
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : query,
          mood:
            parsed.mood === 'upbeat' || parsed.mood === 'lullaby' || parsed.mood === 'folk'
              ? parsed.mood
              : 'romantic',
          lang:
            requestedLang !== 'auto'
              ? requestedLang
              : typeof parsed.lang === 'string' && parsed.lang.trim()
                ? parsed.lang
                : 'hi-IN',
          lines,
        });
        return;
      } catch (err: unknown) {
        lastError = err;
      }
    }

    res.status(500).json({
      error: lastError instanceof Error ? lastError.message : 'Unable to generate song verses.',
    });
  });

  // Singing Voice Synthesizer supporting Female & Male voices (returns WAV vocal track)
  const songAudioCache = new Map<string, { audioBase64: string; mimeType: string; voiceName: string }>();

  app.post('/api/song-audio', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const ttsAi = createTtsClient();
    if (!ttsAi) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }

    const body = req.body as {
      title?: string;
      mood?: string;
      lang?: string;
      lines?: string[];
      voiceGender?: 'female' | 'male';
    };
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : 'Original Song';
    const mood = typeof body.mood === 'string' ? body.mood.trim() : 'romantic';
    const voiceGender: 'female' | 'male' = body.voiceGender === 'male' ? 'male' : 'female';
    const lines = Array.isArray(body.lines)
      ? body.lines.map((l) => String(l).trim()).filter(Boolean).slice(0, 10)
      : [];

    if (lines.length === 0) {
      res.status(400).json({ error: 'Song lines are required.' });
      return;
    }

    const cacheKey = `sing-v3::${voiceGender}::${title}::${mood}::${lines.join('|')}`;
    const cached = songAudioCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const cleanLines = lines
      .map((l) => l.replace(/[.,!?;]+$/g, '').trim())
      .filter(Boolean);

    const flashLyrics = cleanLines.join(' ... <breath> ');
    const liteLyrics = cleanLines.join(' ... ');

    const singerPersona =
      voiceGender === 'male'
        ? 'natural adult male studio playback singer'
        : 'natural adult woman studio playback singer with warm, expressive, crystal-clear feminine timbre';

    const styleDirection =
      mood === 'upbeat'
        ? `Expressive ${singerPersona} actually SINGING joyfully in rhythm with sustained musical vowels, clear rising and falling melodic pitch, warm human vibrato, and smooth breath control — strictly singing like a real singer, NOT talking`
        : mood === 'lullaby'
          ? `Soft, emotional ${singerPersona} SINGING a dreamy slow melody with elongated gentle vowels, delicate pitch glides (meend), warm human vibrato, and soulful tender breath — strictly singing, NOT spoken prose`
          : `Melodious ${singerPersona} actually SINGING a heartfelt song with expressive musical pitch contours, sustained lyrical vowels, warm emotional vibrato, and seamless flowing rhythm — sing like a real studio vocalist, NOT talking`;

    const voiceName =
      voiceGender === 'male'
        ? mood === 'upbeat'
          ? 'Puck'
          : 'Fenrir'
        : mood === 'upbeat'
          ? 'Zephyr'
          : 'Kore';

    const ttsModels = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];
    let lastError: unknown = null;

    for (const modelName of ttsModels) {
      try {
        const textForModel = modelName === 'gemini-3.8-flash-tts' ? flashLyrics : liteLyrics;
        const partPayload = {
          text: textForModel,
          speechMetadata: {
            style: styleDirection,
          },
        };

        const response = await ttsAi.models.generateContent({
          model: modelName,
          contents: [
            {
              role: 'user',
              parts: [partPayload as unknown as { text: string }],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName,
                },
              },
            },
          },
        });

        const part = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
        const audioBase64 = part?.data;
        const mimeType = part?.mimeType || 'audio/wav';
        if (audioBase64) {
          if (songAudioCache.size > 30) {
            const firstKey = songAudioCache.keys().next().value;
            if (firstKey) songAudioCache.delete(firstKey);
          }
          const resultPayload = { audioBase64, mimeType, voiceName };
          songAudioCache.set(cacheKey, resultPayload);
          res.json(resultPayload);
          return;
        }
      } catch (err: unknown) {
        lastError = err;
      }
    }

    const rawMsg =
      lastError instanceof Error ? lastError.message : 'Unable to synthesize singing vocal audio.';
    const isQuota = rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED');
    const isAuth = rawMsg.includes('403') || rawMsg.includes('PERMISSION_DENIED') || rawMsg.includes('API_KEY_INVALID');
    const isBusy = rawMsg.includes('503') || rawMsg.includes('UNAVAILABLE');

    const friendlyError = isQuota
      ? 'Free-tier AI singing vocal quota (10 requests/day) is temporarily exhausted on this server key. Please wait for the quota window to reset or enable a billed Gemini key.'
      : isAuth
        ? 'Gemini API key was rejected for audio synthesis. Please verify GEMINI_API_KEY in server configuration.'
        : isBusy
          ? 'AI singing model is temporarily busy. Please try again in a few moments.'
          : rawMsg;

    res.status(isQuota ? 429 : isBusy ? 503 : isAuth ? 403 : 500).json({
      error: friendlyError,
      code: isQuota ? 'QUOTA_EXCEEDED' : undefined,
    });
  });

  // Global Electrical Engineer Job Tailorer & Recruiter Q&A Auto-Answer Endpoint
  app.post('/api/jobs/tailor', requireVerifiedAuth, aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add your Gemini key in Settings > Secrets or API Vault.',
        code: 'API_KEY_NOT_CONFIGURED',
      });
      return;
    }

    const body = req.body as {
      company?: string;
      roleTitle?: string;
      location?: string;
      jobDescription?: string;
      profile?: {
        fullName?: string;
        targetRole?: string;
        preferredRegions?: string[];
        expectedSalary?: string;
        visaSponsorship?: string;
        engineeringTools?: string;
        resumeText?: string;
      };
      qaVault?: Array<{ question?: string; answer?: string }>;
    };

    const jobDescription = typeof body.jobDescription === 'string' ? body.jobDescription.trim().slice(0, 12000) : '';
    if (!jobDescription) {
      res.status(400).json({ error: 'Job description is required to generate tailored application assets.' });
      return;
    }

    const company = typeof body.company === 'string' && body.company.trim() ? body.company.trim().slice(0, 120) : 'Target Company';
    const roleTitle = typeof body.roleTitle === 'string' && body.roleTitle.trim() ? body.roleTitle.trim().slice(0, 140) : 'Electrical Design Engineer';
    const location = typeof body.location === 'string' && body.location.trim() ? body.location.trim().slice(0, 120) : 'Global';

    const profile = body.profile ?? {};
    const qaList = Array.isArray(body.qaVault)
      ? body.qaVault
          .slice(0, 20)
          .map((q) => ({
            question: typeof q?.question === 'string' ? q.question.trim().slice(0, 280) : '',
            answer: typeof q?.answer === 'string' ? q.answer.trim().slice(0, 1000) : '',
          }))
          .filter((q) => q.question)
      : [];

    const prompt = `Analyze this global Electrical Engineering job opportunity and tailor the candidate's application package strictly based on their actual Master Profile, Resume, and Q&A Vault (do not invent fake employers or certifications).

JOB OPPORTUNITY:
Company: ${company}
Role: ${roleTitle}
Location: ${location}
Job Description:
${jobDescription}

CANDIDATE MASTER PROFILE:
Full Name: ${String(profile.fullName || 'Candidate').slice(0, 80)}
Target Role: ${String(profile.targetRole || 'Electrical Design Engineer').slice(0, 120)}
Preferred Regions: ${Array.isArray(profile.preferredRegions) ? profile.preferredRegions.join(', ').slice(0, 240) : 'Global'}
Expected Compensation: ${String(profile.expectedSalary || 'Negotiable').slice(0, 120)}
Visa / Relocation Status: ${String(profile.visaSponsorship || 'Open to Visa Sponsorship').slice(0, 140)}
Tools & Standards: ${String(profile.engineeringTools || 'ETAP, AutoCAD Electrical, IEC, IEEE, NEC').slice(0, 400)}

UPLOADED RESUME EXCERPT:
${String(profile.resumeText || 'No resume uploaded yet; rely on profile tools and Q&A vault.').slice(0, 9000)}

PRE-DEFINED RECRUITER Q&A VAULT:
${qaList.map((q, idx) => `${idx + 1}. Q: ${q.question}\n   Saved A: ${q.answer}`).join('\n') || 'None saved'}

Return clean JSON with:
- matchScore (integer 0..100 realistically evaluating skill/standard/experience fit)
- strengths (3 to 5 concise bullet strings matching the JD)
- gaps (1 to 4 concise gap/watchout strings)
- tailoredSummary (3-4 line targeted resume summary aligned to ${company} and ${roleTitle})
- coverLetter (concise, professional 3-paragraph cover letter addressed to ${company} Hiring Team)
- tailoredAnswers (adapt each Recruiter Q&A Vault question concisely for ${company}/${roleTitle} — keep facts faithful to saved answers).`;

    try {
      const interaction = await ai.interactions.create({
        model: PRIMARY_FAST_MODEL,
        input: prompt,
        system_instruction:
          'You are an expert international Electrical & EPC Engineering Technical Recruiter and Career Strategist. Always produce structured, accurate JSON grounded strictly in the candidate profile and resume.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              matchScore: { type: 'integer' },
              strengths: { type: 'array', items: { type: 'string' } },
              gaps: { type: 'array', items: { type: 'string' } },
              tailoredSummary: { type: 'string' },
              coverLetter: { type: 'string' },
              tailoredAnswers: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    question: { type: 'string' },
                    answer: { type: 'string' },
                  },
                  required: ['question', 'answer'],
                },
              },
            },
            required: ['matchScore', 'strengths', 'gaps', 'tailoredSummary', 'coverLetter', 'tailoredAnswers'],
          },
        },
      });

      const raw = (interaction.output_text ?? '').trim();
      const parsed = JSON.parse(raw) as {
        matchScore?: number;
        strengths?: string[];
        gaps?: string[];
        tailoredSummary?: string;
        coverLetter?: string;
        tailoredAnswers?: Array<{ question?: string; answer?: string }>;
      };

      res.json({
        matchScore: Math.min(100, Math.max(0, Math.round(Number(parsed.matchScore ?? 72)))),
        strengths: Array.isArray(parsed.strengths) ? parsed.strengths.slice(0, 6).map(String) : [],
        gaps: Array.isArray(parsed.gaps) ? parsed.gaps.slice(0, 5).map(String) : [],
        tailoredSummary: typeof parsed.tailoredSummary === 'string' ? parsed.tailoredSummary : '',
        coverLetter: typeof parsed.coverLetter === 'string' ? parsed.coverLetter : '',
        tailoredAnswers: Array.isArray(parsed.tailoredAnswers)
          ? parsed.tailoredAnswers.map((item) => ({
              question: String(item?.question || ''),
              answer: String(item?.answer || ''),
            }))
          : [],
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to tailor job application.';
      res.status(500).json({ error: msg });
    }
  });

  const apkReleasePath = path.resolve(PROJECT_ROOT, 'release', 'ELISA-VOICE-1.0.0.apk');

  app.get('/api/apk-status', (_req: Request, res: Response) => {
    try {
      if (fsSync.existsSync(apkReleasePath)) {
        const stat = fsSync.statSync(apkReleasePath);
        res.json({
          available: true,
          fileName: 'ELISA-VOICE-1.0.0.apk',
          sizeBytes: stat.size,
          downloadUrl: '/downloads/ELISA-VOICE-1.0.0.apk',
        });
        return;
      }
    } catch {
      // Ignore stat error
    }
    res.json({ available: false, fileName: 'ELISA-VOICE-1.0.0.apk', sizeBytes: 0 });
  });

  app.get('/downloads/ELISA-VOICE-1.0.0.apk', (_req: Request, res: Response) => {
    if (!fsSync.existsSync(apkReleasePath)) {
      res.status(404).json({ error: 'Android APK not built yet.' });
      return;
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.download(apkReleasePath, 'ELISA-VOICE-1.0.0.apk');
  });

  const httpServer = http.createServer(app);

  // Ultra-Fast Gemini Live Real-Time Voice & Barge-In WebSocket Bridge (/api/live-voice)
  const liveWss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    void (async () => {
      try {
        const parsed = new URL(request.url || '/', 'http://localhost');
        if (parsed.pathname !== '/api/live-voice') {
          return;
        }
        const token = parsed.searchParams.get('token');
        const verified = token ? await verifyFirebaseIdToken(token) : null;
        if (!(verified && verified.emailVerified) && !isLocalDesktopLoopback(request)) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        const ip = getClientIp(request);
        const rateStatus = checkAiRateLimit(ip);
        if (!rateStatus.allowed) {
          socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
          socket.destroy();
          return;
        }
        liveWss.handleUpgrade(request, socket, head, (ws) => {
          liveWss.emit('connection', ws, request);
        });
      } catch {
        socket.destroy();
      }
    })();
  });

  liveWss.on('connection', async (clientWs: WebSocket, req: http.IncomingMessage) => {
    const parsedUrl = new URL(req.url || '/api/live-voice', 'http://localhost');
    const langParam = (parsedUrl.searchParams.get('lang') || 'auto') as LanguageCode;
    const userName = (parsedUrl.searchParams.get('userName') || '').trim().slice(0, 48);

    const liveAi = createLiveGeminiClient();
    if (!liveAi) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          code: 'API_KEY_NOT_CONFIGURED',
          message: 'GEMINI_API_KEY is not configured on the server.',
        })
      );
      clientWs.close();
      return;
    }

    const langDirective = buildLanguageDirective(langParam);
    const liveSystemPrompt = `You are ELISA, a warm, responsive, natural-sounding female AI voice companion. Keep spoken replies concise, conversational, and clear.${
      userName && userName.toLowerCase() !== 'workspace user'
        ? ` The user's name is ${userName}.`
        : ''
    } ${langDirective}`;

    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let closed = false;

    try {
      liveSession = await liveAi.live.connect({
        model: LIVE_VOICE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
          },
          systemInstruction: liveSystemPrompt,
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (closed || clientWs.readyState !== 1) return;
            const sc = message.serverContent;
            if (sc?.interrupted) {
              clientWs.send(JSON.stringify({ type: 'interrupted' }));
            }
            if (sc?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ type: 'input_transcript', text: sc.inputTranscription.text })
              );
            }
            if (sc?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ type: 'output_transcript', text: sc.outputTranscription.text })
              );
            }
            for (const part of sc?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(
                  JSON.stringify({
                    type: 'audio',
                    data: part.inlineData.data,
                    mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                  })
                );
              }
            }
            if (sc?.turnComplete) {
              clientWs.send(JSON.stringify({ type: 'turn_complete' }));
            }
          },
          onerror: (err: unknown) => {
            if (!closed && clientWs.readyState === 1) {
              clientWs.send(
                JSON.stringify({
                  type: 'error',
                  message: err instanceof Error ? err.message : 'Gemini Live connection error.',
                })
              );
            }
          },
          onclose: () => {
            if (!closed && clientWs.readyState === 1) {
              clientWs.close();
            }
          },
        },
      });

      if (!closed && clientWs.readyState === 1) {
        clientWs.send(JSON.stringify({ type: 'ready', model: LIVE_VOICE_MODEL }));
      }
    } catch (err: unknown) {
      if (clientWs.readyState === 1) {
        clientWs.send(
          JSON.stringify({
            type: 'error',
            message: err instanceof Error ? err.message : 'Unable to start Gemini Live session.',
          })
        );
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (rawData) => {
      if (!liveSession || closed) return;
      try {
        const msg = JSON.parse(rawData.toString()) as {
          type?: string;
          data?: string;
          text?: string;
          language?: LanguageCode;
        };
        if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
          liveSession.sendRealtimeInput({ text: msg.text.trim().slice(0, 1500) });
        } else if (msg.type === 'lang' && msg.language) {
          liveSession.sendContextUpdate({
            systemInstruction: `You are ELISA, a warm female AI voice companion. ${buildLanguageDirective(msg.language)}`,
          });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    const cleanup = () => {
      closed = true;
      try {
        liveSession?.close();
      } catch {
        // Ignore close error
      }
    };
    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(DIST_DIR));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  httpServer.listen(PORT, LISTEN_HOST, () => {
    console.log(`ELISA-VOICE server listening on http://${LISTEN_HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ELISA-VOICE server:', err);
  process.exit(1);
});
