#!/usr/bin/env node
/**
 * Build the HyperFrames composition from plan.json.
 *
 *   node build.mjs
 *
 * Reads plan.json, writes index.html, and copies vendor/gsap.min.js from the
 * installed gsap package. No CDN and no network: every asset is local and
 * relative, so the render is offline and reproducible. GSAP is not committed
 * (see references/hyperframes.md): run npm install before the build.
 *
 * The composition is a paused GSAP timeline registered in
 * window.__timelines["main"]. HyperFrames seeks that timeline frame by frame,
 * so every tween is deterministic and seekable: no Date.now, no Math.random,
 * no requestAnimationFrame, and no independent CSS animation.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { basename, dirname, extname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = dirname(fileURLToPath(import.meta.url))
const PLAN_PATH = resolve(process.env.MOTION_PLAN ?? join(ROOT, "plan.json"))
const PLAN = JSON.parse(readFileSync(PLAN_PATH, "utf8"))
const PLAN_DIR = dirname(PLAN_PATH)

const W = 1080
const H = 1920
const FPS = 30

const BRAND = PLAN.brand ?? "#111827"
const INK = PLAN.ink ?? "#F9FAFB"
const ACCENT = PLAN.accent ?? "#2563EB"
const MUTED = PLAN.muted ?? "#B9C0CC"
const FONT_STACK = PLAN.font ?? "Inter, Helvetica, Arial, sans-serif"
const TITLE = (PLAN.title?.length ? PLAN.title : ["Your title"]).map(String)
const KINETIC = (PLAN.kinetic ?? []).map(String)
const END = PLAN.endCard ?? {}
const HOLD = PLAN.duration ?? {}

const TITLE_SIZE = number(PLAN.titleSize, 88)
const KINETIC_SIZE = number(PLAN.kineticSize, 60)
const END_TITLE_SIZE = number(PLAN.endTitleSize, 84)
const END_SUBTITLE_SIZE = number(PLAN.endSubtitleSize, 46)
const TITLE_HOLD = number(HOLD.title, 2.5)
const KINETIC_HOLD = number(HOLD.kinetic, 1.6)
const END_HOLD = number(HOLD.endCard, 2.5)

const TITLE_IN = 0.6
const TITLE_OUT = 0.4
const BEAT_IN = 0.35
const BEAT_OUT = 0.25
const END_IN = 0.5

function number(value, fallback) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function esc(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
}

function copyAsset(value, folder) {
  if (!value) return ""
  const source = resolve(PLAN_DIR, value)
  if (!existsSync(source)) throw new Error(`missing asset ${source}`)
  const destDir = join(ROOT, "assets", folder)
  mkdirSync(destDir, { recursive: true })
  const name = basename(source)
  copyFileSync(source, join(destDir, name))
  return `assets/${folder}/${name}`
}

// GSAP is installed from npm, never committed: the composition must stay
// offline, so every build copies the pinned package into vendor/ (git-ignored).
// The file is under the GSAP Standard License, which is not redistributed here.
const VENDOR = join(ROOT, "vendor", "gsap.min.js")
const installed = join(ROOT, "node_modules", "gsap", "dist", "gsap.min.js")
if (!existsSync(installed)) {
  throw new Error(
    "gsap is not installed; run npm install in this template (package.json pins gsap) before node build.mjs"
  )
}
mkdirSync(dirname(VENDOR), { recursive: true })
copyFileSync(installed, VENDOR)

const fontSrc = copyAsset(PLAN.fontFile, "fonts")
const fontExt = extname(fontSrc).toLowerCase()
const fontFormat =
  fontExt === ".ttf"
    ? "truetype"
    : fontExt === ".otf"
      ? "opentype"
      : fontExt === ".woff"
        ? "woff"
        : "woff2"
const fontFace = fontSrc
  ? `@font-face { font-family: "PlanFont"; src: url("${fontSrc}") format("${fontFormat}"); font-weight: 100 900; }`
  : ""
const fontFamily = `${fontSrc ? '"PlanFont", ' : ""}${FONT_STACK}`

const logo = copyAsset(END.logo, "brand")
const logoTag = logo
  ? `<img class="end-logo" src="${logo}" alt="">`
  : ""
const subtitleTag = END.subtitle
  ? `<div class="end-sub">${esc(END.subtitle)}</div>`
  : ""

// Timeline layout, in seconds. Each movement is serial and uses only
// transforms/opacity, which HyperFrames can seek deterministically.
let cursor = 0
const titleExit = TITLE_IN + TITLE_HOLD
cursor = titleExit + TITLE_OUT
const beats = KINETIC.map((text, index) => {
  const start = cursor
  cursor += BEAT_IN + KINETIC_HOLD + BEAT_OUT
  return { text, index, start }
})
const endStart = cursor
cursor += END_IN + END_HOLD
const duration = Number(cursor.toFixed(2))

const titleLines = TITLE.map((line) => `<div class="title-line">${esc(line)}</div>`).join("")
const beatBlocks = beats
  .map(
    (beat) => `
      <div class="beat" id="beat-${beat.index}">
        <div class="beat-text">${esc(beat.text)}</div>
        <div class="beat-rule"></div>
      </div>`
  )
  .join("")

const beatScript = beats
  .map(
    (beat) => `      gsap.set("#beat-${beat.index}", { opacity: 0, y: 40 });
      tl.to("#beat-${beat.index}", { opacity: 1, y: 0, duration: ${BEAT_IN}, ease: "power2.out" }, ${beat.start});
      tl.to("#beat-${beat.index}", { opacity: 0, y: -24, duration: ${BEAT_OUT}, ease: "power2.in" }, ${(
        beat.start +
        BEAT_IN +
        KINETIC_HOLD
      ).toFixed(2)});`
  )
  .join("\n")

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Motion</title>
    <style>
      ${fontFace}
      html,
      body {
        margin: 0;
        padding: 0;
        width: ${W}px;
        height: ${H}px;
        overflow: hidden;
        background: ${BRAND};
        font-family: ${fontFamily};
      }
      #stage {
        position: relative;
        width: ${W}px;
        height: ${H}px;
        overflow: hidden;
        background: ${BRAND};
      }
      .layer {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: 0 140px;
        box-sizing: border-box;
      }
      .title {
        color: ${INK};
        font-size: ${TITLE_SIZE}px;
        line-height: 1.08;
        font-weight: 800;
        letter-spacing: -0.03em;
      }
      .title-line {
        display: inline-block;
        will-change: transform;
      }
      .beat {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 0 140px;
        box-sizing: border-box;
        text-align: center;
        color: ${INK};
        font-size: ${KINETIC_SIZE}px;
        line-height: 1.15;
        font-weight: 700;
        letter-spacing: -0.02em;
        will-change: transform;
      }
      .beat-text {
        display: inline-block;
      }
      .beat-rule {
        width: 320px;
        height: 8px;
        margin: 34px auto 0;
        border-radius: 4px;
        background: ${ACCENT};
      }
      .end {
        color: ${INK};
      }
      .end-logo {
        width: 260px;
        max-height: 260px;
        object-fit: contain;
        margin-bottom: 40px;
      }
      .end-title {
        display: inline-block;
        font-size: ${END_TITLE_SIZE}px;
        line-height: 1.1;
        font-weight: 800;
        letter-spacing: -0.03em;
      }
      .end-sub {
        display: inline-block;
        margin-top: 28px;
        color: ${MUTED};
        font-size: ${END_SUBTITLE_SIZE}px;
        line-height: 1.25;
        font-weight: 500;
      }
    </style>
  </head>
  <body>
    <div
      id="stage"
      data-composition-id="main"
      data-width="${W}"
      data-height="${H}"
      data-fps="${FPS}"
      data-start="0"
      data-duration="${duration}"
    >
      <div class="layer title" id="title">${titleLines}</div>
      <div class="layer" id="kinetic">${beatBlocks}</div>
      <div class="layer end" id="end">${logoTag}<div class="end-title">${esc(
        END.title ?? "Start here"
      )}</div>${subtitleTag}</div>
    </div>

    <script src="vendor/gsap.min.js"></script>
    <script>
      const tl = gsap.timeline({ paused: true });
      gsap.set("#title", { scale: 0.98 });
      gsap.set(".title-line", { y: 30 });
      tl.to("#title", { scale: 1, duration: ${TITLE_IN}, ease: "power3.out" }, 0);
      tl.to(".title-line", { y: 0, duration: ${TITLE_IN}, stagger: 0.1, ease: "power3.out" }, 0);
      tl.to("#title", { opacity: 0, y: -24, duration: ${TITLE_OUT}, ease: "power2.in" }, ${titleExit});
${beatScript}
      gsap.set("#end", { opacity: 0, y: 40 });
      tl.to("#end", { opacity: 1, y: 0, duration: ${END_IN}, ease: "power3.out" }, ${endStart.toFixed(2)});
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`

writeFileSync(join(ROOT, "index.html"), html)
console.log(`ok index.html ${duration}s (${TITLE.length} title lines, ${beats.length} beats)`)
