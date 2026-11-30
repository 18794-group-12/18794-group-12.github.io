/* Three animated method diagrams (cropped to their content by stage.js): (1) ResNet-18 flow, (2) filtering, (3) representation probes.
   Each is a pure function of time. Data: flows.data.js (tools/flows.py). Look: batches.css + flows.css. */
(() => {
const NS = 'http://www.w3.org/2000/svg';
const clamp = x => Math.max(0, Math.min(1, x));
const seg = (t, from, dur) => clamp((t - from) / dur);                       // 0..1 progress of a time window
const inOut = x => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const outExpo = x => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));
const lerp = (a, b, p) => a + (b - a) * p;
const C = { ink: '#1f2430', sub: '#6b7280', line: '#d9dde4', blue: '#3b82f6', violet: '#8b5cf6', green: '#16a34a', red: '#dc2626', orange: '#d9822b' };

/* small ✓ / ✗ badge for "what the model said about this one image" */
const mark = (S, x, y, size = 22) => {
  const n = S.el('fmark', x, y, size, size);
  Object.assign(n.style, { display: 'none', borderRadius: '50%', border: '2px solid #fff', color: '#fff', placeItems: 'center', boxShadow: '0 1px 4px rgba(0,0,0,.2)' });
  n.set = (show, ok) => {
    n.style.display = show ? 'grid' : 'none';
    n.style.background = ok ? '#16a34a' : '#dc2626';
    n.innerHTML = `<svg width="${size * 0.55}" height="${size * 0.55}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"><path d="${ok ? 'M20 6 9 17l-5-5' : 'M18 6 6 18M6 6l12 12'}"/></svg>`;
  };
  return n;
};

/* shared stage: svg layer for wires and shapes, html layer for pictures and text (frame and playback: stage.js) */
function liveStage(host, view, total, build) {
  const { stage, play } = stageFrame(host, view);
  stage.className = 'flow';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'layer'); svg.setAttribute('width', 1280); svg.setAttribute('height', 720);
  svg.innerHTML = '<defs><linearGradient id="fg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b82f6"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs>';
  stage.append(svg);
  const S = {
    el(cls, x, y, w, h, text) {
      const n = document.createElement('div');
      n.className = cls || ''; n.style.cssText = `position:absolute;left:${x}px;top:${y}px;${w ? `width:${w}px;` : ''}${h ? `height:${h}px;` : ''}`;
      if (text != null) n.textContent = text;
      stage.append(n); return n;
    },
    text(x, y, w, s, size = 16, color = C.ink, weight = 400) {
      const n = S.el('t', x - w / 2, y, w, 0, s);
      Object.assign(n.style, { fontSize: `${size}px`, color, fontWeight: weight });
      return n;
    },
    img(src, x, y, s, r = 10) {
      const n = document.createElement('img');
      n.className = 'photo'; n.src = src; n.style.cssText = `left:${x}px;top:${y}px;width:${s}px;height:${s}px;border-radius:${r}px`;
      stage.append(n); return n;
    },
    shape(tag, attrs, parent = svg) {
      const n = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      parent.append(n); return n;
    },
    /* a connector with light dots running along it while it is active */
    wire(d, { dots = 3, color = 'url(#fg)' } = {}) {
      const base = S.shape('path', { d, fill: 'none', stroke: C.line, 'stroke-width': 3, 'stroke-linecap': 'round' });
      const lit = S.shape('path', { d, fill: 'none', stroke: color, 'stroke-width': 3, 'stroke-linecap': 'round' });
      const beads = [...Array(dots)].map(() => S.shape('circle', { r: 4.5, fill: color === 'url(#fg)' ? C.violet : color }));
      const len = base.getTotalLength();
      lit.setAttribute('stroke-dasharray', `${len} ${len}`);
      return {
        /* fill: how far the line is drawn (0..1); flowing: show moving dots */
        set(fill, flowing, t) {
          lit.setAttribute('stroke-dashoffset', len * (1 - fill));
          lit.style.display = fill > 0.001 ? '' : 'none';
          beads.forEach((b, i) => {
            const u = ((t * 0.9 + i / dots) % 1) * fill, p = base.getPointAtLength(u * len);
            b.setAttribute('cx', p.x); b.setAttribute('cy', p.y);
            b.style.display = flowing && fill > 0.05 ? '' : 'none';
          });
        },
      };
    },
  };

  return play(build(S), total);
}

