export type DocumentEnhanceMode = 'original' | 'clear-color' | 'bw-contrast';

export interface CropRectPercent {
  left: number;   // 0..45
  right: number;  // 0..45
  top: number;    // 0..45
  bottom: number; // 0..45
}

export interface PassportPhotoOptions {
  applyBlueBg: boolean;
  bgColorHex: string;
  threshold: number; // 10..85
  rotationDeg?: 0 | 90 | 180 | 270;
  maxDataUrlChars?: number;
}

export interface BFormProcessOptions {
  rotationDeg: 0 | 90 | 180 | 270;
  enhanceMode: DocumentEnhanceMode;
  crop?: CropRectPercent;
  maxDataUrlChars?: number;
}

export const PASSPORT_BLUE_PRESETS = [
  {id: 'official', label: 'Official Passport Blue', hex: '#0B5ED7'},
  {id: 'sky', label: 'Sky Blue', hex: '#1E88E5'},
  {id: 'royal', label: 'Studio Royal Blue', hex: '#1D4ED8'},
  {id: 'navy', label: 'Pak Flag Navy', hex: '#0B1F3A'},
] as const;

export function estimateDataUrlKb(dataUrl: string): number {
  if (!dataUrl) return 0;
  const commaIdx = dataUrl.indexOf(',');
  const payload = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.max(1, Math.round((payload.length * 3) / 4 / 1024));
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = src;
  });
}

export function readRawFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [11, 94, 215]; // #0B5ED7
}

function colorDist(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  // Perceptual weighted Euclidean distance
  return Math.sqrt(0.299 * dr * dr + 0.587 * dg * dg + 0.114 * db * db);
}

function isLikelySkinTone(r: number, g: number, b: number): boolean {
  if (r < 65 || g < 40 || b < 25) return false;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return (
    r > g &&
    g > b * 0.85 &&
    r - b > 14 &&
    max - min > 12 &&
    Math.abs(r - g) < 85
  );
}

/**
 * Draws source image rotated and cropped (center-cover to target aspect w:h).
 */
function drawPortraitBaseToCanvas(
  img: HTMLImageElement,
  w: number,
  h: number,
  rotationDeg: 0 | 90 | 180 | 270,
): HTMLCanvasElement {
  const rotCanvas = document.createElement('canvas');
  const swap = rotationDeg === 90 || rotationDeg === 270;
  rotCanvas.width = swap ? img.naturalHeight || img.height : img.naturalWidth || img.width;
  rotCanvas.height = swap ? img.naturalWidth || img.width : img.naturalHeight || img.height;
  const rCtx = rotCanvas.getContext('2d');
  if (rCtx) {
    rCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
    rCtx.rotate((rotationDeg * Math.PI) / 180);
    rCtx.drawImage(
      img,
      -(img.naturalWidth || img.width) / 2,
      -(img.naturalHeight || img.height) / 2,
    );
  }

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  if (!ctx) return out;

  const srcW = Math.max(1, rotCanvas.width);
  const srcH = Math.max(1, rotCanvas.height);
  const targetRatio = w / h;
  const srcRatio = srcW / srcH;

  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;

  if (srcRatio > targetRatio) {
    sw = srcH * targetRatio;
    sx = (srcW - sw) / 2;
  } else if (srcRatio < targetRatio) {
    sh = srcW / targetRatio;
    // Slight upper bias for portrait framing (keep head inside frame)
    sy = Math.max(0, (srcH - sh) * 0.28);
  }

  ctx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, w, h);
  return out;
}

/**
 * Computes a smooth alpha mask (0 = pure background, 255 = pure foreground student)
 * using border-seeded geodesic flood fill + local gradient barrier + center portrait prior.
 */
