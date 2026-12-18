import { MemoryCategory, MemoryItem, PendingMemorySuggestion } from '../types/chat';

export const MEMORIES_STORAGE_KEY = 'elisa-memories-v1';

const SECRET_STRIP_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z_-]{20,}/g,
  /sk-[0-9A-Za-z_-]{16,}/g,
  /sk-ant-[0-9A-Za-z_-]{16,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /\b(?:api[_ -]?key|secret|token|password|passwd|pin)\s*[:=]\s*['"]?[A-Za-z0-9_.\-+=]{6,}['"]?/gi,
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
];

export function stripSensitiveFromMemory(text: string): string {
  let clean = text.trim();
  for (const re of SECRET_STRIP_PATTERNS) {
    clean = clean.replace(re, '[REDACTED]');
  }
  return clean.replace(/\s+/g, ' ').trim();
}

export function loadMemories(): MemoryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(MEMORIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is MemoryItem =>
          Boolean(m && typeof m === 'object' && typeof m.id === 'string' && typeof m.content === 'string')
      )
      .slice(0, 80);
  } catch {
    return [];
  }
}

export function saveMemories(memories: MemoryItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(MEMORIES_STORAGE_KEY, JSON.stringify(memories.slice(0, 80)));
  } catch {
    // Ignore quota errors
  }
}

interface CueRule {
  regex: RegExp;
  category: MemoryCategory;
  formatter?: (match: RegExpMatchArray) => string;
}

const MEMORY_CUE_RULES: CueRule[] = [
  {
    regex: /\b(?:remember(?:\s+that)?|yaad rakhna(?:\s+ki)?|note that)\s+(.{6,200})/i,
    category: 'instruction',
    formatter: (m) => m[1].trim(),
  },
  {
    regex: /\b(?:i work at|i work in|i work as|i am a|i'm a|main .* kaam karta|main .* kaam karti)\s+(.{3,120})/i,
    category: 'work',
    formatter: (m) => m[0].trim(),
  },
  {
    regex: /\b(?:my favo(?:u)?rite|mera favo(?:u)?rite|i prefer|always reply in|please respond in)\s+(.{4,140})/i,
    category: 'preference',
    formatter: (m) => m[0].trim(),
  },
  {
    regex: /\b(?:i live in|my city is|main .* rehta|main .* rehti|my birthday is)\s+(.{3,100})/i,
    category: 'personal',
    formatter: (m) => m[0].trim(),
  },
];

export function detectMemorySuggestion(
  userText: string,
  existing: MemoryItem[]
): PendingMemorySuggestion | null {
  const clean = stripSensitiveFromMemory(userText);
  if (!clean || clean.length < 10 || clean.length > 500) return null;
  if (clean.includes('[REDACTED]')) return null;

  for (const rule of MEMORY_CUE_RULES) {
    const match = clean.match(rule.regex);
    if (!match) continue;
    const candidate = (rule.formatter ? rule.formatter(match) : clean)
      .replace(/[.?!]+$/, '')
      .trim()
      .slice(0, 220);

    if (candidate.length < 6) continue;
    const normalized = candidate.toLowerCase();
    const duplicate = existing.some((m) => m.content.toLowerCase() === normalized);
    if (duplicate) return null;

    return {
      id: `mem-sug-${Date.now()}`,
      category: rule.category,
      content: candidate,
      sourcePreview: clean.slice(0, 120),
    };
  }
  return null;
}
