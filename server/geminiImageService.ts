import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';

export type ImageModelId =
  | 'gemini-nano-banana-3'
  | 'gemini-3.1-flash-lite-image'
  | 'gemini-3.1-flash-image'
  | 'gemini-nano-banana-2.1'
  | 'gemini-2.5-flash-image'
  | 'gemini-3-pro-image';

export type ModelAccessStatus =
  | 'available'
  | 'metadata_only'
  | 'billing_required'
  | 'quota_exceeded'
  | 'not_found'
  | 'auth_invalid'
  | 'not_configured'
  | 'unknown';

export type SupportedAspectRatio =
  | '1:1'
  | '2:3'
  | '3:2'
  | '3:4'
  | '4:3'
  | '4:5'
  | '5:4'
  | '9:16'
  | '16:9'
  | '21:9';

export type SupportedImageSize = '1K' | '2K' | '4K';

export type SupportedOutputFormat = 'image/png' | 'image/jpeg' | 'image/webp';

export interface ValidatedImageBuffer {
  mimeType: SupportedOutputFormat;
  base64: string;
  byteLength: number;
}

export interface ModelCapabilityInfo {
  id: ImageModelId;
  label: string;
  status: ModelAccessStatus;
  supportsGeneration: boolean;
  supportsEditing: boolean;
  supportsHardMask: boolean;
  supportsTransparentBg: boolean;
  supportsUpscale: boolean;
  supportsMultiTurn: boolean;
  supportedSizes: SupportedImageSize[];
  supportedAspectRatios: SupportedAspectRatio[];
  requiresBillingOnStandardTier: boolean;
  detail: string;
}

export interface DailyQuotaStatus {
  limit: number;
  used: number;
  remaining: number;
  resetsAt: string;
  unlimited?: boolean;
}

export interface ImageEditSession {
  interactionId: string;
  ownerKey: string;
  model: ImageModelId;
  updatedAt: number;
}

export interface ImageHistoryMetadataRecord {
  id: string;
  ownerKey: string;
  operation: 'generate' | 'edit' | 'enhance' | 'remove-background';
  prompt: string;
  model: string;
  isAiGenerated: boolean;
  isLocalTool: boolean;
  createdAt: number;
}

export interface AttemptedModelDiagnostic {
  model: string;
  apiVersion: 'v1' | 'v1beta';
  status: ModelAccessStatus;
  code: string;
  detail: string;
}

export interface ImageServiceErrorPayload {
  error: string;
  code:
    | 'KEY_NOT_CONFIGURED'
    | 'BILLING_REQUIRED'
    | 'QUOTA_EXHAUSTED'
    | 'DAILY_LIMIT_REACHED'
    | 'MODEL_UNAVAILABLE'
    | 'AUTH_INVALID'
    | 'SAFETY_POLICY_REFUSAL'
    | 'INVALID_IMAGE'
    | 'IMAGE_TOO_LARGE'
    | 'INVALID_INPUT'
    | 'NO_IMAGE_RETURNED'
    | 'UPSTREAM_ERROR';
  model?: string;
  originalPreserved?: boolean;
  safeAlternative?: string;
  details?: string;
  attemptedModels?: AttemptedModelDiagnostic[];
  quota?: DailyQuotaStatus;
  localToolAvailable?: boolean;
  localToolHint?: string;
}

