# How to create the voice

Ask which row to use — never default in silence.

**VoxCPM2 is the recommended local engine.** Apache-2.0; clones an approved reference (zero-shot), same person across the set. For narrated video: **single take of the whole script** (one call), split at real pauses. Hosted single-take alternative: Gemini TTS — see [gemini-tts.md](gemini-tts.md).

Kokoro: fast, permissive, **no clone**. Piper: fast, **engine GPL-3.0**. Neither replaces an approved reference voice.

Strongest A/B **engines**: **VoxCPM2** and **CosyVoice3**, cloning an approved ref. A "duck" set was the **reference**, not VoxCPM — clone inherits the ref. Qwen3-TTS: useful to *make* a ref, not the shipped voice.

## Methods

| Method | When to pick | Ship? | How |
|---|---|---|---|
| **VoxCPM2 single take** (local) | Narrated video/podcast, one continuous read | Yes — Apache-2.0 | One call for the whole script from approved `ref.wav` + transcript; split with `single_take.py`. 48 kHz. |
| **VoxCPM2 per-line clone** (local) | Line-by-line VO, line repair, A/B | Yes — Apache-2.0 | Ultimate clone of an approved ref (`templates/generate-vo.py`). Bad ref → bad set. |
| **CosyVoice3** (local clone) | Same job, other engine that passed the ear | Check weights' license + target language | Zero-shot clone of an approved ref. 24 kHz. ModelScope downloads flake (`BlankEN`) — retry. |
| **Grok / xAI Voice** | Hosted Grok voice, no local GPU | Vendor ToS | Current xAI Voice API, **one** voice for the whole set. Key in env only (`XAI_API_KEY` or whatever the current SDK uses). Lock identity + listen to the proof line first. |
| **OpenAI TTS** | User wants OpenAI | Vendor ToS | Current OpenAI audio/speech endpoint, **one** `voice` id. Key in `OPENAI_API_KEY`. Same listen-then-full-set rule. |
| **Other hosted** (ElevenLabs, …) | User names the vendor | Vendor ToS | One voice id, key in env, never in git. |
| **Kokoro** (`kokoro-onnx`) | Fast draft, fixed preset voice, no clone | Yes — Kokoro-82M Apache-2.0, `kokoro-onnx` MIT | 337 MB, 24 kHz, ~2.4× real time warm. Preset voice only; cannot copy an approved person. Brand names can drift (`Schedley`). |
| **Piper** (`piper-tts`) | Cheap third timbre, offline | Audio CC0/CC-BY, **engine GPL-3.0-or-later** — copyleft | 60 MB/voice, 16–22 kHz. Brand names drop often (`faber`/`jeff`); keep out of shipped product unless legal accepts GPL or you run it through an Apache-2.0 runtime such as sherpa-onnx. |
| Local Qwen3 CustomVoice **only** | Fast A/B of preset speakers | Yes — Apache-2.0 | Draft only. Residual accent is why the default **clones** it. |
| Local VoxCPM **design** only | Hunting a timbre | Yes — Apache-2.0 | Generate **refs** only; listen before cloning. Thin/nasal take → throw the ref away, not the engine. |
| macOS `say` | Time a line, fixture, picture review | — | Not a product voice. |
| Chatterbox | First smoke (historical) | Check license | `language_id=pt`, calm `exaggeration=0.3` / `cfg=0.6` / `temp=0.6`. |
| Fish Speech S2 | — | **No** (research / non-commercial) | Don't spend setup if it might ship. |
| Orpheus | — | — | English-first. Skip for non-EN. |

Cloud vendors weren't the default: local clone allowed A/B, fixed identity, no per-second lock-in. Use them when the user asks.

## Local setup

Separate venvs — don't mix torch stacks.

```text
tmp/tts-qwen3-venv      # pip install qwen-tts soundfile
tmp/tts-voxcpm-venv     # pip install voxcpm soundfile
```

Python 3.12. Apple Silicon: check `torch.backends.mps.is_available()` before blaming the model. VoxCPM on MPS: `device="mps"`, `load_denoiser=False`; `optimize=True` compiles for speed (bench setting), `optimize=False` if `torch.compile` misbehaves.

VoxCPM2: 2 B parameters (~4.3 GB weights, once, from `openbmb/VoxCPM2`). Bench: **0.76× real time** on M2 Max → a 20 s take ≈26 s generation after load. Fine offline; keep it out of a request path.

## Single take — VoxCPM2

[templates/single-take/tts_voxcpm2.py](../templates/single-take/tts_voxcpm2.py) sends the **whole script** in one call, with ref WAV + transcript:

```bash
python3 tts_voxcpm2.py --ref ref.wav --ref-text "Proof sentence." \
  --lines lines.json --out takes/whole.wav
```

