'use client';

/* HTML figures for the demo site. Every figure is laid out on a fixed design canvas (like the live
   animations in public/slide-assets) and scaled to the column width, so all pictures share one look:
   Google Sans, the same ink / blue / violet / green / red tokens, rounded photos, pill badges.
   Figures with real per-image results take an image from a Picker above the card (components/pool.tsx);
   Pause / Restart sit under the card so they never cover the picture. */

import Link from 'next/link';
import { Pause, Play, RotateCcw } from 'lucide-react';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { argmax, Picker, shuffled, src, usePool, type SeenItem } from './pool';

export const C = {
  ink: '#1f2430',
  sub: '#6b7280',
  line: '#d9dde4',
  track: '#f1f2f5',
  blue: '#3b82f6',
  violet: '#8b5cf6',
  green: '#16a34a',
  red: '#dc2626',
};

const img = (id: string) => `/web/img/${id}.jpg`;

/* ───────── controls under a card (shared with VizFrame) ───────── */

export function Foot({ caption, paused, onToggle, onRestart }: { caption?: string; paused: boolean; onToggle: () => void; onRestart: () => void }) {
  return (
    <div className="fig-foot">
      <figcaption className="fig-cap">{caption}</figcaption>
      <div className="fig-ctrl">
        <button type="button" onClick={onToggle}>
          {paused ? <Play size={13} /> : <Pause size={13} />}
          {paused ? 'Resume' : 'Pause'}
        </button>
        <button type="button" onClick={onRestart}>
          <RotateCcw size={13} />
          Restart
        </button>
      </div>
    </div>
  );
}

/* ───────── stage: fixed canvas, scaled to fit, animations start when it scrolls into view ───────── */

const StageCtx = createContext({ on: false, paused: false });
const useOn = () => useContext(StageCtx).on;
const useRunning = () => {
  const { on, paused } = useContext(StageCtx);
  return on && !paused;
};

export function Stage({
  w,
  h,
  caption,
  top,
  replay = '',
  children,
}: {
  w: number;
  h: number;
  caption?: string;
  top?: ReactNode; // e.g. a Picker, shown above the card
  replay?: string; // changing it replays the entrance animation (new picked image)
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0);
  const [on, setOn] = useState(false);
  const [run, setRun] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setK(el.clientWidth / w));
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) setOn(true);
      },
      { threshold: 0.3 },
    );
    ro.observe(el);
    io.observe(el);
    return () => {
      ro.disconnect();
      io.disconnect();
    };
  }, [w]);

  // SMIL motion (the beads on wires) is paused separately from CSS animations
  useEffect(() => {
    box.current?.querySelectorAll('svg').forEach((s) => (paused ? s.pauseAnimations() : s.unpauseAnimations()));
  }, [paused, run, replay]);

  return (
    <figure className="fig not-prose">
      {top}
      <div ref={box} className="fig-card" style={{ aspectRatio: `${w} / ${h}` }}>
        <div
          key={`${run}-${replay}`}
          className={`fig-stage${on ? ' in' : ''}${paused ? ' paused' : ''}`}
          style={{ width: w, height: h, transform: `scale(${k})`, visibility: k ? 'visible' : 'hidden' }}
        >
          <StageCtx.Provider value={{ on, paused }}>{children}</StageCtx.Provider>
        </div>
      </div>
      <Foot
        caption={caption}
        paused={paused}
        onToggle={() => setPaused((p) => !p)}
        onRestart={() => {
          setPaused(false);
          setRun((r) => r + 1);
        }}
      />
    </figure>
  );
}

/* ───────── small building blocks (all positions in canvas pixels) ───────── */

type Anim = 'up' | 'pop' | 'fade' | 'grow';

function El({
  x,
  y,
  w,
  h,
  a,
  d = 0,
  className = '',
  style,
  children,
}: {
  x: number;
  y: number;
  w?: number;
  h?: number;
  a?: Anim;
  d?: number;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  return (
    <div
      className={`abs ${a ? `a-${a}` : ''} ${className}`}
      style={{ left: x, top: y, width: w, height: h, ['--d' as string]: `${d}ms`, ...style }}
    >
      {children}
    </div>
  );
}

/* text centred on x (or right-aligned to x) */
function T({
  x,
  y,
  w = 320,
  size = 16,
  color = C.ink,
  weight = 400,
  align = 'center',
  a,
  d,
  children,
}: {
  x: number;
  y: number;
  w?: number;
  size?: number;
  color?: string;
  weight?: number;
  align?: 'center' | 'right' | 'left';
  a?: Anim;
  d?: number;
  children: ReactNode;
}) {
  const left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  return (
    <El x={left} y={y} w={w} a={a} d={d} style={{ fontSize: size, color, fontWeight: weight, textAlign: align, whiteSpace: 'nowrap' }}>
      {children}
    </El>
  );
}

function Photo({ id, url, x, y, s, r = 14, a = 'up', d = 0 }: { id?: string; url?: string; x: number; y: number; s: number; r?: number; a?: Anim; d?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url ?? img(id!)}
      alt=""
      className={`abs fig-photo a-${a}`}
      style={{ left: x, top: y, width: s, height: s, borderRadius: r, ['--d' as string]: `${d}ms` }}
    />
  );
}

