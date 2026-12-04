'use client';

/* Two views of one image.

   "Which patches know" cuts the image into real 224 crops and runs each alone.
   "What gave it away" damages one region of the model's actual input at a time
   and paints how far the correct answer falls, which is a causal answer rather
   than a correlational one.

   Both run two models side by side: alpha = 0, which never had content to read,
   and alpha = 1, which learned the subject. The contrast is the thesis.

   Heavy work is in lib/attrib/patch-worker.ts; this file is the page. */

import { Play, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NAMES, truthOf } from '@/lib/attrib/stages';
import type { Box, PatchModel, PatchMsg } from '@/lib/attrib/patch-worker';

const MODELS: { key: PatchModel; title: string; blurb: string }[] = [
  { key: 'alpha_0.00', title: 'α = 0', blurb: 'content was useless in training' },
  { key: 'alpha_1.00', title: 'α = 1', blurb: 'the subject gave the label away' },
];

type Mode = 'patches' | 'atlas';

/** The per-generator atlas, built offline by whypixels/cellatlas.py over 100
    images per generator and served as a static file. Cells are colour: three
    values per position, interleaved, each image's cell normalised to zero mean
    and unit standard deviation before averaging. */
type AtlasExample = { key: string; r: number; thumb: string; cell: number[] };
type AtlasGen = {
  slug: string;
  name: string;
  n: number;
  period: number;
  period_score: Record<string, number>;
  own: number;
  cross: number;
  recall: number;
  mean_over_sd: number;
  amplitude: number;
  mean: number[];
  sd: number[];
  examples: AtlasExample[];
};
type Atlas = {
  cutoff: number;
  periods: number[];
  fixed_period_accuracy: Record<string, number>;
  chance: number;
  thumb_dir: string;
  generators: AtlasGen[];
};

type Sample = { id: string; file: string; thumb: string; truth: number };
type Cell = { pred: number; conf: number } | null;
type Panel = { base: Cell; cells: Cell[] };

const argmax = (p: number[]) => p.indexOf(Math.max(...p));
const pct = (v: number) => `${Math.round(v * 100)}%`;

const EMPTY: Record<PatchModel, Panel> = {
  'alpha_0.00': { base: null, cells: [] },
  'alpha_1.00': { base: null, cells: [] },
};

/** Decode without color management, matching PIL's convert("RGB"). */
async function decode(src: Blob) {
  const bmp = await createImageBitmap(src, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0);
  const rgba = g.getImageData(0, 0, bmp.width, bmp.height).data;
  const rgb = new Uint8Array(bmp.width * bmp.height * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i];
    rgb[j + 1] = rgba[i + 1];
    rgb[j + 2] = rgba[i + 2];
  }
  return { w: bmp.width, h: bmp.height, data: rgb };
}

/** Packed RGB back to something an <img> can show. */
function toDataUrl(w: number, h: number, data: Uint8Array) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  const out = g.createImageData(w, h);
  for (let i = 0, j = 0; j < data.length; i += 4, j += 3) {
    out.data[i] = data[j];
    out.data[i + 1] = data[j + 1];
    out.data[i + 2] = data[j + 2];
    out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return canvas.toDataURL();
}

