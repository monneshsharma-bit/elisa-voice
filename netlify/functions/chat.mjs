import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const PRIMARY_FAST_MODEL = 'gemini-3.5-flash-lite';
const PRIMARY_DEEP_MODEL = 'gemini-4-hydrogen';
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID?.trim() || 'pivotal-abbey-5drm3';
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedCerts = {};
let certsExpiresAt = 0;

function decodeB64Url(segment) {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function verifyBearerToken(authHeader) {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const m = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const parts = m[1].trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(decodeB64Url(parts[0]).toString('utf-8'));
    if (header.alg !== 'RS256' || !header.kid) return null;
    if (Date.now() >= certsExpiresAt || !Object.keys(cachedCerts).length) {
      const r = await fetch(GOOGLE_CERTS_URL);
      if (!r.ok) return null;
      cachedCerts = await r.json();
      certsExpiresAt = Date.now() + 3600_000;
    }
    const certPem = cachedCerts[header.kid];
    if (!certPem) return null;
    const v = crypto.createVerify('RSA-SHA256');
    v.update(`${parts[0]}.${parts[1]}`);
    v.end();
    if (!v.verify(certPem, decodeB64Url(parts[2]))) return null;
    const payload = JSON.parse(decodeB64Url(parts[1]).toString('utf-8'));
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (!payload.sub || payload.exp <= nowSec - 30) return null;
    return payload.email_verified === true ? payload : null;
  } catch {
    return null;
  }
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Firebase-AppCheck',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

function parseDataUrl(dataUrl, fallbackMime = '') {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const header = dataUrl.slice(5, commaIdx);
  const mimeFromHeader = header.split(';')[0]?.trim();
  const mimeType = (mimeFromHeader || fallbackMime || '').toLowerCase();
  const data = dataUrl.slice(commaIdx + 1).trim();
  if (!mimeType || !data) return null;
  return { mimeType, data };
}

function buildLanguageInstruction(lang) {
  if (lang === 'hi') {
    return 'Reply in natural, clear Hindi (Devanagari script).';
  }
  if (lang === 'hinglish') {
    return 'Reply in natural Hinglish (Hindi written in Roman/English letters mixed naturally with English).';
  }
  if (lang === 'en') {
    return 'Reply in clear, natural English.';
  }
  return 'Reply in the same language (English, Hindi, or Hinglish) used by the user.';
}

function isSizeLimitError(message) {
  const lower = String(message || '').toLowerCase();
  return (
    lower.includes('input_tokens_exceeded') ||
    lower.includes('request size exceeds') ||
    lower.includes('token limit') ||
    lower.includes('context_length') ||
    lower.includes('payload too large') ||
    lower.includes('request entity too large') ||
    lower.includes('exceeds the maximum')
  );
}

function formatErrorHint(rawMessage) {
  let message = String(rawMessage || 'Gemini API error');
  // Unwrap JSON error payloads returned by API gateways/providers
  try {
    const trimmed = message.trim();
    if (trimmed.startsWith('{')) {
      const parsed = JSON.parse(trimmed);
      if (parsed?.error?.message) {
        message = String(parsed.error.message);
      } else if (parsed?.message) {
        message = String(parsed.message);
      }
    }
  } catch {
    // Keep original message
  }

  if (isSizeLimitError(rawMessage) || isSizeLimitError(message)) {
    return 'Request size or token limit exceeded for your API key account tier. Try starting a New Chat, sending a shorter message, or attaching a smaller file (under 1 MB).';
  }
  if (
    message.includes('403') ||
    message.includes('PERMISSION_DENIED') ||
    message.includes('API_KEY_INVALID')
  ) {
    return 'GEMINI_API_KEY was rejected. Check your key in Netlify Site configuration -> Environment variables and redeploy.';
  }
  if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
    return 'Rate limit or quota reached. Please wait briefly and try again.';
  }
  if (message.includes('503') || message.includes('UNAVAILABLE')) {
    return 'AI model is temporarily busy. Please click Regenerate in a moment.';
  }
  return message;
}

