import crypto from 'crypto';
import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fsSync from 'fs';
import fs from 'fs/promises';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DIST_DIR = path.resolve(__dirname, 'dist');
const HAS_BUILT_DIST = fsSync.existsSync(path.join(DIST_DIR, 'index.html'));
const IS_RUNNING_UNDER_TSX = process.execArgv.some((arg) => arg.includes('tsx'));
const IS_PRODUCTION =
  process.env.NODE_ENV === 'production' ||
  process.env.npm_lifecycle_event === 'start' ||
  (!IS_RUNNING_UNDER_TSX && HAS_BUILT_DIST);
const DATA_DIR = path.resolve(__dirname, '.data');
const SHARES_DIR = path.resolve(DATA_DIR, 'shares');

const ALLOWED_GEMINI_MODELS = new Set(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
const WORKSPACE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const SHARE_ID_RE = /^[a-zA-Z0-9_-]{8,32}$/;
const FALLBACK_PUBLIC_URL =
  'https://ais-pre-bv6os7lbuby3pfjjbnr5rg-452689178807.asia-northeast1.run.app';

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

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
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
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'elisa-voice', timestamp: Date.now() });
  });

  app.get('/api/connectivity', (req: Request, res: Response) => {
    const geminiConfigured = Boolean(
      process.env.GEMINI_API_KEY &&
        process.env.GEMINI_API_KEY.trim() !== '' &&
        process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY'
    );
    res.json({
      online: true,
      webSearchReady: geminiConfigured,
      serverSaveReady: true,
      publicUrl: getPublicAppUrl(req),
    });
  });

  app.get('/api/providers', (_req: Request, res: Response) => {
    const geminiConfigured = Boolean(
      process.env.GEMINI_API_KEY &&
        process.env.GEMINI_API_KEY.trim() !== '' &&
        process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY'
    );
    const openaiConfigured = Boolean(process.env.OPENAI_API_KEY?.trim());
    const anthropicConfigured = Boolean(process.env.ANTHROPIC_API_KEY?.trim());

    res.json({
      providers: [
        {
          id: 'gemini',
          name: 'Google Gemini',
          configured: geminiConfigured,
          models: [
            {
              id: 'gemini-4-hydrogen',
              label: 'Gemini 4 Hydrogen',
              description: 'Balanced reasoning, fast streaming, multimodal & live web search',
              available: geminiConfigured,
            },
            {
              id: 'gemini-3.1-flash-lite',
              label: 'Gemini 3.1 Flash Lite',
              description: 'Ultra-low latency responses for lightweight tasks',
              available: geminiConfigured,
            },
          ],
        },
        {
          id: 'openai',
          name: 'OpenAI',
          configured: openaiConfigured,
          phaseNotice: 'Multi-provider adapter scheduled in Phase 3',
          models: [
            {
              id: 'gpt-4o',
              label: 'GPT-4o',
              description: 'Requires OpenAI backend credentials (Phase 3)',
              available: false,
            },
          ],
        },
        {
          id: 'anthropic',
          name: 'Anthropic Claude',
          configured: anthropicConfigured,
          phaseNotice: 'Multi-provider adapter scheduled in Phase 3',
          models: [
            {
              id: 'claude-sonnet',
              label: 'Claude Sonnet',
              description: 'Requires Anthropic backend credentials (Phase 3)',
              available: false,
            },
          ],
        },
      ],
    });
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
        updatedAt: parsed.updatedAt ?? null,
      });
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        res.json({ conversations: [], userProfile: null, updatedAt: null });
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
    };

    if (!Array.isArray(body.conversations)) {
      res.status(400).json({ error: 'Conversations array is required.' });
      return;
    }

    const payload = {
      conversations: body.conversations.slice(0, 200),
      userProfile:
        body.userProfile && typeof body.userProfile === 'object' ? body.userProfile : null,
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

  app.post('/api/chat', async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Google Gemini API credentials are not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to enable live AI responses.',
        code: 'API_KEY_NOT_CONFIGURED',
      });
      return;
    }

    const body = req.body as {
      messages?: ChatMessagePayload[];
      model?: string;
      systemInstruction?: string;
      webSearch?: boolean;
    };

    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      res.status(400).json({ error: 'Messages array is required.', code: 'INVALID_REQUEST' });
      return;
    }

    const requestedModel = typeof body.model === 'string' ? body.model : 'gemini-4-hydrogen';
    const model = ALLOWED_GEMINI_MODELS.has(requestedModel) ? requestedModel : 'gemini-4-hydrogen';

    const sanitizedSystem =
      typeof body.systemInstruction === 'string' && body.systemInstruction.trim().length > 0
        ? body.systemInstruction.trim().slice(0, 4000)
        : 'You are ELISA, a helpful, precise, and articulate AI assistant on the ELISA-VOICE platform. Use clean Markdown formatting, syntax-highlighted fenced code blocks, tables where structured comparison helps, and LaTeX ($...$ or $$...$$) for mathematical expressions. Use live web search and URL reading whenever current facts, URLs, or real-time verification are needed.';

    const contents = body.messages.slice(-40).map((msg) => {
      const parts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [];

      if (Array.isArray(msg.attachments)) {
        for (const att of msg.attachments.slice(0, 5)) {
          if (att.isImage && typeof att.content === 'string' && att.mimeType.startsWith('image/')) {
            const base64 = att.content.includes(',') ? att.content.split(',')[1] : att.content;
            if (base64) {
              parts.push({
                inlineData: {
                  mimeType: att.mimeType,
                  data: base64,
                },
              });
            }
          } else if (!att.isImage && typeof att.content === 'string') {
            parts.push({
              text: `[Attached file: ${att.name}]\n\`\`\`\n${att.content.slice(0, 30000)}\n\`\`\``,
            });
          }
        }
      }

      if (typeof msg.content === 'string' && msg.content.trim().length > 0) {
        parts.push({ text: msg.content });
      } else if (parts.length === 0) {
        parts.push({ text: ' ' });
      }

      return {
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts,
      };
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let clientDisconnected = false;
    req.on('close', () => {
      clientDisconnected = true;
    });

    try {
      const stream = await ai.models.generateContentStream({
        model,
        contents,
        config: {
          systemInstruction: sanitizedSystem,
          tools: [{ googleSearch: {} }, { urlContext: {} }],
        },
      });

      let usageMetadata: Record<string, number> | undefined;
      const sourceMap = new Map<string, WebSource>();

      for await (const chunk of stream) {
        if (clientDisconnected) {
          break;
        }
        const delta = chunk.text;
        if (delta) {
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

      if (!clientDisconnected) {
        const sources = Array.from(sourceMap.values());
        res.write(
          `data: ${JSON.stringify({
            done: true,
            usage: usageMetadata,
            sources: sources.length > 0 ? sources : undefined,
          })}\n\n`
        );
        res.end();
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'An upstream AI provider error occurred.';
      const statusHint =
        message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
          ? 'API key rejected. Please verify GEMINI_API_KEY in Settings > Secrets.'
          : message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
            ? 'Rate limit or quota reached. Please wait briefly or review your API quota.'
            : message;

      if (!clientDisconnected) {
        res.write(`data: ${JSON.stringify({ error: statusHint })}\n\n`);
        res.end();
      }
    }
  });

  const httpServer = http.createServer(app);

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
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ELISA-VOICE server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ELISA-VOICE server:', err);
  process.exit(1);
});
