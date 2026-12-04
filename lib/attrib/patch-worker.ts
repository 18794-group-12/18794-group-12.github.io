/// <reference lib="webworker" />
/* Two questions about one image, both answered in the browser.

   WHERE IS THE EVIDENCE ("patches" job)
   Table 3 of the report shows a single 64-pixel crop still names the generator
   37% of the time, and a 32-pixel crop 22%, against 10% chance. So a small
   patch carries real source evidence. This job cuts the image into a grid of
   genuine 224 crops and runs each one on its own, reporting what that patch
   alone concluded.

   WHAT GAVE IT AWAY ("occlude" job)
   ONNX Runtime in the browser runs forward passes only, so gradient saliency
   is not available. Occlusion is, and it is causal rather than correlational:
   damage one region of the model's actual input, measure how far the correct
   class probability falls, and paint the fall. Two probes separate the two
   mechanisms the project is about.
     blur  destroys fine texture and leaves the subject legible  -> fingerprint
     flat  replaces the region with the crop's mean colour       -> everything
   Occlusion happens inside the 224 centre crop, not the full 1024 image,
   because the centre crop is what the network actually sees; damaging a corner
   of the original would change nothing and the map would be a lie.

   Separate from lib/attrib/worker.ts on purpose: that file drives the
   seven-stage demo and is not mine to change. The model cache name below is
   deliberately the same, so a visitor who already ran the main demo pays no
   second download. */

import * as ort from 'onnxruntime-web/wasm';
import { centerCrop, crop, fft, prepare, toTensor, type RGB } from './preprocess';

declare const self: DedicatedWorkerGlobalScope;

ort.env.wasm.wasmPaths = '/ort/';
ort.env.wasm.numThreads = 1; // GitHub Pages cannot send the headers that threads need

const CACHE = 'attrib-models-v1'; // shared with lib/attrib/worker.ts
const SIZE = 224; // every model here is a native 224-crop model
export const PATCH_MODELS = ['alpha_0.00', 'alpha_1.00'] as const;
export type PatchModel = (typeof PATCH_MODELS)[number];
export type Probe = 'blur' | 'flat';
export type Band = { index: number; lo: number; hi: number };

type Spec = { file: string; bytes: number };
let manifest: Record<string, Spec> | null = null;
const sessions = new Map<string, Promise<ort.InferenceSession>>();

export type Box = { left: number; top: number; size: number };
export type PatchMsg =
  | { type: 'loading'; job: number; loaded: number; total: number }
  | { type: 'layout'; job: number; side: number; grid: number; boxes: Box[] }
  | { type: 'base'; job: number; probs: Record<PatchModel, number[]> }
  | { type: 'tile'; job: number; index: number; probs: Record<PatchModel, number[]> }
  | {
      type: 'occlusion';
      job: number;
      grid: number;
      targets: Record<PatchModel, { cls: number; p: number }>;
      crop: { w: number; h: number; data: Uint8Array };
    }
  | { type: 'cell'; job: number; index: number; drop: Record<PatchModel, number> }
  | { type: 'bands'; job: number; count: number; truth: number | null }
  | {
      type: 'band';
      job: number;
      index: number;
      lo: number;
      hi: number;
      image: { w: number; h: number; data: Uint8Array };
      says: Record<PatchModel, { cls: number; p: number }>;
    }
  | {
      type: 'foldcell';
      job: number;
      period: number;
      z: number;
      values: number[];
      rowMeans: number[];
      colMeans: number[];
      profile: { period: number; z: number }[];
      shared: number[] | null;
      deviation: number[] | null;
      devRowMeans: number[] | null;
      devColMeans: number[] | null;
    }
  | { type: 'done'; job: number; ms: number }
  | { type: 'error'; job: number; message: string };

const post = (m: PatchMsg, transfer?: Transferable[]) =>
  transfer ? self.postMessage(m, transfer) : self.postMessage(m);

