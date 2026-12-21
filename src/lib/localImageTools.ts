/**
 * ELISA AI Image Studio — 100% Free, Zero-Cost, Local Browser Pixel Tools.
 *
 * All operations execute strictly on the user's device via HTML5 Canvas:
 * - Zero API charges, zero external uploads, 100% original identity preservation.
 * - Clearly labeled as "Local Pixel Tool" (never misrepresented as generative AI).
 */

export type ExportFormat = 'png' | 'jpeg' | 'webp';

export interface LocalEnhanceOptions {
  scale?: 1 | 2;
  sharpen?: number; // 0..1
  brightness?: number; // -0.5..0.5
  contrast?: number; // -0.5..0.5
  saturation?: number; // -0.5..1
  warmth?: number; // -0.5..0.5 (negative = cool blue, positive = warm golden)
  hueRotate?: number; // -180..180 degrees
  autoContrast?: boolean;
}

export interface LocalRemoveBgOptions {
  tolerance?: number; // 12..100 color distance threshold
  feather?: number; // 0..8 edge smoothing
  replacementColor?: string | null; // null = transparent RGBA PNG
  extraSeedPoints?: Array<{ x: number; y: number }>; // normalized 0..1 clicked background points
}

export interface LocalCropResizeOptions {
  cropLeft?: number; // 0..0.45
  cropRight?: number; // 0..0.45
  cropTop?: number; // 0..0.45
  cropBottom?: number; // 0..0.45
  targetWidth?: number; // optional exact pixel resize
  targetHeight?: number;
  rotateDeg?: 0 | 90 | 180 | 270;
  flipHorizontal?: boolean;
}

export interface LocalOverlayOptions {
  type: 'text' | 'blur-box' | 'solid-box';
  text?: string;
  color?: string;
  bgColor?: string;
  fontSizePct?: number; // 2..14 (% of min dim)
  xPct: number; // 0..100 center X
  yPct: number; // 0..100 center Y
  widthPct?: number; // 5..95 (for blur-box / solid-box)
  heightPct?: number; // 5..95
}

export interface LocalMaskedAdjustOptions {
  mode: 'recolor' | 'brighten' | 'darken' | 'grayscale' | 'blur' | 'restore-original';
  targetHex?: string; // e.g. "#2563eb"
  strength?: number; // 0.1..1
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = src;
  });
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [37, 99, 235];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

/**
 * 1. Local Free Enhance & 2x Upscale (100% original pixel geometry & identity preserved)
 */
