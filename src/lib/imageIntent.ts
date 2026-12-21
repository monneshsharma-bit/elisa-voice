import type { Attachment, ChatMessage } from '../types/chat';
import { apiUrl } from './nameExtractor';

export type ChatIntentKind =
  | 'text_chat'
  | 'image_generate'
  | 'image_edit'
  | 'image_analyze'
  | 'image_explain_and_edit'
  | 'image_followup_edit';

export interface ActiveImageRef {
  dataUrl: string;
  mimeType: string;
  title: string;
}

export interface ClassifiedChatIntent {
  intent: ChatIntentKind;
  aspectRatio: '1:1' | '16:9' | '4:3' | '3:4';
  style: string;
  prompt: string;
  explanationQuery?: string;
  preferOriginalUpload?: boolean;
}

export interface DetectedImageIntent {
  mode: 'generate' | 'edit';
  prompt: string;
  sourceImage?: Attachment;
}

const IMAGE_EDIT_VERB_RE =
  /\b(edit|modify|change|replace|remove|erase|delete|add|put|place|insert|sit|sitting|seat|baitha|bitha|baithao|bithao|hata|hatao|hatado|badal|badlo|badaldo|laga|lagao|lagado|jod|jodo|color|colour|background|bg|relight|brighten|darken|enhance|restore|upscale|crop|resize|swap|transform|turn\s+into|make\s+it|night|nighttime|sunset|daytime|dress|wear|wearing|clothes|kapde|face|chehra|combine|merge)\b/i;

const IMAGE_ANALYSIS_ONLY_RE =
  /\b(explain|describe|analyze|analyse|ocr|read|extract\s+text|what\s+is\s+(?:in|this)|tell\s+me\s+about|identify|kya\s+hai|samjhao|batao)\b/i;

const IMAGE_GEN_NOUN_RE =
  /\b(image|photo|picture|pic|photograph|portrait|wallpaper|poster|banner|logo|icon|illustration|artwork|drawing|sketch|painting|render|mockup|infographic|visualization|layout|interior|design|house|villa|hotel|temple|car|plant|substation|tasveer|tasvir|chitra|jpg|jpeg|png)\b/i;

const IMAGE_GEN_ACTION_RE =
  /\b(generate|create|make|draw|paint|design|render|produce|visualize|build\s+a\s+visual|banao|bana\s*do|bana\s*de|banaye|banaiye|create\s*kare|create\s*karo|generate\s*kare|generate\s*karo|bhej\s*do|bhejo)\b/i;

const AFFIRMATIVE_RE =
  /^(yes|yeah|yep|yup|ha|haan|han|ji|ok|okay|sure|please|go\s+ahead|do\s+it|banao|bana\s*do|create\s*it|generate\s*it|edit\s*it|kar\s*do|karo|theek\s+hai|thik\s+hai)[.!?\s]*$/i;

const ASSISTANT_IMAGE_OFFER_RE =
  /(image\s+generation|create\s+(?:an?\s+)?image|edit\s+(?:the\s+)?image|recreate\s+kar|ai\s+tool|dall-e|midjourney|bing\s+image|prompt|jpg|jpeg|png|tasveer|person\s+chair\s+par)/i;

const MISSING_SUBJECT_COMPLAINT_RE =
  /\b(nahi\s+hai|nhi\s+hai|nahi\s+dikha|nhi\s+dikha|not\s+showing|not\s+visible|missing|still\s+empty|no\s+person|no\s+man|no\s+one|kuch\s+nahi|kuch\s+nhi|same\s+photo|normal\s+photo|dobara\s+banao|phir\s+se\s+banao|try\s+again|fix\s+(?:the\s+)?(?:photo|image))\b/i;

/**
 * Finds the original user-uploaded image in recent chat history.
 * Used when a user reports that the previous generated edit missed the requested subject,
 * so we re-edit the ORIGINAL photo rather than compounding onto a failed output.
 */
