/**
 * Shared Smart Direct Free Edit Engine for BOTH ELISA Chat and Image Studio.
 * Executes every genuinely possible on-device pixel edit (optionally guided by Free Tier
 * `gemini-3.5-flash-lite` Vision masks & chair detection) at ₹0 cost with 100% identity lock.
 */

import { apiUrl } from './nameExtractor';
import { prepareLocalizedEditMask } from './freeImageEngine';
import {
  localApplyOverlay,
  localCompositeImageLayer,
  localCropAndResize,
  localEnhanceAndUpscale,
  localMaskedAdjustment,
  localMaskedInpaintRemove,
  localRemoveBackground,
} from './localImageTools';
import { classifyEditInstruction } from './smartLocalEdit';

export interface SeatLocation {
  found: boolean;
  xPct: number;
  yPct: number;
  scalePct: number;
  label: string;
}

export type SmartFreeEditResult =
  | {
      status: 'edited';
      dataUrl: string;
      mimeType: string;
      engineUsed: string;
      label: string;
      message: string;
    }
  | {
      status: 'needs-mask';
      message: string;
      suggestedColorHex?: string;
    }
  | {
      status: 'needs-composite-photo';
      reason: string;
      seat: SeatLocation;
    }
  | {
      status: 'generative-only';
      reason: string;
    };

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image dimensions.'));
    img.src = src;
  });
}

export async function buildSyntheticMaskDataUrl(
  sourceDataUrl: string,
  shape: 'full' | 'top-band' | 'bottom-band' | 'outer-oval'
): Promise<{ maskUrl: string; width: number; height: number }> {
  const img = await loadHtmlImage(sourceDataUrl);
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
}

/**
 * Calls free `gemini-3.5-flash-lite` Vision on the server to locate the best empty chair/seat
 * in a room photo so a person layer can be placed right onto the actual chair.
 */
