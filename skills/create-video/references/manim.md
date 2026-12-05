# Manim (Community Edition) — primary motion engine

Manim CE renders **composed** frames from Python: title cards, kinetic text,
counters, diagrams and end cards. It is the default for `--type=motion`,
`promo` and `intro`.

Remotion was dropped on 04/12/2026: its license is free only for companies of up
to 3 people, and it was the slowest engine in the bench (11 s per 10 s piece vs
Manim 6.9 s).

For HTML-native pieces (paper-cutout/collage, illustrated explainers, kinetic
captions), use [HyperFrames](hyperframes.md) instead; Manim remains the default
for typography, diagrams and data.

## Install (no global tools)

Keep the engine inside the module, not in the global Python:

```bash
python3.12 -m venv tmp/video/<module>/.venv
tmp/video/<module>/.venv/bin/pip install manim==0.19.0 "pillow<12"
tmp/video/<module>/.venv/bin/manim --version
```

macOS has no `pycairo` wheel, so the native stack must be present: cairo, pango
and a working `pkg-config`. When the machine has no `pkg-config`, build
`pkgconf` inside the module and put its `bin/` first on `PATH`, with a
`PKG_CONFIG_PATH` that exposes a `cairo.pc` without `Requires.private`. Budget
about 4 minutes for the first install; later installs only take the pip step.

No LaTeX is used: `Text()`, `MarkupText()` and shapes only. That keeps the
install small and avoids a TeX dependency on the render host.

## Render a vertical piece

Copy `templates/motion/manim/scene.py` into the module, with the plan beside it:

```bash
cd tmp/video/<module>
MOTION_PLAN=plan.json .venv/bin/manim -v WARNING --format mp4 \
  --resolution 1080,1920 --frame_rate 30 --disable_caching \
  --media_dir media -o motion scene.py Motion
```

* `MOTION_PLAN` is the small JSON the scene reads (default `plan.json`).
* Output: `media/videos/scene/1920p30/motion.mp4`.
* `--disable_caching` gives the honest, reproducible time; the cache only makes
  reruns faster.

`templates/motion/manim/scene.py` sets the canvas in code (`config.pixel_width`,
`config.pixel_height`, `config.frame_rate`, `config.frame_width = 9`), so the
scene is vertical even when the CLI does not pass `--resolution`.

## Vertical geometry

| Parameter | Value |
|---|---|
| Canvas | 1080 × 1920, 30 fps |
| Frame width | 9 Manim units → 120 px/unit |
| Helpers | `PX = 1 / 120` (one design pixel) |
| Safe margins | ≈ 90 px (0.75 unit) left/right, 120 px top/bottom |
| Background | `plan.brand` |

Layout is manual coordinates: there is no flexbox. Center a block with
`move_to`, stack lines with `next_to`, and check the frame edges with `PX`.

## Brand palette and fonts

The scene takes every visual value from the plan:

```json
{
  "brand": "#111827",
  "ink": "#F9FAFB",
  "accent": "#2563EB",
  "muted": "#B9C0CC",
  "font": "sans-serif",
  "fontFile": "",
  "title": ["Say it in one line", "and one more"],
  "kinetic": ["First beat", "Second beat", "Third beat"],
  "endCard": { "title": "Start here", "subtitle": "app.example", "logo": "" },
  "duration": { "title": 2.5, "kinetic": 1.6, "endCard": 2.5 }
}
```

`fontFile` is a path to a `.ttf`/`.otf`; when set, the scene registers it with
`manimpango.register_font()` before creating text. Leave it empty to use an
installed family. Bundle an OFL font next to the module when the deliverable
must render the same on another machine.

Simple logos can be redrawn with `RoundedRectangle`/`Circle`/`Line`: Manim's
SVG loader ignores `<mask>`, so a masked SVG loses its cut-outs. A PNG logo is
also fine via `ImageMobject`, but it is not a `VMobject`: group it with the text
in a `Group`, never a `VGroup` (which raises `TypeError`), and fade the image in
with `FadeIn` because `Group.set_opacity` does not reach a raster member.

## Timing the scene to the voice

1. Generate the voice with `/create-audio` (one identity, one take).
2. Measure each cue: `ffprobe -v error -show_entries format=duration -of csv=p=0 vo/<id>.wav`.
3. Set `hold` per section in the plan to the measured duration plus a 0.3–0.5 s
   breath. A section never runs shorter than its voice.
4. Render the silent MP4, then mux the track — never stretch or speed the
   picture to fit:

```bash
ffmpeg -nostdin -y -i media/videos/scene/1920p30/motion.mp4 -i vo/take.wav \
  -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -ar 48000 -shortest out.mp4
```

If the voice must start later, delay it with
`-af "adelay=300|300,apad=whole_dur=<seconds>"` and cut with `-t`.

## The template

`templates/motion/manim/scene.py` renders three movements from the plan:

1. **Title** — one or two lines fade and scale in, hold.
2. **Kinetic text** — each `kinetic` item rises in, holds, fades out.
3. **End card** — title, optional logo and subtitle fade in, final hold.

Each movement reads its `hold` from the optional `duration` object
(`title`, `kinetic`, `endCard`), so a 3 s sample and a 20 s promo use the same
scene. The scene never renders audio; mux it afterwards.

## Measured speed and license

SKE-780 bench, Apple M2 Max, 10 s 1080×1920 30 fps piece: **6.86 s** warm
uncached (43.7 fps), the fastest of the three. License: **MIT**, commercial use
allowed. Manim was slower to install than the others; the render is fast and
deterministic.

## Gotchas

* Pin Pillow below 12 with Manim 0.19.0: Pillow 13 breaks `ImageMobject` with
  `ValueError: Invalid mode for data type` from `Image.fromarray` (the raster
  logo path), while the same venv renders it with `pillow==11.3.0`.
* `Text()` is not LaTeX: no `$...$`; use `MarkupText` for inline styling.
* Counters need `ValueTracker` + `always_redraw`, not a per-frame rebuild.
* `config` is module-level state: set it before the first `Scene`.
* A missing font silently falls back, so compare a test frame before shipping.
* Do not speed up the piece to fit the music; adjust `hold` instead.
