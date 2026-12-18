export type SongMood = 'romantic' | 'upbeat' | 'lullaby' | 'folk';
export type SongEra = 'old' | 'new' | 'world' | 'special';

export interface ElisaSong {
  id: string;
  title: string;
  era: SongEra;
  mood: SongMood;
  lang: string;
  keywords: string[];
  notes: number[];
  stepMs: number;
  lines: string[];
}

export type ElisaVoiceCommand =
  | { type: 'shush' }
  | { type: 'stop_song' }
  | { type: 'resume' }
  | { type: 'sing'; songQuery: string }
  | { type: 'none' };

// Evergreen Sadabahar Bollywood Classics, New Hits & World Hits (sung continuously with multi-instrument orchestra)
export const BUILT_IN_SONGS: ElisaSong[] = [
  // ===== EVERGREEN SADABAHAR BOLLYWOOD CLASSICS (YouTube Evergreen Hits style) =====
  {
    id: 'lag-ja-gale',
    title: 'Lag Ja Gale (Sadabahar Classic)',
    era: 'old',
    mood: 'romantic',
    lang: 'hi-IN',
    keywords: ['lag ja gale', 'gale', 'lata', 'woh kaun thi', 'sadabahar', 'evergreen'],
    notes: [261.63, 293.66, 329.63, 392.0, 349.23, 329.63, 293.66, 261.63],
    stepMs: 470,
    lines: [
      'Lag ja gale ki phir yeh haseen raat ho na ho,',
      'Shayad phir is janam mein mulaqat ho na ho,',
      'Humko mili hain aaj yeh ghadiyan naseeb se,',
      'Jee bhar ke dekh lijiye humko kareeb se.',
    ],
  },
  {
    id: 'ajeeb-dastan',
    title: 'Ajeeb Dastan Hai Yeh (Sadabahar Classic)',
    era: 'old',
    mood: 'romantic',
    lang: 'hi-IN',
    keywords: ['ajeeb dastan', 'dastan', 'kahan shuru', 'dil apna'],
    notes: [293.66, 329.63, 369.99, 440.0, 392.0, 369.99, 329.63, 293.66],
    stepMs: 430,
    lines: [
      'Ajeeb dastan hai yeh, kahan shuru kahan khatam,',
      'Yeh manzilein hain kaun si, na woh samajh sake na hum,',
      'Mubaarakein tumhe ki tum kisi ke noor ho gaye,',
      'Kisi ke itne paas ho ki sabse door ho gaye.',
    ],
  },
  {
    id: 'tere-bina-zindagi',
    title: 'Tere Bina Zindagi Se (Sadabahar Classic)',
    era: 'old',
    mood: 'romantic',
    lang: 'hi-IN',
    keywords: ['tere bina zindagi', 'shikwa', 'aandhi', 'gulzar'],
    notes: [261.63, 329.63, 392.0, 440.0, 392.0, 349.23, 329.63, 293.66],
    stepMs: 460,
    lines: [
      'Tere bina zindagi se koi shikwa to nahi, shikwa nahi,',
      'Tere bina zindagi bhi lekin zindagi to nahi,',
      'Kaash aisa ho tere kadmon se chun ke manzilein chalein,',
      'Aur kahin door kahin, tum gar saath ho.',
    ],
  },
  {
    id: 'mere-sapno-ki-rani',
    title: 'Mere Sapno Ki Rani (Kishore Classic)',
    era: 'old',
    mood: 'upbeat',
    lang: 'hi-IN',
    keywords: ['mere sapno', 'sapno ki rani', 'kishore', 'aradhana', 'kab aayegi'],
    notes: [293.66, 329.63, 369.99, 440.0, 392.0, 369.99, 329.63, 293.66],
    stepMs: 370,
    lines: [
      'Mere sapno ki rani kab aayegi tu,',
      'Aayi rut mastaani kab aayegi tu,',
      'Beeti jaaye zindagani kab aayegi tu,',
      'Chali aa, haan tu chali aa!',
    ],
  },
  {
    id: 'chura-liya',
    title: 'Chura Liya Hai Tumne (Sadabahar Classic)',
    era: 'old',
    mood: 'romantic',
    lang: 'hi-IN',
    keywords: ['chura liya', 'asha', 'yaadon ki baaraat', 'dil ko', 'retro'],
    notes: [329.63, 349.23, 392.0, 440.0, 392.0, 349.23, 329.63, 293.66],
    stepMs: 420,
    lines: [
      'Chura liya hai tumne jo dil ko, nazar nahi churaana sanam,',
      'Badal ke meri tum zindagani, kahin badal na jaana sanam,',
      'Le liya dil, haaye mera dil, haaye dil lekar mujhko na behlaana,',
      'Chura liya hai tumne jo dil ko, nazar nahi churaana sanam.',
    ],
  },
  {
    id: 'kabhi-kabhie',
    title: 'Kabhi Kabhie Mere Dil Mein (Classic)',
    era: 'old',
    mood: 'lullaby',
    lang: 'hi-IN',
    keywords: ['kabhi kabhie', 'kabhi kabhi', 'mukesh', 'khayyam', 'amitabh'],
    notes: [246.94, 293.66, 329.63, 392.0, 369.99, 329.63, 293.66, 246.94],
    stepMs: 500,
    lines: [
      'Kabhi kabhie mere dil mein khayal aata hai,',
      'Ki jaise tujhko banaya gaya hai mere liye,',
      'Tu ab se pehle sitaron mein bas rahi thi kahin,',
      'Tujhe zameen pe bulaya gaya hai mere liye.',
    ],
  },
  {
    id: 'ek-pyar-ka-nagma',
    title: 'Ek Pyar Ka Nagma Hai (Evergreen)',
    era: 'old',
    mood: 'romantic',
    lang: 'hi-IN',
    keywords: ['ek pyar ka nagma', 'nagma', 'maujon ki rawani', 'zindagi aur kuch'],
    notes: [261.63, 293.66, 329.63, 392.0, 349.23, 329.63, 293.66, 261.63],
    stepMs: 460,
    lines: [
      'Ek pyar ka nagma hai, maujon ki rawani hai,',
      'Zindagi aur kuch bhi nahi, teri meri kahani hai,',
      'Kuch paakar khona hai, kuch khokar paana hai,',
      'Jeevan ka matlab to aana aur jaana hai.',
    ],
  },
  {
    id: 'tujhe-dekha-to',
    title: 'Tujhe Dekha To Yeh Jaana Sanam (90s Hit)',
    era: 'old',
    mood: 'romantic',
    lang: 'hi-IN',
    keywords: ['tujhe dekha', 'ddlj', 'sanam', 'pyar deewana'],
    notes: [293.66, 349.23, 392.0, 440.0, 493.88, 440.0, 392.0, 349.23],
    stepMs: 440,
    lines: [
      'Tujhe dekha to yeh jaana sanam, pyaar hota hai deewana sanam,',
      'Ab yahan se kahan jaayein hum, teri baahon mein mar jaayein hum,',
      'Aankhein meri sapne tere, dil mera yaadein teri,',
      'Tujhe dekha to yeh jaana sanam!',
    ],
  },

  // ===== NEW BOLLYWOOD FILMI HITS =====
  {
    id: 'tum-hi-ho',
    title: 'Tum Hi Ho (New Filmi Hit)',
    era: 'new',
    mood: 'romantic',
    lang: 'hi-IN',
    keywords: ['tum hi ho', 'aashiqui', 'arijit', 'pyar', 'love', 'dil', 'ishq'],
    notes: [293.66, 349.23, 392.0, 440.0, 392.0, 349.23, 329.63, 293.66],
    stepMs: 470,
    lines: [
      'Hum tere bin ab reh nahi sakte, tere bina kya wajood mera,',
      'Tujhse juda agar ho jayenge, toh khud se hi ho jayenge juda,',
      'Kyunki tum hi ho, ab tum hi ho, zindagi ab tum hi ho,',
      'Chain bhi, mera dard bhi, meri aashiqui ab tum hi ho.',
    ],
  },
  {
    id: 'kesariya',
    title: 'Kesariya Tera Ishq Hai Piya (New Hit)',
    era: 'new',
    mood: 'upbeat',
    lang: 'hi-IN',
    keywords: ['kesariya', 'brahmastra', 'ishq hai piya', 'rang jaaun'],
    notes: [329.63, 392.0, 440.0, 493.88, 440.0, 392.0, 349.23, 329.63],
    stepMs: 380,
    lines: [
      'Mujhko itna bataye koi, kaise tujhse dil na lagaye koi,',
      'Rabba ne tujhko banane mein kar di hain husn ki khaali tijoriyan,',
      'Kesariya tera ishq hai piya, rang jaaun jo main haath lagaaun,',
      'Din beete saara teri fikr mein, rain saari teri khair manaun!',
    ],
  },
  {
    id: 'raataan-lambiyan',
    title: 'Raataan Lambiyan (New Filmi Hit)',
    era: 'new',
    mood: 'upbeat',
    lang: 'hi-IN',
    keywords: ['raataan', 'lambiyan', 'shershaah', 'jubin', 'asees'],
    notes: [293.66, 329.63, 392.0, 440.0, 392.0, 349.23, 329.63, 293.66],
    stepMs: 400,
    lines: [
      'Teri meri gallan hogi mashhoor, kar na kabhi tu mujhe nazron se door,',
      'Kithe chaliye tu, kithe chaliye tu, kithe chaliye!',
      'Kaatun kaise raataan o saanwre, jiya nahi jaata sun baanwre,',
      'Ke raataan lambiyan lambiyan re, kate tere sangeyan sangeyan re!',
    ],
  },
  {
    id: 'apna-bana-le',
    title: 'Apna Bana Le Piya (New Filmi Hit)',
    era: 'new',
    mood: 'romantic',
    lang: 'hi-IN',
    keywords: ['apna bana le', 'piya', 'bhediya', 'tu mera koi na hoke'],
    notes: [261.63, 293.66, 349.23, 392.0, 349.23, 329.63, 293.66, 261.63],
    stepMs: 450,
    lines: [
      'Tu mera koi na hoke bhi kuch laage,',
      'Kiya re jo bhi tune kaise kiya re,',
      'Apna bana le piya, apna bana le piya,',
      'Dil ke nagar mein shehar tu basa le piya.',
    ],
  },
  {
    id: 'chaleya',
    title: 'Chaleya Teri Ore (New Upbeat Hit)',
    era: 'new',
    mood: 'upbeat',
    lang: 'hi-IN',
    keywords: ['chaleya', 'jawan', 'teri ore', 'ishq mein dil'],
    notes: [329.63, 369.99, 440.0, 493.88, 440.0, 392.0, 369.99, 329.63],
    stepMs: 360,
    lines: [
      'Ishq mein dil bana hai, ishq mein dil fana hai,',
      'Mita de ya bana de, maine tujhko chuna hai,',
      'Tere bina kya jeena, chaleya teri ore,',
      'Tera chala chaleya, dil hua tera chora!',
    ],
  },

  // ===== WORLD HITS =====
  {
    id: 'shape-of-you',
    title: 'Shape of You (Global Pop Hit)',
    era: 'world',
    mood: 'upbeat',
    lang: 'en-US',
    keywords: ['shape of you', 'ed sheeran', 'english song', 'pop song', 'world song'],
    notes: [277.18, 329.63, 369.99, 329.63, 277.18, 329.63, 369.99, 246.94],
    stepMs: 350,
    lines: [
      'The club is not the best place to find a lover, so the bar is where I go,',
      'Come on now, follow my lead, I may be crazy, do not mind me,',
      'Girl you know I want your love, your love was handmade for somebody like me,',
      'I am in love with the shape of you, pushing and pulling like a magnet do!',
    ],
  },
  {
    id: 'despacito',
    title: 'Despacito (Latin Global Hit)',
    era: 'world',
    mood: 'upbeat',
    lang: 'es-ES',
    keywords: ['despacito', 'spanish', 'latin', 'luis fonsi'],
    notes: [246.94, 369.99, 329.63, 293.66, 277.18, 293.66, 329.63, 246.94],
    stepMs: 360,
    lines: [
      'Si sabes que ya llevo un rato mirandote, tengo que bailar contigo hoy,',
      'Despacito, quiero respirar tu cuello despacito,',
      'Deja que te diga cosas al oido, para que te acuerdes si no estas conmigo,',
      'Pasito a pasito, suave suavecito, nos vamos pegando poquito a poquito!',
    ],
  },
  {
    id: 'kalinka',
    title: 'Kalinka Malinka (Russian Folk)',
    era: 'world',
    mood: 'folk',
    lang: 'ru-RU',
    keywords: ['kalinka', 'malinka', 'russian', 'russia', 'roosi'],
    notes: [329.63, 293.66, 261.63, 293.66, 329.63, 293.66, 261.63, 246.94],
    stepMs: 370,
    lines: [
      'Kalinka, kalinka, kalinka moya,',
      'V sadu yagoda malinka, malinka moya!',
      'Akh, pod sosnoyu, pod zelyonoyu,',
      'Spat polozhite vy menya, kalinka moya!',
    ],
  },
  {
    id: 'happy-birthday',
    title: 'Happy Birthday Celebration',
    era: 'special',
    mood: 'upbeat',
    lang: 'hi-IN',
    keywords: ['birthday', 'janamdin', 'janmdin', 'wish', 'party'],
    notes: [261.63, 261.63, 293.66, 261.63, 349.23, 329.63, 261.63, 392.0],
    stepMs: 390,
    lines: [
      'Baar baar din yeh aaye, baar baar dil yeh gaaye,',
      'Tum jiyo hazaaron saal, yeh meri hai aarzoo,',
      'Happy Birthday to you, Happy Birthday to you!',
      'Khushiyon se bhara rahe har ek din aapka!',
    ],
  },
];

