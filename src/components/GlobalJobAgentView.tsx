import React, { useEffect, useState } from 'react';
import {
  Briefcase,
  Check,
  Copy,
  Download,
  FileText,
  Globe2,
  Loader2,
  MapPin,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  JobApplicationRecord,
  JobApplicationStatus,
  MasterJobProfile,
  RecruiterQaItem,
  TailoredQaAnswer,
} from '../types/chat';
import { parseDocumentBytes } from '../lib/documentParser';
import { apiUrl } from '../lib/nameExtractor';
import { getAuthHeaders } from '../lib/firebase';

const PROFILE_STORAGE_KEY = 'elisa-job-master-profile-v1';
const QA_STORAGE_KEY = 'elisa-job-qa-vault-v1';
const TRACKER_STORAGE_KEY = 'elisa-job-tracker-v1';

const REGION_OPTIONS = [
  'Europe / Netherlands',
  'Middle East (UAE / Saudi)',
  'India',
  'USA',
  'UK',
  'Singapore',
];

const DEFAULT_MASTER_PROFILE: MasterJobProfile = {
  fullName: '',
  targetRole: 'Electrical Design Engineer',
  preferredRegions: ['Europe / Netherlands', 'Middle East (UAE / Saudi)', 'India', 'USA'],
  expectedSalary: 'Competitive / Regional Market Benchmark',
  visaSponsorship: 'Requires Visa Sponsorship / Open to International Relocation',
  engineeringTools: 'ETAP, AutoCAD Electrical, EPLAN Electric P8, DIgSILENT, IEC 60364 / NEC / IEEE',
  resumeFileName: '',
  resumeText: '',
  updatedAt: Date.now(),
};

const DEFAULT_QA_VAULT: RecruiterQaItem[] = [
  {
    id: 'qa-etap',
    question: 'Describe your hands-on experience with ETAP and AutoCAD Electrical.',
    answer:
      'Extensive experience developing single-line diagrams (SLDs), panel/cable schedules, schematics, and control wiring in AutoCAD Electrical, paired with ETAP load flow, short-circuit, arc-flash, and protective relay coordination studies.',
  },
  {
    id: 'qa-epc',
    question: 'Have you worked on Oil & Gas, Substation, or EPC industrial power projects?',
    answer:
      'Yes, experienced across FEED and detailed engineering phases for MV/LV switchgear, MCCs, hazardous-area equipment selection (ATEX/IECEx), transformer sizing, earthing/lightning protection, and vendor MTO/datasheet reviews.',
  },
  {
    id: 'qa-relocation',
    question: 'What is your relocation willingness and visa sponsorship requirement?',
    answer:
      'Fully open to immediate international relocation across Europe (including the Netherlands), the Middle East, India, or the USA. Visa sponsorship or work permit transfer is required where applicable.',
  },
];

const SAMPLE_JOBS: Array<{
  label: string;
  company: string;
  roleTitle: string;
  location: string;
  jobDescription: string;
}> = [
  {
    label: 'Netherlands · Offshore/Industrial',
    company: 'NorthSea Grid & Marine BV',
    roleTitle: 'Senior Electrical Design Engineer',
    location: 'Rotterdam, Netherlands (Visa Sponsorship)',
    jobDescription:
      'Seeking an Electrical Design Engineer for industrial power distribution & offshore substation modules in the Netherlands. Responsibilities include LV/MV SLD design in AutoCAD Electrical / EPLAN, ETAP short-circuit and load-flow calculations, IEC 60364 compliance, cable sizing, earthing layouts, and FAT/SAT support. Highly skilled migrant visa sponsorship available.',
  },
  {
    label: 'Middle East · Oil & Gas EPC',
    company: 'Gulf PetroPower EPC',
    roleTitle: 'Lead Electrical Engineer - Brownfield & Substations',
    location: 'Abu Dhabi, UAE',
    jobDescription:
      'Deliver detailed electrical engineering packages for upstream Oil & Gas processing facilities: 33kV/11kV switchgear specs, hazardous area classification (IEC 60079 / ATEX), ETAP protection coordination, lighting & earthing calculations, and EPC contractor coordination.',
  },
  {
    label: 'USA · Data Center Power',
    company: 'Apex Critical Infrastructure',
    roleTitle: 'Electrical Power Systems Engineer',
    location: 'Dallas, TX, USA (H-1B / L-1 Eligible)',
    jobDescription:
      'Design redundant N+1 / 2N MV/LV distribution, UPS, generator paralleling switchgear, arc-flash & selective coordination in ETAP/SKM under NEC/NFPA 70E and IEEE standards for hyperscale campuses.',
  },
];

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface GlobalJobAgentViewProps {
  defaultName?: string;
}

