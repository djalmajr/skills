# How to create the voice

Ask which row to use. Do not default in silence.

**VoxCPM2 is the recommended local engine.** It is Apache-2.0, clones an
approved reference (zero-shot) and stays the same person across the set. For a
narrated video, use it as a **single take of the whole script** (one call), then
split at real pauses. Gemini TTS remains the hosted single-take option; its
request and container gotchas live in [gemini-tts.md](gemini-tts.md).

Kokoro is fast and permissively licensed but has **no clone**; Piper is fast but
its **engine is GPL-3.0**. Neither replaces an approved reference voice.

The A/B's two strongest **engines** were **VoxCPM2** and **CosyVoice3**, cloning
an approved reference. A set that sounded like a duck was the **reference**, not
VoxCPM — clone inherits the ref. Qwen3-TTS was useful as a way to *make* a ref,
not as the shipped voice.

## Methods

| Method | When to pick | Ship? | How |
|---|---|---|---|
| **VoxCPM2 single take** (local) | Narrated video/podcast, one continuous read | Yes — Apache-2.0 | One call for the whole script from approved `ref.wav` + transcript; split with `single_take.py`. 48 kHz. |
| **VoxCPM2 per-line clone** (local) | Line-by-line VO, line repair, A/B | Yes — Apache-2.0 | Ultimate clone of an approved ref (`templates/generate-vo.py`). A bad ref → bad set. |
| **CosyVoice3** (local clone) | Same job, other engine that also passed the ear | Check CosyVoice weights' license and the target language | Zero-shot clone of an approved ref. 24 kHz. ModelScope downloads flake (`BlankEN`) — retry. |
| **Grok / xAI Voice** | User wants hosted Grok voice, no local GPU | Vendor ToS | Current xAI Voice API, **one** voice for the whole set. Key in env only (`XAI_API_KEY` or whatever the current SDK uses). Still lock identity + listen to the proof line first. |
| **OpenAI TTS** | User wants OpenAI | Vendor ToS | Current OpenAI audio/speech endpoint, **one** `voice` id. Key in `OPENAI_API_KEY`. Same listen-then-full-set rule. |
| **Other hosted** (ElevenLabs, …) | User names the vendor | Vendor ToS | One voice id, key in env, never in git. |
| **Kokoro** (`kokoro-onnx`) | Fast draft, fixed preset voice, no clone | Yes — Kokoro-82M Apache-2.0, `kokoro-onnx` MIT | 337 MB, 24 kHz, ~2.4× real time warm. Picks a preset voice; cannot copy an approved person. Brand names can drift (`Schedley`). |
| **Piper** (`piper-tts`) | Cheap third timbre, offline | Audio is CC0/CC-BY, but the **engine is GPL-3.0-or-later** — copyleft | 60 MB per voice, 16–22 kHz. Brand names drop often (`faber`/`jeff`); keep it out of shipped product unless legal accepts GPL or you run the voice through an Apache-2.0 runtime such as sherpa-onnx. |
| Local Qwen3 CustomVoice **only** | Fast A/B of preset speakers | Yes — Apache-2.0 | Fine for a draft. Residual accent is why the default **clones** it. |
| Local VoxCPM **design** only | Hunting a timbre | Yes — Apache-2.0 | Generate **refs** only; listen to the ref before cloning. An unlucky design take can be thin/nasal — throw the ref away, not the engine. |
| macOS `say` | Time a line, fixture, review of *picture* | — | Not a product voice. |
| Chatterbox | First smoke historically | Check license | `language_id=pt`, calm `exaggeration=0.3` / `cfg=0.6` / `temp=0.6`. |
| Fish Speech S2 | — | **No** (research / non-commercial) | Do not spend setup if it might ship. |
| Orpheus | — | — | English-first. Skip for non-EN. |

Cloud vendors were evaluated and **not** used as the default because local clone allowed A/B, a fixed identity, and no per-second lock-in. Use them when the user asks.

## Local setup

Separate venvs. Do not mix torch stacks.

```text
tmp/tts-qwen3-venv      # pip install qwen-tts soundfile
tmp/tts-voxcpm-venv     # pip install voxcpm soundfile
```

