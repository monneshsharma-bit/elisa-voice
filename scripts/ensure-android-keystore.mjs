import crypto from 'crypto';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const ANDROID_DIR = path.join(ROOT, 'android');
const KEYSTORE_PROPS = path.join(ANDROID_DIR, 'keystore.properties');

const toolsRoot =
  process.env.TOOLS_ROOT ||
  (process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'elisa-android-tools')
    : path.join(ANDROID_DIR, '.signing'));

const keystorePath = process.env.KEYSTORE_PATH || path.join(toolsRoot, 'elisa-release.jks');
const javaHome = process.env.JAVA_HOME || '';
const keytoolExe = javaHome
  ? path.join(javaHome, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool')
  : process.platform === 'win32'
    ? 'keytool.exe'
    : 'keytool';

function ensureKeystore() {
  if (!fs.existsSync(ANDROID_DIR)) {
    console.log('Android directory not found; skipping keystore setup.');
    process.exit(1);
  }

  if (fs.existsSync(KEYSTORE_PROPS)) {
    const propsText = fs.readFileSync(KEYSTORE_PROPS, 'utf8');
    const match = propsText.match(/^storeFile=(.+)$/m);
    const existingStore = match ? match[1].trim() : '';
    if (existingStore && fs.existsSync(existingStore)) {
      console.log(`Using existing Android release keystore -> ${existingStore}`);
      return;
    }
  }

  if (!fs.existsSync(keytoolExe)) {
    console.error(`keytool not found at "${keytoolExe}". Falling back to debug signing.`);
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(keystorePath), { recursive: true });
  const password = crypto.randomBytes(18).toString('hex').slice(0, 24);

  if (!fs.existsSync(keystorePath)) {
    execFileSync(
      keytoolExe,
      [
        '-genkeypair',
        '-keystore',
        keystorePath,
        '-storetype',
        'PKCS12',
        '-keyalg',
        'RSA',
        '-keysize',
        '2048',
        '-validity',
        '10000',
        '-alias',
        'elisa-release',
        '-storepass',
        password,
        '-keypass',
        password,
        '-dname',
        'CN=ELISA-VOICE, O=ELISA-VOICE, L=India, C=IN',
      ],
      { stdio: 'pipe' }
    );
  }

  const normalizedPath = keystorePath.replace(/\\/g, '/');
  const propsContent = [
    `storeFile=${normalizedPath}`,
    `storePassword=${password}`,
    'keyAlias=elisa-release',
    `keyPassword=${password}`,
  ].join('\n');

  fs.writeFileSync(KEYSTORE_PROPS, `${propsContent}\n`, 'utf8');
  console.log(`Configured release signing keystore -> ${normalizedPath}`);
}

try {
  ensureKeystore();
} catch (err) {
  console.error(
    'Could not initialize release keystore:',
    err instanceof Error ? err.message : String(err)
  );
  process.exit(1);
}