// Idle / Free-time pool: Evergreen Sadabahar + New Bollywood Filmi Songs
const FILMI_SONGS = BUILT_IN_SONGS.filter((s) => s.era === 'old' || s.era === 'new');
const OLD_FILMI_SONGS = BUILT_IN_SONGS.filter((s) => s.era === 'old');
const NEW_FILMI_SONGS = BUILT_IN_SONGS.filter((s) => s.era === 'new');
const WORLD_SONGS = BUILT_IN_SONGS.filter((s) => s.era === 'world');

const MOOD_SCALES: Record<SongMood, { notes: number[]; stepMs: number }> = {
  romantic: {
    notes: [261.63, 329.63, 392.0, 349.23, 329.63, 293.66, 261.63, 246.94],
    stepMs: 450,
  },
  upbeat: {
    notes: [329.63, 392.0, 440.0, 523.25, 440.0, 392.0, 329.63, 293.66],
    stepMs: 360,
  },
  lullaby: {
    notes: [261.63, 293.66, 329.63, 392.0, 329.63, 293.66, 261.63, 220.0],
    stepMs: 500,
  },
  folk: {
    notes: [293.66, 329.63, 349.23, 440.0, 392.0, 349.23, 329.63, 293.66],
    stepMs: 380,
  },
};