Python 3.12. Apple Silicon: `torch.backends.mps.is_available()` before blaming the model. VoxCPM on MPS: `device="mps"`, `load_denoiser=False`; `optimize=True` compiles for speed (bench setting), `optimize=False` if `torch.compile` misbehaves on the host.

VoxCPM2 is a 2 B-parameter model (about 4.3 GB of weights, downloaded once from
`openbmb/VoxCPM2`). On the bench it generated at **0.76× real time** on an M2
Max, so a 20 s take costs about 26 s of generation after the model loads. That
is fine for an offline render; do not put it in a request path.

## Single take — VoxCPM2 recommended

[templates/single-take/tts_voxcpm2.py](../templates/single-take/tts_voxcpm2.py)
sends the **whole script** in one call, with the reference WAV and its transcript:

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

The template resamples the native 48 kHz output to mono s16 and writes the take
`single_take.py` expects. Line starts for the splitter come from whisperX below;
the splitter's DP picks the real pause nearest each start.

## Word timings — whisperX recommended

[templates/single-take/align_whisperx.py](../templates/single-take/align_whisperx.py)
transcribes, aligns words and writes one start per script line:

```bash
python3 align_whisperx.py takes/whole.wav takes/whole.words.json \
    --lines lines.json --language pt
```

```python
asr_options = {"without_timestamps": False}
model = whisperx.load_model(model_name, device="cpu", compute_type="int8",
                            language=language, asr_options=asr_options)
```

* **`without_timestamps=False` is mandatory.** whisperX's default truncated the
  18.5 s bench clip after the last full sentence in 2/2 runs; the flag restores
  the tail sentence.
* **3× faster than mlx-whisper** on the bench: 13.7 s vs 43.3 s for 18.5 s of
  audio; mean word-start difference 0.148 s (max 0.444 s).
* Output: `{"wordTimings":[{"word","start","end"}], "sentences":[...], "lineStarts":[...]}`.
  `lineStarts` has one entry per line of `--lines` (the file `single_take.py
  --lines` uses), aligned against the recognized words; pass
  `--starts takes/whole.words.json` to `single_take.py`. Without `--lines` the
  aligner omits `lineStarts` and the splitter refuses ASR sentence starts: a
  line can contain two sentences or span two recognized sentences, so the
  segment boundaries need not match the script.
* The silero VAD downloads via `torch.hub`; when the network blocks it, run with
  a single-segment VAD for clips under 30 s (the bench did), or pre-fetch the
  model.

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

Listen to `ref.wav` alone. If the timbre is wrong, do not clone it.

A laugh at end-of-line is a common expressive artifact. Fix: anti-paralinguistic instruct, `temperature≈0.55`, `top_p≈0.8`, regenerate that line.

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

`voxcpm` 2.0.3 `generate()` has **no seed**. 48 kHz.

Validate: ref vs clone of the proof line, then the full set in order.

## What the A/B actually showed

| Tried | Result |
|---|---|
| Qwen3 Serena alone | Consistent, residual non-native accent — usable as a **ref**, not the favorite engine |
| VoxCPM design with a thin/nasal ref | Whole set sounded like a duck — **the ref**, not VoxCPM |
| **VoxCPM2 cloning an approved ref** | One of the two best. Same person on every line |
| **CosyVoice3** zero-shot of the same approved ref | The other best. 24 kHz — but the official model card lists 9 languages without Portuguese, so confirm the target language before installing it |

VoiceDesign **reinvents the person every call**. Use it only to hunt a ref: 3–5 refs, listen to refs, lock one, then clone. Short refs (~3–4 s) make clones more nasal — prefer 4–6 s.

## Hosted (Grok / OpenAI / other)

1. Confirm the user wants that vendor (cost + ToS).
2. Read the **current** API docs in-session. Do not hardcode stale URLs or model slugs from this page.
3. One voice / speaker id for the whole script.
4. Key in the environment, never in the repo.
5. Render the proof line, listen, then the set.
6. Write vendor + voice id into `DEFAULT.md`.

Same identity rules as local. Hosted does not excuse a different person per line.

## Listen rejects

Language wrong, not the same person, laugh/squeak, residual accent you did not choose, robotic cadence you can still hear on the proof line.