export function findOriginalUploadedImage(history: ChatMessage[]): ActiveImageRef | null {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const msg = history[i];
    if (msg.role === 'user' && msg.attachments?.length) {
      const upImg = [...msg.attachments].reverse().find((a) => a.isImage && a.content);
      if (upImg) {
        return {
          dataUrl: upImg.content,
          mimeType: upImg.mimeType || 'image/png',
          title: upImg.name || msg.content.slice(0, 48) || 'Original uploaded image',
        };
      }
    }
  }
  return null;
}

function findLastPositiveEditRequest(history: ChatMessage[]): string | null {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const msg = history[i];
    if (msg.role !== 'user') continue;
    const text = (msg.content || '').trim();
    if (!text || AFFIRMATIVE_RE.test(text) || MISSING_SUBJECT_COMPLAINT_RE.test(text)) continue;
    if (IMAGE_EDIT_VERB_RE.test(text) || IMAGE_GEN_NOUN_RE.test(text)) {
      return text;
    }
  }
  return null;
}

/**
 * Finds the most recent image in the conversation across BOTH:
 * - assistant-generated / edited images (msg.media)
 * - user-uploaded images (msg.attachments)
 * Enables seamless conversational multi-step editing!
 */
export function findLatestActiveImage(history: ChatMessage[]): ActiveImageRef | null {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const msg = history[i];
    if (msg.role === 'assistant' && msg.media?.length) {
      const genImg = [...msg.media].reverse().find((m) => m.kind === 'image' && m.dataUrl);
      if (genImg) {
        return {
          dataUrl: genImg.dataUrl,
          mimeType: genImg.mimeType || 'image/jpeg',
          title: genImg.title || 'Generated image',
        };
      }
    }
    if (msg.role === 'user' && msg.attachments?.length) {
      const upImg = [...msg.attachments].reverse().find((a) => a.isImage && a.content);
      if (upImg) {
        return {
          dataUrl: upImg.content,
          mimeType: upImg.mimeType || 'image/png',
          title: upImg.name || msg.content.slice(0, 48) || 'Uploaded image',
        };
      }
    }
  }
  return null;
}

function findLastUserImage(history: ChatMessage[]): { image: Attachment; prompt: string } | null {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const msg = history[i];
    if (msg.role !== 'user') continue;
    const img = msg.attachments?.find((a) => a.isImage);
    if (img) {
      return { image: img, prompt: msg.content || '' };
    }
  }
  return null;
}

function findPreviousAssistant(history: ChatMessage[]): ChatMessage | null {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (history[i].role === 'assistant') return history[i];
  }
  return null;
}

function inferAspectRatio(text: string): '1:1' | '16:9' | '4:3' | '3:4' {
  if (/\b(poster|portrait|vertical|story|phone\s+wallpaper|9:16|3:4)\b/i.test(text)) {
    return '3:4';
  }
  if (
    /\b(widescreen|landscape|banner|youtube|thumbnail|website\s+ui|mockup|house|villa|hotel|plant|cinematic|16:9|panoram)\b/i.test(
      text
    )
  ) {
    return '16:9';
  }
  if (/\b(diagram|layout|substation|blueprint|presentation|slide|infographic|4:3)\b/i.test(text)) {
    return '4:3';
  }
  return '1:1';
}

/**
 * Fast local fallback heuristic when offline or if classifier request fails.
 */
