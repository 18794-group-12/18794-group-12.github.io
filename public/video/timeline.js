/* The video, scene by scene (PLAN.md). kind: 'html' = SCENES[id] drawn from t, 'clip' = a video file.
   html scenes last max(dur, end of their narration + pad); clips last as long as the file
   (Manim scenes are built from the same narration timings, audio/timings.json). */
window.CHAPTERS = ['Intro', 'Data', 'Method', 'Experiments', 'Results', 'Demo'];
window.TIMELINE = [
  { id: 'title',       ch: 0, kind: 'html', dur: 15, title: '' },
  { id: 'pipeline',    ch: 0, kind: 'html', dur: 22.5, title: 'The task' },
  { id: 'overview',    ch: 0, kind: 'html', dur: 30, title: 'Two ways to be right' },
  { id: 'generators',  ch: 1, kind: 'clip', src: '../clips/Generators.mp4', title: 'Generators' },
  { id: 'splits',      ch: 1, kind: 'clip', src: '../clips/Splits.mp4', title: 'Splits' },
  { id: 'alpha',       ch: 1, kind: 'clip', src: '../clips/Alpha.mp4', title: 'Confounding knob α' },
  { id: 'build',       ch: 1, kind: 'clip', src: '../clips/Build.mp4', title: 'The code' },
  { id: 'resnet_walk', ch: 2, kind: 'clip', src: '../clips/ResNetWalk.mp4', title: 'Inside ResNet-18' },
  { id: 'vit_walk',    ch: 2, kind: 'clip', src: '../clips/ViTWalk.mp4', title: 'Frozen encoders + linear probes' },
  { id: 'filter_walk', ch: 3, kind: 'clip', src: '../clips/FilterWalk.mp4', title: 'Filters: blur and high-pass' },
  { id: 'filters',     ch: 3, kind: 'html', dur: 13, title: 'Filters: results' },
  { id: 'crops',       ch: 3, kind: 'html', dur: 14, title: 'Crops' },
  { id: 'layers',      ch: 3, kind: 'clip', src: '../clips/ProbeLayers.mp4', title: 'Probe layers' },
  { id: 'sweep',       ch: 4, kind: 'html', dur: 20, title: 'One image, five models' },
  { id: 'curve',       ch: 4, kind: 'clip', src: '../clips/AlphaCurve.mp4', title: 'Accuracy vs. α' },
  { id: 'takeaways',   ch: 4, kind: 'html', dur: 15, title: 'Take-aways' },
  { id: 'demo',        ch: 5, kind: 'html', dur: 52.5, title: 'Live demo', clip: '../clips/demo.mp4' },
  { id: 'end',         ch: 5, kind: 'html', dur: 6, title: '' },
];
