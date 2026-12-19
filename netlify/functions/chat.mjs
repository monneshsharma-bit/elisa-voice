import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const PRIMARY_FAST_MODEL = 'gemini-3.5-flash-lite';
const PRIMARY_DEEP_MODEL = 'gemini-4-hydrogen';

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

function formatErrorHint(message) {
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

  const messages = Array.isArray(body?.messages) ? body.messages : [];
  if (messages.length === 0) {
    return jsonResponse({ error: 'Messages array is required' }, 400);
  }

  const ai = new GoogleGenAI({ apiKey });
  const requestedModel = String(body?.model || PRIMARY_FAST_MODEL).trim();
  const normalizedModel =
    requestedModel === 'gemini-3.1-flash-lite' ? PRIMARY_FAST_MODEL : requestedModel;
  const model =
    normalizedModel === PRIMARY_DEEP_MODEL ? PRIMARY_DEEP_MODEL : PRIMARY_FAST_MODEL;
  const altModel = model === PRIMARY_DEEP_MODEL ? PRIMARY_FAST_MODEL : PRIMARY_DEEP_MODEL;

  const systemParts = [
    'You are ELISA-VOICE, a warm, helpful, clear, and accurate female AI assistant.',
    'When the user attaches an image, PDF, audio, video, or document, carefully inspect the attachment and answer specifically according to the attached file and user prompt.',
    buildLanguageInstruction(body?.language),
  ];
  const cleanUserName =
    typeof body?.userName === 'string' &&
    body.userName.trim().length > 0 &&
    body.userName.trim().toLowerCase() !== 'workspace user'
      ? body.userName.trim().slice(0, 48)
      : '';
  if (cleanUserName) {
    systemParts.push(`The user's name is "${cleanUserName}".`);
  }
  if (typeof body?.systemInstruction === 'string' && body.systemInstruction.trim()) {
    systemParts.push(body.systemInstruction.trim().slice(0, 2000));
  }
  const systemInstruction = systemParts.join('\n\n');

  const contents = messages.slice(-16).map((msg) => {
    const role = msg.role === 'assistant' ? 'model' : 'user';
    const parts = [];
    const attachments = Array.isArray(msg.attachments) ? msg.attachments.slice(0, 6) : [];
    for (const att of attachments) {
      const content = typeof att?.content === 'string' ? att.content : '';
      const parsed = parseDataUrl(content, att?.mimeType || '');
      if (
        parsed &&
        (parsed.mimeType.startsWith('image/') ||
          parsed.mimeType.startsWith('audio/') ||
          parsed.mimeType.startsWith('video/') ||
          parsed.mimeType === 'application/pdf')
      ) {
        parts.push({ inlineData: parsed });
        parts.push({
          text: `[Attached media/file: ${att?.name || 'file'} (${parsed.mimeType})]`,
        });
      } else if (content.trim()) {
        parts.push({
          text: `[Attached document: ${att?.name || 'file'}]\n\`\`\`\n${content.slice(0, 45000)}\n\`\`\`\nPlease answer accurately based on the contents of this attached file and the user's message.`,
        });
      }
    }
    const text = typeof msg.content === 'string' ? msg.content.trim() : '';
    if (text) {
      parts.push({ text });
    } else if (parts.length > 0) {
      parts.push({ text: 'Please analyze the attached file(s) and explain clearly.' });
    } else {
      parts.push({ text: ' ' });
    }
    return { role, parts };
  });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(encoder.encode(': connected\n\n'));
      const attempts = [model, altModel];
      let lastErr = null;
      let succeeded = false;

      for (const targetModel of attempts) {
        try {
          const responseStream = await ai.models.generateContentStream({
            model: targetModel,
            contents,
            config: {
              systemInstruction,
              thinkingConfig: {
                thinkingLevel:
                  targetModel === PRIMARY_FAST_MODEL
                    ? ThinkingLevel.MINIMAL
                    : ThinkingLevel.LOW,
              },
            },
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
            msg.includes('503') ||
            msg.includes('UNAVAILABLE') ||
            msg.includes('429') ||
            msg.includes('RESOURCE_EXHAUSTED') ||
            msg.includes('404') ||
            msg.includes('NOT_FOUND') ||
            msg.includes('400') ||
            msg.includes('INVALID_ARGUMENT');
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
