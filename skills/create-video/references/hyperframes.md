# HyperFrames — HTML/JS motion engine

HyperFrames (heygen-com/hyperframes, **Apache-2.0**, v0.10.15) renders a
composition written as plain HTML/CSS plus a GSAP timeline. Use it for the
HTML-native styles: paper-cutout/collage, illustrated explainers, kinetic
captions, social promos. Manim stays the primary engine for data, diagrams and
precise vector motion.

Revideo and Remotion were dropped: Revideo is unmaintained (last npm release
July, ~4.3k stars) and its renderer imports undeclared peers; Remotion's license
is free only for companies of up to 3 people and it was the slowest engine.

## Install (local, never -g)

HyperFrames requires **Node >= 22.19** (the CLI refuses older runtimes) and
FFmpeg on `PATH`.

```bash
cd tmp/video/<module>
npm install hyperframes@0.10.15 gsap@3.15.1
npx hyperframes --version
npx hyperframes doctor       # Chrome, FFmpeg, Node
```

`npx hyperframes init my-video` scaffolds a project (with example
compositions); this skill ships a smaller template in
`templates/motion/hyperframes/`. Either way the engine and GSAP are project
dependencies, not global tools. HyperFrames downloads its own browser on first
use into its browser cache (run `npx hyperframes browser path` to locate it).

## Composition layout

A composition is one `index.html` with a root element that declares the canvas:

```html
<div
  id="stage"
  data-composition-id="main"
  data-width="1080"
  data-height="1920"
  data-fps="30"
  data-start="0"
  data-duration="13.1"
>
```

- Canvas 1080×1920 (9:16), 30 fps.
- Layers are absolutely positioned inside `#stage`; text is real HTML/CSS.
- `data-duration` is the film length in seconds; it must cover the last tween.
- `window.__timelines["main"]` holds the timeline for composition `main`.

`templates/motion/hyperframes/build.mjs` generates this file from `plan.json`.
The plan uses the same shape as the Manim template:

```json
{
  "brand": "#111827",
  "ink": "#F9FAFB",
  "accent": "#2563EB",
  "muted": "#B9C0CC",
  "font": "Inter, Helvetica, Arial, sans-serif",
  "title": ["Say it in one line", "and one more"],
  "kinetic": ["First beat", "Second beat", "Third beat"],
  "endCard": { "title": "Start here", "subtitle": "app.example", "logo": "" },
  "duration": { "title": 2.5, "kinetic": 1.6, "endCard": 2.5 }
}
```

Optional `fontFile` points at a local `.ttf`/`.otf`/`.woff2`; the build copies
it to `assets/fonts/` and emits `@font-face`. Optional `endCard.logo` is copied
to `assets/brand/`. Every path stays local and relative.

## GSAP timeline rules (seekable and deterministic)

The renderer does not play the page in real time: it seeks the paused timeline
to each frame and captures it. That only works when the timeline is the single
source of motion:

```js
const tl = gsap.timeline({ paused: true })
gsap.set("#title", { opacity: 0 })
tl.to("#title", { opacity: 1, duration: 0.6, ease: "power3.out" }, 0)
window.__timelines = window.__timelines || {}
window.__timelines["main"] = tl
```

- One paused timeline per composition, registered before the renderer reads it.
- Animate only transforms (`x`, `y`, `scale`, `rotation`) and `opacity`; no
  `top`/`left`/`width` tweens (lint rejects them, and they pixel-snap).
- No `Math.random`, `Date.now`, `requestAnimationFrame` or independent CSS
  `@keyframes`. A frame must be a pure function of the seek time. If you need
  jitter, use a seeded LCG inside the timeline (the spike did 12 fps paper boil).
- End the timeline exactly at `data-duration`; do not let a stale `repeat: -1`
  or open-ended tween run past it.

## GSAP from npm (not redistributed) and fonts

