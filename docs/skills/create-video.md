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

## Verify (no GPU)

```bash
node skills/create-video/scripts/smoke.mjs
```

## Install

```bash
bunx skills add djalmajr/skills --skill create-video
```