/* ───────────────────────── 1 · the ResNet-18 flow ───────────────────────── */
window.mountResnet = (host, item) => {
  const D = window.FLOWS, M = item ? [item] : D.method, ONE = 5.6, TOTAL = ONE * M.length;
  return liveStage(host, { x: 16, y: 120, w: 1264, h: 505 }, TOTAL, S => {
    const CY = 300;
    S.text(130, 140, 200, 'Image', 20, C.ink, 700);
    S.text(370, 140, 200, '224 px crop', 20, C.ink, 700);
    S.text(680, 140, 300, 'ResNet-18', 20, C.ink, 700);
    S.text(1105, 140, 260, '10 generators', 20, C.ink, 700);

    const src = S.img(M[0].img, 40, CY - 90, 180, 14);
    const made = S.text(130, CY + 102, 220, '', 16, C.sub);
    const mark = S.el('cropmark', 0, 0, 0, 0);
    const crop = S.el('cropview', 295, CY - 75, 150, 150);

    const w1 = S.wire(`M 224 ${CY} L 290 ${CY}`), w2 = S.wire(`M 449 ${CY} L 500 ${CY}`);
    /* feature-map blocks: height shrinks (spatial size), depth grows (channels) */
    const specs = [['Layer 1', '64 × 56²', 508, 18, 190], ['Layer 2', '128 × 28²', 590, 28, 152], ['Layer 3', '256 × 14²', 682, 40, 116], ['Layer 4', '512 × 7²', 786, 54, 84]];
    const links = [];
    const blocks = specs.map(([name, shape, x, w, h], i) => {
      const d = 22, y = CY - h / 2;
      const g = S.shape('g', {});
      const top = S.shape('polygon', { points: `${x},${y} ${x + d},${y - d * 0.6} ${x + w + d},${y - d * 0.6} ${x + w},${y}` }, g);
      const side = S.shape('polygon', { points: `${x + w},${y} ${x + w + d},${y - d * 0.6} ${x + w + d},${y + h - d * 0.6} ${x + w},${y + h}` }, g);
      const front = S.shape('rect', { x, y, width: w, height: h }, g);
      const sweep = S.shape('rect', { x, y, width: w, height: 5, fill: '#fff' }, g);
      for (const p of [top, side, front]) { p.setAttribute('stroke-width', 1.4); p.setAttribute('stroke-linejoin', 'round'); }
      const label = S.text(x + w / 2 + 8, CY + 106, 100, name, 16, C.ink, 700);
      S.text(x + w / 2 + 8, CY + 128, 110, shape, 14, C.sub);
      if (i < 3) links.push(S.wire(`M ${x + w + d - 4} ${CY} L ${specs[i + 1][2] - 6} ${CY}`, { dots: 2 }));
      return { g, top, side, front, sweep, label, x, y, w, h };
    });
    const w3 = S.wire(`M 862 ${CY} L 888 ${CY}`, { dots: 1 });
    const gap = [...Array(8)].map((_, i) => S.shape('circle', { cx: 902, cy: CY - 63 + i * 18, r: 6.5, 'stroke-width': 1.4 }));
    S.text(902, CY + 106, 70, 'Pool', 16, C.ink, 700); S.text(902, CY + 128, 70, '512', 14, C.sub);
    const w4 = S.wire(`M 916 ${CY} L 955 ${CY}`, { dots: 1 });

    const rows = D.names.map((n, i) => {
      const y = 176 + i * 26;
      S.el('t r', 962, y, 98, 0, n).style.fontSize = '15px';
      const track = S.el('htrack', 1070, y + 3, 150, 15), fill = document.createElement('div');
      fill.className = 'hfill'; track.append(fill);
      const num = S.el('t', 1226, y, 48, 0, '');
      num.style.fontSize = '14px';
      return { fill, num };
    });
    const verdict = S.el('verdict2', 990, 446, 230, 0);

    /* the three test sets the same model is scored on */
    const down = S.wire(`M 1105 492 C 1105 530 640 505 640 536`, { dots: 4 });
    const tests = [['Confounded-seen', '160 images', C.blue], ['Balanced-seen', '1,600 images', C.green], ['Novel-prompt', '3,000 images', '#6b7280']]
      .map(([name, n, col], i) => {
        const card = S.el('testcard', 140 + i * 345, 548, 310, 62);
        card.innerHTML = `<b style="color:${col}">${name}</b><em>${n}</em>`;
        return { card, col };
      });

    let shown = -1;
    return t => {
      const k = Math.floor(t / ONE), u = t - k * ONE, it = M[k], ok = it.pred === it.true;
      if (shown !== k) { shown = k; src.src = it.img; crop.style.backgroundImage = `url("${it.img}")`; }
      made.textContent = `made by ${D.names[it.true]}`;
      const enter = outExpo(seg(u, 0, 0.45));
      src.style.transform = `translateX(${(1 - enter) * -60}px)`; src.style.opacity = enter;

      /* crop: a box closes on the centre, then the patch slides out */
      const m = inOut(seg(u, 0.35, 0.45)), size = lerp(180, 180 * 224 / 1024, m);
      Object.assign(mark.style, { left: `${130 - size / 2}px`, top: `${CY - size / 2}px`, width: `${size}px`, height: `${size}px`, opacity: u > 0.35 ? 1 : 0 });
      const out = inOut(seg(u, 0.8, 0.5)), from = (180 * 224 / 1024) / 150;
      crop.style.opacity = u > 0.8 ? 1 : 0;
      crop.style.transform = `translate(${(1 - out) * (130 - 370)}px,0) scale(${lerp(from, 1, out)})`;
      w1.set(seg(u, 0.8, 0.45), u > 0.8 && u < 2.4, t);
      w2.set(seg(u, 1.25, 0.25), u > 1.25 && u < 2.6, t);

      blocks.forEach((b, i) => {
        const at = 1.45 + i * 0.4, on = seg(u, at, 0.4), hot = u >= at && u < at + 0.4, done = u >= at + 0.4;
        const [face, top, side, edge] = hot ? ['#8b8cf8', '#b9b9fb', '#6d6ee8', '#4f46e5'] : done ? ['#c7d2fe', '#e0e7ff', '#a5b4fc', '#6366f1'] : ['#eef0f4', '#f7f8fa', '#e2e5eb', '#b6bcc8'];
        b.front.setAttribute('fill', face); b.top.setAttribute('fill', top); b.side.setAttribute('fill', side);
        for (const p of [b.top, b.side, b.front]) p.setAttribute('stroke', edge);
        b.sweep.style.display = hot ? '' : 'none';
        b.sweep.setAttribute('y', b.y + on * (b.h - 5)); b.sweep.setAttribute('opacity', 0.75);
        b.g.style.filter = hot ? 'drop-shadow(0 0 12px rgba(99,102,241,.65))' : 'none';
        b.g.setAttribute('transform', hot ? `translate(0 ${-Math.sin(Math.PI * on) * 7})` : '');
        b.label.style.color = hot ? '#4f46e5' : C.ink;
      });
      links.forEach((l, i) => l.set(seg(u, 1.72 + i * 0.4, 0.14), u > 1.72 + i * 0.4 && u < 2.25 + i * 0.4, t * 2));
      w3.set(seg(u, 3.05, 0.14), u > 3.05 && u < 3.55, t * 2);
      gap.forEach((c, i) => {
        const on = u > 3.15 + i * 0.03;
        c.setAttribute('fill', on ? '#818cf8' : '#eef0f4'); c.setAttribute('stroke', on ? '#4f46e5' : '#b6bcc8');
      });
      w4.set(seg(u, 3.4, 0.14), u > 3.4 && u < 3.9, t * 2);

      const grow = outExpo(seg(u, 3.5, 0.55));
      rows.forEach((r, i) => {
        const v = it.prob[i] * grow, win = u > 3.95 && i === it.pred;
        r.fill.style.width = `${v * 100}%`;
        r.fill.style.background = win ? (ok ? C.green : C.red) : '#a8b0bd';
        r.num.textContent = u > 3.5 && it.prob[i] >= 0.01 ? `${Math.round(it.prob[i] * 100)}%` : '';
        r.num.style.opacity = grow;
        r.num.style.fontWeight = win ? 700 : 400;
      });
      verdict.style.opacity = u > 4.0 ? 1 : 0;
      verdict.className = `verdict2 ${ok ? 'ok' : 'no'}`;
      verdict.textContent = `${D.names[it.pred]}  ${ok ? '✓' : '✗'}`;

      down.set(inOut(seg(u, 4.25, 0.45)), u > 4.25, t);
      tests.forEach((c, i) => {
        const on = u > 4.55 + i * 0.18;
        c.card.style.borderColor = on ? c.col : C.line;
        c.card.style.transform = `translateY(${on ? 0 : 8}px)`;
        c.card.style.opacity = on ? 1 : 0.45;
      });
    };
  });
};

