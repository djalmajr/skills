# Presets

A preset is a reproducible recipe for one **category** of video. It fixes the
tone, pacing, structure, parameters and owner preferences that a generic
template leaves open, so the next video of that category is not a new
experiment.

Presets live under `templates/presets/<id>/` and are described here. The skill
stays generic; a preset adds files, not rules that contradict the skill.

| Preset | Type | Shape |
|---|---|---|
| `narrated-demo-9x16` | screencast, narrated | One continuous UI take, continuous second-person guide, captions, music bed |

## What a preset defines

1. **Tone and style** — the voice, the narrative person, and what is banned
   (ambient pads, sped-up footage, fake product UI).
2. **Pacing rules** — how much of the runtime carries voice (60–70% for preset
   1), where the voice keeps talking while the UI works, and how long a cue may
   run past its action.
3. **Structure** — cards, clips, the long cut, cue order.
4. **Parameters** — viewport, device scale, captions geometry, encoding, mix.
5. **Owner preferences** — decisions already rejected in earlier rounds, kept
   so they are not reopened.
6. **Verification** — the smoke that proves the preset still renders, and the
   invariants it checks.

## Adding a new preset

1. Create `templates/presets/<id>/` with the files the type needs. For a
   narrated screencast, start from preset 1 and replace the example scenario and
   plan.
2. Keep every product-specific value (host, storage state, preparation, steps,
   predicates) in the scenario module; the recorder must stay generic. A
   preset that hardcodes a product cannot be reused.
3. Fix the parameters at the top of each script (or in env/CLI) and comment why
   they are not configurable per run.
4. Add the preset to the table above and describe its tone, pacing, structure,
   parameters, owner preferences and verification in its own section.
5. Extend `scripts/smoke.mjs` with a synthetic end-to-end run of the new files
   (no network, no secrets) and the invariants that must not regress.
6. Add a row to the `## Prompting` table in `SKILL.md` so the preset is offered
   at the decision point.

Do not fork the skill per preset. If two presets differ only in text, merge
them and make the difference a parameter.

---

## Preset 1 — `narrated-demo-9x16`

A 9:16 narrated product demo recorded from the real UI: one continuous take,
a continuous guide in the second person, captions equal to the spoken text, and
an instrumental bed. Built from the pipeline that produced the approved sales
videos on 04/12/2026, then made product-neutral.

### Files

| File | Role |
|---|---|
| `record.mjs` | Generic recorder: Chrome + CDP screencast, tap indicator, event log, ffconcat |
| `scenario.example.mjs` | Everything product-specific: host, storage state, preparation, steps, predicates |
| `plan.example.json` | Narration and captions, one cue per event, plus the long-cut order |
| `render.mjs` | Cards, captions, per-clip video, long cut, music bed with ducking |

### Tone and style

- Continuous guide in the **second person** ("you open…", "you confirm…").
- Calm, concrete, no adjectives about the product's quality.
- Voice carries **60–70%** of the runtime. Talk while typing, while the server
  works (say what happens behind the scenes), on the answer, and after the
  action. Silence is allowed only for a beat of emphasis.
- Captions are the spoken text, with digits (`30 days`, `10h`), not a summary.
- One voice, one read; never per-line calls (tone drifts).

### Pacing and structure

1. Intro card with the one-line promise; intro line over it.
2. Clip: start on a fresh, prepared screen; type the request (75 ms/char);
   send; narrate the wait; answer; hold 3.5 s; confirm when the assistant
   proposes a change; hold 3.5 s after it applies.
3. Outro card with the call to action.
4. Long cut: intro card, the most persuasive clip from its second action,
   the remaining clips in `plan.long` order, outro card. Voice lines are pushed
   later (`+0.25 s`) instead of overlapping.

### Fixed parameters