export const GlobalJobAgentView: React.FC<GlobalJobAgentViewProps> = ({ defaultName = '' }) => {
  const [profile, setProfile] = useState<MasterJobProfile>(() => {
    const stored = loadJson<MasterJobProfile>(PROFILE_STORAGE_KEY, DEFAULT_MASTER_PROFILE);
    if (!stored.fullName && defaultName && defaultName.toLowerCase() !== 'workspace user') {
      return { ...DEFAULT_MASTER_PROFILE, ...stored, fullName: defaultName };
    }
    return { ...DEFAULT_MASTER_PROFILE, ...stored };
  });

  const [qaVault, setQaVault] = useState<RecruiterQaItem[]>(() =>
    loadJson<RecruiterQaItem[]>(QA_STORAGE_KEY, DEFAULT_QA_VAULT)
  );

  const [tracker, setTracker] = useState<JobApplicationRecord[]>(() =>
    loadJson<JobApplicationRecord[]>(TRACKER_STORAGE_KEY, [])
  );

  const [subTab, setSubTab] = useState<'tailor' | 'profile' | 'qa'>('tailor');
  const [parsingResume, setParsingResume] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  const [newQuestion, setNewQuestion] = useState('');
  const [newAnswer, setNewAnswer] = useState('');

  const [company, setCompany] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [location, setLocation] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [tailorBusy, setTailorBusy] = useState(false);
  const [tailorError, setTailorError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [latestPackage, setLatestPackage] = useState<{
    company: string;
    roleTitle: string;
    location: string;
    jobDescription: string;
    matchScore: number;
    strengths: string[];
    gaps: string[];
    tailoredSummary: string;
    coverLetter: string;
    tailoredAnswers: TailoredQaAnswer[];
  } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // Ignore quota errors
    }
  }, [profile]);

  useEffect(() => {
    try {
      localStorage.setItem(QA_STORAGE_KEY, JSON.stringify(qaVault));
    } catch {
      // Ignore quota errors
    }
  }, [qaVault]);

  useEffect(() => {
    try {
      localStorage.setItem(TRACKER_STORAGE_KEY, JSON.stringify(tracker));
    } catch {
      // Ignore quota errors
    }
  }, [tracker]);

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleResumeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setParsingResume(true);
    setProfileNotice(null);
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseDocumentBytes({
        name: file.name,
        mimeType: file.type || '',
        size: file.size,
        bytes: buf,
      });
      setProfile((prev) => ({
        ...prev,
        resumeFileName: `${parsed.name} (${parsed.summaryMeta})`,
        resumeText: parsed.content.slice(0, 15000),
        updatedAt: Date.now(),
      }));
      setProfileNotice(`Loaded resume "${parsed.name}" locally (${parsed.summaryMeta}).`);
    } catch (err: unknown) {
      setProfileNotice(
        err instanceof Error ? err.message : 'Unable to parse resume file. Try PDF, DOCX, or TXT.'
      );
    } finally {
      setParsingResume(false);
    }
  };

  const handleToggleRegion = (region: string) => {
    setProfile((prev) => {
      const exists = prev.preferredRegions.includes(region);
      return {
        ...prev,
        preferredRegions: exists
          ? prev.preferredRegions.filter((r) => r !== region)
          : [...prev.preferredRegions, region],
        updatedAt: Date.now(),
      };
    });
  };

  const handleAddQa = (e: React.FormEvent) => {
    e.preventDefault();
    const q = newQuestion.trim();
    const a = newAnswer.trim();
    if (!q || !a) return;
    setQaVault((prev) => [
      ...prev,
      { id: `qa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, question: q, answer: a },
    ]);
    setNewQuestion('');
    setNewAnswer('');
  };

  const handleTailorJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobDescription.trim() || tailorBusy) return;
    setTailorBusy(true);
    setTailorError(null);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/jobs/tailor'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          company: company.trim() || 'Target Employer',
          roleTitle: roleTitle.trim() || profile.targetRole || 'Electrical Design Engineer',
          location: location.trim() || 'Global',
          jobDescription: jobDescription.trim(),
          profile: {
            fullName: profile.fullName,
            targetRole: profile.targetRole,
            preferredRegions: profile.preferredRegions,
            expectedSalary: profile.expectedSalary,
            visaSponsorship: profile.visaSponsorship,
            engineeringTools: profile.engineeringTools,
            resumeText: profile.resumeText,
          },
          qaVault: qaVault.map((q) => ({ question: q.question, answer: q.answer })),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        matchScore?: number;
        strengths?: string[];
        gaps?: string[];
        tailoredSummary?: string;
        coverLetter?: string;
        tailoredAnswers?: TailoredQaAnswer[];
      };

      if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }

      setLatestPackage({
        company: company.trim() || 'Target Employer',
        roleTitle: roleTitle.trim() || profile.targetRole || 'Electrical Design Engineer',
        location: location.trim() || 'Global',
        jobDescription: jobDescription.trim(),
        matchScore: Number(data.matchScore ?? 75),
        strengths: data.strengths ?? [],
        gaps: data.gaps ?? [],
        tailoredSummary: data.tailoredSummary ?? '',
        coverLetter: data.coverLetter ?? '',
        tailoredAnswers: data.tailoredAnswers ?? [],
      });
    } catch (err: unknown) {
      setTailorError(err instanceof Error ? err.message : 'Unable to analyze job description.');
    } finally {
      setTailorBusy(false);
    }
  };

  const handleSaveToTracker = (status: JobApplicationStatus) => {
    if (!latestPackage) return;
    const now = Date.now();
    const record: JobApplicationRecord = {
      id: `job-${now}-${Math.random().toString(36).slice(2, 6)}`,
      company: latestPackage.company,
      roleTitle: latestPackage.roleTitle,
      location: latestPackage.location,
      jobDescription: latestPackage.jobDescription,
      matchScore: latestPackage.matchScore,
      status,
      tailoredSummary: latestPackage.tailoredSummary,
      coverLetter: latestPackage.coverLetter,
      tailoredAnswers: latestPackage.tailoredAnswers,
      strengths: latestPackage.strengths,
      gaps: latestPackage.gaps,
      createdAt: now,
      updatedAt: now,
    };
    setTracker((prev) => [record, ...prev]);
  };

  const handleExportCsv = () => {
    if (tracker.length === 0) return;
    const escape = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const headers = ['Company', 'Role', 'Location', 'Match Score %', 'Status', 'Created At'];
    const rows = tracker.map((r) =>
      [
        escape(r.company),
        escape(r.roleTitle),
        escape(r.location),
        escape(r.matchScore),
        escape(r.status),
        escape(new Date(r.createdAt).toISOString()),
      ].join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `elisa-electrical-job-tracker-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-600/15 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300">
              <Briefcase className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50">
                Global Electrical Engineer Job Agent
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Master Resume Vault · Pre-Defined Recruiter Q&amp;A · AI JD Tailorer &amp; Tracker
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900">
            {(
              [
                { id: 'tailor', label: 'AI Job Tailorer' },
                { id: 'profile', label: 'Master Profile & Resume' },
                { id: 'qa', label: `Recruiter Q&A (${qaVault.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`rounded-lg px-3 py-1.5 transition-colors ${
                  subTab === t.id
                    ? 'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Subtab 1: Master Profile & Resume Vault */}
        {subTab === 'profile' && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Master Engineering Profile
              </h2>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={profile.fullName}
                    onChange={(e) => setProfile({ ...profile, fullName: e.target.value, updatedAt: Date.now() })}
                    placeholder="e.g. Rajesh Sharma"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Target Role
                  </label>
                  <input
                    type="text"
                    value={profile.targetRole}
                    onChange={(e) => setProfile({ ...profile, targetRole: e.target.value, updatedAt: Date.now() })}
                    placeholder="Electrical Design Engineer"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Expected Salary / Compensation
                  </label>
                  <input
                    type="text"
                    value={profile.expectedSalary}
                    onChange={(e) =>
                      setProfile({ ...profile, expectedSalary: e.target.value, updatedAt: Date.now() })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Visa Sponsorship &amp; Relocation Status
                  </label>
                  <input
                    type="text"
                    value={profile.visaSponsorship}
                    onChange={(e) =>
                      setProfile({ ...profile, visaSponsorship: e.target.value, updatedAt: Date.now() })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Core Engineering Software &amp; Standards
                </label>
                <input
                  type="text"
                  value={profile.engineeringTools}
                  onChange={(e) =>
                    setProfile({ ...profile, engineeringTools: e.target.value, updatedAt: Date.now() })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2">
                  Preferred Global Regions
                </label>
                <div className="flex flex-wrap gap-2">
                  {REGION_OPTIONS.map((region) => {
                    const selected = profile.preferredRegions.includes(region);
                    return (
                      <button
                        key={region}
                        type="button"
                        onClick={() => handleToggleRegion(region)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400'
                        }`}
                      >
                        <Globe2 className="h-3.5 w-3.5" />
                        <span>{region}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Base Resume Vault
                </h2>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950">
                  {parsingResume ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span>Upload PDF/DOCX</span>
                  <input
                    type="file"
                    accept=".pdf,.docx,.txt,.md"
                    onChange={handleResumeUpload}
                    className="hidden"
                  />
                </label>
              </div>

              {profile.resumeFileName && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                  <FileText className="h-4 w-4 shrink-0" />
                  <span className="truncate font-medium">{profile.resumeFileName}</span>
                </div>
              )}

              {profileNotice && (
                <p className="text-xs text-sky-700 dark:text-sky-300">{profileNotice}</p>
              )}

              <textarea
                rows={10}
                value={profile.resumeText}
                onChange={(e) =>
                  setProfile({ ...profile, resumeText: e.target.value, updatedAt: Date.now() })
                }
                placeholder="Upload your PDF/DOCX resume above or paste your base resume summary/experience here..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>
        )}

        {/* Subtab 2: Recruiter Q&A Vault */}
        {subTab === 'qa' && (
          <div className="space-y-4">
            <form
              onSubmit={handleAddQa}
              className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900"
            >
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Add Fixed Answer to Recruiter Q&amp;A Vault
              </h2>
              <input
                type="text"
                value={newQuestion}
                onChange={(e) => setNewQuestion(e.target.value)}
                placeholder="Recruiter question (e.g. Notice period & earliest start date in Europe?)"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <textarea
                rows={3}
                value={newAnswer}
                onChange={(e) => setNewAnswer(e.target.value)}
                placeholder="Your pre-approved engineering / logistics answer..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={!newQuestion.trim() || !newAnswer.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add to Vault</span>
              </button>
            </form>

            <div className="space-y-3">
              {qaVault.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-start justify-between gap-2">
                    <input
                      type="text"
                      value={item.question}
                      onChange={(e) =>
                        setQaVault((prev) =>
                          prev.map((q) => (q.id === item.id ? { ...q, question: e.target.value } : q))
                        )
                      }
                      className="flex-1 rounded-lg bg-transparent text-xs font-bold text-slate-900 focus:bg-slate-50 focus:px-2 focus:py-1 focus:outline-none dark:text-slate-100 dark:focus:bg-slate-950"
                    />
                    <button
                      type="button"
                      onClick={() => setQaVault((prev) => prev.filter((q) => q.id !== item.id))}
                      aria-label="Delete Q&A item"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={item.answer}
                    onChange={(e) =>
                      setQaVault((prev) =>
                        prev.map((q) => (q.id === item.id ? { ...q, answer: e.target.value } : q))
                      )
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Subtab 3: AI Job Tailorer & Tracker */}
        {subTab === 'tailor' && (
          <div className="space-y-6">
            <form
              onSubmit={handleTailorJob}
              className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Paste Global Job Description for Instant AI Tailoring
                </h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  {SAMPLE_JOBS.map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      onClick={() => {
                        setCompany(sample.company);
                        setRoleTitle(sample.roleTitle);
                        setLocation(sample.location);
                        setJobDescription(sample.jobDescription);
                      }}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="Company name"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                  placeholder="Role title (e.g. Electrical Design Engineer)"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Country / Location (e.g. Netherlands, UAE)"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <textarea
                rows={5}
                value={jobDescription}
                onChange={(e) => setJobDescription(e.target.value)}
                placeholder="Paste the complete job description, required IEC/NEC/ETAP/AutoCAD Electrical skills, and visa notes..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />

              {tailorError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                  {tailorError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Uses {profile.resumeFileName ? `resume "${profile.resumeFileName}"` : 'your Master Profile'} + {qaVault.length} saved Q&amp;As.
                </span>
                <button
                  type="submit"
                  disabled={!jobDescription.trim() || tailorBusy}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950"
                >
                  {tailorBusy ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Tailoring Package...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Generate Match Score &amp; Application</span>
                    </>
                  )}
                </button>
              </div>
            </form>

            {latestPackage && (
              <div className="rounded-2xl border border-sky-200 bg-white p-5 space-y-5 shadow-xs dark:border-sky-900/60 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                        {latestPackage.roleTitle} — {latestPackage.company}
                      </h3>
                    </div>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                      <MapPin className="h-3.5 w-3.5" />
                      <span>{latestPackage.location}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      className={`rounded-xl px-3.5 py-2 text-xs font-bold tabular-nums ${
                        latestPackage.matchScore >= 75
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                          : latestPackage.matchScore >= 55
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                            : 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300'
                      }`}
                    >
                      Match Score: {latestPackage.matchScore}%
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSaveToTracker('Ready to Send')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Save to Tracker (Ready)</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3.5 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                    <h4 className="text-xs font-bold text-emerald-900 dark:text-emerald-300 mb-1.5">
                      Key Alignment Strengths
                    </h4>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                      {latestPackage.strengths.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5 dark:border-amber-900/50 dark:bg-amber-950/20">
                    <h4 className="text-xs font-bold text-amber-900 dark:text-amber-300 mb-1.5">
                      Gaps &amp; Interview Watchouts
                    </h4>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                      {latestPackage.gaps.map((g, idx) => (
                        <li key={idx}>{g}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Tailored Resume Summary
                    </h4>
                    <button
                      type="button"
                      onClick={() => void copyText('summary', latestPackage.tailoredSummary)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:underline dark:text-sky-400"
                    >
                      {copiedId === 'summary' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedId === 'summary' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 whitespace-pre-wrap">
                    {latestPackage.tailoredSummary}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Tailored Cover Letter
                    </h4>
                    <button
                      type="button"
                      onClick={() => void copyText('cover', latestPackage.coverLetter)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:underline dark:text-sky-400"
                    >
                      {copiedId === 'cover' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedId === 'cover' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 whitespace-pre-wrap">
                    {latestPackage.coverLetter}
                  </p>
                </div>

                {latestPackage.tailoredAnswers.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Auto-Filled Recruiter Q&amp;A Responses
                    </h4>
                    <div className="space-y-2">
                      {latestPackage.tailoredAnswers.map((qa, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              Q: {qa.question}
                            </span>
                            <button
                              type="button"
                              onClick={() => void copyText(`qa-${idx}`, qa.answer)}
                              className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-sky-700 hover:underline dark:text-sky-400"
                            >
                              {copiedId === `qa-${idx}` ? (
                                <Check className="h-3 w-3" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              <span>{copiedId === `qa-${idx}` ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                          <p className="mt-1.5 text-slate-700 dark:text-slate-300">{qa.answer}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Application Status Tracker */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Application Status Tracker ({tracker.length})
                </h2>
                <button
                  type="button"
                  disabled={tracker.length === 0}
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export CSV</span>
                </button>
              </div>

              {tracker.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No tailored applications tracked yet. Generate an application above and save it here.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {tracker.map((rec) => (
                    <div
                      key={rec.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                          {rec.roleTitle} · {rec.company}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {rec.location} · Match {rec.matchScore}% · {new Date(rec.createdAt).toLocaleDateString()}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          value={rec.status}
                          onChange={(e) => {
                            const nextStatus = e.target.value as JobApplicationStatus;
                            setTracker((prev) =>
                              prev.map((item) =>
                                item.id === rec.id
                                  ? { ...item, status: nextStatus, updatedAt: Date.now() }
                                  : item
                              )
                            );
                          }}
                          aria-label={`Status for ${rec.company}`}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                        >
                          <option value="Ready to Send">Ready to Send</option>
                          <option value="Applied">Applied</option>
                          <option value="Manual Review">Manual Review</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setTracker((prev) => prev.filter((item) => item.id !== rec.id))
                          }
                          aria-label={`Remove ${rec.company}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
