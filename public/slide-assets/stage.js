/* Shared frame for the live animations (batches.js, flows.js).
   Each animation is laid out on a 1280 x 720 stage, but only the part in `view` is shown,
   so the picture is cropped to its content and fits into a corner of a slide.
   stageFrame(host, view) -> { stage, play(renderAt, total, timeline) -> player } */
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
    const draw = t => renderAt(((t % total) + total) % total);
    let paused = false, clock = 0, last = null, raf = 0;
    const loop = now => {
      if (last !== null && !paused) clock += Math.min(now - last, 100) / 1000;
      last = now; draw(clock); raf = requestAnimationFrame(loop);
    };
    const fit = () => { frame.style.transform = `scale(${Math.min(host.clientWidth / view.w, host.clientHeight / view.h)})`; };
    const watcher = new ResizeObserver(fit);
    watcher.observe(host); fit(); draw(0);
    raf = requestAnimationFrame(loop);
    const player = {
      view,
      restart() { clock = 0; paused = false; },
      toggle() { paused = !paused; return paused; },
      seek(t) { clock = t; paused = true; draw(t); return paused; },
      timeline: { TOTAL: total, ...timeline },
      destroy() { cancelAnimationFrame(raf); watcher.disconnect(); frame.remove(); },
    };
    frame.addEventListener('click', () => { player.toggle(); if (player.onchange) player.onchange(paused); });
    return player;
  }
  return { stage, play };
};