export function PatchGrid() {
  const worker = useRef<Worker | null>(null);
  const job = useRef(0);

  const [mode, setMode] = useState<Mode>('patches');
  const [samples, setSamples] = useState<Sample[]>([]);
  const [pick, setPick] = useState<{ url: string; src: Blob | string; truth: number | null } | null>(null);
  const [grid, setGrid] = useState(4);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [panels, setPanels] = useState<Record<PatchModel, Panel>>(EMPTY);



  // atlas state: no image needed, it is a static measurement over the dataset
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  const [who, setWho] = useState(0);

  const [busy, setBusy] = useState(false);
  const [load, setLoad] = useState<{ loaded: number; total: number } | null>(null);
  const [took, setTook] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/web/demo/samples.json')
      .then((r) => r.json())
      .then((rows: Sample[]) => {
        setSamples(rows);
        if (rows.length) {
          const first = rows[0];
          setPick({ url: `/web/demo/${first.file}`, src: `/web/demo/${first.file}`, truth: first.truth });
        }
      })
      .catch(() => setError('could not load the sample list'));
  }, []);

  // Fetched once, the first time the atlas tab is opened.
  useEffect(() => {
    if (mode !== 'atlas' || atlas) return;
    fetch('/web/demo/cell_atlas.json')
      .then((r) => r.json())
      .then(setAtlas)
      .catch(() => setError('could not load the generator atlas'));
  }, [mode, atlas]);

  useEffect(() => {
    const w = new Worker(new URL('../lib/attrib/patch-worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent<PatchMsg>) => {
      const m = e.data;
      if (m.job !== job.current) return;
      if (m.type === 'loading') setLoad({ loaded: m.loaded, total: m.total });
      if (m.type === 'layout') {
        setLoad(null);
        setBoxes(m.boxes);
        setPanels((p) => ({
          'alpha_0.00': { base: p['alpha_0.00'].base, cells: Array(m.boxes.length).fill(null) },
          'alpha_1.00': { base: p['alpha_1.00'].base, cells: Array(m.boxes.length).fill(null) },
        }));
      }
      if (m.type === 'base')
        setPanels((p) => {
          const next = { ...p };
          for (const { key } of MODELS) {
            const prob = m.probs[key];
            next[key] = { ...next[key], base: { pred: argmax(prob), conf: Math.max(...prob) } };
          }
          return next;
        });
      if (m.type === 'tile')
        setPanels((p) => {
          const next = { ...p };
          for (const { key } of MODELS) {
            const prob = m.probs[key];
            const cells = next[key].cells.slice();
            cells[m.index] = { pred: argmax(prob), conf: Math.max(...prob) };
            next[key] = { ...next[key], cells };
          }
          return next;
        });
      if (m.type === 'done') {
        setBusy(false);
        setTook(m.ms);
      }
      if (m.type === 'error') {
        setBusy(false);
        setError(m.message);
      }
    };
    return () => w.terminate();
  }, []);

  function reset() {
    setBoxes([]);
    setTook(null);
    setError(null);
    setPanels(EMPTY);
  }

  async function run() {
    if (!pick || busy) return;
    reset();
    setBusy(true);
    const blob = typeof pick.src === 'string' ? await (await fetch(pick.src)).blob() : pick.src;
    const img = await decode(blob);
    job.current += 1;
    const base = { job: job.current, w: img.w, h: img.h, data: img.data.buffer };
    const message = { type: 'run', ...base, grid };
    worker.current!.postMessage(message, [img.data.buffer]);
  }

  const truth = pick?.truth ?? null;

  return (
    <figure className="fig not-prose pg">
      <div className="pg-modes">
        {(
          [
            ['patches', 'Which patches know'],
            ['atlas', 'Ten fingerprints'],
          ] as [Mode, string][]
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            className={m === mode ? 'on' : ''}
            disabled={busy}
            onClick={() => {
              setMode(m);
              setGrid(4);
              reset();
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="pg-bar" style={mode === 'atlas' ? { display: 'none' } : undefined}>
        <div className="pg-thumbs">
          {samples.slice(0, 10).map((s) => (
            <button
              key={s.id}
              type="button"
              title={NAMES[s.truth]}
              className={pick?.src === `/web/demo/${s.file}` ? 'on' : ''}
              onClick={() => {
                setPick({ url: `/web/demo/${s.file}`, src: `/web/demo/${s.file}`, truth: s.truth });
                reset();
              }}
            >
              <img src={`/web/demo/${s.thumb}`} alt={NAMES[s.truth]} />
            </button>
          ))}
        </div>
        <div className="pg-acts">
          <label className="pg-act">
            <Upload size={14} /> Upload
            <input type="file" accept="image/*" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setPick({ url: URL.createObjectURL(f), src: f, truth: truthOf(f.name) });
              reset();
            }} />
          </label>
          <div className="pg-seg">
            {[3, 4, 5].map((g) => (
              <button key={g} type="button" className={g === grid ? 'on' : ''} disabled={busy} onClick={() => setGrid(g)}>
                {g}×{g}
              </button>
            ))}
          </div>
          <button type="button" className="pg-act go" onClick={run} disabled={busy || !pick}>
            <Play size={14} /> {busy ? 'Running' : 'Run'}
          </button>
        </div>
      </div>

      {error ? <div className="pg-note err">{error}</div> : null}
      {load ? (
        <div className="pg-note">
          Downloading the two models, {(load.loaded / 1e6).toFixed(0)} of {(load.total / 1e6).toFixed(0)} MB. They are
          cached afterwards.
        </div>
      ) : null}

      {mode === 'atlas' ? (
        atlas ? (
          (() => {
            const g = atlas.generators[Math.min(who, atlas.generators.length - 1)];
            const best = bestPeriod(atlas);
            const p = g.period;
            const gain = 110 / Math.max(1e-6, ...g.mean.map(Math.abs));
            const sdLuma = Array.from({ length: p * p }, (_, i) => (g.sd[i * 3] + g.sd[i * 3 + 1] + g.sd[i * 3 + 2]) / 3);
            const sdMax = Math.max(1e-6, ...sdLuma);
            return (
              <div className="pg-atlas">
                <div className="pg-head-line">
                  <b>{pct(atlas.fixed_period_accuracy[String(best)])}</b> of {g.n * atlas.generators.length} images land
                  nearest their own generator&rsquo;s average cell, folded at {best} pixels. Chance is {pct(atlas.chance)}.
                  Nobody told it the answer: each average is rebuilt without the image being tested.
                </div>

                <div className="pg-gens">
                  {atlas.generators.map((x, i) => (
                    <button key={x.slug} type="button" className={i === who ? 'on' : ''} onClick={() => setWho(i)}>
                      <b>{x.name}</b>
                      <em>{pct(x.recall)}</em>
                    </button>
                  ))}
                </div>

                <div className="pg-atlas-row">
                  <div>
                    <div className="pg-fold-title">
                      {g.name}, average of {g.n} images
                    </div>
                    <div className="pg-cellgrid" style={{ gridTemplateColumns: `repeat(${p}, 1fr)` }}>
                      {Array.from({ length: p * p }, (_, i) => (
                        <div key={i} style={{ background: rgbAt(g.mean, i, gain) }} title={cellTip(g.mean, i)} />
                      ))}
                    </div>
                    <div className="pg-atlas-cap">
                      repeats every {p} pixels, in both directions. Colour is stretched hard: in the real picture this
                      swings about {g.amplitude != null ? g.amplitude.toFixed(2) : '?'} of one grey level out of 255,
                      which is why you have never noticed it.
                    </div>
                  </div>

                  <div>
                    <div className="pg-fold-title">laid across the picture</div>
                    <div className="pg-cellgrid tiled" style={{ gridTemplateColumns: `repeat(${p * 6}, 1fr)` }}>
                      {Array.from({ length: p * 6 * p * 6 }, (_, i) => {
                        const span = p * 6;
                        const y = Math.floor(i / span) % p;
                        const x = (i % span) % p;
                        return <div key={i} style={{ background: rgbAt(g.mean, y * p + x, gain) }} />;
                      })}
                    </div>
                    <div className="pg-atlas-cap">the same cell, 6 × 6 repeats</div>
                  </div>

                  <div>
                    <div className="pg-fold-title">how much single images wander</div>
                    <div className="pg-cellgrid" style={{ gridTemplateColumns: `repeat(${p}, 1fr)` }}>
                      {sdLuma.map((v, i) => (
                        <div key={i} style={{ background: mono(v / sdMax) }} title={v.toFixed(2)} />
                      ))}
                    </div>
                    <div className="pg-atlas-cap">
                      the scatter at each square. Structure here would mean a second pattern hiding in the spread;
                      evenness means what is left over is only noise.
                    </div>
                  </div>
                </div>

                <div className="pg-atlas-nums">
                  <span>
                    matches its own average <b>{g.own.toFixed(2)}</b>
                  </span>
                  <span>
                    matches the other nine <b>{g.cross.toFixed(2)}</b>
                  </span>
                  <span>
                    found correctly <b>{pct(g.recall)}</b>
                  </span>
                  <span className="dim">period chosen per generator: {p} px</span>
                </div>

                <div className="pg-fold-title" style={{ marginTop: 16 }}>
                  two real {g.name} images, and the cell each one gives on its own
                </div>
                <div className="pg-eg">
                  {g.examples.map((e) => {
                    const eGain = 110 / Math.max(1e-6, ...e.cell.map(Math.abs));
                    return (
                      <figure key={e.key} className="pg-eg-card">
                        <img src={`/web/demo/${atlas.thumb_dir}/${e.thumb}`} alt={`${g.name} sample`} />
                        <div
                          className="pg-cellgrid small"
                          style={{ gridTemplateColumns: `repeat(${p}, 1fr)` }}
                          title="this one image, folded"
                        >
                          {Array.from({ length: p * p }, (_, i) => (
                            <div key={i} style={{ background: rgbAt(e.cell, i, eGain) }} />
                          ))}
                        </div>
                        <figcaption>
                          this image alone scores <b>{e.r.toFixed(2)}</b> against the average
                        </figcaption>
                      </figure>
                    );
                  })}
                  <div className="pg-eg-read">
                    <p>
                      A single image is a noisy copy: across the {g.n} the scatter runs{' '}
                      {(1 / Math.max(1e-6, g.mean_over_sd)).toFixed(1)}× the size of the average pattern itself, which is
                      why one square of one picture tells you nothing.
                    </p>
                    <p>
                      What survives is the shape. Averaging cancels the photograph and not the decoder, so the pattern
                      stays put while the noise does not, and {pct(g.recall)} of {g.name} images still find their way
                      home.
                    </p>
                  </div>
                </div>

                <div className="pg-fold-title" style={{ marginTop: 16 }}>
                  how well each period separates this generator from the other nine
                </div>
                <div className="pg-profile">
                  {atlas.periods.map((q) => {
                    const top = Math.max(1e-6, ...atlas.periods.map((r) => g.period_score[String(r)] ?? 0));
                    return (
                      <div key={q} className={q === p ? 'on' : ''} title={(g.period_score[String(q)] ?? 0).toFixed(3)}>
                        <i
                          style={{ height: `${Math.max(2, (100 * Math.max(0, g.period_score[String(q)] ?? 0)) / top)}%` }}
                        />
                        <em>{q} px</em>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()
        ) : (
          <div className="pg-note">Loading the atlas.</div>
        )
      ) : null}

      <div className="pg-panels" style={mode === 'atlas' ? { display: 'none' } : undefined}>
        {MODELS.map(({ key, title, blurb }) => {
          const panel = panels[key];
          const done = panel.cells.filter(Boolean) as { pred: number; conf: number }[];
          const hits = truth == null ? null : done.filter((c) => c.pred === truth).length;
          return (
            <div key={key} className="pg-panel">
              <div className="pg-head">
                <b>{title}</b>
                <span>{blurb}</span>
              </div>
              <div className="pg-stage">
                {pick ? (
                  <img className="pg-img" src={pick.url} alt="" />
                ) : (
                  <div className="pg-img pg-blank" />
                )}

                {mode === 'patches' && boxes.length ? (
                  <div className="pg-cells" style={{ gridTemplateColumns: `repeat(${Math.sqrt(boxes.length)}, 1fr)` }}>
                    {panel.cells.map((cell, i) => {
                      const state = !cell
                        ? 'wait'
                        : truth == null
                          ? cell.pred === panel.base?.pred
                            ? 'ok'
                            : 'no'
                          : cell.pred === truth
                            ? 'ok'
                            : 'no';
                      return (
                        <div
                          key={i}
                          className={`pg-cell ${state}`}
                          style={cell ? { opacity: 0.16 + 0.38 * cell.conf } : undefined}
                          title={cell ? `${NAMES[cell.pred]} ${pct(cell.conf)}` : 'waiting'}
                        >
                          {cell ? <span>{NAMES[cell.pred]}</span> : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              <div className="pg-score">
                {panel.base ? (
                  <span>
                    whole image: <b>{NAMES[panel.base.pred]}</b> {pct(panel.base.conf)}
                  </span>
                ) : (
                  <span>&nbsp;</span>
                )}
                {hits != null && done.length ? (
                  <span>
                    <b>
                      {hits} / {panel.cells.length}
                    </b>{' '}
                    patches name the source on their own
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <div className="fig-foot">
        <figcaption className="fig-cap">
          {mode === 'atlas' ? (
            <>
              Measured offline over 100 images per generator, in colour, on the half of the spectrum above the midpoint
              where the photograph has least to say. Every image is folded onto a cell of its generator&rsquo;s own
              period and normalised before averaging, so a bright image cannot shout down a dark one. The period each
              generator gets is the one that separates it furthest from the other nine, and every one of the ten lands
              on a power of two, which is what a decoder that upsamples by two should leave behind. The accuracy quoted
              holds all ten to a single period, because a classifier does not get to choose a different one per class.
            </>
          ) : (
            <>
              Every cell is a real 224-pixel crop, the same input the model was trained on, classified with no help from
              the rest of the picture. Green means that patch alone named the true generator
              {truth == null ? ', or for an upload, agreed with the whole-image prediction' : ''}; opacity is confidence.
              Chance is 10%.
            </>
          )}
          {took != null ? ` ${(took / 1000).toFixed(1)} s in the browser.` : ''}
        </figcaption>
      </div>

      <style>{`
.pg-modes { display:inline-flex; border:1px solid #d9dde4; border-radius:9px; overflow:hidden; margin-bottom:12px; }
.pg-modes button { font-size:13px; font-weight:600; padding:8px 14px; border:0; background:#fff; color:#4b5563; cursor:pointer; }
.pg-modes button.on { background:#1f2430; color:#fff; }
.pg-bar { display:flex; flex-wrap:wrap; gap:12px; align-items:center; justify-content:space-between; margin-bottom:10px; }
.pg-thumbs { display:flex; gap:6px; flex-wrap:wrap; }
.pg-thumbs button { width:42px; height:42px; padding:0; border:2px solid transparent; border-radius:8px; overflow:hidden; cursor:pointer; background:none; opacity:.55; transition:opacity .15s, border-color .15s; }
.pg-thumbs button.on, .pg-thumbs button:hover { opacity:1; }
.pg-thumbs button.on { border-color:#2563eb; }
.pg-thumbs img { width:100%; height:100%; object-fit:cover; display:block; }
.pg-acts { display:flex; gap:8px; align-items:center; }
.pg-act { display:inline-flex; align-items:center; gap:6px; font-size:13px; font-weight:600; padding:7px 12px; border:1px solid #d9dde4; border-radius:8px; cursor:pointer; background:#fff; }
.pg-act.go { background:#1f2430; border-color:#1f2430; color:#fff; }
.pg-act.go:disabled { opacity:.5; cursor:default; }
.pg-seg { display:inline-flex; border:1px solid #d9dde4; border-radius:8px; overflow:hidden; }
.pg-seg button { font-size:13px; font-weight:600; padding:7px 10px; border:0; background:#fff; cursor:pointer; color:#4b5563; }
.pg-seg button.on { background:#eff6ff; color:#2563eb; }
.pg-note { font-size:13px; color:#4b5563; margin-bottom:10px; }
.pg-note.err { color:#dc2626; }
.pg-panels { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
@media (max-width:720px) { .pg-panels { grid-template-columns:1fr; } }
.pg-panel { border:1px solid #d9dde4; border-radius:12px; overflow:hidden; background:#fff; }
.pg-head { display:flex; align-items:baseline; gap:8px; padding:10px 12px; border-bottom:1px solid #eceef2; }
.pg-head b { font-size:16px; }
.pg-head span { font-size:12px; color:#6b7280; }
.pg-stage { position:relative; aspect-ratio:1; }
.pg-img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:block; }
.pg-blank { background:#f5f6f8; }
.pg-cells { position:absolute; inset:0; display:grid; }
.pg-cell { display:flex; align-items:center; justify-content:center; border:1px solid rgba(255,255,255,.35); font-size:10px; font-weight:700; color:#fff; text-align:center; transition:opacity .25s, background-color .25s; }
.pg-cell.wait { background:rgba(15,18,24,.35); opacity:.6; }
.pg-cell.ok { background:#16a34a; }
.pg-cell.no { background:#dc2626; }
.pg-cell span { text-shadow:0 1px 3px rgba(0,0,0,.9), 0 0 8px rgba(0,0,0,.6); padding:0 2px; }
.pg-fold { display:grid; grid-template-columns:minmax(220px,1fr) minmax(220px,1fr) minmax(240px,1.1fr); gap:18px; align-items:start; }
@media (max-width:860px) { .pg-fold { grid-template-columns:1fr; } }
.pg-fold-title { font-size:12px; font-weight:600; color:#6b7280; margin-bottom:6px; }
.pg-cellgrid { display:grid; aspect-ratio:1; border:1px solid #d9dde4; border-radius:8px; overflow:hidden; }
.pg-cellgrid > div { display:flex; align-items:center; justify-content:center; font-size:10px; font-weight:700; font-variant-numeric:tabular-nums; }
.pg-cellgrid.tiled { border-radius:8px; }
.pg-cellgrid.small { aspect-ratio:1; width:82px; border-radius:6px; }
.pg-shared { display:flex; align-items:center; gap:10px; margin-top:10px; font-size:12px; color:#6b7280; }
.pg-fold-read p { font-size:13px; line-height:1.5; margin:0 0 8px; color:#374151; }
.pg-fold-read p.muted { color:#6b7280; font-size:12px; }
.pg-profile { display:flex; align-items:flex-end; gap:3px; height:54px; margin-bottom:8px; }
.pg-profile > div { flex:1; display:flex; flex-direction:column; justify-content:flex-end; align-items:center; height:100%; }
.pg-profile i { display:block; width:100%; background:#c8cdd6; border-radius:2px 2px 0 0; }
.pg-profile > div.on i { background:#2563eb; }
.pg-profile em { font-style:normal; font-size:9px; color:#8b94a3; margin-top:2px; }
.pg-profile > div.on em { color:#2563eb; font-weight:700; }
.pg-strip { display:grid; grid-template-columns:repeat(auto-fill, minmax(132px, 1fr)); gap:10px; }
.pg-band { margin:0; border:1px solid #d9dde4; border-radius:10px; overflow:hidden; background:#fff; }
.pg-band img, .pg-band-wait { display:block; width:100%; aspect-ratio:1; object-fit:cover; image-rendering:pixelated; }
.pg-band-wait { background:repeating-linear-gradient(45deg,#f2f3f5,#f2f3f5 6px,#e9ebef 6px,#e9ebef 12px); }
.pg-band figcaption { display:flex; flex-direction:column; gap:1px; padding:6px 8px; font-size:11px; line-height:1.35; border-top:1px solid #eceef2; }
.pg-band-range { color:#8b94a3; font-variant-numeric:tabular-nums; }
.pg-band figcaption .hit { color:#16a34a; font-weight:700; }
.pg-band figcaption .miss { color:#9aa1ad; }
.pg-band figcaption .dim { font-size:10px; opacity:.85; }
.pg-score { display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap; padding:9px 12px; border-top:1px solid #eceef2; font-size:13px; color:#4b5563; }
.pg-score b.ok { color:#16a34a; } .pg-score b.no { color:#dc2626; }
.pg-head-line { font-size:14px; line-height:1.55; color:#374151; margin-bottom:12px; }
.pg-head-line b { font-size:19px; color:#1f2430; }
.pg-gens { display:grid; grid-template-columns:repeat(auto-fit, minmax(92px, 1fr)); gap:6px; margin-bottom:16px; }
.pg-gens button { display:flex; flex-direction:column; gap:1px; align-items:flex-start; padding:7px 9px; border:1px solid #d9dde4; border-radius:8px; background:#fff; cursor:pointer; }
.pg-gens button.on { border-color:#2563eb; background:#eff6ff; }
.pg-gens b { font-size:12px; color:#1f2430; line-height:1.2; }
.pg-gens em { font-style:normal; font-size:11px; color:#8b94a3; font-variant-numeric:tabular-nums; }
.pg-gens button.on em { color:#2563eb; font-weight:700; }
.pg-atlas-row { display:grid; grid-template-columns:repeat(3, minmax(170px, 1fr)); gap:18px; align-items:start; }
@media (max-width:860px) { .pg-atlas-row { grid-template-columns:1fr; } }
.pg-atlas-cap { font-size:11px; line-height:1.4; color:#8b94a3; margin-top:6px; }
.pg-atlas-nums { display:flex; flex-wrap:wrap; gap:18px; margin-top:16px; padding-top:12px; border-top:1px solid #eceef2; font-size:13px; color:#6b7280; }
.pg-atlas-nums b { color:#1f2430; font-variant-numeric:tabular-nums; margin-left:3px; }
.pg-atlas-nums .dim { color:#9aa1ad; font-size:12px; margin-left:auto; }
.pg-eg { display:grid; grid-template-columns:repeat(2, minmax(140px, 180px)) minmax(220px, 1fr); gap:16px; align-items:start; }
@media (max-width:860px) { .pg-eg { grid-template-columns:1fr 1fr; } }
.pg-eg-card { margin:0; }
.pg-eg-card img { display:block; width:100%; aspect-ratio:1; object-fit:cover; border-radius:9px; border:1px solid #d9dde4; }
.pg-eg-card .pg-cellgrid.small { width:72px; margin:8px 0 6px; }
.pg-eg-card figcaption { font-size:11px; line-height:1.4; color:#8b94a3; }
.pg-eg-card figcaption b { color:#1f2430; font-variant-numeric:tabular-nums; }
.pg-eg-read p { font-size:13px; line-height:1.55; margin:0 0 9px; color:#374151; }
      `}</style>
    </figure>
  );
}

/** One position of a colour cell, as a CSS colour.

    Cells are signed deviations, so mid grey is zero and the gain is set by the
    largest value in that cell. The pattern is a fraction of a grey level in the
    real image; without that amplification there is nothing to look at. */
function rgbAt(cell: number[], i: number, gain: number) {
  const f = (x: number) => Math.max(0, Math.min(255, Math.round(128 + x * gain)));
  return `rgb(${f(cell[i * 3])}, ${f(cell[i * 3 + 1])}, ${f(cell[i * 3 + 2])})`;
}

/** A positive quantity on 0..1 as a grey, for the spread map. */
function mono(t: number) {
  const c = Math.round(Math.max(0, Math.min(1, t)) * 255);
  return `rgb(${c}, ${c}, ${c})`;
}

const cellTip = (cell: number[], i: number) =>
  `R ${cell[i * 3].toFixed(2)}  G ${cell[i * 3 + 1].toFixed(2)}  B ${cell[i * 3 + 2].toFixed(2)}`;

/** The single period that classifies best with every generator held to it.

    Each generator also gets its own period for display, but a real classifier
    cannot give each class its own feature space, so the headline number has to
    come from one period applied to all ten. */
function bestPeriod(a: Atlas) {
  const entries = Object.entries(a.fixed_period_accuracy);
  return Number(entries.reduce((best, e) => (e[1] > best[1] ? e : best))[0]);
}