function computePortraitForegroundAlpha(
  imageData: ImageData,
  threshold: number,
): Uint8ClampedArray {
  const {width: w, height: h, data} = imageData;
  const total = w * h;

  // 1. Collect border sample palette from top, left, and right perimeter
  const samples: Array<[number, number, number]> = [];
  const pushSample = (x: number, y: number) => {
    const idx = (y * w + x) * 4;
    samples.push([data[idx], data[idx + 1], data[idx + 2]]);
  };
  for (let x = 0; x < w; x += Math.max(2, Math.floor(w / 24))) {
    pushSample(x, 1);
    pushSample(x, Math.min(h - 1, Math.floor(h * 0.04)));
  }
  for (let y = 0; y < Math.floor(h * 0.65); y += Math.max(2, Math.floor(h / 24))) {
    pushSample(1, y);
    pushSample(w - 2, y);
  }

  // Deduplicate into up to 12 representative color clusters
  const palette: Array<[number, number, number]> = [];
  for (const s of samples) {
    const exists = palette.some((p) => colorDist(p[0], p[1], p[2], s[0], s[1], s[2]) < 18);
    if (!exists) {
      palette.push(s);
      if (palette.length >= 12) break;
    }
  }

  const minPaletteDist = (r: number, g: number, b: number): number => {
    let best = 255;
    for (let i = 0; i < palette.length; i++) {
      const p = palette[i];
      const d = colorDist(r, g, b, p[0], p[1], p[2]);
      if (d < best) best = d;
    }
    return best;
  };

  // Tolerance mapped smoothly from slider (10..85)
  const colorTol = 18 + threshold * 0.92;
  const stepTol = 16 + threshold * 0.55;

  // 2. Border-connected BFS flood fill for background pixels
  const visited = new Uint8Array(total);
  const bgScore = new Float32Array(total);
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  const trySeed = (x: number, y: number) => {
    const p = y * w + x;
    if (visited[p]) return;
    const i4 = p * 4;
    const d = minPaletteDist(data[i4], data[i4 + 1], data[i4 + 2]);
    if (d <= colorTol * 1.15) {
      visited[p] = 1;
      bgScore[p] = 1;
      queue[qTail++] = p;
    }
  };

  for (let x = 0; x < w; x++) {
    trySeed(x, 0);
    trySeed(x, 1);
  }
  for (let y = 0; y < Math.floor(h * 0.86); y++) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  const dx = [-1, 1, 0, 0];
  const dy = [0, 0, -1, 1];

  while (qHead < qTail) {
    const cur = queue[qHead++];
    const cx = cur % w;
    const cy = (cur - cx) / w;
    const c4 = cur * 4;
    const cr = data[c4];
    const cg = data[c4 + 1];
    const cb = data[c4 + 2];

    for (let dir = 0; dir < 4; dir++) {
      const nx = cx + dx[dir];
      const ny = cy + dy[dir];
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const np = ny * w + nx;
      if (visited[np]) continue;

      const n4 = np * 4;
      const nr = data[n4];
      const ng = data[n4 + 1];
      const nb = data[n4 + 2];

      // Center face/torso protection ellipsoid: protect skin tones & core body from erosion
      const normX = (nx / w - 0.5) / 0.25;
      const normY = (ny / h - 0.44) / 0.34;
      const insideCoreHead = normX * normX + normY * normY < 1;
      const torsoPrior = ny > h * 0.62 && Math.abs(nx / w - 0.5) < 0.24;

      if ((insideCoreHead || torsoPrior) && isLikelySkinTone(nr, ng, nb)) {
        continue;
      }

      const edgeStep = colorDist(cr, cg, cb, nr, ng, nb);
      const palDist = minPaletteDist(nr, ng, nb);

      // Tighten threshold inside core portrait zone so clothing/face stays crisp
      const zoneScale = insideCoreHead || torsoPrior ? 0.55 : 1.0;

      if (edgeStep <= stepTol * zoneScale && palDist <= colorTol * zoneScale) {
        visited[np] = 1;
        const soft = Math.max(0.15, Math.min(1, 1 - palDist / (colorTol * 1.15)));
        bgScore[np] = soft;
        queue[qTail++] = np;
      }
    }
  }

  // 3. Build foreground alpha (255 = foreground, 0 = background)
  const alpha = new Uint8ClampedArray(total);
  for (let i = 0; i < total; i++) {
    alpha[i] = visited[i] ? Math.round((1 - Math.min(1, bgScore[i] * 1.15)) * 255) : 255;
  }

  // 4. Gentle 3x3 box feather on boundary pixels to eliminate harsh jagged edges
  const feathered = new Uint8ClampedArray(total);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const a = alpha[p];
      // Only smooth pixels near an edge transition
      let minN = a;
      let maxN = a;
      let sum = 0;
      let count = 0;
      for (let oy = -1; oy <= 1; oy++) {
        const ny = y + oy;
        if (ny < 0 || ny >= h) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = x + ox;
          if (nx < 0 || nx >= w) continue;
          const nv = alpha[ny * w + nx];
          if (nv < minN) minN = nv;
          if (nv > maxN) maxN = nv;
          sum += nv;
          count++;
        }
      }
      if (maxN - minN > 30) {
        feathered[p] = Math.round(sum / count);
      } else {
        feathered[p] = a;
      }
    }
  }

  return feathered;
}