export function getMoodMelody(mood: SongMood): { notes: number[]; stepMs: number } {
  return MOOD_SCALES[mood] ?? MOOD_SCALES.romantic;
}

function pickRandom(pool: ElisaSong[], excludeId?: string): ElisaSong {
  const filtered = pool.filter((s) => s.id !== excludeId);
  const target = filtered.length > 0 ? filtered : pool;
  return target[Math.floor(Math.random() * target.length)];
}

export function findBuiltInSong(query: string, excludeId?: string): ElisaSong | null {
  const lower = query.toLowerCase().trim();
  if (!lower) return null;

  // Direct title or keyword match first
  for (const song of BUILT_IN_SONGS) {
    if (song.title.toLowerCase().includes(lower)) return song;
    if (song.keywords.some((kw) => lower.includes(kw))) {
      return song;
    }
  }

  // Category / Era requests
  if (
    /^(?:old|old song|purana|purane|classic|retro|sadabahar|evergreen|70s|80s|90s)$/.test(lower)
  ) {
    return pickRandom(OLD_FILMI_SONGS, excludeId);
  }
  if (/^(?:new|new song|naya|naye|latest|modern|trending|hit)$/.test(lower)) {
    return pickRandom(NEW_FILMI_SONGS, excludeId);
  }
  if (/^(?:world|world song|english song|pop|global)$/.test(lower)) {
    return pickRandom(WORLD_SONGS, excludeId);
  }
  if (/^(?:filmi|bollywood|hindi|sweet melody song|song|gana|gaana)$/.test(lower)) {
    return pickRandom(FILMI_SONGS, excludeId);
  }

  return null;
}

export function getRandomIdleSong(excludeId?: string): ElisaSong {
  const prev = BUILT_IN_SONGS.find((s) => s.id === excludeId);
  const preferredPool =
    prev?.era === 'old' ? NEW_FILMI_SONGS : prev?.era === 'new' ? OLD_FILMI_SONGS : FILMI_SONGS;
  return pickRandom(preferredPool, excludeId);
}

