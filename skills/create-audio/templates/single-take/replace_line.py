#!/usr/bin/env python3
"""Regenerate ONE line with the previous sentence as context.

    GEMINI_API_KEY=... python3 replace_line.py \
      --previous "Open the assistant." --text "Ask for the last 30 days." \
      --ref vo/01-1.t.wav --out vo/01-1.t.wav

A per-line call alone changes tone and energy. Prepending the previous sentence
keeps the reading in the same flow. The new line is located the same way
single_take locates its sentences: one transcription request for the two
sentence starts, then the nearest-pause DP on real pauses. That keeps a line
with an internal pause whole instead of cutting it at the last pause.

The reference is measured before --out is written, so an in-place repair
(--ref == --out) keeps a real loudness match. The kept duration is compared with
--ref and a warning is printed outside the 0.6-1.6x range.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile

import single_take
import tts_gemini


def measure_lufs(path: str, ffmpeg: str = "ffmpeg") -> float:
    """Integrated loudness of a file, in LUFS."""
    result = subprocess.run(
        [
            ffmpeg, "-nostdin", "-hide_banner", "-nostats", "-i", path,
            "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json",
            "-f", "null", "-",
        ],
        capture_output=True,
        text=True,
    )
    # ffmpeg prints the JSON block and then its final summary lines, so the
    # object ends at the last closing brace, not at the end of stderr.
    stderr = result.stderr
    start, end = stderr.rfind("{"), stderr.rfind("}")
    if start < 0 or end <= start:
        raise SystemExit(f"could not measure loudness of {path}")
    value = json.loads(stderr[start:end + 1])["input_i"]
    return float(value)


def probe_duration(path: str, ffprobe: str = "ffprobe") -> float:
    result = subprocess.run(
        [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
        capture_output=True,
        text=True,
    )
    return float(result.stdout.strip())


def apply_gain(path: str, gain_db: float, ffmpeg: str = "ffmpeg") -> None:
    if abs(gain_db) < 0.05:
        return
    temp = f"{path}.gain.wav"
    subprocess.run(
        [ffmpeg, "-nostdin", "-v", "error", "-y", "-i", path, "-af", f"volume={gain_db:.2f}dB", temp],
        check=True,
    )
    os.replace(temp, path)


def regenerate_line(
    previous: str,
    text: str,
    out: str,
    ref: str | None = None,
    model: str = tts_gemini.DEFAULT_MODEL,
    voice: str = tts_gemini.DEFAULT_VOICE,
    key_env: str = tts_gemini.DEFAULT_KEY_ENV,
    timeout: int = 180,
    retries: int = 8,
    backoff: float = 30.0,
    timestamp_model: str = single_take.TIMESTAMP_MODEL,
    starts: list[float] | None = None,
) -> dict:
    script = f"{previous.strip()}\n\n{text.strip()}"
    out_path = os.path.abspath(out)
    out_dir = os.path.dirname(out_path) or "."
    os.makedirs(out_dir, exist_ok=True)
    trimmed = None
    try:
        with tempfile.TemporaryDirectory(prefix="replace-line-") as work:
            take = os.path.join(work, "take.wav")
            tts_gemini.synthesize(script, take, model, voice, key_env, timeout, retries, backoff)

            samples = single_take.read_pcm(take)
            levels = single_take.frame_db(samples)
            speech_start, speech_end = single_take.speech_bounds(levels)
            pauses = single_take.find_pauses(levels, start=speech_start, end=speech_end)
            if starts is None:
                starts = single_take.request_starts(
                    take,
                    [previous.strip(), text.strip()],
                    timestamp_model,
                    key_env,
                    timeout,
                    retries,
                    backoff,
                )
            chosen = single_take.assign_boundaries(starts, pauses, 2)
            spans = single_take.segment_spans(
                pauses, chosen, speech_start, speech_end, len(levels)
            )
            start, end = spans[1]

            # The temp file lives beside --out, so os.replace stays atomic and
            # the reference can be measured before the destination changes.
            handle, trimmed = tempfile.mkstemp(dir=out_dir, prefix=".replace-line-", suffix=".wav")
            os.close(handle)
            single_take.trim_segment(take, trimmed, start, end)

            ref_lufs = None
            ref_duration = None
            if ref:
                ref_lufs = measure_lufs(ref)
                ref_duration = probe_duration(ref)
            gain = 0.0
            if ref:
                gain = ref_lufs - measure_lufs(trimmed)
                apply_gain(trimmed, gain)
            os.replace(trimmed, out_path)
            trimmed = None
    finally:
        if trimmed and os.path.exists(trimmed):
            os.remove(trimmed)

    ratio = None
    warning = None
    if ref and ref_duration:
        ratio = (end - start) / ref_duration
        if not 0.6 < ratio < 1.6:
            warning = (
                f"kept {end - start:.2f}s vs ref {ref_duration:.2f}s "
                f"(ratio {ratio:.2f}, expected 0.6-1.6)"
            )
            print(f"warning: {warning}", file=sys.stderr)
    return {
        "path": out_path,
        "start": start,
        "end": end,
        "gain_db": gain,
        "ratio": ratio,
        "warning": warning,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Regenerate one line with context")
    parser.add_argument("--previous", required=True, help="sentence before the line")
    parser.add_argument("--text", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--ref", help="segment being replaced, for loudness matching")
    parser.add_argument("--model", default=tts_gemini.DEFAULT_MODEL)
    parser.add_argument("--voice", default=tts_gemini.DEFAULT_VOICE)
    parser.add_argument("--timestamp-model", default=single_take.TIMESTAMP_MODEL)
    parser.add_argument("--key-env", default=tts_gemini.DEFAULT_KEY_ENV)
    parser.add_argument("--timeout", type=int, default=180)
    parser.add_argument("--retries", type=int, default=8)
    parser.add_argument("--backoff", type=float, default=30.0)
    args = parser.parse_args(argv)

    report = regenerate_line(
        args.previous, args.text, args.out, args.ref,
        args.model, args.voice, args.key_env, args.timeout, args.retries, args.backoff,
        args.timestamp_model,
    )
    print(
        f"ok {report['path']} {report['end'] - report['start']:.2f}s "
        f"gain={report['gain_db']:+.2f}dB"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
