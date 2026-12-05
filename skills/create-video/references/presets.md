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
| `promo-teaser-9x16` | screencast cuts, narrated | 15–20 s: hook card, 3 short cuts with big captions, end card, single-take VO, upbeat bed |
| `screen-life-story-9x16` | staged phone story + real UI clips, narrated | 40–60 s: opening sting, a chaotic day, the product resolves, payoff, closing card; one real-time phone-frame take, reaction bubble |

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

---

## Preset 2 — `promo-teaser-9x16`

A 15–20 s promo cut assembled from a real screencast: hook card, three short
cuts with big captions, end card, one voice and an upbeat bed. Built from the
approved teaser of 04/12/2026, then made product-neutral.

### Files

| File | Role |
|---|---|
| `render.mjs` | Hook/end cards, captions, the three cuts, concat and mix |
| `plan.example.json` | Hook, cuts (clip + in/out + VO + caption), end card, bed |

The cuts read the raw recordings produced by preset 1's recorder
(`raw/<clip>.ffconcat` + `raw/<clip>.json`), so record first, then cut. The
renderer never captures the UI itself.

### Tone and style

- The hook is a question the viewer recognizes (≤ 8 words), not a slogan.
- Each cut states one benefit in the second person; the caption is the spoken
  text.
- One voice, one take; never per-line calls (tone drifts).
- 15–20 s total. If it does not fit, cut a line — do not speed the picture.

### Pacing and structure

1. Hook card: 104 px, weight 800, centered; optional logo; the hook VO starts
   0.3 s in.
2. Three cuts of ~4 s each, in `plan.cuts` order, starting 0.25 s after their
   cue; one caption band under the app per cut.
3. End card: title plus optional subtitle; the CTA VO starts 0.3 s in.
4. Bed enters with a 0.3 s fade and leaves with a 1.2 s fade.

### Fixed parameters

| Parameter | Value |
|---|---|
| Canvas | 1080×1920, 30 fps |
| App window | 900×1600 at (90, 50) |
| Hook type | 104 px / 1.08, weight 800, −0.025 em |
| Caption type | 64 px / 1.15, weight 800, band y 1680, h 220 |
| Cut length | ~4 s (3–5 s allowed) |
| Freeze / speed | `tpad=stop_mode=clone`; never speed up |
| Bed | −8 dB |
| Duck | `sidechaincompress=threshold=0.03:ratio=3:attack=15:release=300` |
| Loudness | `loudnorm=I=-14:TP=-1.5:LRA=11` |
| Encode | H.264 CRF 18, 30 fps, AAC 192k, 48 kHz, `+faststart` |

### Plan interface

`render.mjs --plan=plan.json --raw=raw --vo=vo --out=out` reads:

| Field | Meaning |
|---|---|
| `brand` | Background color (`--brand` / `BRAND_COLOR` overrides) |
| `hook` | `{ text, vo, logo?, hold? }` — hook card copy and its VO file (`<vo>.t.wav`) |
| `cuts` | `[{ clip, from, to, vo, caption }]` — raw clip id, in/out seconds, VO id, caption |
| `cta` | `{ title, subtitle?, vo, hold? }` — end card copy and its VO file |
| `bgm` | Optional bed path, relative to the plan file (`--bgm` / `BGM` overrides) |
| `bed` | Optional volume expression, default `-8dB` (`--bed` / `BED_DB` overrides) |

The same values are read from `PLAN`, `RAW_DIR`, `VO_DIR`, `OUT_DIR`, `BGM`,
`BED_DB`, `BRAND_COLOR`, `LOGO`, `CHROME_BIN`. A `--bgm`/`BGM` path that does
not exist throws instead of silently rendering without music.

### Owner preferences (settled)

- One identity per video; **vary the voice between videos** (alternate
  female/male and tone).
- Never speed up the video; freeze the last frame.
- Synthetic data only. Show the new version before publishing.
- Music: upbeat instrumental, no vocals, no builds. Ambient pads were rejected.
- Pronunciation: do not respell product names; spell the TLD the way it sounds.

### Verification

```bash
node skills/create-video/scripts/smoke.mjs
```

The smoke checks the plan shape and the renderer invariants, proves a missing
BGM throws, and renders a synthetic teaser (generated app frames, sine voice,
sine bed) with a 1080×1920 H.264 + AAC probe.

---

## Preset 4 — `screen-life-story-9x16`

