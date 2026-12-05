#!/usr/bin/env python3
"""One Gemini TTS request, with WAV/RIFF detection.

    GEMINI_API_KEY=... python3 tts_gemini.py --text "Hello there" --out vo/line.wav

Decisions this script encodes (see references/gemini-tts.md):

- No style prompt and no systemInstruction. Style text is read aloud.
- A RIFF payload is written as-is. It is a WAV container, never raw PCM: the
  trailing C2PA block belongs to the container and must not be played as samples.
- Any other payload is raw s16le PCM; it is wrapped with ffmpeg at the rate the
  mime type announces.
- The API key is read from an env var whose name is configurable and is never
  printed, logged or passed in argv.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

DEFAULT_MODEL = "gemini-3.8-flash-tts"
DEFAULT_VOICE = "Sulafat"
DEFAULT_KEY_ENV = "GEMINI_API_KEY"
API_ROOT = "https://generativelanguage.googleapis.com/v1beta/models"
RETRY_STATUS = {429}


def build_body(text: str, voice: str = DEFAULT_VOICE) -> dict:
    """The proven request: user text only, AUDIO modality, one prebuilt voice."""
    return {
        "contents": [{"role": "user", "parts": [{"text": text}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}},
        },
    }


def _redact(text: str, key: str) -> str:
    return str(text).replace(key, "[redacted]") if key else str(text)


def request_json(
    model: str,
    body: dict,
    key_env: str = DEFAULT_KEY_ENV,
    timeout: int = 180,
    retries: int = 8,
    backoff: float = 30.0,
) -> dict:
    """POST generateContent and return the decoded JSON. Retries 429 only."""
    key = os.environ.get(key_env)
    if not key:
        raise SystemExit(f"missing {key_env} in the environment")
    url = f"{API_ROOT}/{model}:generateContent"
    attempt = 0
    while True:
        request = urllib.request.Request(
            url,
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json", "x-goog-api-key": key},
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            detail = _redact(error.read()[:400].decode("utf-8", "replace"), key)
            if error.code in RETRY_STATUS and attempt < retries:
                attempt += 1
                print(
                    f"HTTP {error.code}; retry {attempt}/{retries} in {backoff:g}s",
                    file=sys.stderr,
                )
                time.sleep(backoff)
                continue
            raise SystemExit(f"HTTP {error.code}: {detail}")
        except urllib.error.URLError as error:
            raise SystemExit(f"network error: {error.reason}")


def extract_inline(response: dict) -> tuple[str, bytes]:
    """Return (mimeType, bytes) of the first inline audio part."""
    try:
        parts = response["candidates"][0]["content"]["parts"]
    except (KeyError, IndexError):
        raise SystemExit("response has no candidate parts")
    for part in parts:
        inline = part.get("inlineData") or part.get("inline_data")
        if inline:
            return inline.get("mimeType", ""), base64.b64decode(inline["data"])
    raise SystemExit("response has no inline audio")


def sample_rate_from_mime(mime: str, default: int = 24000) -> int:
    match = re.search(r"rate=(\d+)", mime or "")
    return int(match.group(1)) if match else default


def container_of(payload: bytes) -> str:
    return "riff" if payload[:4] == b"RIFF" else "pcm"


def write_audio_payload(payload: bytes, mime: str, out: str, ffmpeg: str = "ffmpeg") -> str:
    """Write a TTS payload without reinterpreting a WAV container.

    Returns "riff" when the payload was already a container and "pcm" when it
    was wrapped from raw samples. A RIFF payload is byte-identical on disk.
    """
    os.makedirs(os.path.dirname(os.path.abspath(out)) or ".", exist_ok=True)
    if container_of(payload) == "riff":
        with open(out, "wb") as handle:
            handle.write(payload)
        return "riff"
    rate = sample_rate_from_mime(mime)
    subprocess.run(
        [
            ffmpeg, "-nostdin", "-v", "error", "-y",
            "-f", "s16le", "-ar", str(rate), "-ac", "1",
            "-i", "pipe:0", out,
        ],
        input=payload,
        check=True,
    )
    return "pcm"


def synthesize(
    text: str,
    out: str,
    model: str = DEFAULT_MODEL,
    voice: str = DEFAULT_VOICE,
    key_env: str = DEFAULT_KEY_ENV,
    timeout: int = 180,
    retries: int = 8,
    backoff: float = 30.0,
) -> dict:
    response = request_json(model, build_body(text, voice), key_env, timeout, retries, backoff)
    mime, payload = extract_inline(response)
    container = write_audio_payload(payload, mime, out)
    return {"path": out, "mime": mime, "container": container, "bytes": len(payload)}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="One Gemini TTS request")
    parser.add_argument("--text")
    parser.add_argument("--text-file")
    parser.add_argument("--out", required=True)
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--voice", default=DEFAULT_VOICE)
    parser.add_argument("--key-env", default=DEFAULT_KEY_ENV)
    parser.add_argument("--timeout", type=int, default=180)
    parser.add_argument("--retries", type=int, default=8)
    parser.add_argument("--backoff", type=float, default=30.0)
    args = parser.parse_args(argv)

    text = args.text
    if args.text_file:
        with open(args.text_file, encoding="utf-8") as handle:
            text = handle.read()
    if not text or not text.strip():
        parser.error("--text or --text-file is required")
    info = synthesize(
        text, args.out, args.model, args.voice, args.key_env, args.timeout, args.retries, args.backoff
    )
    print(f"ok {info['container']} {info['mime']} {info['path']} {info['bytes']} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
