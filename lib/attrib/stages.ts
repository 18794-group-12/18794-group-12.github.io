/* What runs in each stage of the in-browser demo (mirrors project/gradio/pipeline.py). */

export const NAMES = ['SD 3', 'SDXL', 'Flux.1', 'PixArt-α', 'Kandinsky', 'Kolors', 'IF', 'SD Cascade', 'Lumina', 'Hyper-SD'];
export const KEYS = ['sd_3', 'sdxl', 'flux_1', 'pixart_alpha', 'kandinsky', 'kolors', 'if', 'sd_cascade', 'lumina', 'hyper_sd'];
export const STAGES = ['Input', 'ResNet', 'Filters', 'Crops', 'Probes', 'Shortcut', 'Verdict'];

export type Row = { label: string; key: string | null }; // key = model file; null = no model saved

export const FILTER_ROWS: Row[] = [
  { label: 'Original', key: 'alpha_0.00' },
  { label: 'Grayscale', key: 'filter_gray_100' },
  { label: 'High-pass', key: 'filter_hp_s1' },
  { label: 'High-freq. band', key: 'filter_hb_c0_667' },
  { label: 'Blur σ=4', key: 'filter_blur_s4' },
  { label: 'Blur σ=16', key: 'filter_blur_s16' },
];
export const CROP_ROWS: Row[] = [
  { label: '224 crop', key: 'crop_224' },
  { label: '64 crop', key: 'crop_64' },
  { label: '32 crop', key: 'crop_32' },
  { label: 'Resize to 224', key: 'crop_resize_224' },
];
export const ALPHA_ROWS: Row[] = [
  { label: 'α = 0', key: 'alpha_0.00' },
  { label: 'α = 0.25', key: 'alpha_0.25' },
  { label: 'α = 0.5', key: 'alpha_0.50' },
  { label: 'α = 0.75', key: 'alpha_0.75' },
  { label: 'α = 1', key: 'alpha_1.00' },
];

/** DRAGON file names carry the generator, so samples have a known source. */
export function truthOf(name: string): number | null {
  const m = name.match(new RegExp(`^(${[...KEYS].sort((a, b) => b.length - a.length).join('|')})_\\d+_\\d+_(train|test)`));
  return m ? KEYS.indexOf(m[1]) : null;
}

/* messages between the page and the worker */
export type View = { w: number; h: number; data: Uint8Array };
export type Guess = { label: string; prob: number[] | null };
export type StageMsg =
  | { type: 'stage'; job: number; stage: 0; w: number; h: number; note: string }
  | { type: 'stage'; job: number; stage: 1; view: View; guess: Guess }
  | { type: 'stage'; job: number; stage: 2 | 3; rows: { view: View | null; guess: Guess }[] }
  | { type: 'stage'; job: number; stage: 4 }
  | { type: 'stage'; job: number; stage: 5; rows: Guess[] };
export type WorkerMsg =
  | StageMsg
  | { type: 'loading'; job: number; label: string; loaded: number; total: number }
  | { type: 'done'; job: number }
  | { type: 'error'; job: number; message: string }
  | { type: 'cached'; loaded: number; total: number; done: boolean };
