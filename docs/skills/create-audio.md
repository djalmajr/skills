# create-audio

Create spoken audio: podcast, tutorial, or voiceover. The skill **asks how** the voice is made (local clone, VoxCPM2 single take, Grok Voice, OpenAI, …).

## When to use

- Narration for a later video
- Audio-only lesson
- Podcast / spoken newsletter

## How to use

```text
/create-audio
/create-audio --type=podcast
/create-audio --type=tutorial
```

`--type`: `tutorial` · `voiceover` · `podcast`

Need a picture? `/create-video --type=screencast` (or `--type=promo`) after `default-vo/` exists.

## Voice engines

- **VoxCPM2 (recommended local engine, Apache-2.0):** one call for the whole script from an approved `ref.wav` + its transcript, then split at real pauses. Use `templates/single-take/tts_voxcpm2.py`, then `align_whisperx.py --lines lines.json` for one start per script line, then `single_take.py --starts`. About 4.3 GB of weights; 0.76× real time on an M2 Max, so offline render only.
- **VoxCPM2 / CosyVoice3 per-line clone:** `templates/generate-vo.py` (VoxCPM2) or CosyVoice3. Same identity rules; a bad ref produces a bad set.
- **Kokoro** is Apache-2.0/MIT and fast but has no clone; **Piper** is fast but its engine is GPL-3.0.
- **Hosted (Gemini TTS, Grok/xAI, OpenAI):** one voice id, key only in env.

Vary the voice across videos and presets (alternate female/male and tone); keep one identity within a single video.

## Word timings

`templates/single-take/align_whisperx.py` transcribes, aligns words and writes one start per script line: `{"wordTimings":[{word,start,end}], "sentences":[...], "lineStarts":[...]}`, aligned from the recognized words against `--lines lines.json` (case, accents and punctuation ignored). whisperX is ~3× faster than mlx-whisper; pass `without_timestamps=False` or it drops the last sentence — the template always does. Feed `lineStarts` to `single_take.py --starts`; a payload with only ASR sentence starts is refused, because a line may contain two sentences or span two recognized ones.

## Gemini single take (hosted)

`skills/create-audio/templates/single-take/` also holds the hosted path used by the `narrated-demo-9x16` preset:

- `tts_gemini.py` — one request for the whole script; the key comes from `--key-env` (default `GEMINI_API_KEY`) and is never printed.
- `single_take.py` — one take, split at real pauses using the sentence start times and a monotonic nearest-pause assignment.
- `check_segments.py` — transcribes every segment in one call and compares first/last word.
- `replace_line.py` — repairs one line with the previous sentence as context, located by position, with the loudness matched to the segment it replaces.
- `music_lyria.py` — instrumental bed (`lyria-3.5`), saved as WAV/MP3 by magic bytes.

Never call TTS per line: tone, energy and loudness drift. Gotchas, including WAV/RIFF detection and the one-call rule: [references/gemini-tts.md](../../skills/create-audio/references/gemini-tts.md).

## Verify (no GPU)

```bash
node skills/create-audio/scripts/smoke.mjs
```

The smoke compiles and imports the templates without weights, checks the VoxCPM2 and whisperX helpers, and runs the split/mix probes.

## Install

```bash
bunx skills add djalmajr/skills --skill create-audio
```
