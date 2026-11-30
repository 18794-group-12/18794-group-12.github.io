/* Live attribution pipeline (cropped to its content by stage.js): one long row of images moves past,
   only the current one is lit, the ten scores grow below it, and the image drops into the slot of the
   model it was given to. Each model keeps one image; a new one replaces the old one.
   renderAt(t) is a pure function of time. Data: batches.data.js (tools/batches.py). Frame: stage.js. */
window.mountBatches = function (host) {
const D = window.BATCHES;
const ITEMS = D.batches.flatMap(b => b.items), N = ITEMS.length;
const { stage, play } = stageFrame(host, { x: 30, y: 12, w: 1220, h: 556 });
stage.innerHTML = `
  <div id="cols"></div>
  <div id="strip"></div>
  <div id="verdict"><span id="vTruth" class="badge"></span></div>
  <svg class="layer" width="1280" height="720">
    <defs>
      <linearGradient id="grad" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#3b82f6" stop-opacity="0"/><stop offset=".25" stop-color="#3b82f6"/>
        <stop offset=".7" stop-color="#8b5cf6"/><stop offset="1" stop-color="#8b5cf6" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="borderGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b82f6"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient>
    </defs>
    <rect id="frameBox" fill="none" stroke="#e5e5e5" stroke-width="2"/>
    <rect id="border" fill="none" stroke="url(#borderGrad)" stroke-width="3.5" stroke-linecap="round" pathLength="100"/>
    <path id="beamBase" fill="none" stroke="#a3a3a3" stroke-opacity=".28" stroke-width="2.5" stroke-linecap="round"/>
    <path id="beam" fill="none" stroke="url(#grad)" stroke-width="3.5" stroke-linecap="round"/>
  </svg>
  <div id="slots"></div>
  <div id="flyer"></div>
`;
const $ = id => stage.querySelector('#' + id);
const make = (tag, cls, parent, style = '') => { const n = document.createElement(tag); if (cls) n.className = cls; n.style.cssText = style; parent.append(n); return n; };

/* ---------- layout (all in slide pixels) ---------- */
const S = 172, SMALL = 104, CY = 110, STEP = 116, EXTRA = 40;   // current size, others, strip centre line, spacing
const COLW = 120, COL0 = 40;                                    // ten score columns
const BASE = 398, BARH = 100, BARW = 52;                        // bar baseline, full height, width
const SLOT = 96, SLOTY = 440;                                   // the one image each model keeps
const colX = c => COL0 + c * COLW + COLW / 2;

const cols = D.names.map((name, c) => {
  const hi = make('div', 'hi', $('cols'), `left:${COL0 + c * COLW + 6}px;top:268px;width:${COLW - 12}px;height:298px`);
  const track = make('div', 'track', $('cols'), `left:${colX(c) - BARW / 2}px;top:${BASE - BARH}px;width:${BARW}px;height:${BARH}px`);
  const fill = make('div', 'fill', track);
  const num = make('div', 'num', $('cols'), `left:${colX(c) - 50}px`);
  const label = make('div', 'name', $('cols'), `left:${colX(c) - 60}px;top:${BASE + 8}px`);
  label.textContent = name;
  make('div', 'slot', $('cols'), `left:${colX(c) - SLOT / 2}px;top:${SLOTY}px;width:${SLOT}px;height:${SLOT}px`);
  return { hi, fill, num, label };
});
const icon = ok => `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"><path d="${ok ? 'M20 6 9 17l-5-5' : 'M18 6 6 18M6 6l12 12'}"/></svg>`;
const kept = D.names.map((_, c) => ({
  img: make('img', 'photo', $('slots'), `left:${colX(c) - SLOT / 2}px;top:${SLOTY}px;width:${SLOT}px;height:${SLOT}px`),
  dot: make('div', 'dot', $('slots'), `left:${colX(c) + SLOT / 2 - 13}px;top:${SLOTY + SLOT - 13}px`),
  cap: make('div', 'slotcap', $('slots'), `left:${colX(c) - 60}px;top:${SLOTY + SLOT + 10}px`),
}));
const strip = Array.from({ length: 14 }, () => make('img', 'photo', $('strip')));
const flyer = make('img', 'photo', $('flyer'));
for (const [k, v] of Object.entries({ x: 640 - S / 2 - 8, y: CY - S / 2 - 8, width: S + 16, height: S + 16, rx: 20 })) {
  $('border').setAttribute(k, v); $('frameBox').setAttribute(k, v);
}
const setSrc = (img, src) => { if (img.getAttribute('src') !== src) img.src = src; };

/* ---------- timeline (seconds) ---------- */
const T = { enter: 0.22, grow: 0.26, hold: 0.24, fly: 0.3 };
const ITEM = Object.values(T).reduce((a, b) => a + b), END = 1.6;
const TOTAL = ITEM * N + END;
const clamp = x => Math.max(0, Math.min(1, x));
const inOut = x => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const outExpo = x => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));                       // the easing Magic UI's beam uses