export async function locateBestSeatWithFreeVision(params: {
  imageDataUrl: string;
  mimeType?: string;
  instruction?: string;
  authHeaders: Record<string, string>;
}): Promise<SeatLocation> {
  const fallback: SeatLocation = {
    found: false,
    xPct: 50,
    yPct: 58,
    scalePct: 62,
    label: 'chair',
  };
  try {
    const res = await fetch(apiUrl('/api/images/locate-seat'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...params.authHeaders },
      body: JSON.stringify({
        imageDataUrl: params.imageDataUrl,
        mimeType: params.mimeType || 'image/png',
        instruction: params.instruction || 'empty chair or seat',
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return fallback;
    const data = (await res.json()) as Partial<SeatLocation>;
    return {
      found: Boolean(data.found),
      xPct:
        typeof data.xPct === 'number' && Number.isFinite(data.xPct)
          ? Math.max(8, Math.min(92, Math.round(data.xPct)))
          : 50,
      yPct:
        typeof data.yPct === 'number' && Number.isFinite(data.yPct)
          ? Math.max(15, Math.min(90, Math.round(data.yPct)))
          : 58,
      scalePct:
        typeof data.scalePct === 'number' && Number.isFinite(data.scalePct)
          ? Math.max(20, Math.min(95, Math.round(data.scalePct)))
          : 62,
      label: typeof data.label === 'string' && data.label.trim() ? data.label.trim() : 'chair',
    };
  } catch {
    return fallback;
  }
}

export async function executeSmartFreeEdit(params: {
  instruction: string;
  sourceDataUrl: string;
  originalDataUrl: string;
  mimeType?: string;
  secondaryImageDataUrl?: string;
  userDrawnMaskDataUrl?: string;
  authHeaders: Record<string, string>;
  bgTolerance?: number;
  bgFeather?: number;
  bgReplaceColor?: string;
  bgExtraSeeds?: Array<{ x: number; y: number }>;
  overlayColor?: string;
  overlayBgColor?: string;
  overlayXPct?: number;
  overlayYPct?: number;
  onStatus?: (status: string) => void;
}): Promise<SmartFreeEditResult> {
  const {
    instruction,
    sourceDataUrl,
    originalDataUrl,
    mimeType,
    secondaryImageDataUrl,
    userDrawnMaskDataUrl,
    authHeaders,
    bgTolerance = 42,
    bgFeather = 1,
    bgReplaceColor = '',
    bgExtraSeeds = [],
    overlayColor = '#ffffff',
    overlayBgColor = 'rgba(15,23,42,0.72)',
    overlayXPct = 50,
    overlayYPct = 85,
    onStatus,
  } = params;

  const clean = instruction.trim();
  const action = classifyEditInstruction(clean);

  // 1. Person/object placement request ("es image mai ek person ko chair mai baitha do")
  if (action.kind === 'composite-hint') {
    onStatus?.('Detecting chair / seating position with free Vision...');
    const seat = await locateBestSeatWithFreeVision({
      imageDataUrl: sourceDataUrl,
      mimeType,
      instruction: clean,
      authHeaders,
    });

    // If the user attached BOTH the scene/chair photo AND a person/object photo, composite immediately at ₹0!
    if (secondaryImageDataUrl) {
      onStatus?.('Placing person photo onto the detected chair free of cost (₹0)...');
      const out = await localCompositeImageLayer(sourceDataUrl, secondaryImageDataUrl, {
        xPct: seat.xPct,
        yPct: seat.yPct,
        scalePct: seat.scalePct,
        autoRemoveBg: true,
        bgTolerance: 42,
        addShadow: true,
      });
      return {
        status: 'edited',
        dataUrl: out.dataUrl,
        mimeType: out.mimeType,
        engineUsed: 'free-vision-composite',
        label: 'Auto-Composite',
        message: seat.found
          ? `Placed your attached photo onto the detected ${seat.label} automatically at ₹0 (auto background cutout + shadow). Open Image Studio to fine-tune X/Y/size.`
          : 'Placed your attached photo onto the scene at ₹0 (auto background cutout + shadow). Open Image Studio to fine-tune position and size.',
      };
    }

    return {
      status: 'needs-composite-photo',
      seat,
      reason: seat.found
        ? `Free Vision detected the best ${seat.label} position (X ${seat.xPct}%, Y ${seat.yPct}%). Upload or attach a real person photo to place them right on the chair at ₹0 cost — no paid billing or fake person substitution needed.`
        : 'To place a person on this chair free of cost (₹0) with zero billing error, attach/upload a real person photo and ELISA will auto-remove its background and seat them directly onto the photo.',
    };
  }

  if (action.kind === 'generative-only') {
    return { status: 'generative-only', reason: action.reason };
  }

  const resolveVisionMaskIfNeeded = async (): Promise<string | undefined> => {
    if (userDrawnMaskDataUrl) return userDrawnMaskDataUrl;
    onStatus?.('Detecting target region with free Gemini Vision mask...');
    const plan = await prepareLocalizedEditMask({
      sourceImageDataUrl: sourceDataUrl,
      mimeType: mimeType || 'image/png',
      instruction: clean,
      authHeaders,
    });
    return plan.maskDataUrl;
  };

  if (action.kind === 'remove-bg') {
    onStatus?.('Removing background directly on-device (₹0)...');
    const out = await localRemoveBackground(sourceDataUrl, {
      tolerance: bgTolerance,
      feather: bgFeather,
      replacementColor: action.replacementColor ?? (bgReplaceColor || null),
      extraSeedPoints: bgExtraSeeds,
    });
    return {
      status: 'edited',
      dataUrl: out.dataUrl,
      mimeType: 'image/png',
      engineUsed: 'smart-local-remove-bg',
      label: 'BG Removed',
      message: 'Background removed directly on-device (₹0). Open Image Studio → Remove BG to fine-tune tolerance or pick extra spots.',
    };
  }

  if (action.kind === 'inpaint-remove') {
    let maskUrl = await resolveVisionMaskIfNeeded();
    if (!maskUrl) {
      if (/\b(top|upar|upper|header)\b/i.test(clean) || /(ऊपर)/.test(clean)) {
        onStatus?.('Applying top-band heal mask directly...');
        maskUrl = (await buildSyntheticMaskDataUrl(sourceDataUrl, 'top-band')).maskUrl;
      } else if (/\b(bottom|neeche|footer|lower)\b/i.test(clean) || /(नीचे)/.test(clean)) {
        onStatus?.('Applying bottom-band heal mask directly...');
        maskUrl = (await buildSyntheticMaskDataUrl(sourceDataUrl, 'bottom-band')).maskUrl;
      }
    }
    if (!maskUrl) {
      return {
        status: 'needs-mask',
        message:
          'Could not auto-locate the exact text/object region. Open the Mask Brush, paint over the area to remove, and click "Heal / Remove" (₹0).',
      };
    }
    onStatus?.('Healing & removing masked region locally (₹0)...');
    const out = await localMaskedInpaintRemove(sourceDataUrl, maskUrl);
    return {
      status: 'edited',
      dataUrl: out.dataUrl,
      mimeType: 'image/png',
      engineUsed: 'smart-local-inpaint',
      label: 'Healed Region',
      message: `Removed & healed targeted region directly on-device (${out.pixelsFilled.toLocaleString()} px · ₹0).`,
    };
  }

  if (action.kind === 'recolor') {
    let maskUrl = action.useMask ? await resolveVisionMaskIfNeeded() : undefined;
    let strength = 0.9;
    if (!maskUrl) {
      if (action.useMask) {
        return {
          status: 'needs-mask',
          suggestedColorHex: action.targetHex,
          message: `Could not auto-detect the target region for "${action.colorName}" recolor (keeping your face 100% protected). Brush over the shirt/object with the Mask Brush, then apply Recolor (₹0).`,
        };
      }
      maskUrl = (await buildSyntheticMaskDataUrl(sourceDataUrl, 'full')).maskUrl;
      strength = 0.55;
    }
    onStatus?.(`Recoloring target region to ${action.colorName} (₹0)...`);
    const out = await localMaskedAdjustment(sourceDataUrl, originalDataUrl, maskUrl, {
      mode: 'recolor',
      targetHex: action.targetHex,
      strength,
    });
    return {
      status: 'edited',
      dataUrl: out.dataUrl,
      mimeType: 'image/png',
      engineUsed: `smart-local-recolor-${action.colorName}`,
      label: `Recolor ${action.colorName}`,
      message: `Applied direct ${action.colorName} recolor while protecting unmasked pixels (₹0).`,
    };
  }

  if (action.kind === 'blur') {
    let maskUrl = userDrawnMaskDataUrl || (action.useMask ? await resolveVisionMaskIfNeeded() : undefined);
    let note = 'Applied direct background blur (₹0).';
    if (!maskUrl) {
      if (action.useMask) {
        maskUrl = (await buildSyntheticMaskDataUrl(sourceDataUrl, 'outer-oval')).maskUrl;
        note = 'Applied center-safe background bokeh blur directly (₹0). Use Mask Brush in Studio for tighter edges.';
      } else {
        maskUrl = (await buildSyntheticMaskDataUrl(sourceDataUrl, 'full')).maskUrl;
      }
    }
    onStatus?.('Applying blur directly on-device (₹0)...');
    const out = await localMaskedAdjustment(sourceDataUrl, originalDataUrl, maskUrl, {
      mode: 'blur',
      strength: 0.9,
    });
    return {
      status: 'edited',
      dataUrl: out.dataUrl,
      mimeType: 'image/png',
      engineUsed: 'smart-local-blur',
      label: 'Blur',
      message: note,
    };
  }

  if (action.kind === 'brighten' || action.kind === 'darken' || action.kind === 'grayscale') {
    const maskUrl = userDrawnMaskDataUrl || (action.useMask ? await resolveVisionMaskIfNeeded() : undefined);
    if (maskUrl) {
      onStatus?.(`Applying masked ${action.kind} directly (₹0)...`);
      const out = await localMaskedAdjustment(sourceDataUrl, originalDataUrl, maskUrl, {
        mode: action.kind,
        strength: 0.85,
      });
      return {
        status: 'edited',
        dataUrl: out.dataUrl,
        mimeType: 'image/png',
        engineUsed: `smart-local-${action.kind}`,
        label: action.kind === 'brighten' ? 'Brighter' : action.kind === 'darken' ? 'Darker' : 'B&W',
        message: `Applied direct masked ${action.kind} while keeping other pixels unchanged (₹0).`,
      };
    }
    onStatus?.(`Applying ${action.kind} directly on-device (₹0)...`);
    const out = await localEnhanceAndUpscale(sourceDataUrl, {
      scale: 1,
      brightness: action.kind === 'brighten' ? 0.14 : action.kind === 'darken' ? -0.14 : 0,
      saturation: action.kind === 'grayscale' ? -1 : 0,
    });
    return {
      status: 'edited',
      dataUrl: out.dataUrl,
      mimeType: out.mimeType,
      engineUsed: `smart-local-${action.kind}`,
      label: action.kind === 'brighten' ? 'Brighter' : action.kind === 'darken' ? 'Darker' : 'B&W',
      message: `Applied direct ${action.kind} adjustment on-device (₹0).`,
    };
  }

  if (action.kind === 'warm' || action.kind === 'cool' || action.kind === 'enhance') {
    onStatus?.(
      action.kind === 'enhance'
        ? `Enhancing & sharpening${action.scale === 2 ? ' (2x upscale)' : ''} directly (₹0)...`
        : `Applying ${action.kind} color tone directly (₹0)...`
    );
    const out = await localEnhanceAndUpscale(sourceDataUrl, {
      scale: action.kind === 'enhance' ? action.scale : 1,
      sharpen: action.kind === 'enhance' ? 0.35 : 0.1,
      warmth: action.kind === 'warm' ? 0.22 : action.kind === 'cool' ? -0.22 : 0,
      autoContrast: action.kind === 'enhance',
    });
    return {
      status: 'edited',
      dataUrl: out.dataUrl,
      mimeType: out.mimeType,
      engineUsed: `smart-local-${action.kind}`,
      label: action.kind === 'enhance' ? (action.scale === 2 ? 'Upscale 2x' : 'Enhanced') : action.kind === 'warm' ? 'Warm Tone' : 'Cool Tone',
      message: `Completed direct ${action.kind} edit on-device (${out.width}×${out.height} · ₹0).`,
    };
  }

  if (action.kind === 'flip-h') {
    const out = await localCropAndResize(sourceDataUrl, { flipHorizontal: true });
    return {
      status: 'edited',
      dataUrl: out.dataUrl,
      mimeType: out.mimeType,
      engineUsed: 'smart-local-flip',
      label: 'Flipped H',
      message: 'Flipped horizontally directly on-device (₹0).',
    };
  }

  if (action.kind === 'rotate') {
    const out = await localCropAndResize(sourceDataUrl, { rotateDeg: action.deg });
    return {
      status: 'edited',
      dataUrl: out.dataUrl,
      mimeType: out.mimeType,
      engineUsed: 'smart-local-rotate',
      label: `Rotate ${action.deg}°`,
      message: `Rotated ${action.deg}° directly on-device (₹0).`,
    };
  }

  if (action.kind === 'crop-ratio') {
    const img = await loadHtmlImage(sourceDataUrl);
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
    const out = await localCropAndResize(sourceDataUrl, {
      cropLeft: cropL,
      cropRight: cropR,
      cropTop: cropT,
      cropBottom: cropB,
    });
    return {
      status: 'edited',
      dataUrl: out.dataUrl,
      mimeType: out.mimeType,
      engineUsed: 'smart-local-crop',
      label: `Crop ${action.label}`,
      message: `Cropped cleanly to ${action.label} directly on-device (${out.width}×${out.height} · ₹0).`,
    };
  }

  const out = await localApplyOverlay(sourceDataUrl, {
    type: 'text',
    text: action.text,
    color: overlayColor,
    bgColor: overlayBgColor,
    xPct: overlayXPct,
    yPct: overlayYPct,
  });
  return {
    status: 'edited',
    dataUrl: out.dataUrl,
    mimeType: out.mimeType,
    engineUsed: 'smart-local-text-overlay',
    label: 'Text Overlay',
    message: `Added text overlay "${action.text}" directly on-device (₹0).`,
  };
}