No CDN: the HTML loads `vendor/gsap.min.js`, and `node build.mjs` copies it
from the pinned `node_modules/gsap/dist/gsap.min.js` on every build. GSAP
3.15.1 is distributed under the proprietary GSAP Standard License
(<https://gsap.com/standard-license>, the no-charge terms), not MIT; this skill
installs it from npm at build time and does not redistribute the file. `vendor/`
is git-ignored. The build fails with a clear message when gsap is not installed,
so run `npm install` first.

- `node build.mjs` copies the installed `gsap.min.js` into `vendor/` and copies
  an optional `fontFile`/logo into `assets/`.
- Do not commit `node_modules/` or `vendor/`; do commit the generated
  `index.html` so the composition itself stays in review. A fresh clone runs
  `npm install` and `node build.mjs` before rendering.
- With a local font, `font-family` becomes `"PlanFont", <plan.font>`; without
  one, the CSS stack in `plan.font` is used.

## Check and render

```bash
cd tmp/video/<module>
node build.mjs
npx hyperframes check .          # layout, contrast, safe zones, motion/craft
npx hyperframes render . -f 30 --format mp4 -o out/motion.mp4
```

`check` is the QA gate: it catches text overlap, contrast below WCAG AA,
offscreen text and unsafe zones before spending a render. Warnings are reported
but exit 0 unless `--strict`; render with `--strict` when lint errors should
block. Centered 9:16 titles can still warn against TikTok's shifted middle band;
keep them inside it, pass `--safe-zone standard`, or mark intentional text with
`data-layout-allow-safe-zone`. `--quality` selects `draft`, `looks` (default CRF
16), `delivery` or `standard/high`; use a lower quality/bitrate for delivery
copies.

Render output: `out/motion.mp4` (H.264, 1080×1920, 30 fps). HyperFrames prints
its own "rendered in" figure; wall time includes browser startup.

## Timing to the voice

1. Generate the voice with `/create-audio` (one identity, one take).
2. Measure each cue: `ffprobe -v error -show_entries format=duration -of csv=p=0 vo/<id>.wav`.
3. Set `duration.title`, `duration.kinetic` and `duration.endCard` to the VO
   duration plus a 0.3–0.5 s breath; rebuild so `data-duration` matches.
4. Render silent, then mux — never stretch or speed the picture:

```bash
ffmpeg -y -i out/motion.mp4 -i vo/take.wav \
  -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -ar 48000 -shortest final.mp4
```

If the voice must start later, add `-af "adelay=300|300,apad=whole_dur=<seconds>"` and cut with
`-t`.

## Chrome and the code-sign clone leak

HyperFrames does **not** launch branded Google Chrome. `npx hyperframes browser
path` prints its bundled `chrome-headless-shell` under the HyperFrames browser
cache, and `npx hyperframes doctor` confirms the same path. The
`MacAppCodeSignClone` leak from branded Chrome does not apply here, and the CLI
exposes no browser-argument flag to pass it. If a future HyperFrames build
switches to branded Chrome, add
`--disable-features=MacAppCodeSignClone` to that launch (see
[gotchas.md](gotchas.md)).

## Measured speed and license

SKE-784 spike, same 10 s 1080×1920 30 fps piece, shared host under heavy load:

| | HyperFrames 0.10.15 |
|---|---|
| License | Apache-2.0 |
| Install | 6.8 s (80 packages) |
| Warm render | **32.6 s** wall (internal 27.3 s; 21.9 s on a quieter host) |
| Determinism | frame-150 PSNR `inf`, identical md5 |
| Output | 12.4 MB at CRF 16 "looks" |

HyperFrames is about 3× slower and its delivery file is larger than the engine
it replaces, but the piece is plain HTML/CSS + GSAP (what agents write best),
the timeline is deterministic, and `hyperframes check` gives
layout/contrast/safe-zone lint that the older engines lacked.
Community: ~96k GitHub stars, release v0.10.15 on 2026-12-04, commits daily.

## Gotchas

- Node 22.19 is a hard floor; on an older runtime the CLI exits before reading
  the project.
- Use `npx hyperframes render .` (the positional argument is the project
  directory, not `index.html`).
- `data-duration` must match the timeline; a mismatch shows as a frozen or
  missing tail.
- Do not animate `top`/`left`; `check` reports them and the frame can jump.
- A CSS animation that is not in the GSAP timeline will not be seeked and will
  smear across frames.
- Keep the vendored file out of git; a CDN URL breaks offline renders and adds a
  network dependency to every capture. `node build.mjs` recreates
  `vendor/gsap.min.js` from the installed package.
- `check` writes `.hyperframes/` artifacts; keep that directory out of git.
