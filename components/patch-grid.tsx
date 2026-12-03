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

type Mode = 'patches' | 'occlusion';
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
  }

  async function run() {
    if (!pick || busy) return;
    reset();
    setBusy(true);
    const blob = typeof pick.src === 'string' ? await (await fetch(pick.src)).blob() : pick.src;
    const img = await decode(blob);
    job.current += 1;
    const message =
      mode === 'patches'
        ? { type: 'run', job: job.current, w: img.w, h: img.h, data: img.data.buffer, grid }
        : { type: 'occlude', job: job.current, w: img.w, h: img.h, data: img.data.buffer, grid, probe, truth: pick.truth };
    worker.current!.postMessage(message, [img.data.buffer]);
  }

  const truth = pick?.truth ?? null;
  const gridChoices = mode === 'patches' ? [3, 4, 5] : [4, 6, 8];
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
          ] as [Mode, string][]
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            className={m === mode ? 'on' : ''}
            disabled={busy}
            onClick={() => {
              setMode(m);
              setGrid(m === 'patches' ? 4 : 6);
              reset();
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="pg-bar">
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

      <div className="pg-panels">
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
          {mode === 'patches' ? (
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
.pg-heat { transition:background-color .25s; }
.pg-heat.wait { background:rgba(15,18,24,.3); }
.pg-score { display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap; padding:9px 12px; border-top:1px solid #eceef2; font-size:13px; color:#4b5563; }
.pg-score b.ok { color:#16a34a; } .pg-score b.no { color:#dc2626; }
      `}</style>
    </figure>
  );
}

/** Red where removing the region hurt the true class, blue where it helped. */
function heatColor(drop: number, peak: number) {
  const t = Math.max(-1, Math.min(1, drop / peak));
  return t >= 0
    ? `rgba(220, 38, 38, ${(0.08 + 0.62 * t).toFixed(3)})`
    : `rgba(37, 99, 235, ${(0.08 + 0.62 * -t).toFixed(3)})`;
}
