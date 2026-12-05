import {makeProject} from '@revideo/core';

import plan from '../plan.json';
import scene from './scene';

import './global.css';

// Fonts from the system stack are ready before the first frame. If you add a
// local face, await document.fonts.load('700 96px <family>') here.
export const project = makeProject({
  name: 'motion',
  scenes: [scene],
  settings: {
    shared: {
      background: plan.brand ?? '#111827',
      range: [0, Infinity],
      size: {x: 1080, y: 1920},
    },
    preview: {
      fps: 30,
      resolutionScale: 1,
    },
    rendering: {
      exporter: {
        name: '@revideo/core/wasm',
      },
      fps: 30,
      resolutionScale: 1,
      colorSpace: 'srgb',
    },
  },
});

export default project;
