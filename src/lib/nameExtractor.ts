export const FALLBACK_PUBLIC_URL =
  'https://ais-pre-bv6os7lbuby3pfjjbnr5rg-452689178807.asia-northeast1.run.app';

export function apiUrl(path: string): string {
  if (typeof window === 'undefined') return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const configuredBase = (
    (import.meta as unknown as { env?: { VITE_API_BASE_URL?: string } }).env?.VITE_API_BASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (configuredBase) {
    return `${configuredBase}${normalized}`;
  }
  const isCapacitorNative =
    window.location.protocol === 'capacitor:' ||
    (window.location.protocol === 'https:' &&
      window.location.hostname === 'localhost' &&
      window.location.port === '') ||
    Boolean(
      (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
        ?.isNativePlatform?.()
    );
  if (isCapacitorNative) {
    return `${FALLBACK_PUBLIC_URL}${normalized}`;
  }
  return normalized;
}

const INVALID_NAME_WORDS = new Set([
  'baitha', 'bitha', 'baith', 'do', 'de', 'karo', 'kar', 'karde', 'kardo', 'kare',
  'banao', 'bana', 'banado', 'batao', 'bata', 'chahiye', 'chair', 'person', 'ek',
  'yha', 'yaha', 'yahan', 'waha', 'wahan', 'photo', 'image', 'pic', 'picture',
  'tasveer', 'edit', 'create', 'generate', 'make', 'draw', 'show', 'give', 'help',
  'explain', 'please', 'pls', 'plz', 'yes', 'no', 'ok', 'okay', 'thanks', 'thank',
  'you', 'hi', 'hello', 'hey', 'user', 'pooja', 'hai', 'hoon', 'hu', 'ko', 'me',
  'mein', 'mai', 'main', 'par', 'pe', 'se', 'ka', 'ki', 'ke', 'and', 'or', 'the',
  'a', 'an', 'this', 'that', 'with', 'for', 'my', 'your', 'in', 'on', 'at', 'to',
]);

export function isInvalidUserName(name?: string | null): boolean {
  const clean = (name ?? '').trim().toLowerCase();
  if (!clean || clean === 'workspace user' || clean === 'pooja' || clean === 'baitha do') {
    return true;
  }
  const tokens = clean.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  // Reject if every word is a known non-name command/stop word or contains digits
  return tokens.every((t) => INVALID_NAME_WORDS.has(t)) || /\d/.test(clean);
}

export function isPersonalizedUserName(name?: string | null): boolean {
  return !isInvalidUserName(name);
}

export function extractUserName(rawInput: string): string {
  let cleaned = rawInput
    .replace(/[\r\n]+/g, ' ')
    .replace(/[.!?,;:"'()]+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const patterns = [
    /^(?:hi|hello|hey|namaste|ok|okay|ji)\s+/i,
    /^(?:my\s+name\s+is|i\s+am|i'm|im|this\s+is|myself|call\s+me)\s+/i,
    /^(?:mera\s+naam|mera\s+name|hamara\s+naam|hamara\s+name|apna\s+naam|naam|mai|main|me)\s+/i,
  ];

  for (let pass = 0; pass < 3; pass++) {
    for (const pattern of patterns) {
      cleaned = cleaned.replace(pattern, '').trim();
    }
  }

  cleaned = cleaned
    .replace(/\s+(?:hai|he|hain|hoon|hu|huu|ji|please|bro|sir|madam|naam\s+hai)$/i, '')
    .trim();

  const words = cleaned.split(/\s+/).filter(Boolean).slice(0, 3);
  if (words.length === 0) return '';

  return words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ')
    .slice(0, 40);
}

export function detectNameInChatMessage(message: string): string | null {
  const text = message.trim();
  if (!text || text.length > 90) return null;

  const explicitPatterns = [
    // Explicit English introductions
    /(?:^|[.,!?]\s*)(?:my\s+name\s+is|call\s+me)\s+([a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F\s]{1,28})/i,
    /(?:^|[.,!?]\s*)(?:i\s+am|i'm)\s+([A-Z][a-zA-Z]{1,20}(?:\s+[A-Z][a-zA-Z]{1,20}){0,2})(?:$|[.,!?])/,
    // Explicit Hindi "mera naam / mera name"
    /(?:^|[.,!?]\s*)(?:mera\s+naam|mera\s+name)\s+([a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F\s]{1,28}?)(?:\s+(?:hai|hoon|hu))?(?:$|[.,!?])/i,
    // "main/mai <Name> hoon/hu/hai/bol raha" — REQUIRES trailing self-intro verb so "chair mai baitha do" NEVER matches!
    /(?:^|[.,!?]\s*)(?:main|mai)\s+([a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F\s]{1,24}?)\s+(?:hoon|hu|bol\s+rha|bol\s+rahi|bol\s+raha)(?:\s+hoon|\s+hu|\s+hai)?(?:$|[.,!?])/i,
  ];

  for (const regex of explicitPatterns) {
    const match = text.match(regex);
    if (match?.[1]) {
      const candidate = extractUserName(match[1]);
      if (candidate && candidate.length >= 2 && !isInvalidUserName(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}