/* ───────────────────────── 2 · filtering ───────────────────────── */
window.mountFilters = (host, item) => {
  const D = window.FLOWS, F = item ? D.filters.map((f, i) => ({ ...f, img: item.filt[i], pred: item.fpred[i], true: item.true })) : D.filters, ONE = 1.55, TOTAL = ONE * F.length + 2.8;
  return liveStage(host, { x: 20, y: 96, w: 1180, h: 560 }, TOTAL, S => {
    S.img(item ? item.img : F[0].img, 40, 235, 260, 16);
    S.text(494, 112, 150, 'Filtered', 18, C.ink, 700);
    S.text(690, 112, 190, 'ResNet-18', 18, C.ink, 700);
    S.text(1000, 112, 330, 'Accuracy', 18, C.ink, 700);
    S.text(867, 624, 80, 'chance', 13, C.sub);

    const rows = F.map((f, i) => {
      const y = 142 + i * 84, cy = y + 38;
      const inWire = S.wire(`M 304 365 C 370 365 370 ${cy} 448 ${cy}`);
      const holder = S.el('filterbox', 456, y, 76, 76);
      const pic = document.createElement('img'); pic.src = f.img; holder.append(pic);
      const edge = document.createElement('i'); holder.append(edge);
      const ok = item ? mark(S, 456 + 76 - 16, y + 76 - 16) : null;
      const name = S.el('t', 540, y + 28, 110, 0, f.name);
      Object.assign(name.style, { fontSize: '15px', fontWeight: 700, lineHeight: '1.2', textAlign: 'left', whiteSpace: 'normal' });
      name.style.top = `${f.name.length > 11 ? y + 20 : y + 29}px`;
      const w2 = S.wire(`M 640 ${cy} L 660 ${cy}`, { dots: 1 });
      const bars = [0, 1, 2, 3].map(j => S.shape('rect', { x: 668 + j * 15, y: cy - 24 + j * 5, width: 10, height: 48 - j * 10, rx: 2 }));
      const w3 = S.wire(`M 732 ${cy} L 832 ${cy}`, { dots: 2 });
      const track = S.el('htrack', 840, cy - 13, 270, 26), fill = document.createElement('div');
      fill.className = 'hfill'; track.append(fill);
      S.shape('line', { x1: 867, y1: cy - 18, x2: 867, y2: cy + 18, stroke: C.ink, 'stroke-width': 1.5, 'stroke-dasharray': '3 3' });
      const num = S.el('t', 1116, cy - 13, 62, 0, '');
      Object.assign(num.style, { fontSize: '21px', fontWeight: 700, textAlign: 'left' });
      return { f, inWire, holder, pic, edge, name, w2, bars, w3, fill, num, ok };
    });

    return t => {
      rows.forEach((r, i) => {
        const u = t - i * ONE, active = u >= 0 && u < ONE;
        r.inWire.set(inOut(seg(u, 0, 0.3)), active && u < 0.75, t);
        const reveal = inOut(seg(u, 0.25, 0.5));
        r.holder.style.opacity = u > 0.2 ? 1 : 0.18;
        r.pic.style.clipPath = `inset(0 0 ${(1 - reveal) * 100}% 0)`;
        r.edge.style.top = `${reveal * 76 - 2}px`; r.edge.style.display = active && reveal < 1 ? 'block' : 'none';
        r.name.style.opacity = u > 0.2 ? 1 : 0.3;
        r.w2.set(seg(u, 0.7, 0.12), active && u > 0.7, t * 2);
        r.bars.forEach((b, j) => {
          const on = u > 0.8 + j * 0.08;
          b.setAttribute('fill', on ? (active && u < 1.2 + j * 0.08 ? '#6366f1' : '#c7d2fe') : '#e8eaef');
        });
        r.w3.set(inOut(seg(u, 1.05, 0.22)), active && u > 1.05, t * 2);
        const g = outExpo(seg(u, 1.2, 0.35)), low = r.f.acc < 50;
        r.fill.style.width = `${(r.f.acc / 90) * 100 * g}%`;
        r.fill.style.background = i === 0 ? '#9aa4b2' : low ? C.red : C.blue;
        r.num.textContent = u > 1.2 ? r.f.acc.toFixed(1) : '';
        r.num.style.opacity = g;
        r.num.style.color = i === 0 ? C.sub : low ? C.red : C.blue;
        if (r.ok) r.ok.set(u > 1.2, r.f.pred === r.f.true);
      });
    };
  });
};

