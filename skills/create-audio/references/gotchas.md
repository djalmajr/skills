# Audio gotchas (do not rediscover)

Always **ask how** (VoxCPM2, CosyVoice3, Grok Voice, OpenAI, …). Ear-test winners: **VoxCPM2** and **CosyVoice3**, cloning an approved ref.

| Mistake | What happens | Do instead |
|---|---|---|
| Ranking VoiceDesign folders of N independent takes | Each line a different person — you pick takes, not a voice | Lock one identity, then generate |
| Blaming VoxCPM/CosyVoice for a "duck" set | Ship a cartoon voice, drop a good engine | Listen to the **ref** alone; thin/nasal ref → replace it, clone again |
| Mixing two refs in one set | Identity drifts line to line | Ref changes → regenerate **all** lines |
| Expressive TTS, no "no laugh" instruction | End-of-line chuckle | Anti-paralinguistic instruct, `temperature≈0.55`, `top_p≈0.8`, regenerate that line |
| Short ref (~3–4 s) into a clone | Clone exaggerates nasality | Clean 4–6 s proof sentence |
| Research/non-commercial weights in shippable audio | License problem after you've liked the voice | Apache-2.0 (VoxCPM2, Qwen3-TTS) for anything that might ship |
| Mixing torch stacks in one venv | Import/runtime hell | Separate venvs per engine |
| macOS `say` as brand voice | Sounds like a system prompt | Timing/placeholder only |
| Per-line VoxCPM2 for a continuous video | Tone, energy, loudness drift | One whole-script take (`tts_voxcpm2.py`), split at real pauses |
| whisperX default `without_timestamps=True` | Last sentence dropped on short clips (2/2 bench) | `asr_options={"without_timestamps": False}` always; `align_whisperx.py` does |
| Kokoro for a cloned brand voice | Preset speakers only; can't copy an approved ref | VoxCPM2 clone for brand; Kokoro drafts/preset only |
| Shipping Piper unchecked | Dataset CC0/CC-BY, but engine GPL-3.0-or-later | Keep out of shipped product, or Apache-2.0 runtime after legal review |
| Same voice on every video of a series | Monotone channel | Vary across videos/presets (female/male, tone); one identity per video |

## Voice-selection method

1. One identity (preset speaker **or** approved take → clone).
2. One proof sentence, same text on every candidate.
3. Rank: language → calm → clear → brand.
4. Only then render the full set.

## Listen rejects

- Proof line and line 4 not the same person
- Unchosen residual accent
- Laugh, squeak, swallow, double-spoken word
- Wrong language / code-switch mid-line
