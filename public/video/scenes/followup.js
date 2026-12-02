/* Follow-up experiments: the result animations from the slides (slide-assets/results.js), driven by the narration.
   Each animation is a pure function of its own time; here it plays at normal speed from the start of a narration line
   up to a stop point, then holds until the next line (anchors: [line, from, to] in animation seconds). */
(() => {
const { beat, seg, out, builder, show, hostLive } = V;
const BOX = { x: 40, y: 84, w: 1200, h: 548 };

function synced(id, mount, caption, anchors) {
  return host => {
    const { player } = hostLive(host, mount, BOX);
    const B = builder(host);
    const cap = B.el('caption', 0, 646, null, null, caption); cap.style.left = '0';
    const steps = anchors.map(([k, a0, a1]) => ({ s: beat(id, k, k * 4), a0, a1 }));
    return {
      render(t) {
        let a = steps[0].a0;
        for (const st of steps) if (t >= st.s) a = st.a0 + Math.min(t - st.s, st.a1 - st.a0);
        player.seek(a);
        show(cap, out(seg(t, 0.8, 0.8)), { dy: 0 });
      },
    };
  };
}

SCENES.memorize = synced('memorize', 'mountMemorize',
  'α = 0, 3 seeds  ·  seen prompts = balanced-seen prompts used in training  ·  right: nearest of the 640 training images, penultimate layer',
  [[0, 0, 1.2], [1, 1.2, 3.5], [2, 3.5, 5.9], [3, 5.9, 8.8]]);
SCENES.errors = synced('errors', 'mountErrors',
  'Balanced-seen images whose prompt belongs to another generator  ·  3 seeds  ·  dots: 5 prompt partitions',
  [[0, 0, 0.3], [1, 0.3, 1.4], [2, 1.4, 2.1], [3, 2.1, 4.9], [4, 4.9, 6.2]]);
SCENES.coverage = synced('coverage', 'mountCoverage',
  'Same 640 training images in every split  ·  number = novel-prompt accuracy  ·  3 seeds',
  [[0, 0, 1.0], [1, 1.0, 1.6], [2, 1.6, 3.4], [3, 3.4, 5.9], [4, 9.4, 10.6]]);
SCENES.filter_alpha = synced('filter_alpha', 'mountFilterAlpha',
  'High-band keeps frequencies above 2/3 of Nyquist  ·  3 seeds per filter',
  [[0, 0, 0.3], [1, 0.3, 2.0], [2, 2.0, 4.4], [3, 4.4, 7.2]]);
SCENES.unseen = synced('unseen', 'mountUnseen',
  '10 derivative generators never seen in training  ·  300 novel-prompt images each  ·  3 seeds',
  [[0, 0, 0.2], [1, 0.2, 1.2], [2, 1.2, 3.6], [3, 7.4, 8.6]]);
SCENES.holdout = synced('holdout', 'mountHoldout',
  'Train on 9 generators, test on the 10th  ·  AUROC of penultimate-feature cosine  ·  arrow: the known class it is mistaken for',
  [[0, 0, 1.3], [1, 1.3, 2.5], [2, 2.5, 4.8], [3, 4.8, 6.5]]);
})();