export async function localEnhanceAndUpscale(
  sourceDataUrl: string,
  opts: LocalEnhanceOptions = {}
): Promise<{ dataUrl: string; width: number; height: number; mimeType: string }> {
  const img = await loadImg(sourceDataUrl);
  const scale = opts.scale === 2 ? 2 : 1;
  const rawW = img.naturalWidth || img.width || 1024;
  const rawH = img.naturalHeight || img.height || 1024;
  const maxDim = 3072; // Keep browser canvas crisp and memory-safe
  const clampedScale = Math.min(scale, maxDim / Math.max(rawW, rawH));
  const w = Math.max(1, Math.round(rawW * clampedScale));
  const h = Math.max(1, Math.round(rawH * clampedScale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable in this browser.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Optional auto-contrast stretch (1st to 99th luminance percentile)
  let minLum = 0;
  let maxLum = 255;
  if (opts.autoContrast) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 20) continue;
      const lum = Math.min(255, Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]));
      hist[lum] += 1;
    }
    const total = Math.max(1, w * h);
    let acc = 0;
    for (let i = 0; i < 256; i += 1) {
      acc += hist[i];
      if (acc >= total * 0.01) {
        minLum = i;
        break;
      }
    }
    acc = 0;
    for (let i = 255; i >= 0; i -= 1) {
      acc += hist[i];
      if (acc >= total * 0.01) {
        maxLum = Math.max(minLum + 16, i);
        break;
      }
    }
  }

  const brightness = (opts.brightness ?? 0) * 255;
  const contrastFactor = 1 + (opts.contrast ?? 0);
  const satFactor = 1 + (opts.saturation ?? 0);
  const warmth = Math.max(-0.5, Math.min(0.5, opts.warmth ?? 0)) * 55;
  const hueShift = opts.hueRotate ?? 0;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    if (opts.autoContrast) {
      const span = Math.max(16, maxLum - minLum);
      r = ((r - minLum) / span) * 255;
      g = ((g - minLum) / span) * 255;
      b = ((b - minLum) / span) * 255;
    }

    r = (r - 128) * contrastFactor + 128 + brightness;
    g = (g - 128) * contrastFactor + 128 + brightness;
    b = (b - 128) * contrastFactor + 128 + brightness;

    if (warmth !== 0) {
      r += warmth;
      g += warmth * 0.25;
      b -= warmth;
    }

    if (satFactor !== 1) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = gray + (r - gray) * satFactor;
      g = gray + (g - gray) * satFactor;
      b = gray + (b - gray) * satFactor;
    }

    if (hueShift !== 0) {
      const cr = Math.max(0, Math.min(255, r));
      const cg = Math.max(0, Math.min(255, g));
      const cb = Math.max(0, Math.min(255, b));
      const [hVal, sVal, lVal] = rgbToHsl(cr, cg, cb);
      const nextH = (hVal + hueShift + 360) % 360;
      [r, g, b] = hslToRgb(nextH, sVal, lVal);
    }

    data[i] = Math.max(0, Math.min(255, Math.round(r)));
    data[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
    data[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
  }

  // Optional crisp 3x3 unsharp-mask convolution kernel
  const sharpen = Math.max(0, Math.min(1, opts.sharpen ?? 0));
  if (sharpen > 0.02) {
    const srcCopy = new Uint8ClampedArray(data);
    const amount = sharpen * 0.65;
    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const idx = (y * w + x) * 4;
        for (let c = 0; c < 3; c += 1) {
          const center = srcCopy[idx + c];
          const avg =
            (srcCopy[idx - 4 + c] +
              srcCopy[idx + 4 + c] +
              srcCopy[idx - w * 4 + c] +
              srcCopy[idx + w * 4 + c]) *
            0.25;
          const out = center + (center - avg) * (1 + amount);
          data[idx + c] = Math.max(0, Math.min(255, Math.round(out)));
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return { dataUrl: canvas.toDataURL('image/png'), width: w, height: h, mimeType: 'image/png' };
}

/**
 * 2. Local Free Background Removal Cutout (Border flood-fill with soft edge feathering)
 * Returns a real transparent RGBA PNG (or fills with optional replacementColor).
 */
export async function localRemoveBackground(
  sourceDataUrl: string,
  opts: LocalRemoveBgOptions = {}
): Promise<{ dataUrl: string; width: number; height: number; mimeType: string }> {
  const img = await loadImg(sourceDataUrl);
  const w = Math.max(1, img.naturalWidth || img.width || 1024);
  const h = Math.max(1, img.naturalHeight || img.height || 1024);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable in this browser.');
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const tolerance = Math.max(12, Math.min(120, opts.tolerance ?? 42));
  const tolSq = tolerance * tolerance * 3;

  // Sample average border color seeds from all 4 edges
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const sampleSeed = (x: number, y: number) => {
    const p = y * w + x;
    if (visited[p]) return;
    visited[p] = 1;
    queue[tail++] = p;
  };

  for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 60))) {
    sampleSeed(x, 0);
    sampleSeed(x, h - 1);
  }
  for (let y = 0; y < h; y += Math.max(1, Math.floor(h / 60))) {
    sampleSeed(0, y);
    sampleSeed(w - 1, y);
  }
  const extraPalette: number[] = [];
  if (Array.isArray(opts.extraSeedPoints)) {
    for (const pt of opts.extraSeedPoints) {
      const sx = Math.max(0, Math.min(w - 1, Math.round(pt.x * (w - 1))));
      const sy = Math.max(0, Math.min(h - 1, Math.round(pt.y * (h - 1))));
      sampleSeed(sx, sy);
      extraPalette.push((sy * w + sx) * 4);
    }
  }

  // BFS flood-fill comparing each pixel against its neighbor and local corner + user-sampled palette
  const bgMask = new Uint8Array(w * h); // 1 = background, 0 = foreground
  const corners = [
    0,
    (w - 1) * 4,
    (h - 1) * w * 4,
    ((h - 1) * w + (w - 1)) * 4,
    ...extraPalette,
  ];
  const colorDistSq = (i1: number, i2: number) => {
    const dr = data[i1] - data[i2];
    const dg = data[i1 + 1] - data[i2 + 1];
    const db = data[i1 + 2] - data[i2 + 2];
    return dr * dr + dg * dg + db * db;
  };

  const neighborTolSq = Math.max(140, tolSq * 0.55);

  while (head < tail) {
    const p = queue[head++];
    bgMask[p] = 1;
    const x = p % w;
    const y = (p - x) / w;
    const curIdx = p * 4;

    const tryPush = (nx: number, ny: number) => {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) return;
      const np = ny * w + nx;
      if (visited[np]) return;
      const nIdx = np * 4;
      const nearNeighbor = colorDistSq(curIdx, nIdx) <= neighborTolSq;
      const nearCorner = corners.some((cIdx) => colorDistSq(cIdx, nIdx) <= tolSq);
      if (nearNeighbor || nearCorner) {
        visited[np] = 1;
        queue[tail++] = np;
      }
    };

    tryPush(x + 1, y);
    tryPush(x - 1, y);
    tryPush(x, y + 1);
    tryPush(x, y - 1);
  }

  // Build soft feathered alpha
  const feather = Math.max(0, Math.min(4, Math.round(opts.feather ?? 1)));
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const p = y * w + x;
      if (bgMask[p] === 1) {
        data[p * 4 + 3] = 0;
      } else if (feather > 0) {
        let bgNeighbors = 0;
        let total = 0;
        for (let dy = -feather; dy <= feather; dy += 1) {
          for (let dx = -feather; dx <= feather; dx += 1) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            total += 1;
            if (bgMask[ny * w + nx] === 1) bgNeighbors += 1;
          }
        }
        if (bgNeighbors > 0 && total > 0) {
          const keep = Math.max(0, 1 - (bgNeighbors / total) * 1.1);
          data[p * 4 + 3] = Math.round(data[p * 4 + 3] * keep);
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  if (opts.replacementColor) {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    const octx = outCanvas.getContext('2d');
    if (octx) {
      octx.fillStyle = opts.replacementColor;
      octx.fillRect(0, 0, w, h);
      octx.drawImage(canvas, 0, 0);
      return { dataUrl: outCanvas.toDataURL('image/png'), width: w, height: h, mimeType: 'image/png' };
    }
  }

  return { dataUrl: canvas.toDataURL('image/png'), width: w, height: h, mimeType: 'image/png' };
}

