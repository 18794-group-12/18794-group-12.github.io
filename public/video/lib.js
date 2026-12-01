/* Small helpers for the HTML scenes. Every scene is a pure function of its local time t (seconds),
   so the player can seek to any frame. SCENES[id] = host => ({ render(t), destroy?() }). */
window.SCENES = {};
window.V = (() => {
  const clamp = x => Math.max(0, Math.min(1, x));
  const seg = (t, from, dur) => clamp((t - from) / dur);
  const inOut = x => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
  const out = x => 1 - (1 - x) ** 3;
  const outBack = x => { const c = 1.6; return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2; };
  const lerp = (a, b, p) => a + (b - a) * p;
  const C = { ink: '#1f2430', sub: '#6b7280', line: '#d9dde4', soft: '#f1f2f5', blue: '#3b82f6', violet: '#8b5cf6', green: '#16a34a', red: '#dc2626', orange: '#d9822b' };
  const NS = 'http://www.w3.org/2000/svg';
  const IMG = '/web/img/', POOL = '/web/pool/';

  /* a builder bound to one host element */
  function builder(host) {
    const B = {
      el(cls, x, y, w, h, html) {
        const n = document.createElement('div');
        n.className = cls || 'ab';
        n.style.cssText = `left:${x}px;top:${y}px;${w != null ? `width:${w}px;` : ''}${h != null ? `height:${h}px;` : ''}`;
        if (html != null) n.innerHTML = html;
        host.append(n); return n;
      },
      /* text centred on x (align 'c'), or starting at x ('l'), or ending at x ('r') */
      text(x, y, s, size = 18, color = C.ink, weight = 400, align = 'c') {
        const n = document.createElement('div');
        n.className = 't'; n.innerHTML = s;
        Object.assign(n.style, { top: `${y}px`, fontSize: `${size}px`, color, fontWeight: weight });
        if (align === 'c') { n.style.left = `${x}px`; n.style.transform = 'translateX(-50%)'; n.dataset.tx = '-50%'; }
        else if (align === 'l') n.style.left = `${x}px`;
        else { n.style.right = `${1280 - x}px`; }
        host.append(n); return n;
      },
      img(src, x, y, w, h = w, r = 12) {
        const n = document.createElement('img');
        n.className = 'ph'; n.src = src;
        n.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-radius:${r}px`;
        host.append(n); return n;
      },
      svg() {
        const s = document.createElementNS(NS, 'svg');
        s.setAttribute('class', 'layer'); s.setAttribute('width', 1280); s.setAttribute('height', 720);
        s.innerHTML = '<defs><linearGradient id="vg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b82f6"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs>';
        host.append(s); return s;
      },
      shape(svg, tag, attrs) {
        const n = document.createElementNS(NS, tag);
        for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
        svg.append(n); return n;
      },
      /* a path drawn from 0..1 */
      path(svg, d, color = C.line, width = 3, dash = null) {
        const p = B.shape(svg, 'path', { d, fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
        if (dash) p.setAttribute('stroke-dasharray', dash);
        const len = p.getTotalLength();
        return { node: p, draw(f) { if (!dash) { p.setAttribute('stroke-dasharray', `${len} ${len}`); p.setAttribute('stroke-dashoffset', len * (1 - f)); } p.style.opacity = f > 0.001 ? 1 : 0; } };
      },
    };
    return B;
  }

  /* fade + rise + scale for an element at progress p (0..1) */
  function show(n, p, { dy = 14, scale = 0 } = {}) {
    const tx = n.dataset.tx ? `translateX(${n.dataset.tx}) ` : '';
    n.style.opacity = p;
    n.style.transform = `${tx}translateY(${(1 - p) * dy}px)${scale ? ` scale(${lerp(1 - scale, 1, p)})` : ''}`;
    n.style.visibility = p <= 0.001 ? 'hidden' : 'visible';
  }

  /* host a slide-assets animation (mountBatches / mountResnet / ...) in a box; returns its player */
  function hostLive(host, mount, box) {
    const h = document.createElement('div');
    h.style.cssText = `position:absolute;left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;display:flex;align-items:center;justify-content:center`;
    host.append(h);
    const player = window[mount](h);
    const frame = h.querySelector('.sframe');
    frame.style.boxShadow = 'none'; frame.style.cursor = 'default';
    /* stageFrame scales with a ResizeObserver; do it now so the first captured frame is right */
    frame.style.transform = `scale(${Math.min(box.w / player.view.w, box.h / player.view.h)})`;
    return { player, el: h };
  }

  /* start of narration line k of a scene (audio/timings.json), or a fallback */
  const beat = (id, k, d = 0) => { const n = (window.TIMINGS || {})[id]; return n && n.lines[k] ? n.lines[k].start : d; };

  return { beat, clamp, seg, inOut, out, outBack, lerp, C, IMG, POOL, builder, show, hostLive };
})();