export function detectImageRequestIntent(
  text: string,
  currentAttachments: Attachment[],
  historyWithoutCurrent: ChatMessage[]
): DetectedImageIntent | null {
  const clean = text.trim();
  if (!clean) return null;

  const attachedImage = currentAttachments.find((a) => a.isImage);
  if (attachedImage) {
    const wantsEdit = IMAGE_EDIT_VERB_RE.test(clean);
    const wantsAnalysisOnly = IMAGE_ANALYSIS_ONLY_RE.test(clean) && !wantsEdit;
    if (wantsEdit && !wantsAnalysisOnly) {
      return { mode: 'edit', prompt: clean, sourceImage: attachedImage };
    }
    return null;
  }

  if (AFFIRMATIVE_RE.test(clean)) {
    const prevAssistant = findPreviousAssistant(historyWithoutCurrent);
    if (prevAssistant && ASSISTANT_IMAGE_OFFER_RE.test(prevAssistant.content || '')) {
      const recentImg = findLastUserImage(historyWithoutCurrent.slice(-8));
      if (recentImg && IMAGE_EDIT_VERB_RE.test(recentImg.prompt)) {
        return { mode: 'edit', prompt: recentImg.prompt, sourceImage: recentImg.image };
      }
      for (let i = historyWithoutCurrent.length - 1; i >= 0; i -= 1) {
        const m = historyWithoutCurrent[i];
        if (m.role === 'user' && IMAGE_GEN_NOUN_RE.test(m.content || '')) {
          return { mode: 'generate', prompt: m.content };
        }
      }
    }
    return null;
  }

  const mentionsRecentPhoto =
    /\b(this\s+image|this\s+photo|is\s+image|is\s+photo|yha|yaha|isme|is\s+mein|chair\s+mai|chair\s+par|photo\s+mein|image\s+mein|same\s+photo|same\s+image|it\b|beside\s+the)\b/i.test(
      clean
    );
  const latestActive = findLatestActiveImage(historyWithoutCurrent.slice(-10));
  if (latestActive && (mentionsRecentPhoto || /^(add|remove|change|make\s+it|replace|put)\b/i.test(clean)) && IMAGE_EDIT_VERB_RE.test(clean)) {
    return {
      mode: 'edit',
      prompt: clean,
      sourceImage: {
        id: 'active-ref',
        name: latestActive.title,
        mimeType: latestActive.mimeType,
        size: 0,
        content: latestActive.dataUrl,
        isImage: true,
      },
    };
  }

  const asksFormatCreate =
    /\b(jpg|jpeg|png)\b/i.test(clean) &&
    /\b(create|generate|make|banao|bana|photo|image|file|download|convert)\b/i.test(clean);
  const hasGenNoun = IMAGE_GEN_NOUN_RE.test(clean);
  const hasGenAction = IMAGE_GEN_ACTION_RE.test(clean);
  const isPromptOnlyQuestion =
    /\b(how\s+to|kaise|explain|what\s+is|difference\s+between|write\s+only\s+(?:a\s+)?text\s+prompt|only\s+give\s+prompt|sirf\s+prompt)\b/i.test(
      clean
    );

  if ((hasGenNoun && hasGenAction) || asksFormatCreate) {
    if (!isPromptOnlyQuestion) {
      return { mode: 'generate', prompt: clean };
    }
  }

  return null;
}

/**
 * Primary AI-powered 7-way multimodal intent classifier (English, Hindi & Hinglish).
 * Handles arbitrary natural language instructions without fixed templates or category limits.
 */
