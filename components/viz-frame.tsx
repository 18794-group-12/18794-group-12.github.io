'use client';

/* One of the live HTML animations in public/slide-assets, shown in the same card as the other figures.
   The aspect ratio matches the animation's own view (see stageFrame calls in batches.js / flows.js),
   so it fills the card with no empty bands. Pause / Restart and the picked image are sent to the
   frame with postMessage (see embed.html). */

import { useEffect, useRef, useState } from 'react';
import { Foot } from './figures';
import { argmax, Picker, src, usePool, type NovelItem, type Pool, type SeenItem } from './pool';

const VIEWS = {
  batches: '1220 / 556',
  resnet: '1264 / 390',
  filters: '1180 / 560',
  probes: '1100 / 520',
  errors: '1140 / 560',
  coverage: '1240 / 600',
  filteralpha: '1240 / 600',
  memorize: '1220 / 560',
  unseen: '1240 / 660',
  holdout: '1240 / 580',
} as const;

type Viz = keyof typeof VIEWS;

/* Curated first two rounds (initial + 1st shuffle; first two classes pinned for initial + 1st right step) */
const CURATED: Partial<Record<Viz, string[][]>> = {
  resnet: [
    ['sd_cascade_49_8_train', 'if_45_8_train'],
    ['if_16_8_train', 'pixart_alpha_52_8_train'],
  ],
  filters: [
    ['sd_cascade_2_8_train', 'sdxl_49_8_train'],
    ['kandinsky_60_8_train', 'sd_cascade_51_8_train'],
  ],
  probes: [
    ['lumina_121_0_test', 'kolors_198_0_test'],
    ['hyper_sd_321_0_test', 'sd_cascade_242_0_test'],
  ],
};

/* the fields each flow in flows.js reads from a picked image */
function toFlow(viz: Viz, pool: Pool, it: SeenItem | NovelItem) {
  if (viz === 'probes') {
    const n = it as NovelItem;
    return { img: src('novel', n.id), true: n.true, probe: n.probe };
  }
  const s = it as SeenItem;
  const img = src('seen', s.id);
  if (viz === 'filters') return { img, true: s.true, filt: pool.filters.map((k) => src('seen', s.id, `_${k}`)), fpred: s.filt };
  return { img, true: s.true, pred: argmax(s.prob), prob: s.prob };
}

export function VizFrame({ viz, title, caption, pick }: { viz: Viz; title?: string; caption?: string; pick?: 'seen' | 'novel' }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const pool = usePool();
  const [item, setItem] = useState<SeenItem | NovelItem | null>(null);
  const [paused, setPaused] = useState(false);
  const acked = useRef<string | null>(null);

  const send = (msg: object) => frame.current?.contentWindow?.postMessage(msg, window.location.origin);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== window.location.origin) return;
      if (e.data?.type === 'viz-paused') setPaused(!!e.data.paused);
      if (e.data?.type === 'viz-mounted') acked.current = e.data.id ?? null;
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  /* replay from the start the first time the card scrolls into view (the frame starts playing on load) */
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        send({ type: 'restart' });
        io.disconnect();
      },
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* hand the picked image to the frame; resend until it confirms, since the frame may still be loading */
  useEffect(() => {
    if (!pick || !pool || !item) return;
    const msg = { type: 'item', id: item.id, item: toFlow(viz, pool, item) };
    const tryNow = () => {
      if (acked.current !== item.id) send(msg);
    };
    tryNow();
    const timer = setInterval(() => (acked.current === item.id ? clearInterval(timer) : tryNow()), 250);
    return () => clearInterval(timer);
  }, [pick, pool, item, viz]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <figure className="fig not-prose">
      {pick && pool ? (
        <Picker
          items={(pick === 'seen' ? pool.seen : pool.novel) as (SeenItem | NovelItem)[]}
          names={pool.names}
          dir={pick}
          value={item?.id}
          onPick={setItem}
          curated={CURATED[viz]}
        />
      ) : null}
      <div className="fig-card" style={{ aspectRatio: VIEWS[viz] }}>
        <iframe ref={frame} src={`/slide-assets/embed.html?viz=${viz}${pick ? '&wait=1' : ''}`} title={title ?? viz} />
      </div>
      <Foot caption={caption} paused={paused} onToggle={() => send({ type: 'toggle' })} onRestart={() => send({ type: 'restart' })} />
    </figure>
  );
}
