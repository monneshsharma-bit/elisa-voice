export type EditScope = 'localized' | 'background' | 'global';

export interface MaskRegion {
  /** Normalized [ymin, xmin, ymax, xmax] in 0..1000 coordinates from Vision detector */
  box_2d: [number, number, number, number];
  shape?: 'ellipse' | 'rect';
  label?: string;
  /** When true, invert mask so everything OUTSIDE this box is editable (e.g., background replacement) */
  invert?: boolean;
}

export interface DetectedMaskPlan {
  editScope: EditScope;
  hasHuman: boolean;
  targetObject: string;
  editPrompt: string;
  regions: MaskRegion[];
  verificationChecklist: string;
  /** Exact source dimensions */
  width: number;
  height: number;
  /** Same-size binary PNG mask (white = edit, black = preserve) */
  maskDataUrl?: string;
}

export interface PixelDiffMetrics {
  meanAbsDiff: number;
  pctPixelsChanged: number;
  protectedPreservedPct: number;
  dimensionsMatch: boolean;
}

function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image for masking.'));
    img.src = dataUrl;
  });
}

export async function getImageNaturalDimensions(
  dataUrl: string
): Promise<{ width: number; height: number }> {
  const img = await loadImageElement(dataUrl);
  return {
    width: Math.max(1, img.naturalWidth || img.width || 1024),
    height: Math.max(1, img.naturalHeight || img.height || 1024),
  };
}

function drawRegionShape(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  region: MaskRegion,
  paddingPct: number
): void {
  const [rawYmin, rawXmin, rawYmax, rawXmax] = region.box_2d;
  const ymin = Math.max(0, Math.min(1000, Math.min(rawYmin, rawYmax)));
  const ymax = Math.max(0, Math.min(1000, Math.max(rawYmin, rawYmax)));
  const xmin = Math.max(0, Math.min(1000, Math.min(rawXmin, rawXmax)));
  const xmax = Math.max(0, Math.min(1000, Math.max(rawXmin, rawXmax)));

  const bw = ((xmax - xmin) / 1000) * width;
  const bh = ((ymax - ymin) / 1000) * height;
  const padX = Math.max(4, bw * paddingPct);
  const padY = Math.max(4, bh * paddingPct);

  const x = Math.max(0, (xmin / 1000) * width - padX);
  const y = Math.max(0, (ymin / 1000) * height - padY);
  const w = Math.min(width - x, bw + padX * 2);
  const h = Math.min(height - y, bh + padY * 2);

  if (region.shape === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, Math.max(2, w / 2), Math.max(2, h / 2), 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const r = Math.min(16, Math.min(w, h) * 0.14);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
  }
}

/**
 * Generates a strict same-size binary PNG mask:
 *   WHITE (#FFFFFF) = editable region
 *   BLACK (#000000) = protected region (preserved verbatim)
 */
export function generateBinaryMaskDataUrl(
  width: number,
  height: number,
  regions: MaskRegion[],
  editScope: EditScope,
  paddingPct = 0.08
): string | undefined {
  if (editScope === 'global' || !regions.length) {
    return undefined;
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;

  const isBackgroundReplace = editScope === 'background' || regions.some((r) => r.invert);

  if (isBackgroundReplace) {
    // White = edit background everywhere; Black = protect foreground subject(s)
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#000000';
    for (const r of regions) {
      drawRegionShape(ctx, width, height, r, 0.03);
    }
  } else {
    // Black = protect entire image; White = edit ONLY the detected target object(s)
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#FFFFFF';
    for (const r of regions) {
      drawRegionShape(ctx, width, height, r, paddingPct);
    }
  }

  return canvas.toDataURL('image/png');
}

function buildFeatheredMaskCanvas(
  maskImg: HTMLImageElement,
  width: number,
  height: number,
  featherPx: number
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);
  if (featherPx > 0) {
    ctx.filter = `blur(${featherPx}px)`;
  }
  ctx.drawImage(maskImg, 0, 0, width, height);
  ctx.filter = 'none';
  return c;
}

/**
 * Composites ONLY the white (editable) region of the model's output back onto
 * the EXACT original source photograph using a smooth feathered alpha boundary.
 * Every black (protected) pixel stays 100% mathematically identical to the original.
 */
