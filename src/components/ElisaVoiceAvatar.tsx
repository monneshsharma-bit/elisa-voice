import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Disc3,
  Edit3,
  Mic,
  MicOff,
  Music,
  Radio,
  Send,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AvatarSettings, WorkspaceLanguage } from '../types/chat';
import {
  WOMAN_PORTRAITS,
  WomanPortraitProfile,
  formatAvatarGreeting,
  getSkinTonePreset,
  speakWithElisaVoice,
} from '../lib/avatarSettings';
import {
  MelodyController,
  SongMood,
  findBuiltInSong,
  getMoodMelody,
  getRandomIdleSong,
  getElisaVocalAmplitude,
  parseCircleAvatarInput,
  parseElisaVoiceCommand,
  setElisaVocalAmplitude,
  startSoftMelody,
  startStudioSingingTrack,
} from '../lib/elisaSinging';
import { buildMasterSongWavMix } from '../lib/wavSongBuilder';
import { AvatarSettingsPanel } from './AvatarSettingsPanel';
import { apiUrl, extractUserName, isPersonalizedUserName } from '../lib/nameExtractor';
import { Elisa3DAvatarCanvas } from './Elisa3DAvatarCanvas';
import { GeminiLiveController, connectGeminiLiveVoice } from '../lib/geminiLiveClient';
import { getAuthHeaders } from '../lib/firebase';

interface RealWomanPortraitProps {
  portrait: WomanPortraitProfile;
  previousPortrait?: WomanPortraitProfile;
  skinTone: AvatarSettings['skinTone'];
  isSpeaking: boolean;
  isSinging: boolean;
  isListening: boolean;
  variant: 'stage' | 'circle';
  className?: string;
}

