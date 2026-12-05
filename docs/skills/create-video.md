# create-video

Create a product video. Pick a type and, for a screencast, one recorder.

Spoken audio is **`/create-audio`**. This skill does not invent a voice.

## Types

| `--type` | Engine |
|---|---|
| `screencast` | browse or Playwright — live UI |
| `motion` / `promo` / `intro` | [Manim](https://www.manim.community/) (primary) or Revideo (fallback) — composed frames |

A product lesson stays a screencast. Manim is titles, motion, promo, or a wrap around a real take — not Ken Burns on screenshots. Remotion was dropped: its license is free only up to 3 employees, and it was the slowest engine in the bench (11 s per 10 s piece vs Revideo 7.5 s and Manim 6.9 s).

- **`--recorder=browse`** uses [anomalyco/browse](https://github.com/anomalyco/browse) to drive and record a dedicated test tab. Use it by default for short acceptance evidence. The [browse workflow](../../skills/create-video/references/browse-recording.md) covers the animated cursor, typing highlights, responsive viewports and MP4 export.
- **`--recorder=playwright`** uses Playwright to drive and record an automated browser. Use it for repeatable capture in a dedicated browser and for the narrated tutorial templates.

## Motion (Manim, Revideo fallback)

- **Manim Community Edition (MIT):** the default for intro, promo, kinetic text, counters and diagrams. Copy `skills/create-video/templates/motion/manim/` into `tmp/video/<module>/`, install Manim in a local venv, edit `plan.json`, render silent, then mux the voice. Install, vertical geometry, fonts and timing: [references/manim.md](../../skills/create-video/references/manim.md).
- **Revideo (MIT):** fallback when the piece needs DOM-like layout or the native cairo/pango stack cannot be installed. Copy `skills/create-video/templates/motion/revideo/`, `npm install`, edit `plan.json`, `npm run render`, then mux. Install and renderer quirks: [references/revideo.md](../../skills/create-video/references/revideo.md).

```bash
cd tmp/video/demo
MOTION_PLAN=plan.json .venv/bin/manim -v WARNING --format mp4 \
  --resolution 1080,1920 --frame_rate 30 --media_dir media -o motion scene.py Motion
```

The motion templates render picture only. Keep one voice and mux the `/create-audio` track with ffmpeg.

## How to use

```text
/create-video
/create-video --type=screencast --recorder=browse
/create-video --type=screencast --recorder=playwright BASE_URL=http://localhost:3000
/create-video --type=intro
/create-video --type=promo
```

## Presets

**`narrated-demo-9x16`** fixes tone, pacing, geometry and mix for a continuous 9:16 UI take with a second-person guide, captions equal to the speech, and an optional music bed.

- `skills/create-video/templates/presets/narrated-demo-9x16/record.mjs` records the take; the scenario supplies host, storage state, off-camera preparation, steps and the "answer arrived"/confirm predicates.
- `scenario.example.mjs` is the file to copy and adapt; `plan.example.json` holds narration, captions and the long-cut order.
- `render.mjs` makes the cards, captions, per-clip cuts and the long cut, and mixes the bed.

```bash
node skills/create-video/templates/presets/narrated-demo-9x16/record.mjs 01-overview --scenario=./scenario.mjs
node skills/create-video/templates/presets/narrated-demo-9x16/render.mjs --plan=plan.json --raw=raw --vo=vo --out=out --bgm=music/bed.mp3
```

**`promo-teaser-9x16`** builds a 15–20 s teaser from the recorded raw clips: hook card, three ~4 s cuts with big captions, end card, one voice and an upbeat bed.

```bash
node skills/create-video/templates/presets/promo-teaser-9x16/render.mjs --plan=plan.json --raw=raw --vo=vo --out=out --bgm=music/bed.mp3
```

Both beds are optional: drop `--bgm` (or pass `--no-bgm`) to render without music. Full parameters, plan interfaces and owner preferences: [references/presets.md](../../skills/create-video/references/presets.md).

## Verify (no GPU)

```bash
node skills/create-video/scripts/smoke.mjs
```

The smoke parses the plans and Python scene, checks the renderer invariants, and renders both presets with synthetic media. It renders the Manim scene when Manim is on `PATH` (or `MANIM_BIN`) and skips that render otherwise; the Revideo template is checked structurally, without installing its dependencies.

## Install

```bash
bunx skills add djalmajr/skills --skill create-video
```
