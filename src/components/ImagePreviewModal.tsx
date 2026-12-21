import React, { useEffect } from 'react';
import { Bookmark, Check, Download, X } from 'lucide-react';

interface ImagePreviewModalProps {
  open: boolean;
  src: string;
  title: string;
  subtitle?: string;
  saved?: boolean;
  onClose: () => void;
  onDownloadPng: () => void;
  onDownloadJpg: () => void;
  onSaveToLibrary?: () => void;
}

export const ImagePreviewModal: React.FC<ImagePreviewModalProps> = ({
  open,
  src,
  title,
  subtitle,
  saved = false,
  onClose,
  onDownloadPng,
  onDownloadJpg,
  onSaveToLibrary,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${title}`}
    >
      <div
        className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
          <div className="min-w-0">
            <h3 className="truncate font-display text-sm font-semibold text-white">{title}</h3>
            {subtitle && (
              <p className="truncate text-[11px] text-slate-400">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close image preview"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 items-center justify-center bg-slate-950 p-4">
          <img
            src={src}
            alt={title}
            referrerPolicy="no-referrer"
            className="max-h-[70vh] w-auto max-w-full rounded-lg object-contain shadow-lg"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-800 bg-slate-900 px-4 py-3">
          <button
            type="button"
            onClick={onDownloadPng}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download PNG</span>
          </button>
          <button
            type="button"
            onClick={onDownloadJpg}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download JPG</span>
          </button>
          {onSaveToLibrary && (
            <button
              type="button"
              onClick={onSaveToLibrary}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-600/20 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-600/30 transition-colors"
            >
              {saved ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Saved</span>
                </>
              ) : (
                <>
                  <Bookmark className="h-3.5 w-3.5" />
                  <span>Save to Library</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
