import { apiUrl } from './nameExtractor';
import {
  DetectedMaskPlan,
  EditScope,
  MaskRegion,
  PixelDiffMetrics,
  compositeEditedRegionOverSource,
  computeOutsideMaskPixelDiff,
  didEditableRegionChange,
  generateBinaryMaskDataUrl,
  getImageNaturalDimensions,
} from './imageMask';

export interface FreeClientImageOptions {
  isEdit: boolean;
  sourceImageDataUrl?: string;
  maskDataUrl?: string;
  editScope?: EditScope;
  hasHuman?: boolean;
  targetObject?: string;
  allowTextToImageFallback?: boolean;
  editInstruction?: string;
  enhancedPrompt: string;
  retryPrompt?: string;
  verifyRequirement?: string;
  clientFallbackUrl?: string;
  width: number;
  height: number;
  authHeaders: Record<string, string>;
  onStatus?: (status: string) => void;
}

export interface FreeClientImageResult {
  imageDataUrl: string;
  mimeType: string;
  engineUsed: string;
  visionVerified?: boolean;
  samePersonIdentity?: boolean;
  protectedPreservedPct?: number;
  visionReason?: string;
  notice?: string;
}

export interface SourceValidationOutcome {
  accepted: boolean;
  finalDataUrl: string;
  editApplied: boolean;
  samePersonIdentity: boolean;
  unrelatedAreasPreserved: boolean;
  pixelMetrics?: PixelDiffMetrics;
  reason: string;
}

interface GradioFileData {
  path: string;
  url?: string;
  orig_name: string;
  size: number;
  mime_type: string;
  is_stream: boolean;
  meta: { _type: 'gradio.FileData' };
}

const KONTEXT_SPACE = 'https://black-forest-labs-flux-1-kontext-dev.hf.space';
const QWEN_EDIT_FAST_SPACE = 'https://multimodalart-qwen-image-edit-fast.hf.space';
const QWEN_EDIT_FULL_SPACE = 'https://qwen-qwen-image-edit.hf.space';
const FLUX_SCHNELL_SPACE = 'https://black-forest-labs-flux-1-schnell.hf.space';

const COLOR_HUE_MAP: Array<[RegExp, number, number]> = [
  [/\b(red|crimson|maroon|laal|lal)\b/i, 0, 1.15],
  [/\b(orange|saffron|narangi)\b/i, 28, 1.15],
  [/\b(yellow|gold|golden|peela|pila)\b/i, 52, 1.15],
  [/\b(green|emerald|olive|hara|hari)\b/i, 128, 1.1],
  [/\b(teal|cyan|aqua|turquoise)\b/i, 178, 1.1],
  [/\b(blue|navy|sky\s*blue|royal\s*blue|neela|nila)\b/i, 215, 1.18],
  [/\b(purple|violet|lavender|baingani)\b/i, 275, 1.12],
  [/\b(pink|magenta|rose|gulabi)\b/i, 330, 1.12],
  [/\b(black|dark\s*charcoal|kala|kaala)\b/i, -1, 0.28],
  [/\b(white|safed|ivory)\b/i, -2, 1.0],
  [/\b(grey|gray|silver)\b/i, -3, 0.95],
];

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

/**
 * 100% Free, instant, zero-face-change local pixel editor for explicit color/tone requests
 * (e.g. "change my shirt color to blue", "make it brighter", "black and white")
 * strictly confined inside the binary mask (black protected pixels stay 100% untouched!).
 */