const RealWomanPortrait: React.FC<RealWomanPortraitProps> = ({
  portrait,
  previousPortrait,
  skinTone,
  isSpeaking,
  isSinging,
  isListening,
  variant,
  className = '',
}) => {
  const skinPreset = getSkinTonePreset(skinTone);
  const auraRef = useRef<HTMLDivElement | null>(null);
  const photoWrapRef = useRef<HTMLDivElement | null>(null);
  const [loadedId, setLoadedId] = useState<string>(portrait.id);

  useEffect(() => {
    setLoadedId('');
  }, [portrait.id]);

  useEffect(() => {
    let rafId = 0;
    const start = performance.now();

    const tick = (now: number) => {
      const t = (now - start) / 1000;
      const amp = getElisaVocalAmplitude();
      const activeMotion = isSinging ? 1 : isSpeaking ? 0.75 : isListening ? 0.35 : 0.14;
      const breathe = 1 + Math.sin(t * 1.45) * 0.012 + amp * 0.032 * activeMotion;
      const sway = isSinging ? Math.sin(t * 1.1) * (0.65 + amp * 1.1) : isSpeaking ? Math.sin(t * 0.9) * 0.45 : 0;

      if (photoWrapRef.current) {
        photoWrapRef.current.style.transform = `scale(${breathe.toFixed(4)}) rotate(${sway.toFixed(2)}deg)`;
      }
      if (auraRef.current) {
        const glow = Math.min(0.9, 0.15 + amp * 0.75);
        auraRef.current.style.opacity = isSinging || isSpeaking || isListening ? glow.toFixed(2) : '0';
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isListening, isSinging, isSpeaking]);

  const isCircle = variant === 'circle';
  const showCurrent = loadedId === portrait.id;

  return (
    <div className={`relative overflow-hidden bg-slate-900 select-none ${className}`}>
      <div
        ref={photoWrapRef}
        className="relative h-full w-full transition-transform duration-150 will-change-transform"
      >
        {previousPortrait && previousPortrait.id !== portrait.id && (
          <img
            src={previousPortrait.image}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className={`absolute inset-0 h-full w-full object-cover object-top ${skinPreset.imgFilterClass}`}
          />
        )}
        <img
          key={portrait.id}
          src={portrait.image}
          alt={portrait.name}
          referrerPolicy="no-referrer"
          onLoad={() => setLoadedId(portrait.id)}
          className={`relative h-full w-full object-cover object-top transition-opacity duration-700 ${
            showCurrent ? 'opacity-100' : 'opacity-0'
          } ${skinPreset.imgFilterClass}`}
        />
        {skinPreset.tintOverlayClass !== 'bg-transparent' && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 ${skinPreset.tintOverlayClass}`}
          />
        )}
      </div>

      {!isCircle && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/70 via-transparent to-slate-950/15"
        />
      )}

      <div
        ref={auraRef}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-150 ${
          isSinging
            ? 'ring-2 ring-inset ring-amber-400/80 shadow-[inset_0_0_24px_rgba(251,191,36,0.35)]'
            : 'ring-2 ring-inset ring-sky-400/75 shadow-[inset_0_0_20px_rgba(56,189,248,0.3)]'
        }`}
        style={{ opacity: 0 }}
      />

      {!isCircle && isSinging && (
        <div className="pointer-events-none absolute right-2.5 top-2.5 flex items-end gap-0.5 rounded-full bg-slate-950/75 px-2 py-1 backdrop-blur-xs">
          <span className="h-2.5 w-0.5 animate-pulse rounded-full bg-amber-300" />
          <span className="h-3.5 w-0.5 animate-bounce rounded-full bg-amber-400" />
          <span className="h-2 w-0.5 animate-pulse rounded-full bg-amber-300" />
        </div>
      )}
    </div>
  );
};

interface ElisaVoiceAvatarProps {
  open?: boolean;
  onClose?: () => void;
  userName: string;
  sidebarOpen?: boolean;
  isStreaming: boolean;
  speechOutputEnabled: boolean;
  latestAssistantReply?: string;
  workspaceLanguage?: WorkspaceLanguage;
  avatarSettings: AvatarSettings;
  onUpdateAvatarSettings: (next: AvatarSettings) => void;
  onUpdateUserName: (name: string) => void;
  onAskVoicePrompt: (prompt: string) => void;
  onOpenSongStudio: () => void;
  externalSinging?: boolean;
}

interface SpeechRecognitionAlternative {
  transcript: string;
}

interface SpeechRecognitionResultItem extends ArrayLike<SpeechRecognitionAlternative> {
  isFinal?: boolean;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<SpeechRecognitionResultItem> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const IDLE_SING_DELAY_MS = 22_000;

export const ElisaVoiceAvatar: React.FC<ElisaVoiceAvatarProps> = ({
  open = true,
  onClose,
  userName,
  isStreaming,
  speechOutputEnabled,
  latestAssistantReply,
  workspaceLanguage = 'auto',
  avatarSettings,
  onUpdateAvatarSettings,
  onUpdateUserName,
  onAskVoicePrompt,
  onOpenSongStudio,
  externalSinging = false,
}) => {
  const hasName = isPersonalizedUserName(userName);

  const [panelOpen, setPanelOpen] = useState<boolean>(open);
  const [stageView, setStageView] = useState<'3d' | 'portrait'>('3d');
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [editingName, setEditingName] = useState<boolean>(false);
  const [nameDraft, setNameDraft] = useState<string>(() => (hasName ? userName : ''));
  const [commandInput, setCommandInput] = useState<string>('');
  const [personaIndex, setPersonaIndex] = useState<number>(0);

  const [voiceMode, setVoiceMode] = useState<'idle' | 'name' | 'question' | 'watch' | 'convo' | 'gemini-live'>('idle');
  const [handsFreeWatch, setHandsFreeWatch] = useState<boolean>(false);
  const [convoActive, setConvoActive] = useState<boolean>(false);
  const [liveStatus, setLiveStatus] = useState<'off' | 'connecting' | 'ready'>('off');
  const [liveTranscriptIn, setLiveTranscriptIn] = useState<string>('');
  const [liveTranscriptOut, setLiveTranscriptOut] = useState<string>('');
  const [micMuted, setMicMuted] = useState<boolean>(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isSinging, setIsSinging] = useState(false);
  const [shushed, setShushed] = useState(false);
  const [currentSongTitle, setCurrentSongTitle] = useState<string | null>(null);
  const [currentLyric, setCurrentLyric] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [voiceQuestionPending, setVoiceQuestionPending] = useState(false);

  const [prevPersonaIndex, setPrevPersonaIndex] = useState<number>(0);

  const rotateToNextPortrait = useCallback(() => {
    setPersonaIndex((prev) => {
      setPrevPersonaIndex(prev);
      return (prev + 1) % WOMAN_PORTRAITS.length;
    });
  }, []);

  // Rotate real adult woman portrait automatically every 10 seconds so each switch shows a brand-new woman
  useEffect(() => {
    const timer = window.setInterval(() => {
      rotateToNextPortrait();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [rotateToNextPortrait]);

  const activePortrait = WOMAN_PORTRAITS[personaIndex % WOMAN_PORTRAITS.length];
  const previousPortrait = WOMAN_PORTRAITS[prevPersonaIndex % WOMAN_PORTRAITS.length];
  const combinedSinging = isSinging || externalSinging;

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const liveClientRef = useRef<GeminiLiveController | null>(null);
  const melodyRef = useRef<MelodyController | null>(null);
  const vocalAudioRef = useRef<HTMLAudioElement | null>(null);
  const vocalWavUrlRef = useRef<string | null>(null);
  const quotaBlockedRef = useRef<boolean>(false);
  const lyricTimerRef = useRef<number | null>(null);
  const singSessionRef = useRef<number>(0);
  const lastSongIdRef = useRef<string | undefined>(undefined);
  const autoGreetedRef = useRef(false);
  const hasInteractedRef = useRef(false);
  const lastActivityAtRef = useRef<number>(Date.now());
  const lastSpokenReplyRef = useRef<string>('');
  const handsFreeWatchRef = useRef<boolean>(false);
  const convoActiveRef = useRef<boolean>(false);
  const micMutedRef = useRef<boolean>(false);
  const startVoiceListenRef = useRef<((mode: 'name' | 'question' | 'watch' | 'convo') => void) | null>(null);
  const shushedRef = useRef<boolean>(false);
  const isSingingRef = useRef<boolean>(false);
  const isSpeakingRef = useRef<boolean>(false);

  useEffect(() => {
    handsFreeWatchRef.current = handsFreeWatch;
  }, [handsFreeWatch]);

  useEffect(() => {
    convoActiveRef.current = convoActive;
  }, [convoActive]);

  useEffect(() => {
    micMutedRef.current = micMuted;
  }, [micMuted]);

  useEffect(() => {
    shushedRef.current = shushed;
  }, [shushed]);

  useEffect(() => {
    isSingingRef.current = isSinging;
  }, [isSinging]);

  useEffect(() => {
    isSpeakingRef.current = isSpeaking;
  }, [isSpeaking]);

  useEffect(() => {
    const audioEl = vocalAudioRef.current;
    if (!audioEl) return;
    const clampedRate = Math.min(1.5, Math.max(0.5, avatarSettings.speechSpeed || 1));
    audioEl.playbackRate = clampedRate;
    audioEl.defaultPlaybackRate = clampedRate;
    audioEl.preservesPitch = true;
    const vendorAudio = audioEl as HTMLAudioElement & {
      mozPreservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    vendorAudio.mozPreservesPitch = true;
    vendorAudio.webkitPreservesPitch = true;
  }, [avatarSettings.speechSpeed, isSinging]);

  const greetingText = hasName
    ? formatAvatarGreeting(avatarSettings.greetingPhrase, userName)
    : 'Hi, aapka naam kya hai?';

  const markUserActivity = useCallback(() => {
    hasInteractedRef.current = true;
    lastActivityAtRef.current = Date.now();
  }, []);

  // Stop singing + continuous music + vocal audio immediately
  const stopSinging = useCallback((notice?: string) => {
    singSessionRef.current += 1;
    if (lyricTimerRef.current !== null) {
      window.clearInterval(lyricTimerRef.current);
      lyricTimerRef.current = null;
    }
    if (vocalAudioRef.current) {
      try {
        vocalAudioRef.current.pause();
        vocalAudioRef.current.onended = null;
        vocalAudioRef.current.ontimeupdate = null;
        vocalAudioRef.current.onerror = null;
        vocalAudioRef.current.src = '';
      } catch {
        // Ignore cleanup error
      }
      vocalAudioRef.current = null;
    }
    if (vocalWavUrlRef.current) {
      URL.revokeObjectURL(vocalWavUrlRef.current);
      vocalWavUrlRef.current = null;
    }
    setElisaVocalAmplitude(0);
    melodyRef.current?.stop();
    melodyRef.current = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSinging(false);
    setIsSpeaking(false);
    setCurrentSongTitle(null);
    setCurrentLyric(null);
    lastActivityAtRef.current = Date.now();
    if (notice) {
      setVoiceNotice(notice);
    }
  }, []);

  // Shush / Silent mode ("Alisa chup ho jao")
  const shushElisa = useCallback(() => {
    stopSinging('Shant ho gayi hoon 🤫 (Wapas bolne ke liye "Elisa bolo" ya Mic dabayein)');
    setShushed(true);
    setVoiceQuestionPending(false);
  }, [stopSinging]);

  const speakText = useCallback(
    (text: string, overrideSpeed?: number) => {
      if (shushedRef.current && overrideSpeed === undefined) return;
      if (!speechOutputEnabled && overrideSpeed === undefined) return;
      // Pause live recognition during TTS output to prevent speaker echo feedback loops
      if (convoActiveRef.current || voiceMode === 'question') {
        try {
          recognitionRef.current?.stop();
        } catch {
          // Ignore stop race
        }
      }
      stopSinging();
      speakWithElisaVoice(
        text,
        overrideSpeed ?? avatarSettings.speechSpeed,
        {
          onStart: () => setIsSpeaking(true),
          onEnd: () => {
            setIsSpeaking(false);
            lastActivityAtRef.current = Date.now();
            if (
              convoActiveRef.current &&
              !micMutedRef.current &&
              !shushedRef.current
            ) {
              window.setTimeout(() => {
                if (convoActiveRef.current && !micMutedRef.current && !isSpeakingRef.current) {
                  startVoiceListenRef.current?.('convo');
                }
              }, 380);
            }
          },
        },
        {
          preferredVoiceURI: avatarSettings.preferredVoiceURI,
          voiceLanguage: avatarSettings.voiceLanguage,
        }
      );
    },
    [
      avatarSettings.preferredVoiceURI,
      avatarSettings.speechSpeed,
      avatarSettings.voiceLanguage,
      speechOutputEnabled,
      stopSinging,
      voiceMode,
    ]
  );

  // Sing a complete song using an original female studio singing voice mixed with stereo instruments
  const playSongLines = useCallback(
    async (song: {
      id?: string;
      title: string;
      mood?: SongMood;
      lines: string[];
      notes: number[];
      stepMs: number;
      lang?: string;
    }) => {
      stopSinging();
      setShushed(false);
      setVoiceNotice(null);

      const sessionId = singSessionRef.current;
      if (song.id) {
        lastSongIdRef.current = song.id;
      }

      setIsSinging(true);
      setCurrentSongTitle(song.title);
      setCurrentLyric(`♪ Female studio voice taiyar ho rahi hai — ${song.lines[0] ?? ''}`);
      melodyRef.current = startSoftMelody(song.notes, song.stepMs);

      if (!speechOutputEnabled) {
        let idx = 0;
        lyricTimerRef.current = window.setInterval(() => {
          if (singSessionRef.current !== sessionId) return;
          idx += 1;
          if (idx >= song.lines.length) {
            stopSinging();
            return;
          }
          setCurrentLyric(song.lines[idx]);
        }, 3200);
        return;
      }

      try {
        const authHeaders = await getAuthHeaders();
        const res = await fetch(apiUrl('/api/song-audio'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            title: song.title,
            mood: song.mood ?? 'romantic',
            lang: song.lang ?? 'hi-IN',
            lines: song.lines,
            voiceGender: 'female',
          }),
        });

        if (singSessionRef.current !== sessionId || shushedRef.current) return;

        const payload = (await res.json().catch(() => ({}))) as {
          audioBase64?: string;
          mimeType?: string;
          error?: string;
          code?: string;
        };

        if (!res.ok || !payload.audioBase64) {
          if (res.status === 429 || payload.code === 'QUOTA_EXCEEDED') {
            quotaBlockedRef.current = true;
          }
          stopSinging(
            payload.error ||
              'Original female singing voice abhi load nahi ho payi — Song Studio ya server connection check karein.'
          );
          return;
        }

        quotaBlockedRef.current = false;
        if (singSessionRef.current !== sessionId || shushedRef.current) return;

        // Build clean pitch-preserved studio stereo WAV mix with authentic woman singing vocals
        try {
          const mixed = await buildMasterSongWavMix({
            vocalAudioBase64: payload.audioBase64,
            notes: song.notes,
            stepMs: song.stepMs,
            mood: song.mood ?? 'romantic',
          });

          if (singSessionRef.current !== sessionId || shushedRef.current) {
            URL.revokeObjectURL(mixed.wavUrl);
            return;
          }

          melodyRef.current?.stop();
          melodyRef.current = null;
          setCurrentLyric(song.lines[0] ?? '♪ ♪ ♪');

          if (vocalWavUrlRef.current) {
            URL.revokeObjectURL(vocalWavUrlRef.current);
          }
          vocalWavUrlRef.current = mixed.wavUrl;

          const audioEl = new Audio(mixed.wavUrl);
          const safeRate = Math.min(1.5, Math.max(0.5, avatarSettings.speechSpeed || 1));
          audioEl.playbackRate = safeRate;
          audioEl.defaultPlaybackRate = safeRate;
          audioEl.preservesPitch = true;
          const vendorAudio = audioEl as HTMLAudioElement & {
            mozPreservesPitch?: boolean;
            webkitPreservesPitch?: boolean;
          };
          vendorAudio.mozPreservesPitch = true;
          vendorAudio.webkitPreservesPitch = true;

          audioEl.ontimeupdate = () => {
            if (singSessionRef.current !== sessionId) return;
            const t = audioEl.currentTime;
            const totalDur = Math.max(1, mixed.durationSec);
            const prog = Math.min(0.999, Math.max(0, t / totalDur));
            const lineIdx = Math.min(song.lines.length - 1, Math.floor(prog * song.lines.length));
            setCurrentLyric(song.lines[lineIdx]);
            const envIdx = Math.floor(t * 20);
            setElisaVocalAmplitude(mixed.amplitudeEnvelope[envIdx] ?? 0);
          };

          audioEl.onended = () => {
            if (singSessionRef.current === sessionId) {
              stopSinging();
            }
          };

          audioEl.onerror = () => {
            if (singSessionRef.current === sessionId) {
              stopSinging('Audio playback me issue aaya — dobara try karein.');
            }
          };

          vocalAudioRef.current = audioEl;
          await audioEl.play();
          return;
        } catch {
          if (singSessionRef.current !== sessionId || shushedRef.current) return;
          melodyRef.current?.stop();
          setCurrentLyric(song.lines[0] ?? '♪ ♪ ♪');

          melodyRef.current = startStudioSingingTrack({
            audioBase64: payload.audioBase64,
            notes: song.notes,
            stepMs: song.stepMs,
            speed: avatarSettings.speechSpeed,
            mood: song.mood ?? 'romantic',
            onProgress: (progress) => {
              if (singSessionRef.current !== sessionId) return;
              const idx = Math.min(song.lines.length - 1, Math.floor(progress * song.lines.length));
              setCurrentLyric(song.lines[idx]);
            },
            onEnded: () => {
              if (singSessionRef.current === sessionId) {
                stopSinging();
              }
            },
            onVocalFailure: () => {
              if (singSessionRef.current === sessionId) {
                stopSinging('Female vocal playback start nahi ho payi — Song Studio me Play dabayein.');
              }
            },
          });
        }
      } catch {
        if (singSessionRef.current === sessionId) {
          stopSinging('Internet ya server connection check karein — female singing voice load nahi ho payi.');
        }
      }
    },
    [avatarSettings.speechSpeed, speechOutputEnabled, stopSinging]
  );

  // Sing ANY song requested by the user (built-in library OR AI-fetched lyrics)
  const singSongByQuery = useCallback(
    async (query: string) => {
      markUserActivity();
      setShushed(false);
      const cleanQuery = query.trim();
      const builtIn = cleanQuery
        ? findBuiltInSong(cleanQuery, lastSongIdRef.current)
        : getRandomIdleSong(lastSongIdRef.current);
      if (builtIn) {
        void playSongLines(builtIn);
        return;
      }

      stopSinging();
      setIsSinging(true);
      setCurrentSongTitle(`Preparing "${cleanQuery}"...`);
      setCurrentLyric('♪ Sur aur lyrics taiyar ho rahe hain...');

      const sessionId = singSessionRef.current;

      try {
        const authHeaders = await getAuthHeaders();
        const res = await fetch(apiUrl('/api/song'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            query: cleanQuery,
            userName: hasName ? userName : undefined,
          }),
        });
        if (!res.ok) throw new Error('Song lookup failed');
        const data = (await res.json()) as {
          title?: string;
          mood?: SongMood;
          lang?: string;
          lines?: string[];
        };
        if (singSessionRef.current !== sessionId) return;
        const lines = Array.isArray(data.lines) && data.lines.length > 0 ? data.lines : null;
        if (!lines) throw new Error('No lyrics returned');

        const songMood = data.mood ?? 'romantic';
        const melody = getMoodMelody(songMood);
        void playSongLines({
          title: data.title || cleanQuery,
          mood: songMood,
          lines,
          notes: melody.notes,
          stepMs: melody.stepMs,
          lang: data.lang || 'hi-IN',
        });
      } catch {
        if (singSessionRef.current !== sessionId) return;
        const fallback = getRandomIdleSong(lastSongIdRef.current);
        void playSongLines({
          ...fallback,
          title: cleanQuery || fallback.title,
          lines: [
            `Aapke liye gaati hoon aaj "${cleanQuery}",`,
            ...fallback.lines.slice(0, 3),
          ],
        });
      }
    },
    [hasName, markUserActivity, playSongLines, stopSinging, userName]
  );

  // Unified command / prompt handler for voice & text
  const handleCommandOrPrompt = useCallback(
    (rawInput: string, source: 'voice' | 'text' | 'circle' = 'voice') => {
      const trimmed = rawInput.trim();
      if (!trimmed) return;
      markUserActivity();

      const cmd =
        source === 'circle' ? parseCircleAvatarInput(trimmed) : parseElisaVoiceCommand(trimmed);
      if (cmd.type === 'shush') {
        shushElisa();
        return;
      }
      if (cmd.type === 'stop_song') {
        shushElisa();
        return;
      }
      if (cmd.type === 'resume') {
        setShushed(false);
        setVoiceNotice(null);
        speakText(hasName ? `Ji ${userName}, batao kya help kar sakti hu?` : 'Ji, batao kya help karu?');
        return;
      }
      if (cmd.type === 'sing') {
        void singSongByQuery(cmd.songQuery);
        return;
      }

      if (source === 'voice' || source === 'text' || source === 'circle') {
        setShushed(false);
        setVoiceQuestionPending(true);
        onAskVoicePrompt(trimmed);
      }
    },
    [hasName, markUserActivity, onAskVoicePrompt, shushElisa, singSongByQuery, speakText, userName]
  );

  // Listen for voice/song commands triggered from the main chat Composer too
  useEffect(() => {
    const onExternalCommand = (e: Event) => {
      const custom = e as CustomEvent<{ text?: string }>;
      if (custom.detail?.text) {
        handleCommandOrPrompt(custom.detail.text, 'text');
      }
    };
    window.addEventListener('elisa:voice-command', onExternalCommand);
    return () => window.removeEventListener('elisa:voice-command', onExternalCommand);
  }, [handleCommandOrPrompt]);

  // Trigger natural initial greeting on first user gesture so browser audio policy allows playback
  useEffect(() => {
    const recordActivity = () => {
      markUserActivity();
      if (!autoGreetedRef.current && speechOutputEnabled && !shushedRef.current) {
        autoGreetedRef.current = true;
        speakText(greetingText);
      }
    };

    window.addEventListener('pointerdown', recordActivity, { passive: true });
    window.addEventListener('keydown', recordActivity, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', recordActivity);
      window.removeEventListener('keydown', recordActivity);
    };
  }, [greetingText, markUserActivity, speakText, speechOutputEnabled]);

  // Free-time auto-singing when user is idle
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (!hasInteractedRef.current || quotaBlockedRef.current) return;
      if (!avatarSettings.autoSingInFreeTime || !speechOutputEnabled) return;
      if (shushedRef.current || isStreaming || isSingingRef.current || isSpeakingRef.current) return;
      if (voiceMode !== 'idle' || editingName || settingsOpen) return;

      const idleMs = Date.now() - lastActivityAtRef.current;
      if (idleMs >= IDLE_SING_DELAY_MS) {
        const song = getRandomIdleSong(lastSongIdRef.current);
        void playSongLines(song);
      }
    }, 4500);

    return () => window.clearInterval(interval);
  }, [
    avatarSettings.autoSingInFreeTime,
    editingName,
    isStreaming,
    playSongLines,
    settingsOpen,
    speechOutputEnabled,
    voiceMode,
  ]);

  // Speak back when the user asked a voice question via Elisa's round avatar
  useEffect(() => {
    if (!voiceQuestionPending || isStreaming || !latestAssistantReply) return;
    if (lastSpokenReplyRef.current === latestAssistantReply) return;
    lastSpokenReplyRef.current = latestAssistantReply;
    setVoiceQuestionPending(false);
    if (!shushedRef.current) {
      speakText(latestAssistantReply);
    }
  }, [voiceQuestionPending, isStreaming, latestAssistantReply, speakText]);

  useEffect(() => {
    if (hasName) {
      setNameDraft(userName);
    }
  }, [hasName, userName]);

  useEffect(() => {
    setPanelOpen(open);
  }, [open]);

  useEffect(() => {
    liveClientRef.current?.setLanguage(workspaceLanguage);
  }, [workspaceLanguage]);

  useEffect(() => {
    return () => {
      handsFreeWatchRef.current = false;
      recognitionRef.current?.stop();
      liveClientRef.current?.disconnect();
      liveClientRef.current = null;
      if (lyricTimerRef.current !== null) {
        window.clearInterval(lyricTimerRef.current);
      }
      if (vocalAudioRef.current) {
        try {
          vocalAudioRef.current.pause();
          vocalAudioRef.current.src = '';
        } catch {
          // Ignore
        }
      }
      if (vocalWavUrlRef.current) {
        URL.revokeObjectURL(vocalWavUrlRef.current);
        vocalWavUrlRef.current = null;
      }
      melodyRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const submitNameValue = useCallback(
    (rawValue: string) => {
      markUserActivity();
      const extracted = extractUserName(rawValue);
      if (!extracted) {
        setVoiceNotice('Kripya apna naam batayein.');
        return;
      }
      setVoiceNotice(null);
      setEditingName(false);
      setShushed(false);
      onUpdateUserName(extracted);
      autoGreetedRef.current = true;
      speakText(formatAvatarGreeting(avatarSettings.greetingPhrase, extracted));
    },
    [avatarSettings.greetingPhrase, markUserActivity, onUpdateUserName, speakText]
  );

  const startVoiceListen = useCallback(
    (mode: 'name' | 'question' | 'watch' | 'convo') => {
      markUserActivity();
      if (micMutedRef.current && mode === 'convo') {
        setVoiceNotice('Mic is muted — tap Unmute to continue listening.');
        return;
      }

      if (mode !== 'watch' && mode !== 'convo' && voiceMode !== 'idle') {
        setHandsFreeWatch(false);
        setConvoActive(false);
        convoActiveRef.current = false;
        recognitionRef.current?.stop();
        setVoiceMode('idle');
        return;
      }

      const win = window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionInstance;
        webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
      };
      const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

      if (!SpeechRec) {
        setVoiceNotice('Voice mic requires Chrome, Edge, or Desktop app runtime.');
        setHandsFreeWatch(false);
        setConvoActive(false);
        convoActiveRef.current = false;
        return;
      }

      try {
        // Barge-in interruption: stop current AI speaking or singing cleanly before listening
        if (mode !== 'watch') {
          stopSinging();
        }
        setVoiceNotice(null);

        try {
          recognitionRef.current?.stop();
        } catch {
          // Ignore prior session stop
        }

        const rec = new SpeechRec();
        rec.continuous = mode === 'watch';
        rec.interimResults = true;
        rec.lang =
          avatarSettings.voiceLanguage === 'hi-IN'
            ? 'hi-IN'
            : avatarSettings.voiceLanguage === 'en-US'
              ? 'en-US'
              : 'en-IN';

        let lastInterimHandled = '';

        rec.onresult = (event) => {
          // Echo guard: ignore microphone input while TTS/audio is actively playing
          if ((isSpeakingRef.current || isSingingRef.current) && mode !== 'watch') {
            return;
          }

          let fullTranscript = '';
          let hasFinal = false;
          for (let i = 0; i < event.results.length; i += 1) {
            const resItem = event.results[i];
            const piece = resItem?.[0]?.transcript ?? '';
            if (resItem?.isFinal) {
              hasFinal = true;
              fullTranscript = piece.trim();
            } else if (!hasFinal) {
              fullTranscript += `${piece} `;
            }
          }
          const transcript = fullTranscript.trim();
          if (!transcript) return;

          // Instant interrupt on interim speech ("Elisa stop" / "Alisa chup ho jao")
          const quickCmd = parseElisaVoiceCommand(transcript);
          if (
            (quickCmd.type === 'shush' || quickCmd.type === 'stop_song') &&
            transcript !== lastInterimHandled
          ) {
            lastInterimHandled = transcript;
            if (quickCmd.type === 'shush') {
              setConvoActive(false);
              convoActiveRef.current = false;
              shushElisa();
            } else {
              stopSinging('Gaana band kar diya! ♪');
            }
            if (mode !== 'watch') {
              rec.stop();
            }
            return;
          }

          if (!hasFinal) return;

          if (mode === 'name') {
            setNameDraft(transcript);
            submitNameValue(transcript);
            rec.stop();
          } else if (mode === 'question' || mode === 'convo') {
            handleCommandOrPrompt(transcript, 'voice');
            rec.stop();
          } else if (mode === 'watch') {
            if (quickCmd.type === 'sing' || quickCmd.type === 'resume') {
              handleCommandOrPrompt(transcript, 'voice');
            }
          }
        };

        rec.onerror = () => {
          if (mode === 'watch') {
            setHandsFreeWatch(false);
          }
          if (mode === 'convo') {
            setConvoActive(false);
            convoActiveRef.current = false;
          }
          setVoiceMode('idle');
          setVoiceNotice('Mic permission allow karein ya neeche command likhein.');
        };

        rec.onend = () => {
          if (mode === 'watch' && handsFreeWatchRef.current) {
            window.setTimeout(() => {
              if (handsFreeWatchRef.current) {
                try {
                  rec.start();
                } catch {
                  setHandsFreeWatch(false);
                  setVoiceMode('idle');
                }
              }
            }, 450);
          } else {
            setVoiceMode('idle');
          }
        };

        recognitionRef.current = rec;
        setVoiceMode(mode);
        rec.start();
      } catch {
        setHandsFreeWatch(false);
        setConvoActive(false);
        convoActiveRef.current = false;
        setVoiceMode('idle');
        setVoiceNotice('Voice start karne me issue aaya, neeche type karein.');
      }
    },
    [
      avatarSettings.voiceLanguage,
      handleCommandOrPrompt,
      markUserActivity,
      shushElisa,
      stopSinging,
      submitNameValue,
      voiceMode,
    ]
  );

  useEffect(() => {
    startVoiceListenRef.current = startVoiceListen;
  }, [startVoiceListen]);

  const toggleHandsFreeWatch = () => {
    if (handsFreeWatch) {
      setHandsFreeWatch(false);
      handsFreeWatchRef.current = false;
      recognitionRef.current?.stop();
      setVoiceMode('idle');
      return;
    }
    setConvoActive(false);
    convoActiveRef.current = false;
    setHandsFreeWatch(true);
    handsFreeWatchRef.current = true;
    startVoiceListen('watch');
  };

  const stopGeminiLive = useCallback(() => {
    liveClientRef.current?.disconnect();
    liveClientRef.current = null;
    setLiveStatus('off');
    setVoiceMode('idle');
    setConvoActive(false);
    convoActiveRef.current = false;
  }, []);

  const toggleConvoMode = async () => {
    if (convoActive || liveStatus !== 'off') {
      stopGeminiLive();
      recognitionRef.current?.stop();
      return;
    }

    stopSinging();
    setHandsFreeWatch(false);
    handsFreeWatchRef.current = false;
    setMicMuted(false);
    micMutedRef.current = false;
    setShushed(false);
    setVoiceNotice(null);
    setLiveTranscriptIn('');
    setLiveTranscriptOut('');
    setConvoActive(true);
    convoActiveRef.current = true;
    setLiveStatus('connecting');
    setVoiceMode('gemini-live');

    try {
      const client = await connectGeminiLiveVoice({
        language: workspaceLanguage,
        userName: hasName ? userName : undefined,
        callbacks: {
          onReady: () => {
            setLiveStatus('ready');
            setVoiceNotice('Gemini Live active — speak naturally or interrupt anytime.');
          },
          onInputTranscript: (text) => {
            setLiveTranscriptIn((prev) => `${prev} ${text}`.trim().slice(-140));
          },
          onOutputTranscript: (text) => {
            setLiveTranscriptOut((prev) => `${prev} ${text}`.trim().slice(-180));
          },
          onSpeakingChange: (speaking) => {
            setIsSpeaking(speaking);
          },
          onInterrupted: () => {
            setIsSpeaking(false);
            setVoiceNotice('Interrupted cleanly — listening to you...');
          },
          onError: (msg) => {
            // Gracefully fall back to browser speech loop if Live API quota/WS unavailable
            stopGeminiLive();
            setVoiceNotice(`${msg} Switched to standard voice mode.`);
            setConvoActive(true);
            convoActiveRef.current = true;
            startVoiceListen('convo');
          },
          onClose: () => {
            setLiveStatus('off');
            setIsSpeaking(false);
          },
        },
      });
      liveClientRef.current = client;
    } catch {
      // Fallback to SpeechRecognition + /api/chat + TTS loop if mic/Live WS fails
      setLiveStatus('off');
      setConvoActive(true);
      convoActiveRef.current = true;
      startVoiceListen('convo');
    }
  };

  const interruptAndSpeak = () => {
    if (liveClientRef.current) {
      liveClientRef.current.interrupt();
      setIsSpeaking(false);
      return;
    }
    stopSinging();
    setShushed(false);
    setMicMuted(false);
    micMutedRef.current = false;
    startVoiceListen(convoActive ? 'convo' : 'question');
  };

  const closePanel = () => {
    stopGeminiLive();
    stopSinging();
    setSettingsOpen(false);
    setPanelOpen(false);
    onClose?.();
  };

  if (!panelOpen) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-40 w-[332px] sm:w-[372px] max-w-[calc(100vw-24px)] max-h-[min(82vh,580px)] overflow-y-auto rounded-2xl border border-slate-200/95 bg-white/95 p-3.5 text-slate-900 shadow-2xl backdrop-blur-md dark:border-sky-500/30 dark:bg-[#0F172A]/95 dark:text-slate-100"
      role="region"
      aria-label="ELISA 3D Live Voice Companion"
    >
      <div className="relative">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex items-center gap-2">
                {settingsOpen && (
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    aria-label="Back to Elisa voice"
                    title="Back"
                    className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                )}
                <span className="font-display text-xs font-bold tracking-tight text-sky-700 dark:text-sky-300">
                  {settingsOpen ? 'Avatar Settings' : isSinging ? 'Elisa Singing ♪' : 'ELISA 3D Live Voice'}
                </span>
                {!settingsOpen && hasName && (
                  <>
                    <span className="text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                      {userName}
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setSettingsOpen((prev) => !prev)}
                  aria-label={settingsOpen ? 'Close avatar settings' : 'Customize Elisa avatar'}
                  aria-pressed={settingsOpen}
                  title="Customize voice speed, greeting, skin color & singing"
                  className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                    settingsOpen
                      ? 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
                      : 'text-slate-500 hover:bg-slate-100 hover:text-sky-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-sky-300'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                </button>
                {!settingsOpen && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isSinging || isSpeaking) {
                        stopSinging();
                      } else {
                        setShushed(false);
                        speakText(greetingText);
                      }
                    }}
                    aria-label={isSinging || isSpeaking ? 'Stop Elisa voice' : 'Play Elisa voice'}
                    title={isSinging || isSpeaking ? 'Stop' : 'Listen'}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-sky-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-sky-300 transition-colors"
                  >
                    {isSinging || isSpeaking ? (
                      <VolumeX className="h-3.5 w-3.5" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={closePanel}
                  aria-label="Close Elisa 3D voice panel"
                  title="Close"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {settingsOpen ? (
              <div className="mt-2.5">
                <AvatarSettingsPanel
                  compact
                  settings={avatarSettings}
                  userName={userName}
                  avatarImage={activePortrait.image}
                  avatarName={activePortrait.name}
                  onChange={onUpdateAvatarSettings}
                  onTestVoice={(phrase, speed) => {
                    setShushed(false);
                    speakText(phrase, speed);
                  }}
                />
              </div>
            ) : (
              <>
                {/* Visual Stage: 3D Audio-Reactive Three.js Avatar OR Real Woman Portrait */}
                <div className="mt-2.5 overflow-hidden rounded-xl border border-slate-200 bg-slate-950 dark:border-slate-800">
                  {stageView === '3d' ? (
                    <Elisa3DAvatarCanvas
                      isSpeaking={isSpeaking}
                      isSinging={combinedSinging}
                      isListening={voiceMode !== 'idle' || liveStatus === 'ready'}
                      className="h-44 w-full"
                    />
                  ) : (
                    <RealWomanPortrait
                      portrait={activePortrait}
                      previousPortrait={previousPortrait}
                      skinTone={avatarSettings.skinTone}
                      isSpeaking={isSpeaking}
                      isSinging={combinedSinging}
                      isListening={voiceMode !== 'idle' || liveStatus === 'ready'}
                      variant="stage"
                      className="h-44 w-full"
                    />
                  )}
                  <div className="flex items-center justify-between gap-2 bg-slate-950/95 px-3 py-1.5 text-[11px] text-slate-200">
                    <span className="font-semibold truncate">
                      {stageView === '3d'
                        ? liveStatus === 'ready'
                          ? 'Gemini Live 3D · Audio-Reactive'
                          : 'ELISA 3D Hologram · Lip-Sync'
                        : `${activePortrait.name} · ${activePortrait.origin}`}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setStageView((v) => (v === '3d' ? 'portrait' : '3d'))}
                        className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-sky-300 hover:bg-slate-700"
                      >
                        {stageView === '3d' ? 'Real Portrait' : '3D Avatar'}
                      </button>
                      {stageView === 'portrait' && (
                        <button
                          type="button"
                          onClick={rotateToNextPortrait}
                          className="text-[10.5px] font-medium text-sky-300 hover:text-sky-200"
                        >
                          Next
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {isSinging ? (
                  <div className="mt-2 rounded-xl border border-sky-200 bg-sky-50/80 p-2.5 dark:border-sky-500/30 dark:bg-sky-500/10">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-sky-800 dark:text-sky-200 truncate">
                        <Music className="h-3.5 w-3.5 shrink-0 animate-bounce" />
                        <span className="truncate">{currentSongTitle || 'Elisa Melody'}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => stopSinging('Gaana band kar diya! ♪')}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                      >
                        <Square className="h-2.5 w-2.5 fill-current" />
                        <span>Stop</span>
                      </button>
                    </div>
                    {currentLyric && (
                      <p className="mt-1 text-xs italic leading-snug text-slate-700 dark:text-slate-200">
                        “{currentLyric}”
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="mt-2 text-[13px] font-semibold leading-snug text-slate-900 dark:text-slate-50">
                    {shushed ? '🤫 Shant hoon — “Elisa bolo” bolein' : `“${greetingText}”`}
                  </p>
                )}

                {!hasName || editingName ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      submitNameValue(nameDraft);
                    }}
                    className="mt-2.5 space-y-2"
                  >
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        placeholder="Apna naam likhein (e.g. Visal)..."
                        aria-label="Your name"
                        className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => startVoiceListen('name')}
                        title="Bol kar apna naam batayein"
                        aria-label="Speak your name"
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                          voiceMode === 'name'
                            ? 'border-amber-400 bg-amber-100 text-amber-800 dark:bg-yellow-500/20 dark:text-yellow-300'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {voiceMode === 'name' ? (
                          <MicOff className="h-4 w-4" />
                        ) : (
                          <Mic className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="submit"
                        aria-label="Save name"
                        className="flex h-9 shrink-0 items-center gap-1 rounded-xl bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors whitespace-nowrap"
                      >
                        {editingName ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        <span>Save</span>
                      </button>
                    </div>
                    {editingName && (
                      <button
                        type="button"
                        onClick={() => setEditingName(false)}
                        className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                      >
                        Cancel
                      </button>
                    )}
                  </form>
                ) : (
                  <div className="mt-2.5 space-y-2">
                    {/* Explicit Voice State + Barge-In & Language Controls */}
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-950/70">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {liveStatus === 'connecting'
                          ? 'Connecting Gemini Live...'
                          : liveStatus === 'ready'
                            ? isSpeaking
                              ? 'ELISA Live Speaking...'
                              : 'Gemini Live Listening...'
                            : voiceMode === 'question' || voiceMode === 'convo'
                              ? 'Listening...'
                              : isStreaming || voiceQuestionPending
                                ? 'Processing AI...'
                                : isSpeaking
                                  ? 'Speaking (Mic Paused)'
                                  : isSinging
                                    ? 'Singing ♪'
                                    : micMuted
                                      ? 'Mic Muted'
                                      : 'Voice Ready'}
                      </span>

                      <div className="flex items-center gap-1">
                        {(isSpeaking || isSinging || liveStatus === 'ready') && (
                          <button
                            type="button"
                            onClick={interruptAndSpeak}
                            className="rounded-md bg-amber-500 px-2 py-0.5 text-[10.5px] font-semibold text-slate-950 hover:bg-amber-400"
                          >
                            Interrupt
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const nextMuted = !micMuted;
                            setMicMuted(nextMuted);
                            micMutedRef.current = nextMuted;
                            liveClientRef.current?.setMuted(nextMuted);
                            if (nextMuted && liveStatus === 'off') {
                              recognitionRef.current?.stop();
                              setVoiceMode('idle');
                            }
                          }}
                          className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium ${
                            micMuted
                              ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                              : 'bg-slate-200/70 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {micMuted ? 'Unmute' : 'Mute'}
                        </button>
                      </div>
                    </div>

                    {(liveTranscriptIn || liveTranscriptOut) && (
                      <div className="rounded-xl border border-sky-200/70 bg-sky-50/70 p-2 text-[11px] space-y-1 dark:border-sky-800/50 dark:bg-sky-950/30">
                        {liveTranscriptIn && (
                          <p className="text-slate-600 dark:text-slate-300">
                            <strong>You:</strong> {liveTranscriptIn}
                          </p>
                        )}
                        {liveTranscriptOut && (
                          <p className="text-sky-800 dark:text-sky-200">
                            <strong>ELISA:</strong> {liveTranscriptOut}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startVoiceListen('question')}
                        className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                          voiceMode === 'question'
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-sky-600 text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400'
                        }`}
                      >
                        {voiceMode === 'question' ? (
                          <>
                            <MicOff className="h-3.5 w-3.5" />
                            <span>Listening...</span>
                          </>
                        ) : (
                          <>
                            <Mic className="h-3.5 w-3.5" />
                            <span>Bolein / Gao</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void toggleConvoMode()}
                        aria-pressed={convoActive}
                        title="Ultra-fast Gemini Live real-time voice conversation with instant interruption"
                        className={`flex h-8.5 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          convoActive
                            ? 'border-emerald-400 bg-emerald-50 text-emerald-800 dark:border-emerald-500/50 dark:bg-emerald-500/20 dark:text-emerald-200'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <span>{convoActive ? 'Live On' : 'Gemini Live'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (isSinging) {
                            stopSinging('Gaana band kar diya! ♪');
                          } else {
                            void singSongByQuery('');
                          }
                        }}
                        title={isSinging ? 'Elisa Stop' : 'Gaana Sunao'}
                        className={`flex h-8.5 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          isSinging
                            ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {isSinging ? (
                          <>
                            <Square className="h-3 w-3 fill-current" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Music className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                            <span>Filmi ♪</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={toggleHandsFreeWatch}
                        aria-pressed={handsFreeWatch}
                        title='Voice Watch: says "Elisa stop" / "Alisa chup ho jao"'
                        className={`flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                          handsFreeWatch
                            ? 'border-emerald-400 bg-emerald-50 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/20 dark:text-emerald-300'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        <Radio className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Quick 1-tap Filmi Sadabahar, World Songs & Full AI Song Studio */}
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void singSongByQuery('old song')}
                        className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1 text-[10.5px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        ♪ Filmi
                      </button>
                      <button
                        type="button"
                        onClick={() => void singSongByQuery('world song')}
                        className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1 text-[10.5px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        ♪ World
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          stopSinging();
                          onOpenSongStudio();
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-sky-600/15 px-1.5 py-1 text-[10.5px] font-semibold text-sky-800 hover:bg-sky-600/25 dark:bg-sky-500/20 dark:text-sky-200 whitespace-nowrap"
                      >
                        <Disc3 className="h-3 w-3 shrink-0" />
                        <span>Song Studio</span>
                      </button>
                    </div>

                    {/* Type any song name in the world or "stop elisa" */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const val = commandInput.trim();
                        if (!val) return;
                        setCommandInput('');
                        handleCommandOrPrompt(val, 'circle');
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={commandInput}
                        onChange={(e) => setCommandInput(e.target.value)}
                        placeholder='Koi bhi song likhein (ya "stop elisa")...'
                        aria-label="Ask Elisa to sing any song or stop"
                        className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11.5px] text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setNameDraft(userName);
                          setEditingName(true);
                        }}
                        title="Change name"
                        className="flex h-7.5 items-center gap-1 rounded-lg border border-slate-200 px-2 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>Name</span>
                      </button>
                    </form>
                  </div>
                )}

                {voiceNotice && (
                  <p className="mt-1.5 text-[11px] text-amber-700 dark:text-yellow-300">
                    {voiceNotice}
                  </p>
                )}
              </>
            )}
      </div>
    </div>
  );
};
