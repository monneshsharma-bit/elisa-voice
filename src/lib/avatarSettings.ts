import { AvatarSettings, AvatarSkinTone } from '../types/chat';
import elisaAvatarImg from '../assets/images/elisa_russian_avatar_1796879292026.jpg';
import womanPortraitOne from '../assets/images/woman_portrait_one_1796987734931.jpg';
import womanPortraitTwo from '../assets/images/woman_portrait_two_1796987734083.jpg';
import womanPortraitThree from '../assets/images/woman_portrait_three_1796987733348.jpg';
import womanPortraitFour from '../assets/images/woman_portrait_four_1796987736601.jpg';
import womanPortraitFive from '../assets/images/woman_portrait_five_1796987735869.jpg';

export interface WomanPortraitProfile {
  id: string;
  name: string;
  origin: string;
  image: string;
}

export const WOMAN_PORTRAITS: WomanPortraitProfile[] = [
  {
    id: 'elena',
    name: 'Elena Sokolova',
    origin: 'Moscow Warmth',
    image: elisaAvatarImg,
  },
  {
    id: 'hannah',
    name: 'Hannah Weber',
    origin: 'Munich Studio',
    image: womanPortraitOne,
  },
  {
    id: 'ananya',
    name: 'Ananya Verma',
    origin: 'Mumbai Melody',
    image: womanPortraitTwo,
  },
  {
    id: 'freya',
    name: 'Freya Lindqvist',
    origin: 'Stockholm Light',
    image: womanPortraitThree,
  },
  {
    id: 'sofia',
    name: 'Sofia Rossi',
    origin: 'Milan Grace',
    image: womanPortraitFour,
  },
  {
    id: 'camille',
    name: 'Camille Laurent',
    origin: 'Paris Breeze',
    image: womanPortraitFive,
  },
];

export const AVATAR_IMAGE = elisaAvatarImg;
export const AVATAR_SETTINGS_KEY = 'elisa-avatar-settings-v1';

export const DEFAULT_GREETING_PHRASE = 'Hi {name}, mai aapki kya help kar sakti hu?';

export const DEFAULT_AVATAR_SETTINGS: AvatarSettings = {
  speechSpeed: 0.97,
  greetingPhrase: DEFAULT_GREETING_PHRASE,
  skinTone: 'fair',
  autoSingInFreeTime: true,
  preferredVoiceURI: '',
  voiceLanguage: 'auto',
};

export interface SkinTonePreset {
  id: AvatarSkinTone;
  label: string;
  swatchClass: string;
  imgFilterClass: string;
  tintOverlayClass: string;
  ringClass: string;
}

export const AVATAR_SKIN_TONES: SkinTonePreset[] = [
  {
    id: 'porcelain',
    label: 'Porcelain',
    swatchClass: 'bg-[#FBE2DF]',
    imgFilterClass: 'brightness-[1.06] saturate-[0.94] contrast-[1.03]',
    tintOverlayClass: 'bg-rose-200/20 mix-blend-soft-light',
    ringClass: 'ring-rose-300/90',
  },
  {
    id: 'fair',
    label: 'Natural Fair',
    swatchClass: 'bg-[#F4D0BC]',
    imgFilterClass: 'brightness-100 saturate-100 contrast-100',
    tintOverlayClass: 'bg-transparent',
    ringClass: 'ring-sky-500/85',
  },
  {
    id: 'warm',
    label: 'Warm Peach',
    swatchClass: 'bg-[#EDBA96]',
    imgFilterClass: 'sepia-[0.16] saturate-[1.16] brightness-[0.98]',
    tintOverlayClass: 'bg-orange-300/25 mix-blend-multiply',
    ringClass: 'ring-amber-400/85',
  },
  {
    id: 'golden',
    label: 'Golden Tan',
    swatchClass: 'bg-[#D69668]',
    imgFilterClass: 'sepia-[0.26] saturate-[1.22] brightness-[0.90] contrast-[1.05]',
    tintOverlayClass: 'bg-amber-500/25 mix-blend-multiply',
    ringClass: 'ring-amber-500/85',
  },
  {
    id: 'olive',
    label: 'Warm Olive',
    swatchClass: 'bg-[#BF8558]',
    imgFilterClass: 'sepia-[0.30] saturate-[1.05] brightness-[0.83] contrast-[1.06]',
    tintOverlayClass: 'bg-amber-700/25 mix-blend-multiply',
    ringClass: 'ring-teal-400/80',
  },
  {
    id: 'caramel',
    label: 'Rich Caramel',
    swatchClass: 'bg-[#985F3C]',
    imgFilterClass: 'sepia-[0.34] saturate-[1.15] brightness-[0.74] contrast-[1.08]',
    tintOverlayClass: 'bg-amber-900/35 mix-blend-multiply',
    ringClass: 'ring-orange-400/85',
  },
];