A 40–60 s story that happens entirely on a phone screen: a small business owner
is having a chaotic day, the owner sends the public booking link, the product
does the work, and the day ends calmer. The humor comes from the outside world
(three customers writing while the owner's hands are busy), never from the
product. Built from the approved screen-life pilot of 05/12/2026, then made
product-neutral.

### Files

| File | Role |
|---|---|
| `stage/index.html` | 1080×1920 phone composition: generic messenger thread, reaction bubble, notification toasts, driven by the plan's `stage` object |
| `record-stage.mjs` | Real-time CDP screencast of the stage; `--still` renders one rehearsal frame |
| `plan.example.json` | The story: opening, beats (staged or real), stage script, closing card, SFX |
| `render.mjs` | Opening/closing stings, captions, synthesized SFX, ducked bed, H.264/AAC |

The real UI clips named by the plan live next to the stage page, under
`stage/clips/`, already cut to the beat. The stage plays them inside the phone
screen, in real time; the renderer never captures the product itself. The
recorder checks every `show: "clip"` file before launching the browser and
fails the take on a missing, empty or unreadable clip; during the take, a clip
load or play failure stops it with a non-zero exit naming the clip. It also
records `firstFrameOffset` in the take's `.json`: the capture pre-roll before
the plan's time zero. `render.mjs` trims that offset, so the picture, voice,
captions and SFX share the plan's clock and the tail is not cut early.

### Tone and style

- Light, warm humor in the **second person**, continuous guide. The owner is
  "you"; the product is "the assistant" or "the panel" until the closing card
  names it.
- 8 beats of 6–9 s, 40–60 s total. Voice carries **60–70%** of the runtime;
  long lines that run together blow past the target (a 47 s first read was
  rewritten shorter for a 52 s cut).
- Captions are the spoken text, digits in figures.
- One voice, one read; the take is split into lines. Never one TTS call per line.
- The whole story stays inside the phone. The reaction bubble in the top corner
  is the only "face"; the phone itself is the frame.
- The messenger is generic: neutral bubbles, no third-party app name, icon or
  chrome. It must not look like a real messenger.
- Nothing is sped up. Cut the wait (the answer can take ~14 s) and freeze the
  last frame when the picture is short.

### Structure

1. Opening sting: a full-canvas brand card with the title, then the opening
   line. The phone enters 0.6 s after the stage starts and settles before the
   conversation moves.
2. Chaos: the list shows five conversations; three notifications arrive about
   2 s apart while the owner works. The reaction bubble looks, then thinks.
3. The public link: the owner opens the thread, types, and sends the booking
   link card. The three customers answer; the rows update and the bubble smiles.
4. Real UI: the panel and the day's schedule, inside the phone.
5. Real UI: a question to the assistant ("which slots are free this afternoon
   for a haircut?") and the answer, cut before and after the wait.
6. Real UI: a booking request, the confirmation card, the confirm tap, applied.
7. Payoff: the day's schedule, full. A still list gets a slow 5% zoom, not a pan.
8. Closing card: logo and CTA; the closing line.

### What may be staged, what must be real

- **Staged: the outside world only.** Phone frame, messenger thread, customers,
  notifications, the owner typing, the reaction bubble, the closing card.
- **Real: every product capability.** The panel, the schedule, the assistant's
  answer, the confirmation, the applied booking. Record them from the real UI,
  inside the phone screen, one cut per beat.
- **Never stage a product capability.** A fake answer or a fake schedule is the
  one thing this preset cannot do.
- **The product never answers the end customer in the messenger.** The owner
  sends the public link and the customer books. A script where the assistant
  replies to customers is false.
- **Queries that need a service ask for it first.** The real assistant asks
  which service before listing slots, so the line includes it ("for a haircut").
- **Pick a story day the business is open.** "Tomorrow" can be a closed day; keep
  the story on a day with hours.
- **Record the schedule before undoing a test booking.** A "Cancelled" card in
  the middle of the list breaks the story.
- Synthetic data only. Show the approved cut before publishing.

### Fixed parameters

| Parameter | Value |
|---|---|
| Canvas | 1080×1920, 30 fps |
| Phone / screen | 780×1340 at (150, 300); screen 720×1280 at (180, 330) |
| Reaction bubble | 216×216 at (800, 176), over the phone's top-right corner |
| Caption band | y 1660, h 240; 52 px, 44 px above 58 characters |
| Notifications | one per ~2 s inside the screen, each with its own pop |
| Stage capture | CDP `Page.startScreencast`, jpeg q95, max 1080×1920, everyNthFrame 1, real time |
| Real clips | 720×1280, cut to the beat, played inside the screen, never sped up |
| Voice lead | 0.25 s after the beat (`voLead`) |
| Caption timing | line start → next line, or line end + 0.8 s |
| Stings | opening = VO + hold; closing = max(2.5 s, VO + hold) |
| Freeze | `tpad=stop_mode=clone`; never `setpts` < 1 |
| Bed | −18 dB, `sidechaincompress` threshold 0.02 ratio 4 attack 20 release 450 |
| Loudness | `loudnorm I=-14 TP=-1.5 LRA=11` |
| Encode | H.264 CRF 18, 30 fps, AAC 192k 48 kHz, `+faststart` |

### Plan interface

`plan.example.json` is the whole story. Copy it and replace the copy, the
stage script, the beat lines and the clips.

| Field | Meaning |
|---|---|
| `brand`, `accent`, `font` | Canvas and card colors, font stack |
| `voLead` | Seconds between a beat's picture and its voice line (default 0.25) |
| `opening` | `{ title, subtitle, vo, hold, caption }` — the opening sting card and its line |
| `stage.duration` | Length of the real-time recording in seconds (a little past the last action) |
| `stage.statusTime`, `nowLabel`, `dayLabel`, `initialFace`, `labels` | Visible device/messenger copy |
| `stage.conversations` | Five rows for the list: `{ id, name, initial, color, preview, time, unread }` |
| `stage.thread` | `{ name, subtitle, initial, color }` — the open conversation |
| `stage.notifications` | `[{ at, who, text }]` — toasts inside the screen |
| `stage.messages` | `[{ at, from, text, link?, typing?, stamp? }]` — thread bubbles |
| `stage.updates` | `[{ at, conversation, preview, unread }]` — row preview and badge changes |
| `stage.reactions` | `[{ at, face }]` — `look`, `think`, `smile`, `blink`, `wink`, `hop` |
| `stage.switches` | `[{ at, show: "thread"|"list"|"clip", src? }]` — screen changes; `clip` plays a real cut |
| `beats` | `[{ id, source: "staged"|"real", at, vo, caption, clip? }]` — the story. It must include `hook`, `chaos`, `resolve`, `payoff` and `closing`; a `real` beat needs a matching stage switch at the same `at` |
| `closing` | `{ title, subtitle, hold }` — the closing sting card |
| `sfx` | `[{ at, name, anchor?: "stage"|"opening"|"closing" }]` — `pop-1`…`pop-6`, `whoosh`, `tick`, `ding`, `chime` |

The `closing` beat's `at` is the stage length: the renderer cuts the take
there and appends the closing card. Every spoken line needs a `caption` (the
spoken text) and a `vo` file.

### Commands

`~bash
cp plan.example.json plan.json
# edit the story, put the real cuts under stage/clips/
node record-stage.mjs --plan=plan.json --still=probes/stage.png --at=6.2
node record-stage.mjs --plan=plan.json --id=stage-take --out=raw
node render.mjs --plan=plan.json --stage=raw/stage-take.ffconcat \
  --vo=vo --out=out --bgm=music/bed.mp3
`~

`render.mjs` takes `--plan`, `--stage`, `--vo`, `--out`, `--bgm`,
`--bed` (default `-18dB`), `--brand`, `--logo`, `--chrome` and
`--no-bgm`, with the same values in `PLAN`, `STAGE`, `VO_DIR`,
`OUT_DIR`, `BGM`, `BED_DB`, `BRAND_COLOR`, `LOGO` and `CHROME_BIN`.
A `--bgm` path that does not exist throws instead of rendering without music.
The bed is optional: no `--bgm` or `--no-bgm` renders without it.

### Owner preferences (settled)

- Never speed up the video; cut or freeze.
- One identity per video; vary the voice between videos.
- Synthetic data only. Show the new version before publishing.
- Music: instrumental lo-fi, no vocals, no builds. Ambient pads were rejected.
- Pronunciation: do not respell product names; spell the TLD the way it sounds.
- The reaction bubble is a slot. If the owner has approved mascot expressions,
  use them; do not redraw the mascot.
- Chrome's screencast lags the page's timers by ~0.4 s. Time the SFX by the
  picture, not the page clock.
- A still agenda gets a slow 5% zoom, not a pan.

### Verification

`~bash
node skills/create-video/scripts/smoke.mjs
`~

The smoke checks the plan and stage invariants, the staged/real consistency,
renders two stage stills (different times, 1080×1920), and renders a synthetic
story (generated stage frames, sine voice, sine bed) with per-stream video and
audio durations within one frame, the 1080×1920 canvas, 30 fps, a caption PNG,
`--no-bgm` and a missing-bed failure. It also rejects a missing or empty real
clip before the browser starts, checks in Chrome that the stage page reports a
clip that cannot load and that a readable clip still plays, and trims a
synthetic take with 0.5 s of capture pre-roll so its 1.0 s beat lands within
one frame. These run without Playwright. The end-to-end recorder check (a take
whose clip cannot load must exit non-zero) needs Playwright: set
`PLAYWRIGHT_REQUIRE=/path/to/package.json`; without it the smoke prints
`skip  screen-life: recorder take failure` and that path is not verified. The
real stage capture itself is not part of the smoke: it needs the product UI.

