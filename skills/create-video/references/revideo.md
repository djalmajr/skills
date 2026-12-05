# Revideo — fallback motion engine

Revideo (MIT, 0.11.0) is a Motion-Canvas fork that renders a timeline from
TypeScript/TSX inside headless Chrome. Keep it as the **fallback** for Manim:
use it when the piece needs DOM-like text/asset layout or when the native
cairo/pango stack cannot be installed.

Remotion was dropped on 04/12/2026: its license is free only for companies of up
to 3 people, and it was the slowest engine in the bench (11 s per 10 s piece vs
Revideo 7.5 s and Manim 6.9 s).

## Install (no global tools)

Start from `templates/motion/revideo/` inside the module. The engine and the
renderer are project dependencies; do not install a global CLI:

```bash
cd tmp/video/<module>
npm install --no-audit --no-fund
npm run render
```

* npm 11 blocks install scripts by default. When `esbuild`/`puppeteer` complain,
  approve only those two:
  `npm install-scripts approve esbuild puppeteer`.
* Puppeteer downloads Chrome for Testing on first install (about 580 MB in the
  user cache, outside the module).
* Render entry point: `npx tsx src/render.ts` (`npm run render`).

## Render a vertical piece

```bash
cd tmp/video/<module>
npm run render
```

`templates/motion/revideo/src/render.ts` writes the MP4. Keep `outFile` a **bare
filename** and put the folder in `outDir`: a `../` inside `outFile` makes the
renderer split paths wrongly and fail.

## Vertical configuration

`src/project.ts` fixes the canvas for preview and render:

| Parameter | Value |
|---|---|
| Size | `{ x: 1080, y: 1920 }` |
| FPS | 30 |
| Exporter | `@revideo/core/wasm` (headless, no GPU) |
| Background | from the plan (`brand`) |
| Range | plan duration, in seconds |

The scene composes at 1080×1920; there is no responsive layout. Coordinates are
pixels from the center, and `Txt` has no wrapping — keep lines short or split
them into separate nodes.

## Brand palette, fonts and plan

The template reads `plan.json` (Vite imports it at build time). It uses the same
shape as the Manim plan, so one content file can drive either engine; only the
`font` value differs (a CSS stack here, a Pango family in the Manim plan).

```json
{
  "brand": "#111827",
  "ink": "#F9FAFB",
  "accent": "#2563EB",
  "font": "Inter, Helvetica, Arial, sans-serif",
  "title": ["Say it in one line", "and one more"],
  "kinetic": ["First beat", "Second beat", "Third beat"],
  "endCard": { "title": "Start here", "subtitle": "app.example", "logo": "" },
  "duration": { "title": 2.5, "kinetic": 1.6, "endCard": 2.5 }
}
```

`font` is a CSS family stack. For an exact face, ship the font next to the
project, declare it with `@font-face` in `src/global.css`, and await
`document.fonts.load('700 96px Inter')` in `src/project.ts` before the first
frame. `logo` is a path under `public/` (for example `/logo.png`); leave it empty
to render text only.

`Txt` does **not** render `\n`: a two-line title is two `Txt` nodes inside one
`Node`.

## Timing the scene to the voice

1. Generate the voice with `/create-audio` (one identity, one take).
2. Measure each cue: `ffprobe -v error -show_entries format=duration -of csv=p=0 vo/<id>.wav`.
3. Set the section durations in `plan.duration` to the voice duration plus a
   0.3–0.5 s breath.
4. Render silent, then mux — never stretch or speed up the picture:

```bash
ffmpeg -y -i out/motion.mp4 -i vo/take.wav \
  -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -ar 48000 -shortest out.mp4
```

## Measured speed and license

SKE-780 bench, Apple M2 Max, 10 s 1080×1920 30 fps piece: **7.47 s** warm
(40.2 fps). License: **MIT**, commercial use allowed. Install is 323 MB of
`node_modules` plus the Puppeteer Chrome download; docs for text/layout are thin
and failures are often visual, which is why it is the fallback.

## Gotchas

* `Txt` ignores `\n`; use one node per line.
* Use a bare `outFile`; the folder belongs in `outDir`.
* Layout is manual: no flex, no CSS grid.
* Fonts must be decoded before frame 0 (`document.fonts.load`).
* The wasm exporter is the portable one; the default exporter may need a GPU.
