#!/usr/bin/env python3
"""Vertical motion template for Manim Community Edition.

    MOTION_PLAN=plan.json manim -v WARNING --format mp4 \
        --resolution 1080,1920 --frame_rate 30 --disable_caching \
        --media_dir media -o motion scene.py Motion

The plan JSON holds every product value: colors, font, the title lines, the
kinetic beats, the end card and the hold (seconds) of each movement. The scene
renders picture only; mux the `/create-audio` track afterwards (see
`references/manim.md`).

No LaTeX: Text/MarkupText and shapes only.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import manimpango
from manim import *
from manim.utils.rate_functions import ease_out_cubic

PLAN_PATH = Path(os.environ.get("MOTION_PLAN", "plan.json"))
if not PLAN_PATH.exists():
    raise SystemExit(f"missing plan {PLAN_PATH}; set MOTION_PLAN to the plan JSON")
PLAN = json.loads(PLAN_PATH.read_text(encoding="utf-8"))

BRAND = PLAN.get("brand") or "#111827"
INK = PLAN.get("ink") or "#F9FAFB"
ACCENT = PLAN.get("accent") or "#2563EB"
MUTED = PLAN.get("muted") or "#B9C0CC"
FONT = PLAN.get("font") or "sans-serif"
FONT_FILE = PLAN.get("fontFile")

if FONT_FILE:
    font_path = Path(str(FONT_FILE)).expanduser()
    if not font_path.exists():
        raise SystemExit(f"missing fontFile {font_path}")
    manimpango.register_font(str(font_path))

TITLE = [str(line) for line in PLAN.get("title") or ["Your title"]]
KINETIC = [str(line) for line in PLAN.get("kinetic") or []]
END = PLAN.get("endCard") or {}
HOLD = PLAN.get("duration") or {}

TITLE_HOLD = float(HOLD.get("title", 2.5))
KINETIC_HOLD = float(HOLD.get("kinetic", 1.6))
END_HOLD = float(HOLD.get("endCard", 2.5))

TITLE_SIZE = float(PLAN.get("titleSize", 72))
KINETIC_SIZE = float(PLAN.get("kineticSize", 44))
END_TITLE_SIZE = float(PLAN.get("endTitleSize", 60))
END_SUB_SIZE = float(PLAN.get("endSubtitleSize", 32))

# 1080 px wide over 9 units = 120 px per unit. The canvas is vertical even when
# the CLI does not pass --resolution.
config.pixel_width = 1080
config.pixel_height = 1920
config.frame_rate = 30
config.frame_width = 9
config.background_color = BRAND

PX = 1 / 120
MAX_WIDTH = 7.6


def fit(mobject, max_width: float = MAX_WIDTH):
    """Shrink text that would run past the side margins."""
    if mobject.width > max_width:
        mobject.scale_to_fit_width(max_width)
    return mobject


class Motion(Scene):
    def construct(self) -> None:
        self.title_card()
        self.kinetic_text()
        self.end_card()

    def title_card(self) -> None:
        lines = VGroup(
            *[
                fit(Text(line, font=FONT, weight=BOLD, font_size=TITLE_SIZE, color=INK))
                for line in TITLE
            ]
        ).arrange(DOWN, buff=0.28)

        group = lines.move_to(ORIGIN).set_opacity(0).scale(0.9)
        self.add(group)
        self.play(
            group.animate.set_opacity(1).scale(1 / 0.9),
            run_time=0.6,
            rate_func=ease_out_cubic,
        )
        self.wait(TITLE_HOLD)
        self.play(FadeOut(group, shift=UP * 0.2), run_time=0.4)

    def kinetic_text(self) -> None:
        for item in KINETIC:
            text = fit(
                Text(item, font=FONT, weight=SEMIBOLD, font_size=KINETIC_SIZE, color=INK)
            )
            rule = Line(
                LEFT * 1.5,
                RIGHT * 1.5,
                color=ACCENT,
                stroke_width=6,
            ).next_to(text, DOWN, buff=0.35)
            group = VGroup(text, rule).move_to(ORIGIN).set_opacity(0).shift(DOWN * 0.4)
            self.add(group)
            self.play(
                group.animate.set_opacity(1).shift(UP * 0.4),
                run_time=0.35,
                rate_func=ease_out_cubic,
            )
            self.wait(KINETIC_HOLD)
            self.play(FadeOut(group, shift=UP * 0.2), run_time=0.25)

    def end_card(self) -> None:
        text_parts = [
            fit(
                Text(
                    str(END.get("title") or "Start here"),
                    font=FONT,
                    weight=BOLD,
                    font_size=END_TITLE_SIZE,
                    color=INK,
                )
            )
        ]
        subtitle = END.get("subtitle")
        if subtitle:
            text_parts.append(
                fit(
                    Text(
                        str(subtitle),
                        font=FONT,
                        weight=NORMAL,
                        font_size=END_SUB_SIZE,
                        color=MUTED,
                    )
                )
            )
        text_group = VGroup(*text_parts).arrange(DOWN, buff=0.35)

        # A PNG logo is an ImageMobject, not a VMobject: VGroup rejects it. A
        # mixed Group holds the image and the text, and the image fades in with
        # FadeIn because Group.set_opacity does not reach a raster member.
        image = None
        logo = END.get("logo")
        if logo:
            logo_path = Path(str(logo)).expanduser()
            if logo_path.exists():
                image = ImageMobject(str(logo_path))
                image.scale_to_fit_height(1.9)

        if image is None:
            group = text_group.move_to(ORIGIN).set_opacity(0).scale(0.9)
            self.add(group)
            self.play(
                group.animate.set_opacity(1).scale(1 / 0.9),
                run_time=0.5,
                rate_func=ease_out_cubic,
            )
        else:
            group = Group(image, text_group).arrange(DOWN, buff=0.35).move_to(ORIGIN)
            text_group.set_opacity(0).scale(0.9)
            self.add(group)
            self.play(
                FadeIn(image, scale=0.9),
                text_group.animate.set_opacity(1).scale(1 / 0.9),
                run_time=0.5,
                rate_func=ease_out_cubic,
            )
        self.wait(END_HOLD)