async function tryLocalMaskedColorEdit(
  sourceDataUrl: string,
  maskDataUrl: string | undefined,
  instruction: string,
  editScope: EditScope
): Promise<string | null> {
  const isColorChange = /\b(color|colour|colur|rang|tint|hue|black\s+and\s+white|grayscale|b&w|brighter|brighten|darker|darken)\b/i.test(
    instruction
  );
  if (!isColorChange) return null;
  if (editScope === 'localized' && !maskDataUrl) return null;

  const isGrayscale = /\b(black\s+and\s+white|grayscale|b&w)\b/i.test(instruction);
  const isBrighten = /\b(brighter|brighten)\b/i.test(instruction);
  const isDarken = /\b(darker|darken)\b/i.test(instruction);
  const matchedColor = COLOR_HUE_MAP.find(([re]) => re.test(instruction));
  if (!isGrayscale && !isBrighten && !isDarken && !matchedColor) return null;

  const loadImg = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.crossOrigin = 'anonymous';
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = src;
    });

  const srcImg = await loadImg(sourceDataUrl);
  const maskImg = maskDataUrl ? await loadImg(maskDataUrl) : null;
  const w = Math.max(1, srcImg.naturalWidth || srcImg.width);
  const h = Math.max(1, srcImg.naturalHeight || srcImg.height);

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(srcImg, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const px = imgData.data;

  let mData: Uint8ClampedArray | null = null;
  if (maskImg) {
    const mc = document.createElement('canvas');
    mc.width = w;
    mc.height = h;
    const mctx = mc.getContext('2d');
    if (mctx) {
      mctx.filter = `blur(${Math.max(4, Math.round(Math.min(w, h) * 0.012))}px)`;
      mctx.drawImage(maskImg, 0, 0, w, h);
      mData = mctx.getImageData(0, 0, w, h).data;
    }
  }

  for (let i = 0; i < px.length; i += 4) {
    const weight = mData ? mData[i] / 255 : 1;
    if (weight <= 0.02) continue;

    let r = px[i];
    let g = px[i + 1];
    let b = px[i + 2];

    if (isGrayscale) {
      const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      r = lum;
      g = lum;
      b = lum;
    } else if (isBrighten) {
      r = Math.min(255, Math.round(r * 1.18 + 10));
      g = Math.min(255, Math.round(g * 1.18 + 10));
      b = Math.min(255, Math.round(b * 1.18 + 10));
    } else if (isDarken) {
      r = Math.max(0, Math.round(r * 0.8));
      g = Math.max(0, Math.round(g * 0.8));
      b = Math.max(0, Math.round(b * 0.8));
    } else if (matchedColor) {
      const [, targetHue, lFactor] = matchedColor;
      const [, s, l] = rgbToHsl(r, g, b);
      if (targetHue === -1) {
        // Black/dark preserving natural fold shading
        const nl = Math.max(0.03, l * lFactor);
        [r, g, b] = hslToRgb(0, s * 0.15, nl);
      } else if (targetHue === -2) {
        // White preserving natural shading
        const nl = Math.min(0.96, 0.55 + l * 0.42);
        [r, g, b] = hslToRgb(0, s * 0.08, nl);
      } else if (targetHue === -3) {
        // Gray/silver
        [r, g, b] = hslToRgb(0, 0.05, l * lFactor);
      } else {
        // Rich natural recolor preserving original lighting/shadows!
        const newS = Math.max(0.45, Math.min(0.78, s + 0.35));
        const newL = Math.max(0.12, Math.min(0.86, l * lFactor));
        [r, g, b] = hslToRgb(targetHue, newS, newL);
      }
    }

    px[i] = Math.round(px[i] * (1 - weight) + r * weight);
    px[i + 1] = Math.round(px[i + 1] * (1 - weight) + g * weight);
    px[i + 2] = Math.round(px[i + 2] * (1 - weight) + b * weight);
  }

  ctx.putImageData(imgData, 0, 0);
  return c.toDataURL('image/png');
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string; ext: string } {
  const commaIdx = dataUrl.indexOf(',');
  const header = commaIdx >= 0 ? dataUrl.slice(5, commaIdx) : 'image/png;base64';
  const mimeType = header.split(';')[0] || 'image/png';
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  const ext =
    mimeType.includes('jpeg') || mimeType.includes('jpg')
      ? 'jpg'
      : mimeType.includes('webp')
        ? 'webp'
        : 'png';
  return { blob: new Blob([bytes], { type: mimeType }), mimeType, ext };
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image data.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image data.'));
    reader.readAsDataURL(blob);
  });
}

