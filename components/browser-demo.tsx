'use client';

/* The live demo, running entirely in the visitor's browser: upload up to 10 images (or load samples),
   pick one, and watch all 13 ResNet-18s from the project run on it, stage by stage.
   Heavy work happens in lib/attrib/worker.ts; this file is the page. */

import { Download, ImagePlus, Play, PlayCircle, Shuffle } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ALPHA_ROWS, NAMES, STAGES, truthOf, type Guess, type View, type WorkerMsg } from '@/lib/attrib/stages';

const MAX_IMAGES = 10;
type Sample = { id: string; file: string; thumb: string; truth: number; probes: { label: string; pred: number; conf: number }[] };
type Item = { id: string; name: string; thumb: string; src: Blob | string; truth: number | null; probes: Sample['probes'] | null; final?: number };
type Result = {
  done: number;
  fresh: number;
  input?: { w: number; h: number; note: string };
  resnet?: { view: string; guess: Guess };
  filters?: { view: string | null; guess: Guess }[];
  crops?: { view: string; guess: Guess }[];
  alpha?: Guess[];
};

const argmax = (p: number[]) => p.indexOf(Math.max(...p));
const pct = (v: number) => `${Math.round(v * 100)}%`;
const mb = (b: number) => `${(b / 1e6).toFixed(0)} MB`;