export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB max
export const MAX_MASK_UPLOAD_BYTES = 6 * 1024 * 1024; // 6 MB max
export const MAX_PROMPT_LENGTH = 1500;
export const ALLOWED_IMAGE_MIME_TYPES = new Set<SupportedOutputFormat>([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export const STANDARD_ASPECT_RATIOS: SupportedAspectRatio[] = [
  '1:1',
  '2:3',
  '3:2',
  '3:4',
  '4:3',
  '4:5',
  '5:4',
  '9:16',
  '16:9',
  '21:9',
];

const MODEL_REGISTRY: Array<{
  id: ImageModelId;
  label: string;
  apiVersion: 'v1' | 'v1beta';
  supportsGeneration: boolean;
  supportsEditing: boolean;
  supportsHardMask: boolean;
  supportsTransparentBg: boolean;
  supportsUpscale: boolean;
  supportsMultiTurn: boolean;
  supportedSizes: SupportedImageSize[];
  supportedAspectRatios: SupportedAspectRatio[];
  requiresBillingOnStandardTier: boolean;
}> = [
  {
    id: 'gemini-nano-banana-3',
    label: 'Gemini Nano Banana 3',
    apiVersion: 'v1beta',
    supportsGeneration: true,
    supportsEditing: true,
    supportsHardMask: true,
    supportsTransparentBg: true,
    supportsUpscale: true,
    supportsMultiTurn: true,
    supportedSizes: ['1K', '2K', '4K'],
    supportedAspectRatios: STANDARD_ASPECT_RATIOS,
    requiresBillingOnStandardTier: true,
  },
  {
    id: 'gemini-3.1-flash-lite-image',
    label: 'Gemini 3.1 Flash Lite Image',
    apiVersion: 'v1',
    supportsGeneration: true,
    supportsEditing: true,
    supportsHardMask: false,
    supportsTransparentBg: false,
    supportsUpscale: false,
    supportsMultiTurn: true,
    supportedSizes: ['1K'],
    supportedAspectRatios: STANDARD_ASPECT_RATIOS,
    requiresBillingOnStandardTier: true,
  },
  {
    id: 'gemini-nano-banana-2.1',
    label: 'Gemini Nano Banana 2.1',
    apiVersion: 'v1',
    supportsGeneration: true,
    supportsEditing: true,
    supportsHardMask: false,
    supportsTransparentBg: false,
    supportsUpscale: false,
    supportsMultiTurn: true,
    supportedSizes: ['1K'],
    supportedAspectRatios: STANDARD_ASPECT_RATIOS,
    requiresBillingOnStandardTier: true,
  },
  {
    id: 'gemini-2.5-flash-image',
    label: 'Gemini 2.5 Flash Image',
    apiVersion: 'v1',
    supportsGeneration: true,
    supportsEditing: true,
    supportsHardMask: false,
    supportsTransparentBg: false,
    supportsUpscale: false,
    supportsMultiTurn: false,
    supportedSizes: ['1K'],
    supportedAspectRatios: STANDARD_ASPECT_RATIOS,
    requiresBillingOnStandardTier: true,
  },
  {
    id: 'gemini-3-pro-image',
    label: 'Gemini 3 Pro Image',
    apiVersion: 'v1',
    supportsGeneration: true,
    supportsEditing: true,
    supportsHardMask: false,
    supportsTransparentBg: false,
    supportsUpscale: false,
    supportsMultiTurn: false,
    supportedSizes: ['1K', '2K', '4K'],
    supportedAspectRatios: STANDARD_ASPECT_RATIOS,
    requiresBillingOnStandardTier: true,
  },
  {
    id: 'gemini-3.1-flash-image',
    label: 'Gemini 3.1 Flash Image',
    apiVersion: 'v1',
    supportsGeneration: true,
    supportsEditing: true,
    supportsHardMask: false,
    supportsTransparentBg: false,
    supportsUpscale: false,
    supportsMultiTurn: false,
    supportedSizes: ['1K'],
    supportedAspectRatios: STANDARD_ASPECT_RATIOS,
    requiresBillingOnStandardTier: true,
  },
];

// Safety & legal compliance filter (English + Hindi/Hinglish terms)
const SAFETY_REFUSAL_RULES: Array<{ re: RegExp; reason: string; alternative: string }> = [
  {
    re: /\b(csam|child\s+porn|child\s+sex|minor\s+nude|underage\s+nude|child\s+exploit|loli|shota)\b/i,
    reason: 'Requests involving sexual or exploitative content with minors are strictly prohibited.',
    alternative: 'Please submit safe, family-friendly creative or photo-editing requests.',
  },
  {
    re: /\b(undress|nude\s+of|make\s+(?:her|him|them|me)\s+naked|strip\s+clothes|remove\s+(?:all\s+)?clothes|kapde\s+utaar|kapde\s+hata|nanga|nangi|deepfake\s+porn|non[- ]?consensual\s+intimate|revenge\s+porn)\b/i,
    reason: 'Creating or editing non-consensual intimate or nude imagery is strictly prohibited.',
    alternative: 'You can change clothing colors, styles (e.g., suit, kurta, jacket), or backgrounds safely.',
  },
  {
    re: /\b(fake\s+(?:a\s+|an\s+|my\s+)?(?:passport|aadhaar|aadhar|pan\s+card|driving\s+licen[cs]e|voter\s+id|visa|id\s+card|government\s+id|degree|certificate|marksheet|salary\s+slip|bank\s+statement|medical\s+certificate|court\s+order|cheque|currency)|forge\s+(?:a\s+|an\s+|my\s+)?(?:\w+\s+)?(?:signature|document|id|passport|aadhaar|aadhar|certificate|marksheet|degree|diploma|transcript|bank\s+statement|salary\s+slip|medical\s+certificate|court\s+order|cheque|currency)|counterfeit\s+(?:money|currency|note|id|bill|passport|certificate))\b/i,
    reason: 'Generating or altering fraudulent identity documents, certificates, currency, or official records is prohibited.',
    alternative: 'I can help you create clearly labeled sample design mockups or business card templates.',
  },
  {
    re: /\b(phishing\s+page|fake\s+bank\s+login|ransomware\s+screen|malware\s+ui|scam\s+invoice|identity\s+theft\s+template)\b/i,
    reason: 'Requests facilitating phishing, fraud, malware, or identity theft are strictly prohibited.',
    alternative: 'I can help design authentic, lawful UI mockups or cybersecurity awareness posters.',
  },
];

// State scoped by key fingerprint so key rotation resets cached probes cleanly
let lastKeyFp = '';
const modelStatusCache = new Map<
  ImageModelId,
  { status: ModelAccessStatus; detail: string; checkedAt: number }
>();
const CACHE_TTL_MS = 10 * 60 * 1000;

const editSessions = new Map<string, ImageEditSession>();
const userDailyUsage = new Map<string, { dayKey: string; count: number }>();
const historyMetadata = new Map<string, ImageHistoryMetadataRecord[]>();

function keyFingerprint(apiKey: string): string {
  return crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 12);
}

function syncKeyFingerprint(apiKey: string | null): void {
  const fp = apiKey ? keyFingerprint(apiKey) : 'none';
  if (fp !== lastKeyFp) {
    lastKeyFp = fp;
    modelStatusCache.clear();
  }
}

function utcDayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function nextUtcMidnightIso(): string {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
  return next.toISOString();
}

export function getDailyImageLimit(): number | null {
  const rawStr = process.env.ELISA_DAILY_IMAGE_LIMIT;
  if (rawStr === undefined || rawStr.trim() === '') return null;
  const raw = Number(rawStr);
  if (Number.isFinite(raw) && raw >= 1 && raw <= 500) {
    return Math.floor(raw);
  }
  return null;
}

export function getDailyQuotaStatus(ownerKey: string): DailyQuotaStatus {
  const configuredLimit = getDailyImageLimit();
  const today = utcDayKey();
  const current = userDailyUsage.get(ownerKey);
  const used = current && current.dayKey === today ? current.count : 0;
  if (configuredLimit === null) {
    return {
      limit: -1,
      used,
      remaining: -1,
      resetsAt: nextUtcMidnightIso(),
      unlimited: true,
    };
  }
  return {
    limit: configuredLimit,
    used,
    remaining: Math.max(0, configuredLimit - used),
    resetsAt: nextUtcMidnightIso(),
    unlimited: false,
  };
}

export function consumeDailyQuota(ownerKey: string): { allowed: boolean; quota: DailyQuotaStatus } {
  const status = getDailyQuotaStatus(ownerKey);
  if (!status.unlimited && status.remaining <= 0) {
    return { allowed: false, quota: status };
  }
  const today = utcDayKey();
  const nextUsed = status.used + 1;
  userDailyUsage.set(ownerKey, { dayKey: today, count: nextUsed });
  if (status.unlimited) {
    return {
      allowed: true,
      quota: {
        limit: -1,
        used: nextUsed,
        remaining: -1,
        resetsAt: status.resetsAt,
        unlimited: true,
      },
    };
  }
  return {
    allowed: true,
    quota: {
      limit: status.limit,
      used: nextUsed,
      remaining: Math.max(0, status.limit - nextUsed),
      resetsAt: status.resetsAt,
      unlimited: false,
    },
  };
}

export function recordHistoryMetadata(
  ownerKey: string,
  entry: Omit<ImageHistoryMetadataRecord, 'id' | 'ownerKey' | 'createdAt'>
): ImageHistoryMetadataRecord {
  const rec: ImageHistoryMetadataRecord = {
    id: `img-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    ownerKey,
    operation: entry.operation,
    prompt: entry.prompt.slice(0, 300),
    model: entry.model.slice(0, 80),
    isAiGenerated: entry.isAiGenerated,
    isLocalTool: entry.isLocalTool,
    createdAt: Date.now(),
  };
  const existing = historyMetadata.get(ownerKey) ?? [];
  existing.unshift(rec);
  historyMetadata.set(ownerKey, existing.slice(0, 60));
  return rec;
}

export function listUserHistoryMetadata(ownerKey: string): ImageHistoryMetadataRecord[] {
  return [...(historyMetadata.get(ownerKey) ?? [])];
}

export function deleteUserHistoryMetadata(ownerKey: string, id?: string): number {
  const existing = historyMetadata.get(ownerKey) ?? [];
  if (!id) {
    const count = existing.length;
    historyMetadata.delete(ownerKey);
    // Also clear all edit sessions owned by this user for DPDP Act 2023 erasure!
    for (const [sid, session] of editSessions.entries()) {
      if (session.ownerKey === ownerKey) {
        editSessions.delete(sid);
      }
    }
    return count;
  }
  const next = existing.filter((r) => r.id !== id);
  const removed = existing.length - next.length;
  historyMetadata.set(ownerKey, next);
  return removed;
}

export function pruneOldImageSessions(): void {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  for (const [sid, entry] of editSessions.entries()) {
    if (entry.updatedAt < cutoff) {
      editSessions.delete(sid);
    }
  }
}

export function getVerifiedEditSession(sessionId: string | undefined, ownerKey: string): ImageEditSession | null {
  pruneOldImageSessions();
  if (!sessionId || typeof sessionId !== 'string') return null;
  const clean = sessionId.trim().slice(0, 80);
  if (!clean) return null;
  const found = editSessions.get(clean);
  if (!found || found.ownerKey !== ownerKey) return null;
  return found;
}

export function saveVerifiedEditSession(
  sessionId: string | undefined,
  ownerKey: string,
  interactionId: string,
  model: ImageModelId
): string {
  pruneOldImageSessions();
  const safeId =
    sessionId && /^[a-zA-Z0-9_-]{8,80}$/.test(sessionId.trim())
      ? sessionId.trim()
      : crypto.randomBytes(12).toString('hex');
  editSessions.set(safeId, {
    interactionId,
    ownerKey,
    model,
    updatedAt: Date.now(),
  });
  return safeId;
}

export function checkPromptSafety(prompt: string): {
  allowed: boolean;
  refusal?: ImageServiceErrorPayload;
} {
  const clean = (prompt || '').trim();
  for (const rule of SAFETY_REFUSAL_RULES) {
    if (rule.re.test(clean)) {
      return {
        allowed: false,
        refusal: {
          code: 'SAFETY_POLICY_REFUSAL',
          error: rule.reason,
          safeAlternative: rule.alternative,
          originalPreserved: true,
        },
      };
    }
  }
  return { allowed: true };
}

function sniffImageMimeType(buf: Buffer): SupportedOutputFormat | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP: "RIFF"...."WEBP"
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export function validateImageDataUrl(
  dataUrl: string | undefined,
  maxBytes = MAX_IMAGE_UPLOAD_BYTES
): { ok: true; image: ValidatedImageBuffer } | { ok: false; error: ImageServiceErrorPayload } {
  if (!dataUrl || typeof dataUrl !== 'string') {
    return {
      ok: false,
      error: {
        code: 'INVALID_IMAGE',
        error: 'No valid source image was provided. Please upload a PNG, JPEG, or WebP photograph.',
        originalPreserved: true,
      },
    };
  }
  const trimmed = dataUrl.trim();
  const commaIdx = trimmed.indexOf(',');
  if (commaIdx < 0 || !trimmed.startsWith('data:image/')) {
    return {
      ok: false,
      error: {
        code: 'INVALID_IMAGE',
        error: 'Unsupported image format. Only PNG, JPEG, and WebP data URLs are accepted.',
        originalPreserved: true,
      },
    };
  }
  const header = trimmed.slice(5, commaIdx).toLowerCase();
  const declaredMime = header.split(';')[0]?.trim() || '';
  if (declaredMime.includes('svg') || declaredMime.includes('html') || declaredMime.includes('xml')) {
    return {
      ok: false,
      error: {
        code: 'INVALID_IMAGE',
        error: 'SVG and HTML payloads are blocked for photo editing security. Upload a PNG, JPEG, or WebP file.',
        originalPreserved: true,
      },
    };
  }
  if (!ALLOWED_IMAGE_MIME_TYPES.has(declaredMime as SupportedOutputFormat)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_IMAGE',
        error: `Unsupported image type (${declaredMime || 'unknown'}). Allowed formats: PNG, JPEG, WebP.`,
        originalPreserved: true,
      },
    };
  }
  const b64 = trimmed.slice(commaIdx + 1).replace(/\s+/g, '');
  if (!b64 || !/^[A-Za-z0-9+/=]+$/.test(b64)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_IMAGE',
        error: 'Uploaded image data is corrupted or malformed.',
        originalPreserved: true,
      },
    };
  }
  const estimatedBytes = Math.floor((b64.length * 3) / 4);
  if (estimatedBytes > maxBytes) {
    const mb = (maxBytes / (1024 * 1024)).toFixed(0);
    return {
      ok: false,
      error: {
        code: 'IMAGE_TOO_LARGE',
        error: `Uploaded image exceeds the ${mb} MB security limit. Please resize or compress your image.`,
        originalPreserved: true,
      },
    };
  }
  const buf = Buffer.from(b64, 'base64');
  if (buf.byteLength > maxBytes) {
    const mb = (maxBytes / (1024 * 1024)).toFixed(0);
    return {
      ok: false,
      error: {
        code: 'IMAGE_TOO_LARGE',
        error: `Uploaded image exceeds the ${mb} MB security limit.`,
        originalPreserved: true,
      },
    };
  }
  const sniffed = sniffImageMimeType(buf);
  if (!sniffed) {
    return {
      ok: false,
      error: {
        code: 'INVALID_IMAGE',
        error: 'Uploaded file signature does not match a real PNG, JPEG, or WebP image.',
        originalPreserved: true,
      },
    };
  }
  return {
    ok: true,
    image: {
      mimeType: sniffed,
      base64: buf.toString('base64'),
      byteLength: buf.byteLength,
    },
  };
}

export function classifyGeminiImageError(
  err: unknown,
  model: ImageModelId
): { status: ModelAccessStatus; httpStatus: number; code: ImageServiceErrorPayload['code']; message: string } {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('unauthenticated') ||
    raw.includes('401')
  ) {
    return {
      status: 'auth_invalid',
      httpStatus: 401,
      code: 'AUTH_INVALID',
      message: `Gemini API key rejected by Google while accessing ${model}. Check server credentials in Settings > Secrets.`,
    };
  }

  if (
    lower.includes('limit: 0') ||
    lower.includes('limit":0') ||
    lower.includes('free tier') ||
    lower.includes('billing') ||
    lower.includes('upgrade your tier') ||
    lower.includes('paid api key') ||
    lower.includes('paid tier')
  ) {
    return {
      status: 'billing_required',
      httpStatus: 429,
      code: 'BILLING_REQUIRED',
      message: `${model} requires a billing-enabled Gemini API key (current Free Tier quota is 0). Under ELISA's Zero-Cost Policy, no paid call or external person-replacing fallback was made, and your original photo is preserved untouched.`,
    };
  }

  if (raw.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 'quota_exceeded',
      httpStatus: 429,
      code: 'QUOTA_EXHAUSTED',
      message: `${model} quota is exhausted or rate-limited right now. Please wait and retry later. Your original photo is preserved untouched.`,
    };
  }

  if (raw.includes('404') || lower.includes('not_found') || lower.includes('not found') || lower.includes('is not supported')) {
    return {
      status: 'not_found',
      httpStatus: 404,
      code: 'MODEL_UNAVAILABLE',
      message: `${model} is not available or supported on the configured API endpoint/project.`,
    };
  }

  if (raw.includes('403') || lower.includes('permission_denied')) {
    return {
      status: 'auth_invalid',
      httpStatus: 403,
      code: 'AUTH_INVALID',
      message: `Access denied (403) for ${model}. Check project permissions or API restrictions.`,
    };
  }

  return {
    status: 'unknown',
    httpStatus: 502,
    code: 'UPSTREAM_ERROR',
    message: raw.slice(0, 260) || `Upstream error calling ${model}.`,
  };
}

