/* Image preparation for the in-browser demo, ported from the Python code the models were tested with,
   so every model sees the same pixels as in the recorded runs:
   - filters: metatrace/data/processing/filters.py (float64 in [0, 1], one clip and round at the end)
   - Gaussian: scipy.ndimage.gaussian_filter (truncate 4, mode "reflect", same summation order)
   - band filter: numpy rfft2 / irfft2
   - crop and normalise: torchvision CenterCrop + ToTensor + Normalize (float32)
   - resize: Pillow's Resample.c (bilinear / Lanczos, fixed-point 8-bit passes)
   No DOM here: the same file runs in a Web Worker and in Node (scripts/parity.ts). */

export type RGB = { w: number; h: number; data: Uint8Array }; // packed RGB, row-major

/* ---------------- small helpers ---------------- */

/** Python's round(): halves go to the even neighbour. */
export function pyRound(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/** numpy.rint on [0, 255] floats (also half to even). */
const rint = pyRound;

/** torchvision CenterCrop box. */
export function centerBox(w: number, h: number, n: number) {
  return { top: pyRound((h - n) / 2), left: pyRound((w - n) / 2) };
}

export function crop(img: RGB, left: number, top: number, cw: number, ch: number): RGB {
  const out = new Uint8Array(cw * ch * 3);
  for (let y = 0; y < ch; y++) {
    const src = ((top + y) * img.w + left) * 3;
    out.set(img.data.subarray(src, src + cw * 3), y * cw * 3);
  }
  return { w: cw, h: ch, data: out };
}

export function centerCrop(img: RGB, n: number): RGB {
  const { top, left } = centerBox(img.w, img.h, n);
  return crop(img, left, top, n, n);
}

const MEAN = [0.485, 0.456, 0.406].map(Math.fround);
const STD = [0.229, 0.224, 0.225].map(Math.fround);
const f = Math.fround;

/** ToTensor + Normalize, float32, CHW. */
export function toTensor(img: RGB): Float32Array {
  const n = img.w * img.h;
  const out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 3; c++) out[c * n + i] = f(f(f(img.data[i * 3 + c] / 255) - MEAN[c]) / STD[c]);
  return out;
}

/* ---------------- float images (filters work on [0, 1] floats) ---------------- */

type FloatImage = { w: number; h: number; data: Float64Array }; // packed RGB

function toFloat(img: RGB): FloatImage {
  const data = new Float64Array(img.data.length);
  for (let i = 0; i < data.length; i++) data[i] = img.data[i] / 255.0;
  return { w: img.w, h: img.h, data };
}

function quantise(img: FloatImage): RGB {
  const data = new Uint8Array(img.data.length);
  for (let i = 0; i < data.length; i++) {
    const v = Math.min(1, Math.max(0, img.data[i]));
    data[i] = rint(v * 255.0);
  }
  return { w: img.w, h: img.h, data };
}

/** scipy "reflect" (half-sample symmetric) index into [0, n). */
function reflect(i: number, n: number): number {
  if (n === 1) return 0;
  const period = 2 * n;
  let k = ((i % period) + period) % period;
  return k < n ? k : period - 1 - k;
}

/* scipy.ndimage._filters._gaussian_kernel1d(sigma, 0, int(4 * sigma + 0.5)), copied as exact float64 values.
   Recomputing them in JS gives last-bit differences (numpy normalises with pairwise summation and its own exp),
   which the high-pass gain can push across a rounding tie. Printed by:
   python -c "from scipy.ndimage._filters import _gaussian_kernel1d as k; print(list(k(s, 0, int(4*s + .5))))" */