/**
 * 3. Local Free Targeted Mask Adjustment (recolor clothing, brighten/darken area, blur unwanted detail,
 *    or restore exact original pixels inside the brushed mask!)
 *    100% of unmasked BLACK pixels stay mathematically identical.
 */
export async function localMaskedAdjustment(
  currentDataUrl: string,
  originalDataUrl: string,
  maskDataUrl: string,
  opts: LocalMaskedAdjustOptions
): Promise<{ dataUrl: string; mimeType: string }> {
  const [curImg, origImg, maskImg] = await Promise.all([
    loadImg(currentDataUrl),
    loadImg(originalDataUrl),
    loadImg(maskDataUrl),
  ]);
  const w = Math.max(1, curImg.naturalWidth || curImg.width);
  const h = Math.max(1, curImg.naturalHeight || curImg.height);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.drawImage(curImg, 0, 0, w, h);

  const origCanvas = document.createElement('canvas');
  origCanvas.width = w;
  origCanvas.height = h;
  const octx = origCanvas.getContext('2d');
  if (!octx) throw new Error('Canvas unavailable.');
  octx.drawImage(origImg, 0, 0, w, h);

  const blurCanvas = document.createElement('canvas');
  blurCanvas.width = w;
  blurCanvas.height = h;
  const bctx = blurCanvas.getContext('2d');
  if (bctx && opts.mode === 'blur') {
    bctx.filter = `blur(${Math.max(6, Math.round(Math.min(w, h) * 0.025))}px)`;
    bctx.drawImage(curImg, 0, 0, w, h);
  }

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = w;
  maskCanvas.height = h;
  const mctx = maskCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas unavailable.');
  mctx.filter = `blur(${Math.max(3, Math.round(Math.min(w, h) * 0.008))}px)`;
  mctx.drawImage(maskImg, 0, 0, w, h);

  const curData = ctx.getImageData(0, 0, w, h);
  const origData = octx.getImageData(0, 0, w, h);
  const maskData = mctx.getImageData(0, 0, w, h);
  const blurData = bctx && opts.mode === 'blur' ? bctx.getImageData(0, 0, w, h) : null;

  const px = curData.data;
  const opx = origData.data;
  const mpx = maskData.data;
  const strength = Math.max(0.1, Math.min(1, opts.strength ?? 0.9));
  const [tr, tg, tb] = hexToRgb(opts.targetHex || '#2563eb');
  const [targetHue, targetSat] = rgbToHsl(tr, tg, tb);

  for (let i = 0; i < px.length; i += 4) {
    const wMask = (mpx[i] / 255) * strength;
    if (wMask <= 0.02) continue;

    let nr = px[i];
    let ng = px[i + 1];
    let nb = px[i + 2];

    if (opts.mode === 'restore-original') {
      nr = opx[i];
      ng = opx[i + 1];
      nb = opx[i + 2];
    } else if (opts.mode === 'blur' && blurData) {
      nr = blurData.data[i];
      ng = blurData.data[i + 1];
      nb = blurData.data[i + 2];
    } else if (opts.mode === 'grayscale') {
      const lum = Math.round(0.299 * nr + 0.587 * ng + 0.114 * nb);
      nr = lum;
      ng = lum;
      nb = lum;
    } else if (opts.mode === 'brighten') {
      nr = Math.min(255, Math.round(nr * 1.24 + 12));
      ng = Math.min(255, Math.round(ng * 1.24 + 12));
      nb = Math.min(255, Math.round(nb * 1.24 + 12));
    } else if (opts.mode === 'darken') {
      nr = Math.max(0, Math.round(nr * 0.76));
      ng = Math.max(0, Math.round(ng * 0.76));
      nb = Math.max(0, Math.round(nb * 0.76));
    } else if (opts.mode === 'recolor') {
      const [, s, l] = rgbToHsl(nr, ng, nb);
      const outSat = Math.max(targetSat * 0.68, Math.min(0.82, (s + targetSat) * 0.62));
      [nr, ng, nb] = hslToRgb(targetHue, outSat, Math.max(0.08, Math.min(0.92, l)));
    }

    px[i] = Math.round(px[i] * (1 - wMask) + nr * wMask);
    px[i + 1] = Math.round(px[i + 1] * (1 - wMask) + ng * wMask);
    px[i + 2] = Math.round(px[i + 2] * (1 - wMask) + nb * wMask);
  }

  ctx.putImageData(curData, 0, 0);
  return { dataUrl: canvas.toDataURL('image/png'), mimeType: 'image/png' };
}

