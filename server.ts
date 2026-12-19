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
const DATA_DIR = process.env.ELISA_DATA_DIR
  ? path.resolve(process.env.ELISA_DATA_DIR)
  : path.resolve(PROJECT_ROOT, '.data');
const SHARES_DIR = path.resolve(DATA_DIR, 'shares');

const PRIMARY_FAST_MODEL = 'gemini-3.5-flash-lite';
const PRIMARY_DEEP_MODEL = 'gemini-4-hydrogen';
const LIVE_VOICE_MODEL = 'gemini-4-live';
const ALLOWED_GEMINI_MODELS = new Set([PRIMARY_FAST_MODEL, PRIMARY_DEEP_MODEL]);
const OPENAI_MODELS = new Set(['gpt-4o-mini', 'gpt-4o']);
const ANTHROPIC_MODELS = new Set(['claude-3-5-haiku-latest', 'claude-sonnet-4-20250514']);
const WORKSPACE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const SHARE_ID_RE = /^[a-zA-Z0-9_-]{8,32}$/;
const FALLBACK_PUBLIC_URL =
  'https://ais-pre-bv6os7lbuby3pfjjbnr5rg-452689178807.asia-northeast1.run.app';
const LISTEN_HOST = process.env.ELISA_HOST?.trim() || '0.0.0.0';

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
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.mkdir(SHARES_DIR, { recursive: true });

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
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Firebase-AppCheck');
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
      memories?: Array<{ category?: string; content?: string }>;
    };

    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      res.status(400).json({ error: 'Messages array is required.', code: 'INVALID_REQUEST' });
      return;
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
        : 'You are ELISA, a warm, fast, helpful, and precise female AI assistant on ELISA-VOICE. Reply directly and clearly with clean Markdown and fenced code blocks where useful.';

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

  // Live Image Studio 2.0: creates raster PNG/JPG (Local Stable Diffusion / OpenAI) or crisp Gemini vector graphics, plus Vision analysis
  app.post('/api/images/studio', aiRateLimitMiddleware, async (req: Request, res: Response) => {
    const body = req.body as {
      mode?: 'generate' | 'analyze';
      engine?: 'auto' | 'gemini-svg' | 'local-sd' | 'openai';
      prompt?: string;
      style?: string;
      aspectRatio?: '1:1' | '16:9' | '4:3' | '3:4';
      imageDataUrl?: string;
      mimeType?: string;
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
      const style = typeof body.style === 'string' && body.style.trim() ? body.style.trim() : 'Digital Illustration';
      const requestedEngine = body.engine || 'auto';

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

  // Live Google Maps Grounding Endpoint
  app.post('/api/maps/search', aiRateLimitMiddleware, async (req: Request, res: Response) => {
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
  app.post('/api/song', aiRateLimitMiddleware, async (req: Request, res: Response) => {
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

  app.post('/api/song-audio', aiRateLimitMiddleware, async (req: Request, res: Response) => {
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
  app.post('/api/jobs/tailor', aiRateLimitMiddleware, async (req: Request, res: Response) => {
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
    try {
      const parsed = new URL(request.url || '/', 'http://localhost');
      if (parsed.pathname !== '/api/live-voice') {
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
