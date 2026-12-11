---
name: create-audio
description: "Create spoken audio (podcast, tutorial, voiceover) with a locked voice. Ask how to generate it: local VoxCPM2 (recommended; single take or per-line clone), CosyVoice3 clone, Grok/xAI Voice, OpenAI TTS, or a timing placeholder. Word timings with whisperX. Use when the user asks to generate audio, narration, podcast, audio lesson, VO, TTS, voice clone, word timings, or runs /create-audio. Recognizes equivalent requests phrased in other languages. Types: --type=podcast|tutorial|voiceover. Sibling of /create-video."
---

# Create audio

Produce a **same-person** spoken track from a script. Output is WAV/MP3. Picture is `/create-video`.

Initial context via slash: `$ARGUMENTS`

Parse `--type=` from `$ARGUMENTS` when present.

## Language

Write every artifact and reply in the user's language, with correct grammar and any required diacritics or script-specific characters. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. This skill and its templates are in English: translate headers and content. Code, identifiers, commands, file paths and tool names stay as they are.

## Project root

`<project-root>/tmp/audio/<module>/`. Do not commit large WAV/MP3 or API keys. Commit `lines.json` + `DEFAULT.md`.

## Prompting

Ask these **before generating**, unless `$ARGUMENTS` already answers them.

| Decision point | Why structured | Suggested options |
|---|---|---|
| Type | Changes line length and deliverable | `tutorial` (short lines for a later video) · `podcast` (longer takes, one episode file) · `voiceover` (same as tutorial, named for mux) |
| Preset (single take) | Fixes the narrated workflow for a video | `narrated-demo-9x16` · `promo-teaser-9x16` · none |
| How to create the voice | Changes stack, license, and cost | **VoxCPM2 single take** (local, recommended) · **VoxCPM2 / CosyVoice3** per-line clone · **Grok / xAI Voice** · **OpenAI TTS** · Other hosted · macOS `say` (timing only) |
| Word timings (video captions/segments) | Chooses the aligner | **whisperX** (recommended, 3× faster) · mlx-whisper cross-check · none |
| Identity | When local clone / design | Existing approved `ref.wav` · New CustomVoice take · Hunt with VoiceDesign then lock |

Free-form: language, tone, script, proof sentence, module name.

No-pause defaults (also for delegated runs with nobody to ask): `--type=tutorial`, **ask is skipped only if the user already named an engine**; otherwise do not invent a hosted key or start a multi-GB download.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/create-audio/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.

## When to use

- Voiceover lines for `/create-video --type=screencast`
- Audio-only lesson
- Podcast / spoken newsletter
- Voice A/B for a brand

## When not to use

- Recording a screen — `/create-video`
- Voice-in-product (user talks to the app)

## Hard rules

1. **Ask how the audio will be created.** Do not silently pick an engine.
2. **One identity** within a single video or set. Rank one locked speaker × one proof sentence. Never rank VoiceDesign folders of independent takes.
3. **Approve the reference first** when cloning. A thin/nasal/"duck" take is almost always a **bad ref**, not a bad engine — the clone copies whatever you feed it.
4. **If the ref changes, regenerate every line.**
5. **License before you like the take.** VoxCPM2 and Qwen3-TTS are Apache-2.0. Kokoro is Apache-2.0/MIT but has no clone; Piper's engine is GPL-3.0. Skip research/non-commercial weights for anything that might ship. Hosted voices follow that vendor's ToS.
6. **One take for the whole script** when the video needs a continuous read. Per-line calls drift in tone and loudness.
7. **Vary the voice across videos and presets** (alternate female/male and tone); keep **one identity within a single video**.
8. **macOS `say` times a line.** It is not a product voice.

Details: [references/engines.md](references/engines.md), [references/gotchas.md](references/gotchas.md).

## Types

| `--type` | Script | Deliverable |
|---|---|---|
| `tutorial` / `voiceover` | Short lines, one idea each | `default-vo/<id>.wav` (+ optional concat) |
| `podcast` | Longer paragraphs, conversation allowed | `episode.wav` / `episode.mp3` via [templates/assemble-audio.mjs](templates/assemble-audio.mjs) |

Same identity rules for every type.

## Process

### 1. Type + engine

Resolve `--type`. Then ask **how** (table above). Record the choice in `DEFAULT.md`.

### 2. Script

Save [templates/lines.json](templates/lines.json). `proofId` is the A/B line.

### 3. Generate

Follow the chosen engine in [references/engines.md](references/engines.md).

**Local single take (VoxCPM2, recommended for narrated video):**

1. Start from an **approved** `ref.wav` (4–6 s human take, or a Qwen3 CustomVoice take you liked) and its transcript.
2. Synthesize the whole script in one call with [templates/single-take/tts_voxcpm2.py](templates/single-take/tts_voxcpm2.py):

   ```bash
   python3 templates/single-take/tts_voxcpm2.py --ref ref.wav \
     --ref-text "Proof sentence." --lines lines.json --out takes/whole.wav
   ```

3. Get word timings and one start per script line with [templates/single-take/align_whisperx.py](templates/single-take/align_whisperx.py): pass the same `--lines lines.json` the splitter reads.
4. Split at real pauses with [templates/single-take/single_take.py](templates/single-take/single_take.py): `--take takes/whole.wav --starts takes/whole.words.json` (no Gemini model/voice flags). The same `wordTimings` drive captions and cuts.

**Local per-line clone (VoxCPM2 or CosyVoice3):** clone every line with [templates/generate-vo.py](templates/generate-vo.py) or CosyVoice3, then listen: ref vs clone of the proof line, then the full set. Do not blame VoxCPM/CosyVoice for a duck/nasal set if the ref already sounds like that.

**Grok / OpenAI / other hosted:** one voice id for the whole set, key only in env, still listen to the proof line before rendering everything.

**Gemini single take (hosted, preset `narrated-demo-9x16`):** one TTS call for the whole script
([templates/single-take/tts_gemini.py](templates/single-take/tts_gemini.py)), split at real
sentence pauses ([templates/single-take/single_take.py](templates/single-take/single_take.py)),
one transcription check ([templates/single-take/check_segments.py](templates/single-take/check_segments.py)),
one-line repair with context ([templates/single-take/replace_line.py](templates/single-take/replace_line.py)),
and a music bed ([templates/single-take/music_lyria.py](templates/single-take/music_lyria.py)).
Gotchas: [references/gemini-tts.md](references/gemini-tts.md).

### 4. Deliver

- Video later: point `/create-video` at `default-vo/`.
- Podcast / aula: `node assemble-audio.mjs` (optional `OUT_FORMAT=mp3`).

## Verification

```bash
node skills/create-audio/scripts/smoke.mjs
```

The smoke compiles and imports every template without weights, checks the
VoxCPM2 take and whisperX payload helpers, and runs the existing split/mix
probes. Then listen. Do not ship on spectrograms.

## Chain

`/create-audio --type=tutorial` → `/create-video --type=screencast` (or `--type=promo`).