| Parameter | Value |
|---|---|
| Viewport / DSF | 405×720 at device scale factor 2 (`--force-device-scale-factor=2`) |
| Recorder | Chrome channel, `isMobile`, `slowMo 40` |
| Locale / timezone | `pt-BR` / `America/Sao_Paulo` (overridable) |
| Screencast | CDP `Page.startScreencast`, jpeg q92, max 2000 px |
| Tap | 44 px ring, move → 350 ms → click → 500 ms |
| Typing | `pressSequentially`, 75 ms/char |
| Canvas | 1080×1920; app 900×1600 at 90,50 |
| Caption band | y 1680, h 220; 54 px, 46 px above 58 chars |
| Caption timing | line start → min(next start, line end + 0.8 s) |
| Freeze | `tpad=stop_mode=clone`, never speed up |
| Mix | bed −18 dB, `sidechaincompress` threshold 0.02 ratio 4 attack 20 release 450 |
| Loudness | `loudnorm I=-14 TP=-1.5 LRA=11` |
| Encode | H.264 CRF 18, 30 fps, AAC 192k 48 kHz, no `-vsync` |

### Scenario interface

`record.mjs <clip-id> --scenario=./scenario.mjs` loads the default export:

| Field | Meaning |
|---|---|
| `baseUrl`, `storageState` | Where to record and the signed-in state file (`BASE_URL`, `STORAGE_STATE` override) |
| `viewport`, `locale`, `timezoneId`, … | Optional overrides of the fixed parameters |
| `dialog({ page })` | Locator for the assistant surface |
| `ui.input/send/confirm` | Locators for the three actions |
| `prepare(ctx)` | Optional off-camera setup (open the assistant, start a clean thread); `record.mjs` always navigates to `baseUrl` first |
| `steps` | Array of `{ ask, confirm? }` or a map keyed by clip id |
| `answerCount(ctx)` | How many answers are on screen before a send |
| `answerArrived(ctx)` | Polled every 500 ms; the "answer arrived" predicate lives here |
| `applied(ctx)` | After a confirm: true when the change was applied |
| `transcript(ctx)` | Optional text dump for review |

The event log written to `raw/<id>.json` is `start`, `type`, `sent`, `answered`,
`confirmed`, `applied`, `end`, plus `firstFrameOffset` and `span`. The plan
addresses events by `name#nth`; `off` is seconds after that event.

### Renderer config

`render.mjs` takes `--plan`, `--raw`, `--vo`, `--out`, `--bgm`, `--bed`
(a volume expression, default `-18dB`), `--brand`, `--logo`,
`--intro-title`, `--intro-sub`, `--outro-title`, `--outro-sub`, `--chrome`.
The same values are read from `PLAN`, `RAW_DIR`, `VO_DIR`, `OUT_DIR`, `BGM`,
`BED_DB`, `BRAND_COLOR`, `LOGO`, `INTRO_TITLE`, `INTRO_SUB`, `OUTRO_TITLE`,
`OUTRO_SUB`, `CHROME_BIN`. Caption replacements and the long-cut order come from
the plan (`captionReplacements`, `long`).

The music bed is optional: with no `--bgm`/`BGM` the render skips the bed;
`--no-bgm` does the same explicitly. A `--bgm` path that does not exist throws
instead of silently rendering without music.

Cards and caption PNGs are rasterized by Chrome headless; ffmpeg composes and
mixes. Nothing in the renderer reaches the network.

### Owner preferences (settled)

- Never speed up the video; freeze the last frame.
- Synthetic data only. Keep every approved version and show a new version
  before publishing.
- Music: instrumental lo-fi (Rhodes, soft beat, ~90 BPM), no vocals, no builds.
  Ambient pads sound like a tuning problem.
- Pronunciation: do not respell product names; spell the TLD the way it sounds.
- One TTS call for the whole script; replace a line with the previous sentence
  as context and match its LUFS.

### Verification

```bash
node skills/create-video/scripts/smoke.mjs
```

The smoke checks the preset files, the scenario loads, no `-vsync`, and renders
a synthetic clip (generated frames, sine voice, sine bed) through `render.mjs`,
then probes the short and long MP4s for video and audio streams.
