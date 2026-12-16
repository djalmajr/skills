# Gemini TTS gotchas

Hosted narrated-take path: one call, one voice, one read.

## Model and voice

| Field | Value |
|---|---|
| Model | `gemini-3.8-flash-tts` |
| Voice | `Sulafat` |
| Style | none — no style prompt, no `systemInstruction` |
| Output | WAV (RIFF) or raw s16le PCM, per `mimeType` |

Gemini 4 has no TTS model. A style sentence in `systemInstruction` fails with HTTP 400; in the user text it's **read aloud**. Send only the script.

## One call, whole script

Per-line calls drift tone, energy, loudness between sentences — rejected. One request with the whole script (blank line between sentences), then split. HTTP 429: retry, 30 s backoff, up to 8 attempts; other statuses surface with their body, never the key.

## WAV or raw PCM

Gemini 3.8 returns WAV (`RIFF`) with a C2PA block at the end. First four bytes `RIFF` → write as-is (block belongs to the container). Wrapping it as `-f s16le` plays header + C2PA as samples, shifting every word.

Only a non-`RIFF` payload is raw PCM. Wrap with the `mimeType` rate (`rate=24000` default):

```bash
ffmpeg -f s16le -ar 24000 -ac 1 -i pipe:0 out.wav
```

## Sentence start times

One transcription request → `[{"n":1,"start":0.0}, ...]`. Boundary target = start of each sentence after the first. Never cut at "the N−1 longest pauses" (inter-sentence and comma pauses mix there). Find real pauses (≥150 ms below −45 dBFS, 10 ms frames); per target pick the nearest pause, assigned in increasing order (monotonic DP) — a sentence never takes the previous boundary's pause.

Trim: 10 ms fade-in, 50 ms fade-out. Compare each segment's duration to a previous approved take (0.6–1.6×); outside that range = split error to listen to, not ship.

## Replacing one line

Context keeps the same read: previous sentence + blank line + new line, one call. Locate by **position**, not "last pause": both sentences to one transcription (`request_starts`), snap the second sentence's start to the nearest real pause via the splitter's monotonic DP (`assign_boundaries`), cut with `segment_spans` (20 ms before onset, 40 ms after tail). A comma-sized internal pause keeps the line whole.

Measure reference LUFS **before** writing `--out` (in-place repair, `--ref`=`--out`, still gets a real gain). Warn if kept duration is outside 0.6–1.6× of the reference. A bare single-line call usually lands hotter or flatter.

## Pronunciation

Don't respell product names phonetically (made every name worse). For a domain, spell the TLD as it should sound (`app ponto example` style, target language; `.ly` reads "li"). Captions keep the written form.

## Music beds

`lyria-3.5`, instrumental prompt (Rhodes, soft beat, ~90 BPM, no vocals, no builds). Keep returned container by magic bytes: `RIFF` → WAV, `ID3`/`0xFF 0xFB` → MP3, else `.bin`. Bed at −18 dB lands ≈−32 dB, ~15 dB under the voice. Ambient pads rejected as "a tuning problem".

## API key

From an env var whose **name** is configurable (`--key-env`, default `GEMINI_API_KEY`). Never print, log, write to a file, or put in subprocess argv.
