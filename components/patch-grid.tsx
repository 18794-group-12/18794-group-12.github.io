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
import type { Box, PatchModel, PatchMsg, Probe } from '@/lib/attrib/patch-worker';

const MODELS: { key: PatchModel; title: string; blurb: string }[] = [
  { key: 'alpha_0.00', title: 'α = 0', blurb: 'content was useless in training' },
  { key: 'alpha_1.00', title: 'α = 1', blurb: 'the subject gave the label away' },
];

const PROBES: { key: Probe; label: string; asks: string }[] = [
  { key: 'blur', label: 'Blur the texture', asks: 'fine texture destroyed, subject still legible: is the fingerprint here?' },
  { key: 'flat', label: 'Erase the region', asks: 'region replaced by flat color: is anything here?' },
];

type Mode = 'patches' | 'occlusion' | 'bands' | 'fold' | 'atlas';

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

type Fold = {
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
};
type BandTile = { url: string; lo: number; hi: number; says: Record<PatchModel, { cls: number; p: number }> };
type Sample = { id: string; file: string; thumb: string; truth: number };
type Cell = { pred: number; conf: number } | null;
type Panel = { base: Cell; cells: Cell[] };

const argmax = (p: number[]) => p.indexOf(Math.max(...p));
const pct = (v: number) => `${Math.round(v * 100)}%`;

/** A band given as a fraction of Nyquist, said in pixels.

    Nyquist is the finest pattern a pixel grid can hold, one repeat every two
    pixels, so a band at fraction f repeats every 2/f pixels. Nobody should
    have to do that division while looking at a slide. */