/** Decode an image to packed RGB without colour management, like PIL's convert("RGB"). */
async function decode(src: Blob): Promise<{ w: number; h: number; data: Uint8Array }> {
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

function viewUrl(v: View): string {
  const c = document.createElement('canvas');
  c.width = v.w;
  c.height = v.h;
  const g = c.getContext('2d')!;
  const im = g.createImageData(v.w, v.h);
  for (let i = 0, j = 0; j < v.data.length; i += 4, j += 3) {
    im.data[i] = v.data[j];
    im.data[i + 1] = v.data[j + 1];
    im.data[i + 2] = v.data[j + 2];
    im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return c.toDataURL('image/png');
}

/* ---------------- small pieces ---------------- */

type Tone = 'ok' | 'no' | 'agree' | 'other' | 'none';
function tone(pred: number | null, truth: number | null, final: number | undefined): Tone {
  if (pred == null) return 'none';
  if (truth != null) return pred === truth ? 'ok' : 'no';
  return pred === final ? 'agree' : 'other';
}
const Tick = () => (
  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);
const Cross = () => (
  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);
function Pill({ pred, t, small }: { pred: number | null; t: Tone; small?: boolean }) {
  if (pred == null) return <span className={`lab-pill none${small ? ' sm' : ''}`}>no model</span>;
  return (
    <span className={`lab-pill ${t}${small ? ' sm' : ''}`}>
      {NAMES[pred]}
      {t === 'ok' ? <Tick /> : t === 'no' ? <Cross /> : null}
    </span>
  );
}
function Bar({ v, t }: { v: number; t: string }) {
  return (
    <>
      <span className="lab-bar">
        <i className={t} style={{ width: `${Math.max(2, Math.round(v * 100))}%` }} />
      </span>
      <b className="lab-pct">{pct(v)}</b>
    </>
  );
}

function ResNetLayers({ active }: { active: boolean }) {
  const cy = 46;
  const d = 10;
  const blocks: [string, string, number, number, number][] = [
    ['Layer 1', '64×56²', 34, 14, 62],
    ['Layer 2', '128×28²', 108, 18, 50],
    ['Layer 3', '256×14²', 188, 24, 38],
    ['Layer 4', '512×7²', 274, 30, 28],
  ];
  return (
    <svg viewBox="0 0 430 112" className="lab-layers" aria-label="ResNet-18 layer flow">
      <defs>
        <linearGradient id="labGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#3b82f6" />
          <stop offset="100%" stopColor="#8b5cf6" />
        </linearGradient>
      </defs>

      <line x1="12" y1={cy} x2="32" y2={cy} stroke={active ? 'url(#labGrad)' : '#d9dde4'} strokeWidth="2.5" strokeLinecap="round" />

      {blocks.map(([name, shape, x, w, h], i) => {
        const y = cy - h / 2;
        const nextX = i < 3 ? blocks[i + 1][2] - 4 : 348;
        const fillFront = active ? '#eef2ff' : '#f1f2f5';
        const fillSide = active ? '#ddd6fe' : '#e5e7eb';
        const fillTop = active ? '#dbeafe' : '#f8fafc';
        const stroke = active ? '#8b5cf6' : '#cbd5e1';
        return (
          <g key={name}>
            <polygon
              points={`${x},${y} ${x + d},${y - d * 0.6} ${x + w + d},${y - d * 0.6} ${x + w},${y}`}
              fill={fillTop}
              stroke={stroke}
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            <polygon
              points={`${x + w},${y} ${x + w + d},${y - d * 0.6} ${x + w + d},${y + h - d * 0.6} ${x + w},${y + h}`}
              fill={fillSide}
              stroke={stroke}
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            <rect x={x} y={y} width={w} height={h} fill={fillFront} stroke={stroke} strokeWidth="1.2" strokeLinejoin="round" />
            <text x={x + w / 2 + 4} y={90} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1f2430">
              {name}
            </text>
            <text x={x + w / 2 + 4} y={102} textAnchor="middle" fontSize="8.5" fill="#6b7280">
              {shape}
            </text>
            <line
              x1={x + w + d + 2}
              y1={cy}
              x2={nextX}
              y2={cy}
              stroke={active ? 'url(#labGrad)' : '#d9dde4'}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </g>
        );
      })}

      {[0, 1, 2, 3, 4].map((k) => (
        <circle
          key={k}
          cx={356}
          cy={cy - 20 + k * 10}
          r={3.5}
          fill={active ? '#eef2ff' : '#f1f2f5'}
          stroke={active ? '#8b5cf6' : '#cbd5e1'}
          strokeWidth="1.2"
        />
      ))}
      <text x={356} y={90} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1f2430">
        Pool
      </text>
      <text x={356} y={102} textAnchor="middle" fontSize="8.5" fill="#6b7280">
        512
      </text>

      <line x1="364" y1={cy} x2="390" y2={cy} stroke={active ? 'url(#labGrad)' : '#d9dde4'} strokeWidth="2.2" strokeLinecap="round" />
      <rect x={392} y={cy - 14} width={28} height={28} rx={7} fill={active ? 'url(#labGrad)' : '#f1f2f5'} />
      <text x={406} y={cy + 3.5} textAnchor="middle" fontSize="9.5" fontWeight="700" fill={active ? '#fff' : '#6b7280'}>
        10
      </text>
      <text x={406} y={90} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1f2430">
        fc
      </text>
      <text x={406} y={102} textAnchor="middle" fontSize="8.5" fill="#6b7280">
        softmax
      </text>
    </svg>
  );
}

function Card({ i, r, running, wide, children }: { i: number; r: Result | null; running: boolean; wide?: boolean; children: ReactNode | null }) {
  const done = r ? r.done : 0;
  const state = children == null ? (running && i === done ? 'now' : 'wait') : r?.fresh === i ? 'fresh' : 'done';
  return (
    <section className={`lab-card ${state}${wide ? ' wide' : ''}`}>
      <h3>
        <span>{i + 1}</span>
        {STAGES[i]}
      </h3>
      {children ?? (
        <div className="lab-skel">
          <i />
          <i />
          <i />
        </div>
      )}
    </section>
  );
}

/* ---------------- the page ---------------- */

export function BrowserDemo() {
  const worker = useRef<Worker | null>(null);
  const job = useRef(0);
  const finish = useRef<(() => void) | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [picked, setPicked] = useState(0);
  const [running, setRunning] = useState(false);
  const [label, setLabel] = useState('Pick an image and press Run');
  const [r, setR] = useState<Result | null>(null);
  const [current, setCurrent] = useState<Item | null>(null);
  const [cache, setCache] = useState<{ loaded: number; total: number; done: boolean } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/web/demo/samples.json').then((x) => x.json()).then(setSamples);
    const w = new Worker(new URL('../lib/attrib/worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent<WorkerMsg>) => {
      const m = e.data;
      if (m.type === 'cached') return setCache(m);
      if (m.job !== job.current) return;
      if (m.type === 'loading') setLabel(`${m.label} · ${mb(m.loaded)} / ${mb(m.total)} (only the first time)`);
      else if (m.type === 'error') {
        setError(m.message);
        finish.current?.();
      } else if (m.type === 'done') finish.current?.();
      else if (m.type === 'stage') {
        setR((prev) => {
          const next: Result = { ...(prev ?? { done: 0, fresh: -1 }), fresh: m.stage, done: m.stage + 1 };
          if (m.stage === 0) next.input = { w: m.w, h: m.h, note: m.note };
          if (m.stage === 1) next.resnet = { view: viewUrl(m.view), guess: m.guess };
          if (m.stage === 2) next.filters = m.rows.map((x) => ({ view: x.view ? viewUrl(x.view) : null, guess: x.guess }));
          if (m.stage === 3) next.crops = m.rows.map((x) => ({ view: viewUrl(x.view!), guess: x.guess }));
          if (m.stage === 5) next.alpha = m.rows;
          return next;
        });
        setLabel((l) => (l.startsWith('Downloading') ? 'Running…' : l));
      }
    };
    return () => w.terminate();
  }, []);

  const loadSamples = () => {
    const pick = [...samples].sort(() => Math.random() - 0.5).slice(0, MAX_IMAGES);
    setItems(pick.map((s) => ({ id: s.id, name: `${s.id}.png`, thumb: `/web/demo/${s.thumb}`, src: `/web/demo/${s.file}`, truth: s.truth, probes: s.probes })));
    setPicked(0);
    setR(null);
    setLabel('10 DRAGON test images with a known source · pick one, then Run');
  };

  const onFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files].filter((f) => f.type.startsWith('image/')).slice(0, MAX_IMAGES);
    setItems(list.map((f, k) => ({ id: `${k}-${f.name}`, name: f.name, thumb: URL.createObjectURL(f), src: f, truth: truthOf(f.name), probes: null })));
    setPicked(0);
    setR(null);
    setLabel(`${list.length} image${list.length > 1 ? 's' : ''} loaded${files.length > MAX_IMAGES ? ` (kept the first ${MAX_IMAGES})` : ''} · pick one, then Run`);
  };

  const runOne = async (idx: number, prefix: string) => {
    const item = items[idx];
    setPicked(idx);
    setCurrent(item);
    setError('');
    setR({ done: 0, fresh: -1 });
    setLabel(`${prefix}${item.name}`);
    const blob = typeof item.src === 'string' ? await (await fetch(item.src)).blob() : item.src;
    const img = await decode(blob);
    const id = ++job.current;
    await new Promise<void>((resolve) => {
      finish.current = resolve;
      worker.current!.postMessage({ type: 'run', job: id, w: img.w, h: img.h, data: img.data.buffer }, [img.data.buffer]);
    });
    setR((prev) => (prev ? { ...prev, done: STAGES.length, fresh: 6 } : prev));
    setLabel(`Done · ${item.name}`);
  };

  // when a run finishes, remember its answer on the queue tile
  useEffect(() => {
    if (r?.done === STAGES.length && r.resnet?.guess.prob && current) {
      const final = argmax(r.resnet.guess.prob);
      setItems((list) => list.map((it) => (it.id === current.id ? { ...it, final } : it)));
    }
  }, [r?.done]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (all: boolean) => {
    if (!items.length || running) return;
    setRunning(true);
    try {
      if (!all) await runOne(Math.min(picked, items.length - 1), `Image ${picked + 1} of ${items.length} · `);
      else
        for (let k = 0; k < items.length; k++) {
          await runOne(k, `Run all · ${k + 1} of ${items.length} · `);
          await new Promise((res) => setTimeout(res, 1200));
        }
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="lab not-prose">
      <div className="lab-top">
        <label className="lab-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), onFiles(e.dataTransfer.files))}>
          <input type="file" accept="image/*" multiple onChange={(e) => onFiles(e.target.files)} />
          <ImagePlus size={22} />
          <b>Drop up to {MAX_IMAGES} images</b>
          <em>or click to choose</em>
        </label>
        <div className="lab-btns">
          <button type="button" onClick={loadSamples} disabled={running || !samples.length}>
            <Shuffle size={15} /> Use 10 sample images
          </button>
          <button type="button" className="go" onClick={() => run(false)} disabled={running || !items.length}>
            <Play size={15} /> Run selected
          </button>
          <button type="button" onClick={() => run(true)} disabled={running || !items.length}>
            <PlayCircle size={15} /> Run all, one by one
          </button>
        </div>
      </div>

      {items.length ? (
        <div className="lab-queue">
          {items.map((it, k) => (
            <button key={it.id} type="button" className={k === picked ? 'on' : ''} onClick={() => !running && setPicked(k)} disabled={running && k !== picked}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={it.thumb} alt={it.name} />
              <em className={it.final == null ? '' : it.truth == null ? 'agree' : it.final === it.truth ? 'ok' : 'no'}>
                {it.final == null ? it.name : `→ ${NAMES[it.final]}${it.truth == null ? '' : it.final === it.truth ? ' ✓' : ' ✗'}`}
              </em>
            </button>
          ))}
        </div>
      ) : null}

      <Progress done={r?.done ?? 0} running={running} label={error ? `Error: ${error}` : label} />
      <Panel r={r} item={current} running={running} />

      <p className="lab-note">
        Runs in your browser: 13 ResNet-18s (277 MB, downloaded once and cached) and the same preprocessing as the recorded runs.
        The models only know these 10 generators, so any other picture still gets one of the 10 names.{' '}
        {cache?.done ? (
          <span>All models are cached.</span>
        ) : cache ? (
          <span>Downloading models · {mb(cache.loaded)} / {mb(cache.total)}</span>
        ) : (
          <button type="button" onClick={() => worker.current?.postMessage({ type: 'preload' })}>
            <Download size={12} /> Download all models now
          </button>
        )}
      </p>
    </div>
  );
}

function Progress({ done, running, label }: { done: number; running: boolean; label: string }) {
  const p = Math.round((100 * done) / STAGES.length);
  return (
    <div className={`lab-prog${running ? ' running' : ''}`}>
      <div className="lab-prog-top">
        <b>{label}</b>
        <em>{p}%</em>
      </div>
      <div className="lab-prog-track">
        <div className="lab-prog-fill" style={{ width: `${p}%` }} />
      </div>
      <ol>
        {STAGES.map((s, i) => (
          <li key={s} className={i < done ? 'done' : running && i === done ? 'now' : ''}>
            <span>{i + 1}</span>
            {s}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Panel({ r, item, running }: { r: Result | null; item: Item | null; running: boolean }) {
  if (!r || !item) return <div className="lab-empty">Upload up to 10 images or load the samples, then pick one and press Run.</div>;
  const truth = item.truth;
  const final = r.resnet?.guess.prob ? argmax(r.resnet.guess.prob) : undefined;
  const g = (x: Guess) => (x.prob ? { pred: argmax(x.prob), conf: Math.max(...x.prob) } : { pred: null, conf: 0 });

  const rows = (list: { view: string | null; guess: Guess }[], pixelated = false) => (
    <div className="lab-rows">
      {list.map(({ view, guess }) => {
        const { pred, conf } = g(guess);
        const t = tone(pred, truth, final);
        return (
          <div className="lab-row" key={guess.label}>
            {view ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="lab-thumb" src={view} alt="" style={pixelated ? { imageRendering: 'pixelated' } : undefined} />
            ) : (
              <span className="lab-thumb empty" />
            )}
            <span className="lab-nm">{guess.label}</span>
            <Pill pred={pred} t={t} small />
            {pred == null ? (
              <>
                <span className="lab-bar" />
                <b className="lab-pct">–</b>
              </>
            ) : (
              <Bar v={conf} t={t} />
            )}
          </div>
        );
      })}
    </div>
  );

  const votes: number[] = [];
  if (r.done >= STAGES.length) {
    if (final != null) votes.push(final);
    r.filters?.slice(1).forEach((x) => x.guess.prob && votes.push(argmax(x.guess.prob)));
    r.crops?.forEach((x) => x.guess.prob && votes.push(argmax(x.guess.prob)));
    item.probes?.forEach((p) => votes.push(p.pred));
    r.alpha?.slice(1).forEach((x) => x.prob && votes.push(argmax(x.prob)));
  }
  const ref = truth ?? final ?? 0;

  return (
    <div className="lab-cards">
      <Card i={0} r={r} running={running}>
        {r.input ? (
          <div className="lab-in">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="lab-photo" src={item.thumb} alt="" />
            <dl>
              <dt>file</dt>
              <dd>{item.name}</dd>
              <dt>size</dt>
              <dd>
                {r.input.w} × {r.input.h} px
              </dd>
              <dt>made by</dt>
              <dd>{truth != null ? <span className="lab-pill ok">{NAMES[truth]}</span> : <span className="lab-pill none">unknown</span>}</dd>
            </dl>
            {r.input.note ? <em className="lab-cap">{r.input.note}</em> : null}
          </div>
        ) : null}
      </Card>

      <Card i={1} r={r} running={running}>
        {r.resnet ? (
          <>
            <ResNetLayers active />
            <div className="lab-rn">
              <div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="lab-photo crop" src={r.resnet.view} alt="" />
                <em className="lab-cap">224 px center crop</em>
              </div>
              <div className="lab-col">
                {[...r.resnet.guess.prob!.keys()]
                  .sort((a, b) => r.resnet!.guess.prob![b] - r.resnet!.guess.prob![a])
                  .slice(0, 5)
                  .map((k) => (
                    <div className="lab-row" key={k}>
                      <span className="lab-nm">{NAMES[k]}</span>
                      <Bar v={r.resnet!.guess.prob![k]} t={k === final ? tone(k, truth, final) : 'rest'} />
                    </div>
                  ))}
                <div>
                  <Pill pred={final ?? null} t={tone(final ?? null, truth, final)} />
                </div>
              </div>
            </div>
          </>
        ) : null}
      </Card>

      <Card i={2} r={r} running={running}>
        {r.filters ? rows(r.filters) : null}
      </Card>
      <Card i={3} r={r} running={running}>
        {r.crops ? rows(r.crops, true) : null}
      </Card>

      <Card i={4} r={r} running={running} wide>
        {r.done > 4 ? (
          item.probes ? (
            <div className="lab-probes">
              {['CLIP', 'DINOv2', 'Hand-crafted'].map((fam) => (
                <div className="lab-lane" key={fam}>
                  <span className="lab-fam">{fam}</span>
                  <div className="lab-tiles">
                    {item.probes!
                      .filter((p) => p.label.startsWith(fam))
                      .map((p) => (
                        <div key={p.label} className={`lab-tile ${tone(p.pred, truth, final)}`}>
                          <em>{p.label.slice(fam.length + 1)}</em>
                          <b>{NAMES[p.pred]}</b>
                          <span>{pct(p.conf)}</span>
                        </div>
                      ))}
                  </div>
                </div>
              ))}
              <em className="lab-cap">Precomputed for this sample: CLIP and DINOv2 (≈ 220 MB) are too big to send to the browser.</em>
            </div>
          ) : (
            <div className="lab-skip">
              <b>Skipped in the browser</b>
              <p>CLIP and DINOv2 are about 220 MB, so the probes run only in the Gradio version. The samples show their precomputed results.</p>
            </div>
          )
        ) : null}
      </Card>

      <Card i={5} r={r} running={running}>
        {r.alpha ? (
          <>
            <div className="lab-alpha">
              {r.alpha.map((x, k) => {
                const p = x.prob![ref];
                const pred = argmax(x.prob!);
                return (
                  <div className="lab-acol" key={ALPHA_ROWS[k].label}>
                    <div className="lab-abar">
                      <i className={truth != null ? 'ok' : 'agree'} style={{ height: `${Math.max(3, Math.round(p * 100))}%` }} />
                    </div>
                    <b>{pct(p)}</b>
                    <Pill pred={pred} t={tone(pred, truth, final)} small />
                    <em>{x.label}</em>
                  </div>
                );
              })}
            </div>
            <em className="lab-cap">
              bar = confidence in {truth != null ? 'the real source' : 'the final answer'} ({NAMES[ref]}) as the training prompts get tied to generators
            </em>
          </>
        ) : null}
      </Card>

      <Card i={6} r={r} running={running}>
        {r.done >= STAGES.length && final != null ? (
          <div className="lab-final">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="lab-photo" src={item.thumb} alt="" />
            <div>
              <em>final answer (ResNet-18, α = 0)</em>
              <strong>{NAMES[final]}</strong>
              <div className="lab-meta">
                <span>{pct(Math.max(...r.resnet!.guess.prob!))} confident</span>
                <span>
                  {votes.filter((v) => v === final).length} / {votes.length} models agree
                </span>
                {truth == null ? (
                  <span className="lab-pill none">source unknown</span>
                ) : final === truth ? (
                  <span className="lab-pill ok">
                    correct
                    <Tick />
                  </span>
                ) : (
                  <span className="lab-pill no">
                    really {NAMES[truth]}
                    <Cross />
                  </span>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
