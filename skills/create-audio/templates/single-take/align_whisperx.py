#!/usr/bin/env python3
"""Word timings and sentence starts with whisperX.

    python3 align_whisperx.py takes/whole.wav takes/whole.words.json --language pt

Writes `{"wordTimings": [{"word", "start", "end"}], "sentences": [...],
"starts": [...]}`. The `starts` array feeds `single_take.py --starts`.

whisperX defaults to `without_timestamps=True`, which truncated this class of
short clip after the last full sentence in the bench (the tail sentence was
dropped in 2/2 runs). The transcribe call therefore always passes
`asr_options={"without_timestamps": False}`: faster-whisper then continues on
its timestamps and the aligner still returns the word starts.

whisperX is ~3x faster than mlx-whisper on the bench (13.7 s vs 43.3 s for an
18.5 s clip), with word starts 0.15 s apart on average. Keep mlx-whisper as a
cross-check when a word looks misplaced.
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

DEFAULT_MODEL = "large-v3-turbo"


def normalize_words(segments: list[dict]) -> list[dict]:
    """Keep aligned words only; drop tokens the aligner could not place."""
    words = []
    for segment in segments:
        for word in segment.get("words", []):
            if "start" not in word or "end" not in word:
                continue
            text = str(word.get("word", "")).strip()
            if not text:
                continue
            words.append(
                {
                    "word": text,
                    "start": round(float(word["start"]), 3),
                    "end": round(float(word["end"]), 3),
                }
            )
    return words


def sentence_rows(segments: list[dict]) -> list[dict]:
    """Sentence text plus its start/end, in the order the ASR returned it."""
    rows = []
    for segment in segments:
        text = str(segment.get("text", "")).strip()
        if not text or "start" not in segment:
            continue
        rows.append(
            {
                "text": text,
                "start": round(float(segment["start"]), 3),
                "end": round(float(segment.get("end", segment["start"])), 3),
            }
        )
    return rows


def build_payload(
    file: str,
    model: str,
    language: str,
    audio_seconds: float,
    segments: list[dict],
) -> dict:
    words = normalize_words(segments)
    sentences = sentence_rows(segments)
    return {
        "file": file,
        "model": model,
        "language": language,
        "audioSeconds": round(audio_seconds, 3),
        "text": " ".join(row["text"] for row in sentences).strip(),
        "wordTimings": words,
        "sentences": sentences,
        # single_take.py --starts accepts this list directly.
        "starts": [row["start"] for row in sentences],
    }


def transcribe(
    wav: str,
    model_name: str = DEFAULT_MODEL,
    language: str = "pt",
    device: str = "cpu",
    compute_type: str = "int8",
    batch_size: int = 8,
) -> tuple[list[dict], float]:
    """Transcribe + align one file; returns aligned segments and audio seconds."""
    import whisperx

    # Mandatory: whisperX's default drops the tail sentence on short clips.
    asr_options = {"without_timestamps": False}
    model = whisperx.load_model(
        model_name,
        device=device,
        compute_type=compute_type,
        language=language,
        asr_options=asr_options,
    )
    audio = whisperx.load_audio(wav)
    result = model.transcribe(audio, batch_size=batch_size, language=language)
    align_model, metadata = whisperx.load_align_model(language_code=language, device=device)
    aligned = whisperx.align(
        result["segments"],
        align_model,
        metadata,
        audio,
        device,
        return_char_alignments=False,
    )
    return aligned.get("segments", []), len(audio) / 16000


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Word timings + sentence starts (whisperX)")
    parser.add_argument("wav")
    parser.add_argument("out")
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--language", default="pt")
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--compute-type", default="int8")
    parser.add_argument("--batch-size", type=int, default=8)
    args = parser.parse_args(argv)

    if not Path(args.wav).is_file():
        parser.error(f"missing WAV {args.wav}")
    t0 = time.perf_counter()
    segments, audio_seconds = transcribe(
        args.wav,
        model_name=args.model,
        language=args.language,
        device=args.device,
        compute_type=args.compute_type,
        batch_size=args.batch_size,
    )
    payload = build_payload(args.wav, args.model, args.language, audio_seconds, segments)
    payload["totalSeconds"] = round(time.perf_counter() - t0, 3)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(
        f"ok {args.out}: {len(payload['wordTimings'])} words, "
        f"{len(payload['sentences'])} sentences, {payload['totalSeconds']}s"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
