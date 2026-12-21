import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brush,
  Check,
  Columns2,
  Download,
  Eraser,
  Eye,
  History,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Paperclip,
  Redo2,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  UserPlus,
  Wand2,
  AlertCircle,
  Crop,
  FlipHorizontal,
  Pipette,
  RotateCw,
  Type,
} from 'lucide-react';
import { apiUrl } from '../lib/nameExtractor';
import { getAuthHeaders } from '../lib/firebase';
import {
  exportImageWithOptions,
  localApplyOverlay,
  localCompositeImageLayer,
  localCropAndResize,
  localEnhanceAndUpscale,
  localMaskedAdjustment,
  localMaskedInpaintRemove,
  localRemoveBackground,
  type ExportFormat,
} from '../lib/localImageTools';
import {
  prepareLocalizedEditMask,
  finalizeAndValidateEditedImage,
  runFreeClientImageEngine,
} from '../lib/freeImageEngine';
import { classifyEditInstruction } from '../lib/smartLocalEdit';
import { locateBestSeatWithFreeVision } from '../lib/executeSmartFreeEdit';
import type { LibraryVisualAsset } from '../types/chat';

export type StudioTab = 'edit' | 'crop' | 'enhance' | 'remove-bg' | 'generate';

interface CapabilityModel {
  id: string;
  label: string;
  status: string;
  supportsHardMask: boolean;
  supportsTransparentBg: boolean;
  supportsUpscale: boolean;
  supportedSizes: string[];
  detail: string;
}

interface CapabilitiesResponse {
  geminiKeyConfigured: boolean;
  zeroCostPolicyActive: boolean;
  noUnsafeExternalFallback: boolean;
  preferredEditModel: string;
  preferredGenerateModel: string;
  models: CapabilityModel[];
  quota: {
    limit: number;
    used: number;
    remaining: number;
    resetsAt: string;
    unlimited?: boolean;
  };
  policyNote: string;
}

interface EditVersion {
  id: string;
  label: string;
  prompt: string;
  dataUrl: string;
  mimeType: string;
  engineUsed: string;
  isOriginal: boolean;
  isAiGenerated: boolean;
  isLocalTool: boolean;
  approved?: boolean;
  createdAt: number;
  editSessionId?: string;
}

interface ImageStudioPanelProps {
  initialTab?: StudioTab;
  initialSourceImage?: { dataUrl: string; prompt?: string; nonce: number } | null;
  visuals: LibraryVisualAsset[];
  onSaveVisual: (asset: LibraryVisualAsset) => void;
  onPreviewAsset: (asset: LibraryVisualAsset) => void;
}

const ALLOWED_CLIENT_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_CLIENT_BYTES = 10 * 1024 * 1024;

const QUICK_EDIT_PROMPTS = [
  'Change shirt color to royal blue',
  'Remove text at top',
  'Blur the background',
  'Make the photo brighter',
  'Remove background',
  'Enhance & upscale 2x',
  'Remove my sunglasses (API)',
];

const COLOR_SWATCHES = ['#2563eb', '#dc2626', '#16a34a', '#7c3aed', '#f59e0b', '#0f172a', '#e2e8f0'];

