#!/usr/bin/env python3
"""Check every split segment in ONE transcription call.

    GEMINI_API_KEY=... python3 check_segments.py --lines lines.json --vo-dir vo

All segments go in one request, in order, and the model returns one literal
transcription per segment. The comparison is first word and last word (after
lowercase + accents stripped), which catches a segment cut mid-word or paired
with its neighbour without being sensitive to punctuation.

Exit code 1 when any segment diverges or the answer has the wrong length.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import re
import subprocess
import tempfile
import unicodedata

import tts_gemini

MODEL = "gemini-3.8-flash"


def norm_words(text: str) -> list[str]:
    plain = unicodedata.normalize("NFKD", str(text).lower()).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9 ]", "", plain).split()


def first_last(text: str) -> tuple[list[str], list[str]]:
    words = norm_words(text)
    return words[:1], words[-1:]


def check_segments(
    lines: list[dict],
    vo_dir: str,
    model: str = MODEL,
    key_env: str = tts_gemini.DEFAULT_KEY_ENV,
    timeout: int = 300,
    retries: int = 8,
    backoff: float = 30.0,
) -> dict:
    parts = []
    with tempfile.TemporaryDirectory(prefix="check-segments-") as work:
        for index, line in enumerate(lines):
            source = os.path.join(vo_dir, f"{line['id']}.t.wav")
            if not os.path.exists(source):
                raise SystemExit(f"missing segment {source}")
            small = os.path.join(work, f"{index}.wav")
            subprocess.run(
                ["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", source, "-ac", "1", "-ar", "16000", small],
                check=True,
            )
            with open(small, "rb") as handle:
                audio = base64.b64encode(handle.read()).decode("ascii")
            parts.append({"text": f"Audio number {index + 1}:"})
            parts.append({"inlineData": {"mimeType": "audio/wav", "data": audio}})
    parts.append({
        "text": (
            f"Transcribe literally each of the {len(lines)} audio clips, including cut words. "
            f"Answer a JSON array of {len(lines)} strings, in order."
        )
    })
    body = {
        "contents": [{"parts": parts}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0},
    }
    response = tts_gemini.request_json(model, body, key_env, timeout, retries, backoff)
    text = response["candidates"][0]["content"]["parts"][0]["text"]
    text = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.MULTILINE).strip()
    heard = json.loads(text)

    rows = []
    diverged = 0
    for line, got in zip(lines, heard):
        want_first, want_last = first_last(line["text"])
        got_first, got_last = first_last(got)
        ok = want_first == got_first and want_last == got_last
        diverged += 0 if ok else 1
        rows.append({"id": line["id"], "text": line["text"], "heard": got, "ok": ok})
    return {"rows": rows, "expected": len(lines), "received": len(heard), "diverged": diverged}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Transcribe and compare split segments")
    parser.add_argument("--lines", required=True)
    parser.add_argument("--vo-dir", default="vo")
    parser.add_argument("--model", default=MODEL)
    parser.add_argument("--key-env", default=tts_gemini.DEFAULT_KEY_ENV)
    parser.add_argument("--timeout", type=int, default=300)
    parser.add_argument("--retries", type=int, default=8)
    parser.add_argument("--backoff", type=float, default=30.0)
    args = parser.parse_args(argv)

    with open(args.lines, encoding="utf-8") as handle:
        payload = json.load(handle)
    lines = payload.get("lines") if isinstance(payload, dict) else payload
    report = check_segments(
        lines, args.vo_dir, args.model, args.key_env, args.timeout, args.retries, args.backoff
    )
    for row in report["rows"]:
        if not row["ok"]:
            print(f"XX {row['id']} | expected: {row['text']} | heard: {row['heard']}")
    print(
        f"{report['received']} transcriptions for {report['expected']} segments; "
        f"divergent: {report['diverged']}"
    )
    if report["received"] != report["expected"] or report["diverged"]:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
