# ELISA-VOICE — Platform Architecture & Rollout Documentation

**Tagline:** One Platform. Unlimited Intelligence.

## 1. Unified Multi-Platform Architecture

ELISA-VOICE is designed around a single TypeScript/React web core that compiles across web, desktop, and mobile targets while keeping all AI provider credentials and sensitive orchestration strictly server-side.

| Target | Technology | Notes |
| --- | --- | --- |
| **Web Application** | React 19, TypeScript, Vite 8, Tailwind CSS v4 | Responsive SPA with PWA readiness |
| **Windows Desktop** | Tauri (recommended) or Electron | Wraps the Vite web bundle with native filesystem & tray hooks |
| **Android & iOS Mobile** | Capacitor | Shares responsive touch UI with native microphone, file picker, and share sheets |
| **Backend API & Streaming** | Node.js + Express (`server.ts`) | REST + Server-Sent Events (SSE) for low-latency token streaming; WebSocket support planned for real-time Voice Studio |
| **Database & RAG (Phase 2/4)** | PostgreSQL + pgvector + Firebase/Supabase Auth | User isolation, encrypted key vaults, document chunk embeddings |

### Key Architectural Decisions

1. **Server-Side AI Gateway (`server.ts`)**: API keys (`GEMINI_API_KEY`, and future `OPENAI_API_KEY` / `ANTHROPIC_API_KEY`) never enter browser bundles. All model calls route through `/api/chat` and `/api/providers`.
2. **Honest Provider Discovery (`/api/providers`)**: The frontend queries `/api/providers` on startup and only marks models as available when credentials are actually configured on the server.
3. **Dual-Theme Design System**: Tailwind CSS v4 configured with `@custom-variant dark (&:where(.dark, .dark *));` and an anti-FOUC bootstrap script in `index.html`. Uses light blue (`#38BDF8` / `#0284C7`) and yellow (`#FACC15`) brand accents paired with neutral slate canvases.

## 2. Phase 1 Status (Completed)

- Consistent circular **ELISA** logo (`src/components/ElisaLogo.tsx`) and synced favicon.
- Collapsible desktop sidebar and slide-over mobile drawer (`src/components/Sidebar.tsx`) with live conversation search, Active/Archived views, Pin, Rename, Archive, and Delete.
- Welcome screen (`src/components/WelcomeScreen.tsx`) with branding, `"How can I help you today?"`, and structured prompt starters.
- Streaming chat interface (`src/components/ChatMessageList.tsx`) with Markdown, GFM tables, KaTeX mathematical equations, syntax-highlighted code blocks with copy & file download (`src/components/MarkdownRenderer.tsx`), prompt editing, regeneration, continuation, stop generation, feedback, and browser speech synthesis playback.
- Composer (`src/components/Composer.tsx`) supporting text/code/image file attachments and Web Speech Recognition dictation.
- Settings & Keyboard Shortcuts modal (`⌘K`, `⌘B`, `Enter`, `Shift+Enter`, `Esc`) and JSON/Markdown export.

## 3. Upcoming Phases

- **Phase 2**: Persistent user authentication, PostgreSQL/Firebase database sync, account lifecycle.
- **Phase 3**: Multi-provider adapters (OpenAI, Anthropic Claude) with backend credential validation and retry policies.
- **Phase 4**: Document Intelligence (PDF/DOCX/XLSX/PPTX extraction + RAG) and sandboxed Data Analyst.
- **Phase 5**: AI Voice Studio (Live API), AI Image Studio, and grounded Web Research.
- **Phase 6**: AI Coding Workspace, specialized Agents, Projects, and user-managed Memory.
- **Phase 7**: Commercial Free/Premium subscriptions, Admin Console, rate limiting, and audit logs.
- **Phase 8**: Tauri Windows installer and Capacitor Android/iOS packaging.
