# Audio gotchas (do not rediscover)

Always **ask how** the audio will be created (VoxCPM2, CosyVoice3, Grok Voice, OpenAI, …). The two local engines that won the ear test are **VoxCPM2** and **CosyVoice3**, cloning an approved ref.

| Mistake | What happens | Do this instead |
|---|---|---|
| Ranking VoiceDesign folders of N independent takes | Each line is a different person. You pick takes, not a voice. | Lock one identity, then generate the set. |
| Blaming VoxCPM/CosyVoice for a "duck" set | You ship a cartoon voice and drop a good engine. | Listen to the **ref** alone. If the ref is thin/nasal, replace the ref and clone again. |
| Mixing two refs in one set | Identity drifts line to line. | If the ref changes, regenerate **all** lines. |
| Expressive TTS without a "no laugh" instruction | End-of-line chuckle. | Anti-paralinguistic instruct, `temperature≈0.55`, `top_p≈0.8`, regenerate that line. |
| Short ref (~3–4 s) into a clone | Clone exaggerates nasality. | Prefer a clean 4–6 s proof sentence. |
| Research / non-commercial weights in shippable audio | License problem after you already like the voice. | Apache-2.0 (VoxCPM2, Qwen3-TTS) for anything that might ship. |
| Mixing torch stacks in one venv | Import/runtime hell. | Separate venvs per engine. |
| Using macOS `say` as the brand voice | Sounds like a system prompt. | Timing / placeholder only. |
| Per-line VoxCPM2 calls for a continuous video | Tone, energy and loudness drift between lines. | One take of the whole script (`tts_voxcpm2.py`), then split at real pauses. |
| whisperX default `without_timestamps=True` | The last sentence is dropped on short clips (2/2 bench runs). | Always pass `asr_options={"without_timestamps": False}`; `align_whisperx.py` does. |
| Using Kokoro for a cloned brand voice | Kokoro has preset speakers only; it cannot copy an approved ref. | VoxCPM2 clone for the brand; Kokoro only for drafts or a fixed preset. |
| Shipping Piper without checking the engine license | The voice dataset is CC0/CC-BY, but the Piper engine is GPL-3.0-or-later. | Keep it out of shipped product, or run the voice through an Apache-2.0 runtime after legal review. |
| Same voice on every video of a series | The channel sounds monotone. | Vary the voice across videos/presets (alternate female/male and tone); one identity within a single video. |

## Voice-selection method

1. One identity (preset speaker **or** approved take → clone).
2. One proof sentence, same text on every candidate.
3. Rank: language → calm → clear → brand.
4. Only then render the full line set.

## Listen rejects

- Proof line and line 4 are not the same person
- Residual accent you did not choose
- Laugh, squeak, swallow, or double-spoken word
- Wrong language or code-switch mid-line