const KERNELS: Record<number, number[]> = {
  1.0: [0.00013383062461474175, 0.0044318616200312655, 0.05399112742070441, 0.24197144565660073, 0.39894346935609776, 0.24197144565660073, 0.05399112742070441, 0.0044318616200312655, 0.00013383062461474175],
  4.0: [3.345874043329486e-05, 8.815203999549902e-05, 0.00021817839435959137, 0.0005072799652534629, 0.001108001311417132, 0.0022734710758779177, 0.0043822301957513726, 0.007935193758683687, 0.01349821928479074, 0.021570092999531495, 0.03238054475483474, 0.04566388723834511, 0.06049482183767315, 0.07528702219271172, 0.08801944640267212, 0.0966704500421759, 0.09973909953098634, 0.0966704500421759, 0.08801944640267212, 0.07528702219271172, 0.06049482183767315, 0.04566388723834511, 0.03238054475483474, 0.021570092999531495, 0.01349821928479074, 0.007935193758683687, 0.0043822301957513726, 0.0022734710758779177, 0.001108001311417132, 0.0005072799652534629, 0.00021817839435959137, 8.815203999549902e-05, 3.345874043329486e-05],
  16.0: [8.364851906745512e-06, 1.0719725032565174e-05, 1.368398444473626e-05, 1.739983120595788e-05, 2.2038449454184755e-05, 2.7804851097029736e-05, 3.494327842237559e-05, 4.374317083267777e-05, 5.4545686252235926e-05, 6.775074834398022e-05, 8.382456729765039e-05, 0.00010330755452680165, 0.00012682252020406864, 0.00015508300742793683, 0.00018890157842834984, 0.0002291978273148176, 0.00027700585145940676, 0.0003334808709922047, 0.0003999046446709771, 0.00047768929246041114, 0.0005683791026713027, 0.0006736498768329138, 0.0007953053511171645, 0.0009352702316760372, 0.0010955793952198947, 0.0012783628379052143, 0.0014858260071488568, 0.001720225223905918, 0.0019838379981772626, 0.0022789281582115102, 0.002607705853279327, 0.002972282649239173, 0.0033746221124837466, 0.003816486467203073, 0.0042993801080308544, 0.004824490948792859, 0.005392630781051821, 0.00600417599550824, 0.006659010176663079, 0.007356470207915626, 0.008095297612112315, 0.008873596893752079, 0.009688802636900012, 0.010537657042125973, 0.011416199453072725, 0.012319769227357454, 0.013243023048659663, 0.014179967460911894, 0.015124007038039558, 0.016068008192870246, 0.017004378188260588, 0.017925158455882606, 0.018822130868836173, 0.01968693516975904, 0.020511195343274252, 0.021286652357045046, 0.02200530039497281, 0.022659523482985243, 0.02324222927378271, 0.023746976720153124, 0.02416809443180857, 0.024500786679052648, 0.02474122427484016, 0.024886617927818922, 0.02493527210183426, 0.024886617927818922, 0.02474122427484016, 0.024500786679052648, 0.02416809443180857, 0.023746976720153124, 0.02324222927378271, 0.022659523482985243, 0.02200530039497281, 0.021286652357045046, 0.020511195343274252, 0.01968693516975904, 0.018822130868836173, 0.017925158455882606, 0.017004378188260588, 0.016068008192870246, 0.015124007038039558, 0.014179967460911894, 0.013243023048659663, 0.012319769227357454, 0.011416199453072725, 0.010537657042125973, 0.009688802636900012, 0.008873596893752079, 0.008095297612112315, 0.007356470207915626, 0.006659010176663079, 0.00600417599550824, 0.005392630781051821, 0.004824490948792859, 0.0042993801080308544, 0.003816486467203073, 0.0033746221124837466, 0.002972282649239173, 0.002607705853279327, 0.0022789281582115102, 0.0019838379981772626, 0.001720225223905918, 0.0014858260071488568, 0.0012783628379052143, 0.0010955793952198947, 0.0009352702316760372, 0.0007953053511171645, 0.0006736498768329138, 0.0005683791026713027, 0.00047768929246041114, 0.0003999046446709771, 0.0003334808709922047, 0.00027700585145940676, 0.0002291978273148176, 0.00018890157842834984, 0.00015508300742793683, 0.00012682252020406864, 0.00010330755452680165, 8.382456729765039e-05, 6.775074834398022e-05, 5.4545686252235926e-05, 4.374317083267777e-05, 3.494327842237559e-05, 2.7804851097029736e-05, 2.2038449454184755e-05, 1.739983120595788e-05, 1.368398444473626e-05, 1.0719725032565174e-05, 8.364851906745512e-06]
};

