export interface SpeechCallbacks {
  onStart?: (messageId: string) => void;
  onEnd?: (messageId: string) => void;
  onError?: (messageId: string) => void;
}

const DEVANAGARI_REGEX = /[\u0900-\u097F]/;

export function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^[#>*\-\d.]+\s+/gm, '')
    .replace(/[*_~|<>#]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function scoreNaturalVoice(voice: SpeechSynthesisVoice, preferHindi: boolean): number {
  const name = voice.name.toLowerCase();
  const lang = voice.lang.toLowerCase();
  let score = 0;

  if (preferHindi) {
    if (lang.startsWith('hi-in')) score += 60;
    else if (lang.startsWith('hi')) score += 45;
    else if (lang.startsWith('en-in')) score += 25;
  } else {
    if (lang.startsWith('en-in')) score += 50;
    else if (lang.startsWith('en-us')) score += 48;
    else if (lang.startsWith('en-gb')) score += 44;
    else if (lang.startsWith('en')) score += 35;
  }

  // Prefer natural/neural/human-like female voices commonly installed on Windows 10/11 & Chrome
  const naturalHints = [
    'natural',
    'neural',
    'online',
    'aria',
    'neerja',
    'swara',
    'jenny',
    'zira',
    'sonia',
    'heera',
    'kalpana',
    'samantha',
    'google हिन्दी',
    'google uk english female',
    'google us english',
  ];
  for (const hint of naturalHints) {
    if (name.includes(hint)) {
      score += 22;
      break;
    }
  }

  const femaleHints = ['female', 'woman', 'aria', 'jenny', 'zira', 'neerja', 'swara', 'heera', 'kalpana', 'samantha', 'karen', 'moira', 'priya'];
  if (femaleHints.some((h) => name.includes(h))) {
    score += 10;
  }

  if (voice.default) score += 2;
  return score;
}

export function pickBestNaturalVoice(
  text: string,
  preferredVoiceURI?: string,
  preferredLang: 'auto' | 'en' | 'hi' | 'hinglish' = 'auto'
): { voice: SpeechSynthesisVoice | null; lang: string } {
  const hasHindiChars = DEVANAGARI_REGEX.test(text);
  const preferHindi = preferredLang === 'hi' || hasHindiChars;
  const fallbackLang = preferHindi ? 'hi-IN' : preferredLang === 'hinglish' ? 'en-IN' : 'en-US';

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { voice: null, lang: fallbackLang };
  }

  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) {
    return { voice: null, lang: fallbackLang };
  }

  if (preferredVoiceURI) {
    const exact = voices.find((v) => v.voiceURI === preferredVoiceURI);
    if (exact) return { voice: exact, lang: exact.lang || fallbackLang };
  }

  const ranked = [...voices].sort(
    (a, b) => scoreNaturalVoice(b, preferHindi) - scoreNaturalVoice(a, preferHindi)
  );
  const best = ranked[0];
  return {
    voice: best ?? null,
    lang: best?.lang || fallbackLang,
  };
}

export function stopAllSpeech(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore synthesis cancel error
  }
}

export function speakAnswerAloud(
  messageId: string,
  rawText: string,
  options: {
    rate?: number;
    preferredVoiceURI?: string;
    workspaceLanguage?: 'auto' | 'en' | 'hi' | 'hinglish';
  } & SpeechCallbacks = {}
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  const clean = cleanTextForSpeech(rawText);
  if (!clean) return false;

  stopAllSpeech();

  const { voice, lang } = pickBestNaturalVoice(
    clean,
    options.preferredVoiceURI,
    options.workspaceLanguage ?? 'auto'
  );

  // Split long responses into sentence-friendly chunks so Chrome/Electron TTS never silently drops long text
  const chunks: string[] = [];
  const sentences = clean.match(/[^.!?।]+[.!?।]*/g) || [clean];
  let current = '';
  for (const s of sentences) {
    const part = s.trim();
    if (!part) continue;
    if ((current + ' ' + part).length > 260 && current) {
      chunks.push(current.trim());
      current = part;
    } else {
      current = `${current} ${part}`.trim();
    }
  }
  if (current) chunks.push(current.trim());

  let chunkIdx = 0;
  let cancelled = false;

  const speakNext = () => {
    if (cancelled || chunkIdx >= chunks.length) {
      if (!cancelled) options.onEnd?.(messageId);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[chunkIdx]);
    utterance.lang = lang;
    if (voice) utterance.voice = voice;
    utterance.rate = Math.min(1.35, Math.max(0.75, options.rate ?? 0.98));
    utterance.pitch = 1.03;

    if (chunkIdx === 0) {
      utterance.onstart = () => options.onStart?.(messageId);
    }

    utterance.onend = () => {
      chunkIdx += 1;
      if (chunkIdx >= chunks.length) {
        options.onEnd?.(messageId);
      } else {
        speakNext();
      }
    };

    utterance.onerror = () => {
      cancelled = true;
      options.onError?.(messageId);
    };

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      cancelled = true;
      options.onError?.(messageId);
    }
  };

  speakNext();
  return true;
}
