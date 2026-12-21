import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Film,
  Globe,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  LocateFixed,
  MapPin,
  MessageSquare,
  Mic,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import {
  Conversation,
  LibraryVisualAsset,
  PluginSettings,
  ScheduledTask,
  SidebarPrefs,
} from '../types/chat';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ImagePreviewModal } from './ImagePreviewModal';
import { ImageStudioPanel } from './ImageStudioPanel';
import { apiUrl } from '../lib/nameExtractor';
import { resolveImageUrlToDataUrl } from '../lib/imageIntent';
import {
  finalizeAndValidateEditedImage,
  prepareLocalizedEditMask,
  runFreeClientImageEngine,
} from '../lib/freeImageEngine';
import { getAuthHeaders } from '../lib/firebase';

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function getVisualSrc(asset: Pick<LibraryVisualAsset, 'svg' | 'imageDataUrl'>): string {
  if (asset.imageDataUrl) return asset.imageDataUrl;
  return svgToDataUrl(asset.svg || '');
}

async function downloadVisualAsFormat(
  asset: Pick<LibraryVisualAsset, 'svg' | 'imageDataUrl' | 'title'>,
  format: 'png' | 'jpg'
) {
  const safeName =
    asset.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'elisa-visual';

  const img = new Image();
  img.crossOrigin = 'anonymous';
  const dataUrl = getVisualSrc(asset);
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Failed to render image'));
    img.src = dataUrl;
  });

  const width = img.naturalWidth || 1080;
  const height = img.naturalHeight || 1080;
  const canvas = document.createElement('canvas');
  canvas.width = asset.imageDataUrl ? width : width * 2;
  canvas.height = asset.imageDataUrl ? height : height * 2;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    if (format === 'jpg') {
      ctx.fillStyle = '#0B1120';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    if (!asset.imageDataUrl) {
      ctx.scale(2, 2);
    }
    ctx.drawImage(img, 0, 0, width, height);
    const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
    const outUrl = canvas.toDataURL(mime, 0.94);
    const a = document.createElement('a');
    a.href = outUrl;
    a.download = `${safeName}.${format}`;
    a.click();
  }
}

/* ------------------------------------------------------------------ */
/* 1. Images Studio View (Live Visual Generation & Multimodal Vision) */
/* ------------------------------------------------------------------ */
interface ImagesViewProps {
  visuals: LibraryVisualAsset[];
  initialMode?: 'generate' | 'edit' | 'video' | 'analyze';
  initialSourceImage?: { dataUrl: string; prompt?: string; nonce: number } | null;
  onSaveVisual: (asset: LibraryVisualAsset) => void;
  onDeleteVisual: (id: string) => void;
  onStartChatWithPrompt: (prompt: string) => void;
}

interface GeneratedVideoReel {
  id: string;
  title: string;
  prompt: string;
  videoUrl: string;
  durationSec: number;
  createdAt: number;
}

async function renderSvgToAnimatedWebm(
  svg: string,
  title: string,
  styleLabel: string,
  onProgress: (pct: number) => void
): Promise<{ url: string; durationSec: number }> {
  const img = new Image();
  const dataUrl = svgToDataUrl(svg);
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Failed to load visual frame for video rendering.'));
    img.src = dataUrl;
  });

  const width = 960;
  const height = 540;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas unavailable for video encoding.');
  }

  if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
    throw new Error('Video recording is not supported in this browser runtime.');
  }

  const stream = canvas.captureStream(30);
  const mimeCandidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const selectedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
  const recorder = selectedMime
    ? new MediaRecorder(stream, { mimeType: selectedMime, videoBitsPerSecond: 2_500_000 })
    : new MediaRecorder(stream);

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const durationSec = 4;
  const totalFrames = durationSec * 30;

  return new Promise<{ url: string; durationSec: number }>((resolve, reject) => {
    recorder.onerror = () => reject(new Error('MediaRecorder failed while building the video reel.'));
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: selectedMime || 'video/webm' });
      const url = URL.createObjectURL(blob);
      onProgress(100);
      resolve({ url, durationSec });
    };

    recorder.start(100);
    let frame = 0;

    const drawFrame = () => {
      const t = frame / totalFrames;
      const ease = 0.5 - 0.5 * Math.cos(Math.PI * t);
      const scale = 1 + 0.12 * ease;
      const panX = Math.sin(t * Math.PI * 2) * 18;
      const panY = Math.cos(t * Math.PI) * 10;

      ctx.fillStyle = '#070d1c';
      ctx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.translate(width / 2 + panX, height / 2 + panY);
      ctx.scale(scale, scale);
      ctx.drawImage(img, -width / 2, -height / 2, width, height);
      ctx.restore();

      // Subtle atmospheric light sweep
      const sweepX = -width * 0.3 + width * 1.6 * t;
      const sweepGrad = ctx.createLinearGradient(sweepX - 180, 0, sweepX + 180, height);
      sweepGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
      sweepGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.16)');
      sweepGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = sweepGrad;
      ctx.fillRect(0, 0, width, height);

      // Floating motion particles
      for (let p = 0; p < 14; p++) {
        const px = ((p * 89 + frame * (1.2 + (p % 3) * 0.4)) % (width + 40)) - 20;
        const py = ((p * 61 + Math.sin(t * 6.28 + p) * 28 + height) % height);
        ctx.fillStyle = `rgba(186, 230, 253, ${0.18 + (p % 4) * 0.08})`;
        ctx.beginPath();
        ctx.arc(px, py, 1.8 + (p % 3), 0, Math.PI * 2);
        ctx.fill();
      }

      // Clean editorial lower-third caption overlay
      const captionGrad = ctx.createLinearGradient(0, height - 110, 0, height);
      captionGrad.addColorStop(0, 'rgba(7, 13, 28, 0)');
      captionGrad.addColorStop(1, 'rgba(7, 13, 28, 0.85)');
      ctx.fillStyle = captionGrad;
      ctx.fillRect(0, height - 110, width, 110);

      ctx.fillStyle = 'rgba(56, 189, 248, 0.95)';
      ctx.font = '600 13px system-ui, -apple-system, sans-serif';
      ctx.fillText(`ELISA-VOICE STUDIO · ${styleLabel.toUpperCase()}`, 32, height - 56);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 22px system-ui, -apple-system, sans-serif';
      const displayTitle = title.length > 52 ? `${title.slice(0, 52)}...` : title;
      ctx.fillText(displayTitle, 32, height - 28);

      onProgress(Math.min(96, Math.round((frame / totalFrames) * 95)));
      frame++;

      if (frame <= totalFrames) {
        window.setTimeout(drawFrame, 33);
      } else {
        recorder.stop();
      }
    };

    drawFrame();
  });
}