function gaussianKernel(sigma: number): Float64Array {
  const k = KERNELS[sigma];
  if (!k) throw new Error(`no Gaussian kernel for sigma ${sigma}`);
  return Float64Array.from(k);
}

/**
 * Gaussian blur of one window of a float image, exactly like scipy.ndimage.gaussian_filter
 * with sigma (s, s, 0): a correlate1d along rows (axis 0), then along columns (axis 1).
 * Only the output window [x0, x0 + ww) × [y0, y0 + wh) is computed; samples outside
 * the image are reflected, so the result equals the full-image filter on that window.
 */
function gaussianWindow(img: FloatImage, sigma: number, x0: number, y0: number, ww: number, wh: number): Float64Array {
  const k = gaussianKernel(sigma);
  const r = (k.length - 1) / 2;
  const { w, h, data } = img;
  // pass 1, along axis 0, for rows y0..y0+wh and columns x0-r..x0+ww+r
  const cw = ww + 2 * r;
  const tmp = new Float64Array(wh * cw * 3);
  for (let yy = 0; yy < wh; yy++) {
    const y = y0 + yy;
    for (let xx = 0; xx < cw; xx++) {
      const x = reflect(x0 - r + xx, w);
      for (let c = 0; c < 3; c++) {
        // scipy's symmetric loop: centre first, then (far pair) ... (near pair)
        let acc = data[(reflect(y, h) * w + x) * 3 + c] * k[r];
        for (let j = -r; j < 0; j++)
          acc += (data[(reflect(y + j, h) * w + x) * 3 + c] + data[(reflect(y - j, h) * w + x) * 3 + c]) * k[r + j];
        tmp[(yy * cw + xx) * 3 + c] = acc;
      }
    }
  }
  // pass 2, along axis 1
  const out = new Float64Array(wh * ww * 3);
  for (let yy = 0; yy < wh; yy++)
    for (let xx = 0; xx < ww; xx++)
      for (let c = 0; c < 3; c++) {
        const at = (dx: number) => tmp[(yy * cw + xx + r + dx) * 3 + c];
        let acc = at(0) * k[r];
        for (let j = -r; j < 0; j++) acc += (at(j) + at(-j)) * k[r + j];
        out[(yy * ww + xx) * 3 + c] = acc;
      }
  return out;
}

/* ---------------- FFT (float64): radix-2, Bluestein for other lengths ---------------- */

const plans = new Map<number, { cos: Float64Array; sin: Float64Array; rev: Uint32Array }>();

function radix2Plan(n: number) {
  let p = plans.get(n);
  if (!p) {
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), rev = new Uint32Array(n);
    for (let i = 0; i < n / 2; i++) {
      cos[i] = Math.cos((2 * Math.PI * i) / n);
      sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let x = i, y = 0;
      for (let b = 0; b < bits; b++) {
        y = (y << 1) | (x & 1);
        x >>= 1;
      }
      rev[i] = y;
    }
    p = { cos, sin, rev };
    plans.set(n, p);
  }
  return p;
}

/** In-place complex FFT; inverse = true gives the unscaled inverse transform. */
export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  if (n <= 1) return;
  if ((n & (n - 1)) === 0) return fftRadix2(re, im, inverse);
  return fftBluestein(re, im, inverse);
}