export function parseElisaVoiceCommand(rawText: string): ElisaVoiceCommand {
  const clean = rawText
    .toLowerCase()
    .replace(/[.!?,;:'"()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) return { type: 'none' };

  const hasNameAlias = /\b(?:elisa|alisa|eliza|alisha|elisha|alyssa|lisa)\b/.test(clean);

  // Stop / Shush / Silent commands:
  // "stop elisa", "elisa stop", "alisa chup ho jao", "chup ho jao", "shant ho jao", "gaana band kar"
  if (
    /\b(?:stop\s*elisa|stop\s*alisa|elisa\s*stop|alisa\s*stop|chup\s*ho\s*jao|chup\s*ho\s*ja|chup\s*raho|chup\s*kar|shant\s*ho\s*jao|shant\s*ho\s*ja|khamosh|shut\s*up|be\s*quiet|stay\s*quiet|go\s*silent)\b/.test(
      clean
    ) ||
    ((hasNameAlias || clean.length <= 16) && /\b(?:chup|shant|quiet|mute|silent)\b/.test(clean))
  ) {
    return { type: 'shush' };
  }

  if (
    /\b(?:stop\s*singing|stop\s*song|stop\s*music|gaana\s*band|gana\s*band|song\s*band|band\s*karo|band\s*kar|bas\s*karo)\b/.test(
      clean
    ) ||
    (hasNameAlias && /\b(?:stop|band|ruko|pause)\b/.test(clean)) ||
    clean === 'stop' ||
    clean === 'ruko'
  ) {
    return { type: 'shush' };
  }

  // Resume / wake commands
  if (
    /\b(?:elisa\s*bolo|alisa\s*bolo|elisa\s*start|alisa\s*start|unmute|bol\s*sakti\s*ho|wake\s*up)\b/.test(
      clean
    )
  ) {
    return { type: 'resume' };
  }

  // Song request commands (works for any song in the world!)
  const isWritingPrompt =
    /\b(?:write|likho|create|generate|explain|meaning|translate|code)\b/.test(clean) &&
    !/\b(?:ga\s*ke\s*sunao|gaa\s*ke\s*sunao|gaao|gao|sing|suna|sunao)\b/.test(clean);

  const isInfoQuestion =
    (rawText.includes('?') ||
      /^(?:what|why|how|when|where|who|which|tell\s+me\s+about)\b/.test(clean)) &&
    !/\b(?:ga\s*ke\s*sunao|gaa\s*ke\s*sunao|gaao|gao|sing|sunao|suna|play|baja)\b/.test(clean);

  const wantsSong =
    !isWritingPrompt &&
    !isInfoQuestion &&
    (/\b(?:gaana|gana|gaao|gao|ga\s*ke\s*sunao|gaa\s*ke\s*sunao|song|sing|geet|filmi|bollywood|kalinka|katyusha|despacito)\b/.test(
      clean
    ) ||
      (hasNameAlias && /\b(?:sunao|suna|play|baja)\b/.test(clean)));

  if (wantsSong) {
    const stripped = clean
      .replace(/\b(?:elisa|alisa|eliza|alisha|lisa|please|pls|hey|hi|ek|koi|acha|accha|sa|pyara|sweet)\b/g, ' ')
      .replace(/\b(?:ga\s*ke\s*sunao|gaa\s*ke\s*sunao|sunao|suna|gaao|gao|sing|play|baja|me|for|mujhe|aap|with|music|world|ka|bhi)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return {
      type: 'sing',
      songQuery: stripped || 'filmi',
    };
  }

  return { type: 'none' };
}

// Used inside the Circle Avatar's dedicated Song Input box so users can type ANY song name directly
export function parseCircleAvatarInput(rawText: string): ElisaVoiceCommand {
  const cmd = parseElisaVoiceCommand(rawText);
  if (cmd.type !== 'none') return cmd;
  const trimmed = rawText.trim();
  if (!trimmed) return { type: 'none' };
  const looksLikeQuestion =
    trimmed.includes('?') ||
    /^(?:what|why|how|when|where|who|kya|kaise|kyon|kab|batao|explain|define|calculate)\b/i.test(
      trimmed
    );
  if (looksLikeQuestion) return { type: 'none' };
  return { type: 'sing', songQuery: trimmed };
}

export interface MelodyController {
  stop: () => void;
  setVocalActive?: (active: boolean) => void;
}

let sharedVocalAmplitude = 0;

export function setElisaVocalAmplitude(level: number): void {
  sharedVocalAmplitude = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0));
}

export function getElisaVocalAmplitude(): number {
  return sharedVocalAmplitude;
}

// Multi-Instrument Studio Orchestra Bed:
// 1) Expressive Violin / String Section with vibrato LFO
// 2) Bansuri Flute / Sitar Plucked Lead Melody
// 3) Warm Sub-Bass Harmony
// 4) Tabla / Dholak Bayan + Dayan + Ghungroo Percussion Groove
export function startSoftMelody(notes: number[], stepMs: number): MelodyController {
  if (typeof window === 'undefined') {
    return { stop: () => {} };
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return { stop: () => {} };
  }

  let ctx: AudioContext | null = null;
  let timer: number | null = null;
  let masterGain: GainNode | null = null;
  let padOscA: OscillatorNode | null = null;
  let padOscB: OscillatorNode | null = null;
  let padOscC: OscillatorNode | null = null;
  let lfoOsc: OscillatorNode | null = null;
  let stopped = false;

  try {
    ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(1.0, ctx.currentTime);
    masterGain.connect(ctx.destination);

    // 1. Violin / String Ensemble Pad with warm vibrato
    const rootFreq = (notes[0] ?? 261.63) * 0.5;
    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    padGain.gain.exponentialRampToValueAtTime(0.036, ctx.currentTime + 0.55);

    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(860, ctx.currentTime);

    padOscA = ctx.createOscillator();
    padOscA.type = 'sawtooth';
    padOscA.frequency.setValueAtTime(rootFreq, ctx.currentTime);

    padOscB = ctx.createOscillator();
    padOscB.type = 'triangle';
    padOscB.frequency.setValueAtTime(rootFreq * 1.498, ctx.currentTime);

    padOscC = ctx.createOscillator();
    padOscC.type = 'sine';
    padOscC.frequency.setValueAtTime(rootFreq * 2.004, ctx.currentTime);

    lfoOsc = ctx.createOscillator();
    lfoOsc.frequency.setValueAtTime(4.8, ctx.currentTime);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(2.4, ctx.currentTime);
    lfoOsc.connect(lfoGain);
    lfoGain.connect(padOscA.frequency);
    lfoGain.connect(padOscC.frequency);

    padOscA.connect(padFilter);
    padOscB.connect(padFilter);
    padOscC.connect(padFilter);
    padFilter.connect(padGain);
    padGain.connect(masterGain);

    padOscA.start(ctx.currentTime);
    padOscB.start(ctx.currentTime);
    padOscC.start(ctx.currentTime);
    lfoOsc.start(ctx.currentTime);

    let idx = 0;
    const stepSec = Math.max(0.28, (stepMs / 1000) * 1.06);

    const playStep = () => {
      if (stopped || !ctx || !masterGain || ctx.state === 'closed') return;
      const freq = notes[idx % notes.length] ?? 329.63;
      const prevFreq = notes[(idx - 1 + notes.length) % notes.length] ?? freq;
      const beat = idx;
      idx += 1;

      const now = ctx.currentTime;

      // Shift string chord progression gently every 4 beats
      if (beat % 4 === 0 && padOscA && padOscB && padOscC) {
        const chordRoot = freq * 0.5;
        padOscA.frequency.setTargetAtTime(chordRoot, now, 0.16);
        padOscB.frequency.setTargetAtTime(chordRoot * 1.498, now, 0.16);
        padOscC.frequency.setTargetAtTime(chordRoot * 2.004, now, 0.16);
      }

      // 2. Bansuri Flute Lead with smooth glide (meend) + Sitar Pluck accent on downbeats
      const flute = ctx.createOscillator();
      const fluteAir = ctx.createOscillator();
      const fluteGain = ctx.createGain();
      const airGain = ctx.createGain();

      flute.type = 'sine';
      flute.frequency.setValueAtTime(prevFreq * 0.98, now);
      flute.frequency.exponentialRampToValueAtTime(freq, now + 0.06);

      fluteAir.type = 'triangle';
      fluteAir.frequency.setValueAtTime(freq * 2, now);
      airGain.gain.setValueAtTime(0.14, now);

      fluteGain.gain.setValueAtTime(0.0001, now);
      fluteGain.gain.exponentialRampToValueAtTime(0.056, now + 0.055);
      fluteGain.gain.exponentialRampToValueAtTime(0.0001, now + stepSec);

      flute.connect(fluteGain);
      fluteAir.connect(airGain);
      airGain.connect(fluteGain);
      fluteGain.connect(masterGain);

      flute.start(now);
      fluteAir.start(now);
      flute.stop(now + stepSec + 0.03);
      fluteAir.stop(now + stepSec + 0.03);

      // Sitar / Acoustic string pluck on alternating beats
      if (beat % 2 === 0) {
        const sitar = ctx.createOscillator();
        const sitarFilter = ctx.createBiquadFilter();
        const sitarGain = ctx.createGain();
        sitar.type = 'sawtooth';
        sitar.frequency.setValueAtTime(freq * 1.5, now);
        sitarFilter.type = 'lowpass';
        sitarFilter.frequency.setValueAtTime(2400, now);
        sitarFilter.frequency.exponentialRampToValueAtTime(520, now + 0.24);
        sitarGain.gain.setValueAtTime(0.0001, now);
        sitarGain.gain.exponentialRampToValueAtTime(0.028, now + 0.012);
        sitarGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

        sitar.connect(sitarFilter);
        sitarFilter.connect(sitarGain);
        sitarGain.connect(masterGain);
        sitar.start(now);
        sitar.stop(now + 0.28);
      }

      // 3. Warm Bass Root on every 2nd beat
      if (beat % 2 === 0) {
        const bass = ctx.createOscillator();
        const bassGain = ctx.createGain();
        bass.type = 'sine';
        bass.frequency.setValueAtTime(freq * 0.5, now);

        const bassDur = Math.min(0.95, stepSec * 1.85);
        bassGain.gain.setValueAtTime(0.0001, now);
        bassGain.gain.exponentialRampToValueAtTime(0.052, now + 0.05);
        bassGain.gain.exponentialRampToValueAtTime(0.0001, now + bassDur);

        bass.connect(bassGain);
        bassGain.connect(masterGain);
        bass.start(now);
        bass.stop(now + bassDur + 0.03);
      }

      // 4. Tabla / Dholak Groove + Soft Ghungroo Sparkle
      const drum = ctx.createOscillator();
      const drumGain = ctx.createGain();
      drum.type = 'triangle';
      if (beat % 2 === 0) {
        // Tabla Bayan warm thump
        drum.frequency.setValueAtTime(126, now);
        drum.frequency.exponentialRampToValueAtTime(50, now + 0.12);
        drumGain.gain.setValueAtTime(0.0001, now);
        drumGain.gain.exponentialRampToValueAtTime(0.068, now + 0.012);
        drumGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
      } else {
        // Tabla Dayan crisp tap + soft ghungroo accent
        drum.frequency.setValueAtTime(520, now);
        drum.frequency.exponentialRampToValueAtTime(240, now + 0.075);
        drumGain.gain.setValueAtTime(0.0001, now);
        drumGain.gain.exponentialRampToValueAtTime(0.032, now + 0.008);
        drumGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

        const ghungroo = ctx.createOscillator();
        const ghGain = ctx.createGain();
        ghungroo.type = 'sine';
        ghungroo.frequency.setValueAtTime(2800, now);
        ghGain.gain.setValueAtTime(0.0001, now);
        ghGain.gain.exponentialRampToValueAtTime(0.008, now + 0.006);
        ghGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
        ghungroo.connect(ghGain);
        ghGain.connect(masterGain);
        ghungroo.start(now);
        ghungroo.stop(now + 0.05);
      }
      drum.connect(drumGain);
      drumGain.connect(masterGain);
      drum.start(now);
      drum.stop(now + 0.16);
    };

    playStep();
    timer = window.setInterval(playStep, stepMs);
  } catch {
    return { stop: () => {} };
  }

  return {
    setVocalActive: (active: boolean) => {
      if (!ctx || !masterGain || ctx.state === 'closed') return;
      masterGain.gain.setTargetAtTime(active ? 0.65 : 1.0, ctx.currentTime, 0.25);
    },
    stop: () => {
      stopped = true;
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
      try {
        padOscA?.stop();
        padOscB?.stop();
        padOscC?.stop();
        lfoOsc?.stop();
      } catch {
        // Ignore stop error
      }
      padOscA = null;
      padOscB = null;
      padOscC = null;
      lfoOsc = null;
      masterGain = null;
      if (ctx && ctx.state !== 'closed') {
        void ctx.close().catch(() => {});
      }
      ctx = null;
    },
  };
}

export interface StudioSingingOptions {
  audioBase64?: string;
  notes: number[];
  stepMs: number;
  speed: number;
  mood?: SongMood;
  enableFormantGuide?: boolean;
  onProgress?: (progress: number) => void;
  onEnded?: () => void;
  onVocalFailure?: () => void;
}

function createStereoPlateImpulse(ctx: AudioContext, durationSec = 1.35, decay = 2.6): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const channelData = impulse.getChannelData(ch);
    let seed = ch === 0 ? 137 : 293;
    for (let i = 0; i < length; i += 1) {
      // Deterministic PRNG so concert reverb stays clean and artifact-free
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      const env = Math.pow(1 - i / length, decay);
      channelData[i] = white * env * 0.65;
    }
  }
  return impulse;
}

