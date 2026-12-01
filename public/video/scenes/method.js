/* Chapter 3 · Method: the ResNet-18 flow and the frozen-encoder probe flow (slide-assets flows.js). */
(() => {
const { seg, out, builder, show, hostLive } = V;

/* a looped live animation; a short white dip hides the jump back to its start */
function looped(mount, box, caption, { loops = 2 } = {}) {
  return host => {
    const { player } = hostLive(host, mount, box);
    const B = builder(host);
    const cap = B.el('caption', 0, 646, null, null, caption); cap.style.left = '0';
    const dip = B.el('ab', 0, 0, 1280, 640); dip.style.background = '#fff';
    const L = player.timeline.TOTAL;
    return {
      render(t) {
        const k = Math.min(Math.floor(t / L), loops - 1), u = t - k * L;
        player.seek(Math.min(u, L - 0.02));
        const edge = Math.min(Math.abs(t - L * Math.round(t / L)), 9);
        dip.style.opacity = t > 1 && Math.round(t / L) >= 1 && Math.round(t / L) < loops ? Math.max(0, 1 - edge / 0.25) : 0;
        show(cap, out(seg(t, 0.8, 0.8)), { dy: 0 });
      },
    };
  };
}

SCENES.resnet = looped('mountResnet', { x: 40, y: 84, w: 1200, h: 548 },
  'ResNet-18, ImageNet-pretrained, <b>all layers fine-tuned</b>  ·  a 224 px crop at native resolution, no resizing  ·  real α = 0 softmax');
SCENES.probes = looped('mountProbes', { x: 60, y: 84, w: 1160, h: 548 },
  'CLIP and DINOv2 stay <b>frozen</b>  ·  features from blocks 3, 6, 9 and the final layer  ·  one linear classifier per block');
})();
