import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const ANDROID_DIR = path.join(ROOT, 'android');
const ANDROID_RES = path.join(ANDROID_DIR, 'app', 'src', 'main', 'res');
const MANIFEST_PATH = path.join(ANDROID_DIR, 'app', 'src', 'main', 'AndroidManifest.xml');

const REQUIRED_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS',
];

if (fs.existsSync(MANIFEST_PATH)) {
  let manifest = fs.readFileSync(MANIFEST_PATH, 'utf8');
  for (const perm of REQUIRED_PERMISSIONS) {
    if (!manifest.includes(perm)) {
      manifest = manifest.replace(
        '<application',
        `    <uses-permission android:name="${perm}" />\n\n    <application`
      );
    }
  }
  fs.writeFileSync(MANIFEST_PATH, manifest, 'utf8');
  console.log('Updated AndroidManifest.xml with Internet & Microphone permissions.');
}

// Auto-configure android/local.properties if ANDROID_HOME / ANDROID_SDK_ROOT is detected
const detectedSdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (fs.existsSync(ANDROID_DIR) && detectedSdk && fs.existsSync(detectedSdk)) {
  const normalizedSdk = detectedSdk.replace(/\\/g, '/');
  const localPropsPath = path.join(ANDROID_DIR, 'local.properties');
  fs.writeFileSync(localPropsPath, `sdk.dir=${normalizedSdk}\n`, 'utf8');
  console.log(`Configured android/local.properties -> ${normalizedSdk}`);
}

const iconLarge = path.join(ROOT, 'public', 'pwa-512x512.png');
const iconSmall = path.join(ROOT, 'public', 'pwa-192x192.png');

if (fs.existsSync(ANDROID_RES) && fs.existsSync(iconLarge)) {
  const buckets = ['mipmap-mdpi', 'mipmap-hdpi', 'mipmap-xhdpi', 'mipmap-xxhdpi', 'mipmap-xxxhdpi'];
  for (const bucket of buckets) {
    const dir = path.join(ANDROID_RES, bucket);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const sourceIcon = bucket === 'mipmap-mdpi' && fs.existsSync(iconSmall) ? iconSmall : iconLarge;
    fs.copyFileSync(sourceIcon, path.join(dir, 'ic_launcher.png'));
    fs.copyFileSync(sourceIcon, path.join(dir, 'ic_launcher_round.png'));
    fs.copyFileSync(sourceIcon, path.join(dir, 'ic_launcher_foreground.png'));
  }
  console.log('Copied ELISA-VOICE launcher icons into Android mipmap folders.');
}

const iconBgPath = path.join(ANDROID_RES, 'values', 'ic_launcher_background.xml');
if (fs.existsSync(iconBgPath)) {
  fs.writeFileSync(
    iconBgPath,
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0B1120</color>\n</resources>\n',
    'utf8'
  );
  console.log('Set Android adaptive launcher icon background to #0B1120.');
}
