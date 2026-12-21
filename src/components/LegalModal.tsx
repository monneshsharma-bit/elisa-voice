import React, { useEffect, useState } from 'react';
import { AlertTriangle, FileText, ShieldCheck, X } from 'lucide-react';

export type LegalDocTab = 'privacy' | 'terms' | 'disclaimer';

interface LegalModalProps {
  isOpen: boolean;
  initialTab?: LegalDocTab;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({
  isOpen,
  initialTab = 'privacy',
  onClose,
}) => {
  const [tab, setTab] = useState<LegalDocTab>(initialTab);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 id="legal-modal-title" className="font-display text-base font-bold">
            ELISA-VOICE Legal, Privacy &amp; AI Compliance
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal information"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-3 border-b border-slate-200 px-5 text-xs font-semibold dark:border-slate-800">
          {(
            [
              { id: 'privacy', label: 'Privacy Policy', icon: ShieldCheck },
              { id: 'terms', label: 'Terms of Use', icon: FileText },
              { id: 'disclaimer', label: 'AI Disclaimer', icon: AlertTriangle },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-1.5 border-b-2 py-3 transition-colors ${
                  active
                    ? 'border-sky-600 text-sky-700 dark:border-sky-400 dark:text-sky-300'
                    : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="max-h-[68vh] overflow-y-auto p-5 text-xs leading-relaxed text-slate-700 dark:text-slate-300 space-y-4">
          {tab === 'privacy' && (
            <>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  1. Microphone &amp; Real-Time Voice Data
                </h3>
                <p>
                  Microphone audio is captured strictly when you activate voice dictation or Live Voice mode. Audio frames are streamed solely to generate your spoken response and live transcript. ELISA-VOICE does not record background audio when your mic is idle or muted.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  2. Resume, Documents &amp; Global Job Agent Data
                </h3>
                <p>
                  PDF, Word (.docx), and Excel files are parsed locally inside your device memory first using client-side libraries. Your Master Job Profile, Resume text, Recruiter Q&amp;A Vault, and Application Tracker stay in local storage unless you explicitly send a prompt or click Generate Tailored Application Package.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  3. Guest vs. Registered Accounts &amp; Server-Side Security
                </h3>
                <p>
                  Guests can ask normal text questions without logging in. Protected capabilities—including file/image uploads, media generation, Deep Research, downloadable documents, and Live Voice—require a verified Google / Firebase sign-in. Every protected backend API route independently verifies your Firebase ID token server-side so guest sessions cannot bypass restrictions.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  4. Uploaded Files, Cloud Sync &amp; Account Deletion
                </h3>
                <p>
                  Files uploaded by signed-in users are transmitted securely only to fulfill the current request (image inspection, document analysis, or media editing). When you sync chats or memories to Firebase, they are stored under strict owner-only Firestore rules (<code>request.auth.uid == userId</code>). API keys remain strictly server-side and are never shipped to the browser or synced to Firebase. You can permanently delete your Google-linked ELISA account and all synced cloud records at any time via <strong>Account &rarr; Delete Account</strong>.
                </p>
              </section>
            </>
          )}

          {tab === 'terms' && (
            <>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  1. Acceptable Workspace Usage
                </h3>
                <p>
                  ELISA-VOICE is designed as a productivity, software/electrical engineering, voice, and career workflow assistant. You agree not to submit unlawful content, attempt automated API abuse, or bypass server rate limits (20 AI requests per minute per IP).
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  2. Candidate Ownership of Job Applications
                </h3>
                <p>
                  You retain 100% ownership and responsibility for resumes, cover letters, and recruiter answers generated with the Global Job Agent. Always inspect tailored job documents before submitting applications to employers or job portals.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  3. Original Creative &amp; Audio Outputs
                </h3>
                <p>
                  AI Song Studio generates original musical compositions and voice performances intended for personal enjoyment and creative exploration.
                </p>
              </section>
            </>
          )}

          {tab === 'disclaimer' && (
            <>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  AI Accuracy &amp; Engineering Safety Notice
                </h3>
                <p>
                  Responses, tailored job assets, calculations, and code snippets generated by ELISA-VOICE rely on probabilistic AI models and may occasionally contain errors or outdated regulatory information.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Electrical Design &amp; Professional Standards
                </h3>
                <p>
                  For mission-critical electrical design, ETAP load/short-circuit studies, high-voltage switchgear sizing, IEC/IEEE/NEC code compliance, medical, financial, or legal matters, always verify outputs against certified engineering drawings, stamped standards, and qualified human review.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Image Studio Zero-Cost, Safety &amp; DPDP Act 2023 Policy
                </h3>
                <p>
                  ELISA AI Image Studio follows a zero-cost, privacy-first policy: no automatic paid subscriptions or charges, no silent third-party person-replacing fallbacks when editing photographs, and no use of your uploaded images for AI training. Non-consensual intimate imagery, exploitation involving minors, forged identity documents/certificates, and fraudulent impersonation are strictly blocked. Under India&apos;s Digital Personal Data Protection Act, 2023, you can delete your Studio history metadata and editing sessions anytime using <strong>Delete All Studio Data</strong> inside Image Studio or delete your account entirely. AI-edited exports are labeled transparently and never claim 100% identity preservation.
                </p>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
