import {renderVideo} from '@revideo/renderer';

async function render() {
  console.log('Rendering video...');

  // outFile is a bare filename: the folder belongs in outDir. A `../` inside
  // outFile makes the renderer split paths wrongly.
  const file = await renderVideo({
    projectFile: './src/project.ts',
    settings: {
      outDir: process.env.OUT_DIR ?? './out',
      outFile: 'motion.mp4',
      logProgress: true,
      projectSettings: {
        size: {x: 1080, y: 1920},
        exporter: {
          name: '@revideo/core/wasm',
        },
      },
    },
  });

  console.log(`Rendered video to ${file}`);
}

render();