const periodLabel = (lo: number, hi: number) =>
  lo <= 0 ? `${Math.round(2 / hi)} px and coarser` : `every ${(2 / hi).toFixed(1)}–${(2 / lo).toFixed(1)} px`;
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
  const [probe, setProbe] = useState<Probe>('blur');
  const [samples, setSamples] = useState<Sample[]>([]);
  const [pick, setPick] = useState<{ url: string; src: Blob | string; truth: number | null } | null>(null);
  const [grid, setGrid] = useState(4);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [panels, setPanels] = useState<Record<PatchModel, Panel>>(EMPTY);

  // occlusion state
  const [heat, setHeat] = useState<Record<PatchModel, (number | null)[]>>({ 'alpha_0.00': [], 'alpha_1.00': [] });
  const [occGrid, setOccGrid] = useState(0);
  const [cropUrl, setCropUrl] = useState<string | null>(null);
  const [targets, setTargets] = useState<Record<PatchModel, { cls: number; p: number }> | null>(null);

  // band state
  const [tiles, setTiles] = useState<(BandTile | null)[]>([]);
  const [fold, setFold] = useState<Fold | null>(null);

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
      if (m.type === 'occlusion') {
        setLoad(null);
        setOccGrid(m.grid);
        setTargets(m.targets);
        setCropUrl(toDataUrl(m.crop.w, m.crop.h, m.crop.data));
        setHeat({
          'alpha_0.00': Array(m.grid * m.grid).fill(null),
          'alpha_1.00': Array(m.grid * m.grid).fill(null),
        });
      }
      if (m.type === 'cell')
        setHeat((h) => {
          const next = { ...h };
          for (const { key } of MODELS) {
            const arr = next[key].slice();
            arr[m.index] = m.drop[key];
            next[key] = arr;
          }
          return next;
        });
      if (m.type === 'bands') {
        setLoad(null);
        setTiles(Array(m.count).fill(null));
      }
      if (m.type === 'band') {
        const url = toDataUrl(m.image.w, m.image.h, m.image.data);
        setTiles((t) => {
          const next = t.slice();
          next[m.index] = { url, lo: m.lo, hi: m.hi, says: m.says };
          return next;
        });
      }
      if (m.type === 'foldcell') {
        setLoad(null);
        setFold({
          period: m.period,
          z: m.z,
          values: m.values,
          rowMeans: m.rowMeans,
          colMeans: m.colMeans,
          profile: m.profile,
          shared: m.shared,
          deviation: m.deviation,
          devRowMeans: m.devRowMeans,
          devColMeans: m.devColMeans,
        });
      }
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
    setHeat({ 'alpha_0.00': [], 'alpha_1.00': [] });
    setOccGrid(0);
    setCropUrl(null);
    setTargets(null);
    setTiles([]);
    setFold(null);
  }

  async function run() {
    if (!pick || busy) return;
    reset();
    setBusy(true);
    const blob = typeof pick.src === 'string' ? await (await fetch(pick.src)).blob() : pick.src;
    const img = await decode(blob);
    job.current += 1;
    const base = { job: job.current, w: img.w, h: img.h, data: img.data.buffer };
    const message =
      mode === 'patches'
        ? { type: 'run', ...base, grid }
        : mode === 'occlusion'
          ? { type: 'occlude', ...base, grid, probe, truth: pick.truth }
          : mode === 'bands'
            ? { type: 'bands', ...base, count: grid, truth: pick.truth }
            : { type: 'fold', ...base };
    worker.current!.postMessage(message, [img.data.buffer]);
  }

  const truth = pick?.truth ?? null;
  const gridChoices =
    mode === 'patches' ? [3, 4, 5] : mode === 'occlusion' ? [4, 6, 8] : mode === 'bands' ? [8, 10, 12] : [4, 8, 16];
  const peak = Math.max(
    0.02,
    ...MODELS.flatMap(({ key }) => heat[key].filter((v): v is number => v != null).map(Math.abs)),
  );

  return (
    <figure className="fig not-prose pg">
      <div className="pg-modes">
        {(
          [
            ['patches', 'Which patches know'],
            ['occlusion', 'What gave it away'],
            ['bands', 'The fingerprint itself'],
            ['fold', 'The repeating cell'],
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
              setGrid(m === 'patches' ? 4 : m === 'occlusion' ? 6 : m === 'bands' ? 10 : 8);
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
          <div className="pg-seg" style={mode === 'fold' ? { display: 'none' } : undefined}>
            {gridChoices.map((g) => (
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

      {mode === 'occlusion' ? (
        <div className="pg-probes">
          {PROBES.map((p) => (
            <button
              key={p.key}
              type="button"
              className={p.key === probe ? 'on' : ''}
              disabled={busy}
              onClick={() => {
                setProbe(p.key);
                reset();
              }}
            >
              <b>{p.label}</b>
              <span>{p.asks}</span>
            </button>
          ))}
        </div>
      ) : null}

      {error ? <div className="pg-note err">{error}</div> : null}
      {load ? (
        <div className="pg-note">
          Downloading the two models, {(load.loaded / 1e6).toFixed(0)} of {(load.total / 1e6).toFixed(0)} MB. They are
          cached afterwards.
        </div>
      ) : null}

      {mode === 'fold' && fold ? (
        <div className="pg-fold">
          <div>
            <div className="pg-fold-title">
              measured period {fold.period}: the cell, {fold.period} × {fold.period} pixels
            </div>
            <div className="pg-cellgrid" style={{ gridTemplateColumns: `repeat(${fold.period}, 1fr)` }}>
              {fold.values.map((v, i) => (
                <div key={i} style={{ background: grey(v) }} title={v.toFixed(2)}>
                  {fold.period <= 8 ? <span style={{ color: v > 0 ? '#111' : '#eee' }}>{v.toFixed(1)}</span> : null}
                </div>
              ))}
            </div>
          </div>
          <div>
            <div className="pg-fold-title">
              {fold.shared ? 'minus what every model shares: this one’s bend' : 'how it lies across the picture'}
            </div>
            {fold.shared && fold.deviation ? (
              <>
                <div className="pg-cellgrid" style={{ gridTemplateColumns: `repeat(${fold.period}, 1fr)` }}>
                  {fold.deviation.map((v, i) => (
                    <div key={i} style={{ background: grey(v) }} title={v.toFixed(2)}>
                      <span style={{ color: v > 0 ? '#111' : '#eee' }}>{v.toFixed(1)}</span>
                    </div>
                  ))}
                </div>
                <div className="pg-shared">
                  <span>the grid they all share</span>
                  <div className="pg-cellgrid small" style={{ gridTemplateColumns: `repeat(8, 1fr)` }}>
                    {fold.shared.map((v, i) => (
                      <div key={i} style={{ background: grey(v) }} />
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="pg-cellgrid tiled" style={{ gridTemplateColumns: `repeat(${fold.period * 5}, 1fr)` }}>
                {Array.from({ length: fold.period * 5 * fold.period * 5 }, (_, i) => {
                  const span = fold.period * 5;
                  const x = i % span;
                  const y = Math.floor(i / span);
                  return (
                    <div
                      key={i}
                      style={{ background: grey(fold.values[(y % fold.period) * fold.period + (x % fold.period)]) }}
                    />
                  );
                })}
              </div>
            )}
          </div>
          <div className="pg-fold-read">
            <div className="pg-fold-title">what it is</div>
            <p>
              <b>{fold.z.toFixed(0)}×</b> stronger than the same pixels with the grid alignment scrambled. Above about
              3 means the pattern is real.
            </p>
            <p>{describeFold(fold)}</p>
            {fold.shared ? (
              <p>
                Nine of the ten generators decode through a VAE that upsamples by 8, so they all leave much the same
                seam: cells from <em>different</em> models correlate at +0.27, barely below the +0.33 between two
                images from the same one. Subtracting the shared grid leaves the part that is actually this
                generator&rsquo;s, which is consistent within a model (+0.25) and not between them.
              </p>
            ) : null}
            <div className="pg-fold-title" style={{ marginTop: 14 }}>
              how the period was found
            </div>
            <div className="pg-profile">
              {fold.profile.map((e) => {
                const top = Math.max(...fold.profile.map((x) => x.z), 1e-6);
                return (
                  <div key={e.period} className={e.period === fold.period ? 'on' : ''} title={`${e.z.toFixed(1)}×`}>
                    <i style={{ height: `${Math.max(2, (100 * Math.max(e.z, 0)) / top)}%` }} />
                    <em>{e.period}</em>
                  </div>
                );
              })}
            </div>
            <p className="muted">
              Every period from 2 to 16 is scored against its own scrambled control. A period-8 pattern also scores at
              16, since 16 is a multiple of it, so the one reported is the smallest period that still scores near the
              best. Nothing here is a setting.
            </p>
            <p className="muted">
              Every pixel sharing a position modulo {fold.period} is averaged together, so the photograph cancels and
              only what the decoder does at each offset survives. A 1024-pixel image gives{' '}
              {Math.round((1024 * 1024) / (fold.period * fold.period)).toLocaleString()} samples per square.
            </p>
          </div>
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

      {mode === 'bands' ? (
        <>
          <div className="pg-strip">
            {tiles.map((tile, i) => (
              <figure key={i} className="pg-band">
                {tile ? <img src={tile.url} alt="" /> : <div className="pg-band-wait" />}
                <figcaption>
                  <span className="pg-band-range" title={tile ? `${tile.lo.toFixed(2)}–${tile.hi.toFixed(2)} Nyquist` : undefined}>
                    {tile ? periodLabel(tile.lo, tile.hi) : ' '}
                  </span>
                  {tile ? (
                    <>
                      <span className={truth != null && tile.says['alpha_0.00'].cls === truth ? 'hit' : 'miss'}>
                        {NAMES[tile.says['alpha_0.00'].cls]} {pct(tile.says['alpha_0.00'].p)}
                      </span>
                      <span className={`dim ${truth != null && tile.says['alpha_1.00'].cls === truth ? 'hit' : 'miss'}`}>
                        {NAMES[tile.says['alpha_1.00'].cls]}
                      </span>
                    </>
                  ) : null}
                </figcaption>
              </figure>
            ))}
          </div>
          {truth != null && tiles.some(Boolean) ? (
            <div className="pg-note">
              True source <b>{NAMES[truth]}</b>. First line under each tile is the α = 0 model, second is α = 1.
              Green means that band alone named the right generator. Chance is 10%.
            </div>
          ) : null}
        </>
      ) : null}

      <div
        className="pg-panels"
        style={mode === 'bands' || mode === 'fold' || mode === 'atlas' ? { display: 'none' } : undefined}
      >
        {MODELS.map(({ key, title, blurb }) => {
          const panel = panels[key];
          const done = panel.cells.filter(Boolean) as { pred: number; conf: number }[];
          const hits = truth == null ? null : done.filter((c) => c.pred === truth).length;
          const drops = heat[key];
          const best = drops.reduce<number>((a, v) => (v != null && v > a ? v : a), 0);
          return (
            <div key={key} className="pg-panel">
              <div className="pg-head">
                <b>{title}</b>
                <span>{blurb}</span>
              </div>
              <div className="pg-stage">
                {mode === 'occlusion' && cropUrl ? (
                  <img className="pg-img" src={cropUrl} alt="" />
                ) : pick ? (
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

                {mode === 'occlusion' && occGrid ? (
                  <div className="pg-cells" style={{ gridTemplateColumns: `repeat(${occGrid}, 1fr)` }}>
                    {drops.map((d, i) => (
                      <div
                        key={i}
                        className={`pg-heat ${d == null ? 'wait' : ''}`}
                        style={d == null ? undefined : { background: heatColor(d, peak) }}
                        title={d == null ? 'waiting' : `${d >= 0 ? '-' : '+'}${Math.abs(Math.round(d * 100))} pts`}
                      />
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="pg-score">
                {mode === 'patches' ? (
                  <>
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
                  </>
                ) : (
                  <>
                    <span>
                      {targets ? (
                        <>
                          why it said{' '}
                          <b className={truth != null && targets[key].cls === truth ? 'ok' : 'no'}>
                            {NAMES[targets[key].cls]}
                          </b>{' '}
                          {pct(targets[key].p)}
                        </>
                      ) : (
                        <>&nbsp;</>
                      )}
                    </span>
                    {best > 0 ? (
                      <span>
                        worst region costs <b>{Math.round(best * 100)} pts</b>
                      </span>
                    ) : null}
                  </>
                )}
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
          ) : mode === 'fold' ? (
            <>
              A decoder that upsamples by a fixed factor does the same thing at the same offset in every picture it
              makes. Averaging every pixel that shares a position modulo the period cancels the photograph and leaves
              that. The grid itself is nearly common to all these generators, since almost all of them upsample by 8,
              so the identifying part is the deviation from it, measured over the training set.
            </>
          ) : mode === 'bands' ? (
            <>
              Each tile is the same picture with every spatial pattern removed except those of one size, coarse on the
              left and fine on the right, with contrast equalised so the finest tiles are as visible as the coarsest.
              This is the fingerprint with the photograph taken away. Labels give how far apart the surviving pattern
              repeats; two pixels is the finest a pixel grid can hold. Under each tile is what the two models say when
              shown that band and nothing else.
            </>
          ) : mode === 'patches' ? (
            <>
              Every cell is a real 224-pixel crop, the same input the model was trained on, classified with no help from
              the rest of the picture. Green means that patch alone named the true generator
              {truth == null ? ', or for an upload, agreed with the whole-image prediction' : ''}; opacity is confidence.
              Chance is 10%.
            </>
          ) : (
            <>
              This is the 224-pixel centre crop, which is all the network ever sees. One region at a time is damaged and
              the image is classified again. Each panel explains that model's <em>own</em> answer: red marks regions the
              answer depended on, blue marks regions that were arguing against it. Darker is a larger swing, scaled to
              the strongest region on screen.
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
.pg-probes { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:12px; }
.pg-probes button { text-align:left; padding:9px 12px; border:1px solid #d9dde4; border-radius:9px; background:#fff; cursor:pointer; }
.pg-probes button.on { border-color:#2563eb; background:#eff6ff; }
.pg-probes b { display:block; font-size:13px; color:#1f2430; }
.pg-probes span { font-size:12px; color:#6b7280; }
.pg-note { font-size:13px; color:#4b5563; margin-bottom:10px; }
.pg-note.err { color:#dc2626; }
.pg-panels { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
@media (max-width:720px) { .pg-panels, .pg-probes { grid-template-columns:1fr; } }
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
.pg-heat { transition:background-color .25s; }
.pg-heat.wait { background:rgba(15,18,24,.3); }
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

/** Normalised cell value to a grey. Clipped at about two and a half sigma. */
function grey(v: number) {
  const t = Math.max(0, Math.min(1, v / 5 + 0.5));
  const c = Math.round(t * 255);
  return `rgb(${c}, ${c}, ${c})`;
}

/** Say in words whether the pattern is stripes, and which way they run.

    Describes the bend rather than the raw cell when the shared grid is
    available, because the raw cell is mostly the VAE seam that every
    generator leaves and saying "horizontal stripes" about that would be
    describing the dataset, not the model. */
function describeFold(f: Fold) {
  const rows = f.devRowMeans ?? f.rowMeans;
  const cols = f.devColMeans ?? f.colMeans;
  const rowSpread = Math.sqrt(rows.reduce((a, b) => a + b * b, 0) / f.period);
  const colSpread = Math.sqrt(cols.reduce((a, b) => a + b * b, 0) / f.period);
  const strongest = (xs: number[]) => xs.indexOf(Math.max(...xs)) + 1;
  const weakest = (xs: number[]) => xs.indexOf(Math.min(...xs)) + 1;
  const what = f.deviation ? 'This model’s bend is' : 'The pattern is';
  if (rowSpread > 2 * colSpread)
    return `${what} horizontal: row ${strongest(rows)} of every ${f.period} comes out bright and row ${weakest(
      rows,
    )} dark, the same all the way across.`;
  if (colSpread > 2 * rowSpread)
    return `${what} vertical: column ${strongest(cols)} of every ${f.period} comes out bright and column ${weakest(
      cols,
    )} dark, the same all the way down.`;
  const v = f.deviation ?? f.values;
  return `${what} two-dimensional rather than striped: the strongest square sits at row ${
    Math.floor(v.indexOf(Math.max(...v)) / f.period) + 1
  }, column ${(v.indexOf(Math.max(...v)) % f.period) + 1}.`;
}

/** Red where removing the region hurt the true class, blue where it helped. */
function heatColor(drop: number, peak: number) {
  const t = Math.max(-1, Math.min(1, drop / peak));
  return t >= 0
    ? `rgba(220, 38, 38, ${(0.08 + 0.62 * t).toFixed(3)})`
    : `rgba(37, 99, 235, ${(0.08 + 0.62 * -t).toFixed(3)})`;
}
