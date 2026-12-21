import React, { useEffect, useState } from 'react';
import { Check, Download, FileText, Loader2, X } from 'lucide-react';
import { ExportDocFormat, generateAndDownloadDocument } from '../lib/documentGenerator';

interface DocumentCreatorModalProps {
  isOpen: boolean;
  initialTitle?: string;
  initialContent?: string;
  onClose: () => void;
}

const FORMATS: Array<{ id: ExportDocFormat; label: string; desc: string }> = [
  { id: 'pdf', label: 'PDF', desc: 'Formatted report' },
  { id: 'docx', label: 'DOCX', desc: 'Microsoft Word' },
  { id: 'xlsx', label: 'XLSX', desc: 'Excel sheet' },
  { id: 'pptx', label: 'PPTX', desc: 'PowerPoint deck' },
  { id: 'csv', label: 'CSV', desc: 'Data table' },
  { id: 'txt', label: 'TXT', desc: 'Plain text' },
  { id: 'html', label: 'HTML', desc: 'Web document' },
  { id: 'zip', label: 'ZIP', desc: 'Archive bundle' },
];

export const DocumentCreatorModal: React.FC<DocumentCreatorModalProps> = ({
  isOpen,
  initialTitle = 'ELISA-VOICE Document',
  initialContent = '',
  onClose,
}) => {
  const [title, setTitle] = useState(initialTitle);
  const [content, setContent] = useState(initialContent);
  const [format, setFormat] = useState<ExportDocFormat>('pdf');
  const [busy, setBusy] = useState(false);
  const [doneFile, setDoneFile] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTitle(initialTitle || 'ELISA-VOICE Document');
      setContent(initialContent || '');
      setDoneFile(null);
      setErrorMsg(null);
    }
  }, [isOpen, initialTitle, initialContent]);

  if (!isOpen) return null;

  const handleExport = async () => {
    if (!content.trim()) {
      setErrorMsg('Please enter or generate some content before downloading.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setDoneFile(null);
    try {
      const saved = await generateAndDownloadDocument({
        format,
        title,
        content,
      });
      setDoneFile(saved);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Document generation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Create downloadable document"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <FileText className="h-4.5 w-4.5 text-sky-600 dark:text-sky-400" />
            <h2 className="font-display text-base font-bold">
              Create &amp; Download Document
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document creator"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Document Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Export Format
            </label>
            <div className="grid grid-cols-4 gap-2">
              {FORMATS.map((item) => {
                const active = format === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFormat(item.id)}
                    className={`rounded-xl border px-2.5 py-2 text-left transition ${
                      active
                        ? 'border-sky-600 bg-sky-50 text-sky-900 dark:border-sky-400 dark:bg-sky-950/50 dark:text-sky-100'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="text-xs font-bold">{item.label}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">{item.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Content (Markdown headings &amp; tables auto-format for DOCX, XLSX, PPTX, PDF)
            </label>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={8}
              placeholder="# Executive Summary&#10;Write or paste content here..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          {doneFile && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
              <Check className="h-4 w-4 shrink-0" />
              <span>Downloaded <strong>{doneFile}</strong> successfully.</span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Close
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              <span>Generate &amp; Download {format.toUpperCase()}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
