/* Chapter 5 · Results: one image through the five α models (time-driven copy of the site's AlphaSweep), take-aways. */
(() => {
const { beat, seg, out, inOut, outBack, lerp, C, POOL, builder, show } = V;
const D = window.DATA;
const argmax = v => v.reduce((b, x, i) => (x > v[b] ? i : b), 0);

/* ───────── 13 · one image, five models ───────── */
SCENES.sweep = host => {
  const B = builder(host);
  const it = D.sweep;
  const BASE = 520, HMAX = 300, X0 = 548, STEP = 158, BW = 46;
  const photo = B.img(`${POOL}seen/${it.id}.jpg`, 70, 120, 290, 290, 14);
  const made = B.el('who ok', 70, 428, 290, null, `<em>made by</em><b>${D.names[it.true]}</b>`);
  const owns = B.el('who no', 70, 498, 290, null, `<em>owns “${it.cls}” in training</em><b>${D.names[it.home]}</b>`);
  const sv = B.svg();
  B.shape(sv, 'line', { x1: X0 - 90, x2: X0 + 4 * STEP + 80, y1: BASE + 0.5, y2: BASE + 0.5, stroke: C.line, 'stroke-width': 2 });
  const cols = it.alphas.map((a, k) => {
    const p = it.probs[k], pred = argmax(p), cx = X0 + k * STEP;
    const tone = pred === it.true ? 'ok' : pred === it.home ? 'no' : 'other';
    const v = B.el(`verdict ${tone}`, cx - 72, 120, 144, null, D.names[pred]); v.style.fontSize = '16px';
    const bars = [[p[it.true], C.green, -BW / 2 - 4], [p[it.home], C.red, BW / 2 + 4]].map(([val, color, dx]) => {
      const h = Math.max(3, val * HMAX);
      const b = B.el('bar', cx + dx - BW / 2, BASE - h, BW, h); b.style.background = color; b.style.transformOrigin = '50% 100%';
      const n = B.text(cx + dx, BASE - h - 24, `${Math.round(val * 100)}%`, 15, color, 700);
      return { b, n, val, cx: cx + dx };
    });
    const lab = B.text(cx, BASE + 14, `α = ${a}`, 19, C.ink, 700);
    return { v, bars, lab };
  });
  const line = key => B.path(sv, cols.map((c, k) => `${k ? 'L' : 'M'}${c.bars[key].cx},${BASE - c.bars[key].val * HMAX}`).join(' '), key ? C.red : C.green, 2.5);
  const lines = [line(0), line(1)];
  lines.forEach(l => l.node.style.opacity = 0.6);
  const leg = B.text(X0 + 2 * STEP, 82, '<span style="color:#16a34a">■</span> score for the real generator &nbsp;&nbsp; <span style="color:#dc2626">■</span> score for the prompt\'s home generator', 15, C.sub);
  const cap = B.el('caption', 0, 646, null, null, 'One balanced-seen test image  ·  five ResNet-18s trained at α = 0 … 1 (seed 0)  ·  top: each model\'s answer'); cap.style.left = '0';
  return {
    render(t) {
      show(photo, outBack(seg(t, 0.4, 0.6)), { scale: 0.05 });
      const B1 = beat('sweep', 1, 1.8), B2 = beat('sweep', 2, 3.2);
      show(made, out(seg(t, 1.2, 0.5))); show(owns, out(seg(t, B1, 0.5)));
      show(leg, out(seg(t, B2 - 0.4, 0.5)));
      cols.forEach((c, k) => {
        const d = B2 + k * 1.6;
        show(c.lab, out(seg(t, d, 0.4)), { dy: 6 });
        c.bars.forEach(b => {
          const p = out(seg(t, d + 0.1, 0.8));
          b.b.style.transform = `scaleY(${p})`; b.b.style.visibility = p > 0 ? 'visible' : 'hidden';
          show(b.n, seg(t, d + 0.7, 0.4), { dy: 4 });
        });
        show(c.v, outBack(seg(t, d + 0.9, 0.45)), { dy: 0, scale: 0.3 });
      });
      lines.forEach(l => l.draw(inOut(seg(t, B2 + 4 * 1.6 + 1.2, 1.4))));
      show(cap, out(seg(t, 0.8, 0.6)), { dy: 0 });
    },
  };
};

/* ───────── 15 · take-aways ───────── */
SCENES.takeaways = host => {
  const B = builder(host);
  const f = Object.fromEntries(D.filters.map(x => [x.name, x.acc]));
  const cur = D.curve;
  const cards = [
    { n: `${f['High-pass']}%`, k: 'with a high-pass filter', m: 'The traces are real, and they live in high frequencies', d: `Blur drops accuracy to ${f['Blur σ=16']}%; a 32 px crop to 21.8%.`, c: C.blue },
    { n: `${D.probes.clip[1]} → ${D.probes.clip[3]}`, k: 'CLIP block 6 → final layer', m: 'Frozen encoders keep them only in the middle layers', d: 'The final layer keeps the meaning and throws the traces away.', c: C.violet },
    { n: `${cur.test_confounded[4].mean} vs ${cur.test_clean_seen[4].mean}`, k: 'confounded vs balanced, α = 1', m: 'Confounded data teaches the prompt, and hides it', d: 'A test set confounded the same way rewards the shortcut. Test on balanced and novel prompts.', c: C.red },
  ].map((x, k) => {
    const el = B.el('take', 70 + k * 390, 200, 360, null,
      `<div class="n" style="color:${x.c}">${x.n}</div><div class="k">${x.k}</div><div class="m">${x.m}</div><div class="d">${x.d}</div>`);
    el.style.borderTop = `5px solid ${x.c}`;
    return el;
  });
  return { render(t) { cards.forEach((c, k) => show(c, outBack(seg(t, beat('takeaways', k + 1, 0.6 + k * 2.2) - 0.2, 0.7)), { dy: 24, scale: 0.04 })); } };
};
})();
