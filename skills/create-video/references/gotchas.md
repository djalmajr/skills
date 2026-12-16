# Recording gotchas (do not rediscover)

Voice pitfalls live in `/create-audio`. This page is picture + mux only.

| Mistake | What happens | Do this instead |
|---|---|---|
| Stills + Ken Burns / zoom-pan (ffmpeg **or** a motion engine) | Slide deck. Does not teach the product. | `--type=screencast`. Manim may wrap that take, not replace it. |
| Rendering motion with Remotion | License is free only up to 3 employees, and it was the slowest engine. | Manim (primary) or HyperFrames (HTML/JS); see [manim.md](manim.md) and [hyperframes.md](hyperframes.md). |
| Per-scene clips + BGM | Bed clicks at every cut. | One continuous `recordVideo` take. |
| Speeding up video (`setpts < 1`) | Actions become unreadable. | Freeze last frame or recut. |
| VO names a screen that is not on camera | Viewer thinks the app jumped. | 1 beat = 1 route for the whole line. |
| Navigate away mid-beat then `goto` back | Same as above. | Map allowed actions before recording. |
| File-id order as story order | "List" appears before "create". | Narrative order is independent of `01-` names. |
| Cursor touring the chrome | Decorative / drunk. | Move only to click or type. |
| Fake zoom or drawn rings | Breaks "this is the real app". | Native hover / focus / active. Large cursor overlay. |
| Clicking chrome the VO never named | Noise, sometimes a different screen. | Forbidden-target filter. |
| Empty seed | VO describes objects that are not there. | Seed first. |
| Recording the login | Messy, leaks the flow. | Sign in → `storageState` → new context with video. |
| BGM bed 0.11 + duck ratio 8 | Bed inaudible, then vanishes. | Bed ~0.22, ratio ~4, mix ~0.85. |
| Acting before hydration | Missed clicks. | Wait for the app ready selector. Re-inject cursor on navigate. |
| Chrome leaves `X/com.google.Chrome.code_sign_clone` folders | Branded Chrome clones its app on every launch; the clone is removed only on a clean exit, so a killed/crashed Chrome leaves it until the next boot. | Launch with `--disable-features=MacAppCodeSignClone` (see below). |
| ffmpeg in a background job | ffmpeg reads the terminal for keys, gets SIGTTIN and the pipeline freezes in state `T`. | Pass `-nostdin` to every ffmpeg call (the smoke enforces it). |
| ffmpeg hangs while mixing audio (Linux, ffmpeg 6.1) | A bare `apad` makes the audio infinite; with `-c:v copy` the muxer can wait forever even with `-t`. Seen on the GitHub runner, not on macOS. | Trim first, then pad to the exact length: `atrim=0:D,apad=whole_dur=D`. |

## Chrome code-sign clones

Branded Chrome (`channel: "chrome"`/app-bundle executable) clones itself per launch. Normal exit removes clone; killed/crashed leaves it at `/private/var/folders/<xx>/<id>/X/com.google.Chrome.code_sign_clone` (macOS clears that X folder only at boot; smoke on 04/12/2026 left 99). Pass `MacAppCodeSignClone` in `--disable-features` on **every** automated launch — Chromium/other platforms ignore unknown feature, so unconditional.

Playwright:

```js
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--disable-features=MacAppCodeSignClone"],
})
```

Direct spawn (headless screenshot, probe):

```js
spawnSync(chrome, ["--headless", "--disable-features=MacAppCodeSignClone", ...])
```

Merge: existing `--disable-features=Foo` → append to **that** arg (`--disable-features=Foo,MacAppCodeSignClone`); two such args do not combine. `templates/record.mjs`: constant; narrated recorder `mergeChromeArgs()` merges so scenarios add features.

Cleanup: reboot (clears X folder), or delete only unused clones after `lsof` shows no Chrome holding them. Never delete while browser runs; smoke never auto-cleans.

`scripts/smoke.mjs` scans every create-video `.mjs`/`.js`/`.ts` calling `chromium.launch`/`spawnSync(CHROME, …)`, fails launchers lacking flag; runs on every `npm run test:create-video`.

## Iterating on the smoke

`SMOKE_ONLY=<name>[,<name>…]`: only named checks + cheap statics (`package`, `chrome`, `privacy`, `syntax`, `nostdin`). Names = `ok`/`FAIL` labels: `assemble`, `preset`, `preset-render`, `teaser`/`teaser-render`, `screen-life`, `screen-life-render`, `screen-life-offset`, `screen-life-clip`, `motion`, `record`. Filtered run prints `SMOKE_ONLY: … — partial run, not a gate`; unknown name exits 2 listing valid names. Iterate filtered, full smoke once before delivering:

```bash
SMOKE_ONLY=screen-life-offset node skills/create-video/scripts/smoke.mjs
node skills/create-video/scripts/smoke.mjs
```

## Review rejects

- VO names a screen that is not visible for the whole line
- Cursor moves without a click or type
- Artificial zoom or drawn emphasis
- Long silence after a sentence while the UI idles
- Video was sped up
- BGM has a hard cut between scenes
- A control the VO never mentioned was clicked
- The story order needs the later beat to understand the earlier one

## Timing that worked

| Thing | Value |
|---|---|
| Breath between VO lines | 0.30–0.50 s |
| Extra hold after VO for the action | ≤ ~1 s (plus ~0.9 s in the recorder) |
| Hover pause before click | 300–400 ms |
| Pause after click | 450–550 ms |
| Type delay | 70–90 ms / char |
| Playwright `slowMo` | ~40 ms |
| Cursor overlay | ~40 px, drop shadow |
| Viewport | 1440×900 |
| Encode | H.264 CRF 18, AAC 192k, 48 kHz, `+faststart` |
