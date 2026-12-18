import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import type { WorkspaceLanguage } from '../types/chat';

interface ElisaWakeOrbProps {
  workspaceLanguage: WorkspaceLanguage;
  paused?: boolean;
  onTranscriptToBox: (text: string) => void;
  onSubmitQuestion: (question: string) => void;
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

const WAKE_REGEX = /\b(?:hey\s+|ok\s+|hi\s+|hello\s+)?(?:elisa|elisha|alisa|alisha|एलिसा|इलिसा)\b[,:.\s]*/i;

export const ElisaWakeOrb: React.FC<ElisaWakeOrbProps> = ({
  workspaceLanguage,
  paused = false,
  onTranscriptToBox,
  onSubmitQuestion,
}) => {
  const [supported, setSupported] = useState(true);
  const [listening, setListening] = useState(false);
  const [awakeMode, setAwakeMode] = useState(false);
  const [liveCaption, setLiveCaption] = useState<string>('Tap AI circle or say "Elisa ..."');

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
  const lastSubmittedRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });

  const langRef = useRef(workspaceLanguage);
  const onTranscriptRef = useRef(onTranscriptToBox);
  const onSubmitRef = useRef(onSubmitQuestion);

  pausedRef.current = paused;
  langRef.current = workspaceLanguage;
  onTranscriptRef.current = onTranscriptToBox;
  onSubmitRef.current = onSubmitQuestion;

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
        rec.abort ? rec.abort() : rec.stop();
      } catch {
        // Ignore stop error
      }
    }
    if (mountedRef.current) {
      setListening(false);
    }
  }, [clearTimers]);

  const dispatchQuestion = useCallback((rawQ: string) => {
    const clean = rawQ.replace(WAKE_REGEX, '').trim();
    if (!clean || clean.length < 2) return;
    const now = Date.now();
    if (
      lastSubmittedRef.current.text.toLowerCase() === clean.toLowerCase() &&
      now - lastSubmittedRef.current.at < 3000
    ) {
      return;
    }
    lastSubmittedRef.current = { text: clean, at: now };
    onTranscriptRef.current(clean);
    setLiveCaption(`Sent: "${clean}"`);
    setAwakeMode(false);
    directDictateRef.current = false;
    awakeUntilRef.current = 0;
    onSubmitRef.current(clean);
  }, []);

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
      recognition.lang =
        langRef.current === 'en' ? 'en-IN' : 'hi-IN';

      recognition.onstart = () => {
        if (!mountedRef.current) return;
        startedAtRef.current = Date.now();
        setListening(true);
        if (directDictateRef.current) {
          setLiveCaption('Listening now... boliye');
        } else {
          setLiveCaption('Hands-free ready · Say "Elisa ..."');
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

        const hasWakeWord = WAKE_REGEX.test(spoken);
        const currentlyAwake = directDictateRef.current || Date.now() < awakeUntilRef.current;

        if (hasWakeWord) {
          awakeUntilRef.current = Date.now() + 14000;
          setAwakeMode(true);
          const afterWake = spoken.replace(WAKE_REGEX, '').trim();

          if (afterWake.length >= 2) {
            onTranscriptRef.current(afterWake);
            setLiveCaption(`Elisa sun rahi hai: "${afterWake}"`);
            if (latestFinal) {
              if (submitTimerRef.current) window.clearTimeout(submitTimerRef.current);
              submitTimerRef.current = window.setTimeout(() => {
                dispatchQuestion(afterWake);
              }, 700);
            }
          } else {
            setLiveCaption('Haan, boliye... aapka sawaal sun rahi hoon');
          }
        } else if (currentlyAwake) {
          onTranscriptRef.current(spoken);
          setLiveCaption(`"${spoken}"`);
          if (latestFinal) {
            if (submitTimerRef.current) window.clearTimeout(submitTimerRef.current);
            submitTimerRef.current = window.setTimeout(() => {
              dispatchQuestion(spoken);
            }, 700);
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
          setLiveCaption('Tap AI circle to allow microphone');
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

        // Stop thrashing if browser keeps closing recognition immediately (e.g. iframe mic restriction)
        if (quickFailCountRef.current >= 3) {
          blockedRef.current = true;
          setListening(false);
          setAwakeMode(false);
          setLiveCaption('Tap AI circle once to speak to Elisa');
          return;
        }

        if (!pausedRef.current && !manualMuteRef.current && !blockedRef.current) {
          restartTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current) {
              startListener();
            }
          }, 1200);
        } else {
          setListening(false);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setLiveCaption('Tap AI circle once to speak to Elisa');
    }
  }, [dispatchQuestion]);

  useEffect(() => {
    mountedRef.current = true;

    // Check mic permission quietly before auto-starting so we don't cause error loops
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          if (!mountedRef.current) return;
          if (status.state === 'granted' && !pausedRef.current) {
            startListener();
          } else {
            setLiveCaption('Tap AI circle once to enable "Elisa ..." voice');
          }
        })
        .catch(() => {
          setLiveCaption('Tap AI circle once to enable "Elisa ..." voice');
        });
    } else {
      setLiveCaption('Tap AI circle once to enable "Elisa ..." voice');
    }

    return () => {
      mountedRef.current = false;
      stopListener();
    };
  }, [startListener, stopListener]);

  useEffect(() => {
    if (paused) {
      stopListener();
    } else if (!manualMuteRef.current && !blockedRef.current && !recognitionRef.current) {
      // Resume only if already unlocked previously
      if (quickFailCountRef.current === 0 && listening) {
        startListener();
      }
    }
  }, [paused, listening, startListener, stopListener]);

  if (!supported) return null;

  const handleOrbClick = async () => {
    if (listening && directDictateRef.current) {
      manualMuteRef.current = true;
      directDictateRef.current = false;
      setAwakeMode(false);
      stopListener();
      setLiveCaption('Mic paused · Tap AI circle to speak');
      return;
    }

    // Request real browser mic access cleanly on user click so recognition never flickers/fails
    try {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      }
    } catch {
      blockedRef.current = true;
      setListening(false);
      setLiveCaption('Microphone blocked in browser settings');
      return;
    }

    manualMuteRef.current = false;
    blockedRef.current = false;
    quickFailCountRef.current = 0;
    directDictateRef.current = true;
    awakeUntilRef.current = Date.now() + 20000;
    setAwakeMode(true);
    stopListener();
    startListener();
  };

  return (
    <div className="flex flex-col items-center justify-center py-1.5 select-none">
      <div className="relative flex items-center justify-center">
        <span
          className={`pointer-events-none absolute -inset-2 rounded-full opacity-75 blur-md transition-all duration-500 ${
            awakeMode
              ? 'animate-pulse bg-gradient-to-tr from-cyan-400 via-fuchsia-500 to-amber-400 scale-110'
              : listening
                ? 'bg-gradient-to-tr from-sky-400 via-violet-500 to-pink-500 opacity-55'
                : 'bg-gradient-to-tr from-cyan-400 via-violet-500 to-fuchsia-500 opacity-45'
          }`}
        />
        <span
          className={`pointer-events-none absolute -inset-1 rounded-full p-[2px] ${
            listening
              ? 'bg-[conic-gradient(from_0deg,#06b6d4,#8b5cf6,#ec4899,#f59e0b,#10b981,#06b6d4)] animate-[spin_5s_linear_infinite]'
              : 'bg-[conic-gradient(from_0deg,#06b6d4,#8b5cf6,#ec4899,#f59e0b,#10b981,#06b6d4)] opacity-85'
          }`}
        />
        <button
          type="button"
          onClick={() => void handleOrbClick()}
          title="Colorful AI Voice Circle — tap once, then speak or say 'Elisa ...'"
          aria-label="Colorful AI hands-free voice orb"
          className="relative z-10 flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-cyan-500 via-indigo-600 to-fuchsia-600 text-white shadow-lg ring-2 ring-white/80 transition-transform hover:scale-105 active:scale-95 dark:ring-slate-900"
        >
          <span className="pointer-events-none absolute inset-1 rounded-full bg-[radial-gradient(circle_at_30%_25%,rgba(255,255,255,0.55),transparent_60%)]" />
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
