'use client';

/* The image pool behind the pickers: public/web/pool.json, written by
   tools/pool.py from recorded predictions (no numbers are made up here). */

import { ChevronLeft, ChevronRight, Shuffle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';

export type SeenItem = {
  id: string;
  cls: string;
  prompt: number;
  true: number;
  home: number;
  prob: number[]; // alpha = 0 softmax
  sweep: number[][]; // softmax at alpha 0, .25, .5, .75, 1 (seed 0)
  filt: number[]; // prediction under each filter (seed 0)
  crop: number[]; // prediction for crop-224, crop-64, crop-32, resize-224 (seed 0)
};

export type NovelItem = {
  id: string;
  cls: string;
  prompt: number;
  true: number;
  probe: number[]; // linear-probe prediction per feature (pool.feats)
};

export type Pool = {
  names: string[];
  alphas: number[];
  filters: string[];
  crops: string[];
  feats: string[];
  classes: Record<string, { name: string; home: number; train: string[] }>;
  seen: SeenItem[];
  novel: NovelItem[];
  alpha: { alpha: number; matrix: number[][]; samples: { id: string; home: boolean }[][]; homeShare: number }[];
  curve: Record<'test_clean_seen' | 'test_confounded' | 'test_novel', { mean: number; seeds: number }[]>;
};

let cache: Promise<Pool> | null = null;

export function usePool() {
  const [pool, setPool] = useState<Pool | null>(null);
  useEffect(() => {
    cache ??= fetch('/web/pool.json').then((r) => r.json());
    cache.then(setPool);
  }, []);
  return pool;
}

export const src = (dir: 'seen' | 'novel' | 'alpha', id: string, suffix = '') => `/web/pool/${dir}/${id}${suffix}.jpg`;
export const argmax = (v: number[]) => v.indexOf(Math.max(...v));

export function shuffled<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

type Base = { id: string; cls: string; true: number };

/* all classes in shuffled order, each with its images; `prefer` items come first.
   When `pinnedIds` is provided (for the first two demo rounds), the matching classes are placed
   first in that exact order with each pinned image first in its class; remaining classes are shuffled. */
function drawAll<T extends Base>(items: T[], prefer?: (it: T) => boolean, pinnedIds?: string[]) {
  const byCls = new Map<string, T[]>();
  const byId = new Map<string, T>();
  for (const it of items) {
    byCls.set(it.cls, [...(byCls.get(it.cls) ?? []), it]);
    byId.set(it.id, it);
  }
  const pinnedEntries: { cls: string; id: string }[] = [];
  const pinnedClasses = new Set<string>();
  for (const id of pinnedIds ?? []) {
    const it = byId.get(id);
    if (it && !pinnedClasses.has(it.cls)) {
      pinnedClasses.add(it.cls);
      pinnedEntries.push({ cls: it.cls, id: it.id });
    }
  }
  let restNames = shuffled([...byCls.keys()].filter((c) => !pinnedClasses.has(c)));
  if (prefer) {
    const score = (c: string) => byCls.get(c)!.filter(prefer).length;
    restNames = restNames.filter((c) => score(c) > 0).concat(restNames.filter((c) => score(c) === 0));
  }
  const pinnedGroups = pinnedEntries.map(({ cls, id }) => {
    const all = shuffled(byCls.get(cls)!);
    const lead = byId.get(id)!;
    const others = all.filter((it) => it.id !== id);
    const pref = prefer ? others.filter(prefer) : [];
    const tail = others.filter((it) => !pref.includes(it));
    return { cls, items: [lead, ...pref, ...tail] };
  });
  const restGroups = restNames.map((cls) => {
    const all = shuffled(byCls.get(cls)!);
    const first = prefer ? all.filter(prefer) : [];
    const rest = all.filter((it) => !first.includes(it));
    return { cls, items: [...first, ...rest] };
  });
  return [...pinnedGroups, ...restGroups];
}

export function Picker<T extends Base>({
  items,
  names,
  dir,
  value,
  onPick,
  prefer,
  curated,
}: {
  items: T[];
  names: string[];
  dir: 'seen' | 'novel';
  value?: string;
  onPick: (it: T) => void;
  prefer?: (it: T) => boolean;
  curated?: string[][];
}) {
  const strip = useRef<HTMLDivElement>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const round = useRef(0);
  const [allGroups, setAllGroups] = useState<{ cls: string; items: T[] }[]>([]);
  const [thumbSize, setThumbSize] = useState(72);

  const nMax = allGroups.reduce((m, g) => Math.max(m, g.items.length), 1);

  const scrollToGroup = useCallback((idx: number, behavior: ScrollBehavior = 'smooth') => {
    const el = strip.current;
    if (!el) return;
    const card = el.children[idx] as HTMLElement | undefined;
    if (!card) return;
    const left = card.offsetLeft - (el.clientWidth - card.clientWidth) / 2;
    el.scrollTo({ left, behavior });
  }, []);

  const nearestGroup = useCallback(() => {
    const el = strip.current;
    if (!el || !el.children.length) return 0;
    const mid = el.scrollLeft + el.clientWidth / 2;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < el.children.length; i++) {
      const c = el.children[i] as HTMLElement;
      const d = Math.abs(c.offsetLeft + c.clientWidth / 2 - mid);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }, []);

  const recenterIfNeeded = useCallback(() => {
    const n = allGroups.length;
    if (!n) return;
    const cur = nearestGroup();
    if (cur < n || cur >= 2 * n) {
      scrollToGroup((cur % n) + n, 'auto');
    }
  }, [allGroups.length, nearestGroup, scrollToGroup]);

  const reshuffle = () => {
    const pinned = curated && round.current < curated.length ? curated[round.current] : undefined;
    round.current += 1;
    const g = drawAll(items, prefer, pinned);
    setAllGroups(g);
    if (g[0]?.items[0]) onPick(g[0].items[0]);
  };

  // first draw happens on the client, so the server render and the first client render agree
  useEffect(() => {
    round.current = 0;
    reshuffle();
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps

  // dynamically size thumbnails so one full class fits cleanly between the faded edges
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (!w) return;
      const size = Math.max(44, Math.min(88, Math.floor((w - 88 - 22 - (nMax - 1) * 8) / nMax)));
      setThumbSize(size);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [nMax]);

  // center on the first class in the middle cycle when the class list changes
  useEffect(() => {
    if (!allGroups.length) return;
    const id = requestAnimationFrame(() => scrollToGroup(allGroups.length, 'auto'));
    return () => cancelAnimationFrame(id);
  }, [allGroups, scrollToGroup]);

  const onScroll = () => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(recenterIfNeeded, 320);
  };

  const step = (delta: number) => {
    if (!allGroups.length) return;
    recenterIfNeeded();
    const cur = nearestGroup();
    const next = Math.max(0, Math.min(allGroups.length * 3 - 1, cur + delta));
    scrollToGroup(next, 'smooth');
  };

  // 3 cycles for seamless infinite scrolling left and right; images stay lazy-loaded
  const rendered = allGroups.length
    ? [0, 1, 2].flatMap((cycle) => allGroups.map((group) => ({ key: `${cycle}-${group.cls}`, group })))
    : [];

  return (
    <div className="pick not-prose">
      <button type="button" className="pick-btn" onClick={() => step(-1)} aria-label="Previous class">
        <ChevronLeft size={16} />
      </button>
      <div
        ref={strip}
        className="pick-strip"
        onScroll={onScroll}
        style={{ '--pick-thumb': `${thumbSize}px` } as CSSProperties}
      >
        {rendered.map(({ key, group: g }) => (
          <div key={key} className="pick-group">
            <span className="pick-cls">{g.cls}</span>
            <div className="pick-row">
              {g.items.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  className={`pick-item${it.id === value ? ' on' : ''}`}
                  onClick={() => onPick(it)}
                  title={`${g.cls} · ${names[it.true]}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src(dir, it.id, '_t')} alt={`${g.cls} by ${names[it.true]}`} loading="lazy" decoding="async" />
                  <em>{names[it.true]}</em>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button type="button" className="pick-btn" onClick={() => step(1)} aria-label="Next class">
        <ChevronRight size={16} />
      </button>
      <button type="button" className="pick-btn" onClick={reshuffle} aria-label="Shuffle classes" title="Shuffle classes">
        <Shuffle size={15} />
      </button>
    </div>
  );
}
