import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  Loader2,
  Mic,
  MicOff,
  Music,
  Paperclip,
  Share2,
  Square,
  X,
} from 'lucide-react';
import { Attachment } from '../types/chat';
import type { LegalDocTab } from './LegalModal';
import {
  base64ToUint8Array,
  parseDocumentBytes,
} from '../lib/documentParser';

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  attachments: Attachment[];
  onAddAttachments: (files: Attachment[]) => void;
  onRemoveAttachment: (id: string) => void;
  onSend: () => void;
  onStop: () => void;
  isStreaming: boolean;
  voiceDictationEnabled?: boolean;
  onOpenShare?: () => void;
  onOpenLegal?: (tab: LegalDocTab) => void;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const MAX_FILE_BYTES = 18 * 1024 * 1024;
const AUDIO_EXT_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  opus: 'audio/opus',
  wma: 'audio/x-ms-wma',
};
const VIDEO_EXT_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  m4v: 'video/mp4',
  '3gp': 'video/3gpp',
};
const IMAGE_EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  heic: 'image/heic',
};

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
}

export const Composer: React.FC<ComposerProps> = ({
  value,
  onChange,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  onSend,
  onStop,
  isStreaming,
  voiceDictationEnabled = true,
  onOpenShare,
  onOpenLegal,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const [isListening, setIsListening] = useState(false);
  const [parsingFiles, setParsingFiles] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const hasDesktopPicker =
    typeof window !== 'undefined' && Boolean(window.elisaDesktop?.files?.pickDocuments);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [value]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6500);
    return () => clearTimeout(t);
  }, [notice]);

  const processBrowserFiles = async (fileList: File[]) => {
    if (fileList.length === 0) return;
    setParsingFiles(true);
    const processed: Attachment[] = [];
    const warnings: string[] = [];

    try {
      for (const file of fileList.slice(0, 6)) {
        if (file.size > MAX_FILE_BYTES) {
          warnings.push(`${file.name} exceeds the 18 MB limit.`);
          continue;
        }

        const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
        const isImage = file.type.startsWith('image/') || Boolean(IMAGE_EXT_MIME[ext]);
        const isAudio = file.type.startsWith('audio/') || Boolean(AUDIO_EXT_MIME[ext]);
        const isVideo = file.type.startsWith('video/') || Boolean(VIDEO_EXT_MIME[ext]);

        if (isImage || isAudio || isVideo) {
          const resolvedMime =
            file.type ||
            IMAGE_EXT_MIME[ext] ||
            AUDIO_EXT_MIME[ext] ||
            VIDEO_EXT_MIME[ext] ||
            'application/octet-stream';
          const rawUrl = await fileToDataUrl(file);
          const dataUrl =
            rawUrl.startsWith('data:application/octet-stream') && resolvedMime
              ? rawUrl.replace(/^data:application\/octet-stream/, `data:${resolvedMime}`)
              : rawUrl;
          if (dataUrl) {
            processed.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              name: file.name,
              mimeType: resolvedMime,
              size: file.size,
              content: dataUrl,
              isImage,
            });
          }
          continue;
        }

        try {
          const buffer = await file.arrayBuffer();
          const parsed = await parseDocumentBytes({
            name: file.name,
            mimeType: file.type || '',
            size: file.size,
            bytes: buffer,
          });
          if (parsed.warnings.length > 0) {
            warnings.push(`${file.name}: ${parsed.warnings[0]}`);
          }

          let contentToStore = parsed.content;
          if (ext === 'pdf' && parsed.isScannedPdf && file.size <= 12 * 1024 * 1024) {
            const pdfDataUrl = await fileToDataUrl(file);
            if (pdfDataUrl) {
              contentToStore = pdfDataUrl;
            }
          }

          processed.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            name: `${parsed.name} (${parsed.summaryMeta})`,
            mimeType: parsed.mimeType,
            size: parsed.size,
            content: contentToStore,
            isImage: false,
          });
        } catch (err: unknown) {
          warnings.push(
            err instanceof Error ? err.message : `Unable to read ${file.name}.`
          );
        }
      }

      if (processed.length > 0) {
        onAddAttachments(processed);
      }
      if (warnings.length > 0) {
        setNotice(warnings.join(' '));
      }
    } finally {
      setParsingFiles(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    await processBrowserFiles(files);
  };

  const handleDesktopDocumentPick = async () => {
    if (!window.elisaDesktop?.files?.pickDocuments || parsingFiles) return;
    setParsingFiles(true);
    const warnings: string[] = [];
    const processed: Attachment[] = [];

    try {
      const picked = await window.elisaDesktop.files.pickDocuments();
      if (picked.canceled || !Array.isArray(picked.files) || picked.files.length === 0) {
        return;
      }

      for (const f of picked.files.slice(0, 6)) {
        try {
          const ext = f.ext?.toLowerCase() || f.name.split('.').pop()?.toLowerCase() || '';
          const isImage = f.mimeType.startsWith('image/') || Boolean(IMAGE_EXT_MIME[ext]);
          const isAudio = f.mimeType.startsWith('audio/') || Boolean(AUDIO_EXT_MIME[ext]);
          const isVideo = f.mimeType.startsWith('video/') || Boolean(VIDEO_EXT_MIME[ext]);

          if (isImage || isAudio || isVideo) {
            const resolvedMime =
              f.mimeType ||
              IMAGE_EXT_MIME[ext] ||
              AUDIO_EXT_MIME[ext] ||
              VIDEO_EXT_MIME[ext] ||
              'application/octet-stream';
            processed.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              name: f.name,
              mimeType: resolvedMime,
              size: f.size,
              content: `data:${resolvedMime};base64,${f.base64}`,
              isImage,
            });
            continue;
          }

          const uint8 = base64ToUint8Array(f.base64);
          const cleanCopy = new Uint8Array(uint8);
          const parsed = await parseDocumentBytes({
            name: f.name,
            mimeType: f.mimeType,
            size: f.size,
            bytes: cleanCopy.buffer,
          });
          if (parsed.warnings.length > 0) {
            warnings.push(`${f.name}: ${parsed.warnings[0]}`);
          }
          const finalContent =
            ext === 'pdf' && parsed.isScannedPdf && f.base64
              ? `data:application/pdf;base64,${f.base64}`
              : parsed.content;

          processed.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            name: `${parsed.name} (${parsed.summaryMeta})`,
            mimeType: parsed.mimeType,
            size: parsed.size,
            content: finalContent,
            isImage: false,
          });
        } catch (err: unknown) {
          warnings.push(
            err instanceof Error ? err.message : `Failed to read ${f.name}.`
          );
        }
      }

      if (processed.length > 0) {
        onAddAttachments(processed);
      }
      if (warnings.length > 0) {
        setNotice(warnings.join(' '));
      }
    } finally {
      setParsingFiles(false);
    }
  };

  const toggleVoiceInput = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setNotice('Voice dictation requires Chrome, Edge, or Electron with microphone access.');
      return;
    }

    const recognition = new SpeechRec();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = 'hi-IN';

    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((r) => r[0]?.transcript ?? '')
        .join(' ')
        .trim();
      if (transcript) {
        onChange(value ? `${value.trimEnd()} ${transcript}` : transcript);
      }
    };
    recognition.onerror = () => {
      setIsListening(false);
      setNotice('Microphone access was denied or unavailable.');
    };
    recognition.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    setIsListening(true);
    recognition.start();
  };

  const canSend =
    (value.trim().length > 0 || attachments.length > 0) && !parsingFiles;

  const attemptSend = () => {
    if (canSend && !isStreaming) {
      onSend();
    }
  };

  return (
    <div className="w-full shrink-0 px-1.5 pb-3 pt-1 sm:px-2.5 sm:pb-4">
      <div className="w-full">
        {notice && (
          <div className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:border-yellow-500/30 dark:bg-yellow-500/10 dark:text-yellow-200">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss notice"
              className="rounded p-0.5 hover:bg-amber-200/50 dark:hover:bg-yellow-500/20"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            const dropped = Array.from(e.dataTransfer.files ?? []);
            void processBrowserFiles(dropped);
          }}
          className={`rounded-2xl border-2 bg-white shadow-sm transition-colors focus-within:ring-2 dark:bg-slate-900 ${
            isDragOver
              ? 'border-sky-600 ring-2 ring-sky-500/25 dark:border-sky-400'
              : 'border-slate-900 focus-within:border-black focus-within:ring-slate-900/20 dark:border-slate-300 dark:focus-within:border-white dark:focus-within:ring-white/20'
          }`}
        >
          {attachments.length > 0 && (
            <div className="border-b border-slate-300 px-3 pt-2 pb-2 dark:border-slate-700">
              <div className="flex flex-wrap gap-1.5">
                {attachments.map((att) => {
                  const isSheet = /\.(xlsx|xls|csv)/i.test(att.name);
                  const isAudio = att.mimeType.startsWith('audio/');
                  const isVideo = att.mimeType.startsWith('video/');
                  return (
                    <div
                      key={att.id}
                      className="group relative flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 text-xs text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {att.isImage ? (
                        <img
                          src={att.content}
                          alt={att.name}
                          referrerPolicy="no-referrer"
                          className="h-6 w-6 rounded object-cover"
                        />
                      ) : isAudio ? (
                        <Music className="h-3.5 w-3.5 text-fuchsia-600 dark:text-fuchsia-400" />
                      ) : isVideo ? (
                        <Film className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                      ) : isSheet ? (
                        <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                      )}
                      <span className="max-w-[180px] truncate font-medium">{att.name}</span>
                      <button
                        type="button"
                        onClick={() => onRemoveAttachment(att.id)}
                        aria-label={`Remove ${att.name}`}
                        className="rounded-full p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Generous wide & comfortable input row + inline controls */}
          <div className="flex min-h-[76px] items-center gap-2.5 px-3.5 py-3">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={parsingFiles}
              onClick={() => fileInputRef.current?.click()}
              title="Attach any file (JPG, PNG, PDF, DOC, DOCX, XLSX, MP3, MP4, etc.)"
              aria-label="Attach files"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-950 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
            >
              {parsingFiles ? (
                <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
              ) : (
                <Paperclip className="h-4 w-4" />
              )}
            </button>

            {hasDesktopPicker && (
              <button
                type="button"
                disabled={parsingFiles}
                onClick={() => void handleDesktopDocumentPick()}
                title="Pick files from Windows PC"
                aria-label="Open Windows file picker"
                className="hidden sm:flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
              >
                <FolderOpen className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              </button>
            )}

            <textarea
              ref={textareaRef}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.keyCode === 13) && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  attemptSend();
                }
              }}
              placeholder={
                isDragOver
                  ? 'Drop JPG, PNG, PDF, DOC, MP3, MP4...'
                  : 'Message ELISA-VOICE or attach PDF / DOC / JPG / MP3 / MP4...'
              }
              aria-label="Message ELISA-VOICE"
              enterKeyHint="send"
              rows={2}
              className="min-w-0 flex-1 resize-none bg-transparent py-1 text-[15px] leading-snug text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
            />

            {voiceDictationEnabled && (
              <button
                type="button"
                onClick={toggleVoiceInput}
                title={isListening ? 'Stop voice dictation' : 'Voice dictation'}
                aria-label={isListening ? 'Stop voice dictation' : 'Start voice dictation'}
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                  isListening
                    ? 'bg-amber-100 text-amber-800 dark:bg-yellow-500/20 dark:text-yellow-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                }`}
              >
                {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
            )}

            {onOpenShare && (
              <button
                type="button"
                onClick={onOpenShare}
                title="Share public website or conversation"
                aria-label="Share"
                className="flex h-8 shrink-0 items-center gap-1 rounded-lg bg-sky-600/10 px-2.5 text-xs font-semibold text-sky-700 hover:bg-sky-600/20 dark:bg-sky-500/15 dark:text-sky-300 dark:hover:bg-sky-500/25 transition-colors whitespace-nowrap"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Share</span>
              </button>
            )}

            {isStreaming ? (
              <button
                type="button"
                onClick={onStop}
                aria-label="Stop generation"
                title="Stop generation (Esc)"
                className="flex h-8 shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-2.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white transition-colors"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={attemptSend}
                disabled={!canSend}
                aria-label="Send message"
                title="Send message"
                className={`relative z-20 touch-manipulation flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-all ${
                  canSend
                    ? 'bg-slate-900 text-white hover:bg-black active:scale-95 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 cursor-pointer'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed dark:bg-slate-800 dark:text-slate-600'
                }`}
              >
                <ArrowUp className="h-4 w-4 stroke-[2.2]" />
              </button>
            )}
          </div>
        </div>

        <p className="mt-1.5 text-center text-[11px] text-slate-500 dark:text-slate-400">
          ELISA-VOICE 2.0 · Supports JPG, PNG, PDF, DOC/DOCX, Excel, MP3, MP4 &amp; more.
          {onOpenLegal && (
            <>
              {' · '}
              <button
                type="button"
                onClick={() => onOpenLegal('privacy')}
                className="underline hover:text-sky-600 dark:hover:text-sky-400"
              >
                Privacy
              </button>
              {' · '}
              <button
                type="button"
                onClick={() => onOpenLegal('terms')}
                className="underline hover:text-sky-600 dark:hover:text-sky-400"
              >
                Terms
              </button>
              {' · '}
              <button
                type="button"
                onClick={() => onOpenLegal('disclaimer')}
                className="underline hover:text-sky-600 dark:hover:text-sky-400"
              >
                AI Disclaimer
              </button>
            </>
          )}
        </p>
      </div>
    </div>
  );
};
