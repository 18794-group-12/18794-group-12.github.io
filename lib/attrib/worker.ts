/// <reference lib="webworker" />
/* Runs the whole demo pipeline off the main thread: downloads (and caches) the ONNX models,
   prepares every model input exactly like the Python code, and posts each stage as it finishes. */

import * as ort from 'onnxruntime-web/wasm';
import { modelInput, prepare, type ModelSpec, type RGB } from './preprocess';
import { ALPHA_ROWS, CROP_ROWS, FILTER_ROWS, type Guess, type View, type WorkerMsg } from './stages';

declare const self: DedicatedWorkerGlobalScope;

ort.env.wasm.wasmPaths = '/ort/';
ort.env.wasm.numThreads = 1; // GitHub Pages cannot send the headers that threads need

const MIN_STAGE_MS = 450; // keep each stage on screen long enough to follow
const CACHE = 'attrib-models-v1';
type Spec = ModelSpec & { file: string; bytes: number };
let manifest: Record<string, Spec> | null = null;
const sessions = new Map<string, Promise<ort.InferenceSession>>();

const post = (m: WorkerMsg, transfer: Transferable[] = []) => self.postMessage(m, transfer);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getManifest() {
  manifest ??= await (await fetch('/web/models/models.json', { cache: 'no-cache' })).json();
  return manifest!;
}

/** Fetch a model, from the Cache API when possible, reporting bytes as they arrive. */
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
  if (cache) await cache.put(url, new Response(buf.slice().buffer, { headers: { 'content-type': 'application/octet-stream' } }));
  return buf.buffer;
}

/** Make sure these models are loaded; reports one combined download progress. */
async function ensure(keys: string[], job: number, label: string) {
  const m = await getManifest();
  const missing = keys.filter((k) => !sessions.has(k));
  if (!missing.length) return Promise.all(keys.map((k) => sessions.get(k)!));
  const total = missing.reduce((s, k) => s + (m[k]?.bytes ?? 0), 0);
  let loaded = 0;
  const tick = (n: number) => {
    loaded += n;
    post({ type: 'loading', job, label, loaded, total });
  };
  for (const k of missing) {
    sessions.set(k, fetchModel(m[k].file, tick).then((buf) => ort.InferenceSession.create(buf, { executionProviders: ['wasm'] })));
  }
  return Promise.all(keys.map((k) => sessions.get(k)!));
}

function softmax(logits: Float32Array): number[] {
  const mx = Math.max(...logits);
  const e = Array.from(logits, (v) => Math.exp(v - mx));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / s);
}

async function classify(key: string, img: RGB): Promise<{ view: View; prob: number[] }> {
  const spec = (await getManifest())[key];
  const { tensor, view } = modelInput(img, spec);
  const s = await sessions.get(key)!;
  const out = await s.run({ x: new ort.Tensor('float32', tensor, [1, 3, spec.size, spec.size]) });
  return { view, prob: softmax(out.logits.data as Float32Array) };
}

async function run(job: number, raw: RGB) {
  let t0 = performance.now();
  const pace = async () => {
    await sleep(Math.max(0, MIN_STAGE_MS - (performance.now() - t0)));
    t0 = performance.now();
  };

  const { img, note } = prepare(raw);
  await pace();
  post({ type: 'stage', job, stage: 0, w: raw.w, h: raw.h, note });

  await ensure(['alpha_0.00'], job, 'Downloading the ResNet-18');
  const base = await classify('alpha_0.00', img);
  await pace();
  post({ type: 'stage', job, stage: 1, view: base.view, guess: { label: 'ResNet-18 (α = 0)', prob: base.prob } });

  await ensure(FILTER_ROWS.flatMap((r) => (r.key ? [r.key] : [])), job, 'Downloading the filter models');
  const filters: { view: View | null; guess: Guess }[] = [];
  for (const r of FILTER_ROWS) {
    if (!r.key) filters.push({ view: null, guess: { label: r.label, prob: null } });
    else if (r.key === 'alpha_0.00') filters.push({ view: base.view, guess: { label: r.label, prob: base.prob } });
    else {
      const g = await classify(r.key, img);
      filters.push({ view: g.view, guess: { label: r.label, prob: g.prob } });
    }
  }
  await pace();
  post({ type: 'stage', job, stage: 2, rows: filters });

  await ensure(CROP_ROWS.map((r) => r.key!), job, 'Downloading the crop models');
  const crops = [];
  for (const r of CROP_ROWS) {
    const g = await classify(r.key!, img);
    crops.push({ view: g.view, guess: { label: r.label, prob: g.prob } });
  }
  await pace();
  post({ type: 'stage', job, stage: 3, rows: crops });

  await pace(); // probes: precomputed on the page for samples, skipped for uploads
  post({ type: 'stage', job, stage: 4 });

  await ensure(ALPHA_ROWS.map((r) => r.key!), job, 'Downloading the α models');
  const alpha: Guess[] = [];
  for (const r of ALPHA_ROWS) {
    const prob = r.key === 'alpha_0.00' ? base.prob : (await classify(r.key!, img)).prob;
    alpha.push({ label: r.label, prob });
  }
  await pace();
  post({ type: 'stage', job, stage: 5, rows: alpha });
  post({ type: 'done', job });
}

/** Download every model ahead of time (for a live talk). */
async function preload() {
  const m = await getManifest();
  const keys = Object.keys(m);
  const total = keys.reduce((s, k) => s + m[k].bytes, 0);
  let loaded = 0;
  for (const k of keys) {
    if (!sessions.has(k))
      sessions.set(k, fetchModel(m[k].file, (n) => {
        loaded += n;
        post({ type: 'cached', loaded, total, done: false });
      }).then((buf) => ort.InferenceSession.create(buf, { executionProviders: ['wasm'] })));
    else loaded += m[k].bytes;
    await sessions.get(k);
  }
  post({ type: 'cached', loaded: total, total, done: true });
}

self.onmessage = async (e: MessageEvent) => {
  const d = e.data;
  try {
    if (d.type === 'run') await run(d.job, { w: d.w, h: d.h, data: new Uint8Array(d.data) });
    if (d.type === 'preload') await preload();
  } catch (err) {
    post({ type: 'error', job: d.job ?? -1, message: err instanceof Error ? err.message : String(err) });
  }
};
