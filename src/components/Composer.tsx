import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  Loader2,
  Mic,
  Music,
  Paperclip,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
  Wand2,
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
  onOpenLegal?: (tab: LegalDocTab) => void;
  wakeMicSlot?: React.ReactNode;
  wakeStatusCaption?: string;
  wakeAwake?: boolean;
  autoSpeakEnabled?: boolean;
  onToggleAutoSpeak?: () => void;
  isSpeakingResponse?: boolean;
  hasLastAnswer?: boolean;
  onStopSpeaking?: () => void;
  onReplayLastAnswer?: () => void;
  toolsMenuSlot?: React.ReactNode;
  isAuthenticated?: boolean;
  onRequireLogin?: (featureLabel: string, resumeAction?: () => void) => void;
  activeToolLabel?: string | null;
  onClearActiveTool?: () => void;
  activeEditImage?: { dataUrl: string; title: string } | null;
  onClearActiveEditImage?: () => void;
  externalFileInputRef?: React.RefObject<HTMLInputElement | null>;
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

async function compressImageIfNeeded(file: File, resolvedMime: string): Promise<{ dataUrl: string; mimeType: string }> {
  const rawUrl = await fileToDataUrl(file);
  const dataUrl =
    rawUrl.startsWith('data:application/octet-stream') && resolvedMime
      ? rawUrl.replace(/^data:application\/octet-stream/, `data:${resolvedMime}`)
      : rawUrl;
  const shouldCompress =
    file.size > 300 * 1024 &&
    !resolvedMime.includes('svg') &&
    !resolvedMime.includes('gif');
  if (!shouldCompress || !dataUrl || typeof document === 'undefined') {
    return { dataUrl, mimeType: resolvedMime };
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 1280;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl, mimeType: resolvedMime });
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const jpegUrl = canvas.toDataURL('image/jpeg', 0.8);
        if (jpegUrl && jpegUrl.length < dataUrl.length) {
          resolve({ dataUrl: jpegUrl, mimeType: 'image/jpeg' });
        } else {
          resolve({ dataUrl, mimeType: resolvedMime });
        }
      } catch {
        resolve({ dataUrl, mimeType: resolvedMime });
      }
    };
    img.onerror = () => resolve({ dataUrl, mimeType: resolvedMime });
    img.src = dataUrl;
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
  onOpenLegal,
  wakeMicSlot,
  wakeStatusCaption,
  wakeAwake = false,
  autoSpeakEnabled = true,
  onToggleAutoSpeak,
  isSpeakingResponse = false,
  hasLastAnswer = false,
  onStopSpeaking,
  onReplayLastAnswer,
  toolsMenuSlot,
  isAuthenticated = true,
  onRequireLogin,
  activeToolLabel = null,
  onClearActiveTool,
  activeEditImage = null,
  onClearActiveEditImage,
  externalFileInputRef,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const internalFileInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = externalFileInputRef ?? internalFileInputRef;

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
          let dataUrl = '';
          let finalMime = resolvedMime;
          if (isImage) {
            const compressed = await compressImageIfNeeded(file, resolvedMime);
            dataUrl = compressed.dataUrl;
            finalMime = compressed.mimeType;
          } else {
            const rawUrl = await fileToDataUrl(file);
            dataUrl =
              rawUrl.startsWith('data:application/octet-stream') && resolvedMime
                ? rawUrl.replace(/^data:application\/octet-stream/, `data:${resolvedMime}`)
                : rawUrl;
          }
          if (dataUrl) {
            processed.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              name: file.name,
              mimeType: finalMime,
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
        {wakeStatusCaption && (
          <div className="mb-1.5 flex items-center justify-center sm:justify-between gap-2 px-1">
            <span
              className={`truncate text-[11px] font-medium ${
                wakeAwake
                  ? 'text-indigo-700 dark:text-indigo-300'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {wakeStatusCaption}
            </span>
            {(isSpeakingResponse || hasLastAnswer) && (
              <div className="hidden sm:flex shrink-0 items-center gap-1">
                {isSpeakingResponse ? (
                  <button
                    type="button"
                    onClick={onStopSpeaking}
                    className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/25 transition-colors"
                    title="Stop spoken response"
                  >
                    <Square className="h-2.5 w-2.5 fill-current" />
                    <span>Stop Voice</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onReplayLastAnswer}
                    className="inline-flex items-center gap-1 rounded-md bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-700 hover:bg-orange-100 dark:bg-orange-500/15 dark:text-orange-300 dark:hover:bg-orange-500/25 transition-colors"
                    title="Replay last spoken answer"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    <span>Replay Voice</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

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
            if (!isAuthenticated && dropped.length > 0) {
              onRequireLogin?.('File & Image Uploads', () => fileInputRef.current?.click());
              return;
            }
            void processBrowserFiles(dropped);
          }}
          className={`elisa-answer-frame transition-shadow ${
            isDragOver ? 'ring-2 ring-sky-500/40' : 'focus-within:ring-2 focus-within:ring-sky-500/20'
          }`}
        >
          <div
            className="elisa-answer-frame-inner"
            style={{
              backgroundColor: 'var(--elisa-surface-bg)',
            }}
          >
          {activeToolLabel && (
            <div className="flex items-center justify-between border-b border-sky-200/70 bg-sky-50/70 px-3.5 py-1.5 text-xs text-sky-900 dark:border-sky-800/60 dark:bg-sky-950/35 dark:text-sky-200 rounded-t-[14px]">
              <span className="font-semibold">Mode: {activeToolLabel}</span>
              <button
                type="button"
                onClick={onClearActiveTool}
                aria-label="Clear selected tool"
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-sky-200/60 dark:hover:bg-sky-900/60"
              >
                <X className="h-3 w-3" />
                <span>Clear</span>
              </button>
            </div>
          )}

          {activeEditImage && (
            <div className="flex items-center justify-between gap-2 border-b border-purple-200/80 bg-purple-50/80 px-3.5 py-1.5 text-xs text-purple-900 dark:border-purple-800/60 dark:bg-purple-950/40 dark:text-purple-200">
              <div className="flex min-w-0 items-center gap-2">
                <img
                  src={activeEditImage.dataUrl}
                  alt={activeEditImage.title}
                  className="h-7 w-7 shrink-0 rounded object-cover border border-purple-300 dark:border-purple-700"
                />
                <Wand2 className="h-3.5 w-3.5 shrink-0 text-purple-600 dark:text-purple-400" />
                <span className="truncate font-semibold">
                  Editing: {activeEditImage.title}
                </span>
              </div>
              <button
                type="button"
                onClick={onClearActiveEditImage}
                aria-label="Stop editing active image"
                className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-purple-200/60 dark:hover:bg-purple-900/60"
              >
                <X className="h-3 w-3" />
                <span>New Image</span>
              </button>
            </div>
          )}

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
            {toolsMenuSlot}

            <button
              type="button"
              disabled={parsingFiles}
              onClick={() => {
                if (!isAuthenticated) {
                  onRequireLogin?.('File & Image Uploads', () => fileInputRef.current?.click());
                  return;
                }
                fileInputRef.current?.click();
              }}
              title={
                isAuthenticated
                  ? 'Attach any file (JPG, PNG, PDF, DOC, DOCX, XLSX, MP3, MP4, etc.)'
                  : 'Sign in with Google to attach files and images'
              }
              aria-label="Attach files"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 via-teal-500 to-cyan-500 text-white shadow-md ring-2 ring-white/80 transition-transform hover:scale-105 hover:brightness-105 active:scale-95 disabled:opacity-50 dark:ring-slate-800"
            >
              {parsingFiles ? (
                <Loader2 className="h-4 w-4 animate-spin text-white" />
              ) : (
                <Paperclip className="h-4 w-4 stroke-[2.2]" />
              )}
            </button>

            {hasDesktopPicker && (
              <button
                type="button"
                disabled={parsingFiles}
                onClick={() => {
                  if (!isAuthenticated) {
                    onRequireLogin?.('File & Image Uploads', () => {
                      void handleDesktopDocumentPick();
                    });
                    return;
                  }
                  void handleDesktopDocumentPick();
                }}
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
                  : 'Message ELISA-VOICE or say "ELISA"...'
              }
              aria-label="Message ELISA-VOICE"
              enterKeyHint="send"
              rows={2}
              className="min-w-0 flex-1 resize-none bg-transparent py-1 text-[15px] leading-snug text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
            />

            {/* Side-by-side circular microphone controls:
                1) Blue-Indigo-Violet: Wake-word "ELISA" & Speech-to-Text input (Screenshot 1)
                2) Amber-Orange-Rose: Natural Text-to-Speech Voice Response output (Screenshot 3) */}
            <div className="flex shrink-0 items-center gap-2">
              {wakeMicSlot}

              <div className="relative flex shrink-0 items-center justify-center">
                {isSpeakingResponse && (
                  <span className="pointer-events-none absolute -inset-1 rounded-full bg-gradient-to-tr from-amber-400 via-orange-500 to-rose-500 opacity-75 blur-sm animate-pulse" />
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (isSpeakingResponse) {
                      onStopSpeaking?.();
                    } else {
                      onToggleAutoSpeak?.();
                    }
                  }}
                  title={
                    isSpeakingResponse
                      ? 'Stop ELISA spoken response'
                      : autoSpeakEnabled
                        ? 'Auto voice response ON — ELISA speaks every answer aloud (click to mute)'
                        : 'Auto voice response OFF — click to enable spoken answers'
                  }
                  aria-label="Voice response microphone control"
                  aria-pressed={autoSpeakEnabled}
                  className={`relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-md ring-2 transition-transform hover:scale-105 active:scale-95 ${
                    isSpeakingResponse
                      ? 'bg-gradient-to-br from-rose-500 via-orange-500 to-amber-500 ring-amber-200 scale-105'
                      : autoSpeakEnabled
                        ? 'bg-gradient-to-br from-amber-500 via-orange-500 to-rose-500 ring-orange-200 dark:ring-orange-400/50'
                        : 'bg-gradient-to-br from-slate-400 to-slate-500 ring-white/80 opacity-80 dark:from-slate-600 dark:to-slate-700 dark:ring-slate-800'
                  }`}
                >
                  <span className="pointer-events-none absolute inset-0.5 rounded-full bg-[radial-gradient(circle_at_30%_25%,rgba(255,255,255,0.45),transparent_60%)]" />
                  {isSpeakingResponse ? (
                    <Volume2 className="relative h-4 w-4 animate-pulse drop-shadow" />
                  ) : autoSpeakEnabled ? (
                    <Mic className="relative h-4 w-4 drop-shadow" />
                  ) : (
                    <VolumeX className="relative h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {isStreaming ? (
              <button
                type="button"
                onClick={onStop}
                aria-label="Stop generation"
                title="Stop generation (Esc)"
                className="flex h-9 shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-2.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white transition-colors"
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
                className={`relative z-20 touch-manipulation flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-all ${
                  canSend
                    ? 'text-white hover:brightness-110 active:scale-95 cursor-pointer shadow-sm'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed dark:bg-slate-800 dark:text-slate-600'
                }`}
                style={canSend ? { backgroundColor: 'var(--elisa-primary)' } : undefined}
              >
                <ArrowUp className="h-4 w-4 stroke-[2.2]" />
              </button>
            )}
          </div>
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
