const { app, BrowserWindow, Menu, shell, dialog, ipcMain, safeStorage, session } = require('electron');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const { pathToFileURL } = require('url');

let mainWindow = null;
let serverLoopbackOrigin = '';

const VAULT_KEYS = [
  'GEMINI_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'OLLAMA_BASE_URL',
  'SD_WEBUI_URL',
];

const URL_KEYS = new Set(['OLLAMA_BASE_URL', 'SD_WEBUI_URL']);

function isValidApiKey(val) {
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  return (
    trimmed.length > 16 &&
    trimmed !== 'MY_GEMINI_API_KEY' &&
    trimmed !== 'MY_OPENAI_API_KEY' &&
    trimmed !== 'MY_ANTHROPIC_API_KEY' &&
    trimmed !== 'YOUR_API_KEY' &&
    !trimmed.startsWith('PASTE_')
  );
}

function validateSafeLocalUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === '127.0.0.1' ||
        parsed.hostname === 'localhost' ||
        parsed.hostname === '::1')
    ) {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

function maskKeyPreview(val, keyName) {
  if (!val || typeof val !== 'string') return '';
  if (URL_KEYS.has(keyName)) return val;
  if (val.length <= 10) return '••••••••';
  return `${val.slice(0, 4)}••••${val.slice(-4)}`;
}

function getVaultFilePath() {
  return path.join(app.getPath('userData'), 'vault.bin');
}

function readDpapiVault() {
  const vaultPath = getVaultFilePath();
  if (!fs.existsSync(vaultPath)) return {};
  if (!safeStorage.isEncryptionAvailable()) {
    return {};
  }
  try {
    const encrypted = fs.readFileSync(vaultPath);
    if (!encrypted || encrypted.length === 0) return {};
    const decrypted = safeStorage.decryptString(encrypted);
    const parsed = JSON.parse(decrypted);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeDpapiVault(record) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error(
      'OS credential encryption (Windows DPAPI safeStorage) is unavailable. Refusing to store secrets in plaintext.'
    );
  }
  const vaultPath = getVaultFilePath();
  fs.mkdirSync(path.dirname(vaultPath), { recursive: true });
  const serialized = JSON.stringify(record);
  const encrypted = safeStorage.encryptString(serialized);
  const tmpPath = `${vaultPath}.tmp`;
  fs.writeFileSync(tmpPath, encrypted);
  fs.renameSync(tmpPath, vaultPath);
}

function applyDpapiVaultToEnv() {
  const vault = readDpapiVault();
  for (const key of VAULT_KEYS) {
    const v = typeof vault[key] === 'string' ? vault[key].trim() : '';
    if (!v) continue;
    if (URL_KEYS.has(key)) {
      const safe = validateSafeLocalUrl(v);
      if (safe) process.env[key] = safe;
    } else if (isValidApiKey(v)) {
      process.env[key] = v;
    }
  }
}

function buildVaultStatus() {
  const vault = readDpapiVault();
  const entries = {};
  for (const key of VAULT_KEYS) {
    const vaultVal = typeof vault[key] === 'string' ? vault[key].trim() : '';
    const envVal = typeof process.env[key] === 'string' ? process.env[key].trim() : '';
    if (vaultVal) {
      entries[key] = {
        configured: true,
        preview: maskKeyPreview(vaultVal, key),
        source: 'dpapi',
      };
    } else if (
      envVal &&
      (URL_KEYS.has(key) ? Boolean(validateSafeLocalUrl(envVal)) : isValidApiKey(envVal))
    ) {
      entries[key] = {
        configured: true,
        preview: maskKeyPreview(envVal, key),
        source: 'env',
      };
    } else {
      entries[key] = {
        configured: false,
        preview: '',
        source: 'none',
      };
    }
  }

  return {
    available: safeStorage.isEncryptionAvailable(),
    encryptionBackend:
      process.platform === 'win32' ? 'Windows DPAPI (safeStorage)' : 'OS SafeStorage',
    entries,
  };
}

function isTrustedIpcSender(event) {
  if (!serverLoopbackOrigin) return false;
  const senderUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || '';
  return typeof senderUrl === 'string' && senderUrl.startsWith(serverLoopbackOrigin);
}

function findFreePort(preferredPort) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => {
      const fallback = net.createServer();
      fallback.listen(0, '127.0.0.1', () => {
        const addr = fallback.address();
        const port = typeof addr === 'object' && addr ? addr.port : 3000;
        fallback.close(() => resolve(port));
      });
    });
    tester.once('listening', () => {
      tester.close(() => resolve(preferredPort));
    });
    tester.listen(preferredPort, '127.0.0.1');
  });
}

