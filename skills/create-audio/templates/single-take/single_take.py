#!/usr/bin/env python3
"""One reading of the whole script, cut at the real sentence pauses.

    python3 single_take.py --lines lines.json --take takes/whole.wav \
        --out-dir vo --expected expected.json

The whole script goes into ONE TTS call, sentences separated by a blank line
(per-line calls change tone, energy and loudness). Sentence start times come
from one transcription request. Boundaries are the real pauses nearest each
start, assigned monotonically by a DP — never "the N-1 longest pauses", which
picks up long inter-sentence pauses and comma-sized ones alike.

Each segment is trimmed with a 10 ms fade in and a 50 ms fade out, then checked
against the durations of a previous take when --expected is given.
"""
from __future__ import annotations

import argparse
import array
import base64
import json
import math
import os
import re
import subprocess
import sys
import tempfile

import tts_gemini

DEFAULT_SR = 48000
WINDOW_MS = 10
FLOOR_DB = -45.0
MIN_PAUSE_MS = 150
TIMESTAMP_MODEL = "gemini-3.8-flash"
FADE_IN = 0.01
FADE_OUT = 0.05


def read_pcm(path: str, sr: int = DEFAULT_SR, ffmpeg: str = "ffmpeg") -> array.array:
    raw = subprocess.run(
        [ffmpeg, "-nostdin", "-v", "error", "-i", path, "-f", "s16le", "-ac", "1", "-ar", str(sr), "-"],
        capture_output=True,
    ).stdout
    if not raw:
        raise SystemExit(f"could not decode {path}")
    samples = array.array("h")
    samples.frombytes(raw)
    if sys.byteorder == "big":
        samples.byteswap()
    return samples


def frame_db(samples: array.array, sr: int = DEFAULT_SR, window_ms: int = WINDOW_MS) -> list[float]:
    width = sr * window_ms // 1000
    levels = []
    for start in range(0, len(samples) - width + 1, width):
        chunk = samples[start : start + width]
        rms = math.sqrt(sum(value * value for value in chunk) / width) / 32768.0
        levels.append(20.0 * math.log10(rms + 1e-9))
    return levels


def speech_bounds(levels: list[float], floor_db: float = FLOOR_DB) -> tuple[int, int]:
    speech = [index for index, value in enumerate(levels) if value > floor_db]
    if not speech:
        raise ValueError("no speech above the floor")
    return speech[0], speech[-1]


