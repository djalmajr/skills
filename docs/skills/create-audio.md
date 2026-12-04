# create-audio

Create spoken audio: podcast, tutorial, or voiceover. The skill **asks how** the voice is made (local clone, Grok Voice, OpenAI, …).

## When to use

- Narration for a later video
- Audio-only lesson
- Podcast / spoken newsletter

## How to use

```text
/create-audio
/create-audio --type=podcast
/create-audio --type=tutorial local clone
```

`--type`: `tutorial` · `voiceover` · `podcast`

Need a picture? `/create-video --type=screencast` after `default-vo/` exists.

## Gemini single take

`skills/create-audio/templates/single-take/` is the hosted path used by the `narrated-demo-9x16` preset:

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

## Install

```bash
bunx skills add djalmajr/skills --skill create-audio
```