function loadEnvIfPresent(envFilePath) {
  if (!envFilePath || !fs.existsSync(envFilePath)) return [];
  const importedKeys = [];
  try {
    const raw = fs.readFileSync(envFilePath, 'utf-8').replace(/^\uFEFF/, '');
    const rawFallbackLines = [];

    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) {
        const cleanRaw = trimmed.replace(/^["']|["']$/g, '');
        if (!cleanRaw.includes(' ')) {
          rawFallbackLines.push(cleanRaw);
        }
        continue;
      }
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1).trim();
      }
      if (!key || !val) continue;
      if (URL_KEYS.has(key)) {
        const safe = validateSafeLocalUrl(val);
        if (safe && !process.env[key]) {
          process.env[key] = safe;
          importedKeys.push(key);
        }
      } else if (isValidApiKey(val) && !isValidApiKey(process.env[key])) {
        process.env[key] = val;
        importedKeys.push(key);
      } else if (key !== 'GEMINI_API_KEY' && !process.env[key]) {
        process.env[key] = val;
      }
    }

    if (!isValidApiKey(process.env.GEMINI_API_KEY) && rawFallbackLines.length === 1) {
      if (isValidApiKey(rawFallbackLines[0])) {
        process.env.GEMINI_API_KEY = rawFallbackLines[0];
        importedKeys.push('GEMINI_API_KEY');
      }
    }
    return importedKeys;
  } catch {
    return importedKeys;
  }
}

function discoverAndLoadEnv(userDataEnvPath) {
  const exeDir = path.dirname(process.execPath);
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR || '';
  const homeDir = app.getPath('home');
  const baseFolders = [
    app.getPath('desktop'),
    app.getPath('documents'),
    app.getPath('downloads'),
    path.join(homeDir, 'Desktop'),
    path.join(homeDir, 'Documents'),
    path.join(homeDir, 'Downloads'),
    path.join(homeDir, 'OneDrive', 'Desktop'),
    path.join(homeDir, 'OneDrive', 'Documents'),
  ];

  const expandedSubDirs = [];
  for (const folder of baseFolders) {
    try {
      if (!fs.existsSync(folder)) continue;
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        if (entry.isDirectory() && entry.name.toLowerCase().includes('elisa')) {
          expandedSubDirs.push(path.join(folder, entry.name));
        }
      }
    } catch {
      // Ignore unreadable folders
    }
  }

  const candidateDirs = Array.from(
    new Set(
      [
        path.dirname(userDataEnvPath),
        portableDir,
        exeDir,
        __dirname,
        path.join(__dirname, '..'),
        ...expandedSubDirs,
        ...baseFolders,
      ].filter(Boolean)
    )
  );

  const candidateNames = ['.env', '.env.txt', 'env.txt', 'env key.txt'];

  for (const dir of candidateDirs) {
    for (const fileName of candidateNames) {
      const candidate = path.join(dir, fileName);
      loadEnvIfPresent(candidate);
      if (!isValidApiKey(process.env.GEMINI_API_KEY) && isValidApiKey(process.env.API_KEY)) {
        process.env.GEMINI_API_KEY = process.env.API_KEY.trim();
      }
      if (isValidApiKey(process.env.GEMINI_API_KEY)) {
        return true;
      }
    }
  }
  return false;
}

