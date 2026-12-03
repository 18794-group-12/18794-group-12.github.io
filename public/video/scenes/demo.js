/* Chapter 6 · the live demo (a real-time capture of the in-browser Demo page, clips/demo.mp4) and the end card.
   tools/record_demo.mjs writes clips/demo.json with the moments to caption ({t, text}). */
(() => {
const { seg, out, outBack, C, IMG, builder, show } = V;

SCENES.demo = (host, s) => {
  const B = builder(host);
  const win = B.el('window', 90, 78, 1100, 574, '<div class="bar"><i style="left:14px;background:#929295"></i><i style="left:34px;background:#c2c2c4"></i><i style="left:54px;background:#e2e2e3"></i><span>18794-group-12.github.io/demo · live demo</span></div>');
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  v.src = new URL(s.clip, location.href).href;
  win.append(v);
  const ph = B.text(640, 330, 'clips/demo.mp4 is not recorded yet (tools/record_demo.mjs)', 18, C.sub);
  const url = B.el('ab', null, 28, null, null, 'https://18794-group-12.github.io/demo');
  url.style.cssText = 'right:44px;top:28px;font-size:18px;font-weight:600;color:var(--blue);white-space:nowrap';
  let ok = false;
  v.addEventListener('loadeddata', () => { ok = true; ph.style.display = 'none'; });
  v.addEventListener('error', () => { v.style.display = 'none'; });
  const seeked = () => new Promise(r => { const f = () => { r(); }; v.addEventListener('seeked', () => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(f) : 0, setTimeout(f, 250)), { once: true }); setTimeout(f, 4000); });
  return {
    async render(t, exact) {
      show(win, out(seg(t, 0.2, 0.6)), { dy: 18 });
      show(url, out(seg(t, 0.4, 0.5)), { dy: 0 });
      if (v.error || (!ok && !exact)) return;
      if (exact && v.readyState < 2) await new Promise(r => { v.addEventListener('loadeddata', r, { once: true }); v.addEventListener('error', r, { once: true }); setTimeout(r, 5000); });
      if (v.error || !v.duration) return;
      const target = Math.min(t, v.duration - 0.03);
      if (exact) { if (Math.abs(v.currentTime - target) > 1e-3) { const p = seeked(); v.currentTime = target; await p; } }
      else if (Math.abs(v.currentTime - target) > 0.12) v.currentTime = target;
    },
    destroy() { v.removeAttribute('src'); v.load(); },
  };
};

SCENES.end = host => {
  const B = builder(host);
  const GEN = ['sd_3', 'sdxl', 'flux_1', 'pixart_alpha', 'kandinsky', 'kolors', 'if', 'sd_cascade', 'lumina', 'hyper_sd'];
  const S = 64, G = 10, X0 = (1280 - (10 * S + 9 * G)) / 2;
  const pics = GEN.map((g, k) => B.img(`${IMG}${g}_60_8_train.jpg`, X0 + k * (S + G), 155, S, S, 10));
  const thanks = B.text(640, 264, 'Thanks for watching', 54, C.ink, 700);
  const authors = B.text(640, 360, 'Shane Chen  ·  Yuxuan Hu  ·  Zihui Jin  ·  Sabrina Li  ·  Ilai Tamari', 20, C.ink, 500);
  const group = B.text(640, 400, '18-794  ·  Group 12', 20, C.ink, 500);
  const url = B.text(640, 442, 'https://18794-group-12.github.io', 18, C.blue, 500);
  return {
    render(t) {
      pics.forEach((p, k) => show(p, outBack(seg(t, 0.3 + k * 0.06, 0.5)), { scale: 0.1 }));
      show(thanks, out(seg(t, 0.8, 0.8)));
      show(authors, out(seg(t, 1.4, 0.6)));
      show(group, out(seg(t, 1.8, 0.6)));
      show(url, out(seg(t, 2.2, 0.6)));
    },
  };
};
})();
