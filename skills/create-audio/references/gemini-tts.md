# Gemini TTS gotchas

The hosted path for a narrated take. One call, one voice, one read.

## Model and voice

| Field | Value |
|---|---|
| Model | `gemini-3.8-flash-tts` |
| Voice | `Sulafat` |
| Style | none — no style prompt, no `systemInstruction` |
| Output | WAV (RIFF) or raw s16le PCM, per `mimeType` |

Gemini 4 has no TTS model. A style sentence in `systemInstruction` fails with
HTTP 400; a style sentence in the user text is **read aloud**. Send only the
script.

## One call for the whole script

Per-line calls change tone, energy and loudness between sentences; the owner
rejects that. Put the whole script in one request with a blank line between
sentences, then split. Retry HTTP 429 with a 30 s backoff (up to 8 attempts);
other statuses surface with their body, never the key.

## WAV or raw PCM

Gemini 3.8 returns a WAV container (`RIFF`) with a C2PA block at the end. If the
first four bytes are `RIFF`, write the bytes as-is: the block belongs to the
container. Wrapping the container as `-f s16le` plays the header and the C2PA
block as samples and shifts every word.

Only a payload that does not start with `RIFF` is raw PCM. Wrap it with the
sample rate in `mimeType` (`rate=24000` by default):

```bash
ffmpeg -f s16le -ar 24000 -ac 1 -i pipe:0 out.wav
```

## Sentence start times

One transcription request returns `[{"n":1,"start":0.0}, ...]`. Use the start of
each sentence after the first as the boundary target. Never cut at "the N−1
longest pauses": inter-sentence pauses and comma pauses are mixed in that list.
Find real pauses (≥150 ms below −45 dBFS at 10 ms frames) and pick, for each
target, the pause nearest it, assigned in increasing order (a monotonic DP).
A sentence can never take a pause that belongs to the previous boundary.

Trim with a 10 ms fade in and a 50 ms fade out. Compare each segment with the
durations of a previous approved take (0.6–1.6×); a segment outside that range
is a split error to listen to, not to ship.

## Replacing one line

Context keeps the voice in the same read. Regenerate with the previous sentence
plus a blank line plus the new line in one call.

Locate the new line by **position**, not by "the last pause": send both sentences
to one transcription request (`request_starts`), snap the returned start of the
second sentence to the nearest real pause with the same monotonic DP the splitter
uses (`assign_boundaries`), and cut with `segment_spans` (20 ms before the onset,
40 ms after the tail). A line with a comma-sized pause inside stays whole.

Measure the reference LUFS **before** writing `--out`, so an in-place repair
(`--ref` and `--out` on the same file) still gets a real gain. Warn when the kept
duration is outside 0.6–1.6× of the reference. A bare single-line call usually
lands hotter or flatter.

## Pronunciation

Do not respell product names phonetically: it made every name worse. For a
domain, spell the TLD the way it should sound (`app ponto example` style in the
target language; `.ly` reads "li"). The caption keeps the written form.

## Music beds

Use `lyria-3.5` with an instrumental prompt (Rhodes, soft beat, ~90 BPM, no
vocals, no builds). Keep the returned container by magic bytes: `RIFF` → WAV,
`ID3`/`0xFF 0xFB` → MP3, anything else → `.bin`. A bed at −18 dB lands about
−32 dB, roughly 15 dB under the voice. Ambient pads were rejected as "a tuning
problem".

## API key

Read it from an env var whose **name** is configurable (`--key-env`, default
`GEMINI_API_KEY`). Never print, log, write it to a file, or put it in a
subprocess argv.