def find_pauses(
    levels: list[float],
    floor_db: float = FLOOR_DB,
    min_pause_ms: int = MIN_PAUSE_MS,
    window_ms: int = WINDOW_MS,
    start: int | None = None,
    end: int | None = None,
) -> list[tuple[int, int]]:
    """Silent runs long enough to be a boundary, as [start, end) frame indexes."""
    first, last = speech_bounds(levels, floor_db)
    first = first if start is None else start
    last = last if end is None else end
    min_frames = max(1, min_pause_ms // window_ms)
    pauses = []
    run_start = None
    for index in range(first, last + 1):
        if levels[index] <= floor_db:
            run_start = index if run_start is None else run_start
        elif run_start is not None:
            if index - run_start >= min_frames:
                pauses.append((run_start, index))
            run_start = None
    return pauses


def pause_center_ms(pause: tuple[int, int], window_ms: int = WINDOW_MS) -> float:
    return (pause[0] + pause[1]) / 2.0 * window_ms


def assign_boundaries(
    starts_sec: list[float],
    pauses: list[tuple[int, int]],
    count: int,
    window_ms: int = WINDOW_MS,
) -> list[int]:
    """Pick count-1 pauses, strictly increasing, nearest each sentence start.

    The DP maximizes the sum of negative distances, so a sentence can never take
    a pause that belongs to an earlier boundary. Ties prefer the longer pause.
    """
    if count < 2:
        return []
    if len(starts_sec) != count:
        raise ValueError(f"{len(starts_sec)} sentence starts for {count} lines")
    targets = [value * 1000.0 for value in starts_sec[1:]]
    needed = count - 1
    available = len(pauses)
    if available < needed:
        raise ValueError(f"{available} pauses for {needed} boundaries")

    def score(index: int, target: float) -> float:
        length = pauses[index][1] - pauses[index][0]
        return -abs(pause_center_ms(pauses[index], window_ms) - target) + length * 1e-6

    neg_inf = float("-inf")
    best = [[neg_inf] * available for _ in range(needed)]
    previous = [[-1] * available for _ in range(needed)]
    for index in range(available):
        best[0][index] = score(index, targets[0])
    for boundary in range(1, needed):
        running_best, running_arg = neg_inf, -1
        for index in range(available):
            if index > 0 and best[boundary - 1][index - 1] > running_best:
                running_best = best[boundary - 1][index - 1]
                running_arg = index - 1
            if running_arg >= 0:
                best[boundary][index] = running_best + score(index, targets[boundary])
                previous[boundary][index] = running_arg
    index = max(range(available), key=lambda candidate: best[needed - 1][candidate])
    chosen = []
    for boundary in range(needed - 1, -1, -1):
        chosen.append(index)
        index = previous[boundary][index]
    return chosen[::-1]


def segment_spans(
    pauses: list[tuple[int, int]],
    chosen: list[int],
    speech_start: int,
    speech_end: int,
    total_frames: int,
    window_ms: int = WINDOW_MS,
) -> list[tuple[float, float]]:
    """Seconds to trim: 20 ms of silence before each onset, 40 ms after each tail.

    Each cut keeps the pause: the previous segment ends 40 ms into it, the next
    starts 20 ms before speech resumes. The first segment keeps a 20 ms pre-pad
    and the last one a 40 ms tail pad, as the proven gen-take script did.
    """
    bounds = [max(0, speech_start - 2)]
    for index in chosen:
        gap_start, gap_end = pauses[index]
        bounds.extend([min(total_frames, gap_start + 4), max(0, gap_end - 2)])
    bounds.append(min(total_frames, speech_end + 1 + 4))
    return [(bounds[i] * window_ms / 1000.0, bounds[i + 1] * window_ms / 1000.0)
            for i in range(0, len(bounds) - 1, 2)]


def trim_segment(take: str, out: str, start: float, end: float, ffmpeg: str = "ffmpeg") -> None:
    os.makedirs(os.path.dirname(os.path.abspath(out)) or ".", exist_ok=True)
    subprocess.run(
        [
            ffmpeg, "-nostdin", "-v", "error", "-y", "-i", take,
            "-af",
            f"atrim={start:.2f}:{end:.2f},asetpts=PTS-STARTPTS,"
            f"afade=t=in:d={FADE_IN},areverse,afade=t=in:d={FADE_OUT},areverse",
            "-ar", str(DEFAULT_SR), "-ac", "1", out,
        ],
        check=True,
    )


def load_lines(path: str) -> list[dict]:
    with open(path, encoding="utf-8") as handle:
        payload = json.load(handle)
    lines = payload.get("lines") if isinstance(payload, dict) else payload
    if not isinstance(lines, list) or not lines:
        raise SystemExit(f"{path} needs a non-empty list of {{id,text}}")
    ids = [line.get("id") for line in lines]
    if any(not isinstance(item, str) or not item for item in ids):
        raise SystemExit(f"{path}: every line needs a non-empty id")
    if len(set(ids)) != len(ids):
        raise SystemExit(f"{path}: duplicate ids")
    return lines


def starts_from_payload(payload, count: int) -> list[float]:
    """One start per line: lineStarts from the aligner, or a numbered list.

    ASR sentence starts are refused: their boundaries need not match the script
    lines, and accepting them would cut the take at the wrong pause.
    """
    if isinstance(payload, dict):
        if "lineStarts" in payload:
            payload = payload["lineStarts"] or []
        elif "sentences" in payload or "starts" in payload:
            raise SystemExit(
                "payload carries ASR sentence starts, not one start per line; "
                "rerun align_whisperx.py with --lines <lines.json>"
            )
        else:
            payload = []
    if payload and isinstance(payload[0], dict):
        rows = sorted(payload, key=lambda row: row.get("n", 0))
        values = [float(row["start"]) for row in rows]
    else:
        values = [float(value) for value in payload]
    if len(values) != count:
        raise SystemExit(f"{len(values)} start times for {count} lines")
    return values


def request_starts(
    take: str,
    texts: list[str],
    model: str = TIMESTAMP_MODEL,
    key_env: str = tts_gemini.DEFAULT_KEY_ENV,
    timeout: int = 300,
    retries: int = 8,
    backoff: float = 30.0,
) -> list[float]:
    """One transcription call: the second where each numbered sentence starts."""
    numbered = "\n".join(f"{index + 1}. {text}" for index, text in enumerate(texts))
    prompt = (
        "This recording reads the numbered sentences below, in order. For each sentence, "
        "give the exact second (with tenths) at which it STARTS being spoken. Answer only "
        f'JSON: [{{"n":1,"start":0.0}}, ...] with all {len(texts)} sentences.\n\n{numbered}'
    )
    with tempfile.TemporaryDirectory(prefix="single-take-") as work:
        small = os.path.join(work, "take-16k.wav")
        subprocess.run(
            ["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", take, "-ac", "1", "-ar", "16000", small],
            check=True,
        )
        with open(small, "rb") as handle:
            audio = base64.b64encode(handle.read()).decode("ascii")
    body = {
        "contents": [{
            "parts": [
                {"inlineData": {"mimeType": "audio/wav", "data": audio}},
                {"text": prompt},
            ]
        }],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0},
    }
    response = tts_gemini.request_json(model, body, key_env, timeout, retries, backoff)
    text = response["candidates"][0]["content"]["parts"][0]["text"]
    text = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.MULTILINE).strip()
    return starts_from_payload(json.loads(text), len(texts))