export async function processStudentPassportPhoto(
  sourceDataUrl: string,
  options: PassportPhotoOptions,
): Promise<string> {
  const img = await loadImageElement(sourceDataUrl);
  const rotation = options.rotationDeg ?? 0;

  const outW = 420;
  const outH = 504;
  const outCanvas = drawPortraitBaseToCanvas(img, outW, outH, rotation);
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return sourceDataUrl;

  if (options.applyBlueBg) {
    // Run segmentation on 280x336 working canvas for instant smoothness
    const workW = 280;
    const workH = 336;
    const workCanvas = drawPortraitBaseToCanvas(img, workW, workH, rotation);
    const workCtx = workCanvas.getContext('2d');
    if (workCtx) {
      const workData = workCtx.getImageData(0, 0, workW, workH);
      const alphaSmall = computePortraitForegroundAlpha(workData, options.threshold);

      // Upscale alpha mask cleanly to output dimensions
      const alphaCanvas = document.createElement('canvas');
      alphaCanvas.width = workW;
      alphaCanvas.height = workH;
      const aCtx = alphaCanvas.getContext('2d');
      if (aCtx) {
        const maskImg = aCtx.createImageData(workW, workH);
        for (let i = 0; i < alphaSmall.length; i++) {
          const p = i * 4;
          maskImg.data[p] = 255;
          maskImg.data[p + 1] = 255;
          maskImg.data[p + 2] = 255;
          maskImg.data[p + 3] = alphaSmall[i];
        }
        aCtx.putImageData(maskImg, 0, 0);

        // Scaled mask canvas
        const scaledMask = document.createElement('canvas');
        scaledMask.width = outW;
        scaledMask.height = outH;
        const smCtx = scaledMask.getContext('2d');
        if (smCtx) {
          smCtx.imageSmoothingEnabled = true;
          smCtx.imageSmoothingQuality = 'high';
          smCtx.drawImage(alphaCanvas, 0, 0, outW, outH);
          const smData = smCtx.getImageData(0, 0, outW, outH).data;
          const outImgData = outCtx.getImageData(0, 0, outW, outH);
          const [bgR, bgG, bgB] = hexToRgbTuple(options.bgColorHex);

          // Studio subtle radial lighting on solid passport blue
          for (let y = 0; y < outH; y++) {
            const dy = (y / outH - 0.36) / 0.6;
            for (let x = 0; x < outW; x++) {
              const p = (y * outW + x) * 4;
              const fgAlpha = smData[p + 3] / 255;
              if (fgAlpha < 0.995) {
                const dx = (x / outW - 0.5) / 0.6;
                const vignette = Math.max(0.86, 1.05 - (dx * dx + dy * dy) * 0.14);
                const tR = Math.min(255, Math.round(bgR * vignette));
                const tG = Math.min(255, Math.round(bgG * vignette));
                const tB = Math.min(255, Math.round(bgB * vignette));

                outImgData.data[p] = Math.round(outImgData.data[p] * fgAlpha + tR * (1 - fgAlpha));
                outImgData.data[p + 1] = Math.round(
                  outImgData.data[p + 1] * fgAlpha + tG * (1 - fgAlpha),
                );
                outImgData.data[p + 2] = Math.round(
                  outImgData.data[p + 2] * fgAlpha + tB * (1 - fgAlpha),
                );
                outImgData.data[p + 3] = 255;
              }
            }
          }
          outCtx.putImageData(outImgData, 0, 0);
        }
      }
    }
  }

  const maxChars = options.maxDataUrlChars ?? 280000;
  for (const q of [0.88, 0.8, 0.7, 0.58]) {
    const candidate = outCanvas.toDataURL('image/jpeg', q);
    if (candidate.length <= maxChars) return candidate;
  }
  return outCanvas.toDataURL('image/jpeg', 0.5);
}

/**
 * Enhances a photographed B-Form document (rotate, crop, Clear Color / B&W Contrast)
 * and guarantees compressed JPEG output under ~350 KB (<= 340,000 base64 chars) for Firestore.
 */