function fftRadix2(re: Float64Array, im: Float64Array, inverse: boolean) {
  const n = re.length;
  const { cos, sin, rev } = radix2Plan(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2, step = n / size;
    for (let i = 0; i < n; i += size)
      for (let j = 0; j < half; j++) {
        const wr = cos[j * step], wi = sign * sin[j * step];
        const a = i + j, b = a + half;
        const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
  }
}

function fftBluestein(re: Float64Array, im: Float64Array, inverse: boolean) {
  const n = re.length;
  let m = 1;
  while (m < 2 * n - 1) m *= 2;
  const sign = inverse ? 1 : -1;
  const cr = new Float64Array(n), ci = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const a = (Math.PI * ((k * k) % (2 * n))) / n;
    cr[k] = Math.cos(a);
    ci[k] = sign * Math.sin(a);
  }
  const ar = new Float64Array(m), ai = new Float64Array(m), br = new Float64Array(m), bi = new Float64Array(m);
  for (let k = 0; k < n; k++) {
    ar[k] = re[k] * cr[k] - im[k] * ci[k];
    ai[k] = re[k] * ci[k] + im[k] * cr[k];
  }
  br[0] = cr[0]; bi[0] = -ci[0];
  for (let k = 1; k < n; k++) {
    br[k] = br[m - k] = cr[k];
    bi[k] = bi[m - k] = -ci[k];
  }
  fftRadix2(ar, ai, false);
  fftRadix2(br, bi, false);
  for (let k = 0; k < m; k++) {
    const r = ar[k] * br[k] - ai[k] * bi[k];
    ai[k] = ar[k] * bi[k] + ai[k] * br[k];
    ar[k] = r;
  }
  fftRadix2(ar, ai, true);
  for (let k = 0; k < n; k++) {
    const xr = ar[k] / m, xi = ai[k] / m;
    re[k] = xr * cr[k] - xi * ci[k];
    im[k] = xr * ci[k] + xi * cr[k];
  }
}

/** |numpy.fft.fftfreq(n)[k]| */
const absFreq = (k: number, n: number) => (k <= Math.floor((n - 1) / 2) ? k : n - k) / n;

/**
 * BandMask(low, high, gain) from filters.py on the whole image, returning only the output window.
 * rfft2 → keep frequencies with (|fy| + |fx|) / (2 · Nyquist) in (low, high] → irfft2, then 0.5 + gain · x.
 */
function bandWindow(img: FloatImage, low: number, high: number, gain: number, x0: number, y0: number, ww: number, wh: number): Float64Array {
  const { w, h, data } = img;
  const half = Math.floor(w / 2) + 1;
  const keep = (ky: number, kx: number) => {
    const radius = (absFreq(ky, h) / 0.5 + kx / w / 0.5) / 2.0;
    return radius > low && radius <= high;
  };
  const out = new Float64Array(wh * ww * 3);
  const rowRe = new Float64Array(w), rowIm = new Float64Array(w);
  const colRe = new Float64Array(h), colIm = new Float64Array(h);
  for (let c = 0; c < 3; c++) {
    // forward: rfft along each row (axis 1), then fft along each column (axis 0)
    const specRe = new Float64Array(h * half), specIm = new Float64Array(h * half);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        rowRe[x] = data[(y * w + x) * 3 + c];
        rowIm[x] = 0;
      }
      fft(rowRe, rowIm);
      for (let kx = 0; kx < half; kx++) {
        specRe[y * half + kx] = rowRe[kx];
        specIm[y * half + kx] = rowIm[kx];
      }
    }
    // per column: fft, mask, inverse fft; keep only the rows of the output window
    const mid = new Float64Array(wh * half * 2);
    for (let kx = 0; kx < half; kx++) {
      for (let y = 0; y < h; y++) {
        colRe[y] = specRe[y * half + kx];
        colIm[y] = specIm[y * half + kx];
      }
      fft(colRe, colIm);
      for (let ky = 0; ky < h; ky++)
        if (!keep(ky, kx)) {
          colRe[ky] = 0;
          colIm[ky] = 0;
        }
      fft(colRe, colIm, true);
      for (let yy = 0; yy < wh; yy++) {
        mid[(yy * half + kx) * 2] = colRe[y0 + yy] / h;
        mid[(yy * half + kx) * 2 + 1] = colIm[y0 + yy] / h;
      }
    }
    // irfft along each kept row (n = w): rebuild the Hermitian spectrum, inverse, real part
    for (let yy = 0; yy < wh; yy++) {
      for (let kx = 0; kx < half; kx++) {
        rowRe[kx] = mid[(yy * half + kx) * 2];
        rowIm[kx] = mid[(yy * half + kx) * 2 + 1];
      }
      for (let kx = half; kx < w; kx++) {
        rowRe[kx] = rowRe[w - kx];
        rowIm[kx] = -rowIm[w - kx];
      }
      // numpy's irfft treats the DC (and even-length Nyquist) bin as real
      rowIm[0] = 0;
      if (w % 2 === 0) rowIm[w / 2] = 0;
      fft(rowRe, rowIm, true);
      for (let xx = 0; xx < ww; xx++) out[(yy * ww + xx) * 3 + c] = 0.5 + gain * (rowRe[x0 + xx] / w);
    }
  }
  return out;
}

