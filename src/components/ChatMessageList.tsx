import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Film,
  Globe,
  Music,
  Pencil,
  RefreshCw,
  Square,
  ThumbsDown,
  ThumbsUp,
  Volume2,
} from 'lucide-react';
import { ChatMessage } from '../types/chat';
import { ElisaLogo } from './ElisaLogo';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ChatMessageListProps {
  messages: ChatMessage[];
  isStreaming: boolean;
  onRegenerate: (assistantMessageId: string) => void;
  onContinue: () => void;
  onEditPrompt: (messageId: string, newContent: string) => void;
  onFeedback: (messageId: string, feedback: 'up' | 'down' | null) => void;
  speechOutputEnabled?: boolean;
  speechSpeed?: number;
}

export const ChatMessageList: React.FC<ChatMessageListProps> = ({
  messages,
  isStreaming,
  onRegenerate,
  onContinue,
  onEditPrompt,
  onFeedback,
  speechOutputEnabled = true,
  speechSpeed = 0.97,
}) => {
  const bottomRef = useRef<HTMLDivElement>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
  }, [messages, isStreaming]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSpeak = (id: string, text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingId === id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const cleanText = text.replace(/```[\s\S]*?```/g, 'Code block omitted.').replace(/[#*_`>$]/g, '');
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = speechSpeed;
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);
    setSpeakingId(id);
    window.speechSynthesis.speak(utterance);
  };

  return (
    <div className="flex-1 overflow-y-auto px-3 py-6 sm:px-5">
      <div className="mx-auto max-w-5xl space-y-6 pb-6">
        {messages.map((msg, index) => {
          const isLastMessage = index === messages.length - 1;
          const isCurrentlyStreaming = isStreaming && isLastMessage && msg.role === 'assistant';

          if (msg.role === 'user') {
            const isEditing = editingId === msg.id;

            return (
              <div key={msg.id} className="group flex flex-col items-end">
                <div className="w-full max-w-[88%] sm:max-w-[78%]">
                  {isEditing ? (
                    <div className="rounded-2xl border border-sky-500 bg-white p-3.5 shadow-xs dark:bg-slate-900">
                      <textarea
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        rows={3}
                        autoFocus
                        className="w-full resize-none bg-transparent text-sm text-slate-900 focus:outline-none dark:text-slate-100"
                      />
                      <div className="mt-2.5 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const trimmed = editValue.trim();
                            if (trimmed) {
                              onEditPrompt(msg.id, trimmed);
                            }
                            setEditingId(null);
                          }}
                          className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950"
                        >
                          Save & Regenerate
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-sky-200/80 bg-sky-50/75 px-4 py-3 text-slate-900 dark:border-slate-700/80 dark:bg-slate-800/90 dark:text-slate-100">
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mb-2.5 flex flex-wrap gap-2">
                          {msg.attachments.map((att) =>
                            att.isImage ? (
                              <img
                                key={att.id}
                                src={att.content}
                                alt={att.name}
                                referrerPolicy="no-referrer"
                                className="h-24 w-24 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                              />
                            ) : (
                              <div
                                key={att.id}
                                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                              >
                                {att.mimeType.startsWith('audio/') ? (
                                  <Music className="h-3.5 w-3.5 text-fuchsia-600 dark:text-fuchsia-400" />
                                ) : att.mimeType.startsWith('video/') ? (
                                  <Film className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                                ) : (
                                  <FileText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                                )}
                                <span className="max-w-[180px] truncate">{att.name}</span>
                              </div>
                            )
                          )}
                        </div>
                      )}
                      <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{msg.content}</p>
                    </div>
                  )}

                  {!isEditing && !isStreaming && (
                    <div className="mt-1.5 flex items-center justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <button
                        type="button"
                        onClick={() => handleCopy(msg.id, msg.content)}
                        className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                        title="Copy prompt"
                      >
                        {copiedId === msg.id ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(msg.id);
                          setEditValue(msg.content);
                        }}
                        className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                        title="Edit prompt"
                      >
                        <Pencil className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          }

          return (
            <div key={msg.id} className="group flex items-start gap-3.5">
              <div className="mt-0.5 shrink-0">
                <ElisaLogo size={28} />
              </div>

              <div className="min-w-0 flex-1">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-display font-semibold text-slate-900 dark:text-slate-100">
                    ELISA
                  </span>
                  {msg.model && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px]">{msg.model}</span>
                    </>
                  )}
                  {msg.webSearchUsed && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 dark:text-sky-400">
                        <Globe className="h-3 w-3" />
                        Live Web
                      </span>
                    </>
                  )}
                  {msg.durationMs !== undefined && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums font-mono text-[11px]">
                        {(msg.durationMs / 1000).toFixed(1)}s
                      </span>
                    </>
                  )}
                  {msg.usage && msg.usage.totalTokens > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums font-mono text-[11px]">
                        {msg.usage.totalTokens.toLocaleString()} tokens
                      </span>
                    </>
                  )}
                </div>

                {msg.error ? (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 p-3.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div className="space-y-1">
                        <p className="font-medium">Unable to generate response</p>
                        <p className="text-xs opacity-90">{msg.error}</p>
                      </div>
                    </div>
                  </div>
                ) : msg.content ? (
                  <MarkdownRenderer content={msg.content} />
                ) : (
                  <div className="flex items-center gap-2 py-2 text-sm text-slate-500 dark:text-slate-400">
                    <span className="inline-block h-2 w-2 rounded-full bg-sky-500 animate-pulse" />
                    <span>{msg.webSearchUsed ? 'Searching the web...' : 'Thinking...'}</span>
                  </div>
                )}

                {isCurrentlyStreaming && msg.content && (
                  <span className="mt-1 inline-block h-4 w-1.5 bg-sky-500 align-middle animate-pulse" />
                )}

                {msg.sources && msg.sources.length > 0 && !isCurrentlyStreaming && (
                  <div className="mt-3.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-900/70">
                    <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      <Globe className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                      <span>Web Sources ({msg.sources.length})</span>
                    </div>
                    <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {msg.sources.map((src, i) => (
                        <li key={src.uri}>
                          <a
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs text-slate-700 hover:border-sky-400 hover:text-sky-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-sky-500/60 dark:hover:text-sky-300 transition-colors"
                          >
                            <span className="truncate">
                              <span className="mr-1.5 font-mono text-[10px] text-slate-400 tabular-nums">
                                {i + 1}.
                              </span>
                              {src.title}
                            </span>
                            <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {!isCurrentlyStreaming && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1 text-slate-500 dark:text-slate-400">
                    {msg.content && (
                      <button
                        type="button"
                        onClick={() => handleCopy(msg.id, msg.content)}
                        className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium hover:bg-slate-200/70 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
                        title="Copy response"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span className="text-emerald-700 dark:text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onRegenerate(msg.id)}
                      className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium hover:bg-slate-200/70 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
                      title="Regenerate response"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Regenerate</span>
                    </button>

                    {isLastMessage && msg.content && !msg.error && (
                      <button
                        type="button"
                        onClick={onContinue}
                        className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium hover:bg-slate-200/70 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
                        title="Continue response"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                        <span>Continue</span>
                      </button>
                    )}

                    {speechOutputEnabled &&
                      msg.content &&
                      typeof window !== 'undefined' &&
                      'speechSynthesis' in window && (
                      <button
                        type="button"
                        onClick={() => handleSpeak(msg.id, msg.content)}
                        className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                          speakingId === msg.id
                            ? 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300'
                            : 'hover:bg-slate-200/70 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                        }`}
                        title={speakingId === msg.id ? 'Stop reading' : 'Read aloud'}
                      >
                        {speakingId === msg.id ? (
                          <>
                            <Square className="h-3 w-3 fill-current" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3.5 w-3.5" />
                            <span>Listen</span>
                          </>
                        )}
                      </button>
                    )}

                    {msg.content && !msg.error && (
                      <div className="ml-1 flex items-center gap-0.5 border-l border-slate-200 pl-2 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() =>
                            onFeedback(msg.id, msg.feedback === 'up' ? null : 'up')
                          }
                          aria-label="Helpful response"
                          title="Helpful response"
                          className={`rounded-md p-1 transition-colors ${
                            msg.feedback === 'up'
                              ? 'text-sky-600 bg-sky-50 dark:text-sky-400 dark:bg-sky-500/15'
                              : 'hover:bg-slate-200/70 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                          }`}
                        >
                          <ThumbsUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onFeedback(msg.id, msg.feedback === 'down' ? null : 'down')
                          }
                          aria-label="Unhelpful response"
                          title="Unhelpful response"
                          className={`rounded-md p-1 transition-colors ${
                            msg.feedback === 'down'
                              ? 'text-amber-600 bg-amber-50 dark:text-yellow-400 dark:bg-yellow-500/15'
                              : 'hover:bg-slate-200/70 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                          }`}
                        >
                          <ThumbsDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>
    </div>
  );
};