async function getManifest() {
  manifest ??= await (await fetch('/web/models/models.json', { cache: 'no-cache' })).json();
  return manifest!;
}

/** Fetch a model, preferring the Cache API, reporting bytes as they arrive. */
async function fetchModel(file: string, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  const url = `/web/models/${file}`;
  const cache = 'caches' in self ? await caches.open(CACHE) : null;
  const hit = cache ? await cache.match(url) : undefined;
  if (hit) {
    const buf = await hit.arrayBuffer();
    onBytes(buf.byteLength);
    return buf;
  }
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`could not download ${file} (${res.status})`);
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.byteLength;
    onBytes(value.byteLength);
  }
  const buf = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    buf.set(p, at);
    at += p.byteLength;
  }
  if (cache)
    await cache.put(url, new Response(buf.slice().buffer, { headers: { 'content-type': 'application/octet-stream' } }));
  return buf.buffer;
}

async function ensure(job: number) {
  const m = await getManifest();
  const missing = PATCH_MODELS.filter((k) => !sessions.has(k));
  if (missing.length) {
    const total = missing.reduce((s, k) => s + (m[k]?.bytes ?? 0), 0);
    let loaded = 0;
    for (const k of missing)
      sessions.set(
        k,
        fetchModel(m[k].file, (n) => {
          loaded += n;
          post({ type: 'loading', job, loaded, total });
        }).then((buf) => ort.InferenceSession.create(buf, { executionProviders: ['wasm'] })),
      );
  }
  await Promise.all(PATCH_MODELS.map((k) => sessions.get(k)!));
}

function softmax(logits: Float32Array): number[] {
  const mx = Math.max(...logits);
  const e = Array.from(logits, (v) => Math.exp(v - mx));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / s);
}

async function classify(key: PatchModel, patch: RGB): Promise<number[]> {
  const session = await sessions.get(key)!;
  const out = await session.run({ x: new ort.Tensor('float32', toTensor(patch), [1, 3, SIZE, SIZE]) });
  return softmax(out.logits.data as Float32Array);
}

// ------------------------------------------------------------------ probes

/** Three box passes approximate a Gaussian; width 2r+1 with r = sigma gives a close enough sigma. */
function boxBlur(src: RGB, radius: number): RGB {
  const { w, h } = src;
  let cur = new Uint8Array(src.data);
  const tmp = new Uint8Array(cur.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) // horizontal
      for (let x = 0; x < w; x++)
        for (let c = 0; c < 3; c++) {
          let sum = 0;
          let n = 0;
          for (let d = -radius; d <= radius; d++) {
            const xx = x + d;
            if (xx < 0 || xx >= w) continue;
            sum += cur[(y * w + xx) * 3 + c];
            n++;
          }
          tmp[(y * w + x) * 3 + c] = sum / n;
        }
    for (let x = 0; x < w; x++) // vertical
      for (let y = 0; y < h; y++)
        for (let c = 0; c < 3; c++) {
          let sum = 0;
          let n = 0;
          for (let d = -radius; d <= radius; d++) {
            const yy = y + d;
            if (yy < 0 || yy >= h) continue;
            sum += tmp[(yy * w + x) * 3 + c];
            n++;
          }
          cur[(y * w + x) * 3 + c] = sum / n;
        }
  }
  return { w, h, data: cur };
}

/** Every pixel set to the image's mean colour. */
function flatFill(src: RGB): RGB {
  const mean = [0, 0, 0];
  const n = src.w * src.h;
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) mean[c] += src.data[i * 3 + c];
  const out = new Uint8Array(src.data.length);
  for (let c = 0; c < 3; c++) mean[c] = Math.round(mean[c] / n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = mean[c];
  return { w: src.w, h: src.h, data: out };
}

/** Blend `alt` over `base` inside a rect, ramping in over `feather` px.

    The ramp matters more than it looks. A hard rectangle edge is itself a
    high-frequency event, and these models read high frequencies, so an
    unfeathered mask measures the edge you introduced as much as the content
    you removed. */