def split_take(
    take: str,
    lines: list[dict],
    starts: list[float],
    out_dir: str,
    expected: dict[str, float] | None = None,
    sr: int = DEFAULT_SR,
    floor_db: float = FLOOR_DB,
    min_pause_ms: int = MIN_PAUSE_MS,
    window_ms: int = WINDOW_MS,
) -> dict:
    samples = read_pcm(take, sr)
    levels = frame_db(samples, sr, window_ms)
    speech_start, speech_end = speech_bounds(levels, floor_db)
    pauses = find_pauses(levels, floor_db, min_pause_ms, window_ms, speech_start, speech_end)
    chosen = assign_boundaries(starts, pauses, len(lines), window_ms)
    spans = segment_spans(pauses, chosen, speech_start, speech_end, len(levels), window_ms)
    os.makedirs(out_dir, exist_ok=True)

    segments = []
    suspects = []
    for line, (start, end) in zip(lines, spans):
        out = os.path.join(out_dir, f"{line['id']}.t.wav")
        trim_segment(take, out, start, end)
        duration = end - start
        row = {"id": line["id"], "file": out, "start": start, "end": end, "duration": duration}
        if expected and expected.get(line["id"]):
            ratio = duration / float(expected[line["id"]])
            row["ratio"] = ratio
            if not 0.6 < ratio < 1.6:
                suspects.append(line["id"])
        segments.append(row)
    return {
        "take": take,
        "seconds": len(samples) / sr,
        "pauses": len(pauses),
        "boundaries": chosen,
        "segments": segments,
        "suspects": suspects,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Split one TTS take at real pauses")
    parser.add_argument("--lines", required=True)
    parser.add_argument("--take", default="takes/whole.wav")
    parser.add_argument("--out-dir", default="vo")
    parser.add_argument("--starts", help="JSON with sentence start times (skips the transcription call)")
    parser.add_argument("--refresh-starts", action="store_true")
    parser.add_argument("--expected", help="JSON map id -> duration of a previous take")
    parser.add_argument("--model", default=tts_gemini.DEFAULT_MODEL, help="TTS model")
    parser.add_argument("--voice", default=tts_gemini.DEFAULT_VOICE)
    parser.add_argument("--timestamp-model", default=TIMESTAMP_MODEL)
    parser.add_argument("--key-env", default=tts_gemini.DEFAULT_KEY_ENV)
    parser.add_argument("--timeout", type=int, default=300)
    parser.add_argument("--retries", type=int, default=8)
    parser.add_argument("--backoff", type=float, default=30.0)
    parser.add_argument("--strict", action="store_true", help="fail when a segment is suspicious")
    args = parser.parse_args(argv)

    lines = load_lines(args.lines)
    texts = [line["text"] for line in lines]
    if not os.path.exists(args.take):
        script = "\n\n".join(texts)
        tts_gemini.synthesize(
            script,
            args.take,
            model=args.model,
            voice=args.voice,
            key_env=args.key_env,
            timeout=args.timeout,
            retries=args.retries,
            backoff=args.backoff,
        )
        print(f"take {args.take}")

    cache = args.take + ".starts.json"
    if args.starts:
        with open(args.starts, encoding="utf-8") as handle:
            starts = starts_from_payload(json.load(handle), len(lines))
    elif os.path.exists(cache) and not args.refresh_starts:
        with open(cache, encoding="utf-8") as handle:
            starts = starts_from_payload(json.load(handle), len(lines))
    else:
        starts = request_starts(
            args.take, texts, args.timestamp_model, args.key_env,
            args.timeout, args.retries, args.backoff,
        )
        with open(cache, "w", encoding="utf-8") as handle:
            json.dump([{"n": index + 1, "start": value} for index, value in enumerate(starts)], handle)

    expected = None
    if args.expected:
        with open(args.expected, encoding="utf-8") as handle:
            expected = json.load(handle)
    report = split_take(args.take, lines, starts, args.out_dir, expected)
    print(
        f"{report['take']}: {report['seconds']:.1f}s, {report['pauses']} pauses, "
        f"{len(report['segments'])} segments, suspect {len(report['suspects'])}"
    )
    for segment in report["segments"]:
        ratio = f" ratio={segment['ratio']:.2f}" if "ratio" in segment else ""
        print(f"  {segment['id']:16} {segment['duration']:.2f}s{ratio}")
    if report["suspects"]:
        print("suspect:", ", ".join(report["suspects"]))
        if args.strict:
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