function buildContents(messages, options = {}) {
  const {
    maxMessages = 8,
    includeAttachments = true,
    maxDocChars = 18000,
    maxOlderDocChars = 1500,
    maxTextChars = 12000,
    maxInlineBytes = 3_500_000,
  } = options;

  const recent = messages.slice(-maxMessages);
  let lastUserIdx = -1;
  for (let i = recent.length - 1; i >= 0; i--) {
    if (recent[i]?.role !== 'assistant') {
      lastUserIdx = i;
      break;
    }
  }

  return recent.map((msg, idx) => {
    const role = msg.role === 'assistant' ? 'model' : 'user';
    const isLatestUser = idx === lastUserIdx;
    const parts = [];
    const attachments = Array.isArray(msg.attachments) ? msg.attachments.slice(0, isLatestUser ? 4 : 2) : [];

    if (includeAttachments) {
      for (const att of attachments) {
        const content = typeof att?.content === 'string' ? att.content : '';
        const parsed = parseDataUrl(content, att?.mimeType || '');
        const supportsInline =
          parsed &&
          (parsed.mimeType.startsWith('image/') ||
            parsed.mimeType.startsWith('audio/') ||
            parsed.mimeType.startsWith('video/') ||
            parsed.mimeType === 'application/pdf');

        if (isLatestUser && supportsInline) {
          if (parsed.data.length <= maxInlineBytes) {
            parts.push({ inlineData: parsed });
            parts.push({
              text: `[Attached file: ${att?.name || 'file'} (${parsed.mimeType})]`,
            });
          } else {
            parts.push({
              text: `[Attached file "${att?.name || 'file'}" (${parsed.mimeType}) was too large to send inline to the API tier.]`,
            });
          }
        } else if (supportsInline) {
          parts.push({ text: `[Earlier attached file: ${att?.name || 'file'}]` });
        } else if (content.trim()) {
          const cap = isLatestUser ? maxDocChars : maxOlderDocChars;
          parts.push({
            text: `[Attached document: ${att?.name || 'file'}]\n${content.slice(0, cap)}`,
          });
        }
      }
    }

    const text = typeof msg.content === 'string' ? msg.content.trim() : '';
    if (text) {
      parts.push({ text: text.slice(0, isLatestUser ? maxTextChars : 3000) });
    } else if (parts.length > 0) {
      parts.push({ text: 'Please analyze the attached file(s) and explain clearly.' });
    } else {
      parts.push({ text: ' ' });
    }
    return { role, parts };
  });
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return jsonResponse(
      {
        error:
          'GEMINI_API_KEY is not configured in Netlify Environment Variables. Add GEMINI_API_KEY in Netlify Site configuration -> Environment variables and trigger a redeploy.',
      },
      500
    );
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400);
  }

  const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
  if (rawMessages.length === 0) {
    return jsonResponse({ error: 'Messages array is required' }, 400);
  }

  const hasRestricted =
    Boolean(body?.deepResearch) ||
    rawMessages.some(
      (m) =>
        Array.isArray(m?.attachments) &&
        m.attachments.some((a) => typeof a?.content === 'string' && a.content.trim().length > 0)
    );
  if (hasRestricted) {
    const authUser = await verifyBearerToken(req.headers.get('authorization'));
    if (!authUser) {
      return jsonResponse(
        {
          error:
            'Login Required! Please sign in with Google to upload files, analyze images, use Deep Research, or access advanced AI tools.',
          code: 'AUTH_REQUIRED',
        },
        401
      );
    }
  }

  const ai = new GoogleGenAI({ apiKey });
  const requestedModel = String(body?.model || PRIMARY_FAST_MODEL).trim();
  const normalizedModel =
    requestedModel === 'gemini-3.1-flash-lite' ? PRIMARY_FAST_MODEL : requestedModel;
  const model =
    normalizedModel === PRIMARY_DEEP_MODEL ? PRIMARY_DEEP_MODEL : PRIMARY_FAST_MODEL;
  const altModel = model === PRIMARY_DEEP_MODEL ? PRIMARY_FAST_MODEL : PRIMARY_DEEP_MODEL;

  const systemParts = [
    'You are ELISA-VOICE, a warm, helpful, clear AI assistant.',
    'When a file or image is attached, answer accurately based on it.',
    buildLanguageInstruction(body?.language),
  ];
  const cleanUserName =
    typeof body?.userName === 'string' &&
    body.userName.trim().length > 0 &&
    body.userName.trim().toLowerCase() !== 'workspace user'
      ? body.userName.trim().slice(0, 48)
      : '';
  if (cleanUserName) {
    systemParts.push(`User name: "${cleanUserName}".`);
  }
  if (typeof body?.systemInstruction === 'string' && body.systemInstruction.trim()) {
    systemParts.push(body.systemInstruction.trim().slice(0, 1200));
  }
  const fullSystemInstruction = systemParts.join('\n');
  const minimalSystemInstruction = `You are ELISA-VOICE. ${buildLanguageInstruction(body?.language)}`;

  const latestUserOnly = (() => {
    for (let i = rawMessages.length - 1; i >= 0; i--) {
      if (rawMessages[i]?.role !== 'assistant') return [rawMessages[i]];
    }
    return rawMessages.slice(-1);
  })();

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(encoder.encode(': connected\n\n'));

      const attempts = [
        {
          targetModel: model,
          contents: buildContents(rawMessages, {
            maxMessages: 8,
            includeAttachments: true,
            maxDocChars: 16000,
            maxOlderDocChars: 1200,
          }),
          systemInstruction: fullSystemInstruction,
          useThinking: true,
        },
        // Compact retry if history/doc/thinkingConfig hits size or bad_request limits
        {
          targetModel: PRIMARY_FAST_MODEL,
          contents: buildContents(latestUserOnly, {
            maxMessages: 1,
            includeAttachments: true,
            maxDocChars: 6000,
            maxTextChars: 6000,
            maxInlineBytes: 1_500_000,
          }),
          systemInstruction: minimalSystemInstruction,
          useThinking: false,
        },
        {
          targetModel: altModel,
          contents: buildContents(latestUserOnly, {
            maxMessages: 1,
            includeAttachments: true,
            maxDocChars: 4000,
            maxTextChars: 4000,
            maxInlineBytes: 1_000_000,
          }),
          systemInstruction: minimalSystemInstruction,
          useThinking: false,
        },
      ];

      let lastErr = null;
      let succeeded = false;

      for (const attempt of attempts) {
        try {
          const config = {
            systemInstruction: attempt.systemInstruction,
            ...(attempt.useThinking
              ? {
                  thinkingConfig: {
                    thinkingLevel:
                      attempt.targetModel === PRIMARY_FAST_MODEL
                        ? ThinkingLevel.MINIMAL
                        : ThinkingLevel.LOW,
                  },
                }
              : {}),
          };

          const responseStream = await ai.models.generateContentStream({
            model: attempt.targetModel,
            contents: attempt.contents,
            config,
          });

          let emitted = false;
          let usage = undefined;

          for await (const chunk of responseStream) {
            const text = chunk?.text;
            if (text) {
              emitted = true;
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ text })}\n\n`)
              );
            }
            if (chunk?.usageMetadata) {
              usage = {
                promptTokens: chunk.usageMetadata.promptTokenCount ?? 0,
                outputTokens: chunk.usageMetadata.candidatesTokenCount ?? 0,
                totalTokens: chunk.usageMetadata.totalTokenCount ?? 0,
              };
            }
          }

          if (emitted) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ done: true, usage, webSearchUsed: false })}\n\n`
              )
            );
            succeeded = true;
            break;
          }
        } catch (err) {
          lastErr = err;
          const msg = err instanceof Error ? err.message : '';
          const retryable =
            isSizeLimitError(msg) ||
            msg.includes('503') ||
            msg.includes('UNAVAILABLE') ||
            msg.includes('429') ||
            msg.includes('RESOURCE_EXHAUSTED') ||
            msg.includes('404') ||
            msg.includes('NOT_FOUND') ||
            msg.includes('400') ||
            msg.includes('INVALID_ARGUMENT') ||
            msg.includes('bad_request');
          if (!retryable) {
            break;
          }
        }
      }

      if (!succeeded) {
        const message =
          lastErr instanceof Error ? lastErr.message : 'Gemini API error';
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ error: formatErrorHint(message) })}\n\n`)
        );
      }

      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      ...CORS_HEADERS,
    },
  });
};