function composite(base: RGB, alt: RGB, x0: number, y0: number, cw: number, ch: number, feather: number): RGB {
  const out = new Uint8Array(base.data);
  for (let y = y0; y < y0 + ch; y++) {
    if (y < 0 || y >= base.h) continue;
    for (let x = x0; x < x0 + cw; x++) {
      if (x < 0 || x >= base.w) continue;
      const edge = Math.min(x - x0, x0 + cw - 1 - x, y - y0, y0 + ch - 1 - y);
      const a = feather > 0 ? Math.min(1, (edge + 0.5) / feather) : 1;
      const i = (y * base.w + x) * 3;
      for (let c = 0; c < 3; c++) out[i + c] = base.data[i + c] * (1 - a) + alt.data[i + c] * a;
    }
  }
  return { w: base.w, h: base.h, data: out };
}

// ------------------------------------------------------- frequency bands

/** In-place 2D transform of one n x n plane, rows then columns. */
function fft2(re: Float64Array, im: Float64Array, n: number, inverse: boolean) {
  const lr = new Float64Array(n);
  const li = new Float64Array(n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      lr[x] = re[y * n + x];
      li[x] = im[y * n + x];
    }
    fft(lr, li, inverse);
    for (let x = 0; x < n; x++) {
      re[y * n + x] = lr[x];
      im[y * n + x] = li[x];
    }
  }
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      lr[y] = re[y * n + x];
      li[y] = im[y * n + x];
    }
    fft(lr, li, inverse);
    for (let y = 0; y < n; y++) {
      re[y * n + x] = lr[y];
      im[y * n + x] = li[y];
    }
  }
}

/** Radius of bin (ky, kx) as a fraction of Nyquist, with wrap-around. */
function freqRadius(ky: number, kx: number, n: number) {
  const fy = (ky > n / 2 ? ky - n : ky) / (n / 2);
  const fx = (kx > n / 2 ? kx - n : kx) / (n / 2);
  return Math.hypot(fy, fx);
}

/** Keep only one radial shell of the spectrum, then normalise contrast.

    The rescaling matters. A band near Nyquist holds a thousandth of the
    energy of the lowest band, so without it every high band would render as
    flat grey and reach the network as flat grey too. Fixing the standard
    deviation puts all bands on the same footing: the question becomes what
    the pattern looks like, not how loud it is. */
function bandOnly(src: RGB, lo: number, hi: number, targetStd = 0.12): RGB {
  const n = src.w;
  const out = new Uint8Array(src.data.length);
  const re = new Float64Array(n * n);
  const im = new Float64Array(n * n);

  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n * n; i++) {
      re[i] = src.data[i * 3 + c] / 255;
      im[i] = 0;
    }
    fft2(re, im, n, false);
    for (let ky = 0; ky < n; ky++)
      for (let kx = 0; kx < n; kx++) {
        const r = freqRadius(ky, kx, n);
        if (r <= lo || r > hi) {
          re[ky * n + kx] = 0;
          im[ky * n + kx] = 0;
        }
      }
    fft2(re, im, n, true);

    let sum = 0;
    let sq = 0;
    const inv = 1 / (n * n);
    for (let i = 0; i < n * n; i++) {
      const v = re[i] * inv;
      re[i] = v;
      sum += v;
      sq += v * v;
    }
    const mean = sum / (n * n);
    const std = Math.sqrt(Math.max(sq / (n * n) - mean * mean, 1e-20));
    const gain = targetStd / std;
    for (let i = 0; i < n * n; i++) {
      const v = (re[i] - mean) * gain + 0.5;
      out[i * 3 + c] = Math.max(0, Math.min(255, Math.round(v * 255)));
    }
  }
  return { w: n, h: n, data: out };
}

// ------------------------------------------------- the repeating cell