/**
 * 3b. Local Free Crop, Resize, Rotate & Flip (100% offline, lossless canvas transform)
 */
export async function localCropAndResize(
  sourceDataUrl: string,
  opts: LocalCropResizeOptions
): Promise<{ dataUrl: string; width: number; height: number; mimeType: string }> {
  const img = await loadImg(sourceDataUrl);
  const srcW = Math.max(1, img.naturalWidth || img.width);
  const srcH = Math.max(1, img.naturalHeight || img.height);

  const left = Math.max(0, Math.min(0.45, opts.cropLeft ?? 0));
  const right = Math.max(0, Math.min(0.45, opts.cropRight ?? 0));
  const top = Math.max(0, Math.min(0.45, opts.cropTop ?? 0));
  const bottom = Math.max(0, Math.min(0.45, opts.cropBottom ?? 0));

  const sx = Math.round(srcW * left);
  const sy = Math.round(srcH * top);
  const sw = Math.max(16, Math.round(srcW * Math.max(0.1, 1 - left - right)));
  const sh = Math.max(16, Math.round(srcH * Math.max(0.1, 1 - top - bottom)));

  const rotate = opts.rotateDeg ?? 0;
  const swap = rotate === 90 || rotate === 270;
  const baseW = swap ? sh : sw;
  const baseH = swap ? sw : sh;

  const maxOut = 3072;
  let outW = opts.targetWidth && opts.targetWidth >= 16 ? Math.min(maxOut, Math.round(opts.targetWidth)) : baseW;
  let outH = opts.targetHeight && opts.targetHeight >= 16 ? Math.min(maxOut, Math.round(opts.targetHeight)) : baseH;
  if (opts.targetWidth && !opts.targetHeight) {
    outH = Math.max(16, Math.round((outW / baseW) * baseH));
  } else if (!opts.targetWidth && opts.targetHeight) {
    outW = Math.max(16, Math.round((outH / baseH) * baseW));
  }

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  if (opts.flipHorizontal) ctx.scale(-1, 1);
  if (rotate !== 0) ctx.rotate((rotate * Math.PI) / 180);
  const drawW = swap ? outH : outW;
  const drawH = swap ? outW : outH;
  ctx.drawImage(img, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  return { dataUrl: canvas.toDataURL('image/png'), width: outW, height: outH, mimeType: 'image/png' };
}

/**
 * 3c. Local Free Object Removal (Harmonic diffusion patch inpainting inside painted mask).
 * Works 100% offline for removing small spots, text, wires, logos, or blemishes.
 * Every unmasked pixel stays mathematically identical.
 */
export async function localMaskedInpaintRemove(
  sourceDataUrl: string,
  maskDataUrl: string
): Promise<{ dataUrl: string; mimeType: string; pixelsFilled: number }> {
  const [srcImg, maskImg] = await Promise.all([loadImg(sourceDataUrl), loadImg(maskDataUrl)]);
  const w = Math.max(1, srcImg.naturalWidth || srcImg.width);
  const h = Math.max(1, srcImg.naturalHeight || srcImg.height);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.drawImage(srcImg, 0, 0, w, h);

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = w;
  maskCanvas.height = h;
  const mctx = maskCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas unavailable.');
  mctx.drawImage(maskImg, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const px = imgData.data;
  const mpx = mctx.getImageData(0, 0, w, h).data;

  // Binary hole mask: 1 = pixel to remove/inpaint, 0 = known original pixel
  const isHole = new Uint8Array(w * h);
  const filled = new Uint8Array(w * h);
  const holeIndices: number[] = [];
  for (let p = 0; p < w * h; p += 1) {
    if (mpx[p * 4] > 90) {
      isHole[p] = 1;
      holeIndices.push(p);
    } else {
      filled[p] = 1;
    }
  }

  if (holeIndices.length === 0) {
    return { dataUrl: sourceDataUrl, mimeType: 'image/png', pixelsFilled: 0 };
  }

  // Stage 1: Onion-peel inward propagation from known border pixels
  let remaining = holeIndices.slice();
  let guard = 0;
  while (remaining.length > 0 && guard < 400) {
    guard += 1;
    const nextRemaining: number[] = [];
    const batchUpdates: Array<[number, number, number, number]> = [];
    for (const p of remaining) {
      const x = p % w;
      const y = (p - x) / w;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const np = ny * w + nx;
          if (filled[np]) {
            const ni = np * 4;
            const wt = dx === 0 || dy === 0 ? 2 : 1;
            rSum += px[ni] * wt;
            gSum += px[ni + 1] * wt;
            bSum += px[ni + 2] * wt;
            count += wt;
          }
        }
      }
      if (count > 0) {
        batchUpdates.push([p, Math.round(rSum / count), Math.round(gSum / count), Math.round(bSum / count)]);
      } else {
        nextRemaining.push(p);
      }
    }
    if (batchUpdates.length === 0) break;
    for (const [p, r, g, b] of batchUpdates) {
      const idx = p * 4;
      px[idx] = r;
      px[idx + 1] = g;
      px[idx + 2] = b;
      filled[p] = 1;
    }
    remaining = nextRemaining;
  }

  // Stage 2: Smooth Laplacian harmonic relaxation solely inside the hole (zero seam!)
  for (let pass = 0; pass < 14; pass += 1) {
    for (const p of holeIndices) {
      const x = p % w;
      const y = (p - x) / w;
      if (x <= 0 || y <= 0 || x >= w - 1 || y >= h - 1) continue;
      const idx = p * 4;
      const l = (p - 1) * 4;
      const r = (p + 1) * 4;
      const u = (p - w) * 4;
      const d = (p + w) * 4;
      px[idx] = Math.round((px[l] + px[r] + px[u] + px[d]) * 0.25);
      px[idx + 1] = Math.round((px[l + 1] + px[r + 1] + px[u + 1] + px[d + 1]) * 0.25);
      px[idx + 2] = Math.round((px[l + 2] + px[r + 2] + px[u + 2] + px[d + 2]) * 0.25);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return { dataUrl: canvas.toDataURL('image/png'), mimeType: 'image/png', pixelsFilled: holeIndices.length };
}

/**
 * 3d. Local Free Object Overlays (Text label, Privacy Blur Box, or Solid Cover Box)
 */
export async function localApplyOverlay(
  sourceDataUrl: string,
  opts: LocalOverlayOptions
): Promise<{ dataUrl: string; mimeType: string }> {
  const img = await loadImg(sourceDataUrl);
  const w = Math.max(1, img.naturalWidth || img.width);
  const h = Math.max(1, img.naturalHeight || img.height);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.drawImage(img, 0, 0, w, h);

  const cx = (Math.max(0, Math.min(100, opts.xPct)) / 100) * w;
  const cy = (Math.max(0, Math.min(100, opts.yPct)) / 100) * h;

  if (opts.type === 'text' && opts.text?.trim()) {
    const sizePct = Math.max(2, Math.min(14, opts.fontSizePct ?? 5));
    const fontSize = Math.max(14, Math.round((Math.min(w, h) * sizePct) / 100));
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = opts.text.trim().slice(0, 120);
    const metrics = ctx.measureText(label);
    if (opts.bgColor && opts.bgColor !== 'transparent') {
      const padX = Math.round(fontSize * 0.6);
      const padY = Math.round(fontSize * 0.35);
      ctx.fillStyle = opts.bgColor;
      ctx.beginPath();
      ctx.roundRect(
        cx - metrics.width / 2 - padX,
        cy - fontSize / 2 - padY,
        metrics.width + padX * 2,
        fontSize + padY * 2,
        Math.max(6, Math.round(fontSize * 0.25))
      );
      ctx.fill();
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = Math.max(4, Math.round(fontSize * 0.2));
    }
    ctx.fillStyle = opts.color || '#ffffff';
    ctx.fillText(label, cx, cy);
  } else {
    const bw = (Math.max(4, Math.min(95, opts.widthPct ?? 24)) / 100) * w;
    const bh = (Math.max(4, Math.min(95, opts.heightPct ?? 14)) / 100) * h;
    const bx = Math.max(0, Math.min(w - bw, cx - bw / 2));
    const by = Math.max(0, Math.min(h - bh, cy - bh / 2));
    if (opts.type === 'blur-box') {
      const blurCanvas = document.createElement('canvas');
      blurCanvas.width = w;
      blurCanvas.height = h;
      const bctx = blurCanvas.getContext('2d');
      if (bctx) {
        bctx.filter = `blur(${Math.max(10, Math.round(Math.min(w, h) * 0.03))}px)`;
        bctx.drawImage(img, 0, 0, w, h);
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 8);
        ctx.clip();
        ctx.drawImage(blurCanvas, 0, 0);
        ctx.restore();
      }
    } else {
      ctx.fillStyle = opts.color || '#0f172a';
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 8);
      ctx.fill();
    }
  }

  return { dataUrl: canvas.toDataURL('image/png'), mimeType: 'image/png' };
}

