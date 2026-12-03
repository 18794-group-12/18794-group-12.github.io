/* Chapter 1 · Intro: title, the attribution pipeline, two ways to be right + the method map. */
(() => {
const { beat, seg, out, outBack, inOut, lerp, C, IMG, POOL, builder, show, hostLive } = V;
const D = window.DATA;
const GEN = ['sd_3', 'sdxl', 'flux_1', 'pixart_alpha', 'kandinsky', 'kolors', 'if', 'sd_cascade', 'lumina', 'hyper_sd'];

/* ───────── 1 · title ───────── */
SCENES.title = host => {
  const B = builder(host);
  const titleLines = ['How Much of AI Image Attribution Is', 'Content vs. Fingerprint?'];
  const line = B.el('ab', 0, 118, 1280, 130);
  line.style.cssText += 'display:flex;flex-direction:column;align-items:center;gap:4px;font-size:48px;line-height:1.2;font-weight:700;letter-spacing:-.02em';
  const ws = titleLines.flatMap(txt => {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;justify-content:center;gap:13px';
    line.append(row);
    return txt.split(' ').map(w => { const s = document.createElement('span'); s.textContent = w; s.style.display = 'inline-block'; row.append(s); return s; });
  });

  const S = 104, G = 14, X0 = (1280 - (10 * S + 9 * G)) / 2, Y = 276;
  const pics = GEN.map((g, k) => B.img(`${IMG}${g}_60_8_train.jpg`, X0 + k * (S + G), Y, S, S, 12));
  const qs = GEN.map((g, k) => { const p = B.el('ab', X0 + k * (S + G), Y + S + 12, S, 28, '?'); p.style.cssText += `;text-align:center;font-weight:700;color:${C.sub};line-height:28px;font-size:16px`; return p; });
  const names = D.names.map((n, k) => { const p = B.el('ab', X0 + k * (S + G), Y + S + 12, S, 28, n); p.style.cssText += `;text-align:center;font-weight:700;color:${C.blue};line-height:28px;white-space:nowrap;font-size:${n.length > 8 ? '13px' : '14px'}`; return p; });
  const authors = B.text(640, 478, 'Shane Chen  ·  Yuxuan Hu  ·  Zihui Jin  ·  Sabrina Li  ·  Ilai Tamari', 20, C.ink, 500);
  const team = B.text(640, 518, '18-794  ·  Group 12', 20, C.ink, 500);
  const url = B.text(640, 560, 'https://18794-group-12.github.io', 18, C.blue, 500);

  return {
    render(t) {
      ws.forEach((w, i) => { const p = out(seg(t, 0.4 + i * 0.12, 0.7)); w.style.opacity = p; w.style.transform = `translateY(${(1 - p) * 26}px)`; });
      pics.forEach((p, k) => show(p, outBack(seg(t, 2.4 + k * 0.1, 0.55)), { dy: 22, scale: 0.08 }));
      qs.forEach((q, k) => show(q, out(seg(t, beat('title', 1, 5) + k * 0.05, 0.4))));
      const b2 = beat('title', 2, 11);
      qs.forEach((q, k) => { if (t > b2 + k * 0.08) q.style.visibility = 'hidden'; });
      names.forEach((n, k) => show(n, out(seg(t, b2 + k * 0.08, 0.4)), { dy: 8 }));
      show(authors, out(seg(t, b2 + 1.2, 0.8)));
      show(team, out(seg(t, b2 + 1.6, 0.8)));
      show(url, out(seg(t, b2 + 2.0, 0.8)));
    },
  };
};

/* ───────── 2 · the pipeline (slide-assets batches.js) ───────── */
SCENES.pipeline = host => {
  const { player } = hostLive(host, 'mountBatches', { x: 50, y: 78, w: 1180, h: 560 });
  const B = builder(host);
  const cap = B.el('caption', 0, 0, null, null, '3 prompts × 10 generators = 30 test images  ·  real α = 0 model scores  ·  <b>77.3%</b> on all 1,600 balanced test images, chance is 10%');
  cap.style.left = '0'; cap.style.top = '646px';
  const END = player.timeline.TOTAL - 0.02, SPEED = 1.5;
  return { render(t) { player.seek(Math.min(t * SPEED, END)); show(cap, out(seg(t, 1.0, 0.8)), { dy: 0 }); } };
};

/* ───────── 3 · two ways to be right, then the method map ───────── */
SCENES.overview = host => {
  const B = builder(host);
  const A = B.el('ab', 0, 0, 1280, 720); const BA = builder(A);
  const M = B.el('ab', 0, 0, 1280, 720); const BM = builder(M);

  // (a) fingerprint vs shortcut
  const div = BA.el('ab', 639, 110, 2, 400); div.style.background = C.line;
  const lt = BA.text(320, 112, 'Fingerprint', 32, C.blue, 700), ls = BA.text(320, 158, 'same prompt, different traces', 17, C.sub);
  const S = 172, LX = 320 - (3 * S + 2 * 18) / 2;
  const same = D.twoWays.same.map((x, k) => ({
    p: BA.img(`${POOL}seen/${x.id}.jpg`, LX + k * (S + 18), 218, S),
    n: BA.el('pill blue', LX + k * (S + 18) + S / 2 - 60, 404, 120, null, D.names[x.true]),
  }));
  const lnote = BA.text(320, 470, 'the model reads <b style="color:#3c3c43">how</b> each generator draws', 18, C.sub);
  const rt = BA.text(960, 112, 'Shortcut', 32, C.red, 700), rs = BA.text(960, 158, 'at α = 1, the content gives it away', 17, C.sub);
  const R = 126, RX = 690;
  const train = D.twoWays.train.map((id, k) => BA.img(`${POOL}seen/${id}_t.jpg`, RX + k * (R + 10), 240, R));
  const sv = BA.svg();
  const arr = BA.path(sv, 'M1104 303 H1150', C.red, 4), head = BA.path(sv, 'M1138 291 L1152 303 L1138 315', C.red, 4);
  const verdict = BA.el('verdict no', 1160, 283, 92, null, D.names[D.twoWays.home]);
  const rnote = BA.text(RX + (3 * R + 20) / 2, 400, `only ${D.names[D.twoWays.home]} drew “${D.twoWays.cls}” in training`, 17, C.sub);
  const rnote2 = BA.text(960, 470, 'the model reads <b style="color:#3c3c43">what</b> is in the picture', 18, C.sub);
  const q = BA.text(640, 548, 'Both give the right answer on a test set that looks like training. Only one is real.', 19, C.ink, 600);

  // (b) method map: Data → Transform → Model → Test
  const W = 252, G = 54, X0 = (1280 - (4 * W + 3 * G)) / 2, Y = 178, H = 300;
  const xs = [0, 1, 2, 3].map(k => X0 + k * (W + G));
  const steps = ['Data', 'Transform', 'Model', 'Test'].map((s, k) => BM.el('step', xs[k], 128, W, 30, `<span>${k + 1}</span>${s}`));
  const msv = BM.svg();
  const wires = [0, 1, 2].map(k => BM.path(msv, `M${xs[k] + W + 6} ${Y + H / 2} H${xs[k + 1] - 6}`, 'url(#vg)', 3));
  const panels = [
    `<div class="thumbs">${['sd_3_2_8_train', 'sdxl_2_8_train', 'flux_1_2_8_train'].map(id => `<img src="${IMG}${id}.jpg">`).join('')}</div>
     <b>10 generators</b><em>α ∈ {0, .25, .5, .75, 1} · 3 seeds</em><em>640 training images</em>`,
    `<div class="chip"><b>Filters</b><em>gray · high-pass · blur</em></div><div class="chip"><b>Crops</b><em>224 · 64 · 32 px · resize</em></div>`,
    `<div class="chip"><b>ResNet</b><em>ResNet-18, all layers fine-tuned</em></div><div class="chip"><b>Probes</b><em>frozen CLIP · DINOv2 + linear</em></div>`,
    [['Confounded-seen', 160, 'blue'], ['Balanced-seen', 1600, 'green'], ['Novel-prompt', 3000, 'grey']]
      .map(([n, c, tone]) => `<div class="tcard ${tone}"><b>${n}</b><em>${c.toLocaleString('en')} images</em></div>`).join(''),
  ].map((html, k) => BM.el('mpanel', xs[k], Y, W, H, html));
  const mq = BM.text(640, 530, 'Question: does the model read the <span style="color:#3451b2">fingerprint</span>, or the <span style="color:#d5393e">prompt</span>?', 24, C.ink, 700);

  return {
    render(t) {
      const b = k => beat('overview', k, [0.5, 4, 9.6, 16.9, 22.2][k]);
      const L = b(1) - 0.3, R = b(2) - 0.3, Q = b(3), M0 = b(4) - 0.4;   // left side, right side, the point, the map
      const fa = 1 - seg(t, M0 - 0.6, 0.5);
      A.style.opacity = fa; A.style.visibility = fa > 0 ? 'visible' : 'hidden';
      show(div, seg(t, 0.3, 0.6), { dy: 0 });
      show(lt, out(seg(t, L, 0.6))); show(ls, out(seg(t, L + 0.3, 0.6)));
      same.forEach((x, k) => { show(x.p, outBack(seg(t, L + 0.6 + k * 0.25, 0.6)), { scale: 0.06 }); show(x.n, out(seg(t, L + 1.6 + k * 0.2, 0.4)), { dy: 6 }); });
      show(lnote, out(seg(t, L + 2.6, 0.6)));
      show(rt, out(seg(t, R, 0.6))); show(rs, out(seg(t, R + 0.3, 0.6)));
      train.forEach((p, k) => show(p, outBack(seg(t, R + 0.9 + k * 0.25, 0.6)), { scale: 0.06 }));
      arr.draw(inOut(seg(t, R + 2.6, 0.5))); head.draw(inOut(seg(t, R + 3.0, 0.3)));
      show(verdict, outBack(seg(t, R + 3.2, 0.5)), { dy: 0, scale: 0.3 });
      show(rnote, out(seg(t, R + 3.7, 0.6))); show(rnote2, out(seg(t, R + 4.6, 0.6)));
      show(q, out(seg(t, Q, 0.8)));

      const fm = seg(t, M0, 0.5);
      M.style.visibility = fm > 0 ? 'visible' : 'hidden';
      steps.forEach((s, k) => show(s, out(seg(t, M0 + 0.2 + k * 0.45, 0.5))));
      panels.forEach((p, k) => show(p, outBack(seg(t, M0 + 0.4 + k * 0.45, 0.6)), { scale: 0.05 }));
      wires.forEach((w, k) => w.draw(inOut(seg(t, M0 + 1.0 + k * 0.45, 0.5))));
      show(mq, out(seg(t, M0 + 5.0, 0.8)));
    },
  };
};
})();
