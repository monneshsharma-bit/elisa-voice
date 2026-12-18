import React, { useEffect, useState } from 'react';
import { Gauge, Languages, MessageSquareQuote, Mic, Music, Palette, RotateCcw, Volume2 } from 'lucide-react';
import { AvatarSettings } from '../types/chat';
import {
  AVATAR_IMAGE,
  AVATAR_SKIN_TONES,
  DEFAULT_AVATAR_SETTINGS,
  GREETING_PRESETS,
  clampSpeechSpeed,
  formatAvatarGreeting,
  getInstalledVoices,
  getSkinTonePreset,
} from '../lib/avatarSettings';
import { isPersonalizedUserName } from '../lib/nameExtractor';

interface AvatarSettingsPanelProps {
  settings: AvatarSettings;
  userName: string;
  onChange: (next: AvatarSettings) => void;
  onTestVoice: (phrase: string, speed: number) => void;
  compact?: boolean;
  avatarImage?: string;
  avatarName?: string;
}

const SPEED_OPTIONS = [
  { label: '0.8x', value: 0.8 },
  { label: '1.0x', value: 1.0 },
  { label: '1.25x', value: 1.25 },
  { label: '1.5x', value: 1.5 },
];

export const AvatarSettingsPanel: React.FC<AvatarSettingsPanelProps> = ({
  settings,
  userName,
  onChange,
  onTestVoice,
  compact = false,
  avatarImage,
  avatarName,
}) => {
  const [imgError, setImgError] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => getInstalledVoices());
  const skinPreset = getSkinTonePreset(settings.skinTone);
  const previewName = isPersonalizedUserName(userName) ? userName : 'Visal';
  const resolvedGreeting = formatAvatarGreeting(settings.greetingPhrase, previewName);
  const previewImgSrc = avatarImage || AVATAR_IMAGE;

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const refresh = () => setVoices(getInstalledVoices());
    refresh();
    window.speechSynthesis.addEventListener?.('voiceschanged', refresh);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', refresh);
  }, []);

  const handleSpeedChange = (value: number) => {
    onChange({
      ...settings,
      speechSpeed: clampSpeechSpeed(value),
    });
  };

  return (
    <div className={compact ? 'space-y-3.5' : 'space-y-5'}>
      {/* Live Avatar Preview Banner */}
      <div className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div
          className={`relative h-12 w-12 shrink-0 overflow-hidden rounded-full bg-[#0B1120] p-0.5 ring-2 ${skinPreset.ringClass}`}
        >
          <div className="relative h-full w-full overflow-hidden rounded-full bg-slate-900">
            {!imgError ? (
              <>
                <img
                  src={previewImgSrc}
                  alt={avatarName || 'Elisa Woman Portrait preview'}
                  referrerPolicy="no-referrer"
                  onError={() => setImgError(true)}
                  className={`h-full w-full object-cover object-top transition-all duration-200 ${skinPreset.imgFilterClass}`}
                />
                {skinPreset.tintOverlayClass !== 'bg-transparent' && (
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 rounded-full ${skinPreset.tintOverlayClass}`}
                  />
                )}
              </>
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-sky-600 to-slate-900 font-display text-sm font-bold text-white">
                E
              </div>
            )}
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {skinPreset.label} · {settings.speechSpeed.toFixed(2)}x
            </span>
            <button
              type="button"
              onClick={() => onTestVoice(resolvedGreeting, settings.speechSpeed)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors"
            >
              <Volume2 className="h-3 w-3" />
              <span>Test Voice</span>
            </button>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            “{resolvedGreeting}”
          </p>
        </div>
      </div>

      {/* Avatar Skin Color */}
      <div>
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <Palette className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>Avatar Skin Color</span>
          </label>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {skinPreset.label}
          </span>
        </div>
        <div className="mt-2 grid grid-cols-6 gap-2">
          {AVATAR_SKIN_TONES.map((tone) => {
            const active = settings.skinTone === tone.id;
            return (
              <button
                key={tone.id}
                type="button"
                onClick={() => onChange({ ...settings, skinTone: tone.id })}
                title={tone.label}
                aria-label={`Set avatar skin color to ${tone.label}`}
                aria-pressed={active}
                className={`group flex flex-col items-center gap-1 rounded-xl border py-1.5 transition-all ${
                  active
                    ? 'border-sky-500 bg-sky-50/70 shadow-xs dark:border-sky-400 dark:bg-sky-500/15'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                }`}
              >
                <span
                  className={`h-6 w-6 rounded-full border border-black/15 shadow-inner ${tone.swatchClass} ${
                    active ? 'ring-2 ring-sky-500 ring-offset-1 dark:ring-offset-slate-900' : ''
                  }`}
                />
                {!compact && (
                  <span className="text-[10px] font-medium text-slate-600 dark:text-slate-300 truncate max-w-full px-1">
                    {tone.label.split(' ').pop()}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Speech Speed */}
      <div>
        <div className="flex items-center justify-between">
          <label
            htmlFor={compact ? 'avatar-speed-compact' : 'avatar-speed-modal'}
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200"
          >
            <Gauge className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>Speech Speed</span>
          </label>
          <span className="font-mono text-xs font-semibold text-sky-700 dark:text-sky-300 tabular-nums">
            {settings.speechSpeed.toFixed(2)}x
          </span>
        </div>

        <input
          id={compact ? 'avatar-speed-compact' : 'avatar-speed-modal'}
          type="range"
          min={0.6}
          max={1.6}
          step={0.05}
          value={settings.speechSpeed}
          onChange={(e) => handleSpeedChange(parseFloat(e.target.value))}
          className="mt-2 h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-sky-600 dark:bg-slate-700 dark:accent-sky-400"
        />

        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {SPEED_OPTIONS.map((opt) => {
            const active = Math.abs(settings.speechSpeed - opt.value) < 0.03;
            return (
              <button
                key={opt.label}
                type="button"
                onClick={() => handleSpeedChange(opt.value)}
                className={`rounded-lg border py-1 text-[11px] font-semibold tabular-nums transition-colors ${
                  active
                    ? 'border-sky-500 bg-sky-50 text-sky-800 dark:border-sky-400 dark:bg-sky-500/20 dark:text-sky-200'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Greeting Phrase */}
      <div>
        <div className="flex items-center justify-between">
          <label
            htmlFor={compact ? 'avatar-greeting-compact' : 'avatar-greeting-modal'}
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200"
          >
            <MessageSquareQuote className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>Greeting Phrase</span>
          </label>
          <span className="text-[10px] text-slate-400 dark:text-slate-500">
            Use {'{name}'} for user name
          </span>
        </div>

        <input
          id={compact ? 'avatar-greeting-compact' : 'avatar-greeting-modal'}
          type="text"
          maxLength={140}
          value={settings.greetingPhrase}
          onChange={(e) => onChange({ ...settings, greetingPhrase: e.target.value })}
          placeholder="Hi {name}, mai aapki kya help kar sakti hu?"
          className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />

        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {GREETING_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChange({ ...settings, greetingPhrase: preset.phrase })}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-sky-400 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-sky-400 dark:hover:text-sky-300"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Free-Time Singing Toggle */}
      <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
        <div className="flex items-center gap-2 min-w-0">
          <Music className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Free-Time Singing
            </p>
            <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
              Hums songs softly when idle
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.autoSingInFreeTime}
          aria-label="Toggle free-time singing"
          onClick={() =>
            onChange({ ...settings, autoSingInFreeTime: !settings.autoSingInFreeTime })
          }
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
            settings.autoSingInFreeTime ? 'bg-sky-600 dark:bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
              settings.autoSingInFreeTime ? 'translate-x-4.5' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {/* Voice Selector & Language Preference */}
      <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <Mic className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>Installed System Voice ({voices.length})</span>
          </label>
          <div className="flex items-center gap-1">
            <Languages className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={settings.voiceLanguage || 'auto'}
              onChange={(e) =>
                onChange({
                  ...settings,
                  voiceLanguage: e.target.value as 'auto' | 'hi-IN' | 'en-US',
                })
              }
              aria-label="Voice conversation language"
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="auto">Auto (HI + EN)</option>
              <option value="hi-IN">Hindi (hi-IN)</option>
              <option value="en-US">English (en-US)</option>
            </select>
          </div>
        </div>

        <select
          value={settings.preferredVoiceURI || ''}
          onChange={(e) => onChange({ ...settings, preferredVoiceURI: e.target.value })}
          aria-label="Select installed system voice"
          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <option value="">Auto Select Female Voice (Recommended)</option>
          {voices.map((v) => (
            <option key={v.voiceURI} value={v.voiceURI}>
              {v.name} ({v.lang})
            </option>
          ))}
        </select>
        {voices.length === 0 && (
          <p className="text-[10px] text-amber-700 dark:text-yellow-300">
            No OS speech voices detected yet. Ensure Windows Speech / Edge Natural voices are enabled.
          </p>
        )}
      </div>

      {/* Reset Action */}
      <div className="flex items-center justify-between border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
        <button
          type="button"
          onClick={() => onChange(DEFAULT_AVATAR_SETTINGS)}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors"
        >
          <RotateCcw className="h-3 w-3" />
          <span>Reset Defaults</span>
        </button>
        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
          Auto-saved
        </span>
      </div>
    </div>
  );
};
