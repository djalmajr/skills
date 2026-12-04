#!/usr/bin/env python3
"""Regenerate ONE line with the previous sentence as context.

    GEMINI_API_KEY=... python3 replace_line.py \
      --previous "Open the assistant." --text "Ask for the last 30 days." \
      --ref vo/01-1.t.wav --out vo/01-1.t.wav

A per-line call alone changes tone and energy. Prepending the previous sentence
keeps the reading in the same flow; the script then keeps the last segment of
that take (the new line) and matches its loudness to --ref, the segment it
replaces. If there is no pause between the context and the new line, the whole
take is kept and a warning is printed.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import tempfile

import single_take
import tts_gemini


def measure_lufs(path: str, ffmpeg: str = "ffmpeg") -> float:
    """Integrated loudness of a file, in LUFS."""
    result = subprocess.run(
        [
            ffmpeg, "-hide_banner", "-nostats", "-i", path,
            "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json",
            "-f", "null", "-",
        ],
        capture_output=True,
        text=True,
    )
    start = result.stderr.rfind("{")
    if start < 0:
        raise SystemExit(f"could not measure loudness of {path}")
    value = json.loads(result.stderr[start:])["input_i"]
    return float(value)


def apply_gain(path: str, gain_db: float, ffmpeg: str = "ffmpeg") -> None:
    if abs(gain_db) < 0.05:
        return
    temp = f"{path}.gain.wav"
    subprocess.run(
        [ffmpeg, "-v", "error", "-y", "-i", path, "-af", f"volume={gain_db:.2f}dB", temp],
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
) -> dict:
    script = f"{previous.strip()}\n\n{text.strip()}"
    with tempfile.TemporaryDirectory(prefix="replace-line-") as work:
        take = os.path.join(work, "take.wav")
        tts_gemini.synthesize(script, take, model, voice, key_env, timeout, retries, backoff)

        samples = single_take.read_pcm(take)
        levels = single_take.frame_db(samples)
        speech_start, speech_end = single_take.speech_bounds(levels)
        pauses = single_take.find_pauses(levels, start=speech_start, end=speech_end)
        if pauses:
            gap_end = pauses[-1][1]
            start = (gap_end + 4) * single_take.WINDOW_MS / 1000.0
        else:
            print("warning: no pause between context and line; keeping the whole take")
            start = speech_start * single_take.WINDOW_MS / 1000.0
        end = min(len(levels), speech_end + 1) * single_take.WINDOW_MS / 1000.0
        single_take.trim_segment(take, out, start, end)

    gain = 0.0
    if ref:
        gain = measure_lufs(ref) - measure_lufs(out)
        apply_gain(out, gain)
    return {"path": out, "start": start, "end": end, "gain_db": gain}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Regenerate one line with context")
    parser.add_argument("--previous", required=True, help="sentence before the line")
    parser.add_argument("--text", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--ref", help="segment being replaced, for loudness matching")
    parser.add_argument("--model", default=tts_gemini.DEFAULT_MODEL)
    parser.add_argument("--voice", default=tts_gemini.DEFAULT_VOICE)
    parser.add_argument("--key-env", default=tts_gemini.DEFAULT_KEY_ENV)
    parser.add_argument("--timeout", type=int, default=180)
    parser.add_argument("--retries", type=int, default=8)
    parser.add_argument("--backoff", type=float, default=30.0)
    args = parser.parse_args(argv)

    report = regenerate_line(
        args.previous, args.text, args.out, args.ref,
        args.model, args.voice, args.key_env, args.timeout, args.retries, args.backoff,
    )
    print(
        f"ok {report['path']} {report['end'] - report['start']:.2f}s "
        f"gain={report['gain_db']:+.2f}dB"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
