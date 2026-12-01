/* Chapter 4 · Experiments: filters (slide-assets flows.js) and crops (a time-driven copy of the site's CropFlow). */
(() => {
const { beat, seg, out, inOut, outBack, lerp, C, POOL, builder, show, hostLive } = V;
const D = window.DATA;

/* ───────── 10 · filters: one pass, then two read-outs ───────── */
SCENES.filters = host => {
  const { player } = hostLive(host, 'mountFilters', { x: 40, y: 80, w: 1200, h: 556 });
  const B = builder(host);
  const L = player.timeline.TOTAL;
  const caps = [
    'Bars: balanced-seen accuracy, mean of 3 runs  ·  ✓ ✗: this image under each filter  ·  dashed line = 10% chance',
    'Grayscale <b>73.2</b>, high-pass <b>79.5</b>: colour and content are not needed',
    'Blur σ = 4 <b style="color:#dc2626">39.9</b>, σ = 16 <b style="color:#dc2626">25.8</b>: remove the fine detail and the signal is gone',
  ].map(s => { const c = B.el('caption', 0, 646, null, null, s); c.style.left = '0'; return c; });
  return {
    render(t) {
      player.seek(Math.min(t, L - 0.02));
      const at = [0.8, beat('filters', 1, L + 1), beat('filters', 2, L + 11)];
      const k = t < at[1] ? 0 : t < at[2] ? 1 : 2;
      caps.forEach((c, i) => show(c, i === k ? out(seg(t, at[i], 0.6)) : 0, { dy: 0 }));
    },
  };
};

/* ───────── 11 · crops: shrink the crop, watch accuracy fall ───────── */
const CROPS = [
  { side: 224, label: '224 crop' }, { side: 64, label: '64 crop' }, { side: 32, label: '32 crop' }, { side: 1024, label: 'Resize to 224' },
];
SCENES.crops = host => {
  const B = builder(host);
  const it = D.crop;
  const L = 360, IX = 60, IY = 150, VX = 470, VY = 150, T0 = beat('crops', 1, 1.6) - 0.4, STEP = Math.max(2.4, (beat('crops', 2, T0 + 7.8) - T0) / 3);
  B.text(IX + L / 2, 112, '1024 px image', 19, C.ink, 700);
  B.text(VX + L / 2, 112, 'Model input', 19, C.ink, 700);
  B.text(1040, 112, 'Balanced-seen accuracy', 19, C.ink, 700);
  const photo = B.img(`${POOL}seen/${it.id}.jpg`, IX, IY, L, L, 14);
  const mark = B.el('cropmark', 0, 0, 0, 0);
  const sv = B.svg();
  const l1 = B.shape(sv, 'line', { stroke: '#ef4444', 'stroke-width': 1.5, opacity: 0.55 });
  const l2 = B.shape(sv, 'line', { stroke: '#ef4444', 'stroke-width': 1.5, opacity: 0.55 });
  const view = B.el('cview', VX, VY, L, L, `<canvas width="${L * 2}" height="${L * 2}"></canvas>`);
  const cv = view.querySelector('canvas');
  const size = B.text(VX + L / 2, VY + L + 14, '', 16, C.sub);

  const rows = CROPS.map((c, k) => {
    const y = 160 + k * 104, acc = it.acc[k], tone = acc < 50 ? C.red : C.blue;
    const hi = B.el('chi', 850, y - 6, 400, 96);
    const th = B.el('cthumb', 860, y, 84, 84, '<canvas width="168" height="168"></canvas>');
    B.text(962, y + 8, c.label, 18, C.ink, 700, 'l');
    const tr = B.el('ctrack', 962, y + 44, 190, 22, `<i style="background:${tone}"></i><span style="left:10%"></span>`);
    const num = B.text(1240, y + 41, `${acc.toFixed(1)}%`, 20, tone, 700, 'r');
    const ok = it.pred[k] === it.true;
    const m = B.el(`mark ${ok ? 'ok' : 'no'}`, 1210, y + 4, null, null, ok ? '✓' : '✕');
    return { hi, th, tr: tr.querySelector('i'), num, m, acc, cv: th.querySelector('canvas') };
  });
  const cap = B.el('caption', 0, 646, null, null, `✓ ✗: what the model said for this image (made by ${D.names[it.true]})  ·  tick = 10% chance`); cap.style.left = '0';

  const mid = new Image(), tile = new Image();
  mid.src = `${POOL}seen/${it.id}.jpg`; tile.src = `${POOL}seen/${it.id}_c.jpg`;
  /* what the model sees: a `side` px centre crop of the 1024 px image, resized to 224 if larger */
  function paint(canvas, side) {
    if (!mid.complete || !tile.complete || !mid.naturalWidth) return;
    const s = Math.max(8, Math.min(1024, side)), n = Math.round(Math.min(224, s));
    const off = document.createElement('canvas'); off.width = off.height = n;
    const o = off.getContext('2d'); o.imageSmoothingQuality = 'high';
    if (s <= 224) o.drawImage(tile, (224 - s) / 2, (224 - s) / 2, s, s, 0, 0, n, n);
    else { const k = mid.naturalWidth / 1024; o.drawImage(mid, ((1024 - s) / 2) * k, ((1024 - s) / 2) * k, s * k, s * k, 0, 0, n, n); }
    const g = canvas.getContext('2d'); g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, canvas.width, canvas.height); g.drawImage(off, 0, 0, canvas.width, canvas.height);
  }
  let thumbsDone = false, lastSide = -1;
  return {
    async render(t) {
      if (!mid.complete || !tile.complete) await Promise.all([mid.decode(), tile.decode()]).catch(() => 0);
      if (!thumbsDone && mid.naturalWidth) { rows.forEach((r, k) => paint(r.cv, CROPS[k].side)); thumbsDone = true; }
      const k = Math.max(-1, Math.min(3, Math.floor((t - T0) / STEP)));
      // side glides geometrically from the previous crop to this one
      let side = 1024;
      if (k >= 0) {
        const from = k === 0 ? 1024 : CROPS[k - 1].side, to = CROPS[k].side;
        const u = inOut(seg(t, T0 + k * STEP, 0.8));
        side = from * (to / from) ** u;
      }
      if (Math.abs(side - lastSide) > 0.01) { paint(cv, side); lastSide = side; }
      const box = (Math.min(1024, side) / 1024) * L, bx = IX + (L - box) / 2, by = IY + (L - box) / 2;
      Object.assign(mark.style, { left: `${bx}px`, top: `${by}px`, width: `${box}px`, height: `${box}px`, opacity: k < 0 ? 0 : 1 });
      for (const [ln, y1, y2] of [[l1, by, VY], [l2, by + box, VY + L]]) {
        ln.setAttribute('x1', bx + box); ln.setAttribute('y1', y1); ln.setAttribute('x2', VX); ln.setAttribute('y2', y2);
        ln.style.opacity = k < 0 ? 0 : 1;
      }
      const n = Math.round(Math.min(224, side));
      size.innerHTML = k < 0 ? '' : side > 230 ? `whole image → ${n} × ${n} px` : `${n} × ${n} px, shown enlarged`;
      rows.forEach((r, i) => {
        const p = out(seg(t, T0 + i * STEP + 0.6, 0.9));
        r.hi.classList.toggle('on', i === k);
        r.th.classList.toggle('done', i <= k); r.th.classList.toggle('on', i === k);
        r.tr.style.width = `${r.acc * p}%`;
        show(r.num, i <= k ? seg(t, T0 + i * STEP + 0.9, 0.4) : 0, { dy: 0 });
        show(r.m, i <= k ? outBack(seg(t, T0 + i * STEP + 1.2, 0.4)) : 0, { dy: 0, scale: 0.4 });
      });
      show(cap, out(seg(t, 0.8, 0.6)), { dy: 0 });
    },
  };
};
})();