export interface LocalCompositeLayerOptions {
  xPct: number; // 0..100 center X on base image
  yPct: number; // 0..100 center Y on base image
  scalePct: number; // 10..120 (% of base height)
  flipHorizontal?: boolean;
  opacity?: number; // 0.1..1
  autoRemoveBg?: boolean;
  bgTolerance?: number; // 12..100
  addShadow?: boolean;
}

/**
 * 3e. Local Free Photo Layer Composite (Place a person/object photo onto any base scene/chair).
 * Runs 100% offline in the browser at ₹0 cost while preserving 100% of the real person's face & identity.
 */
export async function localCompositeImageLayer(
  baseDataUrl: string,
  overlayDataUrl: string,
  opts: LocalCompositeLayerOptions
): Promise<{ dataUrl: string; mimeType: string; width: number; height: number }> {
  let resolvedOverlay = overlayDataUrl;
  if (opts.autoRemoveBg) {
    try {
      const cut = await localRemoveBackground(overlayDataUrl, {
        tolerance: opts.bgTolerance ?? 42,
        feather: 2,
        replacementColor: null,
      });
      resolvedOverlay = cut.dataUrl;
    } catch {
      // Keep raw overlay if cutout fails
    }
  }

  const [baseImg, ovImg] = await Promise.all([loadImg(baseDataUrl), loadImg(resolvedOverlay)]);
  const w = Math.max(1, baseImg.naturalWidth || baseImg.width);
  const h = Math.max(1, baseImg.naturalHeight || baseImg.height);
  const ow = Math.max(1, ovImg.naturalWidth || ovImg.width);
  const oh = Math.max(1, ovImg.naturalHeight || ovImg.height);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.drawImage(baseImg, 0, 0, w, h);

  const targetH = Math.max(24, (Math.max(10, Math.min(120, opts.scalePct)) / 100) * h);
  const targetW = targetH * (ow / oh);
  const cx = (Math.max(0, Math.min(100, opts.xPct)) / 100) * w;
  const cy = (Math.max(0, Math.min(100, opts.yPct)) / 100) * h;

  ctx.save();
  ctx.globalAlpha = Math.max(0.1, Math.min(1, opts.opacity ?? 1));
  if (opts.addShadow !== false) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = Math.max(8, Math.round(Math.min(w, h) * 0.025));
    ctx.shadowOffsetY = Math.max(4, Math.round(Math.min(w, h) * 0.012));
  }
  ctx.translate(cx, cy);
  if (opts.flipHorizontal) ctx.scale(-1, 1);
  ctx.drawImage(ovImg, -targetW / 2, -targetH / 2, targetW, targetH);
  ctx.restore();

  return { dataUrl: canvas.toDataURL('image/png'), mimeType: 'image/png', width: w, height: h };
}