export const GREETING_PRESETS: { label: string; phrase: string }[] = [
  { label: 'Hinglish', phrase: 'Hi {name}, mai aapki kya help kar sakti hu?' },
  { label: 'Russian + EN', phrase: 'Privet {name}! How can I help you today?' },
  { label: 'Friendly', phrase: 'Hey {name}, batao aaj kya kaam karein?' },
];

export function clampSpeechSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return DEFAULT_AVATAR_SETTINGS.speechSpeed;
  return Math.min(1.6, Math.max(0.6, Math.round(speed * 100) / 100));
}

export function getSkinTonePreset(skinTone: AvatarSkinTone): SkinTonePreset {
  return AVATAR_SKIN_TONES.find((t) => t.id === skinTone) ?? AVATAR_SKIN_TONES[1];
}

export function formatAvatarGreeting(template: string, userName: string): string {
  const cleanName = userName.trim() || 'Friend';
  const base = template.trim() || DEFAULT_GREETING_PHRASE;
  if (/\{name\}/i.test(base)) {
    return base.replace(/\{name\}/gi, cleanName);
  }
  return base;
}

export function loadAvatarSettings(): AvatarSettings {
  if (typeof window === 'undefined') return DEFAULT_AVATAR_SETTINGS;
  try {
    const raw = localStorage.getItem(AVATAR_SETTINGS_KEY);
    if (!raw) return DEFAULT_AVATAR_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AvatarSettings>;
    const validSkin = AVATAR_SKIN_TONES.some((t) => t.id === parsed.skinTone)
      ? (parsed.skinTone as AvatarSkinTone)
      : DEFAULT_AVATAR_SETTINGS.skinTone;
    const greetingPhrase =
      typeof parsed.greetingPhrase === 'string' && parsed.greetingPhrase.trim()
        ? parsed.greetingPhrase.slice(0, 140)
        : DEFAULT_AVATAR_SETTINGS.greetingPhrase;
    return {
      speechSpeed: clampSpeechSpeed(
        typeof parsed.speechSpeed === 'number'
          ? parsed.speechSpeed
          : DEFAULT_AVATAR_SETTINGS.speechSpeed
      ),
      greetingPhrase,
      skinTone: validSkin,
      autoSingInFreeTime:
        typeof parsed.autoSingInFreeTime === 'boolean'
          ? parsed.autoSingInFreeTime
          : DEFAULT_AVATAR_SETTINGS.autoSingInFreeTime,
      preferredVoiceURI:
        typeof parsed.preferredVoiceURI === 'string'
          ? parsed.preferredVoiceURI.slice(0, 180)
          : '',
      voiceLanguage:
        parsed.voiceLanguage === 'hi-IN' || parsed.voiceLanguage === 'en-US'
          ? parsed.voiceLanguage
          : 'auto',
    };
  } catch {
    return DEFAULT_AVATAR_SETTINGS;
  }
}