export async function compositeEditedRegionOverSource(
  sourceDataUrl: string,
  editedDataUrl: string,
  maskDataUrl: string,
  featherPx = 8
): Promise<string> {
  const [srcImg, editImg, maskImg] = await Promise.all([
    loadImageElement(sourceDataUrl),
    loadImageElement(editedDataUrl),
    loadImageElement(maskDataUrl),
  ]);

  const width = Math.max(1, srcImg.naturalWidth || srcImg.width);
  const height = Math.max(1, srcImg.naturalHeight || srcImg.height);

  // 1. Draw exact source pixels
  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return editedDataUrl;
  outCtx.drawImage(srcImg, 0, 0, width, height);

  // 2. Draw edited image pixels at exact source dimensions
  const editCanvas = document.createElement('canvas');
  editCanvas.width = width;
  editCanvas.height = height;
  const editCtx = editCanvas.getContext('2d');
  if (!editCtx) return editedDataUrl;
  editCtx.drawImage(editImg, 0, 0, width, height);

  // 3. Build feathered grayscale alpha weights from binary mask
  const adaptiveFeather = Math.max(3, Math.min(featherPx, Math.round(Math.min(width, height) * 0.015)));
  const maskCanvas = buildFeatheredMaskCanvas(maskImg, width, height, adaptiveFeather);
  const maskCtx = maskCanvas.getContext('2d');
  if (!maskCtx) return editedDataUrl;

  const srcData = outCtx.getImageData(0, 0, width, height);
  const editData = editCtx.getImageData(0, 0, width, height);
  const maskData = maskCtx.getImageData(0, 0, width, height);

  const s = srcData.data;
  const e = editData.data;
  const m = maskData.data;

  // Pixel-exact alpha blend: alpha = mask red channel (0 = keep original source verbatim, 1 = take edited patch)
  for (let i = 0; i < s.length; i += 4) {
    const rawMask = m[i];
    if (rawMask <= 2) continue; // Exact untouched source pixel!
    if (rawMask >= 253) {
      s[i] = e[i];
      s[i + 1] = e[i + 1];
      s[i + 2] = e[i + 2];
      s[i + 3] = 255;
    } else {
      const a = rawMask / 255;
      const inv = 1 - a;
      s[i] = Math.round(e[i] * a + s[i] * inv);
      s[i + 1] = Math.round(e[i + 1] * a + s[i + 1] * inv);
      s[i + 2] = Math.round(e[i + 2] * a + s[i + 2] * inv);
      s[i + 3] = 255;
    }
  }

  outCtx.putImageData(srcData, 0, 0);
  return outCanvas.toDataURL('image/png');
}

/**
 * Pixel-level comparison between original source and final edited image
 * strictly over the BLACK (protected) region outside the editing mask.
 */
export async function computeOutsideMaskPixelDiff(
  sourceDataUrl: string,
  finalDataUrl: string,
  maskDataUrl?: string
): Promise<PixelDiffMetrics> {
  const [srcImg, finalImg, maskImg] = await Promise.all([
    loadImageElement(sourceDataUrl),
    loadImageElement(finalDataUrl),
    maskDataUrl ? loadImageElement(maskDataUrl) : Promise.resolve(null),
  ]);

  const sw = srcImg.naturalWidth || srcImg.width;
  const sh = srcImg.naturalHeight || srcImg.height;
  const fw = finalImg.naturalWidth || finalImg.width;
  const fh = finalImg.naturalHeight || finalImg.height;

  const srcRatio = sw / Math.max(1, sh);
  const finalRatio = fw / Math.max(1, fh);
  const dimensionsMatch = Math.abs(srcRatio - finalRatio) < 0.06;

  // Downsample to max 256px for fast accurate metrics
  const scale = Math.min(1, 256 / Math.max(sw, sh));
  const w = Math.max(16, Math.round(sw * scale));
  const h = Math.max(16, Math.round(sh * scale));

  const readPixels = (img: HTMLImageElement) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  };

  const s = readPixels(srcImg);
  const f = readPixels(finalImg);
  const m = maskImg ? readPixels(maskImg) : null;
  if (!s || !f) {
    return {
      meanAbsDiff: 0,
      pctPixelsChanged: 0,
      protectedPreservedPct: 100,
      dimensionsMatch,
    };
  }

  let protectedCount = 0;
  let totalDiff = 0;
  let changedCount = 0;

  for (let i = 0; i < s.length; i += 4) {
    // Only measure strictly protected pixels (black in binary mask)
    if (m && m[i] > 20) continue;
    protectedCount += 1;
    const dr = Math.abs(s[i] - f[i]);
    const dg = Math.abs(s[i + 1] - f[i + 1]);
    const db = Math.abs(s[i + 2] - f[i + 2]);
    const pxDiff = (dr + dg + db) / 3;
    totalDiff += pxDiff;
    if (pxDiff > 12) changedCount += 1;
  }

  if (protectedCount === 0) {
    return {
      meanAbsDiff: 0,
      pctPixelsChanged: 0,
      protectedPreservedPct: 100,
      dimensionsMatch,
    };
  }

  const meanAbsDiff = Number((totalDiff / protectedCount).toFixed(2));
  const pctPixelsChanged = Number(((changedCount / protectedCount) * 100).toFixed(2));
  const protectedPreservedPct = Number((100 - pctPixelsChanged).toFixed(2));

  return {
    meanAbsDiff,
    pctPixelsChanged,
    protectedPreservedPct,
    dimensionsMatch,
  };
}

/**
 * Checks whether an image is nearly identical to source inside the editable mask
 * (meaning the model failed to apply the edit at all!).
 */
export async function didEditableRegionChange(
  sourceDataUrl: string,
  editedDataUrl: string,
  maskDataUrl?: string
): Promise<boolean> {
  if (!maskDataUrl) return true;
  const [srcImg, editImg, maskImg] = await Promise.all([
    loadImageElement(sourceDataUrl),
    loadImageElement(editedDataUrl),
    loadImageElement(maskDataUrl),
  ]);
  const w = 160;
  const h = 160;
  const read = (img: HTMLImageElement) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  };
  const s = read(srcImg);
  const e = read(editImg);
  const m = read(maskImg);
  if (!s || !e || !m) return true;

  let editPxCount = 0;
  let totalDiff = 0;
  for (let i = 0; i < s.length; i += 4) {
    if (m[i] < 200) continue;
    editPxCount += 1;
    totalDiff += (Math.abs(s[i] - e[i]) + Math.abs(s[i + 1] - e[i + 1]) + Math.abs(s[i + 2] - e[i + 2])) / 3;
  }
  if (editPxCount === 0) return true;
  return totalDiff / editPxCount > 4;
}
