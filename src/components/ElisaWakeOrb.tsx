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

interface SpeechRecognitionAlt {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult:
    | ((event: {
        resultIndex: number;
        results: ArrayLike<{
          isFinal: boolean;
          0?: { transcript?: string };
        }>;
      }) => void)
    | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

// Match English & Hindi/Devanagari phonetic transcriptions of "ELISA"
// (note: \b does not work reliably with Devanagari characters, so use whitespace/start/end boundaries)
const WAKE_WORD_PATTERN =
  /(?:^|[\s,.;:!?'"()-])(?:(?:hey|ok|okay|hi|hello|सुनो|हे|ओके|हाय|हेलो)\s+)?(?:elisa|elisha|eliza|elissa|elysa|alisa|alisha|aleesa|aleesha|allisa|allisha|एलिसा|एलीसा|एलीशा|एलिशा|इलिसा|इलीसा|इलीशा|अलीसा|अलीशा|अलिसा|अलिशा|आलीशा|आलिशा)(?:$|[\s,.;:!?'"()-])/i;

const WAKE_STRIP_PATTERN =
  /(?:^|[\s,.;:!?'"()-])(?:(?:hey|ok|okay|hi|hello|सुनो|हे|ओके|हाय|हेलो)\s+)?(?:elisa|elisha|eliza|elissa|elysa|alisa|alisha|aleesa|aleesha|allisa|allisha|एलिसा|एलीसा|एलीशा|एलिशा|इलिसा|इलीसा|इलीशा|अलीसा|अलीशा|अलिसा|अलिशा|आलीशा|आलिशा)(?:[\s,.;:!?'"()-]+|$)/gi;

function extractAfterWakeWord(spoken: string): { matched: boolean; question: string } {
  if (!WAKE_WORD_PATTERN.test(spoken)) {
    return { matched: false, question: '' };
  }
  const cleaned = spoken
    .replace(WAKE_STRIP_PATTERN, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { matched: true, question: cleaned };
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
  const [liveCaption, setLiveCaption] = useState<string>('Say "ELISA" to activate voice');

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
    setLiveCaption(text);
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
        if (rec.abort) {
          rec.abort();
        } else {
          rec.stop();
        }
      } catch {
        // Ignore stop error
      }
    }
    if (mountedRef.current) {
      setListening(false);
    }
  }, [clearTimers]);

  const dispatchQuestion = useCallback(
    (rawQ: string) => {
      const clean = rawQ
        .replace(WAKE_STRIP_PATTERN, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
      if (!clean || clean.length < 2) return;
      const now = Date.now();
      if (
        lastSubmittedRef.current.text.toLowerCase() === clean.toLowerCase() &&
        now - lastSubmittedRef.current.at < 3500
      ) {
        return;
      }
      lastSubmittedRef.current = { text: clean, at: now };
      pendingQuestionRef.current = '';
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
      pendingQuestionRef.current = question;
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

  const startListener = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (!mountedRef.current || pausedRef.current || manualMuteRef.current || blockedRef.current) {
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
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = langRef.current === 'en' ? 'en-US' : 'hi-IN';

      recognition.onstart = () => {
        if (!mountedRef.current) return;
        startedAtRef.current = Date.now();
        permissionGrantedOnceRef.current = true;
        setListening(true);
        if (directDictateRef.current) {
          updateCaption('Manual voice input active — speak now');
        } else {
          updateCaption('Listening for wake word "ELISA"...');
        }
      };

      recognition.onresult = (event) => {
        if (!mountedRef.current || pausedRef.current) return;
        quickFailCountRef.current = 0;

        let latestInterim = '';
        let latestFinal = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const res = event.results[i];
          const text = (res[0]?.transcript ?? '').trim();
          if (!text) continue;
          if (res.isFinal) {
            latestFinal = `${latestFinal} ${text}`.trim();
          } else {
            latestInterim = `${latestInterim} ${text}`.trim();
          }
        }

        const spoken = latestFinal || latestInterim;
        if (!spoken) return;

        const wakeCheck = extractAfterWakeWord(spoken);
        const currentlyAwake = directDictateRef.current || Date.now() < awakeUntilRef.current;

        // STRICT WAKE-WORD GATE: Do NOT type or send anything until "ELISA" is heard
        // (unless the user explicitly clicked the mic button for manual voice input).
        if (wakeCheck.matched) {
          awakeUntilRef.current = Date.now() + 16000;
          setAwakeMode(true);
          if (wakeCheck.question.length >= 2) {
            onTranscriptRef.current(wakeCheck.question);
            updateCaption(`ELISA listening: "${wakeCheck.question}"`);
            if (latestFinal) {
              scheduleAutoSubmit(wakeCheck.question, 1600);
            }
          } else {
            updateCaption('ELISA activated — ask your question...');
          }
          return;
        }

        if (currentlyAwake) {
          // Extend active window while user is speaking their full question
          awakeUntilRef.current = Date.now() + 14000;
          const cleanSpoken = spoken.trim();
          if (cleanSpoken) {
            onTranscriptRef.current(cleanSpoken);
            updateCaption(`Typing: "${cleanSpoken}"`);
            if (latestFinal) {
              scheduleAutoSubmit(cleanSpoken, 1600);
            }
          }
        }
      };

      recognition.onerror = (ev) => {
        if (!mountedRef.current) return;
        const err = ev?.error || '';
        if (err === 'not-allowed' || err === 'service-not-allowed' || err === 'audio-capture') {
          blockedRef.current = true;
          recognitionRef.current = null;
          setListening(false);
          setAwakeMode(false);
          directDictateRef.current = false;
          updateCaption('Click blue mic once to allow microphone');
        }
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        if (!mountedRef.current) return;

        const elapsed = Date.now() - startedAtRef.current;
        if (elapsed < 900) {
          quickFailCountRef.current += 1;
        } else {
          quickFailCountRef.current = 0;
        }

        if (quickFailCountRef.current >= 3) {
          blockedRef.current = true;
          setListening(false);
          setAwakeMode(false);
          updateCaption('Click blue mic to enable "ELISA" wake word');
          return;
        }

        if (!pausedRef.current && !manualMuteRef.current && !blockedRef.current) {
          restartTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current) {
              startListener();
            }
          }, 900);
        } else {
          setListening(false);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      updateCaption('Click blue mic to enable "ELISA" wake word');
    }
  }, [scheduleAutoSubmit, updateCaption]);

  // Auto-enable continuous "ELISA" wake-word detection when microphone permission is granted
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
            // In Electron / browsers without permissions.query, attempt clean start once
            if (!pausedRef.current) {
              startListener();
            }
          });
      } else if (!pausedRef.current) {
        startListener();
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
    if (paused) {
      stopListener();
    } else if (
      permissionGrantedOnceRef.current &&
      !manualMuteRef.current &&
      !blockedRef.current &&
      !recognitionRef.current
    ) {
      restartTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current && !pausedRef.current) {
          startListener();
        }
      }, 650);
    }
  }, [paused, startListener, stopListener]);

  if (!supported) return null;

  const handleOrbClick = async () => {
    // If user is currently in manual dictation mode, stop manual dictation & return to wake-word standby
    if (listening && directDictateRef.current) {
      directDictateRef.current = false;
      setAwakeMode(false);
      awakeUntilRef.current = 0;
      if (pendingQuestionRef.current.trim().length >= 2) {
        dispatchQuestion(pendingQuestionRef.current);
      }
      updateCaption('Listening for wake word "ELISA"...');
      return;
    }

    // Request mic permission cleanly on user gesture if needed
    try {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      }
    } catch {
      blockedRef.current = true;
      setListening(false);
      updateCaption('Microphone permission denied');
      return;
    }

    // Enable manual voice input right away while keeping wake-word system unlocked
    manualMuteRef.current = false;
    blockedRef.current = false;
    permissionGrantedOnceRef.current = true;
    quickFailCountRef.current = 0;
    directDictateRef.current = true;
    awakeUntilRef.current = Date.now() + 20000;
    setAwakeMode(true);
    stopListener();
    startListener();
  };

  if (compact) {
    return (
      <div className="relative flex shrink-0 items-center justify-center">
        {awakeMode && (
          <span className="pointer-events-none absolute -inset-1 rounded-full bg-gradient-to-tr from-blue-500 via-indigo-500 to-violet-500 opacity-75 blur-sm animate-pulse" />
        )}
        <button
          type="button"
          onClick={() => void handleOrbClick()}
          title={
            awakeMode
              ? 'Listening to your question... (Click to finish)'
              : listening
                ? 'Wake word "ELISA" active — say "ELISA" or click for manual voice input'
                : 'Enable "ELISA" wake-word voice input'
          }
          aria-label="ELISA wake-word and voice input microphone"
          className={`relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 via-indigo-600 to-violet-600 text-white shadow-md ring-2 transition-transform hover:scale-105 active:scale-95 ${
            awakeMode
              ? 'ring-cyan-300 scale-105'
              : listening
                ? 'ring-blue-200 dark:ring-indigo-400/60'
                : 'ring-white/80 opacity-85 dark:ring-slate-800'
          }`}
        >
          <span className="pointer-events-none absolute inset-0.5 rounded-full bg-[radial-gradient(circle_at_30%_25%,rgba(255,255,255,0.45),transparent_60%)]" />
          {listening ? (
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
          onClick={() => void handleOrbClick()}
          title='Say "ELISA" for hands-free voice input, or click for manual voice typing'
          aria-label="ELISA wake-word voice orb"
          className="relative z-10 flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 via-indigo-600 to-violet-600 text-white shadow-lg ring-2 ring-white/80 transition-transform hover:scale-105 active:scale-95 dark:ring-slate-900"
        >
          <span className="pointer-events-none absolute inset-1 rounded-full bg-[radial-gradient(circle_at_30%_25%,rgba(255,255,255,0.5),transparent_60%)]" />
          {listening ? (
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
