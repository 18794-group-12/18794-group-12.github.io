'use client';

/* The image pool behind the pickers: public/web/pool.json, written by
   project/3-final/slide-assets/tools/pool.py from recorded predictions (no numbers are made up here). */

import { ChevronLeft, ChevronRight, Shuffle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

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

/* three random classes, five images each (different generators); `prefer` items come first */
function draw<T extends Base>(items: T[], prefer?: (it: T) => boolean) {
  const byCls = new Map<string, T[]>();
  for (const it of items) byCls.set(it.cls, [...(byCls.get(it.cls) ?? []), it]);
  let names = shuffled([...byCls.keys()]);
  if (prefer) {
    const score = (c: string) => byCls.get(c)!.filter(prefer).length;
    names = names.filter((c) => score(c) > 0).concat(names.filter((c) => score(c) === 0));
  }
  return names.slice(0, 3).map((cls) => {
    const all = shuffled(byCls.get(cls)!);
    const first = prefer ? all.filter(prefer) : [];
    const rest = all.filter((it) => !first.includes(it));
    return { cls, items: shuffled([...first, ...rest].slice(0, 5)) };
  });
}

export function Picker<T extends Base>({
  items,
  names,
  dir,
  value,
  onPick,
  prefer,
}: {
  items: T[];
  names: string[];
  dir: 'seen' | 'novel';
  value?: string;
  onPick: (it: T) => void;
  prefer?: (it: T) => boolean;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [groups, setGroups] = useState<{ cls: string; items: T[] }[]>([]);

  const reshuffle = () => {
    const g = draw(items, prefer);
    setGroups(g);
    onPick(g[0].items[0]);
    strip.current?.scrollTo({ left: 0, behavior: 'smooth' });
  };

  // first draw happens on the client, so the server render and the first client render agree
  useEffect(reshuffle, [items]); // eslint-disable-line react-hooks/exhaustive-deps

  const scroll = (dx: number) => strip.current?.scrollBy({ left: dx, behavior: 'smooth' });

  return (
    <div className="pick not-prose">
      <button type="button" className="pick-btn" onClick={() => scroll(-420)} aria-label="Scroll left">
        <ChevronLeft size={16} />
      </button>
      <div ref={strip} className="pick-strip">
        {groups.map((g) => (
          <div key={g.cls} className="pick-group">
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
                  <img src={src(dir, it.id, '_t')} alt={`${g.cls} by ${names[it.true]}`} />
                  <em>{names[it.true]}</em>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button type="button" className="pick-btn" onClick={() => scroll(420)} aria-label="Scroll right">
        <ChevronRight size={16} />
      </button>
      <button type="button" className="pick-btn" onClick={reshuffle} aria-label="New classes" title="New classes">
        <Shuffle size={15} />
      </button>
    </div>
  );
}