/** Luma, high-pass above `cutoff` of Nyquist, at the image's own resolution. */
function highResidual(src: RGB, cutoff: number): Float64Array {
  const n = src.w;
  const re = new Float64Array(n * n);
  const im = new Float64Array(n * n);
  for (let i = 0; i < n * n; i++)
    re[i] = (0.299 * src.data[i * 3] + 0.587 * src.data[i * 3 + 1] + 0.114 * src.data[i * 3 + 2]) / 255;

  fft2(re, im, n, false);
  for (let ky = 0; ky < n; ky++)
    for (let kx = 0; kx < n; kx++)
      if (freqRadius(ky, kx, n) < cutoff) {
        re[ky * n + kx] = 0;
        im[ky * n + kx] = 0;
      }
  fft2(re, im, n, true);

  const inv = 1 / (n * n);
  for (let i = 0; i < n * n; i++) re[i] *= inv;
  return re;
}

/** Average every pixel sharing a position modulo `p`.

    A decoder that upsamples by a fixed factor does the same thing at the same
    offset everywhere, so this averages scene content away (a 1024 image gives
    16,384 samples per cell at p=8) and leaves the grid-locked part. */
function foldCell(r: Float64Array, n: number, p: number): Float64Array {
  const cell = new Float64Array(p * p);
  const counts = new Float64Array(p * p);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const k = (y % p) * p + (x % p);
      cell[k] += r[y * n + x];
      counts[k] += 1;
    }
  for (let k = 0; k < cell.length; k++) cell[k] /= Math.max(counts[k], 1);
  return cell;
}

function spread(v: Float64Array | number[]) {
  let s = 0;
  let q = 0;
  for (const x of v) {
    s += x;
    q += x * x;
  }
  const m = s / v.length;
  return Math.sqrt(Math.max(q / v.length - m * m, 0));
}

/** How far the real fold sits above folds of the same data with the grid lock
    broken. Rolling each row by a random amount leaves the spatial correlation
    structure alone and destroys only the alignment, which is the thing under
    test. */
function foldZ(r: Float64Array, n: number, p: number, trials = 8): number {
  const rolled = new Float64Array(n * n);
  const nulls: number[] = [];
  let seed = 12345;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let t = 0; t < trials; t++) {
    for (let y = 0; y < n; y++) {
      const shift = Math.floor(rand() * n);
      for (let x = 0; x < n; x++) rolled[y * n + x] = r[y * n + ((x + shift) % n)];
    }
    nulls.push(spread(foldCell(rolled, n, p)));
  }
  const mu = nulls.reduce((a, b) => a + b, 0) / nulls.length;
  const sd = spread(nulls) || 1e-12;
  return (spread(foldCell(r, n, p)) - mu) / sd;
}

/** The 8x8 cell that every generator in the training set leaves.

    Measured offline over the whole dataset by whypixels/foldtest.py and
    shipped as a small file. It matters because the grid itself is almost the
    same for all of them: nine of the ten decode from a latent through a VAE
    that upsamples by 8, so they share the seam. Subtracting it is what turns
    "here is a grid" into "here is how THIS model bends the grid", and only
    the second is a fingerprint. Measured: cells of different generators
    correlate at +0.27 before the subtraction, and two images from one
    generator at +0.33, barely more. */
