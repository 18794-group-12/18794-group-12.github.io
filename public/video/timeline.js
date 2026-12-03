/* The video, scene by scene (PLAN.md). kind: 'html' = SCENES[id] drawn from t, 'clip' = a video file.
   html scenes last max(dur, end of their narration + pad); clips last as long as the file
   (Manim scenes are built from the same narration timings, audio/timings.json).
   fit: [up px, zoom] lifts and shrinks a scene so its lowest content ends above the subtitle line (y 620). */
window.CHAPTERS = ['Intro', 'Data', 'Method', 'Experiments', 'Results', 'Unseen', 'Demo'];
window.TIMELINE = [
  { id: 'title',       ch: 0, kind: 'html', dur: 15, title: '' },
  { id: 'pipeline',    ch: 0, kind: 'html', dur: 22.5, title: 'The task', fit: [21, 0.96] },
  { id: 'overview',    ch: 0, kind: 'html', dur: 30, title: 'Two ways to be right', cite: 'Fingerprints: Yu et al., 2019 · Shortcut: Geirhos et al., 2020' },
  { id: 'generators',  ch: 1, kind: 'clip', src: './clips/Generators.mp4', title: 'Generators', cite: 'DRAGON: Bertazzini et al., 2025', fit: [19, 1] },
  { id: 'splits',      ch: 1, kind: 'clip', src: './clips/Splits.mp4', title: 'Splits', cite: 'DRAGON: Bertazzini et al., 2025', fit: [12, 0.97] },
  { id: 'alpha',       ch: 1, kind: 'clip', src: './clips/Alpha.mp4', title: 'Confounding knob α', fit: [12, 0.98] },
  { id: 'build',       ch: 1, kind: 'clip', src: './clips/Build.mp4', title: 'The code', fit: [20, 1] },
  { id: 'resnet_walk', ch: 2, kind: 'clip', src: './clips/ResNetWalk.mp4', title: 'Inside ResNet-18', cite: 'ResNet-18: He et al., 2016', fit: [25, 0.99] },
  { id: 'vit_walk',    ch: 2, kind: 'clip', src: './clips/ViTWalk.mp4', title: 'Frozen encoders + linear probes', cite: 'CLIP: Radford et al., 2021 · DINOv2: Oquab et al., 2024' },
  { id: 'filter_walk', ch: 3, kind: 'clip', src: './clips/FilterWalk.mp4', title: 'Filters: blur and high-pass', cite: 'Frequency / DCT: Frank et al., 2020', fit: [28, 0.99] },
  { id: 'filters',     ch: 3, kind: 'html', dur: 13, title: 'Filters: results', fit: [30, 0.97] },
  { id: 'crops',       ch: 3, kind: 'html', dur: 14, title: 'Crops', fit: [43, 1] },
  { id: 'memorize',    ch: 3, kind: 'html', dur: 14, title: 'Resize memorizes layouts', fit: [43, 1] },
  { id: 'layers',      ch: 3, kind: 'clip', src: './clips/ProbeLayers.mp4', title: 'Probe layers', cite: 'CLIP: Radford et al., 2021 · DINOv2: Oquab et al., 2024 · DCT: Frank et al., 2020', fit: [0, 0.96] },
  { id: 'sweep',       ch: 4, kind: 'html', dur: 20, title: 'One image, five models', fit: [14, 0.95] },
  { id: 'curve',       ch: 4, kind: 'clip', src: './clips/AlphaCurve.mp4', title: 'Accuracy vs. α', fit: [0, 0.96] },
  { id: 'errors',      ch: 4, kind: 'html', dur: 14, title: 'Where the wrong answers go', fit: [40, 0.99] },
  { id: 'coverage',    ch: 4, kind: 'html', dur: 14, title: 'Fewer prompts or association?', fit: [43, 1] },
  { id: 'filter_alpha', ch: 4, kind: 'html', dur: 14, title: 'Filters vs. the shortcut', fit: [43, 1] },
  { id: 'unseen',      ch: 5, kind: 'html', dur: 14, title: 'Unseen derivatives', fit: [27, 0.97] },
  { id: 'holdout',     ch: 5, kind: 'html', dur: 14, title: 'A generator left out', cite: 'MSP: Hendrycks & Gimpel, 2017 · Energy: Liu et al., 2020', fit: [43, 1] },
  { id: 'takeaways',   ch: 6, kind: 'html', dur: 15, title: 'Take-aways' },
  { id: 'demo',        ch: 6, kind: 'html', dur: 64.0, title: 'Live demo', clip: './clips/demo.mp4', fit: [0, 0.94] },
  { id: 'end',         ch: 6, kind: 'html', dur: 6, title: '' },
];