function decodeBase64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

// Unified Studio Singing Playback Engine:
// Combines the multi-instrument Bollywood orchestra with real-time melodic vocal DSP:
// - Musical pitch contour automation (detune across song scale notes)
// - 5.6Hz human vibrato LFO on held notes
// - Vocal compressor + presence EQ + 16ms unison chorus doubler
// - Lush stereo plate hall reverb shared cleanly with the orchestra
export function startStudioSingingTrack(opts: StudioSingingOptions): MelodyController {
  if (typeof window === 'undefined') {
    return { stop: () => {} };
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    opts.onVocalFailure?.();
    return { stop: () => {} };
  }

  const notes = opts.notes.length > 0 ? opts.notes : [293.66, 329.63, 392.0, 440.0];
  const stepMs = Math.max(280, opts.stepMs || 430);
  const clampedRate = Math.min(1.18, Math.max(0.84, (opts.speed || 1) * 0.94));

  let ctx: AudioContext | null = null;
  let stepTimer: number | null = null;
  let progressTimer: number | null = null;
  let endTimer: number | null = null;
  let orchestraGain: GainNode | null = null;
  let vocalBusGain: GainNode | null = null;
  let padOscA: OscillatorNode | null = null;
  let padOscB: OscillatorNode | null = null;
  let padOscC: OscillatorNode | null = null;
  let padLfoOsc: OscillatorNode | null = null;
  let vocalSource: AudioBufferSourceNode | null = null;
  let vibratoOsc: OscillatorNode | null = null;
  let stopped = false;

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    if (stepTimer !== null) {
      window.clearInterval(stepTimer);
      stepTimer = null;
    }
    if (progressTimer !== null) {
      window.clearInterval(progressTimer);
      progressTimer = null;
    }
    if (endTimer !== null) {
      window.clearTimeout(endTimer);
      endTimer = null;
    }
    try {
      vocalSource?.stop();
    } catch {
      // Ignore already stopped source
    }
    try {
      vibratoOsc?.stop();
      padOscA?.stop();
      padOscB?.stop();
      padOscC?.stop();
      padLfoOsc?.stop();
    } catch {
      // Ignore stop errors
    }
    vocalSource = null;
    vibratoOsc = null;
    padOscA = null;
    padOscB = null;
    padOscC = null;
    padLfoOsc = null;
    orchestraGain = null;
    vocalBusGain = null;
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
    ctx = null;
  };

  try {
    ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const masterOut = ctx.createGain();
    masterOut.gain.setValueAtTime(1.0, ctx.currentTime);
    masterOut.connect(ctx.destination);

    // Concert Hall Stereo Plate Reverb
    const reverbConvolver = ctx.createConvolver();
    reverbConvolver.buffer = createStereoPlateImpulse(ctx, 1.35, 2.5);
    const reverbReturn = ctx.createGain();
    reverbReturn.gain.setValueAtTime(0.32, ctx.currentTime);
    reverbConvolver.connect(reverbReturn);
    reverbReturn.connect(masterOut);

    // Orchestra Submix (gentle sidechain duck while AI vocal sings)
    orchestraGain = ctx.createGain();
    orchestraGain.gain.setValueAtTime(opts.audioBase64 ? 0.56 : 0.78, ctx.currentTime);
    orchestraGain.connect(masterOut);

    const orchReverbSend = ctx.createGain();
    orchReverbSend.gain.setValueAtTime(0.22, ctx.currentTime);
    orchestraGain.connect(orchReverbSend);
    orchReverbSend.connect(reverbConvolver);

    // Vocal Studio Bus (Compressor + Presence EQ + Unison Chorus + Hall Reverb)
    vocalBusGain = ctx.createGain();
    vocalBusGain.gain.setValueAtTime(1.15, ctx.currentTime);

    const vocalHp = ctx.createBiquadFilter();
    vocalHp.type = 'highpass';
    vocalHp.frequency.setValueAtTime(90, ctx.currentTime);

    const vocalPresence = ctx.createBiquadFilter();
    vocalPresence.type = 'peaking';
    vocalPresence.frequency.setValueAtTime(2850, ctx.currentTime);
    vocalPresence.Q.setValueAtTime(1.1, ctx.currentTime);
    vocalPresence.gain.setValueAtTime(4.0, ctx.currentTime);

    const vocalComp = ctx.createDynamicsCompressor();
    vocalComp.threshold.setValueAtTime(-20, ctx.currentTime);
    vocalComp.knee.setValueAtTime(16, ctx.currentTime);
    vocalComp.ratio.setValueAtTime(3.8, ctx.currentTime);
    vocalComp.attack.setValueAtTime(0.012, ctx.currentTime);
    vocalComp.release.setValueAtTime(0.18, ctx.currentTime);

    const vocalChorusDelay = ctx.createDelay(0.1);
    vocalChorusDelay.delayTime.setValueAtTime(0.017, ctx.currentTime);
    const vocalChorusGain = ctx.createGain();
    vocalChorusGain.gain.setValueAtTime(0.24, ctx.currentTime);

    const vocalReverbSend = ctx.createGain();
    vocalReverbSend.gain.setValueAtTime(0.45, ctx.currentTime);

    const vocalAnalyser = ctx.createAnalyser();
    vocalAnalyser.fftSize = 256;
    const analyserData = new Uint8Array(vocalAnalyser.frequencyBinCount);

    vocalBusGain.connect(vocalHp);
    vocalHp.connect(vocalPresence);
    vocalPresence.connect(vocalComp);

    vocalComp.connect(vocalAnalyser);
    vocalComp.connect(masterOut);
    vocalComp.connect(vocalChorusDelay);
    vocalChorusDelay.connect(vocalChorusGain);
    vocalChorusGain.connect(masterOut);
    vocalComp.connect(vocalReverbSend);
    vocalReverbSend.connect(reverbConvolver);

    // 1. Expressive String Ensemble Pad with Vibrato
    const rootFreq = (notes[0] ?? 293.66) * 0.5;
    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    padGain.gain.exponentialRampToValueAtTime(0.04, ctx.currentTime + 0.5);

    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(920, ctx.currentTime);

    padOscA = ctx.createOscillator();
    padOscA.type = 'sawtooth';
    padOscA.frequency.setValueAtTime(rootFreq, ctx.currentTime);

    padOscB = ctx.createOscillator();
    padOscB.type = 'triangle';
    padOscB.frequency.setValueAtTime(rootFreq * 1.498, ctx.currentTime);

    padOscC = ctx.createOscillator();
    padOscC.type = 'sine';
    padOscC.frequency.setValueAtTime(rootFreq * 2.004, ctx.currentTime);

    padLfoOsc = ctx.createOscillator();
    padLfoOsc.frequency.setValueAtTime(4.9, ctx.currentTime);
    const padLfoGain = ctx.createGain();
    padLfoGain.gain.setValueAtTime(2.6, ctx.currentTime);
    padLfoOsc.connect(padLfoGain);
    padLfoGain.connect(padOscA.frequency);
    padLfoGain.connect(padOscC.frequency);

    padOscA.connect(padFilter);
    padOscB.connect(padFilter);
    padOscC.connect(padFilter);
    padFilter.connect(padGain);
    padGain.connect(orchestraGain);

    padOscA.start(ctx.currentTime);
    padOscB.start(ctx.currentTime);
    padOscC.start(ctx.currentTime);
    padLfoOsc.start(ctx.currentTime);

    let stepIdx = 0;
    const stepSec = Math.max(0.28, (stepMs / 1000) * 1.05);

    const playOrchestraStep = () => {
      if (stopped || !ctx || !orchestraGain || ctx.state === 'closed') return;
      const freq = notes[stepIdx % notes.length] ?? 329.63;
      const prevFreq = notes[(stepIdx - 1 + notes.length) % notes.length] ?? freq;
      const beat = stepIdx;
      stepIdx += 1;
      const now = ctx.currentTime;

      if (beat % 4 === 0 && padOscA && padOscB && padOscC) {
        const chordRoot = freq * 0.5;
        padOscA.frequency.setTargetAtTime(chordRoot, now, 0.16);
        padOscB.frequency.setTargetAtTime(chordRoot * 1.498, now, 0.16);
        padOscC.frequency.setTargetAtTime(chordRoot * 2.004, now, 0.16);
      }

      // Bansuri Flute Lead with smooth Meend glide
      const flute = ctx.createOscillator();
      const fluteAir = ctx.createOscillator();
      const fluteGain = ctx.createGain();
      const airGain = ctx.createGain();
      flute.type = 'sine';
      flute.frequency.setValueAtTime(prevFreq * 0.985, now);
      flute.frequency.exponentialRampToValueAtTime(freq, now + 0.065);
      fluteAir.type = 'triangle';
      fluteAir.frequency.setValueAtTime(freq * 2, now);
      airGain.gain.setValueAtTime(0.14, now);
      fluteGain.gain.setValueAtTime(0.0001, now);
      fluteGain.gain.exponentialRampToValueAtTime(0.058, now + 0.055);
      fluteGain.gain.exponentialRampToValueAtTime(0.0001, now + stepSec);
      flute.connect(fluteGain);
      fluteAir.connect(airGain);
      airGain.connect(fluteGain);
      fluteGain.connect(orchestraGain);
      flute.start(now);
      fluteAir.start(now);
      flute.stop(now + stepSec + 0.03);
      fluteAir.stop(now + stepSec + 0.03);

      // Optional Offline Vocal Vowel Formant Resonator (when WAV vocal unavailable)
      if (opts.enableFormantGuide && vocalBusGain) {
        const formantSrc = ctx.createOscillator();
        formantSrc.type = 'sawtooth';
        formantSrc.frequency.setValueAtTime(prevFreq, now);
        formantSrc.frequency.exponentialRampToValueAtTime(freq, now + 0.09);

        const f1 = ctx.createBiquadFilter();
        f1.type = 'bandpass';
        f1.frequency.setValueAtTime(beat % 2 === 0 ? 730 : 520, now);
        f1.Q.setValueAtTime(5.2, now);

        const f2 = ctx.createBiquadFilter();
        f2.type = 'bandpass';
        f2.frequency.setValueAtTime(beat % 2 === 0 ? 1180 : 1620, now);
        f2.Q.setValueAtTime(6.0, now);

        const formGain = ctx.createGain();
        formGain.gain.setValueAtTime(0.0001, now);
        formGain.gain.exponentialRampToValueAtTime(0.095, now + 0.07);
        formGain.gain.exponentialRampToValueAtTime(0.0001, now + stepSec * 0.96);

        formantSrc.connect(f1);
        formantSrc.connect(f2);
        f1.connect(formGain);
        f2.connect(formGain);
        formGain.connect(vocalBusGain);
        formantSrc.start(now);
        formantSrc.stop(now + stepSec + 0.04);
      }

      // Sitar Pluck accent on downbeats
      if (beat % 2 === 0) {
        const sitar = ctx.createOscillator();
        const sitarFilter = ctx.createBiquadFilter();
        const sitarGain = ctx.createGain();
        sitar.type = 'sawtooth';
        sitar.frequency.setValueAtTime(freq * 1.5, now);
        sitarFilter.type = 'lowpass';
        sitarFilter.frequency.setValueAtTime(2400, now);
        sitarFilter.frequency.exponentialRampToValueAtTime(520, now + 0.24);
        sitarGain.gain.setValueAtTime(0.0001, now);
        sitarGain.gain.exponentialRampToValueAtTime(0.032, now + 0.012);
        sitarGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
        sitar.connect(sitarFilter);
        sitarFilter.connect(sitarGain);
        sitarGain.connect(orchestraGain);
        sitar.start(now);
        sitar.stop(now + 0.28);

        const bass = ctx.createOscillator();
        const bassGain = ctx.createGain();
        bass.type = 'sine';
        bass.frequency.setValueAtTime(freq * 0.5, now);
        const bassDur = Math.min(0.95, stepSec * 1.85);
        bassGain.gain.setValueAtTime(0.0001, now);
        bassGain.gain.exponentialRampToValueAtTime(0.056, now + 0.05);
        bassGain.gain.exponentialRampToValueAtTime(0.0001, now + bassDur);
        bass.connect(bassGain);
        bassGain.connect(orchestraGain);
        bass.start(now);
        bass.stop(now + bassDur + 0.03);
      }

      // Tabla / Dholak Groove + Soft Ghungroo
      const drum = ctx.createOscillator();
      const drumGain = ctx.createGain();
      drum.type = 'triangle';
      if (beat % 2 === 0) {
        drum.frequency.setValueAtTime(126, now);
        drum.frequency.exponentialRampToValueAtTime(50, now + 0.12);
        drumGain.gain.setValueAtTime(0.0001, now);
        drumGain.gain.exponentialRampToValueAtTime(0.074, now + 0.012);
        drumGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
      } else {
        drum.frequency.setValueAtTime(520, now);
        drum.frequency.exponentialRampToValueAtTime(240, now + 0.075);
        drumGain.gain.setValueAtTime(0.0001, now);
        drumGain.gain.exponentialRampToValueAtTime(0.036, now + 0.008);
        drumGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

        const ghungroo = ctx.createOscillator();
        const ghGain = ctx.createGain();
        ghungroo.type = 'sine';
        ghungroo.frequency.setValueAtTime(2800, now);
        ghGain.gain.setValueAtTime(0.0001, now);
        ghGain.gain.exponentialRampToValueAtTime(0.009, now + 0.006);
        ghGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
        ghungroo.connect(ghGain);
        ghGain.connect(orchestraGain);
        ghungroo.start(now);
        ghungroo.stop(now + 0.05);
      }
      drum.connect(drumGain);
      drumGain.connect(orchestraGain);
      drum.start(now);
      drum.stop(now + 0.16);
    };

    playOrchestraStep();
    stepTimer = window.setInterval(playOrchestraStep, stepMs);

    // Decode & sing WAV vocal track through live melodic pitch contour + vibrato DSP
    if (opts.audioBase64) {
      const audioBufPromise = ctx.decodeAudioData(decodeBase64ToArrayBuffer(opts.audioBase64));
      void audioBufPromise
        .then((decodedBuffer) => {
          if (stopped || !ctx || !vocalBusGain || ctx.state === 'closed') return;
          if (ctx.state === 'suspended') {
            void ctx.resume();
          }

          const src = ctx.createBufferSource();
          src.buffer = decodedBuffer;
          src.playbackRate.setValueAtTime(clampedRate, ctx.currentTime);

          // Automate vocal pitch contour (detune in cents) along song melody notes
          const sortedNotes = [...notes].sort((a, b) => a - b);
          const centerNote = sortedNotes[Math.floor(sortedNotes.length / 2)] || 329.63;
          const totalPlaySec = Math.max(1.5, decodedBuffer.duration / clampedRate);
          const phraseInterval = Math.max(0.32, Math.min(0.65, stepSec));
          const startAt = ctx.currentTime + 0.18;

          src.detune.setValueAtTime(0, ctx.currentTime);
          for (let t = 0, nIdx = 0; t < totalPlaySec; t += phraseInterval, nIdx += 1) {
            const targetFreq = notes[nIdx % notes.length] ?? centerNote;
            const rawCents = 1200 * Math.log2(targetFreq / centerNote);
            // Subtle musical contour keeping the real woman's vocal timbre warm and natural
            const subtleCents = Math.max(-36, Math.min(42, rawCents * 0.14));
            src.detune.linearRampToValueAtTime(subtleCents, startAt + t);
          }

          // Gentle natural human singer vibrato
          const lfo = ctx.createOscillator();
          const lfoDepth = ctx.createGain();
          lfo.type = 'sine';
          lfo.frequency.setValueAtTime(opts.mood === 'lullaby' ? 4.8 : 5.3, startAt);
          lfoDepth.gain.setValueAtTime(8, startAt);
          lfo.connect(lfoDepth);
          lfoDepth.connect(src.detune);

          src.connect(vocalBusGain);
          vocalSource = src;
          vibratoOsc = lfo;

          src.onended = () => {
            if (stopped) return;
            if (progressTimer !== null) {
              window.clearInterval(progressTimer);
              progressTimer = null;
            }
            if (orchestraGain && ctx && ctx.state !== 'closed') {
              orchestraGain.gain.setTargetAtTime(0.85, ctx.currentTime, 0.25);
            }
            opts.onProgress?.(1);
            endTimer = window.setTimeout(() => {
              cleanup();
              opts.onEnded?.();
            }, 950);
          };

          src.start(startAt);
          lfo.start(startAt);
          lfo.stop(startAt + totalPlaySec + 0.1);

          progressTimer = window.setInterval(() => {
            if (stopped || !ctx) return;
            const elapsed = Math.max(0, ctx.currentTime - startAt);
            const prog = Math.min(0.999, Math.max(0, elapsed / totalPlaySec));
            opts.onProgress?.(prog);
            vocalAnalyser.getByteTimeDomainData(analyserData);
            let sumSq = 0;
            for (let i = 0; i < analyserData.length; i += 1) {
              const norm = (analyserData[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / analyserData.length);
            setElisaVocalAmplitude(Math.min(1, rms * 3.8));
          }, 60);
        })
        .catch(() => {
          if (!stopped) {
            opts.onVocalFailure?.();
          }
        });
    }
  } catch {
    cleanup();
    opts.onVocalFailure?.();
    return { stop: () => {} };
  }

  return {
    setVocalActive: (active: boolean) => {
      if (!ctx || !orchestraGain || ctx.state === 'closed') return;
      orchestraGain.gain.setTargetAtTime(active ? 0.56 : 0.85, ctx.currentTime, 0.25);
    },
    stop: () => {
      setElisaVocalAmplitude(0);
      cleanup();
    },
  };
}