const Icon = ({ ok, size = 16 }: { ok: boolean; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
    <path d={ok ? 'M20 6 9 17l-5-5' : 'M18 6 6 18M6 6l12 12'} />
  </svg>
);

/* round ✓ / ✗ badge: did the model get this one image right? */
const Mark = ({ x, y, ok, size = 24, a = 'pop', d = 0 }: { x: number; y: number; ok: boolean; size?: number; a?: Anim; d?: number }) => (
  <El x={x} y={y} w={size} h={size} a={a} d={d} className={`fig-mark ${ok ? 'ok' : 'no'}`}>
    <Icon ok={ok} size={size * 0.55} />
  </El>
);

/* number that counts up once the figure is on screen */
function Count({ to, d = 0, dur = 900 }: { to: number; d?: number; dur?: number }) {
  const on = useOn();
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!on) return;
    let raf = 0;
    const t0 = performance.now() + d;
    const tick = (now: number) => {
      const u = Math.max(0, Math.min(1, (now - t0) / dur));
      setV(Math.round(to * (1 - (1 - u) ** 3)));
      if (u < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [on, to, d, dur]);
  return <>{v.toLocaleString('en-US')}</>;
}

/* SVG connector that draws itself, with light beads running along it */
function Wire({ d, delay = 0, beads = 0, color = 'url(#figGrad)' }: { d: string; delay?: number; beads?: number; color?: string }) {
  const on = useOn();
  return (
    <>
      <path d={d} fill="none" stroke={C.line} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
      <path
        d={d}
        pathLength={1}
        className="a-draw"
        style={{ ['--d' as string]: `${delay}ms` }}
        fill="none"
        stroke={color}
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {on && beads ? (
        <g className="a-fade" style={{ ['--d' as string]: `${delay + 700}ms` }}>
          {Array.from({ length: beads }, (_, i) => (
            <circle key={i} r={4.5} fill={C.violet}>
              <animateMotion dur="1.8s" repeatCount="indefinite" path={d} begin={`${-(i * 1.8) / beads}s`} />
            </circle>
          ))}
        </g>
      ) : null}
    </>
  );
}

function Svg({ w, h, children }: { w: number; h: number; children: ReactNode }) {
  return (
    <svg className="abs" width={w} height={h} style={{ left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}>
      <defs>
        <linearGradient id="figGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={C.blue} />
          <stop offset="1" stopColor={C.violet} />
        </linearGradient>
      </defs>
      {children}
    </svg>
  );
}

const GENS = [
  ['sd_3', 'SD 3'],
  ['sdxl', 'SDXL'],
  ['flux_1', 'Flux.1'],
  ['pixart_alpha', 'PixArt-α'],
  ['kandinsky', 'Kandinsky'],
  ['kolors', 'Kolors'],
  ['if', 'IF'],
  ['sd_cascade', 'SD Cascade'],
  ['lumina', 'Lumina'],
  ['hyper_sd', 'Hyper-SD'],
] as const;

/* blue at α = 0 → red at α = 1 */
const alphaColor = (a: number) => {
  const from = [59, 130, 246], to = [220, 38, 38];
  return `rgb(${from.map((v, i) => Math.round(v + (to[i] - v) * a)).join(',')})`;
};

/* ───────── overview: the question, centred ───────── */

export function Question({ children }: { children: string }) {
  const words = children.split(' ');
  return (
    <div className="fig-hero not-prose">
      <h1>
        {words.map((word, i) => (
          <span key={i} style={{ ['--d' as string]: `${i * 90}ms` }}>
            {word}{' '}
          </span>
        ))}
      </h1>
    </div>
  );
}

/* ───────── data: one prompt from all ten generators ───────── */

export function GeneratorGrid({ caption }: { caption?: string }) {
  const S = 104, G = 12, X0 = (1200 - (10 * S + 9 * G)) / 2;
  return (
    <Stage w={1200} h={330} caption={caption}>
      <T x={600} y={18} size={22} weight={700} a="fade">One prompt, 10 generators</T>
      <T x={600} y={52} size={15} color={C.sub} a="fade" d={100}>
        the same prompt drawn by every model · DRAGON · 1024 × 1024
      </T>
      {GENS.map(([key, name], k) => {
        const x = X0 + k * (S + G);
        return (
          <div key={key}>
            <Photo id={`${key}_60_8_train`} x={x} y={100} s={S} d={200 + k * 70} />
            <T x={x + S / 2} y={216} w={S + G} size={15} weight={600} a="fade" d={400 + k * 70}>
              {name}
            </T>
          </div>
        );
      })}
      <El x={0} y={266} w={1200} a="pop" d={1300} className="fig-row">
        <span className="fig-pill solid">10 classes</span>
        <span style={{ color: C.sub, fontSize: 20 }}>→</span>
        <span className="fig-pill blue">chance = 10%</span>
      </El>
    </Stage>
  );
}

/* ───────── data: how the images are split ───────── */

type Tone = 'grey' | 'violet' | 'green' | 'blue' | 'dashed';

function SplitCard({ x, y, w, h, tone, title, count, note, d }: { x: number; y: number; w: number; h: number; tone: Tone; title: string; count: number; note: string; d: number }) {
  return (
    <El x={x} y={y} w={w} h={h} a="pop" d={d} className={`fig-split ${tone}`}>
      <b>{title}</b>
      <strong>
        <Count to={count} d={d} />
      </strong>
      <em>{note}</em>
    </El>
  );
}

export function SplitTree({ caption }: { caption?: string }) {
  const o = 20; // shift so the tree sits in the middle
  return (
    <Stage w={1200} h={540} caption={caption}>
      <Svg w={1200} h={540}>
        <Wire d={`M${600} 84 V112 H${310 + o} V146`} delay={300} />
        <Wire d={`M${600} 112 H${780 + o} V146`} delay={300} />
        <Wire d={`M${780 + o} 206 V232 H${670 + o} V262`} delay={950} />
        <Wire d={`M${780 + o} 232 H${890 + o} V262`} delay={950} />
        <Wire d={`M${890 + o} 382 V412`} delay={1550} />
      </Svg>
      <El x={300} y={20} w={600} h={64} a="pop" className="fig-dark">
        100 prompts <i>×</i> 10 generators <i>×</i> 10 images
      </El>
      <SplitCard x={160 + o} y={146} w={300} h={120} tone="grey" title="Validation" count={2000} note="20 prompts" d={650} />
      <El x={560 + o} y={146} w={440} h={60} a="pop" d={650} className="fig-split plain">
        other 80 prompts
      </El>
      <SplitCard x={570 + o} y={262} w={200} h={120} tone="violet" title="Train" count={640} note="64 per generator" d={1250} />
      <SplitCard x={790 + o} y={262} w={200} h={120} tone="green" title="Balanced-seen" count={1600} note="images 8–9" d={1350} />
      <SplitCard x={790 + o} y={412} w={200} h={110} tone="blue" title="Confounded-seen" count={160} note="own-prompt subset" d={1800} />
      <SplitCard x={160 + o} y={402} w={300} h={120} tone="dashed" title="Novel-prompt" count={3000} note="300 unseen prompts" d={2000} />
    </Stage>
  );
}

/* ───────── data: α from 0 to 1, real training samples redrawn at every step ───────── */

export function AlphaGrid({ caption }: { caption?: string }) {
  return (
    <Stage w={1200} h={600} caption={caption}>
      <AlphaBody />
    </Stage>
  );
}

function AlphaBody() {
  const pool = usePool();
  const running = useRunning();
  const [k, setK] = useState(0); // which α
  const [tick, setTick] = useState(0);
  const [view, setView] = useState<{ gens: number[]; cells: { id: string; home: boolean }[][] } | null>(null);

  // redraw: four random generators, six random training images each
  useEffect(() => {
    if (!pool) return;
    const gens = shuffled([...Array(10).keys()]).slice(0, 4).sort((a, b) => a - b);
    setView({ gens, cells: gens.map((g) => shuffled(pool.alpha[k].samples[g]).slice(0, 6)) });
  }, [pool, k, tick]);

  // step through α on its own
  useEffect(() => {
    if (!running || !pool) return;
    const id = setTimeout(() => setK((v) => (v + 1) % pool.alpha.length), 3400);
    return () => clearTimeout(id);
  }, [running, pool, k, tick]);

  if (!pool || !view) return null;
  const A = pool.alpha[k], col = alphaColor(A.alpha);
  const S = 100, G = 12, GX = 190, GY = 92;

  return (
    <>
      <El x={600 - 330} y={16} w={660} h={44} a="fade" className="fig-alpha">
        <span>α</span>
        {pool.alpha.map((x, i) => (
          <button
            key={x.alpha}
            type="button"
            className={i === k ? 'on' : ''}
            style={i === k ? { background: alphaColor(x.alpha) } : undefined}
            onClick={() => {
              setK(i);
              setTick((t) => t + 1);
            }}
          >
            {x.alpha}
          </button>
        ))}
      </El>

      {view.gens.map((g, r) => (
        <div key={`${k}-${tick}-${g}`}>
          <T x={GX - 18} y={GY + r * (S + G) + S / 2 - 12} w={140} size={18} weight={700} align="right" a="fade">
            {pool.names[g]}
          </T>
          {view.cells[r].map((c, j) => (
            <El key={c.id} x={GX + j * (S + G)} y={GY + r * (S + G)} w={S} h={S} a="pop" d={(r * 6 + j) * 30} className={`fig-tile${c.home ? ' home' : ''}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src('alpha', c.id)} alt="" />
            </El>
          ))}
        </div>
      ))}
      <El x={GX} y={GY + 4 * (S + G) + 6} w={6 * (S + G)} className="fig-legend">
        <i className="home" /> own prompt
        <i /> shared prompt
      </El>

      {/* right: real share of own-prompt images per generator (rows) and prompt owner (columns) */}
      <El x={905} y={92} w={240} h={240} className="fig-matrix">
        {A.matrix.flatMap((row, gi) =>
          row.map((v, j) => (
            <i key={`${gi}-${j}`} style={{ background: col, opacity: 0.07 + 0.93 * Math.min(1, v * 1.4), transitionDelay: `${(gi + j) * 15}ms` }} />
          )),
        )}
      </El>
      <T x={888} y={200} w={120} size={13} color={C.sub}>
        <span style={{ display: 'inline-block', transform: 'rotate(-90deg)' }}>generator</span>
      </T>
      <T x={1025} y={340} size={13} color={C.sub}>prompt owner</T>
      <T x={1025} y={384} size={52} weight={700} color={col}>
        {Math.round(A.homeShare * 100)}%
      </T>
      <T x={1025} y={450} size={15} color={C.sub}>own-prompt images</T>
    </>
  );
}

/* ───────── methods: the whole pipeline in four steps ───────── */

function Chip({ href, title, note }: { href: string; title: string; note: string }) {
  return (
    <Link href={href} className="fig-chip">
      <b>
        {title} <span>→</span>
      </b>
      <em>{note}</em>
    </Link>
  );
}

export function MethodMap({ caption }: { caption?: string }) {
  const W = 236, G = 58, X0 = (1200 - (4 * W + 3 * G)) / 2, Y = 66, H = 250;
  const xs = [0, 1, 2, 3].map((k) => X0 + k * (W + G));
  const steps = ['Data', 'Transform', 'Model', 'Test'];
  return (
    <Stage w={1200} h={340} caption={caption}>
      <Svg w={1200} h={340}>
        {[0, 1, 2].map((k) => (
          <Wire key={k} d={`M${xs[k] + W + 4} ${Y + H / 2} H${xs[k + 1] - 4}`} delay={500 + k * 350} beads={2} />
        ))}
      </Svg>
      {steps.map((s, k) => (
        <El key={s} x={xs[k]} y={18} w={W} a="fade" d={k * 350} className="fig-step">
          <span>{k + 1}</span>
          {s}
        </El>
      ))}

      <El x={xs[0]} y={Y} w={W} h={H} a="pop" d={0} className="fig-panel">
        <div className="fig-thumbs">
          {['sd_3_2_8_train', 'sdxl_2_8_train', 'flux_1_2_8_train'].map((id) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={id} src={img(id)} alt="" />
          ))}
        </div>
        <b>10 generators</b>
        <em>α ∈ {'{'}0, .25, .5, .75, 1{'}'} · 3 seeds</em>
        <em>640 training images</em>
      </El>

      <El x={xs[1]} y={Y} w={W} h={H} a="pop" d={350} className="fig-panel">
        <Chip href="/methods/filters" title="Filters" note="gray · high-pass · blur" />
        <Chip href="/methods/crops" title="Crops" note="224 · 64 · 32 px" />
      </El>

      <El x={xs[2]} y={Y} w={W} h={H} a="pop" d={700} className="fig-panel">
        <Chip href="/methods/resnet" title="ResNet" note="ResNet-18, all layers fine-tuned" />
        <Chip href="/methods/probes" title="Probes" note="frozen CLIP · DINOv2 + linear" />
      </El>

      <El x={xs[3]} y={Y} w={W} h={H} a="pop" d={1050} className="fig-panel">
        {[
          ['Confounded-seen', 160, 'blue'],
          ['Balanced-seen', 1600, 'green'],
          ['Novel-prompt', 3000, 'grey'],
        ].map(([name, n, tone]) => (
          <div key={name as string} className={`fig-test ${tone}`}>
            <b>{name}</b>
            <em>
              <Count to={n as number} d={1100} /> images
            </em>
          </div>
        ))}
      </El>
    </Stage>
  );
}

/* ───────── methods: shrinking the crop, on a picked image ───────── */

const CROPS = [
  { side: 224, label: '224 crop', acc: 77.7 },
  { side: 64, label: '64 crop', acc: 37.0 },
  { side: 32, label: '32 crop', acc: 21.8 },
  { side: 1024, label: 'Resize to 224', acc: 69.0 },
];

export function CropFlow({ caption }: { caption?: string }) {
  const pool = usePool();
  const [item, setItem] = useState<SeenItem | null>(null);
  return (
    <Stage
      w={1200}
      h={470}
      caption={caption}
      replay={item?.id}
      top={pool ? <Picker items={pool.seen} names={pool.names} dir="seen" value={item?.id} onPick={setItem} /> : null}
    >
      {item ? <CropBody item={item} /> : null}
    </Stage>
  );
}

function CropBody({ item }: { item: SeenItem }) {
  const running = useRunning();
  const [step, setStep] = useState(-1);
  const [side, setSide] = useState(1024);
  const canvas = useRef<HTMLCanvasElement>(null);
  const thumbs = useRef<(HTMLCanvasElement | null)[]>([]);
  const pics = useRef<{ mid: HTMLImageElement; tile: HTMLImageElement } | null>(null);
  const sideRef = useRef(1024);

  const L = 340, IX = 24, IY = 62, VX = 420, VY = 62;

  // step through the four crops, then start over
  useEffect(() => {
    if (!running) return;
    const id = setTimeout(() => setStep((s) => (s + 1) % CROPS.length), step < 0 ? 500 : 2600);
    return () => clearTimeout(id);
  }, [running, step]);

  // glide the crop box to the new size (geometric, so small crops do not jump)
  useEffect(() => {
    if (step < 0) return;
    const from = sideRef.current, to = CROPS[step].side;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const u = Math.min(1, (now - t0) / 700), e = u * u * (3 - 2 * u);
      const v = from * (to / from) ** e;
      sideRef.current = v;
      setSide(v);
      if (u < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [step]);

  /* what the model sees: crop `side` px from the centre of the 1024 px image, resize to 224 if larger,
     shown blown up. Crops up to 224 px come from the native-resolution centre tile. */
  const render = (cv: HTMLCanvasElement | null, side: number) => {
    const p = pics.current;
    if (!cv || !p || !p.mid.complete || !p.tile.complete) return;
    const s = Math.max(8, Math.min(1024, side));
    const n = Math.round(Math.min(224, s));
    const off = document.createElement('canvas');
    off.width = off.height = n;
    const o = off.getContext('2d')!;
    o.imageSmoothingQuality = 'high';
    if (s <= 224) o.drawImage(p.tile, (224 - s) / 2, (224 - s) / 2, s, s, 0, 0, n, n);
    else {
      const k = p.mid.naturalWidth / 1024;
      o.drawImage(p.mid, ((1024 - s) / 2) * k, ((1024 - s) / 2) * k, s * k, s * k, 0, 0, n, n);
    }
    const g = cv.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, cv.width, cv.height);
    g.drawImage(off, 0, 0, cv.width, cv.height);
  };
  const draw = () => render(canvas.current, sideRef.current);
  // one small copy of the model input for every crop size, like a contact sheet
  const drawThumbs = () => CROPS.forEach((c, k) => render(thumbs.current[k], c.side));

  useEffect(() => {
    const mid = new Image(), tile = new Image();
    mid.onload = tile.onload = () => {
      draw();
      drawThumbs();
    };
    mid.src = src('seen', item.id);
    tile.src = src('seen', item.id, '_c');
    pics.current = { mid, tile };
  }, [item.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(draw, [side]); // eslint-disable-line react-hooks/exhaustive-deps

  const box = (Math.min(1024, side) / 1024) * L;
  const bx = IX + (L - box) / 2, by = IY + (L - box) / 2;
  const n = Math.round(Math.min(224, side));

  return (
    <>
      <T x={IX + L / 2} y={20} size={18} weight={700} a="fade">1024 px image</T>
      <T x={VX + L / 2} y={20} size={18} weight={700} a="fade" d={100}>Model input</T>
      <T x={990} y={20} size={18} weight={700} a="fade" d={200}>Accuracy</T>

      <Photo url={src('seen', item.id)} x={IX} y={IY} s={L} />
      <El x={bx} y={by} w={box} h={box} className="fig-cropmark" style={{ opacity: step < 0 ? 0 : 1 }} />
      <Svg w={1200} h={470}>
        <g stroke="#ef4444" strokeWidth={1.5} opacity={step < 0 ? 0 : 0.55}>
          <line x1={bx + box} y1={by} x2={VX} y2={VY} />
          <line x1={bx + box} y1={by + box} x2={VX} y2={VY + L} />
        </g>
      </Svg>
      <El x={VX} y={VY} w={L} h={L} a="up" d={150} className="fig-view">
        <canvas ref={canvas} width={L * 2} height={L * 2} />
      </El>
      <T x={VX + L / 2} y={VY + L + 14} size={15} color={C.sub}>
        {step < 0 ? '' : `${n} × ${n} px`}
      </T>

      {CROPS.map((c, k) => {
        const done = step >= k;
        const tone = c.acc < 50 ? C.red : C.blue;
        const y = 56 + k * 98;
        return (
          <div key={c.label}>
            <El x={792} y={y - 4} w={396} h={94} className={`fig-hi${step === k ? ' on' : ''}`} />
            <El x={802} y={y + 2} w={82} h={82} className={`fig-thumb${done ? ' done' : ''}${step === k ? ' on' : ''}`}>
              <canvas ref={(el) => void (thumbs.current[k] = el)} width={164} height={164} />
            </El>
            <T x={900} y={y + 10} w={200} size={17} weight={700} align="left" a="fade" d={250 + k * 80}>
              {c.label}
            </T>
            {done ? <Mark x={1150} y={y + 7} ok={item.crop[k] === item.true} /> : null}
            <El x={900} y={y + 42} w={190} h={22} a="fade" d={250 + k * 80} className="fig-track">
              <i style={{ width: done ? `${c.acc}%` : 0, background: tone }} />
              <span style={{ left: '10%' }} />
            </El>
            <T x={1176} y={y + 39} w={80} size={20} weight={700} align="right" color={tone}>
              {done ? `${c.acc.toFixed(1)}%` : ''}
            </T>
          </div>
        );
      })}
    </>
  );
}

/* ───────── shortcut: fingerprint vs. content shortcut, for a picked class ───────── */

export function TwoWays({ caption }: { caption?: string }) {
  const pool = usePool();
  const [item, setItem] = useState<SeenItem | null>(null);
  return (
    <Stage
      w={1200}
      h={340}
      caption={caption}
      replay={item?.id}
      top={pool ? <Picker items={pool.seen} names={pool.names} dir="seen" value={item?.id} onPick={setItem} /> : null}
    >
      {pool && item ? <TwoWaysBody item={item} pool={pool} /> : null}
    </Stage>
  );
}

function TwoWaysBody({ item, pool }: { item: SeenItem; pool: NonNullable<ReturnType<typeof usePool>> }) {
  // the picked image plus two other generators drawing the same prompt
  const [three] = useState(() => [item, ...shuffled(pool.seen.filter((x) => x.prompt === item.prompt && x.id !== item.id)).slice(0, 2)]);
  const cls = pool.classes[String(item.prompt)];
  const S = 160, LX = 300 - (3 * S + 2 * 20) / 2;
  const R = 115, RX = 630;
  return (
    <>
      <El x={599} y={20} w={2} h={300} a="fade" d={200} style={{ background: C.line }} />

      <T x={300} y={10} size={26} weight={700} color={C.blue} a="fade">Fingerprint</T>
      <T x={300} y={50} size={15} color={C.sub} a="fade" d={100}>same prompt, different traces</T>
      {three.map((x, k) => (
        <div key={x.id}>
          <Photo url={src('seen', x.id)} x={LX + k * (S + 20)} y={92} s={S} d={200 + k * 120} />
          <El x={LX + k * (S + 20)} y={270} w={S} a="pop" d={700 + k * 120} className="fig-row">
            <span className="fig-pill blue">{pool.names[x.true]}</span>
          </El>
        </div>
      ))}

      <T x={900} y={10} size={26} weight={700} color={C.red} a="fade" d={900}>Shortcut</T>
      <T x={900} y={50} size={15} color={C.sub} a="fade" d={1000}>at α = 1, the content gives it away</T>
      {cls.train.map((id, k) => (
        <Photo key={id} url={src('seen', id, '_t')} x={RX + k * (R + 10)} y={116} s={R} d={1100 + k * 120} />
      ))}
      <Svg w={1200} h={340}>
        <path d="M1012 174 H1062" pathLength={1} className="a-draw" style={{ ['--d' as string]: '1600ms' }} stroke={C.red} strokeWidth={4} strokeLinecap="round" fill="none" />
        <path d="M1050 162 L1064 174 L1050 186" pathLength={1} className="a-draw" style={{ ['--d' as string]: '1900ms' }} stroke={C.red} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
      <El x={1072} y={150} w={116} h={48} a="pop" d={2000} className="fig-verdict no" style={{ fontSize: pool.names[cls.home].length > 8 ? 15 : 19 }}>
        {pool.names[cls.home]}
      </El>
      <T x={RX + (3 * R + 20) / 2} y={248} size={16} color={C.sub} a="fade" d={2200}>
        only {pool.names[cls.home]} drew “{cls.name}”
      </T>
    </>
  );
}

/* ───────── shortcut: one image, five models (α = 0 … 1) ───────── */

export function AlphaSweep({ caption }: { caption?: string }) {
  const pool = usePool();
  const [item, setItem] = useState<SeenItem | null>(null);
  // prefer images where the α = 1 model names the prompt's owner instead of the real source
  const follows = (x: SeenItem) => x.true !== x.home && argmax(x.sweep[4]) === x.home;
  const items = useMemo(() => (pool ? pool.seen.filter((x) => x.true !== x.home) : []), [pool]);
  return (
    <Stage
      w={1200}
      h={500}
      caption={caption}
      replay={item?.id}
      top={
        pool ? (
          <Picker items={items} names={pool.names} dir="seen" value={item?.id} onPick={setItem} prefer={follows} />
        ) : null
      }
    >
      {pool && item ? <SweepBody item={item} pool={pool} /> : null}
    </Stage>
  );
}

function SweepBody({ item, pool }: { item: SeenItem; pool: NonNullable<ReturnType<typeof usePool>> }) {
  const BASE = 410, HMAX = 280, X0 = 455, STEP = 160, BW = 46;
  const cols = pool.alphas.map((a, k) => {
    const p = item.sweep[k], pred = argmax(p);
    return { a, cx: X0 + k * STEP, t: p[item.true], h: p[item.home], pred };
  });
  const line = (key: 't' | 'h', dx: number) => cols.map((c) => `${c.cx + dx},${BASE - c[key] * HMAX}`).join(' ');
  const cls = pool.classes[String(item.prompt)];

  return (
    <>
      <Photo url={src('seen', item.id)} x={30} y={30} s={270} />
      <El x={30} y={320} w={270} a="fade" d={300} className="fig-who ok">
        <em>made by</em>
        <b>{pool.names[item.true]}</b>
      </El>
      <El x={30} y={384} w={270} a="fade" d={450} className="fig-who no">
        <em>owns “{cls.name}”</em>
        <b>{pool.names[item.home]}</b>
      </El>

      <Svg w={1200} h={500}>
        <line x1={X0 - 90} x2={X0 + 4 * STEP + 90} y1={BASE + 0.5} y2={BASE + 0.5} stroke={C.line} strokeWidth={2} />
        <polyline points={line('t', -BW / 2 - 4)} fill="none" stroke={C.green} strokeWidth={2.5} strokeDasharray="1" pathLength={1} className="a-draw" style={{ ['--d' as string]: '1800ms', opacity: 0.6 }} />
        <polyline points={line('h', BW / 2 + 4)} fill="none" stroke={C.red} strokeWidth={2.5} strokeDasharray="1" pathLength={1} className="a-draw" style={{ ['--d' as string]: '1800ms', opacity: 0.6 }} />
      </Svg>

      {cols.map((c, k) => {
        const d = 400 + k * 260;
        const tone = c.pred === item.true ? 'ok' : c.pred === item.home ? 'no' : 'other';
        return (
          <div key={c.a}>
            <El x={c.cx - 72} y={22} w={144} h={40} a="pop" d={d + 250} className={`fig-verdict ${tone}`} style={{ fontSize: 16 }}>
              {pool.names[c.pred]}
            </El>
            {[
              ['t', c.t, C.green, -BW / 2 - 4],
              ['h', c.h, C.red, BW / 2 + 4],
            ].map(([key, v, color, dx]) => (
              <div key={key as string}>
                <El
                  x={c.cx + (dx as number) - BW / 2}
                  y={BASE - Math.max(3, (v as number) * HMAX)}
                  w={BW}
                  h={Math.max(3, (v as number) * HMAX)}
                  a="grow"
                  d={d}
                  className="fig-bar"
                  style={{ background: color as string }}
                />
                <T x={c.cx + (dx as number)} y={BASE - Math.max(3, (v as number) * HMAX) - 22} w={60} size={14} weight={700} color={color as string} a="fade" d={d + 200}>
                  {Math.round((v as number) * 100)}%
                </T>
              </div>
            ))}
            <T x={c.cx} y={BASE + 14} w={120} size={18} weight={700} a="fade" d={d}>
              α = {c.a}
            </T>
          </div>
        );
      })}
    </>
  );
}

/* ───────── shortcut: accuracy of the three test sets as α grows ───────── */

export function AccuracyCurve({ caption }: { caption?: string }) {
  const pool = usePool();
  return (
    <Stage w={1200} h={440} caption={caption}>
      {pool ? <CurveBody pool={pool} /> : null}
    </Stage>
  );
}

function CurveBody({ pool }: { pool: NonNullable<ReturnType<typeof usePool>> }) {
  const X0 = 150, X1 = 940, Y0 = 380, Y1 = 40, LO = 40, HI = 100;
  const x = (a: number) => X0 + a * (X1 - X0);
  const y = (v: number) => Y0 - ((v - LO) / (HI - LO)) * (Y0 - Y1);
  const series = [
    { key: 'test_confounded', name: 'Confounded-seen', color: C.blue },
    { key: 'test_clean_seen', name: 'Balanced-seen', color: C.green },
    { key: 'test_novel', name: 'Novel-prompt', color: '#6b7280' },
  ] as const;
  // end labels, pushed at least 30 px apart so close lines stay readable
  const ends = series
    .map((s) => ({ ...s, last: pool.curve[s.key][4].mean, y: y(pool.curve[s.key][4].mean) }))
    .sort((a, b) => a.y - b.y);
  ends.forEach((e, i) => {
    if (i > 0) e.y = Math.max(e.y, ends[i - 1].y + 30);
  });
  return (
    <>
      <Svg w={1200} h={440}>
        {[50, 60, 70, 80, 90, 100].map((v) => (
          <line key={v} x1={X0 - 10} x2={X1 + 10} y1={y(v)} y2={y(v)} stroke="#eef0f4" strokeWidth={1.5} />
        ))}
        {series.map((s, i) => (
          <polyline
            key={s.key}
            points={pool.curve[s.key].map((p, k) => `${x(pool.alphas[k])},${y(p.mean)}`).join(' ')}
            fill="none"
            stroke={s.color}
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            className="a-draw"
            style={{ ['--d' as string]: `${200 + i * 300}ms`, animationDuration: '1.4s' }}
          />
        ))}
      </Svg>
      {[50, 60, 70, 80, 90, 100].map((v) => (
        <T key={v} x={X0 - 22} y={y(v) - 9} w={50} size={13} color={C.sub} align="right">
          {v}%
        </T>
      ))}
      {pool.alphas.map((a) => (
        <T key={a} x={x(a)} y={Y0 + 16} w={80} size={17} weight={700}>
          α = {a}
        </T>
      ))}
      {series.map((s, i) =>
        pool.curve[s.key].map((p, k) => (
          <El key={`${s.key}-${k}`} x={x(pool.alphas[k]) - 7} y={y(p.mean) - 7} w={14} h={14} a="pop" d={200 + i * 300 + k * 260} className="fig-dot" style={{ borderColor: s.color }} />
        )),
      )}
      {ends.map((e, i) => (
        <El key={e.key} x={X1 + 24} y={e.y - 13} w={190} a="fade" d={1500 + i * 300} className="fig-end" style={{ color: e.color }}>
          <b>{e.last.toFixed(1)}</b> {e.name}
        </El>
      ))}
    </>
  );
}
