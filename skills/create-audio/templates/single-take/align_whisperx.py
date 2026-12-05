#!/usr/bin/env python3
"""Word timings and script-line starts with whisperX.

    python3 align_whisperx.py takes/whole.wav takes/whole.words.json \
        --lines lines.json --language pt

Writes `{"wordTimings": [{"word", "start", "end"}], "sentences": [...],
"lineStarts": [...]}`. `lineStarts` has one start per line of `lines.json`
(the file `single_take.py --lines` uses) and feeds `single_take.py --starts`.

The starts come from aligning the recognized words against the script lines, not
from the ASR sentence segments: one line can contain two sentences or span two
recognized sentences, and the segment boundaries then disagree with the lines.
`lineStarts` is omitted when `--lines` is not given; `single_take.py` refuses
sentence starts instead of cutting at the wrong place.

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
import re
import time
import unicodedata
from pathlib import Path

DEFAULT_MODEL = "large-v3-turbo"


def normalize_tokens(text: str) -> list[str]:
    """Case, accent and punctuation-insensitive tokens.

    Apostrophes are dropped so "don't" and "dont" match; other punctuation and
    hyphens split words, so "well-known" and "well known" meet token by token.
    """
    folded = unicodedata.normalize("NFD", str(text)).casefold()
    folded = "".join(char for char in folded if not unicodedata.combining(char))
    folded = folded.replace("'", "").replace("\u2019", "")
    return re.findall(r"[0-9a-z]+", folded)


def load_script(path: str) -> list[dict]:
    """The lines file `single_take.py --lines` reads: {id, text} rows."""
    with open(path, encoding="utf-8") as handle:
        payload = json.load(handle)
    lines = payload.get("lines") if isinstance(payload, dict) else payload
    if not isinstance(lines, list) or not lines:
        raise SystemExit(f"{path} needs a non-empty list of {{id,text}}")
    rows = []
    for index, line in enumerate(lines, start=1):
        if not isinstance(line, dict):
            raise SystemExit(f"{path}: line {index} is not an object")
        text = str(line.get("text", "")).strip()
        if not text:
            raise SystemExit(f"{path}: line {index} has no text")
        rows.append(
            {
                "id": str(line.get("id") or f"line-{index}"),
                "text": text,
            }
        )
    return rows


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


def align_line_starts(words: list[dict], lines: list[dict]) -> list[float]:
    """One start second per script line, by a monotonic token alignment.

    The recognized words and the line texts are compared token by token after
    `normalize_tokens` (case, accents, punctuation, hyphens). A monotonic DP
    keeps the maximum number of matches; the line's start is the first
    recognized word it matches. Every start that some optimal alignment could
    give the line is collected, so a repeated phrase that fits two places fails
    instead of guessing, and a line with no recognized word fails by name.
    """
    recognized: list[tuple[str, float]] = []
    for word in words:
        for token in normalize_tokens(word["word"]):
            recognized.append((token, float(word["start"])))
    if not recognized:
        raise SystemExit("no recognized words to align the script lines against")

    tokens: list[str] = []
    line_of: list[int] = []
    first_token: list[int] = []
    for index, line in enumerate(lines):
        line_tokens = normalize_tokens(line["text"])
        if not line_tokens:
            raise SystemExit(f"line {index + 1} ({line['id']}): no words in {line['text']!r}")
        first_token.append(len(tokens))
        for token in line_tokens:
            tokens.append(token)
            line_of.append(index)

    line_count, word_count = len(tokens), len(recognized)

    # prefix[i][j]: most line tokens[:i] that match recognized[:j].
    prefix = [[0] * (word_count + 1) for _ in range(line_count + 1)]
    for i in range(1, line_count + 1):
        row, above = prefix[i], prefix[i - 1]
        token = tokens[i - 1]
        for j in range(1, word_count + 1):
            best = above[j] if above[j] > row[j - 1] else row[j - 1]
            if recognized[j - 1][0] == token and above[j - 1] + 1 > best:
                best = above[j - 1] + 1
            row[j] = best

    # suffix[i][j]: most line tokens[i:] that match recognized[j:].
    suffix = [[0] * (word_count + 1) for _ in range(line_count + 1)]
    for i in range(line_count - 1, -1, -1):
        row, below = suffix[i], suffix[i + 1]
        token = tokens[i]
        for j in range(word_count - 1, -1, -1):
            best = below[j] if below[j] > row[j + 1] else row[j + 1]
            if recognized[j][0] == token and below[j + 1] + 1 > best:
                best = below[j + 1] + 1
            row[j] = best

    total = prefix[line_count][word_count]
    if total == 0:
        raise SystemExit("no script word matches the recognized words")

    # A line may start at j when some optimal alignment matches one of its
    # tokens at j with every earlier token of that line left unmatched.
    candidates: list[set[int]] = [set() for _ in lines]
    for i in range(line_count):
        line = line_of[i]
        before = prefix[first_token[line]]
        after = suffix[i + 1]
        token = tokens[i]
        for j in range(word_count):
            if recognized[j][0] != token:
                continue
            if before[j] + 1 + after[j + 1] == total:
                candidates[line].add(j)

    starts: list[float] = []
    for index, line in enumerate(lines):
        found = candidates[index]
        if not found:
            raise SystemExit(
                f"line {index + 1} ({line['id']}): could not align {line['text']!r} "
                "to the recognized words"
            )
        if len(found) > 1:
            times = ", ".join(f"{recognized[j][1]:.3f}s" for j in sorted(found))
            raise SystemExit(
                f"line {index + 1} ({line['id']}): ambiguous start for "
                f"{line['text']!r}; it matches at {times}"
            )
        starts.append(recognized[next(iter(found))][1])
    return starts


def build_payload(
    file: str,
    model: str,
    language: str,
    audio_seconds: float,
    segments: list[dict],
    lines: list[dict] | None = None,
) -> dict:
    words = normalize_words(segments)
    sentences = sentence_rows(segments)
    payload = {
        "file": file,
        "model": model,
        "language": language,
        "audioSeconds": round(audio_seconds, 3),
        "text": " ".join(row["text"] for row in sentences).strip(),
        "wordTimings": words,
        "sentences": sentences,
    }
    if lines:
        # single_take.py --starts reads one entry per line, never the ASR rows.
        payload["lineStarts"] = align_line_starts(words, lines)
    return payload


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
    parser.add_argument("--lines", help="script lines JSON (one start per line)")
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--language", default="pt")
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--compute-type", default="int8")
    parser.add_argument("--batch-size", type=int, default=8)
    args = parser.parse_args(argv)

    if not Path(args.wav).is_file():
        parser.error(f"missing WAV {args.wav}")
    lines = load_script(args.lines) if args.lines else None
    t0 = time.perf_counter()
    segments, audio_seconds = transcribe(
        args.wav,
        model_name=args.model,
        language=args.language,
        device=args.device,
        compute_type=args.compute_type,
        batch_size=args.batch_size,
    )
    payload = build_payload(
        args.wav, args.model, args.language, audio_seconds, segments, lines
    )
    payload["totalSeconds"] = round(time.perf_counter() - t0, 3)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    line_note = f", {len(payload['lineStarts'])} line starts" if lines else ""
    print(
        f"ok {args.out}: {len(payload['wordTimings'])} words, "
        f"{len(payload['sentences'])} sentences{line_note}, {payload['totalSeconds']}s"
    )
    if not lines:
        print("note: no --lines, so lineStarts was not written; single_take.py --starts needs it")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