let sharedCell: Promise<number[] | null> | null = null;
function getSharedCell() {
  sharedCell ??= fetch('/web/demo/shared_cell.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => (j && Array.isArray(j.values) && j.values.length === 64 ? (j.values as number[]) : null))
    .catch(() => null);
  return sharedCell;
}

async function runFold(job: number, raw: RGB, cutoff: number) {
  const started = performance.now();
  const { img } = prepare(raw);

  // Largest power-of-two square. The crop origin is a multiple of 16, which is
  // a multiple of every period tested, so cropping cannot shift the phase.
  const side = Math.min(img.w, img.h);
  let n = 1;
  while (n * 2 <= side) n *= 2;
  const ox = Math.floor((img.w - n) / 32) * 16;
  const oy = Math.floor((img.h - n) / 32) * 16;
  const square = crop(img, ox, oy, n, n);

  const r = highResidual(square, cutoff);

  // The period belongs to the generator's decoder, not to whoever is looking,
  // so measure it rather than offering it as a setting. Each period gets its
  // own scrambled null, which makes the scores comparable across periods.
  const profile: { period: number; z: number }[] = [];
  for (let p = 2; p <= 16; p++) profile.push({ period: p, z: foldZ(r, n, p) });

  // A pattern of period 8 also scores well at 16, because 16 is a multiple of
  // it, and weakly at 4, where it partly cancels. The fundamental is therefore
  // the SMALLEST period that still scores close to the best one.
  const top = Math.max(...profile.map((e) => e.z));
  const period = (profile.find((e) => e.z >= 0.8 * top) ?? profile[0]).period;

  const cell = foldCell(r, n, period);
  const z = top > 0 ? profile.find((e) => e.period === period)!.z : 0;

  const mean = Array.from(cell).reduce((a, b) => a + b, 0) / cell.length;
  const sd = spread(cell) || 1e-12;
  const values = Array.from(cell, (v) => (v - mean) / sd);

  const rowMeans: number[] = [];
  const colMeans: number[] = [];
  for (let i = 0; i < period; i++) {
    let rs = 0;
    let cs = 0;
    for (let k = 0; k < period; k++) {
      rs += values[i * period + k];
      cs += values[k * period + i];
    }
    rowMeans.push(rs / period);
    colMeans.push(cs / period);
  }

  // The bend: this image's cell minus the one every generator shares.
  const shared = period === 8 ? await getSharedCell() : null;
  let deviation: number[] | null = null;
  let devRowMeans: number[] | null = null;
  let devColMeans: number[] | null = null;
  if (shared) {
    const diff = values.map((v, i) => v - shared[i]);
    const dm = diff.reduce((a, b) => a + b, 0) / diff.length;
    const dsd = spread(diff) || 1e-12;
    deviation = diff.map((v) => (v - dm) / dsd);
    devRowMeans = [];
    devColMeans = [];
    for (let i = 0; i < period; i++) {
      let rs = 0;
      let cs = 0;
      for (let k = 0; k < period; k++) {
        rs += deviation[i * period + k];
        cs += deviation[k * period + i];
      }
      devRowMeans.push(rs / period);
      devColMeans.push(cs / period);
    }
  }

  post({
    type: 'foldcell',
    job,
    period,
    z,
    values,
    rowMeans,
    colMeans,
    profile,
    shared,
    deviation,
    devRowMeans,
    devColMeans,
  });
  post({ type: 'done', job, ms: Math.round(performance.now() - started) });
}

// ------------------------------------------------------------------- jobs

/** Grid of exact 224 boxes spanning the square, evenly spread (they overlap when the image is small). */
function layout(side: number, grid: number): Box[] {
  const span = Math.max(0, side - SIZE);
  const step = grid > 1 ? span / (grid - 1) : 0;
  const boxes: Box[] = [];
  for (let row = 0; row < grid; row++)
    for (let col = 0; col < grid; col++)
      boxes.push({ left: Math.round(col * step), top: Math.round(row * step), size: SIZE });
  return boxes;
}

async function runPatches(job: number, raw: RGB, grid: number) {
  const started = performance.now();
  const { img } = prepare(raw);
  const side = Math.min(img.w, img.h);
  const square = centerCrop(img, side);

  await ensure(job);

  const base = {} as Record<PatchModel, number[]>;
  for (const key of PATCH_MODELS) base[key] = await classify(key, centerCrop(square, SIZE));
  post({ type: 'base', job, probs: base });

  const fit = side < SIZE ? 1 : Math.max(1, Math.min(grid, Math.floor(side / 64)));
  const boxes = layout(side, fit);
  post({ type: 'layout', job, side, grid: fit, boxes });

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const patch = crop(square, b.left, b.top, b.size, b.size);
    const probs = {} as Record<PatchModel, number[]>;
    for (const key of PATCH_MODELS) probs[key] = await classify(key, patch);
    post({ type: 'tile', job, index: i, probs });
  }

  post({ type: 'done', job, ms: Math.round(performance.now() - started) });
}

