/* Shared frame for the live animations (batches.js, flows.js).
   Each animation is laid out on a 1280 x 720 stage, but only the part in `view` is shown,
   so the picture is cropped to its content and fits into a corner of a slide.
   stageFrame(host, view) -> { stage, play(renderAt, total, timeline) -> player } */
/* The project palette (VitePress default theme), for colors set from script. Same values as the variables in batches.css.
   Blue = the real generator, a right answer, the active step. Warm red = content wins (a wrong answer). Everything else grey. */
window.PAL = {
  ink: '#3c3c43', muted: '#67676c', faint: '#929295', border: '#c2c2c4', line: '#e2e2e3', surface: '#f6f6f7', gray3: '#ebebef',
  blue: '#3451b2', blue2: '#5672cd', blueMid: '#7085d9', blueDeep: '#24387f', tint: '#e9eaff', tintLine: '#c9cdf5', tintFace: '#dfe2fa',
  warm: '#d5393e', warm2: '#e0575b', warmTint: '#fee4e8',
};
window.stageFrame = function (host, view) {
  const frame = document.createElement('div');
  frame.className = 'sframe';
  frame.style.width = `${view.w}px`;
  frame.style.height = `${view.h}px`;
  const stage = document.createElement('div');
  stage.id = 'bstage';
  stage.style.transform = `translate(${-view.x}px, ${-view.y}px)`;
  frame.append(stage);
  host.append(frame);

  function play(renderAt, total, timeline = {}) {
    const end = Math.max(0, total - 0.001);
    const draw = t => renderAt(Math.max(0, Math.min(t, end)));
    let paused = false, clock = 0, last = null, raf = 0;
    const loop = now => {
      if (last !== null && !paused) {
        clock += Math.min(now - last, 100) / 1000;
        if (clock >= end) {
          clock = end;
          paused = true;
          draw(clock);
          if (player.onchange) player.onchange(paused);
        }
      }
      last = now; draw(clock); raf = requestAnimationFrame(loop);
    };
    const fit = () => { frame.style.transform = `scale(${Math.min(host.clientWidth / view.w, host.clientHeight / view.h)})`; };
    const watcher = new ResizeObserver(fit);
    watcher.observe(host); fit(); draw(0);
    raf = requestAnimationFrame(loop);
    const player = {
      view,
      restart() { clock = 0; paused = false; },
      toggle() {
        if (paused && clock >= end) clock = 0;
        paused = !paused;
        return paused;
      },
      seek(t) { clock = t; paused = true; draw(t); return paused; },
      timeline: { TOTAL: total, ...timeline },
      destroy() { cancelAnimationFrame(raf); watcher.disconnect(); frame.remove(); },
    };
    frame.addEventListener('click', () => { player.toggle(); if (player.onchange) player.onchange(paused); });
    return player;
  }
  return { stage, play };
};