export const ImagesView: React.FC<ImagesViewProps> = ({
  visuals,
  initialMode = 'generate',
  initialSourceImage = null,
  onSaveVisual,
  onDeleteVisual,
  onStartChatWithPrompt,
}) => {
  const [mode, setMode] = useState<'generate' | 'edit' | 'video' | 'analyze'>(initialSourceImage ? 'edit' : initialMode);
  useEffect(() => {
    if (initialSourceImage) {
      setMode('edit');
    }
  }, [initialSourceImage]);
  const [engine, setEngine] = useState<'free-ai' | 'auto' | 'gemini-image' | 'local-sd' | 'openai' | 'gemini-svg'>('free-ai');
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState('Photorealistic');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '4:3' | '3:4'>('1:1');
  const [loading, setLoading] = useState(false);
  const [videoProgress, setVideoProgress] = useState<number>(0);
  const [videos, setVideos] = useState<GeneratedVideoReel[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [previewAsset, setPreviewAsset] = useState<LibraryVisualAsset | null>(null);

  // Separate Edit Image feature state
  const [editSource, setEditSource] = useState<{
    dataUrl: string;
    mimeType: string;
    name: string;
  } | null>(null);
  const [editPrompt, setEditPrompt] = useState('');
  const [editResult, setEditResult] = useState<LibraryVisualAsset | null>(null);

  const [uploadPreview, setUploadPreview] = useState<{
    dataUrl: string;
    mimeType: string;
    name: string;
  } | null>(null);
  const [analysisPrompt, setAnalysisPrompt] = useState('');
  const [analysisResult, setAnalysisResult] = useState<string | null>(null);

  const promptHistory = useMemo(
    () => Array.from(new Set(visuals.map((v) => v.prompt).filter(Boolean))).slice(0, 6),
    [visuals]
  );

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = prompt.trim();
    if (!clean || loading) return;

    setLoading(true);
    setError(null);
    try {
      const targetAspect = mode === 'video' ? '16:9' : aspectRatio;
      const authHeaders = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/images/studio'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          mode: 'generate',
          engine: mode === 'video' ? 'gemini-svg' : engine,
          prompt: clean,
          style,
          aspectRatio: targetAspect,
        }),
      });
      const data = (await res.json()) as {
        title?: string;
        svg?: string;
        imageDataUrl?: string;
        needsClientHfRender?: boolean;
        enhancedPrompt?: string;
        editInstruction?: string;
        retryPrompt?: string;
        verifyRequirement?: string;
        hfWidth?: number;
        hfHeight?: number;
        clientFallbackUrl?: string;
        engineUsed?: string;
        style?: string;
        aspectRatio?: '1:1' | '16:9' | '4:3' | '3:4';
        error?: string;
      };
      let resolvedImageDataUrl = data.imageDataUrl;
      let usedEngine = data.engineUsed || engine;
      if (!resolvedImageDataUrl && data.needsClientHfRender && data.enhancedPrompt) {
        const clientRes = await runFreeClientImageEngine({
          isEdit: false,
          enhancedPrompt: data.enhancedPrompt,
          retryPrompt: data.retryPrompt,
          verifyRequirement: data.verifyRequirement,
          clientFallbackUrl: data.clientFallbackUrl,
          width: data.hfWidth || 768,
          height: data.hfHeight || 768,
          authHeaders,
        });
        resolvedImageDataUrl = clientRes.imageDataUrl;
        usedEngine = clientRes.engineUsed;
      } else if (!resolvedImageDataUrl && data.clientFallbackUrl) {
        resolvedImageDataUrl = await resolveImageUrlToDataUrl(data.clientFallbackUrl);
      }
      if (!res.ok || (!data.svg && !resolvedImageDataUrl)) {
        throw new Error(data.error || 'Failed to generate visual artwork.');
      }

      const title = data.title || clean.slice(0, 60);
      if (mode === 'video' && data.svg) {
        setVideoProgress(8);
        const reel = await renderSvgToAnimatedWebm(
          data.svg,
          title,
          data.style || style,
          setVideoProgress
        );
        setVideos((prev) => [
          {
            id: `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            prompt: clean,
            videoUrl: reel.url,
            durationSec: reel.durationSec,
            createdAt: Date.now(),
          },
          ...prev,
        ]);
      } else {
        onSaveVisual({
          id: `vis-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title,
          prompt: clean,
          style: data.style || style,
          aspectRatio: data.aspectRatio || aspectRatio,
          svg: data.svg,
          imageDataUrl: resolvedImageDataUrl,
          engineUsed: usedEngine,
          createdAt: Date.now(),
        });
      }

      setPrompt('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to generate media.');
    } finally {
      setLoading(false);
      setVideoProgress(0);
    }
  };

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadPreview({
          dataUrl: reader.result,
          mimeType: file.type || 'image/png',
          name: file.name,
        });
        setAnalysisResult(null);
        setError(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadPreview || loading) return;
    setLoading(true);
    setError(null);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/images/studio'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          mode: 'analyze',
          imageDataUrl: uploadPreview.dataUrl,
          mimeType: uploadPreview.mimeType,
          prompt: analysisPrompt.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { analysis?: string; error?: string };
      if (!res.ok || !data.analysis) {
        throw new Error(data.error || 'Failed to analyze image.');
      }
      setAnalysisResult(data.analysis);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Image analysis failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleUploadEditSource = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setEditSource({
          dataUrl: reader.result,
          mimeType: file.type || 'image/png',
          name: file.name,
        });
        setEditResult(null);
        setError(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleEditImage = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = editPrompt.trim();
    if (!editSource || !clean || loading) return;

    setLoading(true);
    setError(null);
    try {
      const authHeaders = await getAuthHeaders();
      const maskPlan = await prepareLocalizedEditMask({
        sourceImageDataUrl: editSource.dataUrl,
        mimeType: editSource.mimeType,
        instruction: clean,
        authHeaders,
      });

      const res = await fetch(apiUrl('/api/images/studio'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          mode: 'edit',
          engine: 'auto',
          imageDataUrl: editSource.dataUrl,
          mimeType: editSource.mimeType,
          maskDataUrl: maskPlan.maskDataUrl,
          editScope: maskPlan.editScope,
          hasHuman: maskPlan.hasHuman,
          targetObject: maskPlan.targetObject,
          editPrompt: maskPlan.editPrompt,
          prompt: clean,
          style,
          aspectRatio,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        title?: string;
        imageDataUrl?: string;
        usedHardMask?: boolean;
        needsClientHfRender?: boolean;
        enhancedPrompt?: string;
        editInstruction?: string;
        retryPrompt?: string;
        verifyRequirement?: string;
        hfWidth?: number;
        hfHeight?: number;
        clientFallbackUrl?: string;
        engineUsed?: string;
        style?: string;
        aspectRatio?: '1:1' | '16:9' | '4:3' | '3:4';
        error?: string;
      };
      let resolvedImageDataUrl = data.imageDataUrl;
      let usedEngine = data.engineUsed || 'gemini-nano-banana-3';
      if (resolvedImageDataUrl) {
        const validation = await finalizeAndValidateEditedImage({
          sourceImageDataUrl: editSource.dataUrl,
          editedImageDataUrl: resolvedImageDataUrl,
          maskDataUrl: maskPlan.maskDataUrl,
          editScope: maskPlan.editScope,
          hasHuman: maskPlan.hasHuman,
          requirement: maskPlan.verificationChecklist || clean,
          authHeaders,
          skipMaskComposite: Boolean(data.usedHardMask) && maskPlan.editScope === 'global',
        });
        if (!validation.accepted) {
          throw new Error(
            `Source Image Lock rejected the edited output. ${
              !validation.samePersonIdentity
                ? 'The result altered or replaced the original person.'
                : validation.reason || 'Validation failed.'
            }`
          );
        }
        resolvedImageDataUrl = validation.finalDataUrl;
      } else if (data.needsClientHfRender && data.enhancedPrompt) {
        const clientRes = await runFreeClientImageEngine({
          isEdit: true,
          sourceImageDataUrl: editSource.dataUrl,
          maskDataUrl: maskPlan.maskDataUrl,
          editScope: maskPlan.editScope,
          hasHuman: maskPlan.hasHuman,
          targetObject: maskPlan.targetObject,
          allowTextToImageFallback: false,
          editInstruction: maskPlan.editPrompt || data.editInstruction,
          enhancedPrompt: data.enhancedPrompt,
          retryPrompt: data.retryPrompt,
          verifyRequirement: maskPlan.verificationChecklist || data.verifyRequirement,
          clientFallbackUrl: undefined,
          width: maskPlan.width || data.hfWidth || 768,
          height: maskPlan.height || data.hfHeight || 768,
          authHeaders,
        });
        resolvedImageDataUrl = clientRes.imageDataUrl;
        usedEngine = clientRes.engineUsed;
      }
      if (!res.ok || !resolvedImageDataUrl) {
        throw new Error(data.error || 'Failed to edit image without replacing the source subject.');
      }
      const editedAsset: LibraryVisualAsset = {
        id: `vis-edit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: data.title || `Edited: ${clean.slice(0, 48)}`,
        prompt: clean,
        style: data.style || style,
        aspectRatio: data.aspectRatio || aspectRatio,
        imageDataUrl: resolvedImageDataUrl,
        engineUsed: usedEngine,
        createdAt: Date.now(),
      };
      setEditResult(editedAsset);
      onSaveVisual(editedAsset);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Image editing failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Images & Video Studio
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Generate real PNG/JPG images, edit uploaded photos separately, render videos (.webm), or inspect images with Gemini.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setMode('generate');
                setError(null);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'generate'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Create Image
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('edit');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'edit'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>Edit Image</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('video');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'video'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Film className="h-3.5 w-3.5" />
              <span>Create Video</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('analyze');
                setError(null);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'analyze'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Inspect Image
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        {mode === 'generate' || mode === 'edit' ? (
          <ImageStudioPanel
            initialTab={mode === 'edit' ? 'edit' : 'generate'}
            initialSourceImage={initialSourceImage}
            visuals={visuals}
            onSaveVisual={onSaveVisual}
            onPreviewAsset={setPreviewAsset}
          />
        ) : null}

        {mode === 'video' ? (
          <>
            <form
              onSubmit={handleGenerate}
              className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900/90"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {mode === 'video'
                    ? 'Describe your animated 16:9 video scene (rendered & downloadable as WebM)'
                    : 'Describe the visual, diagram, or illustration'}
                </label>
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={3}
                  placeholder="e.g. A glowing futuristic neural network emblem in deep navy and sky blue with orbital rings..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <select
                    value={style}
                    onChange={(e) => setStyle(e.target.value)}
                    aria-label="Visual style"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
                  >
                    <option>Photorealistic</option>
                    <option>Digital Illustration</option>
                    <option>Editorial Infographic</option>
                    <option>Architectural Blueprint</option>
                    <option>Minimal Geometric Poster</option>
                    <option>Isometric Tech Concept</option>
                  </select>

                </div>

                <button
                  type="submit"
                  disabled={!prompt.trim() || loading}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>
                        {videoProgress > 0 ? `Rendering Video ${videoProgress}%...` : 'Generating Scene...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Film className="h-3.5 w-3.5" />
                      <span>Generate Video Reel</span>
                    </>
                  )}
                </button>
              </div>
            </form>

            {mode === 'video' ? (
              videos.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center dark:border-slate-800 dark:bg-slate-900/40">
                  <Film className="mx-auto h-8 w-8 text-slate-400" />
                  <h3 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    No video reels rendered yet
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Describe any concept above to render a smooth animated 16:9 WebM video reel you can preview and download.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {videos.map((vid) => (
                    <div
                      key={vid.id}
                      className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/90"
                    >
                      <div className="bg-slate-950 p-2">
                        <video
                          src={vid.videoUrl}
                          controls
                          loop
                          playsInline
                          className="aspect-video w-full rounded-lg bg-black"
                        />
                      </div>
                      <div className="p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {vid.title}
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {vid.durationSec}s Animated Reel · 16:9 WebM
                          </p>
                        </div>
                        <a
                          href={vid.videoUrl}
                          download={`${vid.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'elisa-reel'}.webm`}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>WebM</span>
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : null}
          </>
        ) : null}

        {(mode === 'generate' || mode === 'edit') && visuals.length > 0 && (
          <div className="space-y-3 pt-2">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Saved Studio Library ({visuals.length})
            </h2>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {visuals.map((item) => (
                <div
                  key={item.id}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/90"
                >
                  <div className="flex items-center justify-center bg-slate-950 p-3">
                    <img
                      src={getVisualSrc(item)}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="max-h-72 w-full rounded-lg object-contain"
                    />
                  </div>
                  <div className="space-y-3 p-4">
                    <div>
                      <h3 className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {item.style} · {item.aspectRatio} ·{' '}
                        {new Date(item.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-1 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => setPreviewAsset(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Preview</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadVisualAsFormat(item, 'png')}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>PNG</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadVisualAsFormat(item, 'jpg')}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>JPG</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onStartChatWithPrompt(
                            `Let's refine and expand on this visual concept: "${item.prompt}" (${item.style}).`
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-100 dark:bg-sky-500/15 dark:text-sky-300 dark:hover:bg-sky-500/25"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>Discuss in Chat</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteVisual(item.id)}
                        aria-label="Delete visual"
                        className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {mode === 'analyze' && (
          <form
            onSubmit={handleAnalyze}
            className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900/90"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Upload Image for Live Gemini Vision
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Extract text, analyze UI/diagrams, or get detailed image insights.
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700">
                <Upload className="h-3.5 w-3.5" />
                <span>{uploadPreview ? 'Change Image' : 'Choose Image'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleUploadImage}
                  className="hidden"
                />
              </label>
            </div>

            {uploadPreview && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                <img
                  src={uploadPreview.dataUrl}
                  alt={uploadPreview.name}
                  referrerPolicy="no-referrer"
                  className="mx-auto max-h-64 rounded-lg object-contain"
                />
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={analysisPrompt}
                onChange={(e) => setAnalysisPrompt(e.target.value)}
                placeholder="Optional question about the image (e.g. Extract all text or explain this diagram)"
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={!uploadPreview || loading}
                className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950"
              >
                {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Analyze'}
              </button>
            </div>

            {analysisResult && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                <MarkdownRenderer content={analysisResult} />
              </div>
            )}
          </form>
        )}
      </div>

      {previewAsset && (
        <ImagePreviewModal
          open
          src={getVisualSrc(previewAsset)}
          title={previewAsset.title}
          subtitle={`${previewAsset.style} · ${previewAsset.aspectRatio}${previewAsset.engineUsed ? ` · ${previewAsset.engineUsed}` : ''}`}
          saved
          onClose={() => setPreviewAsset(null)}
          onDownloadPng={() => void downloadVisualAsFormat(previewAsset, 'png')}
          onDownloadJpg={() => void downloadVisualAsFormat(previewAsset, 'jpg')}
        />
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 2. Library View (Aggregates Images, Uploaded Files & Code Snippets) */
/* ------------------------------------------------------------------ */
interface LibraryViewProps {
  conversations: Conversation[];
  visuals: LibraryVisualAsset[];
  onDeleteVisual: (id: string) => void;
  onOpenConversation: (conversationId: string) => void;
  onOpenImagesStudio: () => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  conversations,
  visuals,
  onDeleteVisual,
  onOpenConversation,
  onOpenImagesStudio,
}) => {
  const [tab, setTab] = useState<'media' | 'files' | 'code'>('media');
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const chatImageAttachments = useMemo(() => {
    const items: Array<{
      id: string;
      name: string;
      content: string;
      conversationId: string;
      conversationTitle: string;
      createdAt: number;
    }> = [];
    for (const c of conversations) {
      for (const m of c.messages) {
        for (const a of m.attachments ?? []) {
          if (a.isImage) {
            items.push({
              id: a.id,
              name: a.name,
              content: a.content,
              conversationId: c.id,
              conversationTitle: c.title,
              createdAt: m.createdAt,
            });
          }
        }
      }
    }
    return items;
  }, [conversations]);

  const chatFiles = useMemo(() => {
    const items: Array<{
      id: string;
      name: string;
      size: number;
      content: string;
      conversationId: string;
      conversationTitle: string;
      createdAt: number;
    }> = [];
    for (const c of conversations) {
      for (const m of c.messages) {
        for (const a of m.attachments ?? []) {
          if (!a.isImage) {
            items.push({
              id: a.id,
              name: a.name,
              size: a.size,
              content: a.content,
              conversationId: c.id,
              conversationTitle: c.title,
              createdAt: m.createdAt,
            });
          }
        }
      }
    }
    return items;
  }, [conversations]);

  const codeSnippets = useMemo(() => {
    const snippets: Array<{
      id: string;
      lang: string;
      code: string;
      conversationId: string;
      conversationTitle: string;
      createdAt: number;
    }> = [];
    const fenceRe = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    for (const c of conversations) {
      for (const m of c.messages) {
        if (m.role !== 'assistant' || !m.content) continue;
        let match: RegExpExecArray | null;
        let idx = 0;
        while ((match = fenceRe.exec(m.content)) !== null) {
          const code = match[2].trim();
          if (code.length > 10) {
            snippets.push({
              id: `${m.id}-code-${idx++}`,
              lang: match[1] || 'text',
              code,
              conversationId: c.id,
              conversationTitle: c.title,
              createdAt: m.createdAt,
            });
          }
        }
      }
    }
    return snippets;
  }, [conversations]);

  const q = query.trim().toLowerCase();

  const filteredVisuals = visuals.filter(
    (v) => !q || v.title.toLowerCase().includes(q) || v.prompt.toLowerCase().includes(q)
  );
  const filteredChatImages = chatImageAttachments.filter(
    (i) => !q || i.name.toLowerCase().includes(q) || i.conversationTitle.toLowerCase().includes(q)
  );
  const filteredFiles = chatFiles.filter(
    (f) => !q || f.name.toLowerCase().includes(q) || f.conversationTitle.toLowerCase().includes(q)
  );
  const filteredSnippets = codeSnippets.filter(
    (s) =>
      !q ||
      s.lang.toLowerCase().includes(q) ||
      s.code.toLowerCase().includes(q) ||
      s.conversationTitle.toLowerCase().includes(q)
  );

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Library
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              All generated visuals, chat images, uploaded documents, and code blocks in one place.
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setTab('media')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                tab === 'media'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Images ({visuals.length + chatImageAttachments.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('files')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                tab === 'files'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Files ({chatFiles.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('code')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                tab === 'code'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Code ({codeSnippets.length})
            </button>
          </div>
        </div>

        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter library items..."
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        {tab === 'media' && (
          <>
            {filteredVisuals.length === 0 && filteredChatImages.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center dark:border-slate-800 dark:bg-slate-900/40">
                <Layers className="mx-auto h-8 w-8 text-slate-400" />
                <h3 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Your media library is empty
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Create artwork in Images Studio or upload images in any conversation.
                </p>
                <button
                  type="button"
                  onClick={onOpenImagesStudio}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span>Open Images Studio</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredVisuals.map((v) => (
                  <div
                    key={v.id}
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/90"
                  >
                    <div className="bg-slate-950 p-2">
                      <img
                        src={getVisualSrc(v)}
                        alt={v.title}
                        referrerPolicy="no-referrer"
                        className="h-44 w-full object-contain rounded"
                      />
                    </div>
                    <div className="p-3.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {v.title}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Studio · {v.aspectRatio}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void downloadVisualAsFormat(v, 'png')}
                          title="Download PNG"
                          className="rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          PNG
                        </button>
                        <button
                          type="button"
                          onClick={() => void downloadVisualAsFormat(v, 'jpg')}
                          title="Download JPG"
                          className="rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          JPG
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteVisual(v.id)}
                          title="Remove visual"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}

                {filteredChatImages.map((img) => (
                  <div
                    key={img.id}
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/90"
                  >
                    <img
                      src={img.content}
                      alt={img.name}
                      referrerPolicy="no-referrer"
                      className="h-48 w-full object-cover bg-slate-100 dark:bg-slate-950"
                    />
                    <div className="p-3.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {img.name}
                        </div>
                        <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          Chat · {img.conversationTitle}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenConversation(img.conversationId)}
                        className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                      >
                        Open
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'files' && (
          <>
            {filteredFiles.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center dark:border-slate-800 dark:bg-slate-900/40">
                <FileText className="mx-auto h-8 w-8 text-slate-400" />
                <p className="mt-3 text-xs font-medium text-slate-600 dark:text-slate-400">
                  No uploaded document attachments found across your chats.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/90">
                {filteredFiles.map((file) => (
                  <div key={file.id} className="flex items-center justify-between gap-4 p-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <FileText className="h-5 w-5 shrink-0 text-sky-600 dark:text-sky-400" />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {file.name}
                        </div>
                        <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {Math.max(1, Math.round(file.size / 1024))} KB · {file.conversationTitle}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenConversation(file.conversationId)}
                      className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                    >
                      Open Chat
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'code' && (
          <>
            {filteredSnippets.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center dark:border-slate-800 dark:bg-slate-900/40">
                <Code2 className="mx-auto h-8 w-8 text-slate-400" />
                <p className="mt-3 text-xs font-medium text-slate-600 dark:text-slate-400">
                  Generated code blocks from assistant replies automatically collect here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredSnippets.map((snip) => (
                  <div
                    key={snip.id}
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/90"
                  >
                    <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                        {snip.lang} · {snip.conversationTitle}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopy(snip.id, snip.code)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          {copiedId === snip.id ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedId === snip.id ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenConversation(snip.conversationId)}
                          className="rounded-md bg-sky-50 px-2.5 py-1 font-medium text-sky-700 hover:bg-sky-100 dark:bg-sky-500/15 dark:text-sky-300"
                        >
                          View Chat
                        </button>
                      </div>
                    </div>
                    <pre className="max-h-60 overflow-auto p-4 font-mono text-xs text-slate-800 dark:text-slate-200">
                      <code>{snip.code}</code>
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 3. Plugins View (Live Tool Toggles & Connected Capabilities)       */
/* ------------------------------------------------------------------ */
interface PluginsViewProps {
  plugins: PluginSettings;
  onUpdatePlugins: (next: PluginSettings) => void;
  webSearchReady: boolean;
  onTryPrompt: (prompt: string) => void;
}

export const PluginsView: React.FC<PluginsViewProps> = ({
  plugins,
  onUpdatePlugins,
  webSearchReady,
  onTryPrompt,
}) => {
  const speechRecognitionSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    );
  const speechSynthesisSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  const cards = [
    {
      key: 'webSearch' as const,
      name: 'Google Search Grounding',
      icon: Globe,
      description: 'Connects ELISA-VOICE responses to live online web results and clickable sources.',
      readyLabel: webSearchReady ? 'Server connected' : 'Requires server Gemini key',
      enabled: plugins.webSearch,
      samplePrompt: 'Search live today: What are the latest breakthroughs in AI and clean energy?',
    },
    {
      key: 'urlContext' as const,
      name: 'URL Page Reader',
      icon: Link2,
      description: 'Reads live documentation, articles, and links pasted directly inside your messages.',
      readyLabel: webSearchReady ? 'Ready for pasted URLs' : 'Requires server Gemini key',
      enabled: plugins.urlContext,
      samplePrompt: 'Summarize the main points from https://nodejs.org/en/about',
    },
    {
      key: 'voiceDictation' as const,
      name: 'Voice Dictation Input',
      icon: Mic,
      description: 'Controls microphone speech-to-text dictation in the message composer.',
      readyLabel: speechRecognitionSupported ? 'Microphone API available' : 'Unavailable in this browser',
      enabled: plugins.voiceDictation,
      samplePrompt: 'Give me 3 concise voice assistant productivity workflows.',
    },
    {
      key: 'speechOutput' as const,
      name: 'Voice Response Playback',
      icon: Volume2,
      description: 'Reads assistant replies aloud directly from each response toolbar.',
      readyLabel: speechSynthesisSupported ? 'Audio playback ready' : 'Unavailable in this browser',
      enabled: plugins.speechOutput,
      samplePrompt: 'Write a calm 45-second morning briefing ready to be read aloud.',
    },
  ];

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-6 pb-8">
        <div className="border-b border-slate-200 pb-5 dark:border-slate-800">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Plugins & Live Tools
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Enable or configure live capabilities attached to your ELISA-VOICE conversations.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {cards.map((plugin) => {
            const Icon = plugin.icon;
            return (
              <div
                key={plugin.key}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/90"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400">
                        <Icon className="h-4.5 w-4.5" />
                      </div>
                      <div>
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {plugin.name}
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {plugin.readyLabel}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={plugin.enabled}
                      onClick={() =>
                        onUpdatePlugins({
                          ...plugins,
                          [plugin.key]: !plugin.enabled,
                        })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                        plugin.enabled ? 'bg-sky-600 dark:bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                          plugin.enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {plugin.description}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => onTryPrompt(plugin.samplePrompt)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:text-sky-800 dark:text-sky-400 dark:hover:text-sky-300"
                  >
                    <Play className="h-3 w-3" />
                    <span>Test in new chat</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 4. Scheduled Prompts View                                          */
/* ------------------------------------------------------------------ */
interface ScheduledViewProps {
  tasks: ScheduledTask[];
  runningTaskId: string | null;
  onAddTask: (task: Omit<ScheduledTask, 'id' | 'createdAt'>) => void;
  onToggleTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onRunNow: (task: ScheduledTask) => void;
  onOpenConversation: (conversationId: string) => void;
}

export const ScheduledView: React.FC<ScheduledViewProps> = ({
  tasks,
  runningTaskId,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onRunNow,
  onOpenConversation,
}) => {
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [cadence, setCadence] = useState<'daily' | 'hourly' | 'manual'>('daily');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !prompt.trim()) return;
    onAddTask({
      title: title.trim(),
      prompt: prompt.trim(),
      cadence,
      enabled: cadence !== 'manual',
    });
    setTitle('');
    setPrompt('');
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-6 pb-8">
        <div className="border-b border-slate-200 pb-5 dark:border-slate-800">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Scheduled Tasks
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Automate recurring live web briefings and run saved prompt workflows with one click.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5 dark:border-slate-800 dark:bg-slate-900/90"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Task title (e.g. Morning Tech Brief)"
              className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
            />
            <select
              value={cadence}
              onChange={(e) => setCadence(e.target.value as 'daily' | 'hourly' | 'manual')}
              aria-label="Task frequency"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-800 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="daily">Run Daily (when open)</option>
              <option value="hourly">Run Hourly (when open)</option>
              <option value="manual">Manual / On-Demand</option>
            </select>
          </div>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={2}
            placeholder="Prompt to execute (e.g. Give me today's top 5 software engineering and AI updates with sources)"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!title.trim() || !prompt.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Save Scheduled Task</span>
            </button>
          </div>
        </form>

        {tasks.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center dark:border-slate-800 dark:bg-slate-900/40">
            <CalendarClock className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-3 text-xs font-medium text-slate-600 dark:text-slate-400">
              No scheduled tasks yet. Create your first recurring prompt above.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {tasks.map((task) => {
              const isRunning = runningTaskId === task.id;
              return (
                <div
                  key={task.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5 dark:border-slate-800 dark:bg-slate-900/90"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {task.title}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {task.cadence === 'daily'
                          ? 'Daily'
                          : task.cadence === 'hourly'
                            ? 'Hourly'
                            : 'Manual'}
                        {' · '}
                        {task.lastRunAt
                          ? `Last run ${new Date(task.lastRunAt).toLocaleString()}`
                          : 'Never run yet'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onToggleTask(task.id)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                          task.enabled
                            ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {task.enabled ? 'Auto On' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => onRunNow(task)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950"
                      >
                        {isRunning ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        <span>{isRunning ? 'Running...' : 'Run Now'}</span>
                      </button>
                      {task.lastConversationId && (
                        <button
                          type="button"
                          onClick={() => onOpenConversation(task.lastConversationId as string)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          View Result
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteTask(task.id)}
                        aria-label="Delete scheduled task"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300">{task.prompt}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 5. Maps Grounding Search View                                      */
/* ------------------------------------------------------------------ */
interface MapsViewProps {
  onSendToChat: (prompt: string) => void;
}

export const MapsView: React.FC<MapsViewProps> = ({ onSendToChat }) => {
  const [query, setQuery] = useState('');
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locStatus, setLocStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    text: string;
    places: Array<{ title: string; uri: string; snippets: string[] }>;
  } | null>(null);

  const requestLocation = () => {
    if (!navigator.geolocation) {
      setLocStatus('Geolocation unavailable in this browser.');
      return;
    }
    setLocStatus('Detecting coordinates...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
        setLocStatus(
          `Location locked (${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)})`
        );
      },
      () => {
        setLocStatus('Location access declined; searching globally.');
      },
      { timeout: 6000 }
    );
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean || loading) return;

    setLoading(true);
    setError(null);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/maps/search'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          query: clean,
          ...(coords ? { latitude: coords.latitude, longitude: coords.longitude } : {}),
        }),
      });
      const data = (await res.json()) as {
        text?: string;
        places?: Array<{ title: string; uri: string; snippets: string[] }>;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Maps search failed.');
      }
      setResult({
        text: data.text ?? '',
        places: Array.isArray(data.places) ? data.places : [],
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to complete Maps search.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-6 pb-8">
        <div className="border-b border-slate-200 pb-5 dark:border-slate-800">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Maps & Places
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Find real-world places, neighborhoods, travel hubs, and verified Google Maps links.
          </p>
        </div>

        <form
          onSubmit={handleSearch}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900/90"
        >
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search places (e.g. Best coworking cafes in Bengaluru or Hospitals near Connaught Place)"
              className="min-w-[220px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={requestLocation}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <LocateFixed className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>Near Me</span>
            </button>
            <button
              type="submit"
              disabled={!query.trim() || loading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MapPin className="h-3.5 w-3.5" />}
              <span>Search Maps</span>
            </button>
          </div>
          {locStatus && <p className="text-xs text-slate-500 dark:text-slate-400">{locStatus}</p>}
        </form>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        {result && (
          <div className="space-y-4">
            {result.places.length > 0 && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {result.places.map((p) => (
                  <a
                    key={p.uri}
                    href={p.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 hover:border-sky-400 dark:border-slate-800 dark:bg-slate-900/90 dark:hover:border-sky-500/60 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <MapPin className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                        <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {p.title}
                        </span>
                      </div>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    </div>
                    {p.snippets.length > 0 && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                        {p.snippets[0]}
                      </p>
                    )}
                  </a>
                ))}
              </div>
            )}

            {result.text && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900/90">
                <MarkdownRenderer content={result.text} />
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      onSendToChat(`Plan an itinerary or give deeper local tips based on: "${query}"`)
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:underline dark:text-sky-400"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Continue planning in Chat</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 6. Customize Sidebar Modal                                         */
/* ------------------------------------------------------------------ */
interface CustomizeSidebarModalProps {
  isOpen: boolean;
  onClose: () => void;
  prefs: SidebarPrefs;
  onUpdatePrefs: (next: SidebarPrefs) => void;
}

export const CustomizeSidebarModal: React.FC<CustomizeSidebarModalProps> = ({
  isOpen,
  onClose,
  prefs,
  onUpdatePrefs,
}) => {
  if (!isOpen) return null;

  const items: Array<{ key: keyof SidebarPrefs; label: string; description: string }> = [
    { key: 'showImages', label: 'Images Studio', description: 'Create visuals & inspect uploaded images' },
    { key: 'showLibrary', label: 'Library', description: 'Saved images, files, and code snippets' },
    { key: 'showPlugins', label: 'Plugins', description: 'Live Search, URL Reader & Voice controls' },
    { key: 'showMore', label: 'More Menu', description: 'Scheduled tasks, Maps & sidebar customization' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3.5 dark:border-slate-800">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Customize Sidebar
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {items.map((item) => (
            <label
              key={item.key}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
            >
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {item.label}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">{item.description}</div>
              </div>
              <input
                type="checkbox"
                checked={prefs[item.key]}
                onChange={(e) =>
                  onUpdatePrefs({
                    ...prefs,
                    [item.key]: e.target.checked,
                  })
                }
                className="h-4 w-4 accent-sky-600"
              />
            </label>
          ))}
        </div>

        <div className="mt-5 flex items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() =>
              onUpdatePrefs({
                showImages: true,
                showLibrary: true,
                showPlugins: true,
                showMore: true,
              })
            }
            className="text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
