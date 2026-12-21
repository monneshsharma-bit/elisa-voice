import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import type { WorkspaceLanguage } from '../types/chat';

interface ElisaWakeOrbProps {
  workspaceLanguage: WorkspaceLanguage;
  paused?: boolean;
  onTranscriptToBox: (text: string) => void;
  onSubmitQuestion: (question: string) => void;
  compact?: boolean;
  onStatusChange?: (status: {
    listening: boolean;
    awake: boolean;
    caption: string;
  }) => void;
}

interface SpeechRecognitionAlternativeItem {
  transcript?: string;
}

interface SpeechRecognitionResultItem {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeItem | undefined;
}

interface SpeechRecognitionAlt {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  lang: string;
  onstart: (() => void) | null;
  onresult:
    | ((event: {
        resultIndex: number;
        results: ArrayLike<SpeechRecognitionResultItem>;
      }) => void)
    | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

// Match English & Hindi/Devanagari phonetic transcriptions of "ELISA"
// Non-consuming lookahead/lookbehind prevents "अलीशा अलीशा" leaving the second word unstripped.
const WAKE_WORD_TOKENS =
  '(?:elisa|elisha|eliza|elissa|elysa|alisa|alisha|aleesa|aleesha|allisa|allisha|elesa|elesha|elissa|एलिसा|एलीसा|एलीशा|एलिशा|इलिसा|इलीसा|इलीशा|अलीसा|अलीशा|अलिसा|अलिशा|आलीशा|आलिशा|अलिषा|एलिषा)';

const WAKE_GREETING_PREFIX = '(?:(?:hey|ok|okay|hi|hello|सुनो|हे|ओके|हाय|हेलो)\\s+)?';

const WAKE_WORD_PATTERN = new RegExp(
  `(?:^|[\\s,.;:!?'"()-])${WAKE_GREETING_PREFIX}${WAKE_WORD_TOKENS}(?=$|[\\s,.;:!?'"()-])`,
  'i'
);

const WAKE_STRIP_PATTERN = new RegExp(
  `(?:^|[\\s,.;:!?'"()-])${WAKE_GREETING_PREFIX}${WAKE_WORD_TOKENS}(?=$|[\\s,.;:!?'"()-])`,
  'gi'
);

function stripWakeWords(text: string): string {
  let out = text;
  // Loop defensively so repeated wake words like "ELISA ELISA" / "अलीशा अलीशा" are completely stripped
  for (let i = 0; i < 4; i += 1) {
    const next = out
      .replace(WAKE_STRIP_PATTERN, ' ')
      .replace(/^[\s,.;:!?'"()-]+|[\s,.;:!?'"()-]+$/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (next === out) break;
    out = next;
  }
  return out;
}

function extractAfterWakeWord(spoken: string): { matched: boolean; question: string } {
  if (!WAKE_WORD_PATTERN.test(spoken)) {
    return { matched: false, question: '' };
  }
  return { matched: true, question: stripWakeWords(spoken) };
}

export const ElisaWakeOrb: React.FC<ElisaWakeOrbProps> = ({
  workspaceLanguage,
  paused = false,
  onTranscriptToBox,
  onSubmitQuestion,
  compact = false,
  onStatusChange,
}) => {
  const [supported, setSupported] = useState(true);
  const [listening, setListening] = useState(false);
  const [awakeMode, setAwakeMode] = useState(false);
  const [liveCaption, setLiveCaption] = useState<string>('Click blue mic or say "ELISA"');

  const recognitionRef = useRef<SpeechRecognitionAlt | null>(null);
  const mountedRef = useRef(true);
  const pausedRef = useRef(paused);
  const manualMuteRef = useRef(false);
  const blockedRef = useRef(false);
  const directDictateRef = useRef(false);
  const awakeUntilRef = useRef(0);
  const startedAtRef = useRef(0);
  const quickFailCountRef = useRef(0);
  const restartTimerRef = useRef<number | null>(null);
  const submitTimerRef = useRef<number | null>(null);
  const pendingQuestionRef = useRef('');
  const lastSubmittedRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const permissionGrantedOnceRef = useRef(false);
  const forceBypassPauseRef = useRef(false);

  const langRef = useRef(workspaceLanguage);
  const onTranscriptRef = useRef(onTranscriptToBox);
  const onSubmitRef = useRef(onSubmitQuestion);
  const onStatusRef = useRef(onStatusChange);

  pausedRef.current = paused;
  langRef.current = workspaceLanguage;
  onTranscriptRef.current = onTranscriptToBox;
  onSubmitRef.current = onSubmitQuestion;
  onStatusRef.current = onStatusChange;

  const updateCaption = useCallback((text: string) => {
    if (mountedRef.current) {
      setLiveCaption(text);
    }
  }, []);

  useEffect(() => {
    onStatusRef.current?.({ listening, awake: awakeMode, caption: liveCaption });
  }, [listening, awakeMode, liveCaption]);

  const clearTimers = useCallback(() => {
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (submitTimerRef.current) {
      window.clearTimeout(submitTimerRef.current);
      submitTimerRef.current = null;
    }
  }, []);

  const stopListener = useCallback(() => {
    clearTimers();
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        try {
          rec.abort?.();
        } catch {
          // Ignore stop/abort failure
        }
      }
    }
    if (mountedRef.current) {
      setListening(false);
    }
  }, [clearTimers]);

  const dispatchQuestion = useCallback(
    (rawQ: string) => {
      const clean = stripWakeWords(rawQ);
      if (!clean || clean.length < 2) {
        pendingQuestionRef.current = '';
        updateCaption('ELISA activated — ask your question...');
        return;
      }
      const now = Date.now();
      if (
        lastSubmittedRef.current.text.toLowerCase() === clean.toLowerCase() &&
        now - lastSubmittedRef.current.at < 3500
      ) {
        return;
      }
      lastSubmittedRef.current = { text: clean, at: now };
      pendingQuestionRef.current = '';
      forceBypassPauseRef.current = false;
      onTranscriptRef.current(clean);
      updateCaption(`Sent: "${clean}"`);
      setAwakeMode(false);
      directDictateRef.current = false;
      awakeUntilRef.current = 0;
      onSubmitRef.current(clean);
    },
    [updateCaption]
  );

  const scheduleAutoSubmit = useCallback(
    (question: string, delayMs = 1500) => {
      const clean = stripWakeWords(question);
      if (!clean || clean.length < 2) return;
      pendingQuestionRef.current = clean;
      if (submitTimerRef.current) {
        window.clearTimeout(submitTimerRef.current);
      }
      submitTimerRef.current = window.setTimeout(() => {
        if (pendingQuestionRef.current.trim().length >= 2) {
          dispatchQuestion(pendingQuestionRef.current);
        }
      }, delayMs);
    },
    [dispatchQuestion]
  );

  const startListener = useCallback(
    (ignorePause = false) => {
      if (typeof window === 'undefined') return;
      if (
        !mountedRef.current ||
        (!ignorePause && pausedRef.current && !forceBypassPauseRef.current) ||
        manualMuteRef.current ||
        blockedRef.current
      ) {
        return;
      }
      if (recognitionRef.current) return;

      const win = window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionAlt;
        webkitSpeechRecognition?: new () => SpeechRecognitionAlt;
      };
      const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (!SpeechRec) {
        setSupported(false);
        updateCaption('Voice recognition not supported in this browser');
        return;
      }

      try {
        const recognition = new SpeechRec();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 3;
        // en-IN recognizes English "ELISA" AND Hinglish far better than hi-IN (which turns ELISA into "अलीशा").
        // Only use hi-IN when the user explicitly selects Hindi.
        recognition.lang =
          langRef.current === 'hi'
            ? 'hi-IN'
            : langRef.current === 'en'
              ? 'en-US'
              : 'en-IN';

        recognition.onstart = () => {
          if (!mountedRef.current) return;
          startedAtRef.current = Date.now();
          permissionGrantedOnceRef.current = true;
          quickFailCountRef.current = 0;
          setListening(true);
          if (directDictateRef.current) {
            updateCaption('Listening — speak your question...');
          } else {
            updateCaption('Listening for wake word "ELISA"...');
          }
        };

        recognition.onresult = (event) => {
          if (!mountedRef.current) return;
          if (pausedRef.current && !forceBypassPauseRef.current && !directDictateRef.current) {
            return;
          }
          quickFailCountRef.current = 0;

          let latestInterim = '';
          let latestFinal = '';
          let matchedWakeInAlternatives = false;

          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const res = event.results[i];
            if (!res) continue;
            const primary = (res[0]?.transcript ?? '').trim();
            if (!primary) continue;

            // Check all alternatives for the wake word (helps when primary mishears "Elisa")
            for (let a = 0; a < (res.length || 1); a += 1) {
              const alt = (res[a]?.transcript ?? '').trim();
              if (alt && WAKE_WORD_PATTERN.test(alt)) {
                matchedWakeInAlternatives = true;
                break;
              }
            }

            if (res.isFinal) {
              latestFinal = `${latestFinal} ${primary}`.trim();
            } else {
              latestInterim = `${latestInterim} ${primary}`.trim();
            }
          }

          const spoken = latestFinal || latestInterim;
          if (!spoken) return;

          const wakeCheck = extractAfterWakeWord(spoken);
          const wakeMatched = wakeCheck.matched || matchedWakeInAlternatives;
          const currentlyAwake = directDictateRef.current || Date.now() < awakeUntilRef.current;

          // Wake-word mode: activate when "ELISA" (or Hindi phonetic match) is heard
          if (wakeMatched) {
            awakeUntilRef.current = Date.now() + 18000;
            setAwakeMode(true);
            const questionOnly = stripWakeWords(wakeCheck.question || spoken);
            if (questionOnly.length >= 2) {
              pendingQuestionRef.current = questionOnly;
              onTranscriptRef.current(questionOnly);
              updateCaption(`ELISA listening: "${questionOnly}"`);
              if (latestFinal) {
                scheduleAutoSubmit(questionOnly, 1500);
              }
            } else {
              pendingQuestionRef.current = '';
              updateCaption('ELISA activated — ask your question...');
            }
            return;
          }

          if (currentlyAwake) {
            awakeUntilRef.current = Date.now() + 15000;
            const cleanSpoken = stripWakeWords(spoken);
            if (cleanSpoken.length >= 1) {
              pendingQuestionRef.current = cleanSpoken;
              onTranscriptRef.current(cleanSpoken);
              updateCaption(`Typing: "${cleanSpoken}"`);
              if (latestFinal && cleanSpoken.length >= 2) {
                scheduleAutoSubmit(cleanSpoken, 1500);
              }
            }
          }
        };

        recognition.onerror = (ev) => {
          if (!mountedRef.current) return;
          const err = ev?.error || '';
          if (err === 'no-speech' || err === 'aborted') {
            // Normal idle timeout or intentional restart — never show error lockout
            return;
          }
          if (err === 'not-allowed' || err === 'service-not-allowed') {
            blockedRef.current = true;
            recognitionRef.current = null;
            setListening(false);
            setAwakeMode(false);
            directDictateRef.current = false;
            forceBypassPauseRef.current = false;
            updateCaption('Allow microphone access in browser settings, then click blue mic');
            return;
          }
          if (err === 'audio-capture') {
            blockedRef.current = true;
            recognitionRef.current = null;
            setListening(false);
            setAwakeMode(false);
            directDictateRef.current = false;
            forceBypassPauseRef.current = false;
            updateCaption('No microphone detected — check your device mic');
            return;
          }
          if (err === 'network') {
            updateCaption('Voice network hiccup — click blue mic to retry');
          }
        };

        recognition.onend = () => {
          recognitionRef.current = null;
          if (!mountedRef.current) return;

          const elapsed = Date.now() - startedAtRef.current;
          if (elapsed > 0 && elapsed < 700) {
            quickFailCountRef.current += 1;
          } else {
            quickFailCountRef.current = 0;
          }

          if (quickFailCountRef.current >= 5) {
            blockedRef.current = true;
            setListening(false);
            setAwakeMode(false);
            directDictateRef.current = false;
            forceBypassPauseRef.current = false;
            updateCaption('Click blue mic to restart voice input');
            return;
          }

          if (
            (!pausedRef.current || forceBypassPauseRef.current) &&
            !manualMuteRef.current &&
            !blockedRef.current
          ) {
            restartTimerRef.current = window.setTimeout(() => {
              if (mountedRef.current) {
                startListener(forceBypassPauseRef.current);
              }
            }, 350);
          } else {
            setListening(false);
          }
        };

        recognitionRef.current = recognition;
        recognition.start();
      } catch {
        recognitionRef.current = null;
        setListening(false);
        updateCaption('Click blue mic to enable "ELISA" voice input');
      }
    },
    [scheduleAutoSubmit, updateCaption]
  );

  // Auto-enable continuous "ELISA" wake-word detection when microphone permission is already granted
  useEffect(() => {
    mountedRef.current = true;

    const tryAutoStart = () => {
      if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
        navigator.permissions
          .query({ name: 'microphone' as PermissionName })
          .then((status) => {
            if (!mountedRef.current) return;
            if (status.state === 'granted' && !pausedRef.current) {
              startListener();
            } else {
              updateCaption('Click blue mic once to enable "ELISA" wake word');
            }
            status.onchange = () => {
              if (!mountedRef.current) return;
              if (status.state === 'granted' && !pausedRef.current && !manualMuteRef.current) {
                blockedRef.current = false;
                quickFailCountRef.current = 0;
                startListener();
              }
            };
          })
          .catch(() => {
            // Skip silent auto-start failures; user can click blue mic anytime
          });
      }
    };

    tryAutoStart();

    return () => {
      mountedRef.current = false;
      stopListener();
    };
  }, [startListener, stopListener, updateCaption]);

  // Pause wake-word while AI is streaming/speaking so ELISA doesn't hear herself
  useEffect(() => {
    if (paused && !forceBypassPauseRef.current) {
      stopListener();
      if (permissionGrantedOnceRef.current && !manualMuteRef.current && !blockedRef.current) {
        updateCaption('Paused while ELISA responds...');
      }
    } else if (
      !paused &&
      permissionGrantedOnceRef.current &&
      !manualMuteRef.current &&
      !blockedRef.current &&
      !recognitionRef.current
    ) {
      restartTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current && !pausedRef.current) {
          startListener();
        }
      }, 500);
    }
  }, [paused, startListener, stopListener, updateCaption]);

  if (!supported) return null;

  const handleOrbClick = () => {
    // If already in manual dictation mode, finish & submit any spoken question cleanly
    if (directDictateRef.current && (listening || awakeMode)) {
      const pending = stripWakeWords(pendingQuestionRef.current);
      directDictateRef.current = false;
      forceBypassPauseRef.current = false;
      setAwakeMode(false);
      awakeUntilRef.current = 0;
      if (submitTimerRef.current) {
        window.clearTimeout(submitTimerRef.current);
        submitTimerRef.current = null;
      }
      if (pending.length >= 2) {
        dispatchQuestion(pending);
      } else {
        pendingQuestionRef.current = '';
        updateCaption('Listening for wake word "ELISA"...');
      }
      return;
    }

    // Reset any prior error/lockout so clicking the blue mic ALWAYS recovers immediately
    manualMuteRef.current = false;
    blockedRef.current = false;
    permissionGrantedOnceRef.current = true;
    quickFailCountRef.current = 0;
    directDictateRef.current = true;
    forceBypassPauseRef.current = true;
    pendingQuestionRef.current = '';
    awakeUntilRef.current = Date.now() + 25000;
    setAwakeMode(true);
    updateCaption('Starting microphone — speak your question...');

    // If a previous SpeechRecognition instance is active (e.g. standby wake-word mode),
    // reuse it directly without tearing it down so we avoid Chrome's abort()/start() race!
    if (recognitionRef.current && listening) {
      updateCaption('Listening — speak your question...');
      return;
    }

    if (recognitionRef.current) {
      stopListener();
      restartTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) {
          startListener(true);
        }
      }, 160);
      return;
    }

    // Call startListener synchronously inside the click gesture so the native permission prompt fires reliably
    startListener(true);
  };

  if (compact) {
    const showActiveMic = listening || awakeMode;
    return (
      <div className="relative flex shrink-0 items-center justify-center">
        {awakeMode && (
          <span className="pointer-events-none absolute -inset-1 rounded-full bg-gradient-to-tr from-blue-500 via-indigo-500 to-violet-500 opacity-75 blur-sm animate-pulse" />
        )}
        <button
          type="button"
          onClick={handleOrbClick}
          title={
            awakeMode
              ? 'Listening — speak now (Click to send/finish)'
              : listening
                ? 'Wake word "ELISA" active — say "ELISA" or click for manual voice input'
                : paused
                  ? 'Paused while ELISA responds (Click to speak now)'
                  : 'Click to start voice input & enable "ELISA" wake word'
          }
          aria-label="ELISA wake-word and voice input microphone"
          className={`relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 via-indigo-600 to-violet-600 text-white shadow-md ring-2 transition-transform hover:scale-105 active:scale-95 ${
            awakeMode
              ? 'ring-cyan-300 scale-105'
              : listening
                ? 'ring-blue-200 dark:ring-indigo-400/60'
                : 'ring-white/80 opacity-90 dark:ring-slate-800'
          }`}
        >
          <span className="pointer-events-none absolute inset-0.5 rounded-full bg-[radial-gradient(circle_at_30%_25%,rgba(255,255,255,0.45),transparent_60%)]" />
          {showActiveMic ? (
            <Mic className={`relative h-4 w-4 drop-shadow ${awakeMode ? 'animate-pulse' : ''}`} />
          ) : (
            <MicOff className="relative h-4 w-4 opacity-95" />
          )}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center py-1.5 select-none">
      <div className="relative flex items-center justify-center">
        <span
          className={`pointer-events-none absolute -inset-2 rounded-full opacity-75 blur-md transition-all duration-500 ${
            awakeMode
              ? 'animate-pulse bg-gradient-to-tr from-blue-500 via-indigo-500 to-violet-500 scale-110'
              : listening
                ? 'bg-gradient-to-tr from-blue-400 via-indigo-500 to-violet-500 opacity-55'
                : 'bg-gradient-to-tr from-blue-400 via-indigo-500 to-violet-500 opacity-35'
          }`}
        />
        <span
          className={`pointer-events-none absolute -inset-1 rounded-full p-[2px] ${
            awakeMode
              ? 'bg-[conic-gradient(from_0deg,#38bdf8,#3b82f6,#6366f1,#8b5cf6,#38bdf8)] animate-[spin_3s_linear_infinite]'
              : 'bg-[conic-gradient(from_0deg,#38bdf8,#3b82f6,#6366f1,#8b5cf6,#38bdf8)] opacity-85'
          }`}
        />
        <button
          type="button"
          onClick={handleOrbClick}
          title='Say "ELISA" for hands-free voice input, or click for manual voice typing'
          aria-label="ELISA wake-word voice orb"
          className="relative z-10 flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 via-indigo-600 to-violet-600 text-white shadow-lg ring-2 ring-white/80 transition-transform hover:scale-105 active:scale-95 dark:ring-slate-900"
        >
          <span className="pointer-events-none absolute inset-1 rounded-full bg-[radial-gradient(circle_at_30%_25%,rgba(255,255,255,0.5),transparent_60%)]" />
          {listening || awakeMode ? (
            <Mic className={`relative h-5 w-5 drop-shadow ${awakeMode ? 'animate-pulse' : ''}`} />
          ) : (
            <MicOff className="relative h-5 w-5 opacity-95" />
          )}
        </button>
      </div>

      <span className="mt-1.5 max-w-xs truncate rounded-full bg-white/85 px-3 py-0.5 text-[11px] font-medium text-slate-600 shadow-xs ring-1 ring-slate-200/80 dark:bg-slate-900/85 dark:text-slate-300 dark:ring-slate-700/80">
        {liveCaption}
      </span>
    </div>
  );
};
