# Record acceptance evidence with browse

Use [anomalyco/browse](https://github.com/anomalyco/browse) at a pinned release (tested with v0.4.0), with its MCP connected and the Chromium extension paired to the test browser. Install the MCP and the extension from the same release tag, never from the default branch, and review the release notes before moving to a newer tag. Its MP4 recording uses FFmpeg on the relay host.

1. Plan the initial state, visible actions and result. Prepare test data and sign in before starting. Open one dedicated tab and confirm it reaches the test environment.
2. Set the viewport with `page.setViewportSize` before recording. Follow the requested sizes and evidence policy. For a compact acceptance clip, start with 12 fps and source quality 55. When responsiveness matters, record each required viewport with equivalent test data. Example sizes are 1280×800 desktop and 390×780 mobile.
3. Use the guide cursor below. It glides to the next control and pauses briefly before the click. The ring confirms the click and the field outline stays visible during typing. Reinstall the guide after a full page navigation.
4. Start and stop `browse.recording` on the dedicated tab. Use a writable browse file root and a local `.mp4` path. Hold on the result long enough to read it. Inspect the exported video for legibility, size, dimensions, and sensitive data.

## Guide cursor

Define these in a browse MCP script. The overlay observes the position of clicks and the bounds of edited fields. It leaves actual input and navigation to the browser controls.

```js
const installGuide = () => {
  const key = '__createVideoGuide';
  window[key]?.dispose();

  const layer = document.createElement('div');
  Object.assign(layer.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '2147483647' });
  layer.setAttribute('aria-hidden', 'true');
  document.documentElement.append(layer);
  const addMarker = (css) => {
    const node = document.createElement('div');
    Object.assign(node.style, { position: 'absolute', ...css });
    layer.append(node);
    return node;
  };

  const cursor = addMarker({ left: '0', top: '0', width: '22px', height: '29px', filter: 'drop-shadow(0 0 2px #15243a)' });
  const arrow = document.createElement('span');
  Object.assign(arrow.style, {
    display: 'block', width: '100%', height: '100%', background: '#fff',
    clipPath: 'polygon(0 0, 0 88%, 26% 65%, 49% 100%, 65% 90%, 43% 58%, 95% 57%)',
  });
  cursor.append(arrow);

  const point = (x, y) => 'translate(' + x + 'px,' + y + 'px)';
  cursor.style.transform = point(innerWidth * 0.56, innerHeight * 0.57);
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  let fieldMarker;
  let fieldTimeout;
  document.addEventListener('pointerdown', (event) => {
    cursor.style.transform = point(event.clientX, event.clientY);
    const ring = addMarker({
      left: event.clientX + 'px', top: event.clientY + 'px', transform: 'translate(-50%, -50%) scale(.72)',
      width: '28px', height: '28px', border: '2px solid #c75b00', borderRadius: '50%',
    });
    const pulse = ring.animate([{ opacity: 1 }, { opacity: 0, transform: 'translate(-50%, -50%) scale(1.45)' }], 560);
    pulse.onfinish = () => ring.remove();
  }, options);
  document.addEventListener('input', (event) => {
    if (!(event.target instanceof Element) || !event.target.matches('input:not([type=password]), textarea, [contenteditable]:not([contenteditable=false])')) return;
    const box = event.target.getBoundingClientRect();
    fieldMarker ??= addMarker({ border: '2px solid #e88b00', borderRadius: '4px' });
    Object.assign(fieldMarker.style, {
      left: (box.left - 2) + 'px', top: (box.top - 2) + 'px',
      width: box.width + 'px', height: box.height + 'px',
    });
    clearTimeout(fieldTimeout);
    fieldTimeout = setTimeout(() => { fieldMarker.remove(); fieldMarker = undefined; }, 1150);
  }, options);
  window[key] = {
    async move(x, y) {
      const next = point(x, y);
      const animation = cursor.animate([{ transform: cursor.style.transform }, { transform: next }], {
        duration: 510, easing: 'ease-in-out', fill: 'forwards',
      });
      await animation.finished;
      cursor.style.transform = next;
      animation.cancel();
    },
    dispose() {
      listeners.abort();
      clearTimeout(fieldTimeout);
      layer.remove();
      delete window[key];
    },
  };
};

const guidedClick = async (locator) => {
  await locator.waitFor({state: 'visible'});
  await locator.evaluate((element) => element.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: 'instant'}));
  const box = await locator.boundingBox();
  if (!box) throw new Error('Controle fora da área visível da gravação.');
  const xy = {x: box.x + box.width / 2, y: box.y + box.height / 2};
  await page.evaluate(({x, y}) => window.__createVideoGuide.move(x, y), xy);
  await page.mouse.move(xy.x, xy.y);
  await page.waitForTimeout(250);
  await locator.click();
};
```

After login, install the guide and run the planned actions using visible controls from `snapshot()`. This example shows the recording lifecycle around one click. Substitute the task's control and verification.

```js
await page.evaluate(installGuide);
try {
  await browse.recording({
    action: 'start',
    path: files.path('acceptance-desktop.mp4'),
    frameRate: 12,
    quality: 55,
    maxDurationMs: 45000,
  });
  try {
    await guidedClick(page.getByRole('button', { name: 'Confirm' }));
    await page.getByRole('status').waitFor({ state: 'visible' });
    await page.waitForTimeout(1500);
  } finally {
    await browse.recording({ action: 'stop' });
  }
} finally {
  await page.evaluate(() => window.__createVideoGuide?.dispose());
}
```