function waitForHealth(port, attemptsLeft = 40) {
  return new Promise((resolve, reject) => {
    const tryOnce = (remaining) => {
      const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
        res.resume();
        if (res.statusCode === 200) {
          resolve();
        } else if (remaining > 0) {
          setTimeout(() => tryOnce(remaining - 1), 150);
        } else {
          reject(new Error(`Server responded with status ${res.statusCode}`));
        }
      });
      req.on('error', () => {
        if (remaining > 0) {
          setTimeout(() => tryOnce(remaining - 1), 150);
        } else {
          reject(new Error('Embedded ELISA-VOICE server did not start in time.'));
        }
      });
      req.end();
    };
    tryOnce(attemptsLeft);
  });
}

function guessMimeFromExt(ext) {
  switch (ext) {
    case 'pdf':
      return 'application/pdf';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'xls':
      return 'application/vnd.ms-excel';
    case 'csv':
      return 'text/csv';
    case 'json':
      return 'application/json';
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    default:
      return 'text/plain';
  }
}

async function importEnvFileInteractive() {
  if (!mainWindow) return { ok: false, canceled: true };
  const picked = await dialog.showOpenDialog(mainWindow, {
    title: 'Import .env or API Key File into Windows DPAPI Vault',
    properties: ['openFile'],
    filters: [
      { name: 'Environment / Text Files', extensions: ['env', 'txt'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (picked.canceled || !picked.filePaths[0]) {
    return { ok: false, canceled: true };
  }

  const imported = loadEnvIfPresent(picked.filePaths[0]);
  if (imported.length === 0) {
    return {
      ok: false,
      canceled: false,
      message: 'No valid GEMINI_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, or localhost URL found in that file.',
    };
  }

  if (safeStorage.isEncryptionAvailable()) {
    const vault = readDpapiVault();
    for (const key of imported) {
      if (process.env[key]) {
        vault[key] = process.env[key];
      }
    }
    writeDpapiVault(vault);
  }

  return {
    ok: true,
    canceled: false,
    importedKeys: imported,
    message: `Imported ${imported.join(', ')} securely into Windows DPAPI Vault.`,
  };
}

function registerDesktopIpcHandlers(userDataEnvPath) {
  ipcMain.handle('vault:getStatus', (event) => {
    if (!isTrustedIpcSender(event)) throw new Error('Untrusted IPC origin');
    return buildVaultStatus();
  });

  ipcMain.handle('vault:setKey', (event, payload) => {
    if (!isTrustedIpcSender(event)) throw new Error('Untrusted IPC origin');
    const provider = String(payload?.provider || '');
    const value = String(payload?.value || '').trim();
    if (!VAULT_KEYS.includes(provider)) {
      return { ok: false, error: 'Unsupported vault key name.' };
    }
    if (!safeStorage.isEncryptionAvailable()) {
      return {
        ok: false,
        error: 'Windows DPAPI safeStorage is unavailable on this system.',
      };
    }

    if (URL_KEYS.has(provider)) {
      const safe = validateSafeLocalUrl(value);
      if (!safe) {
        return {
          ok: false,
          error: 'Local endpoint URL must strictly target http://127.0.0.1 or http://localhost.',
        };
      }
      const vault = readDpapiVault();
      vault[provider] = safe;
      writeDpapiVault(vault);
      process.env[provider] = safe;
      return { ok: true, status: buildVaultStatus() };
    }

    if (!isValidApiKey(value)) {
      return { ok: false, error: 'Please enter a valid API key (minimum 17 characters).' };
    }

    const vault = readDpapiVault();
    vault[provider] = value;
    writeDpapiVault(vault);
    process.env[provider] = value;
    return { ok: true, status: buildVaultStatus() };
  });

  ipcMain.handle('vault:deleteKey', (event, provider) => {
    if (!isTrustedIpcSender(event)) throw new Error('Untrusted IPC origin');
    if (!VAULT_KEYS.includes(String(provider))) {
      return { ok: false, status: buildVaultStatus() };
    }
    const vault = readDpapiVault();
    delete vault[provider];
    writeDpapiVault(vault);
    delete process.env[provider];
    return { ok: true, status: buildVaultStatus() };
  });

  ipcMain.handle('vault:testProvider', async (event, provider) => {
    if (!isTrustedIpcSender(event)) throw new Error('Untrusted IPC origin');
    try {
      const res = await fetch(`${serverLoopbackOrigin}/api/providers/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: String(provider || '') }),
      });
      const data = await res.json();
      return {
        ok: Boolean(data?.ok),
        message: String(data?.message || data?.error || 'Verification complete.'),
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to reach local server.',
      };
    }
  });

  ipcMain.handle('files:pickDocuments', async (event) => {
    if (!isTrustedIpcSender(event)) throw new Error('Untrusted IPC origin');
    if (!mainWindow) return { canceled: true, files: [] };

    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Documents or Images (Parsed Locally)',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Documents & Images',
          extensions: [
            'pdf',
            'docx',
            'xlsx',
            'xls',
            'csv',
            'tsv',
            'txt',
            'md',
            'json',
            'png',
            'jpg',
            'jpeg',
            'webp',
          ],
        },
        { name: 'All Files', extensions: ['*'] },
      ],
    });

    if (picked.canceled || !Array.isArray(picked.filePaths) || picked.filePaths.length === 0) {
      return { canceled: true, files: [] };
    }

    const files = [];
    for (const filePath of picked.filePaths.slice(0, 5)) {
      try {
        const stat = fs.statSync(filePath);
        if (stat.size > 15 * 1024 * 1024) continue;
        const buf = fs.readFileSync(filePath);
        const name = path.basename(filePath);
        const ext = name.split('.').pop()?.toLowerCase() || '';
        files.push({
          name,
          size: stat.size,
          ext,
          mimeType: guessMimeFromExt(ext),
          base64: buf.toString('base64'),
        });
      } catch {
        // Skip unreadable file
      }
    }
    return { canceled: false, files };
  });

  ipcMain.handle('system:openVaultFolder', async (event) => {
    if (!isTrustedIpcSender(event)) throw new Error('Untrusted IPC origin');
    shell.showItemInFolder(fs.existsSync(getVaultFilePath()) ? getVaultFilePath() : userDataEnvPath);
    return { ok: true };
  });

  ipcMain.handle('system:importEnvFile', async (event) => {
    if (!isTrustedIpcSender(event)) throw new Error('Untrusted IPC origin');
    return importEnvFileInteractive();
  });
}

async function promptMissingEnvNative(userDataEnvPath) {
  if (!mainWindow || isValidApiKey(process.env.GEMINI_API_KEY)) return;

  const result = await dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: 'ELISA-VOICE 2.0 — Connect AI Provider',
    message: 'Welcome to ELISA-VOICE 2.0! No Gemini API key is saved in Windows DPAPI Vault yet.',
    detail:
      'You can open Settings -> API Keys & AI to save Gemini (Free Tier), OpenAI, Claude, or Local Ollama endpoints — or import an existing .env file now.',
    buttons: ['Import .env / Key File...', 'Open Settings Folder', 'Continue'],
    defaultId: 0,
    cancelId: 2,
  });

  if (result.response === 0) {
    const imported = await importEnvFileInteractive();
    if (imported.ok) {
      mainWindow.webContents.reload();
    } else if (!imported.canceled && imported.message) {
      dialog.showErrorBox('ELISA-VOICE 2.0', imported.message);
    }
  } else if (result.response === 1) {
    shell.showItemInFolder(userDataEnvPath);
  }
}

async function startEmbeddedServer() {
  const userDataDir = app.getPath('userData');
  const userDataEnvPath = path.join(userDataDir, '.env');

  if (!fs.existsSync(userDataEnvPath)) {
    const exampleEnv = fs.existsSync(path.join(__dirname, '.env.example'))
      ? path.join(__dirname, '.env.example')
      : path.join(__dirname, '..', '.env.example');
    if (fs.existsSync(exampleEnv)) {
      try {
        fs.mkdirSync(userDataDir, { recursive: true });
        fs.copyFileSync(exampleEnv, userDataEnvPath);
      } catch {
        // Ignore copy failure
      }
    }
  }

  // 1. Load DPAPI-encrypted vault secrets first (highest priority, in-memory only)
  applyDpapiVaultToEnv();
  // 2. Discover fallback .env files if keys are not already populated
  discoverAndLoadEnv(userDataEnvPath);

  const distDir = fs.existsSync(path.join(__dirname, 'dist', 'index.html'))
    ? path.join(__dirname, 'dist')
    : path.join(__dirname, '..', 'dist');

  const serverEntry = fs.existsSync(path.join(__dirname, 'dist-server', 'server.mjs'))
    ? path.join(__dirname, 'dist-server', 'server.mjs')
    : path.join(__dirname, '..', 'dist-server', 'server.mjs');

  if (!fs.existsSync(distDir) || !fs.existsSync(serverEntry)) {
    throw new Error(
      'Built software files (dist/ or dist-server/server.mjs) are missing. Run npm run build and npm run build:server first.'
    );
  }

  const port = await findFreePort(3210);
  process.env.NODE_ENV = 'production';
  process.env.PORT = String(port);
  process.env.ELISA_HOST = '127.0.0.1';
  process.env.ELISA_DESKTOP_APP = '1';
  process.env.ELISA_DIST_DIR = distDir;
  process.env.ELISA_DATA_DIR = path.join(userDataDir, 'data');
  process.env.ELISA_ENV_PATH = userDataEnvPath;

  serverLoopbackOrigin = `http://127.0.0.1:${port}`;
  await import(pathToFileURL(serverEntry).href);
  await waitForHealth(port);
  return { url: serverLoopbackOrigin, userDataEnvPath };
}

function createWindow(targetUrl, userDataEnvPath) {
  const iconPng = fs.existsSync(path.join(__dirname, 'public', 'pwa-512x512.png'))
    ? path.join(__dirname, 'public', 'pwa-512x512.png')
    : path.join(__dirname, '..', 'public', 'pwa-512x512.png');

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 380,
    minHeight: 600,
    title: 'ELISA-VOICE 2.0',
    backgroundColor: '#0B1120',
    icon: fs.existsSync(iconPng) ? iconPng : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const menuTemplate = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Import .env / Key File to DPAPI Vault...',
          click: () => void importEnvFileInteractive(),
        },
        {
          label: 'Open Vault & Configuration Folder',
          click: () => shell.showItemInFolder(userDataEnvPath),
        },
        {
          label: 'Reload Vault & Refresh',
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            applyDpapiVaultToEnv();
            discoverAndLoadEnv(userDataEnvPath);
            mainWindow?.webContents.reload();
          },
        },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'togglefullscreen' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(targetUrl)) {
      event.preventDefault();
      if (url.startsWith('https://') || url.startsWith('http://')) {
        void shell.openExternal(url);
      }
    }
  });

  mainWindow.webContents.once('did-finish-load', () => {
    if (!isValidApiKey(process.env.GEMINI_API_KEY) && !process.env.OLLAMA_BASE_URL) {
      setTimeout(() => {
        void promptMissingEnvNative(userDataEnvPath);
      }, 650);
    }
  });

  void mainWindow.loadURL(targetUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const { url, userDataEnvPath } = await startEmbeddedServer();
      session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
        if (
          (permission === 'media' || permission === 'audioCapture') &&
          requestingOrigin &&
          requestingOrigin.startsWith(url)
        ) {
          return true;
        }
        return false;
      });
      session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
        const origin = details?.requestingUrl || '';
        const isTrusted = origin.startsWith(url);
        const isAudio =
          permission === 'media' ||
          permission === 'audioCapture' ||
          (Array.isArray(details?.mediaTypes) &&
            details.mediaTypes.length === 1 &&
            details.mediaTypes[0] === 'audio');
        callback(Boolean(isTrusted && isAudio));
      });
      registerDesktopIpcHandlers(userDataEnvPath);
      createWindow(url, userDataEnvPath);
    } catch (err) {
      dialog.showErrorBox(
        'ELISA-VOICE 2.0 Startup Error',
        err instanceof Error ? err.message : String(err)
      );
      app.quit();
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
