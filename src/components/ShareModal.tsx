import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Share2,
  X,
} from 'lucide-react';
import { Conversation } from '../types/chat';

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  publicUrl: string;
  activeConversation: Conversation | null;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  isOpen,
  onClose,
  publicUrl,
  activeConversation,
}) => {
  const [copiedSite, setCopiedSite] = useState(false);
  const [chatShareUrl, setChatShareUrl] = useState<string | null>(null);
  const [copiedChat, setCopiedChat] = useState(false);
  const [creatingShare, setCreatingShare] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);

  useEffect(() => {
    setChatShareUrl(null);
    setShareError(null);
    setCopiedChat(false);
  }, [activeConversation?.id, isOpen]);

  if (!isOpen) return null;

  const resolvedWebsiteUrl =
    publicUrl || (typeof window !== 'undefined' ? window.location.origin : '');

  const copyText = async (value: string, markCopied: (done: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(value);
      markCopied(true);
      setTimeout(() => markCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleNativeShare = async (url: string, title: string, text: string) => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch {
        // User cancelled or native share unsupported; fall back to copy
      }
    }
    await copyText(url, setCopiedSite);
  };

  const handleCreateConversationShare = async () => {
    if (!activeConversation || activeConversation.messages.length === 0) return;
    setCreatingShare(true);
    setShareError(null);
    try {
      const res = await fetch('/api/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activeConversation.title,
          model: activeConversation.model,
          messages: activeConversation.messages,
        }),
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not create public conversation link.');
      }
      setChatShareUrl(data.url);
    } catch (err: unknown) {
      setShareError(
        err instanceof Error ? err.message : 'Unable to publish shared conversation.'
      );
    } finally {
      setCreatingShare(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 id="share-modal-title" className="font-display text-base font-bold">
              Share Publicly Worldwide
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Anyone anywhere in the world can open and use ELISA-VOICE with no sign-in required.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Website Public Link */}
          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Globe className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <span>Public Website Link</span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Share this link on WhatsApp, social media, or anywhere online so the public can open ELISA-VOICE directly.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={resolvedWebsiteUrl}
                onFocus={(e) => e.target.select()}
                className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              />
              <button
                type="button"
                onClick={() => void copyText(resolvedWebsiteUrl, setCopiedSite)}
                className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950 whitespace-nowrap"
              >
                {copiedSite ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedSite ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void handleNativeShare(
                    resolvedWebsiteUrl,
                    'ELISA-VOICE',
                    'Try ELISA-VOICE — AI Assistant with live web search.'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>Share via Device</span>
              </button>
              <a
                href={resolvedWebsiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Public URL</span>
              </a>
            </div>
          </div>

          {/* Share Active Conversation */}
          {activeConversation && activeConversation.messages.length > 0 && (
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Link2 className="h-4 w-4 text-amber-500 dark:text-yellow-400" />
                <span>Share This Conversation</span>
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Create a public read-only link for “{activeConversation.title}” so anyone can read it and continue in their own chat.
              </p>

              {!chatShareUrl ? (
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => void handleCreateConversationShare()}
                    disabled={creatingShare}
                    className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                  >
                    {creatingShare ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Creating Public Link...</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="h-3.5 w-3.5" />
                        <span>Create Public Chat Link</span>
                      </>
                    )}
                  </button>
                  {shareError && (
                    <p className="mt-2 text-xs text-red-600 dark:text-red-400">{shareError}</p>
                  )}
                </div>
              ) : (
                <div className="mt-3 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={chatShareUrl}
                    onFocus={(e) => e.target.select()}
                    className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => void copyText(chatShareUrl, setCopiedChat)}
                    className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950 whitespace-nowrap"
                  >
                    {copiedChat ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedChat ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
