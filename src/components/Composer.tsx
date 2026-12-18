import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  ShieldAlert,
  ShieldCheck,
  Square,
  X,
} from 'lucide-react';
import { Attachment } from '../types/chat';
import type { LegalDocTab } from './LegalModal';
import {
  DOCUMENT_EXTENSIONS,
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
  selectedModel?: string;
  cloudDocConsent: boolean;
  onToggleCloudDocConsent: (next: boolean) => void;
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

const MAX_FILE_BYTES = 15 * 1024 * 1024;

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
  selectedModel = 'gemini-3.5-flash-lite',
  cloudDocConsent,
  onToggleCloudDocConsent,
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
  const isLocalOllama = selectedModel.startsWith('ollama:');
  const hasDocumentAttachments = attachments.some((a) => !a.isImage);
  const needsCloudDocConsent = hasDocumentAttachments && !isLocalOllama && !cloudDocConsent;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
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
      for (const file of fileList.slice(0, 5)) {
        if (file.size > MAX_FILE_BYTES) {
          warnings.push(`${file.name} exceeds the 15 MB limit.`);
          continue;
        }

        const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
        const isImage = file.type.startsWith('image/');
        const isSupportedDoc =
          file.type.startsWith('text/') || DOCUMENT_EXTENSIONS.has(ext);

        if (!isImage && !isSupportedDoc) {
          warnings.push(
            `${file.name}: Unsupported format. Supported: PDF, DOCX, XLSX, XLS, CSV, TXT, MD, JSON, code files, and images.`
          );
          continue;
        }

        if (isImage) {
          const dataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
            reader.onerror = () => resolve('');
            reader.readAsDataURL(file);
          });
          if (dataUrl) {
            processed.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              name: file.name,
              mimeType: file.type || 'image/png',
              size: file.size,
              content: dataUrl,
              isImage: true,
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
          processed.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            name: `${parsed.name} (${parsed.summaryMeta})`,
            mimeType: parsed.mimeType,
            size: parsed.size,
            content: parsed.content,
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

      for (const f of picked.files.slice(0, 5)) {
        try {
          if (f.mimeType.startsWith('image/')) {
            processed.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              name: f.name,
              mimeType: f.mimeType,
              size: f.size,
              content: `data:${f.mimeType};base64,${f.base64}`,
              isImage: true,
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
          processed.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            name: `${parsed.name} (${parsed.summaryMeta})`,
            mimeType: parsed.mimeType,
            size: parsed.size,
            content: parsed.content,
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
    recognition.lang = 'en-IN';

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
    (value.trim().length > 0 || attachments.length > 0) &&
    !parsingFiles &&
    !needsCloudDocConsent;

  const attemptSend = () => {
    if (needsCloudDocConsent) {
      setNotice('Enable cloud document consent below before sending local PDF/Word/Excel text to a cloud AI provider, or switch to Local Ollama.');
      return;
    }
    if (canSend && !isStreaming) {
      onSend();
    }
  };

  return (
    <div className="shrink-0 px-4 pb-4 pt-2 sm:px-6 sm:pb-6">
      <div className="mx-auto max-w-3xl">
        {notice && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-yellow-500/30 dark:bg-yellow-500/10 dark:text-yellow-200">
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
          className={`rounded-2xl border bg-white shadow-sm transition-colors focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/15 dark:bg-slate-900 dark:focus-within:border-sky-400 ${
            isDragOver
              ? 'border-sky-500 ring-2 ring-sky-500/25'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          {attachments.length > 0 && (
            <div className="space-y-2 border-b border-slate-100 px-3.5 pt-3 pb-2.5 dark:border-slate-800">
              <div className="flex flex-wrap gap-2">
                {attachments.map((att) => {
                  const isSheet = /\.(xlsx|xls|csv)/i.test(att.name);
                  return (
                    <div
                      key={att.id}
                      className="group relative flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {att.isImage ? (
                        <img
                          src={att.content}
                          alt={att.name}
                          referrerPolicy="no-referrer"
                          className="h-7 w-7 rounded object-cover"
                        />
                      ) : isSheet ? (
                        <FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <FileText className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                      )}
                      <span className="max-w-[200px] truncate font-medium">{att.name}</span>
                      <button
                        type="button"
                        onClick={() => onRemoveAttachment(att.id)}
                        aria-label={`Remove ${att.name}`}
                        className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-900 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {hasDocumentAttachments && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11.5px] ${
                    isLocalOllama
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200'
                      : cloudDocConsent
                        ? 'border-sky-200 bg-sky-50/70 text-sky-900 dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-200'
                        : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-yellow-500/30 dark:bg-yellow-500/10 dark:text-yellow-200'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {isLocalOllama ? (
                      <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                    )}
                    <span>
                      {isLocalOllama
                        ? 'Local Ollama active: extracted document text stays 100% on this Windows PC.'
                        : 'Privacy notice: extracted text from local documents will be sent to the selected cloud AI provider.'}
                    </span>
                  </div>
                  {!isLocalOllama && (
                    <label className="flex cursor-pointer items-center gap-1.5 font-semibold whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={cloudDocConsent}
                        onChange={(e) => onToggleCloudDocConsent(e.target.checked)}
                        className="h-3.5 w-3.5 rounded accent-sky-600"
                      />
                      <span>Allow cloud upload</span>
                    </label>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="px-4 pt-3.5 pb-2">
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
                  ? 'Drop PDF, Word (.docx), Excel (.xlsx), CSV, or image files here...'
                  : 'Message ELISA-VOICE or drop PDF / Word / Excel files...'
              }
              aria-label="Message ELISA-VOICE"
              enterKeyHint="send"
              rows={2}
              className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>

          <div className="flex items-center justify-between gap-2 px-3 pb-3 pt-1">
            <div className="flex items-center gap-1">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,.pdf,.docx,.xlsx,.xls,.csv,.tsv,.txt,.md,.json,.ts,.tsx,.js,.jsx,.py,.html,.css,.sql,.yaml,.yml,.xml,.log"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={parsingFiles}
                onClick={() => fileInputRef.current?.click()}
                title="Attach PDF, Word (.docx), Excel (.xlsx/.xls), CSV, code, or image"
                aria-label="Attach files"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              >
                {parsingFiles ? (
                  <Loader2 className="h-4.5 w-4.5 animate-spin text-sky-600" />
                ) : (
                  <Paperclip className="h-4.5 w-4.5" />
                )}
              </button>

              {hasDesktopPicker && (
                <button
                  type="button"
                  disabled={parsingFiles}
                  onClick={() => void handleDesktopDocumentPick()}
                  title="Pick PDF / Office documents from Windows PC"
                  aria-label="Open Windows document picker"
                  className="hidden sm:flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
                >
                  <FolderOpen className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  <span>Docs</span>
                </button>
              )}

              {voiceDictationEnabled && (
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  title={isListening ? 'Stop voice dictation' : 'Voice dictation'}
                  aria-label={isListening ? 'Stop voice dictation' : 'Start voice dictation'}
                  className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                    isListening
                      ? 'bg-amber-100 text-amber-800 dark:bg-yellow-500/20 dark:text-yellow-300'
                      : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                  }`}
                >
                  {isListening ? <MicOff className="h-4.5 w-4.5" /> : <Mic className="h-4.5 w-4.5" />}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="hidden sm:inline text-[11px] text-slate-400 dark:text-slate-500">
                Enter to send · Shift+Enter for newline
              </span>
              {isStreaming ? (
                <button
                  type="button"
                  onClick={onStop}
                  aria-label="Stop generation"
                  title="Stop generation (Esc)"
                  className="flex h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={attemptSend}
                  disabled={!canSend}
                  aria-label="Send message"
                  title={needsCloudDocConsent ? 'Confirm cloud upload consent first' : 'Send message'}
                  className={`relative z-20 touch-manipulation flex h-10 w-10 items-center justify-center rounded-xl transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                    canSend
                      ? 'bg-sky-600 text-white hover:bg-sky-700 active:scale-95 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 cursor-pointer'
                      : 'bg-slate-100 text-slate-400 cursor-not-allowed dark:bg-slate-800 dark:text-slate-600'
                  }`}
                >
                  <ArrowUp className="h-4.5 w-4.5 stroke-[2.2]" />
                </button>
              )}
            </div>
          </div>
        </div>

        <p className="mt-2 text-center text-[11px] text-slate-400 dark:text-slate-500">
          ELISA-VOICE 2.0 · Supports local PDF, Word, Excel, CSV, code &amp; images. Verify critical outputs.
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
