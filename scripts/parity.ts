/* Check the in-browser pipeline against Python, pixel by pixel and prediction by prediction.
   Reference data: project/gradio/dump_parity.py.
   Usage: node scripts/parity.ts <dump_dir>        (Node 24 runs TypeScript directly) */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ort from 'onnxruntime-web';
import { modelInput, prepare, type ModelSpec, type RGB } from '../lib/attrib/preprocess.ts';

const dir = process.argv[2];
const MODELS = join(import.meta.dirname, '..', 'public', 'web', 'models');
type Entry = { name: string; w: number; h: number; inputs: Record<string, ModelSpec & { models: string[]; recorded: Record<string, number | null> }> };
const index: Entry[] = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));

ort.env.wasm.numThreads = 1;
const sessions = new Map<string, ort.InferenceSession>();
async function session(key: string) {
  if (!sessions.has(key)) sessions.set(key, await ort.InferenceSession.create(readFileSync(join(MODELS, `${key}.onnx`))));
  return sessions.get(key)!;
}

let pixelBad = 0, pixelTotal = 0, maxDiff = 0, predSame = 0, predTotal = 0;
const slow: Record<string, number> = {};
for (const e of index) {
  const raw: RGB = { w: e.w, h: e.h, data: new Uint8Array(readFileSync(join(dir, e.name, 'input.rgb'))) };
  const { img } = prepare(raw);
  const notes: string[] = [];
  for (const [iname, spec] of Object.entries(e.inputs)) {
    const t0 = performance.now();
    const { tensor, view } = modelInput(img, spec);
    slow[iname] = Math.max(slow[iname] ?? 0, performance.now() - t0);
    const ref = new Uint8Array(readFileSync(join(dir, e.name, `${iname}.rgb`)));
    let bad = 0;
    for (let i = 0; i < ref.length; i++) {
      const d = Math.abs(ref[i] - view.data[i]);
      if (d) bad++;
      maxDiff = Math.max(maxDiff, d);
    }
    pixelBad += bad;
    pixelTotal += ref.length;
    if (bad) notes.push(`${iname}: ${bad} values differ`);
    for (const key of spec.models) {
      const want = spec.recorded[key];
      if (want == null) continue;
      const s = await session(key);
      const out = await s.run({ x: new ort.Tensor('float32', tensor, [1, 3, spec.size, spec.size]) });
      const logits = out.logits.data as Float32Array;
      const got = logits.indexOf(Math.max(...logits));
      predTotal++;
      if (got === want) predSame++;
      else notes.push(`${key}: got ${got}, recorded ${want}`);
    }
  }
  console.log(`${e.name.padEnd(26)} ${notes.length ? notes.join('; ') : 'all pixels and predictions match'}`);
}
console.log(`\npixels: ${pixelTotal - pixelBad}/${pixelTotal} identical (max difference ${maxDiff})`);
console.log(`predictions: ${predSame}/${predTotal} match the recorded runs (onnxruntime-web, WASM)`);
console.log('slowest preprocessing per input (ms):', Object.fromEntries(Object.entries(slow).map(([k, v]) => [k, Math.round(v)])));