/* ───────────────────────── 3 · representation probes ───────────────────────── */
window.mountProbes = (host, item) => {
  const D = window.FLOWS, P = D.probes, TOTAL = 13.5;
  const hit = k => item.probe[k] === item.true;               // feats: clip 3,6,9,final · dino 3,6,9,final · highpass · dct
  return liveStage(host, { x: 20, y: 130, w: 1100, h: 520 }, TOTAL, S => {
    S.img(item ? item.img : D.method[0].img, 37, 224, 150, 14);
    const BX = 420, STEP = 47, BW = 33;
    const bx = n => BX + (n - 1) * STEP;                                     // left edge of block n (1..12)
    const FX = bx(12) + 78;                                                  // "final" output
    const xs = [bx(3) + BW / 2, bx(6) + BW / 2, bx(9) + BW / 2, FX + 34];

    function lane(y, name, col, light, values, startWire, t0, off) {
      const feed = S.wire(startWire);
      const label = S.el('t', 232, y + 6, 175, 0, name);
      Object.assign(label.style, { fontSize: '18px', fontWeight: 700, textAlign: 'left', color: col });
      const links = [], blocks = [], texts = [];
      for (let n = 1; n <= 12; n++) {
        blocks.push(S.shape('rect', { x: bx(n), y, width: BW, height: 52, rx: 7, 'stroke-width': 1.5 }));
        texts.push(S.text(bx(n) + BW / 2, y + 17, 34, String(n), 13, C.sub));
        if (n < 12) links.push(S.shape('line', { x1: bx(n) + BW + 2, y1: y + 26, x2: bx(n + 1) - 2, y2: y + 26, 'stroke-width': 3 }));
      }
      const tail = S.wire(`M ${bx(12) + BW + 3} ${y + 26} L ${FX - 2} ${y + 26}`, { dots: 1, color: col });
      const final = S.el('finalpill', FX, y + 9, 68, 34, 'final');
      /* tapped tokens drop into a linear probe; bar height = its accuracy */
      const base = y + 190;
      const taps = [3, 6, 9, 'f'].map((at, j) => {
        const drop = S.wire(`M ${xs[j]} ${at === 'f' ? y + 46 : y + 55} L ${xs[j]} ${y + 74}`, { dots: 1, color: col });
        const token = S.shape('rect', { x: xs[j] - 8, width: 16, height: 16, rx: 4, fill: col });
        const bar = S.el('pbar', xs[j] - 30, base, 60, 0);
        const num = S.el('t', xs[j] - 40, base - 20, 80, 0, '');
        Object.assign(num.style, { fontSize: '18px', fontWeight: 700 });
        const ok = item ? mark(S, xs[j] + 32, base - 22, 20) : null;
        return { drop, token, bar, num, ok, k: off + j, v: values[j], when: at === 'f' ? 12.9 : at };
      });
      S.shape('line', { x1: bx(1), y1: base + 0.5, x2: FX + 70, y2: base + 0.5, stroke: C.line, 'stroke-width': 1.5 });
      const head = S.shape('circle', { cy: y + 26, r: 9, fill: '#fff', stroke: col, 'stroke-width': 4 });

      return t => {
        const SPEED = 0.27;                                                  // seconds per block
        const u = t - t0, pos = u / SPEED;                                   // how many blocks the token has passed
        feed.set(inOut(seg(t, t0 - 0.55, 0.55)), t > t0 - 0.55 && u < 12.6 * SPEED, t);
        blocks.forEach((b, i) => {
          const n = i + 1, done = pos >= n, hot = pos >= n - 1 && pos < n, tapped = n === 3 || n === 6 || n === 9;
          b.setAttribute('fill', hot ? col : done ? light : '#f4f5f8');
          b.setAttribute('stroke', done || hot ? col : '#c9ced8');
          b.setAttribute('stroke-width', tapped ? 3 : 1.5);
          texts[i].style.color = hot ? '#fff' : tapped ? col : C.sub;
          texts[i].style.fontWeight = tapped ? 700 : 400;
          if (i < 11) links[i].setAttribute('stroke', pos >= n ? col : '#dde1e8');
        });
        head.style.display = u > 0 && pos < 12 ? '' : 'none';
        head.setAttribute('cx', bx(1) + BW / 2 + Math.max(0, pos - 0.5) * STEP);
        tail.set(seg(pos, 12, 0.6), pos > 12 && pos < 13.6, t * 2);
        final.style.background = pos >= 12.6 ? col : '#fff';
        final.style.color = pos >= 12.6 ? '#fff' : C.sub;
        final.style.borderColor = pos >= 12.6 ? col : '#c9ced8';
        return taps.map((tp, j) => {
          const since = (pos - tp.when) * SPEED;                             // seconds after this tap fired
          tp.drop.set(seg(since, 0, 0.2), since > 0 && since < 0.55, t * 2);
          const fall = inOut(seg(since, 0.05, 0.35));
          tp.token.style.display = since > 0.05 && since < 0.45 ? '' : 'none';
          tp.token.setAttribute('y', lerp(y + 50, y + 80, fall));
          const g = outExpo(seg(since, 0.35, 0.55)), h = 100 * (tp.v / 100) * g;
          Object.assign(tp.bar.style, { top: `${base - h}px`, height: `${h}px` });
          tp.num.textContent = since > 0.35 ? tp.v.toFixed(1) : '';
          tp.num.style.opacity = g;
          tp.num.style.top = `${base - h - 24}px`;
          if (tp.ok) { tp.ok.set(since > 0.35, hit(tp.k)); tp.ok.style.top = `${base - h - 22}px`; }
          return { tp, j, since };
        });
      };
    }

    const clip = lane(150, 'CLIP ViT-B/32', '#2563eb', '#dbe7fd', P.clip, 'M 191 280 C 215 280 200 176 228 176', 0.7, 0);
    const dino = lane(390, 'DINOv2 ViT-S/14', '#7c3aed', '#ebe2fd', P.dino, 'M 191 320 C 220 320 200 416 228 416', 5.0, 4);
    ['block 3', 'block 6', 'block 9', 'final'].forEach((s, j) => { S.text(xs[j], 346, 90, s, 14, C.sub); S.text(xs[j], 586, 90, s, 14, C.sub); });
    S.el('probetag', 300, 258, 150, 56).innerHTML = 'probe<br>accuracy &#8594;';
    S.el('probetag', 300, 498, 150, 56).innerHTML = 'probe<br>accuracy &#8594;';

    /* simple hand-made statistics as a baseline */
    const base = [['High-pass stats', P.highpass, 440], ['DCT stats', P.dct, 860]].map(([name, v, x]) => {
      const lab = S.el('t', x - 210, 622, 190, 0, name);
      Object.assign(lab.style, { fontSize: '14px', textAlign: 'right' });
      const track = S.el('htrack', x - 10, 622, 190, 18), fill = document.createElement('div');
      fill.className = 'hfill'; fill.style.background = C.orange; track.append(fill);
      const num = S.el('t', x + 188, 621, 52, 0, '');
      Object.assign(num.style, { fontSize: '17px', fontWeight: 700, color: C.orange, textAlign: 'left' });
      const ok = item ? mark(S, x + 236, 620, 20) : null;
      return { fill, num, v, ok };
    });
    const baseTitle = S.el('t', 37, 622, 190, 0, 'Hand-crafted:');
    Object.assign(baseTitle.style, { fontSize: '14px', fontWeight: 700, textAlign: 'left' });

    return t => {
      const rows = [clip(t), dino(t)];
      base.forEach((b, i) => {
        const g = outExpo(seg(t, 9.4 + i * 0.35, 0.6));
        b.fill.style.width = `${b.v * g}%`;
        b.num.textContent = t > 9.4 + i * 0.35 ? b.v.toFixed(1) : '';
        b.num.style.opacity = g;
        if (b.ok) b.ok.set(t > 9.4 + i * 0.35, hit(8 + i));
      });
      rows.forEach(list => list.forEach(({ tp, j }) => {
        const best = j === 1 && t > 10.5;
        tp.bar.style.background = best ? 'linear-gradient(180deg,#f59e0b,#d97706)' : '';
        tp.bar.style.boxShadow = best ? `0 0 ${10 + 6 * Math.sin(t * 5)}px rgba(217,119,6,.7)` : 'none';
        tp.num.style.color = best ? '#b45309' : C.ink;
      }));
    };
  });
};
})();
