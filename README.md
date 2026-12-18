# ELISA-VOICE 2.0

**Tagline:** One Platform. Unlimited Intelligence.

## 1. Windows Desktop Software (`ELISA-VOICE 2.0.0`)

ELISA-VOICE 2.0 packages the React 19 UI, local Express runtime (`dist-server/server.mjs`), and Windows Electron desktop shell (`desktop/`) into a standalone Windows 10/11 installer and portable executable:

- **Build Windows `.exe` Installer Locally on Windows 10/11:**
  Double-click **`BUILD-WINDOWS-SOFTWARE.bat`** (requires **Node.js 22+**). It installs dependencies, compiles the frontend and server bundles, and outputs:
  - `release\ELISA-VOICE-2.0.0-Setup.exe` (NSIS installer with Start Menu & Desktop shortcuts and clean Uninstall)
  - `release\ELISA-VOICE-2.0.0-Portable.exe` (single-file portable Windows executable)

- **Automated GitHub Cloud Build:**
  Push this repository to GitHub or trigger `.github/workflows/build-native-apps.yml` (`build-windows-software`) to compile `ELISA-VOICE-Windows-Software` on `windows-latest`.

- **Windows SmartScreen Notice (Unsigned Open-Source Build):**
  Because `ELISA-VOICE-2.0.0-Setup.exe` is built locally without an EV Code Signing certificate, Windows Defender SmartScreen may display *"Windows protected your PC"* on first launch. Click **More info** -> **Run anyway** after verifying you built or downloaded the installer from your trusted repository.

## 2. Opening Directly from This Folder (Windows)

Double-click **`START-WEBSITE.bat`** to install dependencies, build `dist/`, start the local server, and launch **ELISA-VOICE** in a standalone desktop window.

*(Note: Double-clicking `index.html` directly over `file://` will not run the local Node.js backend routes; use `ELISA-VOICE-2.0.0-Setup.exe`, `ELISA-VOICE-2.0.0-Portable.exe`, or `START-WEBSITE.bat`.)*

## 3. What's New in ELISA-VOICE 2.0 (Windows)

- **Multi-Provider AI & Windows DPAPI Key Vault (`Settings -> API Keys & AI`):**
  - Supports **Google Gemini** (Free Tier via `GEMINI_API_KEY`), **OpenAI GPT** (`OPENAI_API_KEY` — requires your own paid OpenAI API key/billing), **Anthropic Claude** (`ANTHROPIC_API_KEY` — requires your own paid Anthropic API key/billing), and **Local Ollama** (100% free & offline when running Ollama locally on `http://127.0.0.1:11434`).
  - API keys saved inside the Windows Desktop app are encrypted using **Windows DPAPI (`safeStorage`)** in `%APPDATA%\elisa-voice-desktop\vault.bin` and injected exclusively into the local loopback backend—never exposed to `localStorage`, browser DevTools, or cloud sync.
  - Built-in **Test Connection** checks each provider live before saving or routing.

- **Local Document Intelligence (`PDF`, `Word .docx`, `Excel .xlsx / .xls`, `CSV`, `TXT`, Code):**
  - Documents are parsed **locally** inside the app before you choose to send extracted text to a cloud model.
  - Excel workbooks extract sheet names, evaluated cell values, and `=FORMULAS` into Markdown tables.
  - Built-in **Cloud Privacy Consent** checkbox prevents sending local document contents to cloud AI providers unless explicitly approved (Local Ollama stays completely offline).
  - *Known Limitation:* Scanned image-only PDFs without an embedded text layer or password-protected encrypted PDFs will display a clear warning instead of guessing text.

- **Voice Conversation Loop & OS Voice Picker (`Voice & Avatar`):**
  - Continuous **Live Talk** mode (`Listening... -> Processing AI... -> Speaking (Mic Paused) -> Listening...`) with echo guard, **Interrupt (barge-in)** button, and **Mute / Unmute**.
  - Hindi / English auto-detection and Windows installed Speech Voice selector (`Settings -> Voice & Avatar`). *(Tip: Install Microsoft Hindi & English speech voices under Windows Settings -> Time & Language -> Speech for natural offline/OS TTS playback.)*

- **Image Studio 2.0 (`Images` & `Library`):**
  - Download generated visuals in both **PNG** and **JPG** formats, browse prompt history chips, and optionally connect **Local Stable Diffusion WebUI** (`--api` at `http://127.0.0.1:7860`) or **OpenAI Images**.

- **Persistent Memory, Profile Password Lock & Optional Cloud Sync:**
  - Explicit confirmation banner before saving facts to long-term memory, automatic secret/API-key stripping before persistence, and full CRUD management in `Settings -> Memory`.
  - Optional **Windows Profile Password Lock** (`scrypt` salted hash) and **Google Sign-In Firebase Cloud Sync** (Spark free tier compatible; strictly excludes DPAPI API keys).

## 4. Environment Configuration (`.env`)

Copy `.env.example` to `.env` if you prefer environment variables over the encrypted DPAPI Vault:
```env
GEMINI_API_KEY="your_gemini_key_here"
# Optional providers:
# OPENAI_API_KEY="sk-..."
# ANTHROPIC_API_KEY="sk-ant-..."
# OLLAMA_BASE_URL="http://127.0.0.1:11434"
# SD_WEBUI_URL="http://127.0.0.1:7860"
```
When running the installed Windows software, `.env` can also live in `%APPDATA%\elisa-voice-desktop\.env`, or you can manage keys directly inside **Settings -> API Keys & AI**.