/* ---------------- the filter conditions used by the demo ---------------- */

export type Condition = 'gray_100' | 'hp_s1' | 'hb_c0_667' | 'blur_s4' | 'blur_s16';
const GAIN = { hp_s1: 2.57, hb_c0_667: 9.82 }; // conditions.GAINS
const LUMA = [0.299, 0.587, 0.114];

/**
 * Filter the full image and return the n × n center crop the model sees (and the demo shows).
 * Window filters (gray, blur, high-pass) only touch pixels the crop depends on, so they are cheap
 * and still exact; the band filter needs the whole spectrum.
 */
export function filteredCrop(img: RGB, cond: Condition, n = 224): RGB {
  const { top, left } = centerBox(img.w, img.h, n);
  const fimg = toFloat(img);
  let win: Float64Array;
  if (cond === 'gray_100') {
    win = new Float64Array(n * n * 3);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const s = ((top + y) * img.w + left + x) * 3, d = (y * n + x) * 3;
        const p = [fimg.data[s], fimg.data[s + 1], fimg.data[s + 2]];
        const luma = p[0] * LUMA[0] + p[1] * LUMA[1] + p[2] * LUMA[2];
        for (let c = 0; c < 3; c++) win[d + c] = p[c] + 1.0 * (luma - p[c]);
      }
  } else if (cond === 'blur_s4' || cond === 'blur_s16') {
    win = gaussianWindow(fimg, cond === 'blur_s4' ? 4.0 : 16.0, left, top, n, n);
  } else if (cond === 'hp_s1') {
    const g = gaussianWindow(fimg, 1.0, left, top, n, n);
    win = new Float64Array(n * n * 3);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        for (let c = 0; c < 3; c++) {
          const i = (y * n + x) * 3 + c;
          win[i] = 0.5 + GAIN.hp_s1 * (fimg.data[((top + y) * img.w + left + x) * 3 + c] - g[i]);
        }
  } else {
    win = bandWindow(fimg, 2 / 3, 1.0, GAIN.hb_c0_667, left, top, n, n);
  }
  return quantise({ w: n, h: n, data: win });
}

/* ---------------- Pillow resampling ---------------- */

const PRECISION_BITS = 32 - 8 - 2;
type Filter = { support: number; fn: (x: number) => number };
const BILINEAR: Filter = { support: 1.0, fn: (x) => ((x = Math.abs(x)) < 1.0 ? 1.0 - x : 0.0) };
const sinc = (x: number) => (x === 0.0 ? 1.0 : Math.sin(Math.PI * x) / (Math.PI * x));
const LANCZOS: Filter = { support: 3.0, fn: (x) => (x > -3.0 && x < 3.0 ? sinc(x) * sinc(x / 3.0) : 0.0) };

function coeffs(inSize: number, outSize: number, filter: Filter) {
  const scale = inSize / outSize;
  const filterscale = Math.max(scale, 1.0);
  const support = filter.support * filterscale;
  const ksize = Math.ceil(support) * 2 + 1;
  const kk = new Int32Array(outSize * ksize);
  const bounds = new Int32Array(outSize * 2);
  const pre = new Float64Array(ksize);
  for (let xx = 0; xx < outSize; xx++) {
    const center = (xx + 0.5) * scale;
    const ss = 1.0 / filterscale;
    let ww = 0.0;
    const xmin = Math.max(0, Math.trunc(center - support + 0.5));
    const xmax = Math.min(inSize, Math.trunc(center + support + 0.5)) - xmin;
    pre.fill(0);
    for (let x = 0; x < xmax; x++) {
      const w = filter.fn((x + xmin - center + 0.5) * ss);
      pre[x] = w;
      ww += w;
    }
    for (let x = 0; x < xmax; x++) if (ww !== 0.0) pre[x] /= ww;
    for (let x = 0; x < ksize; x++) {
      const v = pre[x] * (1 << PRECISION_BITS);
      kk[xx * ksize + x] = pre[x] < 0 ? Math.trunc(-0.5 + v) : Math.trunc(0.5 + v);
    }
    bounds[xx * 2] = xmin;
    bounds[xx * 2 + 1] = xmax;
  }
  return { ksize, kk, bounds };
}