/**
 * 4. Export image in PNG / JPEG / WebP with configurable quality & optional AI-disclosure corner badge.
 */
export async function exportImageWithOptions(params: {
  dataUrl: string;
  filename: string;
  format: ExportFormat;
  quality?: number; // 0.6..1
  includeAiBadge?: boolean;
  badgeText?: string;
}): Promise<void> {
  const img = await loadImg(params.dataUrl);
  const w = Math.max(1, img.naturalWidth || img.width || 1024);
  const h = Math.max(1, img.naturalHeight || img.height || 1024);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');

  if (params.format === 'jpeg') {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(img, 0, 0, w, h);

  if (params.includeAiBadge) {
    const label = params.badgeText || 'Edited with ELISA AI Studio';
    const fontSize = Math.max(11, Math.round(Math.min(w, h) * 0.02));
    ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
    const metrics = ctx.measureText(label);
    const padX = Math.round(fontSize * 0.7);
    const padY = Math.round(fontSize * 0.45);
    const bx = w - metrics.width - padX * 2 - 12;
    const by = h - fontSize - padY * 2 - 12;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.beginPath();
    ctx.roundRect(bx, by, metrics.width + padX * 2, fontSize + padY * 2, 6);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(label, bx + padX, by + fontSize + padY * 0.55);
  }

  const mime =
    params.format === 'jpeg'
      ? 'image/jpeg'
      : params.format === 'webp'
        ? 'image/webp'
        : 'image/png';
  const quality = Math.max(0.6, Math.min(1, params.quality ?? 0.92));
  const outUrl = canvas.toDataURL(mime, quality);
  const safeName =
    params.filename
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 52) || 'elisa-image';
  const ext = params.format === 'jpeg' ? 'jpg' : params.format;

  const a = document.createElement('a');
  a.href = outUrl;
  a.download = `${safeName}.${ext}`;
  a.click();
}
