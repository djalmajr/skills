# HyperFrames — HTML/JS motion engine

HyperFrames (heygen-com/hyperframes, **Apache-2.0**, v0.10.15): HTML/CSS + GSAP timeline. For HTML-native styles (paper-cutout/collage, illustrated explainers, kinetic captions, social promos); Manim stays primary for data/diagrams/precise vector motion.

Revideo and Remotion were dropped: Revideo is unmaintained (last npm July, ~4.3k stars; renderer imports undeclared peers); Remotion's license is free only for companies of up to 3 people, and it was the slowest engine.

## Install (local, never -g)

HyperFrames requires **Node >= 22.19** (the CLI refuses older runtimes) and
FFmpeg on `PATH`.

```bash
cd tmp/video/<module>
npm install hyperframes@0.10.15 gsap@3.15.1
npx hyperframes --version
npx hyperframes doctor       # Chrome, FFmpeg, Node
```

`npx hyperframes init my-video` scaffolds (with examples); skill ships smaller `templates/motion/hyperframes/`. Engine+GSAP are project deps, never global. Browser downloads on first use to its cache (`npx hyperframes browser path`).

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

- Canvas 1080×1920 (9:16), 30 fps; layers absolute in `#stage`; real HTML/CSS text.
- `data-duration` (s) must cover last tween. `window.__timelines["main"]` = composition `main` timeline.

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

Optional `fontFile` (`.ttf`/`.otf`/`.woff2`) → copied to `assets/fonts/` + `@font-face`; optional `endCard.logo` → `assets/brand/`. All paths local/relative.

## GSAP timeline rules (seekable and deterministic)

Renderer seeks paused timeline per frame (no real-time play) — timeline must be sole motion source:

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
- No `Math.random`/`Date.now`/`requestAnimationFrame`/independent CSS `@keyframes`: frame = pure function of seek time. Jitter → seeded LCG in timeline (spike: 12 fps paper boil).
- End exactly at `data-duration`; no stale `repeat: -1`/open tween past it.

## GSAP from npm (not redistributed) and fonts

No CDN: HTML loads `vendor/gsap.min.js`; `node build.mjs` copies it from pinned `node_modules/gsap/dist/gsap.min.js` each build. GSAP 3.15.1: proprietary GSAP Standard License (<https://gsap.com/standard-license>, no-charge), not MIT — installed from npm at build, not redistributed. `vendor/` git-ignored; missing gsap → build fails clearly (run `npm install` first).

- `node build.mjs` copies `gsap.min.js` → `vendor/`, optional `fontFile`/logo → `assets/`.
- Never commit `node_modules/`/`vendor/`; commit generated `index.html` (stays in review). Fresh clone: `npm install` + `node build.mjs` before render.
- Local font: `font-family: "PlanFont", <plan.font>`; else `plan.font` stack.

## Check and render

```bash
cd tmp/video/<module>
node build.mjs
npx hyperframes check .          # layout, contrast, safe zones, motion/craft
npx hyperframes render . -f 30 --format mp4 -o out/motion.mp4
```

`check` QA gate: overlap, <WCAG AA contrast, offscreen text, unsafe zones — before spending a render. Warnings exit 0 unless `--strict` (use `--strict` to block on lint errors). Centered 9:16 titles may warn vs TikTok's shifted middle band: keep inside it, `--safe-zone standard`, or `data-layout-allow-safe-zone` on intentional text. `--quality`: `draft`, `looks` (default CRF 16), `delivery`, `standard/high`; lower quality/bitrate for delivery copies.

Output `out/motion.mp4` (H.264, 1080×1920, 30 fps). Its “rendered in” figure ≠ wall time (wall includes browser startup).

## Timing to the voice

1. Generate the voice with `/create-audio` (one identity, one take).
2. Measure each cue: `ffprobe -v error -show_entries format=duration -of csv=p=0 vo/<id>.wav`.
3. `duration.title`, `duration.kinetic`, `duration.endCard` = VO duration + 0.3–0.5 s breath; rebuild (`data-duration` matches).
4. Silent render, mux — never stretch/speed picture:

```bash
ffmpeg -y -i out/motion.mp4 -i vo/take.wav \
  -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -ar 48000 -shortest final.mp4
```

Delayed voice: `-af "adelay=300|300,apad=whole_dur=<seconds>"`, cut `-t`.

## Chrome and the code-sign clone leak

HyperFrames does **not** launch branded Chrome: `npx hyperframes browser path` = bundled `chrome-headless-shell` in its cache (`doctor` confirms). Branded-Chrome `MacAppCodeSignClone` leak N/A; CLI has no browser-arg flag. Future branded-Chrome build → add `--disable-features=MacAppCodeSignClone` (see [gotchas.md](gotchas.md)).

## Measured speed and license

SKE-784 spike, same 10 s 1080×1920 30 fps piece, shared host under heavy load:

| | HyperFrames 0.10.15 |
|---|---|
| License | Apache-2.0 |
| Install | 6.8 s (80 packages) |
| Warm render | **32.6 s** wall (internal 27.3 s; 21.9 s on a quieter host) |
| Determinism | frame-150 PSNR `inf`, identical md5 |
| Output | 12.4 MB at CRF 16 "looks" |

~3× slower, larger delivery than replaced engine — but plain HTML/CSS+GSAP (agents' best medium), deterministic timeline, `check` layout/contrast/safe-zone lint older engines lacked. ~96k stars; v0.10.15 on 2026-12-04; daily commits.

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