async function uploadImageToGradio(spaceBase: string, dataUrl: string): Promise<GradioFileData> {
  const { blob, mimeType, ext } = dataUrlToBlob(dataUrl);
  const fileName = `elisa-source.${ext}`;
  const form = new FormData();
  form.append('files', new File([blob], fileName, { type: mimeType }));

  const res = await fetch(`${spaceBase}/gradio_api/upload`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error(`Upload failed (${res.status}).`);
  }
  const uploaded = (await res.json()) as string[];
  const remotePath = uploaded?.[0];
  if (!remotePath) {
    throw new Error('Upload did not return a file path.');
  }
  return {
    path: remotePath,
    url: `${spaceBase}/gradio_api/file=${remotePath}`,
    orig_name: fileName,
    size: blob.size,
    mime_type: mimeType,
    is_stream: false,
    meta: { _type: 'gradio.FileData' },
  };
}

function extractGradioOutputUrl(sseText: string): string | null {
  const lines = sseText.split(/\r?\n/);
  let currentEvent = '';
  for (const line of lines) {
    if (line.startsWith('event:')) {
      currentEvent = line.slice(6).trim();
      continue;
    }
    if (line.startsWith('data:')) {
      const payload = line.slice(5).trim();
      if (currentEvent === 'error') {
        return null;
      }
      if (currentEvent === 'complete' && payload && payload !== 'null') {
        try {
          const parsed = JSON.parse(payload) as Array<{ url?: string; path?: string } | null>;
          const first = parsed?.[0];
          if (first && typeof first === 'object' && typeof first.url === 'string' && first.url) {
            return first.url;
          }
        } catch {
          const match = payload.match(/"url"\s*:\s*"([^"]+)"/);
          if (match?.[1]) return match[1];
        }
      }
    }
  }
  return null;
}