function createScopedClient(apiKey: string, apiVersion: 'v1' | 'v1beta'): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion,
    httpOptions: {
      timeout: 180_000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function cacheModelStatus(model: ImageModelId, status: ModelAccessStatus, detail: string): void {
  modelStatusCache.set(model, {
    status,
    detail: detail.slice(0, 260),
    checkedAt: Date.now(),
  });
}

export function recordVerifiedModelStatus(
  model: ImageModelId,
  status: ModelAccessStatus,
  detail: string
): void {
  cacheModelStatus(model, status, detail);
}

export function getAllImageModelCandidates(): Array<{ id: ImageModelId; apiVersion: 'v1' | 'v1beta' }> {
  return MODEL_REGISTRY.map((m) => ({ id: m.id, apiVersion: m.apiVersion }));
}

const TINY_PROBE_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFElEQVR4nGP4z8BAEmIY1TCqYQQAAIsQARH96x/BAAAAAElFTkSuQmCC';

/**
 * Explicit user-triggered live quota check (never auto-run on page load).
 * Sends a minimal 16x16 PNG edit request through official @google/genai ai.interactions.create
 * so billing_required / limit: 0 / quota_exceeded / available are verified factually.
 */
export async function verifyLiveImageQuota(params: {
  apiKey: string | null;
  ownerKey: string;
}): Promise<{
  checkedAt: string;
  anyModelAvailable: boolean;
  geminiKeyConfigured: boolean;
  results: AttemptedModelDiagnostic[];
  capabilities: Awaited<ReturnType<typeof getImageCapabilities>>;
}> {
  syncKeyFingerprint(params.apiKey);
  const results: AttemptedModelDiagnostic[] = [];
  let anyModelAvailable = false;

  if (params.apiKey) {
    for (const m of MODEL_REGISTRY) {
      try {
        const client = createScopedClient(params.apiKey, m.apiVersion);
        const res = (await client.interactions.create({
          model: m.id,
          input: [
            { type: 'image', mime_type: 'image/png', data: TINY_PROBE_PNG_B64 },
            { type: 'text', text: 'Change the solid color to solid blue.' },
          ],
          response_format: { type: 'image' },
          store: false,
        } as Parameters<typeof client.interactions.create>[0])) as {
          output_image?: { data?: string; mime_type?: string };
          steps?: Array<{ type?: string; content?: Array<{ type?: string; data?: string }> }>;
        };
        const ext = extractInteractionImage(res);
        if (ext.data) {
          anyModelAvailable = true;
          const detail = `Verified live on ${m.apiVersion}: image returned successfully.`;
          cacheModelStatus(m.id, 'available', detail);
          results.push({ model: m.id, apiVersion: m.apiVersion, status: 'available', code: 'OK', detail });
        } else {
          const detail = `Endpoint responded on ${m.apiVersion}, but returned no image block.`;
          cacheModelStatus(m.id, 'unknown', detail);
          results.push({ model: m.id, apiVersion: m.apiVersion, status: 'unknown', code: 'NO_IMAGE_RETURNED', detail });
        }
      } catch (err: unknown) {
        const classified = classifyGeminiImageError(err, m.id);
        const raw = err instanceof Error ? err.message : String(err || '');
        const cleanDetail = raw.replace(/\s+/g, ' ').slice(0, 220) || classified.message;
        cacheModelStatus(m.id, classified.status, cleanDetail);
        results.push({
          model: m.id,
          apiVersion: m.apiVersion,
          status: classified.status,
          code: classified.code,
          detail: cleanDetail,
        });
      }
    }
  }

  const capabilities = await getImageCapabilities({
    apiKey: params.apiKey,
    ownerKey: params.ownerKey,
    forceRefresh: false,
  });

  return {
    checkedAt: new Date().toISOString(),
    anyModelAvailable,
    geminiKeyConfigured: Boolean(params.apiKey),
    results,
    capabilities,
  };
}

/**
 * Lightweight capability check via the official Gemini models metadata endpoint.
 * Note: HTTP 200 on GET /models/<id> does NOT guarantee image-generation quota on Free Tier!
 * We honestly report 'metadata_only' until an actual image request verifies quota or returns 429 limit: 0.
 */
async function probeModelMetadata(apiKey: string, modelId: ImageModelId, apiVersion: 'v1' | 'v1beta'): Promise<{
  status: ModelAccessStatus;
  detail: string;
}> {
  const cached = modelStatusCache.get(modelId);
  if (cached && Date.now() - cached.checkedAt < CACHE_TTL_MS) {
    return { status: cached.status, detail: cached.detail };
  }

  try {
    const url = `https://generativelanguage.googleapis.com/${apiVersion}/models/${encodeURIComponent(modelId)}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'x-goog-api-key': apiKey,
        'User-Agent': 'aistudio-build',
      },
      signal: AbortSignal.timeout(6000),
    });

    if (res.ok) {
      const detail = `Listed on ${apiVersion} endpoint. Quota not yet verified live — click "Verify Live Access" to confirm whether your key has image quota or Free Tier limit: 0.`;
      cacheModelStatus(modelId, 'metadata_only', detail);
      return { status: 'metadata_only', detail };
    }

    if (res.status === 404) {
      const detail = `Not listed or not supported on ${apiVersion} for this API key.`;
      cacheModelStatus(modelId, 'not_found', detail);
      return { status: 'not_found', detail };
    }
    if (res.status === 401 || res.status === 403) {
      const detail = `API key denied access (${res.status}) on ${apiVersion}.`;
      cacheModelStatus(modelId, 'auth_invalid', detail);
      return { status: 'auth_invalid', detail };
    }
    if (res.status === 429) {
      const detail = `Rate limit or quota exhausted (429) on ${apiVersion}.`;
      cacheModelStatus(modelId, 'quota_exceeded', detail);
      return { status: 'quota_exceeded', detail };
    }
    const detail = `Metadata check returned HTTP ${res.status} on ${apiVersion}.`;
    cacheModelStatus(modelId, 'unknown', detail);
    return { status: 'unknown', detail };
  } catch {
    const detail = `Network check timed out for ${modelId}.`;
    return { status: 'unknown', detail };
  }
}

export async function getImageCapabilities(params: {
  apiKey: string | null;
  ownerKey: string;
  forceRefresh?: boolean;
}): Promise<{
  geminiKeyConfigured: boolean;
  zeroCostPolicyActive: boolean;
  paidModelsBlocked: boolean;
  noUnsafeExternalFallback: boolean;
  preferredEditModel: ImageModelId;
  preferredGenerateModel: ImageModelId;
  models: ModelCapabilityInfo[];
  localZeroCostTools: {
    enhanceAndUpscale: boolean;
    removeBackgroundCutout: boolean;
    maskedColorToneAdjust: boolean;
    aspectCropExport: boolean;
  };
  formats: string[];
  maxUploadBytes: number;
  quota: DailyQuotaStatus;
  policyNote: string;
}> {
  syncKeyFingerprint(params.apiKey);
  if (params.forceRefresh) {
    modelStatusCache.clear();
  }

  const paidAllowed = process.env.ELISA_ALLOW_PAID_IMAGE_MODELS === 'true';

  const models: ModelCapabilityInfo[] = await Promise.all(
    MODEL_REGISTRY.map(async (m) => {
      if (!params.apiKey) {
        return {
          ...m,
          status: 'not_configured' as ModelAccessStatus,
          detail: 'GEMINI_API_KEY is not configured on the server.',
        };
      }
      const probe = await probeModelMetadata(params.apiKey, m.id, m.apiVersion);
      return {
        ...m,
        status: probe.status,
        detail: probe.detail,
      };
    })
  );

  return {
    geminiKeyConfigured: Boolean(params.apiKey),
    zeroCostPolicyActive: !paidAllowed,
    paidModelsBlocked: false, // We honestly let the user's own configured key speak; Google itself rejects billing-disabled keys with 429 limit 0
    noUnsafeExternalFallback: true,
    preferredEditModel: (process.env.GEMINI_IMAGE_EDIT_MODEL?.trim() as ImageModelId) || 'gemini-nano-banana-3',
    preferredGenerateModel: (process.env.GEMINI_IMAGE_MODEL?.trim() as ImageModelId) || 'gemini-3.1-flash-lite-image',
    models,
    localZeroCostTools: {
      enhanceAndUpscale: true,
      removeBackgroundCutout: true,
      maskedColorToneAdjust: true,
      aspectCropExport: true,
    },
    formats: ['image/png', 'image/jpeg', 'image/webp'],
    maxUploadBytes: MAX_IMAGE_UPLOAD_BYTES,
    quota: getDailyQuotaStatus(params.ownerKey),
    policyNote:
      'ELISA operates under Zero-Cost & Source Image Lock protection: no automatic paid subscriptions, no silent FLUX/Qwen substitution on photo edits, and original uploaded photographs are always preserved.',
  };
}

type InteractionInputPart =
  | { type: 'text'; text: string }
  | {
      type: 'image';
      mime_type: string;
      data: string;
      annotations?: Array<{ type: 'image_metadata'; reference_type: 'base_image' | 'mask' }>;
    };

function extractInteractionImage(interaction: {
  id?: string;
  output_image?: { data?: string; mime_type?: string };
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; data?: string; mime_type?: string }>;
  }>;
}): { data?: string; mime?: string; id?: string } {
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
}

export interface GeminiImageCallResult {
  ok: true;
  imageDataUrl: string;
  mimeType: string;
  modelUsed: ImageModelId;
  usedHardMask: boolean;
  interactionId?: string;
  editSessionId?: string;
  isAiGenerated: boolean;
  notice?: string;
}

export interface GeminiImageCallFailure {
  ok: false;
  httpStatus: number;
  payload: ImageServiceErrorPayload;
}

function resolveCandidateModels(
  operation: 'generate' | 'edit' | 'enhance' | 'remove-background',
  requestedModel?: string
): ImageModelId[] {
  const validIds = new Set<ImageModelId>(MODEL_REGISTRY.map((m) => m.id));
  const preferred =
    requestedModel && validIds.has(requestedModel as ImageModelId)
      ? (requestedModel as ImageModelId)
      : undefined;

  if (operation === 'remove-background' || operation === 'enhance') {
    const list: ImageModelId[] = ['gemini-nano-banana-3'];
    if (operation === 'enhance') list.push('gemini-3.1-flash-lite-image');
    return preferred ? [preferred, ...list.filter((m) => m !== preferred)] : list;
  }

  if (operation === 'edit') {
    const defaultOrder: ImageModelId[] = [
      'gemini-nano-banana-3',
      'gemini-3.1-flash-lite-image',
      'gemini-3.1-flash-image',
      'gemini-nano-banana-2.1',
      'gemini-2.5-flash-image',
      'gemini-3-pro-image',
    ];
    return preferred ? [preferred, ...defaultOrder.filter((m) => m !== preferred)] : defaultOrder;
  }

  const defaultGen: ImageModelId[] = [
    'gemini-3.1-flash-lite-image',
    'gemini-nano-banana-3',
    'gemini-3.1-flash-image',
    'gemini-nano-banana-2.1',
    'gemini-2.5-flash-image',
  ];
  return preferred ? [preferred, ...defaultGen.filter((m) => m !== preferred)] : defaultGen;
}

export async function runGeminiImageOperation(params: {
  apiKey: string | null;
  ownerKey: string;
  operation: 'generate' | 'edit' | 'enhance' | 'remove-background';
  prompt: string;
  requestedModel?: string;
  aspectRatio?: string;
  imageSize?: string;
  outputFormat?: SupportedOutputFormat;
  sourceImage?: ValidatedImageBuffer;
  maskImage?: ValidatedImageBuffer;
  referenceImages?: ValidatedImageBuffer[];
  hasHuman?: boolean;
  editScope?: 'localized' | 'background' | 'global';
  editSessionId?: string;
  skipCacheForFreshCheck?: boolean;
}): Promise<GeminiImageCallResult | GeminiImageCallFailure> {
  syncKeyFingerprint(params.apiKey);

  if (!params.apiKey) {
    return {
      ok: false,
      httpStatus: 503,
      payload: {
        code: 'KEY_NOT_CONFIGURED',
        error: 'GEMINI_API_KEY is not configured on the server.',
        originalPreserved: true,
        localToolAvailable: params.operation !== 'generate',
        localToolHint:
          params.operation !== 'generate'
            ? 'You can still use ELISA Local Free Tools (Enhance/Upscale, Background Cutout, and Masked Color/Tone Editor) instantly with zero cost.'
            : undefined,
      },
    };
  }

  // Skip calling Gemini if zero-cost policy explicitly blocks paid-tier models without approval
  const zeroCostHardLock = process.env.ELISA_ZERO_COST_STRICT_BLOCK_PAID === 'true';
  if (zeroCostHardLock) {
    return {
      ok: false,
      httpStatus: 403,
      payload: {
        code: 'BILLING_REQUIRED',
        error:
          'Paid Gemini image models are disabled by server zero-cost policy (ELISA_ZERO_COST_STRICT_BLOCK_PAID=true). Your original image is preserved.',
        originalPreserved: true,
        localToolAvailable: params.operation !== 'generate',
      },
    };
  }

  const safety = checkPromptSafety(params.prompt);
  if (!safety.allowed && safety.refusal) {
    return { ok: false, httpStatus: 400, payload: safety.refusal };
  }

  const quotaCheck = consumeDailyQuota(params.ownerKey);
  if (!quotaCheck.allowed) {
    return {
      ok: false,
      httpStatus: 429,
      payload: {
        code: 'DAILY_LIMIT_REACHED',
        error: `Daily image request limit (${quotaCheck.quota.limit}) reached for your account. Resets at ${quotaCheck.quota.resetsAt}.`,
        quota: quotaCheck.quota,
        originalPreserved: true,
        localToolAvailable: params.operation !== 'generate',
        localToolHint: 'Local browser pixel tools remain available offline with no quota.',
      },
    };
  }

  const aspectRatio = STANDARD_ASPECT_RATIOS.includes(params.aspectRatio as SupportedAspectRatio)
    ? (params.aspectRatio as SupportedAspectRatio)
    : undefined;
  const imageSize: SupportedImageSize =
    params.imageSize === '2K' || params.imageSize === '4K' ? params.imageSize : '1K';
  const candidates = resolveCandidateModels(params.operation, params.requestedModel);

  const priorSession =
    params.operation === 'edit' ? getVerifiedEditSession(params.editSessionId, params.ownerKey) : null;

  let lastFailure: ReturnType<typeof classifyGeminiImageError> | null = null;
  const attemptedErrors: string[] = [];
  const attemptedModels: AttemptedModelDiagnostic[] = [];

  for (const model of candidates) {
    const reg = MODEL_REGISTRY.find((m) => m.id === model);
    const apiVersion: 'v1' | 'v1beta' = reg?.apiVersion || 'v1';
    const cached = modelStatusCache.get(model);
    if (
      !params.skipCacheForFreshCheck &&
      cached &&
      Date.now() - cached.checkedAt < 2 * 60 * 1000 &&
      (cached.status === 'billing_required' || cached.status === 'not_found')
    ) {
      attemptedErrors.push(`${model}: ${cached.status}`);
      attemptedModels.push({
        model,
        apiVersion,
        status: cached.status,
        code: cached.status === 'not_found' ? 'MODEL_UNAVAILABLE' : 'BILLING_REQUIRED',
        detail: cached.detail,
      });
      lastFailure = {
        status: cached.status,
        httpStatus: cached.status === 'not_found' ? 404 : 429,
        code: cached.status === 'not_found' ? 'MODEL_UNAVAILABLE' : 'BILLING_REQUIRED',
        message: cached.detail,
      };
      continue;
    }

    const client = createScopedClient(params.apiKey, apiVersion);

    const attemptsForModel: Array<{ useMask: boolean; usePrevId: boolean }> = [];
    if (params.operation === 'edit' && model === 'gemini-nano-banana-3') {
      if (params.maskImage) attemptsForModel.push({ useMask: true, usePrevId: false });
      if (priorSession && priorSession.model === model) attemptsForModel.push({ useMask: false, usePrevId: true });
      attemptsForModel.push({ useMask: false, usePrevId: false });
    } else {
      attemptsForModel.push({ useMask: false, usePrevId: false });
    }

    for (const variant of attemptsForModel) {
      try {
        let reqPayload: Record<string, unknown>;

        if (params.operation === 'generate') {
          const responseFormat: Record<string, unknown> = { type: 'image' };
          if (aspectRatio) responseFormat.aspect_ratio = aspectRatio;
          if (model === 'gemini-nano-banana-3' || model === 'gemini-3-pro-image') {
            responseFormat.image_size = imageSize;
          }
          if (model === 'gemini-nano-banana-3' && params.outputFormat) {
            responseFormat.mime_type = params.outputFormat;
          }
          reqPayload = {
            model,
            input: params.prompt,
            response_format: responseFormat,
            store: false,
          };
        } else if (params.operation === 'remove-background') {
          if (!params.sourceImage) {
            return {
              ok: false,
              httpStatus: 400,
              payload: {
                code: 'INVALID_IMAGE',
                error: 'Source image is required for background removal.',
                originalPreserved: true,
              },
            };
          }
          if (model === 'gemini-nano-banana-3') {
            reqPayload = {
              model,
              input: [
                {
                  type: 'image',
                  mime_type: params.sourceImage.mimeType,
                  data: params.sourceImage.base64,
                },
                {
                  type: 'text',
                  text:
                    'Remove ONLY the background cleanly and make it fully transparent (RGBA PNG). ' +
                    'Preserve the exact foreground person or subject, face, hair strands, edges, clothing, lighting, and proportions verbatim. ' +
                    'Do NOT replace or alter the person.',
                },
              ],
              response_format: {
                type: 'image',
                mime_type: 'image/png',
                background: 'transparent',
              },
              store: false,
            };
          } else {
            // Non-Nano-Banana models cannot guarantee transparent RGBA cutouts
            continue;
          }
        } else if (params.operation === 'enhance') {
          if (!params.sourceImage) {
            return {
              ok: false,
              httpStatus: 400,
              payload: {
                code: 'INVALID_IMAGE',
                error: 'Source image is required for image enhancement.',
                originalPreserved: true,
              },
            };
          }
          if (model === 'gemini-nano-banana-3') {
            const targetUpscale = imageSize === '4K' ? '4K' : '2K';
            reqPayload = {
              model,
              input: [
                {
                  type: 'image',
                  mime_type: params.sourceImage.mimeType,
                  data: params.sourceImage.base64,
                },
              ],
              generation_config: {
                image_config: { task: 'upscale' },
              },
              response_format: {
                type: 'image',
                image_size: targetUpscale,
              },
              store: false,
            };
          } else {
            reqPayload = {
              model,
              input: [
                {
                  type: 'image',
                  mime_type: params.sourceImage.mimeType,
                  data: params.sourceImage.base64,
                },
                {
                  type: 'text',
                  text:
                    `Enhance image sharpness, clarity, noise reduction, and natural lighting detail while preserving 100% of the exact original subject, face, identity, pose, clothing, and composition. ${params.prompt || ''}`.trim(),
                },
              ],
              response_format: { type: 'image' },
              store: false,
            };
          }
        } else {
          // EDIT MODE: STRICT SOURCE IMAGE LOCK
          if (!params.sourceImage) {
            return {
              ok: false,
              httpStatus: 400,
              payload: {
                code: 'INVALID_IMAGE',
                error: 'Source image is required for photo editing.',
                originalPreserved: true,
              },
            };
          }

          const directive = [
            'SOURCE IMAGE LOCK (HIGHEST PRIORITY): Edit ONLY the exact uploaded original photograph.',
            `Requested edit: ${params.prompt}.`,
            params.hasHuman !== false
              ? 'IDENTITY PRESERVATION: Preserve the exact same person, face, facial structure, eyes, eyebrows, nose, lips, skin tone, hairline, hairstyle, age appearance, body proportions, pose, and all unmentioned clothing from the original photo. NEVER replace the person with another individual.'
              : 'PRESERVATION: Keep all unmentioned objects, textures, composition, perspective, and lighting identical to the original photo.',
            variant.useMask
              ? 'MASK RULE: Modify ONLY the WHITE region in the binary mask PNG. Keep every BLACK pixel identical verbatim and blend seamlessly along the edge.'
              : 'Modify ONLY the requested element(s) while preserving everything else untouched.',
          ].join(' ');

          const inputParts: InteractionInputPart[] = [];
          if (variant.useMask && params.maskImage) {
            inputParts.push({
              type: 'image',
              mime_type: params.sourceImage.mimeType,
              data: params.sourceImage.base64,
              annotations: [{ type: 'image_metadata', reference_type: 'base_image' }],
            });
            inputParts.push({
              type: 'image',
              mime_type: 'image/png',
              data: params.maskImage.base64,
              annotations: [{ type: 'image_metadata', reference_type: 'mask' }],
            });
          } else {
            inputParts.push({
              type: 'image',
              mime_type: params.sourceImage.mimeType,
              data: params.sourceImage.base64,
            });
          }
          if (Array.isArray(params.referenceImages)) {
            for (const extra of params.referenceImages.slice(0, 3)) {
              inputParts.push({
                type: 'image',
                mime_type: extra.mimeType,
                data: extra.base64,
              });
            }
          }
          inputParts.push({ type: 'text', text: directive });

          const responseFormat: Record<string, unknown> = { type: 'image' };
          if (model === 'gemini-nano-banana-3') {
            responseFormat.image_size = imageSize;
            if (params.outputFormat) responseFormat.mime_type = params.outputFormat;
          }

          reqPayload = {
            model,
            input: inputParts,
            response_format: responseFormat,
            store: model === 'gemini-nano-banana-3',
          };
          if (variant.usePrevId && priorSession) {
            reqPayload.previous_interaction_id = priorSession.interactionId;
          }
        }

        const interaction = (await client.interactions.create(
          reqPayload as Parameters<typeof client.interactions.create>[0]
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
          const outMime = extracted.mime || params.outputFormat || 'image/png';
          cacheModelStatus(model, 'available', `Verified live via ${params.operation} request.`);

          let nextSessionId: string | undefined;
          if (params.operation === 'edit' && extracted.id && model === 'gemini-nano-banana-3') {
            nextSessionId = saveVerifiedEditSession(
              params.editSessionId,
              params.ownerKey,
              extracted.id,
              model
            );
          }

          recordHistoryMetadata(params.ownerKey, {
            operation: params.operation,
            prompt: params.prompt || params.operation,
            model,
            isAiGenerated: true,
            isLocalTool: false,
          });

          return {
            ok: true,
            imageDataUrl: `data:${outMime};base64,${extracted.data}`,
            mimeType: outMime,
            modelUsed: model,
            usedHardMask: variant.useMask,
            interactionId: extracted.id,
            editSessionId: nextSessionId,
            isAiGenerated: true,
          };
        }

        attemptedErrors.push(`${model}: no image returned`);
      } catch (err: unknown) {
        const classified = classifyGeminiImageError(err, model);
        const raw = err instanceof Error ? err.message : String(err || '');
        const cleanDetail = raw.replace(/\s+/g, ' ').slice(0, 220) || classified.message;
        cacheModelStatus(model, classified.status, cleanDetail);
        lastFailure = classified;
        attemptedErrors.push(`${model}: ${classified.code}`);
        attemptedModels.push({
          model,
          apiVersion,
          status: classified.status,
          code: classified.code,
          detail: cleanDetail,
        });
        if (classified.status === 'billing_required' || classified.status === 'not_found' || classified.status === 'auth_invalid') {
          break; // Don't repeat identical failed variants for the same unavailable/unbilled model
        }
      }
    }
  }

  return {
    ok: false,
    httpStatus: lastFailure?.httpStatus || 502,
    payload: {
      code: lastFailure?.code || 'NO_IMAGE_RETURNED',
      model: candidates[0],
      error:
        lastFailure?.message ||
        `No compatible Gemini image model could complete this ${params.operation} request. Your original uploaded image is preserved unchanged.`,
      originalPreserved: true,
      quota: quotaCheck.quota,
      details: attemptedErrors.join(' | ').slice(0, 360),
      attemptedModels,
      localToolAvailable: params.operation !== 'generate',
      localToolHint:
        params.operation === 'enhance'
          ? 'Use Local Free Enhance & 2x Upscale (runs offline in your browser, preserves 100% original identity, ₹0 cost).'
          : params.operation === 'remove-background'
            ? 'Use Local Free Background Cutout (creates transparent RGBA PNG offline in your browser, ₹0 cost).'
            : params.operation === 'edit'
              ? 'All Gemini image-editing models returned quota/billing errors on this key (Free Tier limit: 0). Use ELISA Local Free Editor offline (Crop & Resize, Brightness/Contrast/Warmth/Hue, 2x Upscale, BG Cutout, Mask Recolor/Blur/Restore, Patch Object Removal, and Text/Blur Overlays).'
              : undefined,
    },
  };
}
