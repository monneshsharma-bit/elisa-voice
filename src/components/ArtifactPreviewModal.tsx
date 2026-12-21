import React, { useMemo, useState } from 'react';
import { Code2, Download, Eye, FileArchive, X } from 'lucide-react';
import type { GeneratedProjectFile } from '../types/chat';
import { buildPreviewHtml, generateAndDownloadDocument } from '../lib/documentGenerator';

interface ArtifactPreviewModalProps {
  isOpen: boolean;
  title: string;
  files: GeneratedProjectFile[];
  onClose: () => void;
}

export const ArtifactPreviewModal: React.FC<ArtifactPreviewModalProps> = ({
  isOpen,
  title,
  files,
  onClose,
}) => {
  const previewHtml = useMemo(() => buildPreviewHtml(files), [files]);
  const [tab, setTab] = useState<'preview' | 'code'>(previewHtml ? 'preview' : 'code');
  const [selectedIdx, setSelectedIdx] = useState(0);

  if (!isOpen || files.length === 0) return null;

  const currentFile = files[selectedIdx] || files[0];

  const handleDownloadFile = (f: GeneratedProjectFile) => {
    const blob = new Blob([f.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = f.path;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Project preview"
    >
      <div className="flex h-[84vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2">
            <Code2 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <h2 className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
              {title || 'Generated Project'} ({files.length} files)
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {previewHtml && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setTab('preview')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${
                    tab === 'preview'
                      ? 'bg-white text-sky-700 shadow-xs dark:bg-slate-900 dark:text-sky-300'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('code')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${
                    tab === 'code'
                      ? 'bg-white text-sky-700 shadow-xs dark:bg-slate-900 dark:text-sky-300'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  <span>Files</span>
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() =>
                void generateAndDownloadDocument({
                  format: 'zip',
                  title: title || 'elisa-project',
                  content: '',
                  projectFiles: files,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950"
            >
              <FileArchive className="h-3.5 w-3.5" />
              <span>Download ZIP</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden">
          {tab === 'preview' && previewHtml ? (
            <iframe
              title="Generated website live preview"
              sandbox="allow-scripts"
              srcDoc={previewHtml}
              className="h-full w-full bg-white"
            />
          ) : (
            <div className="flex h-full flex-col sm:flex-row">
              <div className="flex shrink-0 flex-row gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 p-2 sm:w-52 sm:flex-col sm:overflow-y-auto sm:border-r sm:border-b-0 dark:border-slate-800 dark:bg-slate-950/60">
                {files.map((f, i) => (
                  <button
                    key={`${f.path}-${i}`}
                    type="button"
                    onClick={() => setSelectedIdx(i)}
                    className={`truncate rounded-lg px-2.5 py-1.5 text-left text-xs font-medium ${
                      selectedIdx === i
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {f.path}
                  </button>
                ))}
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2 text-xs dark:border-slate-800">
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                    {currentFile.path}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDownloadFile(currentFile)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Download className="h-3 w-3" />
                    <span>Save file</span>
                  </button>
                </div>
                <pre className="min-h-0 flex-1 overflow-auto bg-slate-950 p-4 text-xs leading-relaxed text-slate-100">
                  <code>{currentFile.content}</code>
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
