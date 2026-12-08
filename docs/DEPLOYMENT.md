# ELISA-VOICE — Website, Mobile App & Server Deployment Guide

## 1. Running the Application & Saving Data

- **Development**: `npm run dev` (starts `server.ts` on port `3000` with Vite middleware + `/api/*` endpoints).
- **Production Build & Start**:
  ```bash
  npm run build
  NODE_ENV=production npm start
  ```
- **Persistence & Saving**:
  - Conversations and profile settings cache immediately in browser `localStorage` for offline resilience.
  - The workspace automatically syncs to `PUT /api/workspace/:workspaceId` (stored server-side in `.data/`) and can also be manually saved via the **Save** button in the top bar or exported to Markdown/JSON.

## 2. Live Internet Connection

- Toggle **Web** in the message composer to enable live **Google Search grounding** and **URL Context reading** via `@google/genai` on the server.
- Grounded answers display clickable verified **Web Sources** directly below the assistant response.
- Ensure `GEMINI_API_KEY` is set in your server environment (Settings > Secrets in AI Studio, or `.env` on self-hosted servers).

## 3. Website & Progressive Web App (PWA)

- `vite-plugin-pwa` generates the Web App Manifest (`manifest.webmanifest`) and Workbox service worker (`sw.js`) with PNG icons (`192x192`, `512x512`, `maskable`, and `apple-touch-icon.png`).
- Desktop and Android visitors can install the app directly via the **Install App** button in the top bar; iOS Safari users get a guided **Add to Home Screen** flow.

## 4. Packaging Native Android & iOS Mobile Apps (Capacitor)

`capacitor.config.json` is pre-configured (`appId: com.elisavoice.app`, `webDir: dist`). To generate native projects locally:

```bash
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
npm run build
npx cap add android
npx cap add ios
npx cap sync
npx cap open android   # Opens Android Studio
npx cap open ios       # Opens Xcode (macOS)
```

For mobile builds pointing to your hosted API backend, set `server.url` in `capacitor.config.json` to your deployed HTTPS server URL.
