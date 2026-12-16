# Manim (Community Edition) — primary motion engine

Manim CE: **composed** Python frames — title cards, kinetic text, counters, diagrams, end cards. Default for `--type=motion`, `promo`, `intro`.

Remotion was dropped on 04/12/2026: its license is free only for companies of up to 3 people, and it was the slowest engine in the bench (11 s per 10 s piece vs Manim 6.9 s). HTML-native pieces → [HyperFrames](hyperframes.md); Manim stays default for typography/diagrams/data.

## Install (no global tools)

Engine inside module, not global Python:

```bash
python3.12 -m venv tmp/video/<module>/.venv
tmp/video/<module>/.venv/bin/pip install manim==0.19.0 "pillow<12"
tmp/video/<module>/.venv/bin/manim --version
```

macOS: no `pycairo` wheel — native cairo+pango+working `pkg-config` required. No `pkg-config` → build `pkgconf` in module, its `bin/` first on `PATH`, `PKG_CONFIG_PATH` exposing `cairo.pc` without `Requires.private`. First install ~4 min; later, pip step only. No LaTeX: `Text()`/`MarkupText()`/shapes only (small install, no TeX dep on render host).

## Render a vertical piece

Copy `templates/motion/manim/scene.py` into the module, with the plan beside it:

```bash
cd tmp/video/<module>
MOTION_PLAN=plan.json .venv/bin/manim -v WARNING --format mp4 \
  --resolution 1080,1920 --frame_rate 30 --disable_caching \
  --media_dir media -o motion scene.py Motion
```

* `MOTION_PLAN`: scene's JSON (default `plan.json`). Output: `media/videos/scene/1920p30/motion.mp4`.
* `--disable_caching`: honest/reproducible time (cache only speeds reruns).

`scene.py` sets canvas in code (`config.pixel_width/height/frame_rate`, `frame_width = 9`) — vertical even without CLI `--resolution`.

## Vertical geometry

| Parameter | Value |
|---|---|
| Canvas | 1080 × 1920, 30 fps |
| Frame width | 9 Manim units → 120 px/unit |
| Helpers | `PX = 1 / 120` (one design pixel) |
| Safe margins | ≈ 90 px (0.75 unit) left/right, 120 px top/bottom |
| Background | `plan.brand` |

Manual coords, no flexbox: `move_to` centers, `next_to` stacks, `PX` checks edges.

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

`fontFile`: `.ttf`/`.otf` path; scene registers via `manimpango.register_font()` before text. Empty → installed family. Bundle OFL font beside module if render must match on another machine.

Redraw simple logos (`RoundedRectangle`/`Circle`/`Line`): Manim SVG loader ignores `<mask>` (masked SVG loses cut-outs). PNG via `ImageMobject` OK but not a `VMobject`: group with text in `Group`, never `VGroup` (`TypeError`); fade image with `FadeIn` (`Group.set_opacity` misses raster members).

## Timing the scene to the voice

1. Generate the voice with `/create-audio` (one identity, one take).
2. Measure each cue: `ffprobe -v error -show_entries format=duration -of csv=p=0 vo/<id>.wav`.
3. Plan `hold` = measured duration + 0.3–0.5 s breath; never shorter than voice.
4. Silent MP4, then mux — never stretch/speed picture to fit:

```bash
ffmpeg -nostdin -y -i media/videos/scene/1920p30/motion.mp4 -i vo/take.wav \
  -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -ar 48000 -shortest out.mp4
```

Delayed voice: `-af "adelay=300|300,apad=whole_dur=<seconds>"`, cut `-t`.

## The template

`templates/motion/manim/scene.py` renders three movements from the plan:

1. **Title** — one or two lines fade and scale in, hold.
2. **Kinetic text** — each `kinetic` item rises in, holds, fades out.
3. **End card** — title, optional logo and subtitle fade in, final hold.

Each movement reads its `hold` from the optional `duration` object
(`title`, `kinetic`, `endCard`), so a 3 s sample and a 20 s promo use the same
scene. The scene never renders audio; mux it afterwards.

## Measured speed and license

SKE-780, M2 Max, 10 s 1080×1920 30 fps: **6.86 s** warm uncached (43.7 fps), fastest of three. **MIT**, commercial OK. Slower install; fast deterministic render.

## Gotchas

* Pin Pillow <12 (Manim 0.19.0): Pillow 13 breaks `ImageMobject` (`ValueError: Invalid mode for data type` from `Image.fromarray`, raster-logo path); `pillow==11.3.0` renders.
* `Text()` is not LaTeX: no `$...$`; use `MarkupText` for inline styling.
* Counters need `ValueTracker` + `always_redraw`, not a per-frame rebuild.
* `config` is module-level state: set it before the first `Scene`.
* A missing font silently falls back, so compare a test frame before shipping.
* Do not speed up the piece to fit the music; adjust `hold` instead.