async function runOcclusion(job: number, raw: RGB, grid: number, probe: Probe, truth: number | null) {
  const started = performance.now();
  const { img } = prepare(raw);
  const side = Math.min(img.w, img.h);
  const input = centerCrop(centerCrop(img, side), SIZE); // exactly what the network sees

  await ensure(job);

  const clean = {} as Record<PatchModel, number[]>;
  for (const key of PATCH_MODELS) clean[key] = await classify(key, input);

  // Each panel explains ITS OWN answer. Tracking the true class instead looks
  // tempting but goes flat whenever a model is confidently wrong: there is no
  // probability left to knock down, so every region reads as unimportant.
  const targets = {} as Record<PatchModel, { cls: number; p: number }>;
  for (const key of PATCH_MODELS) {
    const cls = clean[key].indexOf(Math.max(...clean[key]));
    targets[key] = { cls, p: clean[key][cls] };
  }
  void truth; // kept for the caller's labelling, not used to pick the target
  post({ type: 'occlusion', job, grid, targets, crop: { w: input.w, h: input.h, data: new Uint8Array(input.data) } });

  // One blur and one fill for the whole crop, then composite per cell: the
  // expensive filtering happens once rather than once per cell.
  const alt = probe === 'blur' ? boxBlur(input, 4) : flatFill(input);
  const cell = SIZE / grid;

  for (let i = 0; i < grid * grid; i++) {
    const cx = (i % grid) * cell;
    const cy = Math.floor(i / grid) * cell;
    const damaged = composite(input, alt, Math.round(cx), Math.round(cy), Math.round(cell), Math.round(cell), 4);
    const drop = {} as Record<PatchModel, number>;
    for (const key of PATCH_MODELS) {
      const probs = await classify(key, damaged);
      drop[key] = targets[key].p - probs[targets[key].cls];
    }
    post({ type: 'cell', job, index: i, drop });
  }

  post({ type: 'done', job, ms: Math.round(performance.now() - started) });
}

async function runBands(job: number, raw: RGB, count: number, truth: number | null) {
  const started = performance.now();
  const { img } = prepare(raw);
  const input = centerCrop(centerCrop(img, Math.min(img.w, img.h)), SIZE);

  await ensure(job);
  post({ type: 'bands', job, count, truth });

  for (let i = 0; i < count; i++) {
    const lo = i / count;
    const hi = (i + 1) / count;
    const band = bandOnly(input, lo, hi);
    const says = {} as Record<PatchModel, { cls: number; p: number }>;
    for (const key of PATCH_MODELS) {
      const p = await classify(key, band);
      const cls = p.indexOf(Math.max(...p));
      says[key] = { cls, p: p[cls] };
    }
    post({
      type: 'band',
      job,
      index: i,
      lo,
      hi,
      image: { w: band.w, h: band.h, data: new Uint8Array(band.data) },
      says,
    });
  }

  post({ type: 'done', job, ms: Math.round(performance.now() - started) });
}

self.onmessage = async (e: MessageEvent) => {
  const d = e.data;
  try {
    const raw: RGB = { w: d.w, h: d.h, data: new Uint8Array(d.data) };
    if (d.type === 'run') await runPatches(d.job, raw, d.grid ?? 4);
    else if (d.type === 'occlude')
      await runOcclusion(d.job, raw, d.grid ?? 6, d.probe ?? 'blur', d.truth ?? null);
    else if (d.type === 'bands') await runBands(d.job, raw, d.count ?? 10, d.truth ?? null);
    else if (d.type === 'fold') await runFold(d.job, raw, d.cutoff ?? 0.5);
  } catch (err) {
    post({ type: 'error', job: d.job ?? -1, message: err instanceof Error ? err.message : String(err) });
  }
};
