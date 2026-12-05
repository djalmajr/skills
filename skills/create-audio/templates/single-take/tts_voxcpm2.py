#!/usr/bin/env python3
"""One VoxCPM2 take of the whole script, from an approved reference.

    python3 tts_voxcpm2.py --ref ref.wav --ref-text "PROOF SENTENCE." \
        --lines lines.json --out takes/whole.wav

VoxCPM2 (Apache-2.0) clones the approved reference for the whole script in a
single call; per-line calls change tone, energy and loudness. The output is a
48 kHz mono s16 WAV, ready for `single_take.py --take takes/whole.wav`.

The model and the reference stay local. Credentials are not used; the model
load may download weights from Hugging Face on the first run, so pre-fetch them
when the machine is offline.

Env: VOXCPM_DEVICE=mps|cuda|cpu (default: mps).
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

DEFAULT_MODEL = "openbmb/VoxCPM2"
DEFAULT_SR = 48000


def load_texts(lines_path: str | None, text: str | None, text_file: str | None) -> list[str]:
    """Return the script lines from --lines, --text or --text-file."""
    if lines_path:
        payload = json.loads(Path(lines_path).read_text(encoding="utf-8"))
        rows = payload.get("lines") if isinstance(payload, dict) else payload
        if not isinstance(rows, list) or not rows:
            raise SystemExit(f"{lines_path} needs a non-empty list of {{id,text}}")
        texts = [str(row.get("text", "")).strip() for row in rows]
    elif text_file:
        texts = [line.strip() for line in Path(text_file).read_text(encoding="utf-8").splitlines()]
    elif text:
        texts = [line.strip() for line in text.splitlines()]
    else:
        raise SystemExit("pass --lines, --text or --text-file")
    texts = [line for line in texts if line]
    if not texts:
        raise SystemExit("the script is empty")
    return texts


def join_script(texts: list[str]) -> str:
    """The one call: sentences separated by a blank line, as the Gemini path does."""
    script = "\n\n".join(line.strip() for line in texts if line.strip())
    if not script:
        raise SystemExit("the script is empty")
    return script


def resample_48k(native: str, out: str, ffmpeg: str = "ffmpeg") -> None:
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            ffmpeg, "-nostdin", "-v", "error", "-y", "-i", native,
            "-ar", str(DEFAULT_SR), "-ac", "1", "-c:a", "pcm_s16le", out,
        ],
        check=True,
    )


def synthesize_take(
    script: str,
    ref: str,
    ref_text: str,
    out: str,
    model_name: str = DEFAULT_MODEL,
    device: str = "mps",
    cfg_value: float = 2.0,
    inference_timesteps: int = 10,
    optimize: bool = True,
) -> dict:
    """Generate the whole script from one reference and write a 48 kHz WAV."""
    if not script.strip():
        raise SystemExit("the script is empty")
    if not Path(ref).is_file():
        raise SystemExit(f"missing reference WAV {ref}")
    if not ref_text.strip():
        raise SystemExit("--ref-text is required: VoxCPM2 needs the reference transcript")

    import numpy as np
    import soundfile as sf

    from voxcpm import VoxCPM

    t0 = time.perf_counter()
    model = VoxCPM.from_pretrained(
        model_name,
        load_denoiser=False,
        optimize=optimize,
        device=device,
    )
    load_s = time.perf_counter() - t0
    sample_rate = int(
        getattr(model, "sample_rate", None) or getattr(model.tts_model, "sample_rate", DEFAULT_SR)
    )

    t1 = time.perf_counter()
    audio = model.generate(
        script,
        prompt_wav_path=ref,
        prompt_text=ref_text,
        reference_wav_path=ref,  # ultimate clone = prompt + reference
        cfg_value=cfg_value,
        inference_timesteps=inference_timesteps,
    )
    generate_s = time.perf_counter() - t1

    out_path = Path(out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    native = out_path.with_suffix(".native.wav")
    try:
        sf.write(str(native), np.asarray(audio, dtype=np.float32).squeeze(), sample_rate, subtype="PCM_16")
        resample_48k(str(native), str(out_path))
    finally:
        native.unlink(missing_ok=True)

    with sf.SoundFile(str(out_path)) as handle:
        seconds = len(handle) / handle.samplerate
    return {
        "path": str(out_path),
        "seconds": round(seconds, 3),
        "sampleRate": DEFAULT_SR,
        "nativeSampleRate": sample_rate,
        "model": model_name,
        "device": device,
        "modelLoadSeconds": round(load_s, 3),
        "generateSeconds": round(generate_s, 3),
        "rtf": round(seconds / generate_s, 2) if generate_s > 0 else None,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="One VoxCPM2 take of the whole script")
    parser.add_argument("--ref", required=True, help="Approved reference WAV")
    parser.add_argument("--ref-text", help="Transcript of the reference")
    parser.add_argument("--ref-text-file", help="File holding the reference transcript")
    parser.add_argument("--lines", help="JSON list of {id,text}")
    parser.add_argument("--text")
    parser.add_argument("--text-file")
    parser.add_argument("--out", default="takes/whole.wav")
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--device", default=os.environ.get("VOXCPM_DEVICE", "mps"))
    parser.add_argument("--cfg-value", type=float, default=2.0)
    parser.add_argument("--timesteps", type=int, default=10)
    parser.add_argument(
        "--optimize",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="torch.compile the model (faster after a slow first call)",
    )
    args = parser.parse_args(argv)

    ref_text = args.ref_text
    if args.ref_text_file:
        ref_text = Path(args.ref_text_file).read_text(encoding="utf-8")
    if not ref_text or not ref_text.strip():
        parser.error("--ref-text or --ref-text-file is required")

    script = join_script(load_texts(args.lines, args.text, args.text_file))
    info = synthesize_take(
        script,
        args.ref,
        ref_text,
        args.out,
        model_name=args.model,
        device=args.device,
        cfg_value=args.cfg_value,
        inference_timesteps=args.timesteps,
        optimize=args.optimize,
    )
    print(
        f"ok {info['path']} {info['seconds']}s "
        f"(generate {info['generateSeconds']}s, RTF {info['rtf']}, {info['device']})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