const clip8 = (ss: number) => Math.min(255, Math.max(0, ss >> PRECISION_BITS));

/** PIL Image.resize((ow, oh), BILINEAR or LANCZOS) for RGB images. */
export function resize(img: RGB, ow: number, oh: number, kind: 'bilinear' | 'lanczos' = 'bilinear'): RGB {
  if (ow === img.w && oh === img.h) return { w: img.w, h: img.h, data: img.data.slice() };
  const filter = kind === 'bilinear' ? BILINEAR : LANCZOS;
  const H = coeffs(img.w, ow, filter), V = coeffs(img.h, oh, filter);
  const needH = ow !== img.w, needV = oh !== img.h;
  let src = img, rowOffset = 0;
  const yFirst = V.bounds[0], yLast = V.bounds[oh * 2 - 2] + V.bounds[oh * 2 - 1];
  if (needH) {
    const rows = needV ? yLast - yFirst : img.h;
    rowOffset = needV ? yFirst : 0;
    const out = new Uint8Array(ow * rows * 3);
    for (let yy = 0; yy < rows; yy++)
      for (let xx = 0; xx < ow; xx++) {
        const xmin = H.bounds[xx * 2], xmax = H.bounds[xx * 2 + 1], k = xx * H.ksize;
        for (let c = 0; c < 3; c++) {
          let ss = 1 << (PRECISION_BITS - 1);
          for (let x = 0; x < xmax; x++) ss += img.data[((yy + rowOffset) * img.w + x + xmin) * 3 + c] * H.kk[k + x];
          out[(yy * ow + xx) * 3 + c] = clip8(ss);
        }
      }
    src = { w: ow, h: rows, data: out };
  }
  if (!needV) return src;
  const shift = needH ? yFirst : 0;
  const out = new Uint8Array(ow * oh * 3);
  for (let yy = 0; yy < oh; yy++) {
    const ymin = V.bounds[yy * 2] - shift, ymax = V.bounds[yy * 2 + 1], k = yy * V.ksize;
    for (let xx = 0; xx < ow; xx++)
      for (let c = 0; c < 3; c++) {
        let ss = 1 << (PRECISION_BITS - 1);
        for (let y = 0; y < ymax; y++) ss += src.data[((y + ymin) * src.w + xx) * 3 + c] * V.kk[k + y];
        out[(yy * ow + xx) * 3 + c] = clip8(ss);
      }
  }
  return { w: ow, h: oh, data: out };
}

/** pipeline.Demo.prepare: images with a side under 224 are enlarged with Lanczos (PIL). */
export function prepare(img: RGB): { img: RGB; note: string } {
  const m = Math.min(img.w, img.h);
  if (m >= 224) return { img, note: '' };
  const k = 224 / m;
  return { img: resize(img, pyRound(img.w * k), pyRound(img.h * k), 'lanczos'), note: `enlarged from ${img.w}×${img.h}` };
}

/* ---------------- model inputs ---------------- */

export type ModelSpec = { filter: Condition | null; mode: 'crop' | 'resize'; size: number };

/** The exact tensor a model gets, plus the picture to show for it. */
export function modelInput(img: RGB, spec: ModelSpec): { tensor: Float32Array; view: RGB } {
  let view: RGB;
  if (spec.filter) view = filteredCrop(img, spec.filter, spec.size);
  else if (spec.mode === 'resize') view = resize(img, spec.size, spec.size, 'bilinear');
  else view = centerCrop(img, spec.size);
  return { tensor: toTensor(view), view };
}