export async function classifyChatIntent(params: {
  text: string;
  currentAttachments: Attachment[];
  historyWithoutCurrent: ChatMessage[];
  activeImage: ActiveImageRef | null;
}): Promise<ClassifiedChatIntent> {
  const { text, currentAttachments, historyWithoutCurrent, activeImage } = params;
  const hasAttachedImages = currentAttachments.some((a) => a.isImage);
  const hasActiveImage = Boolean(activeImage);
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  const heuristicFallback = (): ClassifiedChatIntent => {
    if (!hasAttachedImages && hasActiveImage && MISSING_SUBJECT_COMPLAINT_RE.test(text)) {
      const priorReq = findLastPositiveEditRequest(historyWithoutCurrent);
      return {
        intent: 'image_followup_edit',
        aspectRatio: inferAspectRatio(priorReq || text),
        style: 'Photorealistic',
        prompt: priorReq || text,
        preferOriginalUpload: true,
      };
    }
    const h = detectImageRequestIntent(text, currentAttachments, historyWithoutCurrent);
    if (h) {
      const hasExplainToo = IMAGE_ANALYSIS_ONLY_RE.test(text);
      return {
        intent: hasExplainToo && h.mode === 'edit'
          ? 'image_explain_and_edit'
          : h.mode === 'edit'
            ? hasAttachedImages
              ? 'image_edit'
              : 'image_followup_edit'
            : 'image_generate',
        aspectRatio: inferAspectRatio(text),
        style: 'Photorealistic',
        prompt: h.prompt,
        explanationQuery: hasExplainToo ? text : undefined,
      };
    }
    return {
      intent: hasAttachedImages ? 'image_analyze' : 'text_chat',
      aspectRatio: inferAspectRatio(text),
      style: 'Photorealistic',
      prompt: text,
    };
  };

  if (isOffline) return heuristicFallback();

  try {
    const recentContext = historyWithoutCurrent.slice(-6).map((m) => ({
      role: m.role,
      content: (m.content || '').slice(0, 180),
      hadImage: Boolean(
        (m.attachments && m.attachments.some((a) => a.isImage)) ||
          (m.media && m.media.some((item) => item.kind === 'image'))
      ),
    }));

    const res = await fetch(apiUrl('/api/chat/classify'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        hasAttachedImages,
        hasActiveImage,
        activeImageTitle: activeImage?.title,
        recentContext,
      }),
      signal: AbortSignal.timeout(6000),
    });

    if (!res.ok) return heuristicFallback();
    const data = (await res.json()) as Partial<ClassifiedChatIntent> & { fallback?: boolean };
    if (data.fallback || !data.intent) {
      return heuristicFallback();
    }

    // If classifier returns text_chat, double-check strong local image-edit signal only when image is attached
    if (data.intent === 'text_chat') {
      const localCheck = detectImageRequestIntent(text, currentAttachments, historyWithoutCurrent);
      if (localCheck && /\b(jpg|jpeg|png)\b/i.test(text)) {
        return heuristicFallback();
      }
    }

    return {
      intent: data.intent,
      aspectRatio: data.aspectRatio || inferAspectRatio(text),
      style: data.style || 'Photorealistic',
      prompt: data.prompt || text,
      explanationQuery: data.explanationQuery || undefined,
      preferOriginalUpload: Boolean(data.preferOriginalUpload) || MISSING_SUBJECT_COMPLAINT_RE.test(text),
    };
  } catch {
    return heuristicFallback();
  }
}

export async function downloadDataUrlAsFormat(
  dataUrl: string,
  title: string,
  format: 'png' | 'jpg'
): Promise<void> {
  const safeName =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'elisa-image';

  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Failed to load image for export.'));
    img.src = dataUrl;
  });

  const width = img.naturalWidth || 1024;
  const height = img.naturalHeight || 1024;
  const isSvg = dataUrl.startsWith('data:image/svg+xml');
  const canvas = document.createElement('canvas');
  canvas.width = isSvg ? width * 2 : width;
  canvas.height = isSvg ? height * 2 : height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (format === 'jpg') {
    ctx.fillStyle = '#0B1120';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  if (isSvg) {
    ctx.scale(2, 2);
  }
  ctx.drawImage(img, 0, 0, width, height);
  const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
  const outUrl = canvas.toDataURL(mime, 0.94);
  const a = document.createElement('a');
  a.href = outUrl;
  a.download = `${safeName}.${format}`;
  a.click();
}

export async function resolveImageUrlToDataUrl(url: string): Promise<string> {
  if (!url.startsWith('https://image.pollinations.ai/prompt/')) {
    throw new Error('Unexpected image URL origin.');
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Free image renderer returned HTTP ${res.status}. Please wait a moment and retry.`);
  }
  const blob = await res.blob();
  if (!blob.type.startsWith('image/')) {
    throw new Error('Free image limit reached briefly. Please try again in 30–45 seconds.');
  }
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
