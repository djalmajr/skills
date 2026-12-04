# create-video

Create a product video. Pick a type and, for a screencast, one recorder.

Spoken audio is **`/create-audio`**. This skill does not invent a voice.

## Types

| `--type` | Engine |
|---|---|
| `screencast` | browse or Playwright — live UI |
| `motion` / `promo` / `intro` | [Remotion](https://www.remotion.dev/) — composed frames |

A product lesson stays a screencast. Remotion is titles, motion, promo, or a wrap around a real take — not Ken Burns on screenshots.

- **`--recorder=browse`** uses [anomalyco/browse](https://github.com/anomalyco/browse) to drive and record a dedicated test tab. Use it by default for short acceptance evidence. The [browse workflow](../../skills/create-video/references/browse-recording.md) covers the animated cursor, typing highlights, responsive viewports and MP4 export.
- **`--recorder=playwright`** uses Playwright to drive and record an automated browser. Use it for repeatable capture in a dedicated browser and for the narrated tutorial templates.

## How to use

```text
/create-video
/create-video --type=screencast --recorder=browse
/create-video --type=screencast --recorder=playwright BASE_URL=http://localhost:3000
/create-video --type=intro
```

## Preset: narrated demo 9:16

`narrated-demo-9x16` fixes tone, pacing, geometry and mix for a category of video: a continuous 9:16 UI take with a second-person guide, captions equal to the speech, and an optional music bed.

- `skills/create-video/templates/presets/narrated-demo-9x16/record.mjs` records the take; the scenario supplies host, storage state, off-camera preparation, steps and the "answer arrived"/confirm predicates.
- `scenario.example.mjs` is the file to copy and adapt; `plan.example.json` holds narration, captions and the long-cut order.
- `render.mjs` makes the cards, captions, per-clip cuts and the long cut, and mixes the bed.

```bash
node skills/create-video/templates/presets/narrated-demo-9x16/record.mjs 01-overview --scenario=./scenario.mjs
node skills/create-video/templates/presets/narrated-demo-9x16/render.mjs --plan=plan.json --raw=raw --vo=vo --out=out --bgm=music/bed.mp3
```

The bed is optional: drop `--bgm` (or pass `--no-bgm`) to render without it. Full parameters, scenario interface and owner preferences: [references/presets.md](../../skills/create-video/references/presets.md).

## Verify (no GPU)

```bash
node skills/create-video/scripts/smoke.mjs
```

## Install

```bash
bunx skills add djalmajr/skills --skill create-video
```