function renderAt(t) {
  t = ((t % TOTAL) + TOTAL) % TOTAL;
  const done = t >= ITEM * N;                                // short pause after the last image
  const k = done ? N - 1 : Math.floor(t / ITEM);
  let u = t - k * ITEM;
  const phase = {};
  for (const [name, d] of Object.entries(T)) { phase[name] = done ? 1 : clamp(u / d); u -= d; }
  const it = ITEMS[k], ok = it.pred === it.true;
  const deciding = phase.grow >= 1;
  const flying = phase.fly > 0 && phase.fly < 1;
  const landed = k + (phase.fly >= 1 ? 1 : 0);               // how many images already sit in a slot

  /* top: the whole row moves one step; waiting images are on the left, finished ones on the right */
  const pos = k - 1 + inOut(phase.enter);
  const first = Math.floor(pos) - 6;
  strip.forEach((img, n) => {
    const j = first + n, d = j - pos, near = Math.min(Math.abs(d), 1);
    const size = S - (S - SMALL) * near;
    const x = 640 - (d * STEP + EXTRA * Math.max(-1, Math.min(1, d)));
    setSrc(img, ITEMS[((j % N) + N) % N].img);
    Object.assign(img.style, {
      left: `${x - size / 2}px`, top: `${CY - size / 2}px`, width: `${size}px`, height: `${size}px`,
      filter: `grayscale(${near})`, opacity: String(1 - 0.62 * near),
    });
  });

  const busy = !done && phase.enter >= 1 && !deciding;
  $('border').style.display = busy ? 'block' : 'none';
  $('border').setAttribute('stroke-dasharray', '24 76');
  $('border').setAttribute('stroke-dashoffset', `${-((t * 170) % 100)}`);
  $('frameBox').setAttribute('stroke', deciding ? (ok ? '#4ade80' : '#f87171') : '#e5e5e5');
  $('frameBox').setAttribute('stroke-width', deciding ? '4' : '2');

  /* under the current image: right, or what it really was */
  $('verdict').style.display = deciding ? 'block' : 'none';
  $('vTruth').className = `badge ${ok ? 'ok' : 'no'}`;
  $('vTruth').textContent = ok ? '✓  correct' : `✗  actually ${D.names[it.true]}`;

  /* bottom: vertical score bars */
  const grow = outExpo(phase.grow);
  cols.forEach((col, c) => {
    const v = it.prob[c] * grow;
    const win = deciding && c === it.pred;
    col.hi.style.opacity = win ? 1 : 0;
    col.hi.className = `hi ${ok ? 'ok' : 'no'}`;
    col.fill.style.height = `${v * 100}%`;
    col.fill.className = `fill${win ? ' win' : ''}`;
    col.num.textContent = phase.grow > 0 && it.prob[c] >= 0.01 ? `${Math.round(v * 100)}%` : '';
    col.num.style.top = `${BASE - Math.max(v * BARH, 0) - 25}px`;
    col.num.classList.toggle('win', win);
    col.label.classList.toggle('win', win);
  });

  /* light beam from the current image down to the chosen column (animated-beam) */
  const showBeam = deciding && phase.fly === 0;
  ['beam', 'beamBase'].forEach(id => { $(id).style.display = showBeam ? 'block' : 'none'; });
  if (showBeam) {
    const x1 = 640, y1 = 243, x2 = colX(it.pred), y2 = Math.max(y1 + 14, BASE - it.prob[it.pred] * BARH - 29);
    const d = `M ${x1},${y1} C ${x1},${y1 + 26} ${x2},${y2 - 26} ${x2},${y2}`;
    $('beam').setAttribute('d', d); $('beamBase').setAttribute('d', d);
    const q = outExpo(clamp(phase.hold * 1.7)), g = stage.querySelector('#grad');
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    const along = -90 + (len + 180) * q, gx = x1 + ux * along, gy = y1 + uy * along;
    if (phase.hold >= 1) { g.setAttribute('x1', x1 - ux * 200); g.setAttribute('y1', y1 - uy * 200); g.setAttribute('x2', x2 + ux * 200); g.setAttribute('y2', y2 + uy * 200); }
    else { g.setAttribute('x1', gx - ux * 90); g.setAttribute('y1', gy - uy * 90); g.setAttribute('x2', gx + ux * 40); g.setAttribute('y2', gy + uy * 40); }
  }

  /* the one image each model keeps: the latest one it was given */
  kept.forEach((slot, c) => {
    let j = landed - 1;
    while (j >= 0 && ITEMS[j].pred !== c) j -= 1;
    const item = j >= 0 ? ITEMS[j] : null, good = item && item.pred === item.true;
    slot.img.style.display = item ? 'block' : 'none';
    slot.dot.style.display = item ? 'grid' : 'none';
    slot.cap.textContent = item && !good ? `actually ${D.names[item.true]}` : '';
    if (!item) return;
    setSrc(slot.img, item.img);
    slot.img.style.boxShadow = `0 0 0 3px ${good ? '#16a34a' : '#dc2626'}`;
    slot.dot.style.background = good ? 'var(--ok)' : 'var(--no)';
    slot.dot.innerHTML = icon(good);
  });

  /* the current image dropping into that slot */
  flyer.style.display = flying ? 'block' : 'none';
  if (flying) {
    const e = inOut(phase.fly), size = S + (SLOT - S) * e;
    const cx = 640 + (colX(it.pred) - 640) * e, cy = CY + (SLOTY + SLOT / 2 - CY) * e;
    setSrc(flyer, it.img);
    Object.assign(flyer.style, {
      left: `${cx - size / 2}px`, top: `${cy - size / 2}px`, width: `${size}px`, height: `${size}px`,
      boxShadow: `0 0 0 3px ${ok ? '#16a34a' : '#dc2626'},0 ${10 * (1 - e)}px ${24 * (1 - e)}px rgba(0,0,0,.25)`,
    });
  }
}

return play(renderAt, TOTAL, { T, ITEM, N });
};
