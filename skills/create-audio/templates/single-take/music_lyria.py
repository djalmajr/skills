#!/usr/bin/env python3
"""Lyria instrumental bed, saved by magic bytes.

    GEMINI_API_KEY=... python3 music_lyria.py \
      --prompt "lo-fi instrumental, Rhodes, soft beat, 90 BPM, no vocals" \
      --out music/bed

Writes <out>.wav, <out>.mp3 or <out>.bin depending on the payload's first
bytes. No conversion: the container the model returns is kept.
"""
from __future__ import annotations

import argparse
import base64

import tts_gemini

DEFAULT_MODEL = "lyria-3.5"


def music_ext(payload: bytes) -> str:
    if payload[:4] == b"RIFF":
        return ".wav"
    if payload[:3] == b"ID3" or payload[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"):
        return ".mp3"
    return ".bin"


def save_music(payload: bytes, out_base: str) -> str:
    path = out_base if out_base.endswith((".wav", ".mp3", ".bin")) else out_base + music_ext(payload)
    with open(path, "wb") as handle:
        handle.write(payload)
    return path


def generate(
    prompt: str,
    out_base: str,
    model: str = DEFAULT_MODEL,
    key_env: str = tts_gemini.DEFAULT_KEY_ENV,
    timeout: int = 600,
    retries: int = 0,
    backoff: float = 30.0,
) -> dict:
    body = {"contents": [{"parts": [{"text": prompt}]}]}
    response = tts_gemini.request_json(model, body, key_env, timeout, retries, backoff)
    saved = []
    for part in response["candidates"][0]["content"]["parts"]:
        if "inlineData" in part or "inline_data" in part:
            inline = part.get("inlineData") or part.get("inline_data")
            payload = base64.b64decode(inline["data"])
            saved.append({
                "path": save_music(payload, out_base),
                "mime": inline.get("mimeType", ""),
                "bytes": len(payload),
            })
        elif "text" in part:
            print("text:", part["text"][:300])
    if not saved:
        raise SystemExit("response has no audio")
    return {"files": saved}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Generate an instrumental music bed")
    parser.add_argument("--prompt")
    parser.add_argument("--prompt-file")
    parser.add_argument("--out", required=True)
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--key-env", default=tts_gemini.DEFAULT_KEY_ENV)
    parser.add_argument("--timeout", type=int, default=600)
    parser.add_argument("--retries", type=int, default=0)
    parser.add_argument("--backoff", type=float, default=30.0)
    args = parser.parse_args(argv)

    prompt = args.prompt
    if args.prompt_file:
        with open(args.prompt_file, encoding="utf-8") as handle:
            prompt = handle.read()
    if not prompt or not prompt.strip():
        parser.error("--prompt or --prompt-file is required")
    report = generate(
        prompt, args.out, args.model, args.key_env, args.timeout, args.retries, args.backoff
    )
    for item in report["files"]:
        print(f"audio {item['mime']} {item['path']} {item['bytes']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