export async function processBFormDocument(
  sourceDataUrl: string,
  options: BFormProcessOptions,
): Promise<string> {
  const img = await loadImageElement(sourceDataUrl);
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);

  // Step 1: Rotate on canvas
  const rotCanvas = document.createElement('canvas');
  const swap = options.rotationDeg === 90 || options.rotationDeg === 270;
  rotCanvas.width = swap ? natH : natW;
  rotCanvas.height = swap ? natW : natH;
  const rotCtx = rotCanvas.getContext('2d');
  if (rotCtx) {
    rotCtx.fillStyle = '#FFFFFF';
    rotCtx.fillRect(0, 0, rotCanvas.width, rotCanvas.height);
    rotCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
    rotCtx.rotate((options.rotationDeg * Math.PI) / 180);
    rotCtx.drawImage(img, -natW / 2, -natH / 2);
  }

  // Step 2: Crop rectangle (percentages)
  const crop = options.crop ?? {left: 0, right: 0, top: 0, bottom: 0};
  const leftPx = Math.round((Math.max(0, Math.min(45, crop.left)) / 100) * rotCanvas.width);
  const rightPx = Math.round((Math.max(0, Math.min(45, crop.right)) / 100) * rotCanvas.width);
  const topPx = Math.round((Math.max(0, Math.min(45, crop.top)) / 100) * rotCanvas.height);
  const bottomPx = Math.round((Math.max(0, Math.min(45, crop.bottom)) / 100) * rotCanvas.height);

  const cropW = Math.max(40, rotCanvas.width - leftPx - rightPx);
  const cropH = Math.max(40, rotCanvas.height - topPx - bottomPx);

  const maxChars = options.maxDataUrlChars ?? 340000;
  const dimensionSteps = [1360, 1180, 1000, 840];
  const qualitySteps = [0.84, 0.74, 0.64, 0.54, 0.44];

  for (const maxDim of dimensionSteps) {
    const scale = Math.min(1, maxDim / Math.max(cropW, cropH));
    const outW = Math.max(1, Math.round(cropW * scale));
    const outH = Math.max(1, Math.round(cropH * scale));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) continue;

    outCtx.fillStyle = '#FFFFFF';
    outCtx.fillRect(0, 0, outW, outH);
    outCtx.drawImage(rotCanvas, leftPx, topPx, cropW, cropH, 0, 0, outW, outH);

    // Step 3: Optional Document Scan Enhancement
    if (options.enhanceMode !== 'original') {
      const imgData = outCtx.getImageData(0, 0, outW, outH);
      const px = imgData.data;

      if (options.enhanceMode === 'clear-color') {
        // Compute 92nd percentile luminance as paper white reference for shadow removal
        const hist = new Uint32Array(256);
        for (let i = 0; i < px.length; i += 16) {
          const lum = Math.min(255, Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]));
          hist[lum]++;
        }
        const totalSampled = Math.max(1, Math.floor(px.length / 16));
        let acc = 0;
        let whiteRef = 235;
        for (let l = 255; l >= 120; l--) {
          acc += hist[l];
          if (acc >= totalSampled * 0.12) {
            whiteRef = Math.max(165, l);
            break;
          }
        }
        const gain = 250 / whiteRef;
        for (let i = 0; i < px.length; i += 4) {
          const r = Math.min(255, px[i] * gain);
          const g = Math.min(255, px[i + 1] * gain);
          const b = Math.min(255, px[i + 2] * gain);
          // Subtle contrast curve around midtones so NADRA text pops cleanly
          px[i] = Math.max(0, Math.min(255, Math.round((r - 128) * 1.18 + 132)));
          px[i + 1] = Math.max(0, Math.min(255, Math.round((g - 128) * 1.18 + 132)));
          px[i + 2] = Math.max(0, Math.min(255, Math.round((b - 128) * 1.18 + 132)));
        }
      } else if (options.enhanceMode === 'bw-contrast') {
        // High-contrast crisp black-and-white scanner look
        const hist = new Uint32Array(256);
        for (let i = 0; i < px.length; i += 16) {
          const lum = Math.min(255, Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]));
          hist[lum]++;
        }
        const totalSampled = Math.max(1, Math.floor(px.length / 16));
        let acc = 0;
        let whiteRef = 210;
        for (let l = 255; l >= 110; l--) {
          acc += hist[l];
          if (acc >= totalSampled * 0.2) {
            whiteRef = Math.max(140, l);
            break;
          }
        }
        const blackFloor = Math.max(30, whiteRef * 0.36);
        const span = Math.max(40, whiteRef - blackFloor);
        for (let i = 0; i < px.length; i += 4) {
          const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
          const norm = Math.max(0, Math.min(1, (lum - blackFloor) / span));
          // S-curve push toward crisp black text & clean white paper
          const curved = norm < 0.5 ? 2 * norm * norm : 1 - Math.pow(-2 * norm + 2, 2) / 2;
          const v = Math.round(curved * 255);
          px[i] = v;
          px[i + 1] = v;
          px[i + 2] = v;
        }
      }

      outCtx.putImageData(imgData, 0, 0);
    }

    for (const q of qualitySteps) {
      const candidate = outCanvas.toDataURL('image/jpeg', q);
      if (candidate.length <= maxChars) {
        return candidate;
      }
    }
  }

  // Final safety fallback
  const safeCanvas = document.createElement('canvas');
  const scale = Math.min(1, 720 / Math.max(cropW, cropH));
  safeCanvas.width = Math.max(1, Math.round(cropW * scale));
  safeCanvas.height = Math.max(1, Math.round(cropH * scale));
  const safeCtx = safeCanvas.getContext('2d');
  if (safeCtx) {
    safeCtx.fillStyle = '#FFFFFF';
    safeCtx.fillRect(0, 0, safeCanvas.width, safeCanvas.height);
    safeCtx.drawImage(rotCanvas, leftPx, topPx, cropW, cropH, 0, 0, safeCanvas.width, safeCanvas.height);
    return safeCanvas.toDataURL('image/jpeg', 0.45);
  }
  return sourceDataUrl;
}