```python
from voxcpm import VoxCPM

model = VoxCPM.from_pretrained("openbmb/VoxCPM2", load_denoiser=False,
                               optimize=True, device="mps")
wav = model.generate(
    "\n\n".join(lines),          # whole script, one read
    prompt_wav_path=ref,
    prompt_text=ref_text,
    reference_wav_path=ref,      # ultimate = prompt + reference
    cfg_value=2.0,
    inference_timesteps=10,
)
```

Resamples the native 48 kHz output to mono s16 as `single_take.py` expects. Splitter line starts come from whisperX below; its DP picks the real pause nearest each start.

## Word timings — whisperX

[templates/single-take/align_whisperx.py](../templates/single-take/align_whisperx.py) transcribes, aligns words, writes one start per script line:

```bash
python3 align_whisperx.py takes/whole.wav takes/whole.words.json \
    --lines lines.json --language pt
```

```python
asr_options = {"without_timestamps": False}
model = whisperx.load_model(model_name, device="cpu", compute_type="int8",
                            language=language, asr_options=asr_options)
```

* **`without_timestamps=False` mandatory.** Default truncated the 18.5 s bench clip after the last full sentence in 2/2 runs; the flag restores the tail sentence.
* **3× faster than mlx-whisper**: 13.7 s vs 43.3 s for 18.5 s audio; mean word-start diff 0.148 s (max 0.444 s).
* Output: `{"wordTimings":[{"word","start","end"}], "sentences":[...], "lineStarts":[...]}`. `lineStarts`: one entry per `--lines` line (the file `single_take.py --lines` uses), aligned to recognized words; pass `--starts takes/whole.words.json`. Without `--lines`, aligner omits `lineStarts` and splitter refuses ASR sentence starts — a line can hold two sentences or span two recognized ones, so boundaries need not match the script.
* Silero VAD downloads via `torch.hub`; if network blocks it: single-segment VAD for clips <30 s (bench method), or pre-fetch.

## Reference — Qwen3-TTS CustomVoice

```python
from qwen_tts import Qwen3TTSModel
import torch, soundfile as sf

model = Qwen3TTSModel.from_pretrained(
    "Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice",
    device_map="mps",  # or "cuda" / "cpu"
    dtype=torch.float16,
)
wavs, sr = model.generate_custom_voice(
    text="This is a proof sentence in the target language.",
    language="English",
    speaker="Serena",  # listen first; other presets exist
    instruct=(
        "Speak calmly and clearly, like a professional product tutorial narrator. "
        "Soft, steady pace, warm and reassuring, no exaggeration, "
        "no laughter, no extra sounds."
    ),
)
sf.write("ref.wav", wavs[0], sr)
```

Listen to `ref.wav` alone; wrong timbre → don't clone it. End-of-line laugh (common expressive artifact): anti-paralinguistic instruct, `temperature≈0.55`, `top_p≈0.8`, regenerate that line.

## Per-line clone — VoxCPM2 ultimate

[templates/generate-vo.py](../templates/generate-vo.py):

```python
wav = model.generate(
    text=line_text,
    prompt_wav_path=ref,
    prompt_text=ref_text,
    reference_wav_path=ref,  # ultimate = prompt + reference
    cfg_value=2.0,
    inference_timesteps=10,
)
```

`voxcpm` 2.0.3 `generate()`: **no seed**. 48 kHz. Validate: ref vs clone of proof line, then full set in order.

## What the A/B showed

| Tried | Result |
|---|---|
| Qwen3 Serena alone | Consistent, residual non-native accent — usable as **ref**, not favorite engine |
| VoxCPM design, thin/nasal ref | Whole set like a duck — **the ref**, not VoxCPM |
| **VoxCPM2 cloning an approved ref** | One of the two best. Same person every line |
| **CosyVoice3** zero-shot, same ref | The other best. 24 kHz — model card lists 9 languages without Portuguese: confirm target language before installing |

VoiceDesign **reinvents the person every call** — hunt a ref only: 3–5 refs, listen, lock one, clone. Short refs (~3–4 s) → more nasal clones; prefer 4–6 s.

## Hosted (Grok / OpenAI / other)

1. Confirm the user wants that vendor (cost + ToS).
2. Read the **current** API docs in-session. Never hardcode stale URLs/slugs from this page.
3. One voice/speaker id for the whole script.
4. Key in the environment, never the repo.
5. Render proof line, listen, then the set.
6. Write vendor + voice id into `DEFAULT.md`.

Same identity rules as local — hosted doesn't excuse a different person per line.

## Listen rejects

Wrong language; not the same person; laugh/squeak; unchosen residual accent; robotic cadence still audible on the proof line.
