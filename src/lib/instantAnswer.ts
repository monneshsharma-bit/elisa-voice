const FAST_CACHE_KEY = 'elisa-fast-qa-cache-v1';

interface CachedReply {
  answer: string;
  ts: number;
}

function normalizeQuestion(text: string): string {
  return text.toLowerCase().replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function safeEvalArithmetic(expr: string): string | null {
  const clean = expr
    .toLowerCase()
    .replace(/^(?:calculate|compute|what\s+is|solve|kitna\s+hoga)\s+/i, '')
    .replace(/\s+/g, '')
    .trim();

  if (!/^[0-9+\-*/().%]{3,40}$/.test(clean) || !/[+\-*/%]/.test(clean)) {
    return null;
  }

  try {
    // Tokenize and evaluate safe basic arithmetic (+ - * / % parentheses) without eval()
    let pos = 0;
    const parseExpr = (): number => {
      let left = parseTerm();
      while (pos < clean.length && (clean[pos] === '+' || clean[pos] === '-')) {
        const op = clean[pos++];
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };
    const parseTerm = (): number => {
      let left = parseFactor();
      while (pos < clean.length && (clean[pos] === '*' || clean[pos] === '/' || clean[pos] === '%')) {
        const op = clean[pos++];
        const right = parseFactor();
        if (op === '*') left *= right;
        else if (op === '/') left = right === 0 ? NaN : left / right;
        else left = right === 0 ? NaN : left % right;
      }
      return left;
    };
    const parseFactor = (): number => {
      if (clean[pos] === '+') {
        pos++;
        return parseFactor();
      }
      if (clean[pos] === '-') {
        pos++;
        return -parseFactor();
      }
      if (clean[pos] === '(') {
        pos++;
        const val = parseExpr();
        if (clean[pos] === ')') pos++;
        return val;
      }
      const start = pos;
      while (pos < clean.length && /[0-9.]/.test(clean[pos])) pos++;
      if (pos === start) return NaN;
      return Number(clean.slice(start, pos));
    };

    const result = parseExpr();
    if (pos !== clean.length || !Number.isFinite(result)) return null;
    const formatted = Number.isInteger(result) ? String(result) : String(Number(result.toFixed(6)));
    return `**${clean} = ${formatted}**`;
  } catch {
    return null;
  }
}

export function getCachedQaAnswer(question: string): string | null {
  if (typeof window === 'undefined') return null;
  const key = normalizeQuestion(question);
  if (!key || key.length > 140) return null;
  try {
    const raw = localStorage.getItem(FAST_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, CachedReply>;
    const entry = map[key];
    if (!entry?.answer) return null;
    // Expire cached entries after 24 hours
    if (Date.now() - entry.ts > 24 * 60 * 60 * 1000) return null;
    return entry.answer;
  } catch {
    return null;
  }
}

export function saveCachedQaAnswer(question: string, answer: string): void {
  if (typeof window === 'undefined') return;
  const key = normalizeQuestion(question);
  if (!key || key.length > 140 || !answer.trim() || answer.length > 4000) return;
  try {
    const raw = localStorage.getItem(FAST_CACHE_KEY);
    const map: Record<string, CachedReply> = raw ? (JSON.parse(raw) as Record<string, CachedReply>) : {};
    map[key] = { answer, ts: Date.now() };
    const entries = Object.entries(map)
      .sort((a, b) => b[1].ts - a[1].ts)
      .slice(0, 60);
    localStorage.setItem(FAST_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getInstantLocalAnswer(
  rawText: string,
  userName?: string,
  hasAttachments?: boolean
): string | null {
  if (hasAttachments) return null;
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const clean = normalizeQuestion(trimmed);
  const displayName =
    userName && userName.trim() && userName.trim().toLowerCase() !== 'workspace user'
      ? userName.trim()
      : '';

  // 1. Millisecond math calculation
  const mathRes = safeEvalArithmetic(trimmed);
  if (mathRes) return mathRes;

  // 2. Instant Date / Time / Day lookup
  if (/^(?:what time|current time|time kya hua|time|samay)$/.test(clean)) {
    const now = new Date();
    return `Abhi samay ho raha hai: **${now.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })}** (${now.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'short', day: 'numeric' })}).`;
  }
  if (/^(?:what date|today date|aaj ki date|date|tarikh|din)$/.test(clean)) {
    const now = new Date();
    return `Aaj ki tarikh hai: **${now.toLocaleDateString([], {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    })}**.`;
  }

  // 3. Instant greetings
  if (/^(?:hi|hello|hey|hii|hlo|namaste|privet)$/.test(clean)) {
    return displayName
      ? `Hi **${displayName}**! Mai ELISA hoon, batao mai aapki kya help kar sakti hoon?`
      : 'Hi! Mai ELISA hoon, batao mai aapki kya help kar sakti hoon?';
  }

  // 4. Instant cached reply for repeated questions (< 2ms)
  return getCachedQaAnswer(trimmed);
}
