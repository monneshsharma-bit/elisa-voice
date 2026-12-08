# ELISA-VOICE

**Tagline:** One Platform. Unlimited Intelligence.

## Opening the Website

- **Live Hosted Website (No Setup Required):**  
  Open `https://ais-pre-bv6os7lbuby3pfjjbnr5rg-452689178807.asia-northeast1.run.app` in Chrome, Edge, or Safari.
  - On **Windows (Chrome/Edge)** or **Android (Chrome)**: Click **Install App** in the top bar to install it as a standalone desktop or mobile app.
  - On **iPhone/iPad (Safari)**: Tap **Share → Add to Home Screen**.

- **Why double-clicking `index.html` alone does not run the React app:**  
  `index.html` is a Vite + TypeScript source entry point (`/src/main.tsx`) and requires a Node.js server (`server.ts`) for live AI streaming and internet search. Opening `index.html` directly now displays a quick launch card with a button to open the live website.

## Running Locally from This Folder (Windows / macOS / Linux)

1. Install **Node.js 22+** (`https://nodejs.org/`).
2. Add your Gemini API key in a `.env` file (copied from `.env.example`):
   ```env
   GEMINI_API_KEY="your_api_key_here"
   ```
3. On **Windows**, double-click `START-WEBSITE.bat` — or run in terminal:
   ```bash
   npm install
   npm run dev
   ```
4. Open `http://localhost:3000` in your browser.

## Building Production Website & Android APK

- **Production Website:** `npm run build && npm start`
- **Android APK:** Push to GitHub to trigger `.github/workflows/build-native-apps.yml` (or see `docs/DEPLOYMENT.md`).
