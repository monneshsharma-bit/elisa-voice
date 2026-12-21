import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Loader2,
  Music,
  Pause,
  Play,
  RotateCcw,
  Square,
  User,
  Volume2,
  X,
} from 'lucide-react';
import { SongMood, getMoodMelody, setElisaVocalAmplitude } from '../lib/elisaSinging';
import { apiUrl } from '../lib/nameExtractor';
import { buildMasterSongWavMix } from '../lib/wavSongBuilder';
import { getAuthHeaders } from '../lib/firebase';

interface SongStudioModalProps {
  isOpen: boolean;
  userName?: string;
  onClose: () => void;
  onSingingStateChange?: (singing: boolean, title?: string | null) => void;
}

interface GeneratedSongTrack {
  title: string;
  mood: SongMood;
  lang: string;
  voiceGender: 'female' | 'male';
  lines: string[];
  wavUrl: string;
  durationSec: number;
  amplitudeEnvelope: Float32Array;
}

const SPEED_PRESETS = [0.5, 0.75, 1.0, 1.25, 1.5];

function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export const SongStudioModal: React.FC<SongStudioModalProps> = ({
  isOpen,
  userName,
  onClose,
  onSingingStateChange,
}) => {
  const [songRequest, setSongRequest] = useState('');
  const [customLyrics, setCustomLyrics] = useState('');
  const [showCustomLyrics, setShowCustomLyrics] = useState(false);
  const [voiceGender, setVoiceGender] = useState<'female' | 'male'>('female');
  const [language, setLanguage] = useState<'auto' | 'hi-IN' | 'en-US'>('auto');

  const [generating, setGenerating] = useState(false);
  const [progressStage, setProgressStage] = useState<string>('');
  const [progressPct, setProgressPct] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [track, setTrack] = useState<GeneratedSongTrack | null>(null);
  const [playbackState, setPlaybackState] = useState<'idle' | 'playing' | 'paused' | 'stopped'>(
    'idle'
  );
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState(1.0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastWavUrlRef = useRef<string | null>(null);

  const applyPitchPreservingSpeed = (audioEl: HTMLAudioElement, rate: number) => {
    const clamped = Math.min(1.5, Math.max(0.5, rate));
    audioEl.playbackRate = clamped;
    audioEl.defaultPlaybackRate = clamped;
    audioEl.preservesPitch = true;
    const vendorAudio = audioEl as HTMLAudioElement & {
      mozPreservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    vendorAudio.mozPreservesPitch = true;
    vendorAudio.webkitPreservesPitch = true;
  };

  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl) return;
    applyPitchPreservingSpeed(audioEl, speed);
  }, [speed, track]);

  useEffect(() => {
    return () => {
      if (lastWavUrlRef.current) {
        URL.revokeObjectURL(lastWavUrlRef.current);
        lastWavUrlRef.current = null;
      }
      setElisaVocalAmplitude(0);
    };
  }, []);

  useEffect(() => {
    onSingingStateChange?.(playbackState === 'playing', track?.title ?? null);
    if (playbackState !== 'playing') {
      setElisaVocalAmplitude(0);
    }
  }, [playbackState, track?.title, onSingingStateChange]);

  if (!isOpen) return null;

  const handleGenerateAndPlay = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanQuery = songRequest.trim();
    const cleanLyrics = showCustomLyrics ? customLyrics.trim() : '';
    if (!cleanQuery && !cleanLyrics) {
      setErrorMsg('Please enter a song title, theme, or original lyrics.');
      return;
    }
    if (generating) return;

    if (audioRef.current) {
      audioRef.current.pause();
    }
    setPlaybackState('stopped');
    setGenerating(true);
    setErrorMsg(null);
    setProgressStage('Composing original lyrics...');
    setProgressPct(22);

    try {
      const authHeaders = await getAuthHeaders();
      const lyricsRes = await fetch(apiUrl('/api/song'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          query: cleanQuery || 'Original Melody',
          customLyrics: cleanLyrics || undefined,
          voiceGender,
          language,
          userName,
        }),
      });
      const lyricsData = (await lyricsRes.json()) as {
        title?: string;
        mood?: SongMood;
        lang?: string;
        lines?: string[];
        error?: string;
      };
      if (!lyricsRes.ok || !Array.isArray(lyricsData.lines) || lyricsData.lines.length === 0) {
        throw new Error(lyricsData.error || 'Could not prepare song lyrics.');
      }

      const songTitle = lyricsData.title || cleanQuery || 'ELISA Original Song';
      const songMood: SongMood = lyricsData.mood || 'romantic';
      const songLang = lyricsData.lang || (language !== 'auto' ? language : 'hi-IN');

      setProgressStage(
        `Synthesizing ${voiceGender === 'male' ? 'male' : 'female'} singing vocals...`
      );
      setProgressPct(58);

      const vocalRes = await fetch(apiUrl('/api/song-audio'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          title: songTitle,
          mood: songMood,
          lang: songLang,
          lines: lyricsData.lines,
          voiceGender,
        }),
      });
      const vocalData = (await vocalRes.json()) as { audioBase64?: string; error?: string };
      if (!vocalRes.ok || !vocalData.audioBase64) {
        throw new Error(
          vocalData.error || 'AI singing vocal synthesis failed. Please try again.'
        );
      }

      setProgressStage('Mixing vocals & stereo instruments into WAV...');
      setProgressPct(86);

      const melody = getMoodMelody(songMood);
      const mixed = await buildMasterSongWavMix({
        vocalAudioBase64: vocalData.audioBase64,
        notes: melody.notes,
        stepMs: melody.stepMs,
        mood: songMood,
      });

      if (lastWavUrlRef.current) {
        URL.revokeObjectURL(lastWavUrlRef.current);
      }
      lastWavUrlRef.current = mixed.wavUrl;

      const nextTrack: GeneratedSongTrack = {
        title: songTitle,
        mood: songMood,
        lang: songLang,
        voiceGender,
        lines: lyricsData.lines,
        wavUrl: mixed.wavUrl,
        durationSec: mixed.durationSec,
        amplitudeEnvelope: mixed.amplitudeEnvelope,
      };
      setTrack(nextTrack);
      setCurrentTime(0);
      setProgressPct(100);
      setProgressStage('Ready — playing automatically');

      window.setTimeout(() => {
        const audioEl = audioRef.current;
        if (!audioEl) return;
        audioEl.src = mixed.wavUrl;
        audioEl.currentTime = 0;
        applyPitchPreservingSpeed(audioEl, speed);
        void audioEl
          .play()
          .then(() => {
            setPlaybackState('playing');
          })
          .catch(() => {
            setPlaybackState('paused');
            setErrorMsg('Audio ready — press Play to start listening on this device.');
          });
      }, 60);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to generate singing audio. Please retry.'
      );
      setProgressPct(0);
      setProgressStage('');
    } finally {
      setGenerating(false);
    }
  };

  const handlePlayResume = () => {
    const audioEl = audioRef.current;
    if (!audioEl || !track) return;
    applyPitchPreservingSpeed(audioEl, speed);
    void audioEl
      .play()
      .then(() => {
        setPlaybackState('playing');
        setErrorMsg(null);
      })
      .catch(() => {
        setErrorMsg('Playback was blocked by browser policy — tap Play again.');
      });
  };

  const handlePause = () => {
    const audioEl = audioRef.current;
    if (!audioEl) return;
    audioEl.pause();
    setPlaybackState('paused');
  };

  const handleStop = () => {
    const audioEl = audioRef.current;
    if (!audioEl) return;
    audioEl.pause();
    audioEl.currentTime = 0;
    setCurrentTime(0);
    setPlaybackState('stopped');
  };

  const handleReplay = () => {
    const audioEl = audioRef.current;
    if (!audioEl || !track) return;
    audioEl.currentTime = 0;
    setCurrentTime(0);
    applyPitchPreservingSpeed(audioEl, speed);
    void audioEl.play().then(() => {
      setPlaybackState('playing');
    });
  };

  const handleDownloadWav = () => {
    if (!track) return;
    const safeName =
      track.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48) || 'elisa-song';
    const a = document.createElement('a');
    a.href = track.wavUrl;
    a.download = `${safeName}.wav`;
    a.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="AI Song Request Studio"
    >
      <div className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl dark:border-sky-500/30 dark:bg-[#0F172A] dark:text-slate-100">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-600/15 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300">
              <Music className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold tracking-tight">
                AI Song Studio &amp; Auto-Play
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Original Hindi/English singing vocals with multi-instrument orchestra, 0.5x–1.5x pitch-safe speed &amp; WAV download.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              handleStop();
              onClose();
            }}
            aria-label="Close Song Studio"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleGenerateAndPlay} className="mt-4 space-y-3.5">
          <div>
            <label
              htmlFor="song-request-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              Song Request, Theme, or Title
            </label>
            <input
              id="song-request-input"
              type="text"
              value={songRequest}
              onChange={(e) => setSongRequest(e.target.value)}
              placeholder="e.g. Monsoon rain love song in Hindi, or Starlight Hope Pop Anthem..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowCustomLyrics((v) => !v)}
              className="text-xs font-semibold text-sky-700 hover:underline dark:text-sky-400"
            >
              {showCustomLyrics ? '− Hide custom original lyrics' : '+ Paste your own original lyrics'}
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {/* Female vs Male Voice Selector */}
              <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setVoiceGender('female')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    voiceGender === 'female'
                      ? 'bg-white text-sky-700 shadow-xs dark:bg-slate-700 dark:text-sky-300'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <User className="h-3 w-3" />
                  <span>Female Voice</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVoiceGender('male')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    voiceGender === 'male'
                      ? 'bg-white text-sky-700 shadow-xs dark:bg-slate-700 dark:text-sky-300'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <User className="h-3 w-3" />
                  <span>Male Voice</span>
                </button>
              </div>

              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as 'auto' | 'hi-IN' | 'en-US')}
                aria-label="Song language"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="auto">Auto (Hindi / English)</option>
                <option value="hi-IN">Hindi Lyrics</option>
                <option value="en-US">English Lyrics</option>
              </select>
            </div>
          </div>

          {showCustomLyrics && (
            <div>
              <label
                htmlFor="custom-lyrics-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Original Lyrics (one line per verse)
              </label>
              <textarea
                id="custom-lyrics-input"
                rows={4}
                value={customLyrics}
                onChange={(e) => setCustomLyrics(e.target.value)}
                placeholder="Write or paste your own original lyrics here..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={generating || (!songRequest.trim() && !(showCustomLyrics && customLyrics.trim()))}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors"
          >
            {generating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{progressStage || 'Generating Song...'}</span>
              </>
            ) : (
              <>
                <Music className="h-4 w-4" />
                <span>Generate &amp; Play Song</span>
              </>
            )}
          </button>

          {generating && (
            <div className="space-y-1">
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-sky-600 transition-all duration-300 dark:bg-sky-400"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {progressStage} ({progressPct}%)
              </p>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {errorMsg}
            </div>
          )}
        </form>

        {/* Active Song Player + Lyrics + Pitch-Preserving Speed + Download */}
        {track && (
          <div className="mt-5 rounded-2xl border border-sky-200 bg-sky-50/60 p-4 space-y-4 dark:border-sky-500/30 dark:bg-slate-900/90">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Volume2 className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50 truncate">
                    {track.title}
                  </h3>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {track.voiceGender === 'male' ? 'Male Vocalist' : 'Female Vocalist'} ·{' '}
                  {track.lang === 'hi-IN' ? 'Hindi' : 'English'} · {track.mood}
                </p>
              </div>

              <button
                type="button"
                onClick={handleDownloadWav}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download .wav</span>
              </button>
            </div>

            {/* Scrubber & Time */}
            <div className="space-y-1">
              <input
                type="range"
                min={0}
                max={Math.max(1, track.durationSec)}
                step={0.1}
                value={Math.min(currentTime, track.durationSec)}
                onChange={(e) => {
                  const t = Number(e.target.value);
                  setCurrentTime(t);
                  if (audioRef.current) {
                    audioRef.current.currentTime = t;
                  }
                }}
                aria-label="Seek song position"
                className="w-full accent-sky-600 dark:accent-sky-400"
              />
              <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>{formatSeconds(currentTime)}</span>
                <span>{formatSeconds(track.durationSec)}</span>
              </div>
            </div>

            {/* Transport Controls: Play/Resume, Pause, Stop, Replay */}
            <div className="flex flex-wrap items-center gap-2">
              {playbackState === 'playing' ? (
                <button
                  type="button"
                  onClick={handlePause}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors"
                >
                  <Pause className="h-3.5 w-3.5 fill-current" />
                  <span>Pause</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handlePlayResume}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950 transition-colors"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>{playbackState === 'paused' ? 'Resume' : 'Play'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Stop</span>
              </button>

              <button
                type="button"
                onClick={handleReplay}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Replay</span>
              </button>
            </div>

            {/* Pitch-Preserving Speed Control (0.5x to 1.5x) */}
            <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/70">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Tempo Speed (Pitch Locked)
                </span>
                <span className="font-mono font-bold text-sky-700 dark:text-sky-300 tabular-nums">
                  {speed.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.5}
                step={0.05}
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                aria-label="Playback speed from 0.5x to 1.5x"
                className="mt-2 w-full accent-sky-600 dark:accent-sky-400"
              />
              <div className="mt-1.5 flex items-center gap-1.5">
                {SPEED_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setSpeed(preset)}
                    className={`flex-1 rounded-lg py-1 text-[11px] font-mono font-semibold transition-colors ${
                      Math.abs(speed - preset) < 0.03
                        ? 'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {preset}x
                  </button>
                ))}
              </div>
            </div>

            {/* Displayed Song Lyrics */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/70">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Lyrics
              </div>
              <div className="space-y-1.5 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                {track.lines.map((line, i) => (
                  <p key={`${i}-${line.slice(0, 12)}`}>{line}</p>
                ))}
              </div>
            </div>
          </div>
        )}

        <audio
          ref={audioRef}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            setCurrentTime(t);
            if (track && playbackState === 'playing') {
              const idx = Math.floor(t * 20);
              const amp = track.amplitudeEnvelope[idx] ?? 0;
              setElisaVocalAmplitude(amp);
            }
          }}
          onEnded={() => {
            setPlaybackState('stopped');
            setElisaVocalAmplitude(0);
          }}
          className="hidden"
        />
      </div>
    </div>
  );
};
