/* Result animations for the follow-up experiments (cropped to their content by stage.js). Each is a pure function
   of time, so the video can seek it frame by frame. Data: results.data.js (tools/results.py). Look: batches.css + results.css.
   Colors: blue = fingerprint / right, warm red = content wins, everything else grey (window.PAL). */
(() => {
const NS = 'http://www.w3.org/2000/svg';
const clamp = x => Math.max(0, Math.min(1, x));
const seg = (t, from, dur) => clamp((t - from) / dur);
const inOut = x => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const outBack = x => (x >= 1 ? 1 : 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2);
const lerp = (a, b, p) => a + (b - a) * p;
const C = { ...window.PAL };
const R = () => window.RESULTS;
const fmt = (v, d = 1) => v.toFixed(d);

function liveStage(host, view, total, build) {
  const { stage, play } = stageFrame(host, view);
  stage.className = 'res';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'layer'); svg.setAttribute('width', 1280); svg.setAttribute('height', 720);
  stage.append(svg);
  const S = {
    el(cls, x, y, w, h, text) {
      const n = document.createElement('div');
      n.className = cls || '';
      n.style.cssText = `position:absolute;left:${x}px;top:${y}px;${w ? `width:${w}px;` : ''}${h ? `height:${h}px;` : ''}`;
      if (text != null) n.textContent = text;
      stage.append(n); return n;
    },
    /* text centred on x (align 'l' = starts at x, 'r' = ends at x) */
    text(x, y, s, { size = 16, color = C.ink, weight = 400, w = 300, align = 'c' } = {}) {
      const left = align === 'c' ? x - w / 2 : align === 'r' ? x - w : x;
      const n = S.el(`t ${align}`, left, y, w, 0, s);
      Object.assign(n.style, { fontSize: `${size}px`, color, fontWeight: weight });
      return n;
    },
    img(src, x, y, s, r = 10) {
      const n = document.createElement('img');
      n.className = 'photo'; n.src = src;
      n.style.cssText = `left:${x}px;top:${y}px;width:${s}px;height:${s}px;border-radius:${r}px`;
      stage.append(n); return n;
    },
    shape(tag, attrs) {
      const n = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      svg.append(n); return n;
    },
    /* a path that draws itself: set(p) with p in 0..1 */
    line(d, color, width = 4, dash) {
      const n = S.shape('path', { d, fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
      const len = n.getTotalLength();
      if (!dash) n.setAttribute('stroke-dasharray', `${len} ${len}`);
      else n.setAttribute('stroke-dasharray', dash);
      return { n, set(p) { if (!dash) n.setAttribute('stroke-dashoffset', len * (1 - p)); else n.style.opacity = p; } };
    },
  };
  return play(build(S), total);
}

/* show / hide an element with a small rise (p in 0..1) */
const rise = (n, p, dy = 10) => { n.style.opacity = clamp(p); n.style.transform = `translateY(${(1 - clamp(p)) * dy}px)`; };
const pop = (n, p) => { n.style.opacity = clamp(p * 2); n.style.transform = `scale(${lerp(0.6, 1, outBack(clamp(p)))})`; };

/* ───────── 1 · where the wrong answers go (owner share of errors on away prompts) ───────── */
window.mountErrors = host => {
  const D = R().sweep, TOTAL = 10;
  return liveStage(host, { x: 70, y: 40, w: 1140, h: 560 }, TOTAL, S => {
    const BASE = 500, TOP = 150, MAX = 45, X0 = 330, STEP = 150, BW = 78;
    const y = v => BASE - (v / MAX) * (BASE - TOP);
    S.text(640, 62, 'Wrong answers that name the prompt’s owner', { size: 24, weight: 700, w: 900 });
    S.shape('line', { x1: X0 - 90, x2: X0 + 4 * STEP + 90, y1: BASE + 1, y2: BASE + 1, stroke: C.line, 'stroke-width': 2 });
    const chance = S.line(`M ${X0 - 90} ${y(100 / 9)} H ${X0 + 4 * STEP + 90}`, C.faint, 2, '7 7');
    const chanceLab = S.text(X0 - 100, y(100 / 9) - 12, 'chance 11%', { size: 18, color: C.muted, align: 'r', w: 140 });

    /* left: one wrong answer, 9 places it can go, one of them owns the prompt */
    const slots = [...Array(9)].map((_, i) => S.el('slot9', 104 + (i % 3) * 40, 200 + Math.floor(i / 3) * 40, 32, 32));
    slots[4].classList.add('own');
    const slotLab = S.text(164, 330, '9 wrong classes', { size: 18, color: C.muted, w: 200 });
    const ownLab = S.text(164, 356, '1 owns the prompt', { size: 18, color: C.warm, w: 200, weight: 700 });

    const cols = D.alphas.map((a, k) => {
      const cx = X0 + k * STEP;
      S.el('vtrack', cx - BW / 2, TOP, BW, BASE - TOP);
      const fill = S.el('vfill', cx - BW / 2, TOP, BW, 0);
      const num = S.text(cx, 0, '', { size: 22, weight: 700, color: C.warm, w: 120 });
      S.text(cx, BASE + 16, `α = ${a}`, { size: 19, weight: 700, w: 120 });
      const dots = D.partsOwnerAll[k].map(() => S.el('pdot', 0, 0, 12, 12));
      return { cx, fill, num, dots, v: D.owner[k], parts: D.partsOwnerAll[k] };
    });
    const pill = S.el('pill no', X0 + 4 * STEP - 150, 96, 0, 0, `${fmt(D.owner[4] / (100 / 9))}× chance`);
    const legend = S.el('legend', X0 + 4 * STEP - 120, BASE + 54, 260, 0);
    legend.innerHTML = '<i></i> 5 prompt partitions';

    return t => {
      chance.set(seg(t, 0.2, 0.6)); rise(chanceLab, seg(t, 0.5, 0.4));
      slots.forEach((s, i) => pop(s, seg(t, 0.1 + i * 0.05, 0.4)));
      rise(slotLab, seg(t, 0.5, 0.4)); rise(ownLab, seg(t, 0.8, 0.4));
      const lit = Math.floor(t * 3) % 9;
      slots.forEach((s, i) => s.classList.toggle('hot', t < 1.6 && i === lit));
      cols.forEach((c, k) => {
        const p = inOut(seg(t, 1.4 + k * 0.55, 0.7)), v = c.v * p, h = BASE - y(v);
        Object.assign(c.fill.style, { top: `${BASE - h}px`, height: `${h}px`, background: c.v > 20 ? C.warm : C.border });
        c.num.style.top = `${y(v) - 34}px`; c.num.textContent = p > 0 ? `${fmt(v)}%` : '';
        c.num.style.color = c.v > 20 ? C.warm : C.muted;
        c.dots.forEach((d, j) => {
          const q = seg(t, 5 + k * 0.12 + j * 0.04, 0.4);
          Object.assign(d.style, { left: `${c.cx + BW / 2 + 8 + (j % 2) * 10}px`, top: `${y(c.parts[j]) - 6}px` });
          pop(d, q);
        });
      });
      pop(pill, seg(t, 4.4, 0.5)); rise(legend, seg(t, 5.4, 0.5));
    };
  });
};

/* ───────── 2 · fewer prompts vs. association, at the same 640-image budget ───────── */
window.mountCoverage = host => {
  const D = R().coverage, TOTAL = 15;
  return liveStage(host, { x: 20, y: 30, w: 1240, h: 600 }, TOTAL, S => {
    /* left: every training split as a point, K (prompts per generator) across, A (association) up */
    const GX0 = 120, GX1 = 560, GY0 = 520, GY1 = 150;
    const gx = k => GX0 + (Math.log2(64 / k) / 3) * (GX1 - GX0);
    const gy = a => GY0 - ((a - 0.1) / 0.9) * (GY0 - GY1);
    S.text(340, 62, 'Every training split', { size: 22, weight: 700 });
    S.shape('rect', { x: GX0 - 40, y: GY1 - 40, width: GX1 - GX0 + 80, height: GY0 - GY1 + 80, rx: 16, fill: C.surface });
    [64, 32, 16, 8].forEach(k => S.text(gx(k), GY0 + 50, String(k), { size: 18, color: C.muted, w: 60 }));
    S.text(340, GY0 + 76, 'prompts per generator', { size: 18, color: C.muted });
    [0.1, 1].forEach(a => S.text(GX0 - 52, gy(a) - 10, String(a), { size: 18, color: C.muted, w: 50, align: 'r' }));
    const ylab = S.text(42, 330, 'association', { size: 18, color: C.muted, w: 120 });
    ylab.style.transform = 'rotate(-90deg)';

    const diag = S.line(D.grid.filter(p => p.kind === 'alpha').map((p, i) => `${i ? 'L' : 'M'} ${gx(p.k)} ${gy(p.a)}`).join(' '), C.border, 3, '2 9');
    const lowK = S.line(`M ${gx(64)} ${gy(0.1)} H ${gx(8)}`, C.faint, 6);
    const upA = S.line(`M ${gx(8)} ${gy(0.1)} V ${gy(1)}`, C.warm, 6);
    const diagLab = S.text(gx(30) - 70, gy(0.62) - 40, 'α sweep', { size: 18, color: C.muted, w: 100 });
    const ramp = v => (v >= 75 ? C.blueDeep : v >= 70 ? C.blue : v >= 60 ? C.blue2 : v >= 55 ? C.blueMid : '#93a2e6');
    const seen = new Set();
    const pts = D.grid.filter(p => { const id = `${p.k}-${p.a}`; if (seen.has(id)) return false; seen.add(id); return true; })
      .map(p => {
        const n = S.el('gdot', gx(p.k) - 22, gy(p.a) - 22, 44, 44, Math.round(p.novel));
        n.style.background = ramp(p.novel);
        const order = p.kind === 'alpha' ? 0 : p.a === 0.1 ? 1 : p.k === 8 ? 2 : 3;
        return { n, p, order };
      });

    /* right: the novel-prompt drop from α = 0 to α = 1, split in two */
    const BX = 700, BW = 92, BG = 40, BY0 = 520, BY1 = 150, LO = 40, HI = 82;
    const by = v => BY0 - ((v - LO) / (HI - LO)) * (BY0 - BY1);
    S.text(BX + 2 * (BW + BG) - BG / 2, 62, 'Novel-prompt accuracy', { size: 22, weight: 700 });
    const tag = S.text(BX + 2 * (BW + BG) - BG / 2, 96, '', { size: 17, weight: 600, color: C.muted, w: 280 });
    S.shape('line', { x1: BX - 20, x2: BX + 4 * (BW + BG), y1: BY0 + 1, y2: BY0 + 1, stroke: C.line, 'stroke-width': 2 });
    const names = ['α = 0', 'fewer prompts', 'association', 'α = 1'];
    const bars = names.map((nm, i) => {
      const x = BX + i * (BW + BG);
      const b = S.el('wbar', x, BY0, BW, 0);
      const v = S.text(x + BW / 2, 0, '', { size: 20, weight: 700, w: 120 });
      const l = S.text(x + BW / 2, BY0 + 14, nm, { size: 18, weight: i === 0 || i === 3 ? 700 : 500, w: 130, color: i === 2 ? C.warm : i === 1 ? C.muted : C.ink });
      return { b, v, l, x };
    });
    const link = [0, 1, 2].map(() => S.shape('line', { stroke: C.border, 'stroke-width': 2, 'stroke-dasharray': '5 5' }));

    const setBars = (vals, p) => {
      const [a, k8, b] = vals;
      const spans = [[LO, a], [k8, a], [b, k8], [LO, b]];
      const colors = [C.blue, C.border, C.warm, C.blue2];
      bars.forEach((r, i) => {
        const q = inOut(seg(p, i * 0.22, 0.35));
        const [lo, hi] = spans[i], top = by(hi), bottom = by(lo), h = (bottom - top) * q;
        const y0 = i === 1 || i === 2 ? top : bottom - h;
        Object.assign(r.b.style, { top: `${y0}px`, height: `${h}px`, background: colors[i] });
        r.v.style.top = `${(i === 1 || i === 2 ? bottom : top) + (i === 1 || i === 2 ? 6 : -30)}px`;
        r.v.textContent = q > 0.5 ? (i === 1 || i === 2 ? `−${fmt(hi - lo)}` : fmt(hi)) : '';
        r.v.style.color = i === 2 ? C.warm : i === 1 ? C.muted : C.ink;
        rise(r.l, q);
      });
      link.forEach((l, i) => {
        const yy = by([a, k8, b][i]);
        l.setAttribute('x1', bars[i].x + BW); l.setAttribute('x2', bars[i + 1].x); l.setAttribute('y1', yy); l.setAttribute('y2', yy);
        l.style.opacity = seg(p, (i + 1) * 0.22, 0.2);
      });
    };

    return t => {
      diag.set(seg(t, 0.3, 0.6)); rise(diagLab, seg(t, 0.8, 0.4));
      pts.forEach(({ n, order }, i) => pop(n, seg(t, [0.3, 1.6, 3.4, 4.6][order] + (i % 5) * 0.12, 0.45)));
      lowK.set(inOut(seg(t, 1.4, 1.0))); upA.set(inOut(seg(t, 3.3, 1.0)));
      /* first half: partition A0, second half: mean of 5 partitions */
      const five = t > 9.5, p = five ? 1 : seg(t, 1.6, 4.0);
      if (five) {
        const m = inOut(seg(t, 9.5, 0.8));
        setBars(D.path.a0.map((v, i) => lerp(v, D.path.five[i], m)), 1);
      } else setBars(D.path.a0, p);
      tag.textContent = five ? 'mean of 5 partitions' : 'partition A0';
      rise(tag, seg(t, 1.4, 0.4));
    };
  });
};

/* ───────── 3 · filters crossed with association ───────── */
window.mountFilterAlpha = host => {
  const D = R().filters, A = R().sweep.alphas, TOTAL = 13;
  const IMG = k => `assets/filter/flux_1_16_8_train__${k}.png`;
  const PIC = { clean: IMG('clean'), hp: IMG('hp_s1'), hb: IMG('hb_c0_667'), hbgray: IMG('hb_c0_667'), blur: IMG('blur_s16') };
  return liveStage(host, { x: 20, y: 30, w: 1240, h: 600 }, TOTAL, S => {
    /* left: novel-prompt accuracy as α grows, clean vs. high-band */
    const X0 = 130, X1 = 560, Y0 = 520, Y1 = 150, LO = 45, HI = 85;
    const x = a => X0 + a * (X1 - X0), y = v => Y0 - ((v - LO) / (HI - LO)) * (Y0 - Y1);
    S.text(345, 62, 'Novel-prompt accuracy', { size: 22, weight: 700 });
    [50, 60, 70, 80].forEach(v => {
      S.shape('line', { x1: X0 - 10, x2: X1 + 10, y1: y(v), y2: y(v), stroke: C.surface, 'stroke-width': 2 });
      S.text(X0 - 24, y(v) - 10, `${v}%`, { size: 18, color: C.muted, w: 50, align: 'r' });
    });
    A.forEach(a => S.text(x(a), Y0 + 14, `α = ${a}`, { size: 18, weight: 700, w: 90 }));
    const clean = R().sweep.novel;
    const lines = [[clean, C.warm, 'clean'], [D.hbSweep, C.blue, 'hb']].map(([vals, col, key]) => {
      const l = S.line(vals.map((v, i) => `${i ? 'L' : 'M'} ${x(A[i])} ${y(v)}`).join(' '), col, 5);
      const dots = vals.map((v, i) => { const d = S.el('ldot', x(A[i]) - 8, y(v) - 8, 16, 16); d.style.borderColor = col; return d; });
      const end = S.text(X1 + 30, y(vals[4]) - 13, fmt(vals[4]), { size: 22, weight: 700, color: col, w: 80, align: 'l' });
      const chip = S.el('chip', X0 - 20, 0, 0, 0);
      chip.innerHTML = `<img src="${PIC[key]}"><b style="color:${col}">${key === 'hb' ? 'High-band' : 'Clean'}</b>`;
      chip.style.top = `${key === 'hb' ? y(vals[0]) + 24 : y(vals[0]) - 74}px`;
      return { l, dots, end, chip };
    });
    const gap = S.line(`M ${X1 + 18} ${y(clean[4]) + 4} V ${y(D.hbSweep[4]) - 4}`, C.blue, 3);
    const gapLab = S.text(X1 + 30, (y(clean[4]) + y(D.hbSweep[4])) / 2 - 12, `+${fmt(D.hbSweep[4] - clean[4])}`, { size: 18, weight: 700, color: C.blue, w: 80, align: 'l' });

    /* right: at α = 1, how many wrong answers name the prompt's owner, per filter */
    const RX = 700, BX = 930, BW = 230, MAX = 40;
    S.text(950, 62, 'Owner share of errors at α = 1', { size: 22, weight: 700, w: 520 });
    const order = ['clean', 'hp', 'blur', 'hb', 'hbgray'];
    const rows = order.map((key, i) => {
      const r = D.rows.find(z => z.key === key), yy = 130 + i * 84;
      const pic = S.img(PIC[key], RX, yy, 64, 10);
      if (key === 'hbgray') pic.style.filter = 'grayscale(1)';
      const nm = S.text(RX + 78, yy + 20, r.name, { size: 17, weight: 600, w: 150, align: 'l' });
      S.el('htrack2', BX, yy + 20, BW, 24);
      const fill = S.el('hfill2', BX, yy + 20, 0, 24);
      const num = S.text(BX + BW + 14, yy + 20, '', { size: 19, weight: 700, w: 80, align: 'l' });
      return { r, pic, nm, fill, num };
    });
    const cx = BX + (100 / 9 / MAX) * BW;
    const chance = S.line(`M ${cx} 140 V 540`, C.faint, 2, '6 6');
    const chanceLab = S.text(cx, 548, 'chance', { size: 18, color: C.muted, w: 80 });

    return t => {
      lines.forEach((L, k) => {
        const p = seg(t, 0.4 + k * 1.6, 1.4);
        L.l.set(p); L.dots.forEach((d, i) => pop(d, seg(t, 0.4 + k * 1.6 + i * 0.32, 0.4)));
        rise(L.end, seg(t, 1.8 + k * 1.6, 0.4)); rise(L.chip, seg(t, 0.3 + k * 1.6, 0.4));
      });
      gap.set(seg(t, 3.8, 0.4)); rise(gapLab, seg(t, 4.0, 0.4));
      rows.forEach((w, i) => {
        const p = inOut(seg(t, 4.6 + i * 0.45, 0.7)), v = w.r.owner * p, hot = w.r.owner > 20;
        rise(w.pic, seg(t, 4.4 + i * 0.45, 0.4)); rise(w.nm, seg(t, 4.5 + i * 0.45, 0.4));
        Object.assign(w.fill.style, { width: `${(v / MAX) * BW}px`, background: hot ? C.warm : C.blue });
        w.num.textContent = p > 0 ? `${fmt(v)}%` : ''; w.num.style.color = hot ? C.warm : C.blue;
      });
      chance.set(seg(t, 4.4, 0.5)); rise(chanceLab, seg(t, 4.6, 0.4));
    };
  });
};

/* ───────── 4 · resizing the whole image lets the model memorize layouts ───────── */
window.mountMemorize = host => {
  const D = R().crops.memo, TOTAL = 13, SRC = 'assets/filter/flux_1_16_8_train__clean.png';
  return liveStage(host, { x: 30, y: 40, w: 1220, h: 560 }, TOTAL, S => {
    S.text(170, 70, 'Model input', { size: 20, weight: 700 });
    S.text(560, 70, 'Accuracy', { size: 20, weight: 700 });
    S.text(1000, 70, 'Nearest training image', { size: 20, weight: 700, w: 360 });
    const rows = D.map((d, i) => {
      const yy = 130 + i * 220, resize = d.name === 'Resize';
      const pic = S.el('mview', 90, yy, 160, 160);
      pic.style.backgroundImage = `url("${SRC}")`;
      pic.style.backgroundSize = resize ? 'cover' : '457.2%';
      const nm = S.text(170, yy + 168, resize ? 'whole image → 224' : '224 crop, full res', { size: 18, color: C.muted, w: 220 });
      /* two bars: prompts seen in training vs. new prompts */
      const bars = [['seen prompts', d.trained], ['new prompts', d.novel]].map(([lab, v], j) => {
        const by = yy + 28 + j * 62;
        S.text(410, by + 2, lab, { size: 18, color: C.muted, w: 120, align: 'r' });
        S.el('htrack2', 430, by, 280, 28);
        const fill = S.el('hfill2', 430, by, 0, 28);
        const num = S.text(722, by + 2, '', { size: 19, weight: 700, w: 80, align: 'l' });
        return { fill, num, v };
      });
      const drop = S.el('pill', 520, yy + 150, 140, 0, `−${fmt(d.trained - d.novel)} pts`);
      if (resize) drop.classList.add('no');
      /* 10 × 10 dots: how often the nearest training image is the same prompt and generator */
      const dots = [...Array(100)].map((_, k) => S.el('wdot', 840 + (k % 10) * 22, yy + 4 + Math.floor(k / 10) * 16, 14, 10));
      const share = S.text(1090, yy + 50, '', { size: 30, weight: 700, w: 100, align: 'l' });
      const sub = S.text(1090, yy + 92, 'same image pair', { size: 18, color: C.muted, w: 120, align: 'l' });
      return { pic, nm, bars, drop, dots, share, sub, d, resize };
    });

    return t => {
      rows.forEach((r, i) => {
        const t0 = i * 2.4;
        rise(r.pic, seg(t, 0.2 + t0, 0.4)); rise(r.nm, seg(t, 0.4 + t0, 0.4));
        r.bars.forEach((b, j) => {
          const p = inOut(seg(t, 1.2 + t0 + j * 0.9, 0.7)), v = b.v * p;
          const col = j === 0 ? C.blue2 : r.resize ? C.warm : C.blue;
          Object.assign(b.fill.style, { width: `${(v / 100) * 280}px`, background: col });
          b.num.textContent = p > 0 ? fmt(v) : ''; b.num.style.color = col;
        });
        pop(r.drop, seg(t, 3.0 + t0, 0.5));
        const n = Math.round(r.d.nnSame), p = seg(t, 6.0 + i, 1.6), lit = Math.round(n * p);
        r.dots.forEach((d, k) => { d.className = k < lit ? `wdot on${r.resize ? ' no' : ''}` : 'wdot'; rise(d, seg(t, 5.8, 0.4), 4); });
        r.share.textContent = p > 0 ? `${Math.round(r.d.nnSame * p)}%` : '';
        r.share.style.color = r.resize ? C.warm : C.blue;
        rise(r.sub, seg(t, 6.0 + i, 0.4));
      });
    };
  });
};

/* ───────── 5 · unseen derivatives fall back on their parent ───────── */
window.mountUnseen = host => {
  const D = R().unseen, TOTAL = 15;
  const PIC = k => `assets/unseen/${k}.jpg`;
  const PARENT = { SDXL: ['SDXL', 140], 'PixArt-α': ['PixArt_Alpha', 330], 'SD 3': ['SD_3', 500] };
  return liveStage(host, { x: 20, y: 20, w: 1240, h: 660 }, TOTAL, S => {
    S.text(330, 40, 'Unseen derivative', { size: 20, weight: 700 });
    S.text(1080, 40, 'Parent', { size: 20, weight: 700 });
    const mode = S.el('pill', 590, 36, 150, 0, '');
    const mean = S.text(665, 612, '', { size: 18, weight: 700, w: 520 });
    const parents = Object.entries(PARENT).map(([name, [key, py]]) => {
      S.img(PIC(key), 1020, py - 60, 120, 14);
      S.text(1080, py + 66, name, { size: 17, weight: 700, w: 160 });
      return { name, py };
    });
    const rows = D.derivs.map((d, i) => {
      const yy = 82 + i * 52;
      const pic = S.img(PIC(d.key), 70, yy, 44, 8);
      const nm = S.text(126, yy + 11, d.name, { size: 18, weight: 600, w: 150, align: 'l' });
      S.el('htrack2', 290, yy + 12, 300, 20);
      const fill = S.el('hfill2', 290, yy + 12, 0, 20);
      const num = S.text(600, yy + 10, '', { size: 17, weight: 700, w: 70, align: 'l' });
      const py = parents.find(p => p.name === d.parent).py;
      const wire = S.shape('path', { d: `M 676 ${yy + 22} C 820 ${yy + 22}, 860 ${py}, 1010 ${py}`, fill: 'none', stroke: C.blue, 'stroke-linecap': 'round' });
      return { d, pic, nm, fill, num, wire };
    });

    return t => {
      const hb = t > 7.5, m = inOut(seg(t, 7.5, 1.0));
      mode.textContent = hb ? 'High-band input' : 'Clean input';
      mode.className = hb ? 'pill ok' : 'pill';
      rise(mode, seg(t, 0.2, 0.4));
      rows.forEach((r, i) => {
        rise(r.pic, seg(t, 0.2 + i * 0.08, 0.4)); rise(r.nm, seg(t, 0.25 + i * 0.08, 0.4));
        const grow = inOut(seg(t, 1.2 + i * 0.15, 0.8));
        const v = lerp(r.d.clean, r.d.hb, m) * grow;
        Object.assign(r.fill.style, { width: `${(v / 100) * 300}px`, background: v > 25 ? C.blue : C.blueMid });
        r.num.textContent = grow > 0 ? `${Math.round(v)}%` : '';
        r.num.style.color = v > 25 ? C.blue : C.muted;
        r.wire.setAttribute('stroke-width', Math.max(0.5, (v / 100) * 14));
        r.wire.style.opacity = clamp(grow) * (0.15 + 0.85 * v / 100);
      });
      const mv = lerp(D.parentMean.clean, D.parentMean.hb, m);
      mean.textContent = `mean: ${fmt(mv)}% go to the parent · chance 10%`;
      rise(mean, seg(t, 3, 0.5));
    };
  });
};

/* ───────── 6 · a generator left out of training: can we tell it is new? ───────── */
window.mountHoldout = host => {
  const D = R().unseen, TOTAL = 11;
  const KEY = { 'SD 3': 'sd_3', SDXL: 'sdxl', 'Flux.1': 'flux_1', 'PixArt-α': 'pixart_alpha', Kandinsky: 'kandinsky', Kolors: 'kolors', IF: 'if', 'SD Cascade': 'sd_cascade', Lumina: 'lumina', 'Hyper-SD': 'hyper_sd' };
  return liveStage(host, { x: 20, y: 40, w: 1240, h: 580 }, TOTAL, S => {
    const X0 = 190, STEP = 96, BASE = 500, TOP = 250, LO = 0.5, HI = 0.85;
    const y = v => BASE - ((v - LO) / (HI - LO)) * (BASE - TOP);
    S.text(X0 + 4.5 * STEP, 66, 'A generator left out of training: is it flagged as new?', { size: 22, weight: 700, w: 900 });
    S.shape('line', { x1: X0 - 60, x2: X0 + 9 * STEP + 60, y1: BASE + 1, y2: BASE + 1, stroke: C.line, 'stroke-width': 2 });
    S.text(X0 - 70, BASE - 10, '0.5', { size: 18, color: C.muted, w: 40, align: 'r' });
    S.text(X0 - 70, y(0.8) - 10, '0.8', { size: 18, color: C.muted, w: 40, align: 'r' });
    const mean = S.line(`M ${X0 - 60} ${y(D.looMean)} H ${X0 + 9 * STEP + 60}`, C.blue, 2, '7 6');
    const meanLab = S.text(X0 + 9 * STEP + 70, y(D.looMean) - 11, `mean ${D.looMean.toFixed(3)}`, { size: 18, color: C.blue, weight: 700, w: 130, align: 'l' });
    const cols = D.loo.map((d, i) => {
      const cx = X0 + i * STEP;
      const pic = S.img(`assets/batch/${KEY[d.name]}_60_8_train.jpg`, cx - 38, 110, 76, 10);
      const nm = S.text(cx, 192, d.name, { size: 18, weight: 700, w: 100 });
      const bar = S.el('vbar', cx - 26, BASE, 52, 0);
      const num = S.text(cx, 0, '', { size: 18, weight: 700, w: 80 });
      const near = S.text(cx, BASE + 14, `→ ${d.near}`, { size: 18, color: C.muted, w: 110 });
      return { d, pic, nm, bar, num, near };
    });
    const nearLab = S.text(X0 - 70, BASE + 14, 'looks like', { size: 18, color: C.muted, w: 90, align: 'r' });
    S.text(X0 - 30, TOP - 10, 'AUROC', { size: 18, color: C.muted, w: 80, align: 'r' });

    return t => {
      cols.forEach((c, i) => {
        rise(c.pic, seg(t, 0.2 + i * 0.1, 0.4)); rise(c.nm, seg(t, 0.3 + i * 0.1, 0.4));
        const p = inOut(seg(t, 1.4 + i * 0.22, 0.7)), v = lerp(LO, c.d.auroc, p), h = BASE - y(v);
        Object.assign(c.bar.style, { top: `${BASE - h}px`, height: `${h}px` });
        c.num.style.top = `${y(v) - 24}px`; c.num.textContent = p > 0 ? v.toFixed(2) : '';
        rise(c.near, seg(t, 5.2 + i * 0.1, 0.4));
      });
      mean.set(seg(t, 4.2, 0.5)); rise(meanLab, seg(t, 4.4, 0.4)); rise(nearLab, seg(t, 5.1, 0.4));
    };
  });
};
})();