export function saveAvatarSettings(settings: AvatarSettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(AVATAR_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

const MALE_VOICE_NAME_REGEX =
  /\b(male|man|boy|hemant|madhur|ravi|prabhat|david|mark|george|daniel|alex|fred|thomas|arthur|oliver|richard|james|john|paul|guy|ryan|christopher|eric|andrew|brian|steffan|roger|pavel|dmitry|ivan|maxim)\b/i;

export function pickFemaleVoice(
  voices: SpeechSynthesisVoice[],
  preferredLang?: string
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;

  const nonMaleVoices = voices.filter((v) => !MALE_VOICE_NAME_REGEX.test(v.name));
  const pool = nonMaleVoices.length > 0 ? nonMaleVoices : voices;

  const wantsHindi = preferredLang?.toLowerCase().startsWith('hi');
  if (wantsHindi) {
    const hindiFemaleHints = [
      'swara',
      'kalpana',
      'heera',
      'google हिन्दी',
      'lekha',
      'neerja',
      'aditi',
      'kanya',
      'shruti',
    ];
    for (const hint of hindiFemaleHints) {
      const found = pool.find((v) => v.name.toLowerCase().includes(hint));
      if (found) return found;
    }
    const anyHi = pool.find((v) => v.lang.toLowerCase().startsWith('hi'));
    if (anyHi) return anyHi;
  }

  const preferredFemaleHints = [
    'swara',
    'neerja',
    'heera',
    'kalpana',
    'aditi',
    'raveena',
    'lekha',
    'veena',
    'shruti',
    'google हिन्दी',
    'google uk english female',
    'google us english female',
    'samantha',
    'victoria',
    'karen',
    'katya',
    'milena',
    'irina',
    'tatyana',
    'svetlana',
    'zira',
    'aria',
    'jenny',
    'sonia',
    'libby',
    'hazel',
    'natasha',
    'female',
    'woman',
  ];

  for (const hint of preferredFemaleHints) {
    const found = pool.find((v) => v.name.toLowerCase().includes(hint));
    if (found) return found;
  }

  const hiOrIn = pool.find(
    (v) => v.lang.toLowerCase().startsWith('hi') || v.lang.toLowerCase() === 'en-in'
  );
  if (hiOrIn) return hiOrIn;

  const en = pool.find((v) => v.lang.toLowerCase().startsWith('en'));
  return en ?? pool[0];
}

import { setElisaVocalAmplitude } from './elisaSinging';

let speechEnvelopeTimer: number | null = null;

function stopSpeechEnvelope(): void {
  if (speechEnvelopeTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(speechEnvelopeTimer);
    speechEnvelopeTimer = null;
  }
  setElisaVocalAmplitude(0);
}

export function getInstalledVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  try {
    return window.speechSynthesis.getVoices();
  } catch {
    return [];
  }
}

export function detectSpeechLang(text: string, voiceLanguage?: 'auto' | 'hi-IN' | 'en-US'): string {
  if (voiceLanguage === 'hi-IN' || voiceLanguage === 'en-US') return voiceLanguage;
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  if (/\b(aapki|kya|kaise|hai|hain|hoon|hu|namaste|shukriya|batao|karo|gaana|suno|pyar|dil|meri|mera)\b/i.test(text)) {
    return 'hi-IN';
  }
  return 'en-US';
}

export function speakWithElisaVoice(
  text: string,
  speechSpeed: number,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
  },
  options?: {
    preferredVoiceURI?: string;
    voiceLanguage?: 'auto' | 'hi-IN' | 'en-US';
  }
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    stopSpeechEnvelope();
    window.speechSynthesis.cancel();
    const clean = text
      .replace(/```[\s\S]*?```/g, '')
      .replace(/[#*_`>$]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 480);
    if (!clean) return;

    const utterance = new SpeechSynthesisUtterance(clean);
    const voices = window.speechSynthesis.getVoices();
    const targetLang = detectSpeechLang(clean, options?.voiceLanguage);
    const byUri =
      options?.preferredVoiceURI
        ? voices.find((v) => v.voiceURI === options.preferredVoiceURI)
        : undefined;
    const chosen = byUri || pickFemaleVoice(voices, targetLang);
    if (chosen) {
      utterance.voice = chosen;
      utterance.lang = chosen.lang;
    } else {
      utterance.lang = targetLang;
    }
    utterance.pitch = 1.06;
    utterance.rate = clampSpeechSpeed(speechSpeed);

    let stepTick = 0;
    const startEnvelope = () => {
      stopSpeechEnvelope();
      speechEnvelopeTimer = window.setInterval(() => {
        stepTick += 1;
        const level = 0.28 + Math.abs(Math.sin(stepTick * 0.85)) * 0.52;
        setElisaVocalAmplitude(level);
      }, 65);
    };

    utterance.onboundary = () => {
      setElisaVocalAmplitude(0.82);
    };
    utterance.onstart = () => {
      startEnvelope();
      callbacks?.onStart?.();
    };
    utterance.onend = () => {
      stopSpeechEnvelope();
      callbacks?.onEnd?.();
    };
    utterance.onerror = () => {
      stopSpeechEnvelope();
      callbacks?.onEnd?.();
    };
    startEnvelope();
    callbacks?.onStart?.();
    window.speechSynthesis.speak(utterance);
  } catch {
    stopSpeechEnvelope();
    callbacks?.onEnd?.();
  }
}