export const ImageStudioPanel: React.FC<ImageStudioPanelProps> = ({
  initialTab = 'edit',
  initialSourceImage = null,
  visuals,
  onSaveVisual,
  onPreviewAsset,
}) => {
  const [tab, setTab] = useState<StudioTab>(initialTab);
  const [caps, setCaps] = useState<CapabilitiesResponse | null>(null);

  // Version History (index 0 is ALWAYS the locked original image!)
  const [versions, setVersions] = useState<EditVersion[]>([]);
  const [activeIdx, setActiveIdx] = useState<number>(-1);
  const [compareMode, setCompareMode] = useState<'slider' | 'side-by-side'>('slider');
  const [sliderPos, setSliderPos] = useState<number>(50);

  // Generation state (strictly separate from editing)
  const [genPrompt, setGenPrompt] = useState('');
  const [genStyle, setGenStyle] = useState('Photorealistic');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '4:3' | '3:4' | '9:16' | '21:9'>('1:1');
  const [imageSize, setImageSize] = useState<'1K' | '2K' | '4K'>('1K');
  const [selectedModel, setSelectedModel] = useState<'gemini-nano-banana-3' | 'gemini-3.1-flash-lite-image'>('gemini-nano-banana-3');
  const [generatedPreview, setGeneratedPreview] = useState<{
    id: string;
    title: string;
    prompt: string;
    style: string;
    aspectRatio: string;
    dataUrl: string;
    mimeType: string;
    engineUsed: string;
  } | null>(null);

  // Edit instruction & status
  const [editPrompt, setEditPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorHint, setErrorHint] = useState<string | null>(null);

  // Export settings
  const [exportFormat, setExportFormat] = useState<ExportFormat>('png');
  const [exportQuality, setExportQuality] = useState<number>(0.92);
  const [includeAiBadge, setIncludeAiBadge] = useState<boolean>(true);

  // Interactive Brush Mask state
  const [maskEnabled, setMaskEnabled] = useState(false);
  const [maskBrushMode, setMaskBrushMode] = useState<'paint' | 'erase'>('paint');
  const [maskBrushSize, setMaskBrushSize] = useState<number>(28);
  const [hasMaskStrokes, setHasMaskStrokes] = useState(false);
  const [localColorHex, setLocalColorHex] = useState('#2563eb');
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);

  // Local Enhance & Color Adjust sliders
  const [enhanceScale, setEnhanceScale] = useState<1 | 2>(1);
  const [enhanceSharpen, setEnhanceSharpen] = useState<number>(0.2);
  const [enhanceBrightness, setEnhanceBrightness] = useState<number>(0);
  const [enhanceContrast, setEnhanceContrast] = useState<number>(0.05);
  const [enhanceSaturation, setEnhanceSaturation] = useState<number>(0);
  const [enhanceWarmth, setEnhanceWarmth] = useState<number>(0);
  const [enhanceHueRotate, setEnhanceHueRotate] = useState<number>(0);
  const [enhanceAutoContrast, setEnhanceAutoContrast] = useState<boolean>(false);

  // Local Crop & Resize state
  const [cropLeft, setCropLeft] = useState<number>(0);
  const [cropRight, setCropRight] = useState<number>(0);
  const [cropTop, setCropTop] = useState<number>(0);
  const [cropBottom, setCropBottom] = useState<number>(0);
  const [resizeWidth, setResizeWidth] = useState<string>('');
  const [resizeHeight, setResizeHeight] = useState<string>('');
  const [rotateDeg, setRotateDeg] = useState<0 | 90 | 180 | 270>(0);
  const [flipHorizontal, setFlipHorizontal] = useState<boolean>(false);

  // Local Overlay state
  const [overlayOpen, setOverlayOpen] = useState<boolean>(false);
  const [overlayType, setOverlayType] = useState<'text' | 'blur-box' | 'solid-box'>('text');
  const [overlayText, setOverlayText] = useState<string>('');
  const [overlayColor, setOverlayColor] = useState<string>('#ffffff');
  const [overlayBgColor, setOverlayBgColor] = useState<string>('rgba(15,23,42,0.72)');
  const [overlayXPct, setOverlayXPct] = useState<number>(50);
  const [overlayYPct, setOverlayYPct] = useState<number>(85);
  const [overlayWidthPct, setOverlayWidthPct] = useState<number>(28);
  const [overlayHeightPct, setOverlayHeightPct] = useState<number>(14);

  // Local Remove BG controls
  const [bgTolerance, setBgTolerance] = useState<number>(42);
  const [bgFeather, setBgFeather] = useState<number>(1);
  const [bgReplaceColor, setBgReplaceColor] = useState<string>('');
  const [bgPickMode, setBgPickMode] = useState<boolean>(false);
  const [bgExtraSeeds, setBgExtraSeeds] = useState<Array<{ x: number; y: number }>>([]);

  // Local Free Photo Layer Composite state (place a real person/object photo onto any scene/chair)
  const [compositeOpen, setCompositeOpen] = useState<boolean>(false);
  const [compositeDataUrl, setCompositeDataUrl] = useState<string | null>(null);
  const [compositeName, setCompositeName] = useState<string>('');
  const [compXPct, setCompXPct] = useState<number>(50);
  const [compYPct, setCompYPct] = useState<number>(58);
  const [compScalePct, setCompScalePct] = useState<number>(65);
  const [compFlipH, setCompFlipH] = useState<boolean>(false);
  const [compOpacity, setCompOpacity] = useState<number>(1);
  const [compAutoRemoveBg, setCompAutoRemoveBg] = useState<boolean>(true);
  const [compBgTolerance, setCompBgTolerance] = useState<number>(42);
  const [compAddShadow, setCompAddShadow] = useState<boolean>(true);

  const originalVersion = versions.length > 0 ? versions[0] : null;
  const currentVersion = activeIdx >= 0 && activeIdx < versions.length ? versions[activeIdx] : null;

  const canUndo = activeIdx > 0;
  const canRedo = activeIdx >= 0 && activeIdx < versions.length - 1;

  const promptHistory = useMemo(
    () => Array.from(new Set(visuals.map((v) => v.prompt).filter(Boolean))).slice(0, 6),
    [visuals]
  );

  const loadCapabilities = useCallback(async (refresh = false) => {
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(apiUrl(`/api/images/capabilities${refresh ? '?refresh=1' : ''}`), {
        headers: authHeaders,
      });
      if (res.ok) {
        const data = (await res.json()) as CapabilitiesResponse;
        setCaps(data);
      }
    } catch {
      // Leave null so UI falls back to free engines gracefully
    }
  }, []);

  useEffect(() => {
    void loadCapabilities(false);
  }, [loadCapabilities]);

  // Auto-load image handed off directly from a Chat error card
  useEffect(() => {
    if (!initialSourceImage?.dataUrl) return;
    const orig: EditVersion = {
      id: `orig-handoff-${initialSourceImage.nonce}`,
      label: 'Original',
      prompt: initialSourceImage.prompt || 'Loaded from Chat',
      dataUrl: initialSourceImage.dataUrl,
      mimeType: initialSourceImage.dataUrl.startsWith('data:image/jpeg')
        ? 'image/jpeg'
        : initialSourceImage.dataUrl.startsWith('data:image/webp')
          ? 'image/webp'
          : 'image/png',
      engineUsed: 'original-upload',
      isOriginal: true,
      isAiGenerated: false,
      isLocalTool: false,
      approved: true,
      createdAt: Date.now(),
    };
    setVersions([orig]);
    setActiveIdx(0);
    setTab('edit');
    setMaskEnabled(false);
    setBgExtraSeeds([]);
    setEditPrompt(initialSourceImage.prompt || '');
    setError(null);
    setErrorHint(null);
    const handoffAction = initialSourceImage.prompt ? classifyEditInstruction(initialSourceImage.prompt) : null;
    if (handoffAction?.kind === 'composite-hint') {
      setCompositeOpen(true);
      setStatusText(
        'Free Vision is detecting the chair position — upload a real person photo below to place them on the chair at ₹0 cost (zero billing error).'
      );
      void (async () => {
        try {
          const authHeaders = await getAuthHeaders();
          const seat = await locateBestSeatWithFreeVision({
            imageDataUrl: initialSourceImage.dataUrl,
            mimeType: orig.mimeType,
            instruction: initialSourceImage.prompt,
            authHeaders,
          });
          setCompXPct(seat.xPct);
          setCompYPct(seat.yPct);
          setCompScalePct(seat.scalePct);
          setStatusText(
            seat.found
              ? `Auto-detected "${seat.label}" (X ${seat.xPct}%, Y ${seat.yPct}%). Upload a real person photo in "Place Person / Object Photo (Free Composite)" below to place them at ₹0.`
              : 'Ready for Free Placement (₹0): Upload a real person photo below, adjust X/Y/Size on the live preview, and click "Place on Photo (₹0)".'
          );
        } catch {
          // Keep default coordinates
        }
      })();
    } else {
      setStatusText(
        'Original photo locked safely from Chat. Click "Apply Edit" to run Smart Free Direct Edits (with Vision Mask), or use the offline tools below.'
      );
    }
  }, [initialSourceImage]);


  // Clear mask canvas whenever current image changes
  const clearMaskCanvas = useCallback(() => {
    const c = maskCanvasRef.current;
    if (c) {
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, c.width, c.height);
      }
    }
    setHasMaskStrokes(false);
  }, []);

  const exportMaskDataUrl = (): string | undefined => {
    if (!hasMaskStrokes || !maskCanvasRef.current) return undefined;
    const src = maskCanvasRef.current;
    const out = document.createElement('canvas');
    out.width = src.width;
    out.height = src.height;
    const ctx = out.getContext('2d');
    if (!ctx) return undefined;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, 0);
    return out.toDataURL('image/png');
  };

  const paintOnMask = (clientX: number, clientY: number) => {
    const c = maskCanvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = ((clientX - rect.left) / rect.width) * c.width;
    const y = ((clientY - rect.top) / rect.height) * c.height;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.globalCompositeOperation = maskBrushMode === 'erase' ? 'destination-out' : 'source-over';
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, maskBrushSize, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (maskBrushMode === 'paint') {
      setHasMaskStrokes(true);
    }
  };

  const handleUploadSource = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    setErrorHint(null);
    if (!ALLOWED_CLIENT_MIMES.has(file.type)) {
      setError(`Unsupported file type (${file.type || 'unknown'}). Upload PNG, JPEG, or WebP.`);
      return;
    }
    if (file.size > MAX_CLIENT_BYTES) {
      setError('Image exceeds the 10 MB security limit. Please resize or compress it first.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const orig: EditVersion = {
          id: `orig-${Date.now()}`,
          label: 'Original',
          prompt: `Uploaded: ${file.name}`,
          dataUrl: reader.result,
          mimeType: file.type,
          engineUsed: 'original-upload',
          isOriginal: true,
          isAiGenerated: false,
          isLocalTool: false,
          approved: true,
          createdAt: Date.now(),
        };
        setVersions([orig]);
        setActiveIdx(0);
        setTab('edit');
        clearMaskCanvas();
        setStatusText(`Original photo locked safely (${file.name}).`);
      }
    };
    reader.readAsDataURL(file);
  };

  const pushNewVersion = (version: EditVersion) => {
    setVersions((prev) => {
      // Truncate redo branch cleanly just like Photoshop / Figma history
      const base = prev.slice(0, activeIdx + 1);
      const next = [...base, version];
      setActiveIdx(next.length - 1);
      return next;
    });
    clearMaskCanvas();
    onSaveVisual({
      id: `vis-${version.id}`,
      title: version.label,
      prompt: version.prompt,
      style: version.isLocalTool ? 'Local Free Tool' : 'Source-Locked Edit',
      aspectRatio: '1:1',
      imageDataUrl: version.dataUrl,
      engineUsed: version.engineUsed,
      createdAt: version.createdAt,
    });
  };

  const recordLocalHistory = async (operation: 'edit' | 'enhance' | 'remove-background', prompt: string, model: string) => {
    try {
      const authHeaders = await getAuthHeaders();
      await fetch(apiUrl('/api/images/history/local'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ operation, prompt, model }),
      });
    } catch {
      // Non-blocking
    }
  };

  const handleUndo = () => {
    if (!canUndo) return;
    setActiveIdx((i) => Math.max(0, i - 1));
    setStatusText('Undid last change. Earlier state restored.');
  };

  const handleRedo = () => {
    if (!canRedo) return;
    setActiveIdx((i) => Math.min(versions.length - 1, i + 1));
    setStatusText('Redid change.');
  };

  const handleRestoreOriginal = () => {
    if (!originalVersion) return;
    setActiveIdx(0);
    setStatusText('Restored original uploaded photograph.');
  };

  const handleApproveCurrent = () => {
    if (!currentVersion) return;
    setVersions((prev) =>
      prev.map((v, i) => ({
        ...v,
        approved: i === activeIdx,
      }))
    );
    setStatusText(`Marked "${currentVersion.label}" as Final Approved version.`);
  };

  const handleClearWorkspace = () => {
    setVersions([]);
    setActiveIdx(-1);
    setEditPrompt('');
    setError(null);
    setErrorHint(null);
    setStatusText(null);
    clearMaskCanvas();
  };

  const handleDeleteAllHistory = async () => {
    try {
      const authHeaders = await getAuthHeaders();
      await fetch(apiUrl('/api/images/history'), {
        method: 'DELETE',
        headers: authHeaders,
      });
      handleClearWorkspace();
      setStatusText('All Studio history metadata and editing sessions deleted (DPDP Act 2023 erasure).');
    } catch {
      setError('Could not delete server history metadata. Try again when signed in.');
    }
  };

  const buildSyntheticMask = async (
    sourceDataUrl: string,
    shape: 'full' | 'top-band' | 'bottom-band' | 'outer-oval'
  ): Promise<{ maskUrl: string; width: number; height: number }> => {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read source dimensions.'));
      el.src = sourceDataUrl;
    });
    const w = Math.max(1, img.naturalWidth || img.width);
    const h = Math.max(1, img.naturalHeight || img.height);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    if (shape === 'full') {
      ctx.fillRect(0, 0, w, h);
    } else if (shape === 'top-band') {
      ctx.fillRect(0, 0, w, Math.max(16, Math.round(h * 0.18)));
    } else if (shape === 'bottom-band') {
      const bh = Math.max(16, Math.round(h * 0.18));
      ctx.fillRect(0, h - bh, w, bh);
    } else if (shape === 'outer-oval') {
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, w * 0.28, h * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    return { maskUrl: c.toDataURL('image/png'), width: w, height: h };
  };

  const handleAiEditSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = editPrompt.trim();
    if (!currentVersion || !originalVersion || !clean || loading) return;

    setError(null);
    setErrorHint(null);

    // Handle conversational Undo / Redo / Restore directly without spending API quota!
    if (/^(undo|undo\s+(?:the\s+)?(?:last|previous)\s+change|pichla\s+wapas|revert)$/i.test(clean)) {
      handleUndo();
      setEditPrompt('');
      return;
    }
    if (/^(redo|redo\s+(?:the\s+)?change)$/i.test(clean)) {
      handleRedo();
      setEditPrompt('');
      return;
    }
    if (/^(restore\s+(?:the\s+)?original|reset\s+to\s+original|original\s+photo\s+wapas)$/i.test(clean)) {
      handleRestoreOriginal();
      setEditPrompt('');
      return;
    }

    const action = classifyEditInstruction(clean);
    const billingBlocked =
      Boolean(caps?.models?.length) &&
      caps!.models.every((m) => m.status === 'billing_required');

    // 1. Person/object placement requests ("es image mai ek person ko chair mai baitha do")
    // Never show a scary red billing error — auto-open Free Composite + auto-detect chair with free Vision!
    if (action.kind === 'composite-hint') {
      setCompositeOpen(true);
      setError(null);
      setErrorHint(null);
      setLoading(true);
      setStatusText('Detecting chair position with free Vision (₹0)...');
      try {
        const authHeaders = await getAuthHeaders();
        const seat = await locateBestSeatWithFreeVision({
          imageDataUrl: currentVersion.dataUrl,
          mimeType: currentVersion.mimeType,
          instruction: clean,
          authHeaders,
        });
        setCompXPct(seat.xPct);
        setCompYPct(seat.yPct);
        setCompScalePct(seat.scalePct);
        setStatusText(
          seat.found
            ? `Auto-detected "${seat.label}" (X ${seat.xPct}%, Y ${seat.yPct}%). Upload a real person photo inside "Place Person / Object Photo (Free Composite)" right above to seat them at ₹0.`
            : 'Opened Free Photo Layer Composite (₹0): upload a real person photo right above, position on the live preview, and click "Place on Photo (₹0)".'
        );
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      const authHeaders = await getAuthHeaders();
      const userDrawnMask = exportMaskDataUrl();

      // 2. Smart Direct Free Local Edits (optionally guided by free Gemini 3.5 Flash Lite Vision Mask)
      if (action.kind !== 'generative-only') {
        const pushLocal = (
          label: string,
          dataUrl: string,
          mimeType: string,
          engineUsed: string,
          msg: string
        ) => {
          pushNewVersion({
            id: `smart-${Date.now()}`,
            label: `v${versions.length}: ${label}`,
            prompt: clean,
            dataUrl,
            mimeType,
            engineUsed,
            isOriginal: false,
            isAiGenerated: false,
            isLocalTool: true,
            createdAt: Date.now(),
          });
          void recordLocalHistory('edit', clean, engineUsed);
          setEditPrompt('');
          setStatusText(msg);
        };

        const resolveVisionMaskIfNeeded = async (): Promise<string | undefined> => {
          if (userDrawnMask) return userDrawnMask;
          setStatusText('Detecting target region with free Gemini Vision mask...');
          const plan = await prepareLocalizedEditMask({
            sourceImageDataUrl: currentVersion.dataUrl,
            mimeType: currentVersion.mimeType,
            instruction: clean,
            authHeaders,
          });
          return plan.maskDataUrl;
        };

        if (action.kind === 'remove-bg') {
          setStatusText('Removing background directly on-device (₹0)...');
          const out = await localRemoveBackground(currentVersion.dataUrl, {
            tolerance: bgTolerance,
            feather: bgFeather,
            replacementColor: action.replacementColor ?? (bgReplaceColor || null),
            extraSeedPoints: bgExtraSeeds,
          });
          pushLocal(
            'BG Removed',
            out.dataUrl,
            'image/png',
            'smart-local-remove-bg',
            'Background removed directly on-device (₹0). Tip: use Remove BG tab to pick extra spots or adjust tolerance.'
          );
          return;
        }

        if (action.kind === 'inpaint-remove') {
          let maskUrl = await resolveVisionMaskIfNeeded();
          if (!maskUrl) {
            if (/\b(top|upar|upper|header)\b/i.test(clean) || /(ऊपर)/.test(clean)) {
              setStatusText('Applying top-band heal mask directly...');
              maskUrl = (await buildSyntheticMask(currentVersion.dataUrl, 'top-band')).maskUrl;
            } else if (/\b(bottom|neeche|footer|lower)\b/i.test(clean) || /(नीचे)/.test(clean)) {
              setStatusText('Applying bottom-band heal mask directly...');
              maskUrl = (await buildSyntheticMask(currentVersion.dataUrl, 'bottom-band')).maskUrl;
            }
          }
          if (!maskUrl) {
            setMaskEnabled(true);
            setError(
              'Could not auto-locate the exact text/object region. The Mask Brush is now open — paint over the area to remove, then click "Heal / Remove" (or re-run Apply Edit).'
            );
            setStatusText(null);
            return;
          }
          setStatusText('Healing & removing masked region locally (₹0)...');
          const out = await localMaskedInpaintRemove(currentVersion.dataUrl, maskUrl);
          pushLocal(
            'Healed Region',
            out.dataUrl,
            'image/png',
            'smart-local-inpaint',
            `Removed & healed targeted region directly on-device (${out.pixelsFilled.toLocaleString()} px · ₹0).`
          );
          return;
        }

        if (action.kind === 'recolor') {
          let maskUrl = action.useMask ? await resolveVisionMaskIfNeeded() : undefined;
          let strength = 0.9;
          if (!maskUrl) {
            if (action.useMask) {
              setMaskEnabled(true);
              setLocalColorHex(action.targetHex);
              setError(
                `Could not auto-detect the target region for "${action.colorName}" recolor (keeping your face 100% protected). Brush over the shirt/object with the open Mask Brush, then click "Recolor" or re-run Apply Edit.`
              );
              setStatusText(null);
              return;
            }
            maskUrl = (await buildSyntheticMask(currentVersion.dataUrl, 'full')).maskUrl;
            strength = 0.55;
          }
          setStatusText(`Recoloring target region to ${action.colorName} (₹0)...`);
          const out = await localMaskedAdjustment(currentVersion.dataUrl, originalVersion.dataUrl, maskUrl, {
            mode: 'recolor',
            targetHex: action.targetHex,
            strength,
          });
          pushLocal(
            `Recolor ${action.colorName}`,
            out.dataUrl,
            'image/png',
            `smart-local-recolor-${action.colorName}`,
            `Applied direct ${action.colorName} recolor while protecting unmasked pixels (₹0).`
          );
          return;
        }

        if (action.kind === 'blur') {
          let maskUrl = userDrawnMask || (action.useMask ? await resolveVisionMaskIfNeeded() : undefined);
          let note = 'Applied direct background blur (₹0).';
          if (!maskUrl) {
            if (action.useMask) {
              maskUrl = (await buildSyntheticMask(currentVersion.dataUrl, 'outer-oval')).maskUrl;
              note = 'Applied center-safe background bokeh blur directly (₹0). Brush a custom mask for tighter subject edges.';
            } else {
              maskUrl = (await buildSyntheticMask(currentVersion.dataUrl, 'full')).maskUrl;
            }
          }
          setStatusText('Applying blur directly on-device (₹0)...');
          const out = await localMaskedAdjustment(currentVersion.dataUrl, originalVersion.dataUrl, maskUrl, {
            mode: 'blur',
            strength: 0.9,
          });
          pushLocal('Blur', out.dataUrl, 'image/png', 'smart-local-blur', note);
          return;
        }

        if (action.kind === 'brighten' || action.kind === 'darken' || action.kind === 'grayscale') {
          const maskUrl = userDrawnMask || (action.useMask ? await resolveVisionMaskIfNeeded() : undefined);
          if (maskUrl) {
            setStatusText(`Applying masked ${action.kind} directly (₹0)...`);
            const out = await localMaskedAdjustment(currentVersion.dataUrl, originalVersion.dataUrl, maskUrl, {
              mode: action.kind,
              strength: 0.85,
            });
            pushLocal(
              action.kind === 'brighten' ? 'Brighter' : action.kind === 'darken' ? 'Darker' : 'B&W',
              out.dataUrl,
              'image/png',
              `smart-local-${action.kind}`,
              `Applied direct masked ${action.kind} while keeping other pixels unchanged (₹0).`
            );
            return;
          }
          setStatusText(`Applying ${action.kind} directly on-device (₹0)...`);
          const out = await localEnhanceAndUpscale(currentVersion.dataUrl, {
            scale: 1,
            brightness: action.kind === 'brighten' ? 0.14 : action.kind === 'darken' ? -0.14 : 0,
            saturation: action.kind === 'grayscale' ? -1 : 0,
          });
          pushLocal(
            action.kind === 'brighten' ? 'Brighter' : action.kind === 'darken' ? 'Darker' : 'B&W',
            out.dataUrl,
            out.mimeType,
            `smart-local-${action.kind}`,
            `Applied direct ${action.kind} adjustment on-device (₹0).`
          );
          return;
        }

        if (action.kind === 'warm' || action.kind === 'cool' || action.kind === 'enhance') {
          setStatusText(
            action.kind === 'enhance'
              ? `Enhancing & sharpening${action.scale === 2 ? ' (2x upscale)' : ''} directly (₹0)...`
              : `Applying ${action.kind} color tone directly (₹0)...`
          );
          const out = await localEnhanceAndUpscale(currentVersion.dataUrl, {
            scale: action.kind === 'enhance' ? action.scale : 1,
            sharpen: action.kind === 'enhance' ? 0.35 : 0.1,
            warmth: action.kind === 'warm' ? 0.22 : action.kind === 'cool' ? -0.22 : 0,
            autoContrast: action.kind === 'enhance',
          });
          pushLocal(
            action.kind === 'enhance' ? (action.scale === 2 ? 'Upscale 2x' : 'Enhanced') : action.kind === 'warm' ? 'Warm Tone' : 'Cool Tone',
            out.dataUrl,
            out.mimeType,
            `smart-local-${action.kind}`,
            `Completed direct ${action.kind} edit on-device (${out.width}×${out.height} · ₹0).`
          );
          return;
        }

        if (action.kind === 'flip-h') {
          const out = await localCropAndResize(currentVersion.dataUrl, { flipHorizontal: true });
          pushLocal('Flipped H', out.dataUrl, out.mimeType, 'smart-local-flip', 'Flipped horizontally directly on-device (₹0).');
          return;
        }

        if (action.kind === 'rotate') {
          const out = await localCropAndResize(currentVersion.dataUrl, { rotateDeg: action.deg });
          pushLocal(
            `Rotate ${action.deg}°`,
            out.dataUrl,
            out.mimeType,
            'smart-local-rotate',
            `Rotated ${action.deg}° directly on-device (₹0).`
          );
          return;
        }

        if (action.kind === 'crop-ratio') {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Could not decode image dimensions.'));
            el.src = currentVersion.dataUrl;
          });
          const w = Math.max(1, img.naturalWidth || img.width);
          const h = Math.max(1, img.naturalHeight || img.height);
          const curRatio = w / h;
          let cropL = 0;
          let cropR = 0;
          let cropT = 0;
          let cropB = 0;
          if (curRatio > action.ratio) {
            const keepW = (h * action.ratio) / w;
            const trim = Math.max(0, Math.min(0.45, (1 - keepW) / 2));
            cropL = trim;
            cropR = trim;
          } else if (curRatio < action.ratio) {
            const keepH = w / action.ratio / h;
            const trim = Math.max(0, Math.min(0.45, (1 - keepH) / 2));
            cropT = trim;
            cropB = trim;
          }
          const out = await localCropAndResize(currentVersion.dataUrl, {
            cropLeft: cropL,
            cropRight: cropR,
            cropTop: cropT,
            cropBottom: cropB,
          });
          pushLocal(
            `Crop ${action.label}`,
            out.dataUrl,
            out.mimeType,
            'smart-local-crop',
            `Cropped cleanly to ${action.label} directly on-device (${out.width}×${out.height} · ₹0).`
          );
          return;
        }

        if (action.kind === 'text-overlay') {
          const out = await localApplyOverlay(currentVersion.dataUrl, {
            type: 'text',
            text: action.text,
            color: overlayColor,
            bgColor: overlayBgColor,
            xPct: overlayXPct,
            yPct: overlayYPct,
          });
          pushLocal(
            'Text Overlay',
            out.dataUrl,
            out.mimeType,
            'smart-local-text-overlay',
            `Added text overlay "${action.text}" directly on-device (₹0).`
          );
          return;
        }
      }

      // 3. Generative-only edit request (skip redundant failing request when live quota already verified limit: 0)
      if (billingBlocked) {
        setErrorHint(
          'Free Direct Instructions that work right now: "change shirt color to blue", "remove text at top", "blur background", "brighter", "remove background", "upscale 2x", "crop 1:1", or use the Mask Brush & Photo Layer Composite tools above.'
        );
        setError(action.reason);
        setStatusText(null);
        return;
      }

      setStatusText('Source Image Lock: preparing targeted Gemini edit...');
      // Detect whether user is reporting an identity drift / asking to correct face from Original!
      const isFaceCorrection =
        /\b(face\s+looks?\s+different|wrong\s+face|not\s+me|different\s+person|correct\s+(?:the\s+|my\s+)?face|restore\s+(?:the\s+|my\s+)?face)\b/i.test(
          clean
        );
      const sourceForEdit = isFaceCorrection ? originalVersion : currentVersion;
      const refs =
        isFaceCorrection && currentVersion.id !== originalVersion.id
          ? [{ dataUrl: currentVersion.dataUrl }]
          : undefined;

      let maskDataUrl = userDrawnMask;
      let editScope: 'localized' | 'background' | 'global' = userDrawnMask ? 'localized' : 'localized';
      let hasHuman = true;
      let verifyReq = clean;

      if (!maskDataUrl) {
        setStatusText('Inspecting original photograph to protect untouched regions...');
        const plan = await prepareLocalizedEditMask({
          sourceImageDataUrl: sourceForEdit.dataUrl,
          mimeType: sourceForEdit.mimeType,
          instruction: clean,
          authHeaders,
        });
        maskDataUrl = plan.maskDataUrl;
        editScope = plan.editScope;
        hasHuman = plan.hasHuman;
        verifyReq = plan.verificationChecklist || clean;
      }

      setStatusText(`Editing your exact photo with ${selectedModel}...`);
      const res = await fetch(apiUrl('/api/images/edit'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          imageDataUrl: sourceForEdit.dataUrl,
          maskDataUrl,
          referenceImages: refs,
          prompt: clean,
          model: selectedModel,
          imageSize,
          outputFormat: exportFormat === 'jpeg' ? 'image/jpeg' : exportFormat === 'webp' ? 'image/webp' : 'image/png',
          hasHuman,
          editScope,
          editSessionId: currentVersion.editSessionId,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        imageDataUrl?: string;
        mimeType?: string;
        engineUsed?: string;
        usedHardMask?: boolean;
        editSessionId?: string;
        error?: string;
        localToolHint?: string;
        quota?: CapabilitiesResponse['quota'];
      };

      if (data.quota) {
        setCaps((prev) => (prev ? { ...prev, quota: data.quota! } : prev));
      }

      if (!res.ok || !data.imageDataUrl) {
        setErrorHint(data.localToolHint || null);
        throw new Error(
          data.error ||
            'Editing could not be completed. Your original uploaded image is preserved unchanged.'
        );
      }

      // Feathered pixel composite + side-by-side identity check
      setStatusText('Verifying original identity and blending edges...');
      const validation = await finalizeAndValidateEditedImage({
        sourceImageDataUrl: sourceForEdit.dataUrl,
        editedImageDataUrl: data.imageDataUrl,
        maskDataUrl,
        editScope,
        hasHuman,
        requirement: verifyReq,
        authHeaders,
        skipMaskComposite: Boolean(data.usedHardMask) && editScope === 'global',
      });

      if (!validation.accepted) {
        throw new Error(
          `Source Image Lock rejected the edited result to protect your original photo. ${
            !validation.samePersonIdentity
              ? 'The output altered or replaced the original person.'
              : validation.reason || 'Validation failed.'
          }`
        );
      }

      const nextNum = versions.length;
      pushNewVersion({
        id: `edit-${Date.now()}`,
        label: `v${nextNum}: ${clean.slice(0, 26)}`,
        prompt: clean,
        dataUrl: validation.finalDataUrl,
        mimeType: data.mimeType || 'image/png',
        engineUsed: data.engineUsed || selectedModel,
        isOriginal: false,
        isAiGenerated: true,
        isLocalTool: false,
        createdAt: Date.now(),
        editSessionId: data.editSessionId,
      });
      setEditPrompt('');
      setStatusText(
        validation.pixelMetrics
          ? `Edit complete · ${validation.pixelMetrics.protectedPreservedPct}% protected pixels preserved.`
          : 'Edit complete and added to version history.'
      );
      void loadCapabilities(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Editing failed.');
      setStatusText(null);
    } finally {
      setLoading(false);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = genPrompt.trim();
    if (!clean || loading) return;
    setLoading(true);
    setError(null);
    setErrorHint(null);
    const hasVerifiedPaidModel =
      Boolean(caps?.models?.length) &&
      caps!.models.some((m) => m.status === 'available');

    const normalizedRatio = (
      aspectRatio === '9:16' || aspectRatio === '21:9' ? '16:9' : aspectRatio
    ) as '1:1' | '16:9' | '4:3' | '3:4';
    const fallbackDims =
      aspectRatio === '16:9' || aspectRatio === '21:9'
        ? { w: 768, h: 432 }
        : aspectRatio === '4:3'
          ? { w: 640, h: 480 }
          : aspectRatio === '3:4' || aspectRatio === '9:16'
            ? { w: 480, h: 640 }
            : { w: 640, h: 640 };

    try {
      const authHeaders = await getAuthHeaders();

      // Strip leading filler phrases like "create image" / "generate image" for sharper visual output
      const cleanedSubject = clean
        .replace(/^(?:please\s+)?(?:create|generate|make|draw|banao|bana\s*do)\s+(?:an?\s+)?(?:image|photo|picture|pic)\s*(?:of|:)?\s*/i, '')
        .trim() || clean;

      const saveAndDisplay = (result: {
        title: string;
        imageDataUrl: string;
        mimeType: string;
        engineUsed: string;
      }) => {
        const id = `vis-gen-${Date.now()}`;
        setGeneratedPreview({
          id,
          title: result.title,
          prompt: clean,
          style: genStyle,
          aspectRatio: normalizedRatio,
          dataUrl: result.imageDataUrl,
          mimeType: result.mimeType,
          engineUsed: result.engineUsed,
        });
        onSaveVisual({
          id,
          title: result.title,
          prompt: clean,
          style: genStyle,
          aspectRatio: normalizedRatio,
          imageDataUrl: result.imageDataUrl,
          engineUsed: result.engineUsed,
          createdAt: Date.now(),
        });
        setStatusText('Image created and saved to your Library.');
      };

      // Helper: Fast 100% Free text-to-image generation for brand-new creations
      // Note: NEVER used for photo editing (Source Image Lock stays strictly enforced on edits).
      const runFreeGenerate = async () => {
        setStatusText('Creating your image free of cost...');
        const seed = Math.floor(Math.random() * 999999) + 1;
        const promptForFree = `${cleanedSubject}, ${genStyle}, natural daylight, detailed, high quality`;
        let enhancedPrompt = promptForFree;
        let retryPrompt = `Prominent medium-shot photograph clearly showing ${cleanedSubject}, ${genStyle}, natural daylight, sharp focus`;
        let verifyRequirement: string | undefined;
        let clientFallbackUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(promptForFree.slice(0, 560))}?width=${fallbackDims.w}&height=${fallbackDims.h}&nologo=true&seed=${seed}`;
        let hfWidth = fallbackDims.w;
        let hfHeight = fallbackDims.h;
        let title = cleanedSubject.slice(0, 60);

        try {
          const freeRes = await fetch(apiUrl('/api/images/studio'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders },
            signal: AbortSignal.timeout(12000),
            body: JSON.stringify({
              mode: 'generate',
              engine: 'free-ai',
              prompt: cleanedSubject,
              style: genStyle,
              aspectRatio,
            }),
          });
          const freeData = (await freeRes.json().catch(() => ({}))) as {
            title?: string;
            imageDataUrl?: string;
            mimeType?: string;
            engineUsed?: string;
            enhancedPrompt?: string;
            retryPrompt?: string;
            verifyRequirement?: string;
            hfWidth?: number;
            hfHeight?: number;
            clientFallbackUrl?: string;
          };
          if (freeRes.ok && freeData.imageDataUrl) {
            saveAndDisplay({
              title: freeData.title || title,
              imageDataUrl: freeData.imageDataUrl,
              mimeType: freeData.mimeType || 'image/webp',
              engineUsed: freeData.engineUsed || 'free-ai-flux',
            });
            return;
          }
          if (freeData.title) title = freeData.title;
          if (freeData.enhancedPrompt) enhancedPrompt = freeData.enhancedPrompt;
          if (freeData.retryPrompt) retryPrompt = freeData.retryPrompt;
          if (freeData.verifyRequirement) verifyRequirement = freeData.verifyRequirement;
          if (freeData.clientFallbackUrl) clientFallbackUrl = freeData.clientFallbackUrl;
          if (freeData.hfWidth) hfWidth = freeData.hfWidth;
          if (freeData.hfHeight) hfHeight = freeData.hfHeight;
        } catch {
          // Proceed directly with client-side free image rendering if server prompt refinement is slow/offline
        }

        const clientOut = await runFreeClientImageEngine({
          isEdit: false,
          allowTextToImageFallback: true,
          enhancedPrompt,
          retryPrompt,
          verifyRequirement,
          clientFallbackUrl,
          width: hfWidth,
          height: hfHeight,
          authHeaders,
          onStatus: (s) => setStatusText(s),
        });
        saveAndDisplay({
          title,
          imageDataUrl: clientOut.imageDataUrl,
          mimeType: clientOut.mimeType,
          engineUsed: clientOut.engineUsed,
        });
      };

      // On Free Tier (no Gemini image model verified available), generate immediately with free engine
      // instead of hanging 30–40s waiting for Gemini 429 limit: 0 probes!
      if (!hasVerifiedPaidModel) {
        await runFreeGenerate();
        return;
      }

      setStatusText(`Generating new image with ${selectedModel}...`);
      const res = await fetch(apiUrl('/api/images/generate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify({
          prompt: clean,
          model: selectedModel,
          style: genStyle,
          aspectRatio,
          imageSize,
          outputFormat: exportFormat === 'jpeg' ? 'image/jpeg' : exportFormat === 'webp' ? 'image/webp' : 'image/png',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        title?: string;
        imageDataUrl?: string;
        mimeType?: string;
        engineUsed?: string;
        error?: string;
        localToolHint?: string;
        quota?: CapabilitiesResponse['quota'];
      };
      if (data.quota) {
        setCaps((prev) => (prev ? { ...prev, quota: data.quota! } : prev));
      }
      if (!res.ok || !data.imageDataUrl) {
        await runFreeGenerate();
        void loadCapabilities(false);
        return;
      }
      saveAndDisplay({
        title: data.title || cleanedSubject.slice(0, 60),
        imageDataUrl: data.imageDataUrl,
        mimeType: data.mimeType || 'image/png',
        engineUsed: data.engineUsed || selectedModel,
      });
      void loadCapabilities(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Generation failed. Please try again.');
      setStatusText(null);
    } finally {
      setLoading(false);
    }
  };

  const handleLocalEnhance = async () => {
    if (!currentVersion || loading) return;
    setLoading(true);
    setError(null);
    setErrorHint(null);
    setStatusText('Applying color adjustments & enhancement locally on your device (₹0 · Offline)...');
    try {
      const out = await localEnhanceAndUpscale(currentVersion.dataUrl, {
        scale: enhanceScale,
        sharpen: enhanceSharpen,
        brightness: enhanceBrightness,
        contrast: enhanceContrast,
        saturation: enhanceSaturation,
        warmth: enhanceWarmth,
        hueRotate: enhanceHueRotate,
        autoContrast: enhanceAutoContrast,
      });
      pushNewVersion({
        id: `enh-${Date.now()}`,
        label: `v${versions.length}: Local Adjust ${enhanceScale}x`,
        prompt: `Local Enhance (${enhanceScale}x, sharpen ${Math.round(enhanceSharpen * 100)}%)`,
        dataUrl: out.dataUrl,
        mimeType: out.mimeType,
        engineUsed: `local-enhance-${enhanceScale}x`,
        isOriginal: false,
        isAiGenerated: false,
        isLocalTool: true,
        createdAt: Date.now(),
      });
      void recordLocalHistory('enhance', `Local Adjust/Enhance ${enhanceScale}x`, `local-enhance-${enhanceScale}x`);
      setStatusText(`Adjusted & saved locally at ${out.width}×${out.height} (100% original identity preserved · Free).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Local enhancement failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetAdjustSliders = () => {
    setEnhanceScale(1);
    setEnhanceSharpen(0.2);
    setEnhanceBrightness(0);
    setEnhanceContrast(0.05);
    setEnhanceSaturation(0);
    setEnhanceWarmth(0);
    setEnhanceHueRotate(0);
    setEnhanceAutoContrast(false);
  };

  const handleApplyCropResize = async () => {
    if (!currentVersion || loading) return;
    setLoading(true);
    setError(null);
    setErrorHint(null);
    try {
      const parsedW = parseInt(resizeWidth, 10);
      const parsedH = parseInt(resizeHeight, 10);
      const out = await localCropAndResize(currentVersion.dataUrl, {
        cropLeft,
        cropRight,
        cropTop,
        cropBottom,
        targetWidth: Number.isFinite(parsedW) && parsedW >= 16 ? parsedW : undefined,
        targetHeight: Number.isFinite(parsedH) && parsedH >= 16 ? parsedH : undefined,
        rotateDeg,
        flipHorizontal,
      });
      pushNewVersion({
        id: `crop-${Date.now()}`,
        label: `v${versions.length}: Crop ${out.width}×${out.height}`,
        prompt: `Local crop/resize to ${out.width}×${out.height}`,
        dataUrl: out.dataUrl,
        mimeType: out.mimeType,
        engineUsed: 'local-crop-resize',
        isOriginal: false,
        isAiGenerated: false,
        isLocalTool: true,
        createdAt: Date.now(),
      });
      setCropLeft(0);
      setCropRight(0);
      setCropTop(0);
      setCropBottom(0);
      setRotateDeg(0);
      setFlipHorizontal(false);
      void recordLocalHistory('edit', `Local crop/resize ${out.width}x${out.height}`, 'local-crop-resize');
      setStatusText(`Cropped/resized locally to ${out.width}×${out.height} (100% offline · ₹0).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Crop/resize failed.');
    } finally {
      setLoading(false);
    }
  };

  const applyAspectPreset = (ratio: number | null) => {
    if (ratio === null) {
      setCropLeft(0);
      setCropRight(0);
      setCropTop(0);
      setCropBottom(0);
      return;
    }
    if (!currentVersion) return;
    const img = new Image();
    img.onload = () => {
      const iw = img.naturalWidth || 1;
      const ih = img.naturalHeight || 1;
      const curRatio = iw / ih;
      if (curRatio > ratio) {
        const keepFrac = ratio / curRatio;
        const pad = Math.min(0.45, Math.max(0, (1 - keepFrac) / 2));
        setCropLeft(Number(pad.toFixed(2)));
        setCropRight(Number(pad.toFixed(2)));
        setCropTop(0);
        setCropBottom(0);
      } else {
        const keepFrac = curRatio / ratio;
        const pad = Math.min(0.45, Math.max(0, (1 - keepFrac) / 2));
        setCropTop(Number(pad.toFixed(2)));
        setCropBottom(Number(pad.toFixed(2)));
        setCropLeft(0);
        setCropRight(0);
      }
    };
    img.src = currentVersion.dataUrl;
  };

  const handleLocalInpaintRemove = async () => {
    if (!currentVersion) return;
    const maskUrl = exportMaskDataUrl();
    if (!maskUrl) {
      setError('Paint over the small unwanted spot, text, wire, or object first using the Mask Brush.');
      return;
    }
    setLoading(true);
    setError(null);
    setStatusText('Removing masked object locally via edge diffusion inpaint (₹0 · Offline)...');
    try {
      const out = await localMaskedInpaintRemove(currentVersion.dataUrl, maskUrl);
      pushNewVersion({
        id: `inpaint-${Date.now()}`,
        label: `v${versions.length}: Local Heal`,
        prompt: 'Local mask patch object removal',
        dataUrl: out.dataUrl,
        mimeType: out.mimeType,
        engineUsed: 'local-inpaint-remove',
        isOriginal: false,
        isAiGenerated: false,
        isLocalTool: true,
        createdAt: Date.now(),
      });
      void recordLocalHistory('edit', 'Local patch object removal', 'local-inpaint-remove');
      setStatusText(`Filled ${out.pixelsFilled.toLocaleString()} masked pixels locally (unmasked face/photo 100% untouched · Free).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Local object removal failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleApplyOverlay = async () => {
    if (!currentVersion || loading) return;
    if (overlayType === 'text' && !overlayText.trim()) {
      setError('Enter text for your overlay first.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const out = await localApplyOverlay(currentVersion.dataUrl, {
        type: overlayType,
        text: overlayText,
        color: overlayColor,
        bgColor: overlayBgColor,
        xPct: overlayXPct,
        yPct: overlayYPct,
        widthPct: overlayWidthPct,
        heightPct: overlayHeightPct,
      });
      pushNewVersion({
        id: `ovl-${Date.now()}`,
        label: `v${versions.length}: Overlay (${overlayType})`,
        prompt: overlayType === 'text' ? `Local text overlay: ${overlayText}` : `Local ${overlayType} overlay`,
        dataUrl: out.dataUrl,
        mimeType: out.mimeType,
        engineUsed: `local-overlay-${overlayType}`,
        isOriginal: false,
        isAiGenerated: false,
        isLocalTool: true,
        createdAt: Date.now(),
      });
      void recordLocalHistory('edit', `Local overlay ${overlayType}`, `local-overlay-${overlayType}`);
      setStatusText('Applied local overlay cleanly on top of your locked photo (₹0 · Offline).');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Overlay failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleUploadCompositeImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (!ALLOWED_CLIENT_MIMES.has(file.type)) {
      setError(`Unsupported layer image type (${file.type || 'unknown'}). Upload PNG, JPEG, or WebP.`);
      return;
    }
    if (file.size > MAX_CLIENT_BYTES) {
      setError('Layer photo must be 10 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCompositeDataUrl(reader.result);
        setCompositeName(file.name);
        setError(null);
        setStatusText(`Loaded "${file.name}". Adjust position/size and click "Place on Photo (₹0)".`);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleApplyCompositeLayer = async () => {
    if (!currentVersion || !compositeDataUrl || loading) return;
    setLoading(true);
    setError(null);
    try {
      const out = await localCompositeImageLayer(currentVersion.dataUrl, compositeDataUrl, {
        xPct: compXPct,
        yPct: compYPct,
        scalePct: compScalePct,
        flipHorizontal: compFlipH,
        opacity: compOpacity,
        autoRemoveBg: compAutoRemoveBg,
        bgTolerance: compBgTolerance,
        addShadow: compAddShadow,
      });
      pushNewVersion({
        id: `comp-${Date.now()}`,
        label: `v${versions.length}: Composite Layer`,
        prompt: `Placed layer photo (${compositeName || 'person/object'}) on base image`,
        dataUrl: out.dataUrl,
        mimeType: out.mimeType,
        engineUsed: 'local-photo-composite',
        isOriginal: false,
        isAiGenerated: false,
        isLocalTool: true,
        createdAt: Date.now(),
      });
      void recordLocalHistory('edit', 'Local photo layer composite', 'local-photo-composite');
      setStatusText('Placed photo layer directly onto your locked image (₹0 · 100% Identity Preserved).');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Composite layer failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAiEnhance = async () => {
    if (!currentVersion || loading) return;
    setLoading(true);
    setError(null);
    setErrorHint(null);
    setStatusText('Requesting Gemini AI upscale...');
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/images/enhance'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          imageDataUrl: currentVersion.dataUrl,
          imageSize: imageSize === '4K' ? '4K' : '2K',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        imageDataUrl?: string;
        mimeType?: string;
        engineUsed?: string;
        error?: string;
        localToolHint?: string;
      };
      if (!res.ok || !data.imageDataUrl) {
        setErrorHint(data.localToolHint || 'Try the Local Free Enhance & 2x Upscale button right beside it (₹0 cost).');
        throw new Error(data.error || 'AI enhance unavailable on this API tier.');
      }
      pushNewVersion({
        id: `ai-enh-${Date.now()}`,
        label: `v${versions.length}: AI Upscale`,
        prompt: 'Gemini AI Upscale & Restore',
        dataUrl: data.imageDataUrl,
        mimeType: data.mimeType || 'image/png',
        engineUsed: data.engineUsed || 'gemini-nano-banana-3-upscale',
        isOriginal: false,
        isAiGenerated: true,
        isLocalTool: false,
        createdAt: Date.now(),
      });
      setStatusText('AI upscale complete.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'AI enhance failed.');
      setStatusText(null);
    } finally {
      setLoading(false);
    }
  };

  const handleLocalRemoveBg = async () => {
    if (!currentVersion || loading) return;
    setLoading(true);
    setError(null);
    setErrorHint(null);
    setStatusText('Removing background locally into transparent RGBA PNG (₹0 cost)...');
    try {
      const out = await localRemoveBackground(currentVersion.dataUrl, {
        tolerance: bgTolerance,
        feather: bgFeather,
        replacementColor: bgReplaceColor || null,
        extraSeedPoints: bgExtraSeeds,
      });
      pushNewVersion({
        id: `bg-${Date.now()}`,
        label: `v${versions.length}: Local Cutout`,
        prompt: bgReplaceColor ? `Local BG Replace (${bgReplaceColor})` : 'Local Transparent Background Removal',
        dataUrl: out.dataUrl,
        mimeType: 'image/png',
        engineUsed: 'local-bg-cutout',
        isOriginal: false,
        isAiGenerated: false,
        isLocalTool: true,
        createdAt: Date.now(),
      });
      void recordLocalHistory('remove-background', 'Local background cutout', 'local-bg-cutout');
      setStatusText('Background cutout applied locally (100% original face preserved · Free).');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Local background removal failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAiRemoveBg = async () => {
    if (!currentVersion || loading) return;
    setLoading(true);
    setError(null);
    setErrorHint(null);
    setStatusText('Requesting Gemini transparent PNG background removal...');
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/images/remove-background'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ imageDataUrl: currentVersion.dataUrl }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        imageDataUrl?: string;
        mimeType?: string;
        engineUsed?: string;
        error?: string;
        localToolHint?: string;
      };
      if (!res.ok || !data.imageDataUrl) {
        setErrorHint(data.localToolHint || 'Try the Local Free Background Cutout button right beside it (₹0 cost).');
        throw new Error(data.error || 'AI background removal unavailable on this API tier.');
      }
      pushNewVersion({
        id: `ai-bg-${Date.now()}`,
        label: `v${versions.length}: AI BG Removed`,
        prompt: 'Gemini Transparent Background Removal',
        dataUrl: data.imageDataUrl,
        mimeType: 'image/png',
        engineUsed: data.engineUsed || 'gemini-nano-banana-3-transparent',
        isOriginal: false,
        isAiGenerated: true,
        isLocalTool: false,
        createdAt: Date.now(),
      });
      setStatusText('Transparent RGBA PNG created with Gemini.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'AI background removal failed.');
      setStatusText(null);
    } finally {
      setLoading(false);
    }
  };

  const handleLocalMaskTool = async (mode: 'recolor' | 'brighten' | 'darken' | 'grayscale' | 'blur' | 'restore-original') => {
    if (!currentVersion || !originalVersion) return;
    const maskUrl = exportMaskDataUrl();
    if (!maskUrl) {
      setError('Paint over the region you want to modify first (e.g., shirt or object) using the Mask Brush.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const out = await localMaskedAdjustment(currentVersion.dataUrl, originalVersion.dataUrl, maskUrl, {
        mode,
        targetHex: localColorHex,
        strength: 0.92,
      });
      pushNewVersion({
        id: `mask-${Date.now()}`,
        label: `v${versions.length}: Mask ${mode}`,
        prompt: mode === 'recolor' ? `Local masked recolor (${localColorHex})` : `Local masked ${mode}`,
        dataUrl: out.dataUrl,
        mimeType: 'image/png',
        engineUsed: `local-mask-${mode}`,
        isOriginal: false,
        isAiGenerated: false,
        isLocalTool: true,
        createdAt: Date.now(),
      });
      void recordLocalHistory('edit', `Local mask ${mode}`, `local-mask-${mode}`);
      setStatusText(`Applied local masked ${mode} — unmasked pixels stayed 100% original (Free).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Local mask adjustment failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadCurrent = async () => {
    if (!currentVersion) return;
    await exportImageWithOptions({
      dataUrl: currentVersion.dataUrl,
      filename: currentVersion.label,
      format: exportFormat,
      quality: exportQuality,
      includeAiBadge: includeAiBadge && !currentVersion.isOriginal,
      badgeText: currentVersion.isAiGenerated ? 'AI Edited · ELISA Studio' : 'Edited · ELISA Studio',
    });
  };

  return (
    <div className="space-y-4">
      {/* Compact navigation & history bar (top status card & standalone Upload button removed) */}
      {(originalVersion || tab !== 'generate') && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {originalVersion && tab !== 'generate' && (
              <button
                type="button"
                onClick={() => {
                  setTab('generate');
                  setBgPickMode(false);
                  setError(null);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <Sparkles className="h-3.5 w-3.5 text-violet-600" />
                <span>New Image</span>
              </button>
            )}
            {originalVersion && tab === 'generate' && (
            <button
              type="button"
              onClick={() => {
                setTab('edit');
                setError(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>Back to Editor</span>
            </button>
          )}
          {originalVersion && (tab === 'crop' || tab === 'enhance' || tab === 'remove-bg') && (
            <button
              type="button"
              onClick={() => {
                setTab('edit');
                setBgPickMode(false);
                setError(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <span>← Back to Smart Edit</span>
            </button>
          )}
        </div>

        {originalVersion && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={!canUndo}
              title="Undo"
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={!canRedo}
              title="Redo"
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRestoreOriginal}
              title="Restore Original"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Original</span>
            </button>
            <button
              type="button"
              onClick={handleClearWorkspace}
              title="Clear workspace"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>
          </div>
        )}
      </div>
      )}

      {statusText && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-medium text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200">
          {statusText}
        </div>
      )}

      {error && (
        <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          <div className="flex items-start gap-2 font-semibold">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          {errorHint && (
            <p className="pl-6 text-[11px] text-red-800 dark:text-red-300">
              {errorHint}
            </p>
          )}
          {originalVersion && (
            <div className="flex flex-wrap items-center gap-1.5 pl-6 pt-1">
              <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                Use Free Offline Editor Instead:
              </span>
              <button
                type="button"
                onClick={() => {
                  setTab('crop');
                  setError(null);
                }}
                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
              >
                Crop &amp; Resize
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('enhance');
                  setError(null);
                }}
                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
              >
                Adjust &amp; Upscale
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('edit');
                  setMaskEnabled(true);
                  setError(null);
                }}
                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
              >
                Mask &amp; Object Heal
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('remove-bg');
                  setError(null);
                }}
                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
              >
                Remove BG
              </button>
            </div>
          )}
        </div>
      )}

      {/* GENERATE IMAGE TAB (strictly separate from editing) */}
      {tab === 'generate' && (
        <div className="space-y-5">
          <form
            onSubmit={handleGenerate}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/90"
          >
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Describe the new image to generate from text — or attach a photo to edit
              </label>
              <div className="relative">
                <label
                  title="Attach image to edit (PNG, JPEG, WebP)"
                  aria-label="Attach image to edit"
                  className="group absolute left-3 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 via-violet-500 to-fuchsia-500 text-white shadow-md shadow-violet-500/25 ring-2 ring-white transition-transform hover:scale-105 active:scale-95 dark:ring-slate-900"
                >
                  <Paperclip className="h-5 w-5 drop-shadow-xs" />
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleUploadSource}
                    className="hidden"
                  />
                </label>
                <textarea
                  value={genPrompt}
                  onChange={(e) => setGenPrompt(e.target.value)}
                  rows={3}
                  placeholder="e.g. Realistic architectural photograph of a serene sandstone temple at sunrise with soft golden mist..."
                  className="min-h-[88px] w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-16 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value as 'gemini-nano-banana-3' | 'gemini-3.1-flash-lite-image')}
                aria-label="Gemini image model"
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="gemini-nano-banana-3">gemini-nano-banana-3 (1K/2K/4K, Mask, PNG/BG)</option>
                <option value="gemini-3.1-flash-lite-image">gemini-3.1-flash-lite-image (1K Fast)</option>
              </select>
              <select
                value={genStyle}
                onChange={(e) => setGenStyle(e.target.value)}
                aria-label="Image style"
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              >
                <option>Photorealistic</option>
                <option>Professional Portrait</option>
                <option>Business &amp; Editorial</option>
                <option>Nature &amp; Landscape</option>
                <option>Architecture &amp; Temples</option>
                <option>Digital Illustration</option>
                <option>Concept Artwork</option>
              </select>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as typeof aspectRatio)}
                aria-label="Aspect ratio"
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="1:1">1:1 Square</option>
                <option value="16:9">16:9 Widescreen</option>
                <option value="4:3">4:3 Standard</option>
                <option value="3:4">3:4 Portrait</option>
                <option value="9:16">9:16 Vertical</option>
                <option value="21:9">21:9 Cinematic</option>
              </select>
              <select
                value={imageSize}
                onChange={(e) => setImageSize(e.target.value as '1K' | '2K' | '4K')}
                disabled={selectedModel !== 'gemini-nano-banana-3'}
                aria-label="Image quality size"
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="1K">1K Standard</option>
                <option value="2K">2K High-Res</option>
                <option value="4K">4K Ultra</option>
              </select>

              <button
                type="submit"
                disabled={!genPrompt.trim() || loading}
                className="ml-auto inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageIcon className="h-3.5 w-3.5" />}
                <span>Generate Image</span>
              </button>
            </div>

            {promptHistory.length > 0 && (
              <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="mb-1.5 text-[11px] font-semibold text-slate-500">Recent Prompts:</div>
                <div className="flex flex-wrap gap-1.5">
                  {promptHistory.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setGenPrompt(p)}
                      className="max-w-[230px] truncate rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 hover:border-sky-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </form>

          {generatedPreview && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/90">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {generatedPreview.title}
                  </h4>
                  <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {generatedPreview.style} · {generatedPreview.aspectRatio} · Saved to Library
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onPreviewAsset({
                        id: generatedPreview.id,
                        title: generatedPreview.title,
                        prompt: generatedPreview.prompt,
                        style: generatedPreview.style,
                        aspectRatio: (generatedPreview.aspectRatio as '1:1' | '16:9' | '4:3' | '3:4') || '1:1',
                        imageDataUrl: generatedPreview.dataUrl,
                        engineUsed: generatedPreview.engineUsed,
                        createdAt: Date.now(),
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Preview</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void exportImageWithOptions({
                        dataUrl: generatedPreview.dataUrl,
                        filename: generatedPreview.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 36) || 'elisa-image',
                        format: 'png',
                        quality: 0.95,
                        includeAiBadge: false,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>PNG</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void exportImageWithOptions({
                        dataUrl: generatedPreview.dataUrl,
                        filename: generatedPreview.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 36) || 'elisa-image',
                        format: 'jpeg',
                        quality: 0.92,
                        includeAiBadge: false,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>JPG</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const orig: EditVersion = {
                        id: `gen-edit-${Date.now()}`,
                        label: 'Original',
                        prompt: generatedPreview.prompt,
                        dataUrl: generatedPreview.dataUrl,
                        mimeType: generatedPreview.mimeType || 'image/jpeg',
                        engineUsed: generatedPreview.engineUsed,
                        isOriginal: true,
                        isAiGenerated: true,
                        isLocalTool: false,
                        approved: true,
                        createdAt: Date.now(),
                      };
                      setVersions([orig]);
                      setActiveIdx(0);
                      setMaskEnabled(false);
                      setBgExtraSeeds([]);
                      setEditPrompt('');
                      setError(null);
                      setTab('edit');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    <span>Edit Image</span>
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onPreviewAsset({
                    id: generatedPreview.id,
                    title: generatedPreview.title,
                    prompt: generatedPreview.prompt,
                    style: generatedPreview.style,
                    aspectRatio: (generatedPreview.aspectRatio as '1:1' | '16:9' | '4:3' | '3:4') || '1:1',
                    imageDataUrl: generatedPreview.dataUrl,
                    engineUsed: generatedPreview.engineUsed,
                    createdAt: Date.now(),
                  })
                }
                className="flex w-full items-center justify-center overflow-hidden rounded-xl bg-slate-100/80 p-2 dark:bg-slate-950/70"
                title="Click to preview full image"
              >
                <img
                  src={generatedPreview.dataUrl}
                  alt={generatedPreview.title}
                  className="max-h-[480px] w-auto max-w-full rounded-lg object-contain"
                />
              </button>
            </div>
          )}
        </div>
      )}

      {/* SOURCE-LOCKED EDIT / ENHANCE / REMOVE BG WORKSPACE */}
      {tab !== 'generate' && (
        <>
          {!originalVersion || !currentVersion ? (
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-white/70 px-6 py-14 text-center hover:border-sky-400 dark:border-slate-700 dark:bg-slate-900/50">
              <Upload className="h-9 w-9 text-sky-600 dark:text-sky-400" />
              <h3 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Upload a photograph to start editing safely
              </h3>
              <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                PNG, JPEG, or WebP (max 10 MB). Your original uploaded image is always locked and preserved separately for comparison, undo/redo, and identity protection.
              </p>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleUploadSource}
                className="hidden"
              />
            </label>
          ) : (
            <div className="space-y-4">
              {/* Comparison Canvas Area */}
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/90">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                      <Lock className="h-3.5 w-3.5 text-emerald-600" />
                      {currentVersion.label}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                        currentVersion.isOriginal
                          ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          : currentVersion.isLocalTool
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                      }`}
                    >
                      {currentVersion.isOriginal
                        ? 'Original Upload'
                        : currentVersion.isLocalTool
                          ? 'Local Free Tool · ₹0'
                          : `AI Edited · ${currentVersion.engineUsed}`}
                    </span>
                    {currentVersion.approved && (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        <Check className="h-3 w-3" /> Approved
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {tab === 'edit' && (
                      <button
                        type="button"
                        onClick={() => setMaskEnabled((v) => !v)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                          maskEnabled
                            ? 'bg-purple-600 text-white'
                            : 'border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <Brush className="h-3 w-3" />
                        <span>Mask Brush</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setCompareMode(compareMode === 'slider' ? 'side-by-side' : 'slider')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Columns2 className="h-3 w-3" />
                      <span>{compareMode === 'slider' ? 'Side by Side' : 'Split Slider'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleApproveCurrent}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                    >
                      <Check className="h-3 w-3" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewAsset({
                          id: currentVersion.id,
                          title: currentVersion.label,
                          prompt: currentVersion.prompt,
                          style: currentVersion.isLocalTool ? 'Local Free Tool' : 'Source-Locked',
                          aspectRatio: '1:1',
                          imageDataUrl: currentVersion.dataUrl,
                          engineUsed: currentVersion.engineUsed,
                          createdAt: currentVersion.createdAt,
                        })
                      }
                      className="rounded-lg border border-slate-200 bg-slate-50 p-1 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      title="Full preview"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Image Display: Interactive Mask Brush OR Split Slider OR Side-by-Side */}
                <div className="bg-[repeating-conic-gradient(#e2e8f0_0%_25%,#f8fafc_0%_50%)] bg-[length:20px_20px] p-4 dark:bg-[repeating-conic-gradient(#1e293b_0%_25%,#0f172a_0%_50%)]">
                  {maskEnabled && tab === 'edit' ? (
                    <div className="space-y-3">
                      <div className="relative mx-auto w-fit max-w-full overflow-hidden rounded-xl shadow-lg">
                        <img
                          src={currentVersion.dataUrl}
                          alt="Mask canvas base"
                          className="block max-h-[420px] w-auto max-w-full select-none object-contain"
                        />
                        <canvas
                          ref={maskCanvasRef}
                          width={768}
                          height={768}
                          onPointerDown={(ev) => {
                            isDrawingRef.current = true;
                            paintOnMask(ev.clientX, ev.clientY);
                          }}
                          onPointerMove={(ev) => {
                            if (isDrawingRef.current) paintOnMask(ev.clientX, ev.clientY);
                          }}
                          onPointerUp={() => {
                            isDrawingRef.current = false;
                          }}
                          onPointerLeave={() => {
                            isDrawingRef.current = false;
                          }}
                          className="absolute inset-0 h-full w-full cursor-crosshair opacity-55 touch-none"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white/95 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-900/95">
                        <button
                          type="button"
                          onClick={() => setMaskBrushMode('paint')}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
                            maskBrushMode === 'paint' ? 'bg-purple-600 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          <Brush className="h-3 w-3" /> Paint Edit Area
                        </button>
                        <button
                          type="button"
                          onClick={() => setMaskBrushMode('erase')}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
                            maskBrushMode === 'erase' ? 'bg-purple-600 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          <Eraser className="h-3 w-3" /> Erase
                        </button>
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Size
                          <input
                            type="range"
                            min={10}
                            max={90}
                            value={maskBrushSize}
                            onChange={(e) => setMaskBrushSize(Number(e.target.value))}
                            className="w-20"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={clearMaskCanvas}
                          className="rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300"
                        >
                          Clear Mask
                        </button>
                      </div>

                      {/* Instant Free On-Device Masked Tools */}
                      <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 p-2.5 text-[11px] dark:border-emerald-900 dark:bg-emerald-950/60">
                        <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                          Free Local Mask Actions (₹0 · 100% Face Safe):
                        </span>
                        <div className="flex items-center gap-1">
                          {COLOR_SWATCHES.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => setLocalColorHex(hex)}
                              style={{ backgroundColor: hex }}
                              aria-label={`Select color ${hex}`}
                              className={`h-5 w-5 rounded-full border ${
                                localColorHex === hex ? 'ring-2 ring-sky-500 ring-offset-1' : 'border-slate-300'
                              }`}
                            />
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleLocalMaskTool('recolor')}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                        >
                          Recolor
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleLocalMaskTool('brighten')}
                          className="rounded-lg bg-white px-2 py-1 font-semibold text-slate-800 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200"
                        >
                          Brighten
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleLocalMaskTool('darken')}
                          className="rounded-lg bg-white px-2 py-1 font-semibold text-slate-800 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200"
                        >
                          Darken
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleLocalMaskTool('blur')}
                          className="rounded-lg bg-white px-2 py-1 font-semibold text-slate-800 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200"
                        >
                          Blur
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleLocalMaskTool('grayscale')}
                          className="rounded-lg bg-white px-2 py-1 font-semibold text-slate-800 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200"
                        >
                          B&amp;W
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleLocalInpaintRemove()}
                          className="rounded-lg bg-purple-600 px-2.5 py-1 font-semibold text-white hover:bg-purple-700"
                        >
                          Remove Object (Heal)
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleLocalMaskTool('restore-original')}
                          className="rounded-lg bg-amber-100 px-2 py-1 font-semibold text-amber-900 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-200"
                        >
                          Restore Area
                        </button>
                      </div>
                    </div>
                  ) : compareMode === 'side-by-side' ? (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="space-y-1 text-center">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                          Original Upload (Locked)
                        </div>
                        <img
                          src={originalVersion.dataUrl}
                          alt="Original upload"
                          className="mx-auto max-h-[380px] w-auto max-w-full rounded-lg object-contain shadow"
                        />
                      </div>
                      <div className="space-y-1 text-center">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-400">
                          {currentVersion.label}
                        </div>
                        <img
                          src={currentVersion.dataUrl}
                          alt={currentVersion.label}
                          className="mx-auto max-h-[380px] w-auto max-w-full rounded-lg object-contain shadow"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="relative mx-auto w-fit max-w-full overflow-hidden rounded-xl shadow-lg">
                        <img
                          src={currentVersion.dataUrl}
                          alt="Edited preview"
                          onClick={(ev) => {
                            if (!bgPickMode || tab !== 'remove-bg') return;
                            const rect = ev.currentTarget.getBoundingClientRect();
                            if (rect.width === 0 || rect.height === 0) return;
                            const x = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
                            const y = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
                            setBgExtraSeeds((prev) => [...prev.slice(-7), { x, y }]);
                            setStatusText(`Added background sample point (${Math.round(x * 100)}%, ${Math.round(y * 100)}%). Click "Local Free BG Cutout" to apply.`);
                          }}
                          className={`block max-h-[420px] w-auto max-w-full object-contain ${bgPickMode && tab === 'remove-bg' ? 'cursor-crosshair' : ''}`}
                        />
                        {tab === 'crop' && (cropLeft > 0 || cropRight > 0 || cropTop > 0 || cropBottom > 0) && (
                          <div
                            className="pointer-events-none absolute border-2 border-dashed border-sky-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
                            style={{
                              left: `${cropLeft * 100}%`,
                              right: `${cropRight * 100}%`,
                              top: `${cropTop * 100}%`,
                              bottom: `${cropBottom * 100}%`,
                            }}
                          />
                        )}
                        {!currentVersion.isOriginal && (
                          <>
                            <div
                              className="pointer-events-none absolute inset-0 overflow-hidden"
                              style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
                            >
                              <img
                                src={originalVersion.dataUrl}
                                alt="Original overlay"
                                className="h-full w-full object-contain"
                              />
                            </div>
                            <div
                              className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.8)]"
                              style={{ left: `${sliderPos}%` }}
                            />
                          </>
                        )}
                      </div>
                      {!currentVersion.isOriginal && (
                        <div className="mx-auto flex max-w-sm items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          <span>Original</span>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={sliderPos}
                            onChange={(e) => setSliderPos(Number(e.target.value))}
                            aria-label="Before and after comparison slider"
                            className="flex-1"
                          />
                          <span>Edited</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Export Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-3">
                    <select
                      value={exportFormat}
                      onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
                      aria-label="Export format"
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="png">PNG (Lossless / Transparent)</option>
                      <option value="jpeg">JPEG (Compact)</option>
                      <option value="webp">WebP (Modern)</option>
                    </select>
                    {exportFormat !== 'png' && (
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                        Quality {Math.round(exportQuality * 100)}%
                        <input
                          type="range"
                          min={0.6}
                          max={1}
                          step={0.02}
                          value={exportQuality}
                          onChange={(e) => setExportQuality(Number(e.target.value))}
                          className="w-20"
                        />
                      </label>
                    )}
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                      <input
                        type="checkbox"
                        checked={includeAiBadge}
                        onChange={(e) => setIncludeAiBadge(e.target.checked)}
                      />
                      Label edited image on export
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDownloadCurrent()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download {exportFormat.toUpperCase()}</span>
                  </button>
                </div>
              </div>

              {/* TAB-SPECIFIC EDIT CONTROLS */}
              {tab === 'edit' && (
                <div className="space-y-4">
                  {/* Local Free Text / Privacy-Blur / Cover Box Overlay Panel */}
                  <div className="rounded-2xl border border-emerald-200/80 bg-white p-4 dark:border-emerald-900/50 dark:bg-slate-900/90">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                        <Type className="h-4 w-4" />
                        <span>Local Free Overlays &amp; Mask Tools (₹0 · Offline · 100% Face Safe)</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setMaskEnabled(true)}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          Open Mask Brush / Heal
                        </button>
                        <button
                          type="button"
                          onClick={() => setCompositeOpen((v) => !v)}
                          className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-700"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          <span>{compositeOpen ? 'Hide Layer Tool' : 'Place Person / Object (Free)'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setOverlayOpen((v) => !v)}
                          className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                        >
                          {overlayOpen ? 'Hide Overlay Tool' : 'Add Text / Blur Box'}
                        </button>
                        <button
                          type="button"
                          onClick={() => { setTab('crop'); setError(null); }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-sky-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <Crop className="h-3 w-3" />
                          <span>Crop</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => { setTab('enhance'); setError(null); }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-sky-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <SlidersHorizontal className="h-3 w-3" />
                          <span>Adjust / 2x</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => { setTab('remove-bg'); setError(null); }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-sky-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <Scissors className="h-3 w-3" />
                          <span>Remove BG</span>
                        </button>
                      </div>
                    </div>

                    {compositeOpen && (
                      <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200/80 bg-sky-50/70 p-2.5 dark:border-sky-900/60 dark:bg-sky-950/30">
                          <div className="flex items-center gap-2.5">
                            {compositeDataUrl ? (
                              <img
                                src={compositeDataUrl}
                                alt="Layer preview"
                                className="h-11 w-11 rounded-lg border border-sky-200 object-cover bg-white"
                              />
                            ) : (
                              <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-dashed border-sky-300 bg-white/80 text-sky-600 dark:border-sky-800 dark:bg-slate-900">
                                <UserPlus className="h-5 w-5" />
                              </div>
                            )}
                            <div>
                              <p className="font-semibold text-sky-900 dark:text-sky-200">
                                Place Person / Object Photo (Free Composite · ₹0)
                              </p>
                              <p className="text-[11px] text-sky-700 dark:text-sky-300">
                                {compositeName
                                  ? `Selected: ${compositeName}`
                                  : 'Upload a real person/object photo to sit on the chair or scene while keeping the exact face.'}
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                if (!currentVersion || loading) return;
                                setLoading(true);
                                setError(null);
                                setStatusText('Auto-detecting best chair position with free Vision...');
                                try {
                                  const authHeaders = await getAuthHeaders();
                                  const seat = await locateBestSeatWithFreeVision({
                                    imageDataUrl: currentVersion.dataUrl,
                                    mimeType: currentVersion.mimeType,
                                    instruction: editPrompt || 'empty chair or seat',
                                    authHeaders,
                                  });
                                  setCompXPct(seat.xPct);
                                  setCompYPct(seat.yPct);
                                  setCompScalePct(seat.scalePct);
                                  setStatusText(
                                    seat.found
                                      ? `Snapped to "${seat.label}" (X ${seat.xPct}%, Y ${seat.yPct}%, Size ${seat.scalePct}%).`
                                      : 'No specific chair found — centered default coordinates applied.'
                                  );
                                } finally {
                                  setLoading(false);
                                }
                              }}
                              disabled={!currentVersion || loading}
                              className="rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-200"
                            >
                              Auto-Detect Chair (Free AI)
                            </button>
                            <label className="cursor-pointer rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-700">
                              <span>{compositeDataUrl ? 'Change Photo' : 'Upload Person Photo'}</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                onChange={handleUploadCompositeImage}
                                className="hidden"
                              />
                            </label>
                          </div>
                        </div>

                        {currentVersion && compositeDataUrl && (
                          <div className="relative mx-auto max-h-64 w-fit overflow-hidden rounded-xl border border-sky-200 bg-slate-950/10 dark:border-sky-900">
                            <img
                              src={currentVersion.dataUrl}
                              alt="Base scene live preview"
                              className="block max-h-64 w-auto object-contain"
                            />
                            <img
                              src={compositeDataUrl}
                              alt="Placed layer live preview"
                              style={{
                                left: `${compXPct}%`,
                                top: `${compYPct}%`,
                                height: `${compScalePct}%`,
                                opacity: compOpacity,
                                transform: `translate(-50%, -50%)${compFlipH ? ' scaleX(-1)' : ''}`,
                              }}
                              className={`pointer-events-none absolute w-auto max-w-none object-contain ${
                                compAddShadow ? 'drop-shadow-xl' : ''
                              }`}
                            />
                            <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded bg-slate-900/75 px-2 py-0.5 text-[10px] font-semibold text-white">
                              Live Preview (BG cutout applies on Save)
                            </span>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          <label className="space-y-1">
                            <span>Position X: {compXPct}%</span>
                            <input type="range" min={5} max={95} value={compXPct} onChange={(e) => setCompXPct(Number(e.target.value))} className="w-full" />
                          </label>
                          <label className="space-y-1">
                            <span>Position Y: {compYPct}%</span>
                            <input type="range" min={10} max={95} value={compYPct} onChange={(e) => setCompYPct(Number(e.target.value))} className="w-full" />
                          </label>
                          <label className="space-y-1">
                            <span>Size: {compScalePct}%</span>
                            <input type="range" min={15} max={110} value={compScalePct} onChange={(e) => setCompScalePct(Number(e.target.value))} className="w-full" />
                          </label>
                          <label className="space-y-1">
                            <span>Opacity: {Math.round(compOpacity * 100)}%</span>
                            <input type="range" min={0.2} max={1} step={0.05} value={compOpacity} onChange={(e) => setCompOpacity(Number(e.target.value))} className="w-full" />
                          </label>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="inline-flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={compAutoRemoveBg}
                                onChange={(e) => setCompAutoRemoveBg(e.target.checked)}
                              />
                              <span>Auto-remove layer BG</span>
                            </label>
                            {compAutoRemoveBg && (
                              <label className="inline-flex items-center gap-1.5">
                                <span>Tol: {compBgTolerance}</span>
                                <input
                                  type="range"
                                  min={16}
                                  max={85}
                                  value={compBgTolerance}
                                  onChange={(e) => setCompBgTolerance(Number(e.target.value))}
                                  className="w-20"
                                />
                              </label>
                            )}
                            <label className="inline-flex items-center gap-1.5">
                              <input type="checkbox" checked={compFlipH} onChange={(e) => setCompFlipH(e.target.checked)} />
                              <span>Flip H</span>
                            </label>
                            <label className="inline-flex items-center gap-1.5">
                              <input type="checkbox" checked={compAddShadow} onChange={(e) => setCompAddShadow(e.target.checked)} />
                              <span>Shadow</span>
                            </label>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleApplyCompositeLayer()}
                            disabled={!compositeDataUrl || loading}
                            className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                          >
                            Place on Photo (₹0)
                          </button>
                        </div>
                      </div>
                    )}

                    {overlayOpen && (
                      <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                        <div className="flex flex-wrap gap-2">
                          <select
                            value={overlayType}
                            onChange={(e) => setOverlayType(e.target.value as 'text' | 'blur-box' | 'solid-box')}
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="text">Text Label Overlay</option>
                            <option value="blur-box">Privacy Blur Box</option>
                            <option value="solid-box">Solid Cover Box</option>
                          </select>
                          {overlayType === 'text' && (
                            <>
                              <input
                                type="text"
                                value={overlayText}
                                onChange={(e) => setOverlayText(e.target.value)}
                                placeholder="Overlay text..."
                                className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                              />
                              <input
                                type="color"
                                value={overlayColor}
                                onChange={(e) => setOverlayColor(e.target.value)}
                                title="Text color"
                                className="h-8 w-10 rounded border border-slate-200"
                              />
                              <select
                                value={overlayBgColor}
                                onChange={(e) => setOverlayBgColor(e.target.value)}
                                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                              >
                                <option value="rgba(15,23,42,0.72)">Dark Backing</option>
                                <option value="rgba(255,255,255,0.85)">Light Backing</option>
                                <option value="transparent">No Backing</option>
                              </select>
                            </>
                          )}
                          {overlayType === 'solid-box' && (
                            <input
                              type="color"
                              value={overlayColor}
                              onChange={(e) => setOverlayColor(e.target.value)}
                              title="Box color"
                              className="h-8 w-10 rounded border border-slate-200"
                            />
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          <label className="space-y-1">
                            <span>Pos X: {overlayXPct}%</span>
                            <input type="range" min={5} max={95} value={overlayXPct} onChange={(e) => setOverlayXPct(Number(e.target.value))} className="w-full" />
                          </label>
                          <label className="space-y-1">
                            <span>Pos Y: {overlayYPct}%</span>
                            <input type="range" min={5} max={95} value={overlayYPct} onChange={(e) => setOverlayYPct(Number(e.target.value))} className="w-full" />
                          </label>
                          {overlayType !== 'text' && (
                            <>
                              <label className="space-y-1">
                                <span>Width: {overlayWidthPct}%</span>
                                <input type="range" min={6} max={90} value={overlayWidthPct} onChange={(e) => setOverlayWidthPct(Number(e.target.value))} className="w-full" />
                              </label>
                              <label className="space-y-1">
                                <span>Height: {overlayHeightPct}%</span>
                                <input type="range" min={6} max={90} value={overlayHeightPct} onChange={(e) => setOverlayHeightPct(Number(e.target.value))} className="w-full" />
                              </label>
                            </>
                          )}
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => void handleApplyOverlay()}
                            disabled={loading}
                            className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            Apply Overlay Locally (₹0)
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Smart Direct Instruction Edit (Free Local + Vision Mask when possible; Gemini Image API only for generative edits) */}
                  <form
                    onSubmit={handleAiEditSubmit}
                    className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/90"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        Smart Instruction Edit (Direct Free Tools + Vision Mask · Gemini API for Generative)
                      </span>
                      <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        No Silent Fallback
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_EDIT_PROMPTS.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => setEditPrompt(q)}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 hover:border-purple-400 hover:text-purple-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                    <textarea
                      value={editPrompt}
                      onChange={(e) => setEditPrompt(e.target.value)}
                      rows={2}
                      placeholder='Type any English/Hindi/Hinglish instruction (e.g. "Change shirt color to blue", "Remove text at top", "Blur background", "Brighter", "Remove background", "Upscale 2x", "Add text \"Monesh\"") — or "undo" / "restore original"...'
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-purple-500 focus:outline-none focus:ring-2 focus:ring-purple-500/20 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={selectedModel}
                          onChange={(e) => setSelectedModel(e.target.value as 'gemini-nano-banana-3' | 'gemini-3.1-flash-lite-image')}
                          aria-label="Edit model"
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="gemini-nano-banana-3">gemini-nano-banana-3 (Hard Mask)</option>
                          <option value="gemini-3.1-flash-lite-image">gemini-3.1-flash-lite-image</option>
                        </select>
                        <span className="text-[11px] text-slate-500">
                          {hasMaskStrokes ? 'Custom brushed mask ready' : 'Smart Router: Free Local + Vision Mask when possible'}
                        </span>
                      </div>
                      <button
                        type="submit"
                        disabled={!editPrompt.trim() || loading}
                        className="inline-flex items-center gap-2 rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-700 disabled:opacity-50"
                      >
                        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                        <span>Apply Edit</span>
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {tab === 'crop' && (
                <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/90">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                      Crop, Resize, Rotate &amp; Flip (₹0 · 100% Offline)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { label: 'Reset', ratio: null },
                          { label: '1:1', ratio: 1 },
                          { label: '4:3', ratio: 4 / 3 },
                          { label: '16:9', ratio: 16 / 9 },
                          { label: '3:4', ratio: 3 / 4 },
                          { label: '9:16', ratio: 9 / 16 },
                        ] as const
                      ).map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => applyAspectPreset(p.ratio)}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold hover:border-sky-400 dark:border-slate-700 dark:bg-slate-800"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <label className="space-y-1">
                      <span>Crop Left: {Math.round(cropLeft * 100)}%</span>
                      <input type="range" min={0} max={0.45} step={0.01} value={cropLeft} onChange={(e) => setCropLeft(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="space-y-1">
                      <span>Crop Right: {Math.round(cropRight * 100)}%</span>
                      <input type="range" min={0} max={0.45} step={0.01} value={cropRight} onChange={(e) => setCropRight(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="space-y-1">
                      <span>Crop Top: {Math.round(cropTop * 100)}%</span>
                      <input type="range" min={0} max={0.45} step={0.01} value={cropTop} onChange={(e) => setCropTop(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="space-y-1">
                      <span>Crop Bottom: {Math.round(cropBottom * 100)}%</span>
                      <input type="range" min={0} max={0.45} step={0.01} value={cropBottom} onChange={(e) => setCropBottom(Number(e.target.value))} className="w-full" />
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        min={16}
                        max={3072}
                        value={resizeWidth}
                        onChange={(e) => setResizeWidth(e.target.value)}
                        placeholder="Width px (optional)"
                        className="w-36 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                      />
                      <input
                        type="number"
                        min={16}
                        max={3072}
                        value={resizeHeight}
                        onChange={(e) => setResizeHeight(e.target.value)}
                        placeholder="Height px (optional)"
                        className="w-36 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        onClick={() => setRotateDeg((d) => (((d + 90) % 360) as 0 | 90 | 180 | 270))}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold dark:border-slate-700 dark:bg-slate-800"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                        Rotate {rotateDeg}°
                      </button>
                      <button
                        type="button"
                        onClick={() => setFlipHorizontal((v) => !v)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold ${
                          flipHorizontal
                            ? 'bg-sky-600 text-white'
                            : 'border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800'
                        }`}
                      >
                        <FlipHorizontal className="h-3.5 w-3.5" />
                        Flip H
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleApplyCropResize()}
                      disabled={loading}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Crop className="h-3.5 w-3.5" />
                      Apply Crop &amp; Resize (₹0)
                    </button>
                  </div>
                </div>
              )}

              {tab === 'enhance' && (
                <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/90">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4 text-xs">
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">Upscale Factor</span>
                      <select
                        value={enhanceScale}
                        onChange={(e) => setEnhanceScale(Number(e.target.value) as 1 | 2)}
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value={1}>1x (Same Resolution)</option>
                        <option value={2}>2x Crisp Upscale</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Sharpen: {Math.round(enhanceSharpen * 100)}%
                      </span>
                      <input type="range" min={0} max={1} step={0.05} value={enhanceSharpen} onChange={(e) => setEnhanceSharpen(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Brightness: {Math.round(enhanceBrightness * 100)}%
                      </span>
                      <input type="range" min={-0.3} max={0.3} step={0.02} value={enhanceBrightness} onChange={(e) => setEnhanceBrightness(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Contrast: {Math.round(enhanceContrast * 100)}%
                      </span>
                      <input type="range" min={-0.3} max={0.4} step={0.02} value={enhanceContrast} onChange={(e) => setEnhanceContrast(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Saturation: {Math.round(enhanceSaturation * 100)}%
                      </span>
                      <input type="range" min={-0.5} max={0.6} step={0.02} value={enhanceSaturation} onChange={(e) => setEnhanceSaturation(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Warmth: {Math.round(enhanceWarmth * 100)}%
                      </span>
                      <input type="range" min={-0.5} max={0.5} step={0.02} value={enhanceWarmth} onChange={(e) => setEnhanceWarmth(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Hue Shift: {enhanceHueRotate}°
                      </span>
                      <input type="range" min={-180} max={180} step={5} value={enhanceHueRotate} onChange={(e) => setEnhanceHueRotate(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="flex items-center gap-2 pt-4 font-semibold text-slate-700 dark:text-slate-300">
                      <input type="checkbox" checked={enhanceAutoContrast} onChange={(e) => setEnhanceAutoContrast(e.target.checked)} />
                      Auto-Contrast
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleResetAdjustSliders}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                    >
                      Reset Sliders
                    </button>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleLocalEnhance()}
                        disabled={loading}
                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>Apply Local Adjust &amp; Upscale (₹0)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAiEnhance()}
                        disabled={loading}
                        className="inline-flex items-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-4 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Gemini AI Upscale (API)</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'remove-bg' && (
                <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/90">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Color Tolerance: {bgTolerance}
                      </span>
                      <input type="range" min={12} max={100} value={bgTolerance} onChange={(e) => setBgTolerance(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Edge Feathering: {bgFeather}px
                      </span>
                      <input type="range" min={0} max={4} value={bgFeather} onChange={(e) => setBgFeather(Number(e.target.value))} className="w-full" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">Replacement Backdrop</span>
                      <select
                        value={bgReplaceColor}
                        onChange={(e) => setBgReplaceColor(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="">Transparent (RGBA PNG)</option>
                        <option value="#ffffff">Clean White Studio</option>
                        <option value="#0f172a">Executive Dark Slate</option>
                        <option value="#dbeafe">Soft Office Blue</option>
                        <option value="#f1f5f9">Light Neutral Gray</option>
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setBgPickMode((v) => !v)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold ${
                          bgPickMode
                            ? 'bg-purple-600 text-white'
                            : 'border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <Pipette className="h-3.5 w-3.5" />
                        <span>{bgPickMode ? 'Click BG on Photo...' : `Pick Extra BG (${bgExtraSeeds.length})`}</span>
                      </button>
                      {bgExtraSeeds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setBgExtraSeeds([])}
                          className="text-[11px] text-slate-500 hover:underline"
                        >
                          Clear Picks
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleLocalRemoveBg()}
                        disabled={loading}
                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Scissors className="h-3.5 w-3.5" />
                        <span>Local Free BG Cutout (₹0)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAiRemoveBg()}
                        disabled={loading}
                        className="inline-flex items-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-4 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        <span>Gemini Transparent PNG (API)</span>
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Local cutout uses border flood-fill + optional clicked color picks (100% offline, works best on solid/clean backdrops). Neural hair-strand matting requires a billed Gemini API key.
                  </p>
                </div>
              )}

              {/* Persistent Multi-Version Editing History Timeline */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/90">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <History className="h-4 w-4 text-sky-600" />
                    <span>Version History ({versions.length})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteAllHistory()}
                    className="text-[11px] font-medium text-red-600 hover:underline dark:text-red-400"
                  >
                    Delete All Studio Data (Privacy Erasure)
                  </button>
                </div>
                <div className="flex gap-3 overflow-x-auto pb-1">
                  {versions.map((ver, idx) => (
                    <button
                      key={ver.id}
                      type="button"
                      onClick={() => setActiveIdx(idx)}
                      className={`group flex w-28 shrink-0 flex-col overflow-hidden rounded-xl border text-left transition-all ${
                        idx === activeIdx
                          ? 'border-sky-500 ring-2 ring-sky-500/25'
                          : 'border-slate-200 hover:border-slate-400 dark:border-slate-700'
                      }`}
                    >
                      <img
                        src={ver.dataUrl}
                        alt={ver.label}
                        className="h-20 w-full bg-slate-950 object-cover"
                      />
                      <div className="p-1.5">
                        <div className="truncate text-[10px] font-semibold text-slate-900 dark:text-slate-100">
                          {ver.isOriginal ? 'Original (Lock)' : ver.label}
                        </div>
                        <div className="truncate text-[9px] text-slate-500">
                          {ver.isLocalTool ? 'Local · ₹0' : ver.isAiGenerated ? 'AI Edit' : 'Upload'}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
