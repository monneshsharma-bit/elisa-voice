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

export function isPersonalizedUserName(name?: string | null): boolean {
  const clean = (name ?? '').trim();
  const lower = clean.toLowerCase();
  return clean.length > 0 && lower !== 'workspace user' && lower !== 'pooja';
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
    /(?:my\s+name\s+is|call\s+me|i\s+am|i'm)\s+([a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F\s]{1,28})/i,
    /(?:mera\s+naam|mera\s+name|main|mai)\s+([a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F\s]{1,28}?)(?:\s+(?:hai|hoon|hu|bol\s+rha|bol\s+rahi))?$/i,
  ];

  for (const regex of explicitPatterns) {
    const match = text.match(regex);
    if (match?.[1]) {
      const candidate = extractUserName(match[1]);
      if (candidate && candidate.length >= 2 && candidate.toLowerCase() !== 'user') {
        return candidate;
      }
    }
  }

  return null;
}