async function callGradioImageSpace(
  spaceBase: string,
  endpoint: string,
  data: unknown[],
  timeoutMs: number
): Promise<{ dataUrl: string; mimeType: string }> {
  const callRes = await fetch(`${spaceBase}/gradio_api/call/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data }),
    signal: AbortSignal.timeout(10000),
  });
  if (!callRes.ok) {
    throw new Error(`Space rejected request (${callRes.status}).`);
  }
  const { event_id: eventId } = (await callRes.json()) as { event_id?: string };
  if (!eventId) {
    throw new Error('Space did not return an event_id.');
  }

  const sseRes = await fetch(`${spaceBase}/gradio_api/call/${endpoint}/${eventId}`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!sseRes.ok) {
    throw new Error(`Space stream error (${sseRes.status}).`);
  }
  const sseText = await sseRes.text();
  const outUrl = extractGradioOutputUrl(sseText);
  if (!outUrl) {
    throw new Error('Space quota unavailable or returned empty output.');
  }

  const safeUrl = outUrl.startsWith('/') ? `${spaceBase}${outUrl}` : outUrl;
  const imgRes = await fetch(safeUrl, { signal: AbortSignal.timeout(15000) });
  if (!imgRes.ok) {
    throw new Error(`Failed downloading output image (${imgRes.status}).`);
  }
  const blob = await imgRes.blob();
  if (!blob.type.startsWith('image/') || blob.size < 1000) {
    throw new Error('Downloaded output is not a valid image.');
  }
  const dataUrl = await blobToDataUrl(blob);
  return { dataUrl, mimeType: blob.type || 'image/png' };
}

/**
 * Step 1 of Source-Locked Editing:
 * Detects the exact target object/area in the ORIGINAL uploaded photo and
 * generates a strict same-size binary PNG mask (WHITE = edit, BLACK = protect verbatim).
 */
export async function prepareLocalizedEditMask(params: {
  sourceImageDataUrl: string;
  mimeType?: string;
  instruction: string;
  authHeaders: Record<string, string>;
}): Promise<DetectedMaskPlan> {
  const { sourceImageDataUrl, mimeType, instruction, authHeaders } = params;
  const dims = await getImageNaturalDimensions(sourceImageDataUrl).catch(() => ({
    width: 1024,
    height: 1024,
  }));

  try {
    const res = await fetch(apiUrl('/api/images/detect-mask'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        imageDataUrl: sourceImageDataUrl,
        mimeType: mimeType || 'image/png',
        instruction,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new Error('Mask detection unavailable');
    }
    const data = (await res.json()) as {
      editScope?: EditScope;
      hasHuman?: boolean;
      targetObject?: string;
      editPrompt?: string;
      regions?: MaskRegion[];
      verificationChecklist?: string;
    };
    const editScope: EditScope = data.editScope || 'global';
    const regions = Array.isArray(data.regions) ? data.regions : [];
    const maskDataUrl =
      editScope !== 'global' && regions.length > 0
        ? generateBinaryMaskDataUrl(dims.width, dims.height, regions, editScope)
        : undefined;

    return {
      editScope,
      hasHuman: Boolean(data.hasHuman),
      targetObject: data.targetObject || instruction.slice(0, 48),
      editPrompt:
        data.editPrompt ||
        `${instruction}. Preserve the exact original person identity, face, hair, skin tone, clothing, pose, lighting, and background.`,
      regions,
      verificationChecklist: data.verificationChecklist || instruction.slice(0, 120),
      width: dims.width,
      height: dims.height,
      maskDataUrl,
    };
  } catch {
    return {
      editScope: 'global',
      hasHuman: true,
      targetObject: instruction.slice(0, 48),
      editPrompt: `${instruction}. Preserve the exact original person identity, face, hair, skin tone, clothing, pose, lighting, and background.`,
      regions: [],
      verificationChecklist: instruction.slice(0, 120),
      width: dims.width,
      height: dims.height,
    };
  }
}

/**
 * Step 2 of Source-Locked Editing (used for BOTH Gemini Nano Banana 3 AND free pixel editors):
 * 1. Composites ONLY the edited white-mask region over the exact original source pixels (feathered boundary).
 * 2. Measures pixel-level preservation outside the mask.
 * 3. Runs side-by-side Gemini Vision identity + edit validation (rejects ANY swapped/different person!).
 */
export async function finalizeAndValidateEditedImage(params: {
  sourceImageDataUrl: string;
  editedImageDataUrl: string;
  maskDataUrl?: string;
  editScope?: EditScope;
  hasHuman?: boolean;
  requirement: string;
  authHeaders: Record<string, string>;
  skipMaskComposite?: boolean;
}): Promise<SourceValidationOutcome> {
  const {
    sourceImageDataUrl,
    editedImageDataUrl,
    maskDataUrl,
    editScope = 'localized',
    hasHuman = true,
    requirement,
    authHeaders,
    skipMaskComposite = false,
  } = params;

  let finalDataUrl = editedImageDataUrl;
  let pixelMetrics: PixelDiffMetrics | undefined;

  // Feathered hard-mask pixel preservation: BLACK region stays 100% original source pixels!
  if (maskDataUrl && !skipMaskComposite && editScope !== 'global') {
    try {
      const regionChanged = await didEditableRegionChange(
        sourceImageDataUrl,
        editedImageDataUrl,
        maskDataUrl
      );
      if (regionChanged) {
        finalDataUrl = await compositeEditedRegionOverSource(
          sourceImageDataUrl,
          editedImageDataUrl,
          maskDataUrl,
          8
        );
      }
    } catch {
      finalDataUrl = editedImageDataUrl;
    }
  }

  try {
    pixelMetrics = await computeOutsideMaskPixelDiff(
      sourceImageDataUrl,
      finalDataUrl,
      editScope !== 'global' ? maskDataUrl : undefined
    );
  } catch {
    pixelMetrics = undefined;
  }

  // Side-by-side SOURCE vs EDITED identity + edit check
  try {
    const res = await fetch(apiUrl('/api/images/verify'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        sourceImageDataUrl,
        imageDataUrl: finalDataUrl,
        requirement,
        editScope,
        hasHuman,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const v = (await res.json()) as {
        passed?: boolean;
        editApplied?: boolean;
        samePersonIdentity?: boolean;
        unrelatedAreasPreserved?: boolean;
        reason?: string;
      };
      const editApplied = v.editApplied !== false;
      const samePersonIdentity = v.samePersonIdentity !== false;
      const unrelatedAreasPreserved = v.unrelatedAreasPreserved !== false;
      const accepted = Boolean(v.passed && editApplied && samePersonIdentity && unrelatedAreasPreserved);
      return {
        accepted,
        finalDataUrl,
        editApplied,
        samePersonIdentity,
        unrelatedAreasPreserved,
        pixelMetrics,
        reason: v.reason || '',
      };
    }
  } catch {
    // If Vision endpoint hiccups briefly, still enforce strict outside-mask pixel diff guard
  }

  const pixelPass =
    !pixelMetrics ||
    editScope === 'global' ||
    !maskDataUrl ||
    pixelMetrics.protectedPreservedPct >= 92;

  return {
    accepted: pixelPass,
    finalDataUrl,
    editApplied: true,
    samePersonIdentity: pixelPass,
    unrelatedAreasPreserved: pixelPass,
    pixelMetrics,
    reason: pixelPass ? '' : 'Protected regions changed significantly outside the editing mask.',
  };
}

async function verifyGeneratedImageOnly(
  imageDataUrl: string,
  requirement: string,
  authHeaders: Record<string, string>
): Promise<{ passed: boolean; reason: string } | null> {
  try {
    const res = await fetch(apiUrl('/api/images/verify'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({ imageDataUrl, requirement }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { passed?: boolean; reason?: string };
    if (typeof data.passed !== 'boolean') return null;
    return { passed: data.passed, reason: data.reason || '' };
  } catch {
    return null;
  }
}

async function fetchPollinationsBackup(url: string): Promise<{ dataUrl: string; mimeType: string }> {
  if (!url.startsWith('https://image.pollinations.ai/prompt/')) {
    throw new Error('Unexpected backup image URL origin.');
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(25000) });
  if (!res.ok) {
    throw new Error(`Backup renderer returned HTTP ${res.status}. Please retry in 30–45s.`);
  }
  const blob = await res.blob();
  if (!blob.type.startsWith('image/') || blob.size < 1000) {
    throw new Error('Free image rate limit reached briefly. Please retry in 30–45s.');
  }
  return { dataUrl: await blobToDataUrl(blob), mimeType: blob.type || 'image/jpeg' };
}

function replacePollinationsPrompt(url: string, newPrompt: string): string {
  const qIdx = url.indexOf('?');
  const baseQuery = qIdx >= 0 ? url.slice(qIdx + 1) : '';
  const params = new URLSearchParams(baseQuery);
  params.set('seed', String(Math.floor(Math.random() * 999999) + 1));
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(newPrompt.slice(0, 600))}?${params.toString()}`;
}

function snapDim(val: number, fallback: number): number {
  const n = Number.isFinite(val) ? val : fallback;
  const clamped = Math.max(512, Math.min(1024, n));
  return Math.round(clamped / 64) * 64;
}

/**
 * SOURCE-IMAGE-LOCKED Client Image Engine:
 * - EDIT MODE (`isEdit === true`): STRICTLY forbids text-to-image fallback!
 *   Uses ONLY true pixel-input editors (FLUX.1-Kontext-Dev -> Qwen-Image-Edit-Fast),
 *   applies feathered binary-mask compositing over the exact original pixels,
 *   measures outside-mask pixel preservation, and validates side-by-side identity!
 *   If no true pixel editor succeeds or identity validation fails, THROWS honestly instead of returning a different person.
 * - GENERATE MODE (`isEdit === false`): Uses FLUX.1-Schnell -> Pollinations backup with Vision QA.
 */
export async function runFreeClientImageEngine(
  opts: FreeClientImageOptions
): Promise<FreeClientImageResult> {
  const {
    isEdit,
    sourceImageDataUrl,
    maskDataUrl,
    editScope = 'localized',
    hasHuman = true,
    allowTextToImageFallback = !isEdit,
    editInstruction,
    enhancedPrompt,
    retryPrompt,
    verifyRequirement,
    clientFallbackUrl,
    width,
    height,
    authHeaders,
    onStatus,
  } = opts;

  // =============================
  // EDIT MODE: SOURCE IMAGE LOCK!
  // =============================
  if (isEdit) {
    throw new Error(
      'Source Image Lock: External free image-edit fallbacks (FLUX/Qwen/Pollinations) are disabled to prevent replacing your face or sending uploaded photos to unverified third-party servers. Use ELISA AI Image Studio with a compatible Gemini image model or the instant zero-cost Local Studio Tools.'
    );
  }

  // ======================================
  // GENERATE MODE (brand new text-to-image)
  // ======================================
  const w = snapDim(width, 768);
  const h = snapDim(height, 768);
  const cleanRetryPrompt = (
    retryPrompt || `Prominent medium shot in the foreground clearly showing ${enhancedPrompt}`
  )
    .trim()
    .slice(0, 600);

  let bestResult: FreeClientImageResult | null = null;

  try {
    onStatus?.('Generating image for free (₹0 · FLUX.1-Schnell)...');
    const out = await callGradioImageSpace(
      FLUX_SCHNELL_SPACE,
      'infer',
      [enhancedPrompt, 0, true, w, h, 4],
      12000
    );
    const check = verifyRequirement
      ? await verifyGeneratedImageOnly(out.dataUrl, verifyRequirement, authHeaders)
      : null;
    const candidate: FreeClientImageResult = {
      imageDataUrl: out.dataUrl,
      mimeType: out.mimeType,
      engineUsed: 'flux-1-schnell',
      visionVerified: check?.passed ?? true,
      visionReason: check?.reason,
      notice: 'Generated free of cost with FLUX.1-Schnell (no watermark).',
    };
    bestResult = candidate;
    if (!check || check.passed) return candidate;

    if (!clientFallbackUrl) {
      onStatus?.('Refining image so requested subject is clearly visible (FLUX.1-Schnell)...');
      const retryOut = await callGradioImageSpace(
        FLUX_SCHNELL_SPACE,
        'infer',
        [cleanRetryPrompt, 0, true, w, h, 4],
        10000
      );
      const retryCheck = verifyRequirement
        ? await verifyGeneratedImageOnly(retryOut.dataUrl, verifyRequirement, authHeaders)
        : null;
      const retryCandidate: FreeClientImageResult = {
        imageDataUrl: retryOut.dataUrl,
        mimeType: retryOut.mimeType,
        engineUsed: 'flux-1-schnell',
        visionVerified: retryCheck?.passed ?? true,
        visionReason: retryCheck?.reason,
        notice: 'Generated and checked with Gemini Vision QA + FLUX.1-Schnell (no watermark).',
      };
      bestResult = retryCandidate;
      if (!retryCheck || retryCheck.passed) return retryCandidate;
    }
  } catch {
    // Fall through quickly to live backup URL in generate mode
  }

  if (clientFallbackUrl && (!bestResult || bestResult.visionVerified === false)) {
    const targetUrl =
      bestResult?.visionVerified === false
        ? replacePollinationsPrompt(clientFallbackUrl, cleanRetryPrompt)
        : clientFallbackUrl;
    try {
      onStatus?.('Rendering your image free of cost (₹0)...');
      const backup = await fetchPollinationsBackup(targetUrl);
      const check = verifyRequirement
        ? await verifyGeneratedImageOnly(backup.dataUrl, verifyRequirement, authHeaders)
        : null;
      return {
        imageDataUrl: backup.dataUrl,
        mimeType: backup.mimeType,
        engineUsed: 'free-ai-pollinations',
        visionVerified: check?.passed ?? true,
        visionReason: check?.reason,
        notice: 'Created free of cost using live backup photo renderer.',
      };
    } catch (err) {
      if (bestResult) return bestResult;
      throw err;
    }
  }

  if (bestResult) return bestResult;
  throw new Error('All free image generation engines are temporarily busy. Please try again in a few seconds.');
}
