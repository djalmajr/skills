/**
 * Smoke for create-video — no GPU, no product app, no secrets.
 *
 *   node skills/create-video/scripts/smoke.mjs
 *   PLAYWRIGHT_REQUIRE=/path/to/app/package.json node skills/create-video/scripts/smoke.mjs
 *
 * Always: package lint, syntax, assemble with synthetic media.
 * If Playwright resolves: also record a tiny fixture site.
 *
 * Env:
 *   MANIM_BIN=/path/to/manim   render the Manim sample (default: manim on PATH)
 *   SMOKE_MANIM_TIMEOUT_MS=N   kill a stuck Manim after N ms (default 300000)
 *   HYPERFRAMES_RENDER=1 + HYPERFRAMES_BIN=/path/to/hyperframes.mjs  render it
 *   SMOKE_ONLY=name[,name…]    run only these checks plus the cheap static
 *                              ones (package, chrome, privacy, syntax,
 *                              nostdin). A partial run for iterating: the
 *                              header says so, and it is not the gate. Run the
 *                              full smoke once before delivering.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process"
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import http from "node:http"

const __dirname = dirname(fileURLToPath(import.meta.url))
const SKILL = join(__dirname, "..")
const REPO = join(SKILL, "..", "..")
const failed = []
const passed = []

function ok(name) {
  passed.push(name)
  console.log(`ok  ${name}`)
}

function fail(name, err) {
  failed.push(name)
  console.error(`FAIL  ${name}`)
  console.error(`      ${err instanceof Error ? err.message : err}`)
}

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: "utf8", ...opts })
}

function spawnWait(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: "inherit", ...opts })
    child.on("error", reject)
    child.on("exit", (code) => {
      if (code === 0) resolve()
      else reject(new Error(`${cmd} ${args.join(" ")} exited ${code}`))
    })
  })
}

function ffmpeg(...args) {
  run("ffmpeg", ["-nostdin", "-y", "-hide_banner", "-loglevel", "error", ...args])
}

// Manim can print its traceback and then stay alive (threads waiting on a
// lock), so a plain execFileSync hangs the whole smoke. Run it as the leader of
// its own process group and kill that group when the deadline passes; Manim's
// own workers and ffmpeg helpers die with it. stdin is ignored: ffmpeg reads
// the terminal for keys, and that read raises SIGTTIN in a background group.
function runDeadline(cmd, args, { cwd, timeoutMs, label }) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: ["ignore", "inherit", "inherit"],
      detached: true,
    })
    let settled = false
    let timedOut = false
    let forceTimer
    const settle = (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(forceTimer)
      if (err) reject(err)
      else resolve()
    }
    // The leader owns the group: its exit (clean or not) does not reap the
    // descendants it left behind, so signal the group once on every terminal
    // path. ESRCH means the group is already gone.
    const killGroup = () => {
      if (!child.pid) return
      try {
        process.kill(-child.pid, "SIGKILL")
      } catch (err) {
        if (err?.code !== "ESRCH") settle(err)
      }
    }
    const timer = setTimeout(() => {
      timedOut = true
      killGroup()
      forceTimer = setTimeout(() => {
        child.unref()
        settle(new Error(`${label} timed out after ${timeoutMs} ms and ignored SIGKILL`))
      }, 10_000)
    }, timeoutMs)
    child.on("error", (err) => settle(err))
    child.on("exit", (code, signal) => {
      killGroup()
      if (timedOut) {
        settle(new Error(`${label} timed out after ${timeoutMs} ms`))
        return
      }
      if (code === 0) settle()
      else settle(new Error(`${label} exited ${code ?? signal}`))
    })
  })
}

function manimTimeoutMs() {
  const raw = process.env.SMOKE_MANIM_TIMEOUT_MS
  if (raw === undefined || raw === "") return 300_000
  const ms = Number(raw)
  if (!Number.isFinite(ms) || ms <= 0) {
    throw new Error(`SMOKE_MANIM_TIMEOUT_MS must be a positive number, got ${raw}`)
  }
  return ms
}

function probe(path, entries) {
  return run("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    entries,
    "-of",
    "default=noprint_wrappers=1",
    path,
  ]).trim()
}

// CHROME_BIN first, then the macOS app bundles, then the PATH names Linux
// runners install. The preset renderers use the same order.
function findChromeForSmoke() {
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
    "chrome",
  ].filter(Boolean)
  for (const candidate of candidates) {
    if (candidate.includes("/")) {
      if (existsSync(candidate)) return candidate
      continue
    }
    if (spawnSync(candidate, ["--version"], { encoding: "utf8", timeout: 30_000 }).status === 0) {
      return candidate
    }
  }
  throw new Error("Chrome/Chromium not found; set CHROME_BIN to rasterize cards and captions")
}

// ── 1. Package ──────────────────────────────────────────────────────────
function checkPackage() {
  const skillMd = readFileSync(join(SKILL, "SKILL.md"), "utf8")
  if (!skillMd.startsWith("---\n")) throw new Error("SKILL.md missing YAML frontmatter")
  const end = skillMd.indexOf("\n---", 4)
  if (end < 0) throw new Error("SKILL.md frontmatter not closed")
  const fm = skillMd.slice(4, end)
  if (!/^name:\s*create-video\s*$/m.test(fm)) {
    throw new Error("frontmatter name must be create-video")
  }
  if (!/description:/.test(fm) || !/\/create-video/.test(fm)) {
    throw new Error("description must include /create-video trigger")
  }
  ok("package: SKILL.md frontmatter")

  const dirName = SKILL.split("/").pop()
  if (dirName !== "create-video") throw new Error(`dir is ${dirName}`)
  ok("package: directory name")

  const manifest = JSON.parse(readFileSync(join(REPO, "skills.json"), "utf8"))
  const listed = manifest.skills?.[0]?.skills ?? []
  if (!listed.includes("create-video")) {
    throw new Error("skills.json does not list create-video")
  }
  ok("package: skills.json")

  if (!existsSync(join(REPO, "docs/skills/create-video.md"))) {
    throw new Error("missing docs/skills/create-video.md")
  }
  ok("package: human doc")

  const required = [
    "templates/record.mjs",
    "templates/assemble.mjs",
    "templates/beats.json",
    "templates/motion/manim/scene.py",
    "templates/motion/manim/plan.example.json",
    "templates/motion/hyperframes/build.mjs",
    "templates/motion/hyperframes/index.html",
    "templates/motion/hyperframes/package.json",
    "templates/motion/hyperframes/plan.json",
    "templates/motion/hyperframes/.gitignore",
    "templates/presets/narrated-demo-9x16/record.mjs",
    "templates/presets/narrated-demo-9x16/render.mjs",
    "templates/presets/narrated-demo-9x16/scenario.example.mjs",
    "templates/presets/narrated-demo-9x16/plan.example.json",
    "templates/presets/promo-teaser-9x16/render.mjs",
    "templates/presets/promo-teaser-9x16/plan.example.json",
    "templates/presets/screen-life-story-9x16/record-stage.mjs",
    "templates/presets/screen-life-story-9x16/render.mjs",
    "templates/presets/screen-life-story-9x16/plan.example.json",
    "templates/presets/screen-life-story-9x16/stage/index.html",
    "references/recording.md",
    "references/assembly.md",
    "references/gotchas.md",
    "references/manim.md",
    "references/hyperframes.md",
    "references/presets.md",
  ]
  for (const rel of required) {
    if (!existsSync(join(SKILL, rel))) throw new Error(`missing ${rel}`)
  }
  ok("package: templates + references")

  if (/remotion|revideo/i.test(skillMd)) {
    throw new Error("SKILL.md still routes to a dropped engine")
  }
  const hyperframes = readFileSync(join(SKILL, "references/hyperframes.md"), "utf8")
  if (!/Revideo and Remotion were dropped/.test(hyperframes)) {
    throw new Error("hyperframes.md does not explain why Revideo and Remotion were dropped")
  }
  for (const rel of [
    "references/manim.md",
    "references/gotchas.md",
    "references/presets.md",
  ]) {
    if (/revideo/i.test(readFileSync(join(SKILL, rel), "utf8"))) {
      throw new Error(`${rel} still mentions Revideo`)
    }
  }
  if (!/Remotion was dropped/.test(readFileSync(join(SKILL, "references/manim.md"), "utf8"))) {
    throw new Error("manim.md does not say why Remotion was dropped")
  }
  ok("package: dropped engines explained")
}

const PRESET = join(SKILL, "templates/presets/narrated-demo-9x16")
const TEASER = join(SKILL, "templates/presets/promo-teaser-9x16")
const SCREEN = join(SKILL, "templates/presets/screen-life-story-9x16")
const MOTION = join(SKILL, "templates/motion")

async function checkPreset() {
  const scenario = (await import(pathToFileURL(join(PRESET, "scenario.example.mjs")).href))
    .default
  for (const key of ["ui", "steps", "answerArrived", "applied", "prepare"]) {
    if (!scenario[key]) throw new Error(`scenario.example.mjs lacks ${key}`)
  }
  ok("preset: scenario interface")

  const plan = JSON.parse(readFileSync(join(PRESET, "plan.example.json"), "utf8"))
  if (!plan.clips || !plan.intro || !plan.outro) throw new Error("plan.example.json shape")
  ok("preset: plan.example.json")

  const record = readFileSync(join(PRESET, "record.mjs"), "utf8")
  const render = readFileSync(join(PRESET, "render.mjs"), "utf8")

  const recorderInvariants = [
    [/width:\s*405,\s*height:\s*720/, "viewport 405x720"],
    [/--force-device-scale-factor=2/, "device scale factor flag"],
    [/quality:\s*92/, "screencast quality 92"],
    [/maxWidth:\s*2000/, "screencast max 2000"],
    [/pressSequentially/, "pressSequentially typing"],
    [/Page\.startScreencast/, "CDP screencast"],
    [/firstFrameOffset/, "firstFrameOffset"],
    [/mark\("answered"\)/, "answered event"],
  ]
  for (const [re, label] of recorderInvariants) {
    if (!re.test(record)) throw new Error(`record.mjs lost ${label}`)
  }
  if (!/^await page\.goto\(cfg\.baseUrl/m.test(record)) {
    throw new Error("record.mjs must navigate to baseUrl even without prepare")
  }
  ok("preset: recorder invariants")

  const rendererInvariants = [
    [/const W = 1080/, "canvas 1080"],
    [/const APP_W = 900/, "app width 900"],
    [/const APP_X = 90/, "app x 90"],
    [/const CAP_Y = 1680/, "caption band y"],
    [/const CAP_H = 220/, "caption band height"],
    [/length > 58 \? 46 : 54/, "caption size rule"],
    [/'SF Pro Display'/, "single-quoted font family"],
    [/sidechaincompress=threshold=0\.02:ratio=4:attack=20:release=450/, "ducking"],
    [/loudnorm=I=-14:TP=-1\.5:LRA=11/, "loudness"],
    [/"-crf", "18"/, "CRF 18"],
    [/"192k"/, "AAC 192k"],
  ]
  for (const [re, label] of rendererInvariants) {
    if (!re.test(render)) throw new Error(`render.mjs lost ${label}`)
  }
  if (/-vsync/.test(render)) throw new Error("render.mjs uses -vsync")
  ok("preset: renderer invariants")
}

async function checkMotion() {
  const scene = readFileSync(join(MOTION, "manim/scene.py"), "utf8")
  const manimInvariants = [
    [/config\.pixel_width = 1080/, "vertical width"],
    [/config\.pixel_height = 1920/, "vertical height"],
    [/config\.frame_rate = 30/, "30 fps"],
    [/config\.frame_width = 9/, "9-unit frame"],
    [/MOTION_PLAN/, "plan env"],
    [/register_font/, "font registration"],
    [/Text\(/, "Text (no LaTeX)"],
    [/ImageMobject/, "optional logo"],
    [/TITLE_HOLD/, "title hold"],
    [/KINETIC_HOLD/, "kinetic hold"],
    [/END_HOLD/, "end-card hold"],
  ]
  for (const [re, label] of manimInvariants) {
    if (!re.test(scene)) throw new Error(`manim scene lost ${label}`)
  }
  if (/MathTex|(?<!import )\bTex\(/.test(scene)) {
    throw new Error("manim scene must not require LaTeX")
  }
  // A PNG logo is an ImageMobject, not a VMobject; VGroup would raise at render.
  if (/VGroup\([^)]*\bimage\b/.test(scene) || /VGroup\(\*parts\)/.test(scene)) {
    throw new Error("manim scene puts the raster logo in a VGroup")
  }
  if (!/Group\(\s*image\s*,\s*text_group\s*\)/.test(scene)) {
    throw new Error("manim scene must group the logo and text in a Group")
  }
  if (!/FadeIn\(\s*image\b/.test(scene)) {
    throw new Error("manim scene must fade the raster logo in with FadeIn")
  }

  const plan = JSON.parse(readFileSync(join(MOTION, "manim/plan.example.json"), "utf8"))
  for (const key of ["brand", "ink", "accent", "font", "title", "kinetic", "endCard"]) {
    if (plan[key] === undefined) throw new Error(`manim plan lacks ${key}`)
  }
  if (!Array.isArray(plan.title) || !plan.title.length) throw new Error("manim plan title")
  ok("motion: manim scene + plan")

  const HF = join(MOTION, "hyperframes")
  const hfPkg = JSON.parse(readFileSync(join(HF, "package.json"), "utf8"))
  if (hfPkg.dependencies?.hyperframes !== "0.10.15") {
    throw new Error("hyperframes package must pin 0.10.15")
  }
  if (hfPkg.dependencies?.gsap !== "3.15.1") {
    throw new Error("gsap package must pin 3.15.1")
  }
  const hfPlan = JSON.parse(readFileSync(join(HF, "plan.json"), "utf8"))
  for (const key of ["brand", "ink", "accent", "font", "title", "kinetic", "endCard"]) {
    if (hfPlan[key] === undefined) throw new Error(`hyperframes plan lacks ${key}`)
  }
  if (!Array.isArray(hfPlan.title) || !hfPlan.title.length) {
    throw new Error("hyperframes plan title")
  }

  const hfHtml = readFileSync(join(HF, "index.html"), "utf8")
  const hfInvariants = [
    [/data-composition-id="main"/, "composition id"],
    [/data-width="1080"/, "vertical width"],
    [/data-height="1920"/, "vertical height"],
    [/data-fps="30"/, "30 fps"],
    [/data-duration="[\d.]+"/, "duration"],
    [/gsap\.timeline\(\{ paused: true \}\)/, "paused timeline"],
    [/window\.__timelines\["main"\]/, "main timeline"],
    [/<script src="vendor\/gsap\.min\.js"><\/script>/, "local GSAP"],
  ]
  for (const [re, label] of hfInvariants) {
    if (!re.test(hfHtml)) throw new Error(`hyperframes composition lost ${label}`)
  }
  if (/https?:\/\//.test(hfHtml)) {
    throw new Error("hyperframes composition references a remote URL")
  }
  if (/@keyframes/.test(hfHtml)) {
    throw new Error("hyperframes composition has an independent CSS animation")
  }
  // Cheap well-formedness: every container opened is closed once. The real
  // parser runs in `npx hyperframes check`, which is part of the documented
  // gate; this keeps a broken template from passing the offline smoke.
  const tags = [
    ["<html", "</html>"],
    ["<body", "</body>"],
    ["<style", "</style>"],
    ["<script", "</script>"],
    ["<div", "</div>"],
  ]
  for (const [open, close] of tags) {
    const opens = hfHtml.split(open).length - 1
    const closes = hfHtml.split(close).length - 1
    if (opens === 0 || opens !== closes) {
      throw new Error(`hyperframes composition has unbalanced ${open}/${close}`)
    }
  }
  if (!/^vendor\/$/m.test(readFileSync(join(HF, ".gitignore"), "utf8"))) {
    throw new Error("hyperframes .gitignore must ignore vendor/")
  }
  // GSAP is not redistributed. A local `npm install && node build.mjs` creates
  // vendor/gsap.min.js (git-ignored), so check git: it may exist, but must not
  // stay tracked. A deletion pending in the worktree is the state before the
  // commit that removes it.
  const vendorRel = "skills/create-video/templates/motion/hyperframes/vendor/gsap.min.js"
  const tracked = spawnSync("git", ["-C", REPO, "ls-files", "--", vendorRel], {
    encoding: "utf8",
  })
  const pending = spawnSync("git", ["-C", REPO, "ls-files", "--deleted", "--", vendorRel], {
    encoding: "utf8",
  })
  if (tracked.status !== 0) {
    console.log("skip  motion: no git checkout to verify vendor/gsap.min.js is untracked")
  } else if (tracked.stdout.trim() && !(pending.status === 0 && pending.stdout.trim())) {
    throw new Error("vendor/gsap.min.js is still committed; delete it and build it from npm")
  }
  ok("motion: hyperframes composition + plan")

  // Rebuild from plan.json in a temp dir and prove the committed index.html is
  // in sync. The build copies GSAP from the installed package, so a stub under
  // node_modules/gsap/dist/ stands in for the pin (index.html never embeds it).
  const buildWork = mkdtempSync(join(tmpdir(), "create-video-hf-build-"))
  try {
    copyFileSync(join(HF, "build.mjs"), join(buildWork, "build.mjs"))
    copyFileSync(join(HF, "plan.json"), join(buildWork, "plan.json"))
    mkdirSync(join(buildWork, "node_modules/gsap/dist"), { recursive: true })
    writeFileSync(
      join(buildWork, "node_modules/gsap/dist/gsap.min.js"),
      "/* GSAP 3.15.1 stub for the offline build check */\n"
    )
    run("node", ["build.mjs"], { cwd: buildWork, stdio: "inherit" })
    if (!existsSync(join(buildWork, "vendor/gsap.min.js"))) {
      throw new Error("build.mjs did not copy gsap into vendor/")
    }
    const generated = readFileSync(join(buildWork, "index.html"), "utf8")
    if (generated !== hfHtml) {
      throw new Error("index.html is stale; run node build.mjs in the template")
    }
    ok("motion: hyperframes build matches plan")

    // No gsap installed: a clear failure, never a silent vendored fallback.
    rmSync(join(buildWork, "node_modules"), { recursive: true, force: true })
    rmSync(join(buildWork, "vendor"), { recursive: true, force: true })
    const missing = spawnSync("node", ["build.mjs"], { cwd: buildWork, encoding: "utf8" })
    if (missing.status === 0 || !/gsap is not installed/.test(missing.stderr ?? "")) {
      throw new Error(`build.mjs accepted a missing gsap: ${missing.stderr?.slice(-300)}`)
    }
    ok("motion: hyperframes build requires gsap from npm")
  } finally {
    rmSync(buildWork, { recursive: true, force: true })
  }

  const manim = process.env.MANIM_BIN ?? "manim"
  const version = spawnSync(manim, ["--version"], { encoding: "utf8", timeout: 30_000 })
  if (version.status !== 0) {
    console.log("skip  motion-render: Manim not on PATH (set MANIM_BIN to render the sample)")
  } else {
    const timeoutMs = manimTimeoutMs()
    const work = mkdtempSync(join(tmpdir(), "create-video-manim-"))
    try {
      copyFileSync(join(MOTION, "manim/scene.py"), join(work, "scene.py"))
      const short = JSON.parse(readFileSync(join(MOTION, "manim/plan.example.json"), "utf8"))
      short.kinetic = short.kinetic.slice(0, 1)
      short.duration = { title: 0.3, kinetic: 0.2, endCard: 0.3 }
      // A real PNG logo exercises the ImageMobject + Group end card.
      const logo = join(work, "logo.png")
      ffmpeg(
        "-f", "lavfi", "-i", "color=c=0x2563EB:s=120x120",
        "-frames:v", "1", logo
      )
      short.endCard = { ...(short.endCard ?? {}), logo }
      writeFileSync(join(work, "plan.json"), JSON.stringify(short))
      await runDeadline(
        manim,
        [
          "-v", "WARNING", "--format", "mp4", "--resolution", "1080,1920",
          "--frame_rate", "30", "--disable_caching", "--media_dir", join(work, "media"),
          "-o", "smoke", join(work, "scene.py"), "Motion",
        ],
        { cwd: work, timeoutMs, label: `Manim (timeout ${timeoutMs} ms)` }
      )
      const mp4 = join(work, "media/videos/scene/1920p30/smoke.mp4")
      const size = probe(mp4, "stream=width,height")
      if (!/width=1080/.test(size) || !/height=1920/.test(size)) {
        throw new Error(`unexpected Manim canvas: ${size.replace(/\n/g, " ")}`)
      }
      const seconds = Number.parseFloat(probe(mp4, "format=duration").replace(/^duration=/, ""))
      if (!(seconds >= 1.5 && seconds <= 8)) throw new Error(`Manim sample ${seconds}s`)
      ok(`motion: Manim rendered vertical sample (${seconds.toFixed(1)}s)`)
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  }

  // Optional HyperFrames render: set HYPERFRAMES_RENDER=1 and HYPERFRAMES_BIN
  // to the CLI's bin/hyperframes.mjs. It uses the machine's cached
  // chrome-headless-shell; skip rather than fail when the CLI is absent.
  if (process.env.HYPERFRAMES_RENDER !== "1") {
    console.log("skip  motion-render: HyperFrames (set HYPERFRAMES_RENDER=1 and HYPERFRAMES_BIN)")
    return
  }
  const hfBin = process.env.HYPERFRAMES_BIN
  if (!hfBin || !existsSync(hfBin)) {
    console.log("skip  motion-render: HYPERFRAMES_BIN not set or missing")
    return
  }
  const gsapInstalled = join(HF, "node_modules/gsap/dist/gsap.min.js")
  if (!existsSync(gsapInstalled)) {
    console.log("skip  motion-render: gsap is not installed in the template (npm install)")
    return
  }
  const [major, minor] = process.versions.node.split(".").map(Number)
  if (major < 22 || (major === 22 && minor < 19)) {
    console.log(`skip  motion-render: HyperFrames needs Node >= 22.19 (have ${process.versions.node})`)
    return
  }
  const hfWork = mkdtempSync(join(tmpdir(), "create-video-hyperframes-"))
  try {
    copyFileSync(join(HF, "build.mjs"), join(hfWork, "build.mjs"))
    copyFileSync(join(HF, "package.json"), join(hfWork, "package.json"))
    mkdirSync(join(hfWork, "node_modules/gsap/dist"), { recursive: true })
    copyFileSync(gsapInstalled, join(hfWork, "node_modules/gsap/dist/gsap.min.js"))
    const short = JSON.parse(JSON.stringify(hfPlan))
    short.kinetic = short.kinetic.slice(0, 1)
    short.duration = { title: 0.5, kinetic: 0.4, endCard: 0.5 }
    writeFileSync(join(hfWork, "plan.json"), JSON.stringify(short))
    run("node", ["build.mjs"], { cwd: hfWork, stdio: "inherit" })
    const out = join(hfWork, "out", "motion.mp4")
    const render = spawnSync(
      process.execPath,
      [hfBin, "render", hfWork, "-f", "30", "--format", "mp4", "-o", out],
      { cwd: hfWork, stdio: "inherit", timeout: 300_000 }
    )
    if (render.status !== 0) throw new Error(`hyperframes render exited ${render.status}`)
    if (!existsSync(out)) throw new Error(`missing ${out}`)
    const streams = probe(out, "stream=codec_type")
    if (!streams.includes("codec_type=video")) throw new Error("HyperFrames MP4 has no video")
    const seconds = Number.parseFloat(probe(out, "format=duration").replace(/^duration=/, ""))
    if (!(seconds >= 2 && seconds <= 8)) throw new Error(`HyperFrames sample ${seconds}s`)
    const size = probe(out, "stream=width,height")
    if (!/width=1080/.test(size) || !/height=1920/.test(size)) {
      throw new Error(`unexpected HyperFrames canvas: ${size.replace(/\n/g, " ")}`)
    }
    ok(`motion: HyperFrames rendered vertical sample (${seconds.toFixed(1)}s)`)
  } finally {
    rmSync(hfWork, { recursive: true, force: true })
  }
}

function collectCodeFiles(dir, prefix = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      return entry.name === "node_modules" ? [] : collectCodeFiles(join(dir, entry.name), rel)
    }
    return /\.(mjs|js|ts)$/.test(entry.name) ? [{ rel, path: join(dir, entry.name) }] : []
  })
}

// Branded Chrome leaves X/com.google.Chrome.code_sign_clone on a kill unless
// every automated launch passes --disable-features=MacAppCodeSignClone.
function checkChromeLaunches() {
  const expected = [
    "templates/record.mjs",
    "templates/presets/narrated-demo-9x16/record.mjs",
    "templates/presets/narrated-demo-9x16/render.mjs",
    "templates/presets/promo-teaser-9x16/render.mjs",
    "templates/presets/screen-life-story-9x16/record-stage.mjs",
    "templates/presets/screen-life-story-9x16/render.mjs",
  ]
  const launches = []
  for (const { rel, path } of collectCodeFiles(SKILL)) {
    const text = readFileSync(path, "utf8")
    const playwright = /chromium\.launch\s*\(/.test(text)
    const spawned = /spawn(?:Sync)?\s*\(\s*CHROME\b/.test(text)
    if (!playwright && !spawned) continue
    launches.push(rel)
    if (!/MacAppCodeSignClone/.test(text)) {
      throw new Error(`${rel} launches Chrome without --disable-features=MacAppCodeSignClone`)
    }
  }
  for (const rel of expected) {
    if (!launches.includes(rel)) throw new Error(`Chrome launch scan missed ${rel}`)
  }
  const presetRecord = readFileSync(
    join(SKILL, "templates/presets/narrated-demo-9x16/record.mjs"),
    "utf8"
  )
  if (!/args:\s*mergeChromeArgs\(cfg\.launchArgs\)/.test(presetRecord)) {
    throw new Error("narrated record.mjs does not merge the flag into cfg.launchArgs")
  }
  if (!/--disable-features=\$\{names\.join\(","\)\}/.test(presetRecord)) {
    throw new Error("narrated record.mjs lost the comma merge for --disable-features")
  }
  ok(`chrome: ${launches.length} launchers carry MacAppCodeSignClone`)
}

function checkPrivacy() {
  // A locally built vendor/gsap.min.js carries its upstream license email; it
  // is not a project secret and is git-ignored, but a dev may have built it.
  const skip = new Set([
    "scripts/smoke.mjs",
    "templates/motion/hyperframes/vendor/gsap.min.js",
  ])
  const hits = []
  const re =
    /\/Users\/|\/home\/|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|Aurora@|marina\.duarte|studio-aurora/i

  function walk(dir, prefix = "") {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${name.name}` : name.name
      if (name.isDirectory()) {
        if (name.name === "node_modules" || name.name === "__pycache__") continue
        walk(join(dir, name.name), rel)
        continue
      }
      if (
        skip.has(rel) ||
        name.name.endsWith(".mp4") ||
        name.name.endsWith(".webm") ||
        name.name.endsWith(".pyc")
      ) {
        continue
      }
      const text = readFileSync(join(dir, name.name), "utf8")
      if (re.test(text)) hits.push(rel)
    }
  }
  walk(SKILL)
  const doc = join(REPO, "docs/skills/create-video.md")
  if (existsSync(doc) && re.test(readFileSync(doc, "utf8"))) {
    hits.push("docs/skills/create-video.md")
  }
  if (hits.length) throw new Error(`possible secrets/absolute paths in: ${hits.join(", ")}`)
  ok("privacy: no home paths or credentials")
}

function checkSyntax() {
  run("node", ["--check", join(SKILL, "templates/record.mjs")])
  run("node", ["--check", join(SKILL, "templates/assemble.mjs")])
  run("node", ["--check", join(SKILL, "scripts/smoke.mjs")])
  run("node", ["--check", join(PRESET, "record.mjs")])
  run("node", ["--check", join(PRESET, "render.mjs")])
  run("node", ["--check", join(PRESET, "scenario.example.mjs")])
  run("node", ["--check", join(TEASER, "render.mjs")])
  run("node", ["--check", join(SCREEN, "render.mjs")])
  run("node", ["--check", join(SCREEN, "record-stage.mjs")])
  run("node", ["--check", join(MOTION, "hyperframes/build.mjs")])
  ok("syntax: node templates + presets")

  JSON.parse(readFileSync(join(SKILL, "templates/beats.json"), "utf8"))
  JSON.parse(readFileSync(join(PRESET, "plan.example.json"), "utf8"))
  JSON.parse(readFileSync(join(TEASER, "plan.example.json"), "utf8"))
  JSON.parse(readFileSync(join(SCREEN, "plan.example.json"), "utf8"))
  JSON.parse(readFileSync(join(MOTION, "manim/plan.example.json"), "utf8"))
  JSON.parse(readFileSync(join(MOTION, "hyperframes/plan.json"), "utf8"))
  JSON.parse(readFileSync(join(MOTION, "hyperframes/package.json"), "utf8"))
  ok("syntax: beats.json + plan JSON")

  const cache = mkdtempSync(join(tmpdir(), "create-video-pyc-"))
  try {
    run("python3", ["-m", "py_compile", join(MOTION, "manim/scene.py")], {
      env: { ...process.env, PYTHONPYCACHEPREFIX: cache },
    })
  } finally {
    rmSync(cache, { recursive: true, force: true })
  }
  ok("syntax: manim scene.py")

  const assemble = readFileSync(join(SKILL, "templates/assemble.mjs"), "utf8")
  if (/setpts\s*=\s*0?\.\d+|setpts=PTS\//.test(assemble)) {
    throw new Error("assemble.mjs looks like it speeds up video")
  }
  ok("invariant: assemble never speeds up video")
}

// ffmpeg reads the terminal for interactive keys unless told not to; in a
// background process group that read raises SIGTTIN and the pipeline freezes
// in state T. Every ffmpeg call the skills ship must pass -nostdin. The audit
// fails closed: a call is safe only when its argument list is a literal array
// carrying -nostdin, or when it calls a helper whose own body invokes ffmpeg
// that way. An argument array built elsewhere, or any unrecognized form, is a
// violation. This block is duplicated in the create-audio and create-video
// smokes; keep both copies identical.
function tokenizeSource(text) {
  const tokens = []
  const n = text.length
  let i = 0
  const regexKeywords = new Set([
    "return", "typeof", "case", "in", "of", "throw", "else", "do", "void",
    "yield", "await", "delete", "new", "instanceof",
  ])
  const blankLine = () => {
    while (i < n && text[i] !== "\n") i++
  }
  const last = () => tokens[tokens.length - 1] ?? null
  const regexAllowed = () => {
    const prev = last()
    if (!prev) return true
    if (prev.type === "ident") return regexKeywords.has(prev.value)
    return prev.type === "punct" && !")]}".includes(prev.value)
  }
  while (i < n) {
    const c = text[i]
    if (c === " " || c === "\t" || c === "\r" || c === "\n") {
      i++
      continue
    }
    if (c === "/" && text[i + 1] === "/") {
      i += 2
      blankLine()
      continue
    }
    if (c === "/" && text[i + 1] === "*") {
      i += 2
      while (i < n && !(text[i] === "*" && text[i + 1] === "/")) i++
      i = Math.min(n, i + 2)
      continue
    }
    // Python line comment (also a shebang); a # inside a string or template
    // was consumed above and never reaches this branch.
    if (c === "#") {
      blankLine()
      continue
    }
    if (c === '"' || c === "'") {
      const triple = text.startsWith(c.repeat(3), i)
      const quote = triple ? c.repeat(3) : c
      const start = i
      i += quote.length
      let value = ""
      while (i < n) {
        if (text[i] === "\\") {
          value += text.slice(i, i + 2)
          i += 2
          continue
        }
        if (text.startsWith(quote, i)) {
          i += quote.length
          break
        }
        if (!triple && text[i] === "\n") break
        value += text[i]
        i++
      }
      tokens.push({ type: "string", value, start })
      continue
    }
    if (c === "`") {
      const start = i
      i++
      let value = ""
      while (i < n) {
        if (text[i] === "\\") {
          value += text[i + 1] ?? ""
          i += 2
          continue
        }
        if (text[i] === "`") {
          i++
          break
        }
        value += text[i]
        i++
      }
      tokens.push({ type: "template", value, start })
      continue
    }
    if (c === "/" && regexAllowed()) {
      const start = i
      i++
      let inClass = false
      while (i < n) {
        if (text[i] === "\\") {
          i += 2
          continue
        }
        if (text[i] === "[") inClass = true
        else if (text[i] === "]") inClass = false
        else if (text[i] === "/" && !inClass) {
          i++
          break
        } else if (text[i] === "\n") break
        i++
      }
      while (i < n && /[a-z]/i.test(text[i])) i++
      tokens.push({ type: "regex", value: "", start })
      continue
    }
    if (/[A-Za-z_$]/.test(c)) {
      const start = i
      while (i < n && /[A-Za-z0-9_$]/.test(text[i])) i++
      tokens.push({ type: "ident", value: text.slice(start, i), start })
      continue
    }
    if (/[0-9]/.test(c)) {
      const start = i
      while (i < n && /[0-9A-Za-z_.]/.test(text[i])) i++
      tokens.push({ type: "number", value: text.slice(start, i), start })
      continue
    }
    tokens.push({ type: "punct", value: c, start: i })
    i++
  }
  return tokens
}

function ffmpegViolations(text) {
  const tokens = tokenizeSource(text)
  const lineOf = (start) => text.slice(0, start).split("\n").length
  const violations = []
  const definitions = new Map()
  const arrayEnd = (open) => {
    let depth = 0
    for (let i = open; i < tokens.length; i++) {
      if (tokens[i].value === "[") depth++
      else if (tokens[i].value === "]") {
        depth--
        if (depth === 0) return i
      }
    }
    return -1
  }
  const literalArrayHasFlag = (open) => {
    const close = arrayEnd(open)
    if (close < 0) return false
    let depth = 0
    for (let i = open + 1; i < close; i++) {
      if (tokens[i].value === "[") depth++
      else if (tokens[i].value === "]") depth--
      else if (depth === 0 && tokens[i].type === "string" && tokens[i].value === "-nostdin") return true
    }
    return false
  }
  const enclosingOpener = (index) => {
    let depth = 0
    for (let i = index - 1; i >= 0; i--) {
      const v = tokens[i].value
      if (v === ")" || v === "]" || v === "}") depth++
      else if (v === "(" || v === "[" || v === "{") {
        if (depth === 0) return i
        depth--
      }
    }
    return -1
  }
  const bodyInvocation = (open, close) => {
    for (let i = open + 1; i < close; i++) {
      const t = tokens[i]
      if ((t.type === "string" || t.type === "template") && t.value === "ffmpeg") {
        const opener = enclosingOpener(i)
        if (opener > open && tokens[opener].value === "(" && tokens[opener + 1] === t) {
          if (tokens[i + 1]?.value === "," && tokens[i + 2]?.value === "[" && literalArrayHasFlag(i + 2)) {
            return true
          }
        }
      } else if (t.type === "ident" && t.value === "ffmpeg" && tokens[i - 1]?.value === "[") {
        if (literalArrayHasFlag(i - 1)) return true
      }
    }
    return false
  }
  for (let i = 0; i + 1 < tokens.length; i++) {
    if (tokens[i].type !== "ident" || tokens[i].value !== "function") continue
    if (tokens[i + 1]?.type !== "ident") continue
    let closeParen = i + 2
    if (tokens[closeParen]?.value !== "(") continue
    let parens = 0
    for (; closeParen < tokens.length; closeParen++) {
      if (tokens[closeParen].value === "(") parens++
      else if (tokens[closeParen].value === ")") {
        parens--
        if (parens === 0) break
      }
    }
    const bodyOpen = closeParen + 1
    if (tokens[bodyOpen]?.value !== "{") continue
    let braces = 0
    let bodyClose = -1
    for (let k = bodyOpen; k < tokens.length; k++) {
      if (tokens[k].value === "{") braces++
      else if (tokens[k].value === "}") {
        braces--
        if (braces === 0) {
          bodyClose = k
          break
        }
      }
    }
    if (bodyClose > 0) definitions.set(tokens[i + 1].value, { open: bodyOpen, close: bodyClose })
  }
  const commandAt = (i) => {
    if (tokens[i + 1]?.value !== ",") {
      violations.push({ line: lineOf(tokens[i].start), reason: "no argument list" })
      return
    }
    if (tokens[i + 2]?.value !== "[") {
      violations.push({ line: lineOf(tokens[i].start), reason: "argument list is not a literal array" })
      return
    }
    if (!literalArrayHasFlag(i + 2)) {
      violations.push({ line: lineOf(tokens[i].start), reason: "literal argument array without -nostdin" })
    }
  }
  // A lookup such as `map.get("ffmpeg")` names the value, not the program.
  const nonExecutors = new Set([
    "get", "has", "set", "delete", "includes", "indexOf", "add", "push",
    "test", "match", "replace", "parse", "stringify",
  ])
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if ((t.type === "string" || t.type === "template") && t.value === "ffmpeg") {
      const opener = enclosingOpener(i)
      if (opener >= 0 && tokens[opener].value === "(" && tokens[opener + 1] === t) {
        const callee = tokens[opener - 1]
        if (!(callee?.type === "ident" && nonExecutors.has(callee.value))) commandAt(i)
      } else if (opener >= 0 && tokens[opener].value === "[" && tokens[opener + 1] === t) {
        if (!literalArrayHasFlag(opener)) {
          violations.push({ line: lineOf(t.start), reason: "literal array without -nostdin" })
        }
      }
      continue
    }
    if (t.type !== "ident" || t.value !== "ffmpeg") continue
    const prev = tokens[i - 1]
    const next = tokens[i + 1]
    if (prev?.value === "function") continue
    if (next?.value === "(") {
      const def = definitions.get("ffmpeg")
      if (prev?.value === "." || !def || !bodyInvocation(def.open, def.close)) {
        violations.push({ line: lineOf(t.start), reason: "call to ffmpeg helper without -nostdin" })
      }
      continue
    }
    if (prev?.value === "[" && !literalArrayHasFlag(i - 1)) {
      violations.push({ line: lineOf(t.start), reason: "literal array without -nostdin" })
    }
  }
  return violations
}

function checkNostdinFixtures() {
  const cases = [
    { name: "direct literal with flag", source: 'run("ffmpeg", ["-nostdin", "-y"])\n', expect: [] },
    { name: "direct literal without flag", source: 'run("ffmpeg", ["-y"])\n', expect: [1] },
    {
      name: "helper call",
      source: 'function ffmpeg(...args) {\n  run("ffmpeg", ["-nostdin", ...args])\n}\nffmpeg("-y")\n',
      expect: [],
    },
    {
      name: "helper without flag",
      source: 'function ffmpeg(...args) {\n  run("ffmpeg", args)\n}\nffmpeg("-y")\n',
      expect: [2, 4],
    },
    {
      name: "spread literal with flag",
      source: 'const args = ["-y"]\nrun("ffmpeg", ["-nostdin", ...args])\n',
      expect: [],
    },
    { name: "separately built args", source: 'const args = ["-y"]\nrun("ffmpeg", args)\n', expect: [2] },
    { name: "python literal with flag", source: 'subprocess.run(["ffmpeg", "-nostdin", "-y"])\n', expect: [] },
    { name: "python literal without flag", source: 'subprocess.run([ffmpeg, "-y"])\n', expect: [1] },
    { name: "template literal with flag", source: 'run(`ffmpeg`, ["-nostdin", "-y"])\n', expect: [] },
    { name: "template literal with built args", source: 'run(`ffmpeg`, args)\n', expect: [1] },
  ]
  for (const item of cases) {
    const got = ffmpegViolations(item.source).map((v) => v.line)
    if (got.join(",") !== item.expect.join(",")) {
      throw new Error(
        `nostdin fixture "${item.name}": expected lines [${item.expect.join(", ")}], got [${got.join(", ")}]`
      )
    }
  }
}

function checkFfmpegNostdin() {
  checkNostdinFixtures()
  const roots = [
    join(REPO, "skills/create-video"),
    join(REPO, "skills/create-audio"),
  ]
  const missing = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && entry.name !== "__pycache__") walk(path)
        continue
      }
      if (!/\.(mjs|js|py)$/.test(entry.name)) continue
      const text = readFileSync(path, "utf8")
      for (const violation of ffmpegViolations(text)) {
        missing.push(`${path.slice(REPO.length + 1)}:${violation.line} (${violation.reason})`)
      }
    }
  }
  for (const root of roots) {
    if (existsSync(root)) walk(root)
  }
  if (missing.length) throw new Error(`ffmpeg call without -nostdin: ${missing.join(", ")}`)
  ok("invariant: every skill ffmpeg call uses -nostdin")
}

// ── 2. Synthetic assemble ───────────────────────────────────────────────
function writeBeats(work) {
  copyFileSync(join(SKILL, "templates/assemble.mjs"), join(work, "assemble.mjs"))
  copyFileSync(join(SKILL, "templates/record.mjs"), join(work, "record.mjs"))
  copyFileSync(join(SKILL, "templates/beats.json"), join(work, "beats.json"))
}

// Fixture tones, deliberately far apart: the fake voice is a 1000 Hz sine and
// the fake bed a 200 Hz sine. The voice-tail check measures the mix through a
// narrow band-pass at VOICE_HZ, so a bed (or any signal outside the voice band)
// cannot satisfy it when the voice itself was cut.
const VOICE_HZ = 1000
const BED_HZ = 200
const VOICE_BAND = `bandpass=f=${VOICE_HZ}:width_type=q:w=8`

function writeFakeVo(work) {
  const vo = join(work, "default-vo")
  mkdirSync(vo, { recursive: true })
  const beats = JSON.parse(readFileSync(join(work, "beats.json"), "utf8")).beats
  for (const beat of beats) {
    ffmpeg(
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=${VOICE_HZ}:sample_rate=48000:duration=2`,
      "-ac",
      "1",
      join(vo, beat.wav)
    )
  }
}

function writeFakePicture(work, seconds) {
  const clips = join(work, "demo-record", "clips")
  mkdirSync(clips, { recursive: true })
  ffmpeg(
    "-f",
    "lavfi",
    "-i",
    `color=c=0x1e293b:s=1440x900:d=${seconds}:r=30`,
    "-c:v",
    "libvpx",
    "-b:v",
    "800k",
    join(clips, "continuous.webm")
  )
}

function writeFakeBgm(work) {
  const bgm = join(work, "bgm")
  mkdirSync(bgm, { recursive: true })
  ffmpeg(
    "-f",
    "lavfi",
    "-i",
    `sine=frequency=${BED_HZ}:sample_rate=48000:duration=20`,
    "-ac",
    "2",
    join(bgm, "soft-ambient-pad.wav")
  )
}

const FRAME_SEC = 1 / 30
// The fixtures' final VO cue (outro for narrated-demo, CTA for the teaser) is
// 1.2 s long and starts this many seconds before the end of the mix; see the
// renderers' outro/CTA placement.
const NARRATED_LAST_CUE_FROM_END = 2.25
const TEASER_LAST_CUE_FROM_END = 2.2
// The fixture voice at -14 LUFS sits around -17 dB in its own band; a 200 Hz
// bed, more than two octaves below and attenuated by the Q=8 band-pass, lands
// around -48 dB, and digital silence reports -91 dB. The gap leaves room for
// the bed, AAC and filter ringing.
const VOICE_MIN_MEAN_DB = -35
const SILENCE_MAX_MEAN_DB = -60

// Per-stream durations: the container can match while the audio stream is
// shorter, which is exactly how a truncated voice passed CI before.
function streamDurations(path) {
  const out = run("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "stream=codec_type,duration",
    "-of",
    "json",
    path,
  ])
  let streams
  try {
    streams = JSON.parse(out).streams ?? []
  } catch {
    throw new Error(`ffprobe did not return JSON for ${path}`)
  }
  const video = streams.find((s) => s.codec_type === "video")
  const audio = streams.find((s) => s.codec_type === "audio")
  if (!video) throw new Error(`no video stream in ${path}`)
  if (!audio) throw new Error(`no audio stream in ${path}`)
  const seconds = { video: Number(video.duration), audio: Number(audio.duration) }
  if (!Number.isFinite(seconds.video) || !Number.isFinite(seconds.audio)) {
    throw new Error(
      `no per-stream duration in ${path} (video=${video.duration}, audio=${audio.duration})`
    )
  }
  return seconds
}

// Mean RMS of one window, in dB (volumedetect), after `filter`. The voice
// checks pass VOICE_BAND so the mix is measured only where the fixture voice
// lives. -nostdin keeps a background run from blocking on a terminal read.
function meanVolumeDb(path, startSec, windowSec, filter) {
  const res = spawnSync(
    "ffmpeg",
    [
      "-nostdin",
      "-hide_banner",
      "-v",
      "info",
      "-ss",
      startSec.toFixed(3),
      "-t",
      windowSec.toFixed(3),
      "-i",
      path,
      "-map",
      "0:a:0",
      "-af",
      `${filter},volumedetect`,
      "-f",
      "null",
      "-",
    ],
    { encoding: "utf8" }
  )
  if (res.status !== 0) {
    const tail = (res.stderr ?? "").trim().split("\n").slice(-2).join(" ")
    throw new Error(
      `volumedetect failed at ${startSec.toFixed(2)}s in ${path} (exit ${res.status}): ${tail}`
    )
  }
  const match = /mean_volume:\s*(-?\d+(?:\.\d+)?) dB/.exec(res.stderr ?? "")
  if (!match) {
    const tail = (res.stderr ?? "").trim().split("\n").slice(-2).join(" ")
    throw new Error(`volumedetect measured no audio at ${startSec.toFixed(2)}s in ${path}: ${tail}`)
  }
  return Number.parseFloat(match[1])
}

// The voice tail: the last VO cue must still carry its own signal — a cut
// voice padded with silence would leave the voice band empty, and a music bed
// cannot fill it because the measurement is band-passed at VOICE_HZ. In the
// no-bed variant the pad after that cue must be band-passed silence too (not a
// looped bed or stale audio).
function assertVoiceTail(path, { label, videoSec, lastCueFromEnd, silentAfterLastCue }) {
  const cueStart = videoSec - lastCueFromEnd
  const voiceStart = cueStart + 0.2
  const voiceDb = meanVolumeDb(path, voiceStart, 0.5, VOICE_BAND)
  if (!(voiceDb > VOICE_MIN_MEAN_DB)) {
    throw new Error(
      `${label}: last voice cue is silent in the ${VOICE_HZ} Hz band (${voiceDb.toFixed(1)} dB at ${voiceStart.toFixed(2)}s, need > ${VOICE_MIN_MEAN_DB} dB); the voice was cut early`
    )
  }
  if (!silentAfterLastCue) return { voiceDb, padDb: null }
  const padStart = videoSec - 0.75
  const padDb = meanVolumeDb(path, padStart, 0.5, VOICE_BAND)
  if (!(padDb < SILENCE_MAX_MEAN_DB)) {
    throw new Error(
      `${label}: pad after the last voice cue is not silent in the ${VOICE_HZ} Hz band (${padDb.toFixed(1)} dB at ${padStart.toFixed(2)}s, need < ${SILENCE_MAX_MEAN_DB} dB)`
    )
  }
  return { voiceDb, padDb }
}

function assertMp4(
  path,
  { minSec, maxSec, label, lastCueFromEnd, silentAfterLastCue = false }
) {
  if (!existsSync(path)) throw new Error(`missing ${path}`)
  const duration = Number.parseFloat(
    probe(path, "format=duration").replace(/^duration=/, "")
  )
  const streams = streamDurations(path)
  const name = label ? `${label} (${path})` : path
  const delta = Math.abs(streams.audio - streams.video)
  if (delta > FRAME_SEC) {
    throw new Error(
      `${name}: audio stream ${streams.audio.toFixed(3)}s != video stream ${streams.video.toFixed(3)}s (Δ ${delta.toFixed(3)}s > 1 frame 1/30 s); the voice track was cut short`
    )
  }
  if (!(duration >= minSec && duration <= maxSec)) {
    throw new Error(`${name}: duration ${duration.toFixed(2)}s outside ${minSec}–${maxSec}`)
  }
  if (lastCueFromEnd !== undefined) {
    assertVoiceTail(path, {
      label: name,
      videoSec: streams.video,
      lastCueFromEnd,
      silentAfterLastCue,
    })
  }
  return duration
}

function checkAssemble() {
  const work = mkdtempSync(join(tmpdir(), "create-video-"))
  try {
    writeBeats(work)
    writeFakeVo(work)
    // Picture shorter than VO → must freeze, not speed up.
    writeFakePicture(work, 4)
    writeFakeBgm(work)
    run("node", ["assemble.mjs"], { cwd: work, stdio: "inherit" })
    const dur = assertMp4(join(work, "screencast.mp4"), { minSec: 8, maxSec: 16 })
    ok(`assemble+BGM: screencast.mp4 (${dur.toFixed(2)}s)`)

    run("node", ["assemble.mjs"], {
      cwd: work,
      stdio: "inherit",
      env: { ...process.env, NO_BGM: "1", OUT_SUFFIX: "-nobgm" },
    })
    assertMp4(join(work, "screencast-nobgm.mp4"), { minSec: 8, maxSec: 16 })
    ok("assemble: NO_BGM suffix")
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

// ── 3. Preset render (synthetic frames + sine voice + sine bed) ──────────
function writePresetFixture(work) {
  const raw = join(work, "raw")
  const frames = join(raw, "01-demo-frames")
  mkdirSync(frames, { recursive: true })
  for (let i = 0; i < 4; i++) {
    ffmpeg(
      "-f",
      "lavfi",
      "-i",
      "color=c=0x1e293b:s=810x1440",
      "-frames:v",
      "1",
      join(frames, `0000${i}.png`)
    )
  }
  const concat = ["ffconcat version 1.0"]
  for (let i = 0; i < 4; i++) {
    concat.push(`file '01-demo-frames/0000${i}.png'`, "duration 0.4000")
  }
  concat.push("file '01-demo-frames/00003.png'")
  writeFileSync(join(raw, "01-demo.ffconcat"), concat.join("\n") + "\n")
  writeFileSync(
    join(raw, "01-demo.json"),
    JSON.stringify({
      id: "01-demo",
      events: [
        { name: "start", t: 0 },
        { name: "type", t: 0.5 },
        { name: "sent", t: 0.8 },
        { name: "answered", t: 1.6 },
        { name: "type", t: 2.2 },
        { name: "sent", t: 2.4 },
        { name: "answered", t: 3.0 },
        { name: "end", t: 4 },
      ],
      transcript: "",
      firstFrameOffset: 0,
      frames: 4,
      span: 1.6,
    })
  )
  const vo = join(work, "vo")
  mkdirSync(vo)
  for (const name of ["01-0", "01-1", "01-2", "intro", "outro"]) {
    ffmpeg(
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=${VOICE_HZ}:sample_rate=48000:duration=1.2`,
      "-ac",
      "1",
      join(vo, `${name}.t.wav`)
    )
  }
  ffmpeg(
    "-f",
    "lavfi",
    "-i",
    `sine=frequency=${BED_HZ}:sample_rate=48000:duration=12`,
    "-ac",
    "2",
    join(work, "music.wav")
  )
  writeFileSync(
    join(work, "plan.json"),
    JSON.stringify({
      intro: "Demo intro.",
      outro: "Demo outro.",
      captionReplacements: { thirty: "30" },
      clips: {
        "01-demo": [
          { at: "start", off: 0.3, text: "Open the assistant." },
          { at: "sent", off: 0.3, text: "Ask for the last thirty days." },
          { at: "answered", off: 0.3, text: "Here is the answer." },
        ],
      },
      long: ["01-demo"],
    })
  )
}

function checkPresetRender() {
  const work = mkdtempSync(join(tmpdir(), "create-video-preset-"))
  try {
    const chrome = findChromeForSmoke()
    writePresetFixture(work)
    const env = { ...process.env, X264_PRESET: "veryfast" }
    const baseArgs = [
      `--plan=${join(work, "plan.json")}`,
      `--raw=${join(work, "raw")}`,
      `--vo=${join(work, "vo")}`,
      "--brand=#005BC7",
      "--intro-title=Demo card",
      "--intro-sub=Preset test",
      "--outro-title=Start free",
      "--outro-sub=app.example",
      `--chrome=${chrome}`,
    ]

    const missing = spawnSync(
      "node",
      [join(PRESET, "render.mjs"), ...baseArgs.slice(0, 3), `--out=${join(work, "out-missing")}`,
        `--bgm=${join(work, "missing.wav")}`, ...baseArgs.slice(3)],
      { encoding: "utf8", env }
    )
    if (missing.status === 0 || !/missing BGM/.test(missing.stderr ?? "")) {
      throw new Error(`render.mjs accepted a missing BGM: ${missing.stderr?.slice(-300)}`)
    }
    ok("preset: missing BGM throws")

    // --no-bgm is decided before the bed path: a missing bed must not abort.
    run(
      "node",
      [join(PRESET, "render.mjs"), ...baseArgs.slice(0, 3),
        `--out=${join(work, "out-nobgm-missing")}`,
        `--bgm=${join(work, "missing.wav")}`, "--no-bgm", ...baseArgs.slice(3)],
      { stdio: "inherit", env }
    )
    assertMp4(join(work, "out-nobgm-missing/01-demo.mp4"), {
      minSec: 4,
      maxSec: 15,
      label: "narrated-demo short (no bed)",
      lastCueFromEnd: NARRATED_LAST_CUE_FROM_END,
      silentAfterLastCue: true,
    })
    assertMp4(join(work, "out-nobgm-missing/complete.mp4"), {
      minSec: 6,
      maxSec: 25,
      label: "narrated-demo long (no bed)",
      lastCueFromEnd: NARRATED_LAST_CUE_FROM_END,
      silentAfterLastCue: true,
    })
    ok("preset: --no-bgm ignores a missing bed")

    run("node", [join(PRESET, "render.mjs"), ...baseArgs, `--out=${join(work, "out")}`, `--bgm=${join(work, "music.wav")}`], {
      stdio: "inherit",
      env,
    })

    const short = join(work, "out/01-demo.mp4")
    const long = join(work, "out/complete.mp4")
    const shortDur = assertMp4(short, {
      minSec: 4,
      maxSec: 15,
      label: "narrated-demo short (bed)",
      lastCueFromEnd: NARRATED_LAST_CUE_FROM_END,
    })
    const longDur = assertMp4(long, {
      minSec: 6,
      maxSec: 25,
      label: "narrated-demo long (bed)",
      lastCueFromEnd: NARRATED_LAST_CUE_FROM_END,
    })
    const size = probe(long, "stream=width,height")
    if (!/width=1080/.test(size) || !/height=1920/.test(size)) {
      throw new Error(`unexpected canvas: ${size.replace(/\n/g, " ")}`)
    }
    const rate = probe(long, "stream=r_frame_rate")
    if (!/r_frame_rate=30\/1/.test(rate)) throw new Error(`unexpected frame rate: ${rate}`)
    if (!existsSync(join(work, "out/cards/01-demo-cap0.png"))) {
      throw new Error("caption PNG was not rendered")
    }
    ok(`preset: rendered short (${shortDur.toFixed(1)}s) + long (${longDur.toFixed(1)}s)`)

    // No --bgm/BGM at all: the bed is optional, not a resolved empty path.
    run("node", [join(PRESET, "render.mjs"), ...baseArgs, `--out=${join(work, "out-nobgm")}`], {
      stdio: "inherit",
      env,
    })
    const noBed = assertMp4(join(work, "out-nobgm/01-demo.mp4"), {
      minSec: 4,
      maxSec: 15,
      label: "narrated-demo short (no bed)",
      lastCueFromEnd: NARRATED_LAST_CUE_FROM_END,
      silentAfterLastCue: true,
    })
    assertMp4(join(work, "out-nobgm/complete.mp4"), {
      minSec: 6,
      maxSec: 25,
      label: "narrated-demo long (no bed)",
      lastCueFromEnd: NARRATED_LAST_CUE_FROM_END,
      silentAfterLastCue: true,
    })
    ok(`preset: rendered without BGM (${noBed.toFixed(1)}s)`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

// ── 4. Promo teaser (synthetic raw frames + sine voice + sine bed) ───────
function writeTeaserFixture(work) {
  const raw = join(work, "raw")
  const frames = join(raw, "01-demo-frames")
  mkdirSync(frames, { recursive: true })
  const count = 8
  for (let i = 0; i < count; i++) {
    ffmpeg(
      "-f", "lavfi", "-i", "color=c=0x1e293b:s=810x1440",
      "-frames:v", "1", join(frames, `0000${i}.png`)
    )
  }
  const concat = ["ffconcat version 1.0"]
  for (let i = 0; i < count; i++) {
    concat.push(`file '01-demo-frames/0000${i}.png'`, "duration 0.2000")
  }
  concat.push(`file '01-demo-frames/0000${count - 1}.png'`)
  writeFileSync(join(raw, "01-demo.ffconcat"), concat.join("\n") + "\n")

  const vo = join(work, "vo")
  mkdirSync(vo)
  for (const name of ["hook", "cut-1", "cut-2", "cut-3", "cta"]) {
    ffmpeg(
      "-f", "lavfi", "-i", `sine=frequency=${VOICE_HZ}:sample_rate=48000:duration=1.2`,
      "-ac", "1", join(vo, `${name}.t.wav`)
    )
  }
  ffmpeg(
    "-f", "lavfi", "-i", `sine=frequency=${BED_HZ}:sample_rate=48000:duration=8`,
    "-ac", "2", join(work, "music.wav")
  )
  writeFileSync(
    join(work, "plan.json"),
    JSON.stringify({
      brand: "#1e293b",
      hook: { text: "Still doing this by hand?", vo: "hook", hold: 0.8 },
      cuts: [
        { clip: "01-demo", from: 0.1, to: 0.6, vo: "cut-1", caption: "One request" },
        { clip: "01-demo", from: 0.5, to: 1.0, vo: "cut-2", caption: "One answer" },
        { clip: "01-demo", from: 0.9, to: 1.4, vo: "cut-3", caption: "No tab hopping" },
      ],
      cta: { title: "Start free", subtitle: "app.example", vo: "cta", hold: 1.3 },
    })
  )
}

function writeExampleTeaserRaw(work) {
  // Clips named by plan.example.json; one still repeated for 20 s each so the
  // example's 4–16 s cuts land inside the source.
  const raw = join(work, "example-raw")
  mkdirSync(raw, { recursive: true })
  for (const id of ["01-overview", "02-report"]) {
    ffmpeg(
      "-f", "lavfi", "-i", "color=c=0x1e293b:s=810x1440",
      "-frames:v", "1", join(raw, `${id}.png`)
    )
    writeFileSync(
      join(raw, `${id}.ffconcat`),
      `ffconcat version 1.0\nfile '${id}.png'\nduration 20\nfile '${id}.png'\n`
    )
  }
}

function checkTeaserRender() {
  const work = mkdtempSync(join(tmpdir(), "create-video-teaser-"))
  try {
    const render = readFileSync(join(TEASER, "render.mjs"), "utf8")
    const invariants = [
      [/const APP_W = 900/, "app width"],
      [/const CAP_Y = 1680/, "caption band"],
      [/font:800 104px/, "104 px hook"],
      [/font:800 64px/, "64 px caption"],
      [/sidechaincompress=threshold=0\.03:ratio=3:attack=15:release=300/, "ducking"],
      [/loudnorm=I=-14:TP=-1\.5:LRA=11/, "loudness"],
      [/"192k"/, "AAC 192k"],
      [/"-crf", "18"/, "CRF 18"],
    ]
    for (const [re, label] of invariants) {
      if (!re.test(render)) throw new Error(`teaser render.mjs lost ${label}`)
    }
    if (/-vsync/.test(render)) throw new Error("teaser render.mjs uses -vsync")
    if (/setpts\s*=\s*0?\.\d+|setpts=PTS\//.test(render)) {
      throw new Error("teaser render.mjs looks like it speeds up video")
    }
    const example = JSON.parse(readFileSync(join(TEASER, "plan.example.json"), "utf8"))
    if (example.cuts?.length !== 3) throw new Error("teaser plan.example.json needs 3 cuts")
    ok("teaser: renderer invariants")

    const chrome = findChromeForSmoke()
    writeTeaserFixture(work)
    const env = { ...process.env, X264_PRESET: "veryfast" }
    const base = [
      `--plan=${join(work, "plan.json")}`,
      `--raw=${join(work, "raw")}`,
      `--vo=${join(work, "vo")}`,
      "--brand=#1e293b",
      `--chrome=${chrome}`,
    ]

    const missing = spawnSync(
      "node",
      [join(TEASER, "render.mjs"), ...base, `--out=${join(work, "out-missing")}`,
        `--bgm=${join(work, "missing.wav")}`],
      { encoding: "utf8", env }
    )
    if (missing.status === 0 || !/missing BGM/.test(missing.stderr ?? "")) {
      throw new Error(`render.mjs accepted a missing BGM: ${missing.stderr?.slice(-300)}`)
    }
    ok("teaser: missing BGM throws")

    // The shipped example plan names music/bed.mp3, which is not bundled: with
    // --no-bgm it must render; without the flag it must still fail clearly.
    writeExampleTeaserRaw(work)
    const exampleArgs = [
      `--plan=${join(TEASER, "plan.example.json")}`,
      `--raw=${join(work, "example-raw")}`,
      `--vo=${join(work, "vo")}`,
      "--brand=#1e293b",
      `--chrome=${chrome}`,
    ]
    const absentBed = spawnSync(
      "node",
      [join(TEASER, "render.mjs"), ...exampleArgs, `--out=${join(work, "example-missing")}`],
      { encoding: "utf8", env }
    )
    if (absentBed.status === 0 || !/missing BGM/.test(absentBed.stderr ?? "")) {
      throw new Error(
        `reveal without --no-bgm accepted an absent bed: ${absentBed.stderr?.slice(-300)}`
      )
    }
    ok("teaser: example plan without --no-bgm rejects the absent bed")

    run(
      "node",
      [join(TEASER, "render.mjs"), ...exampleArgs, "--no-bgm", `--out=${join(work, "example-nobgm")}`],
      { stdio: "inherit", env }
    )
    const exampleSeconds = assertMp4(join(work, "example-nobgm/teaser.mp4"), {
      minSec: 10,
      maxSec: 30,
      label: "teaser example (no bed)",
      lastCueFromEnd: TEASER_LAST_CUE_FROM_END,
      silentAfterLastCue: true,
    })
    ok(`teaser: example plan renders with --no-bgm (${exampleSeconds.toFixed(1)}s)`)

    run("node", [join(TEASER, "render.mjs"), ...base, `--out=${join(work, "out")}`, `--bgm=${join(work, "music.wav")}`], {
      stdio: "inherit",
      env,
    })
    const mp4 = join(work, "out/teaser.mp4")
    const seconds = assertMp4(mp4, {
      minSec: 4,
      maxSec: 12,
      label: "teaser (bed)",
      lastCueFromEnd: TEASER_LAST_CUE_FROM_END,
    })
    const size = probe(mp4, "stream=width,height")
    if (!/width=1080/.test(size) || !/height=1920/.test(size)) {
      throw new Error(`unexpected canvas: ${size.replace(/\n/g, " ")}`)
    }
    if (!/r_frame_rate=30\/1/.test(probe(mp4, "stream=r_frame_rate"))) {
      throw new Error("unexpected frame rate")
    }
    if (!existsSync(join(work, "out/cards/cap-1.png"))) {
      throw new Error("caption PNG was not rendered")
    }
    ok(`teaser: rendered (${seconds.toFixed(1)}s) with bed`)

    run("node", [join(TEASER, "render.mjs"), ...base, `--out=${join(work, "out-nobgm")}`, "--no-bgm"], {
      stdio: "inherit",
      env,
    })
    const noBed = assertMp4(join(work, "out-nobgm/teaser.mp4"), {
      minSec: 4,
      maxSec: 12,
      label: "teaser (no bed)",
      lastCueFromEnd: TEASER_LAST_CUE_FROM_END,
      silentAfterLastCue: true,
    })
    ok(`teaser: rendered without bed (${noBed.toFixed(1)}s)`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

// ── 5. Screen-life story (staged phone story + real UI clips) ────────────
function checkScreenLifePreset() {
  const plan = JSON.parse(readFileSync(join(SCREEN, "plan.example.json"), "utf8"))
  if (!plan.stage) throw new Error("plan.example.json lacks the stage script")
  if (!plan.opening?.vo || !plan.opening?.caption) {
    throw new Error("plan.example.json needs opening.vo and opening.caption")
  }
  const byId = new Map(plan.beats.map((beat) => [beat.id, beat]))
  for (const id of ["hook", "chaos", "resolve", "payoff", "closing"]) {
    if (!byId.has(id)) throw new Error("plan.example.json lacks the " + id + " beat")
  }
  let staged = 0
  let real = 0
  for (const beat of plan.beats) {
    if (beat.source === "staged") staged++
    else if (beat.source === "real") real++
    else throw new Error("beat " + beat.id + ': source must be "staged" or "real"')
    if (!beat.caption || !beat.vo) throw new Error("beat " + beat.id + " needs caption and vo")
    if (beat.source === "real") {
      if (!beat.clip) throw new Error("real beat " + beat.id + " needs clip")
      const switchAt = plan.stage.switches.find(
        (item) => item.show === "clip" && Math.abs(Number(item.at) - Number(beat.at)) < 0.01
      )
      if (!switchAt || switchAt.src !== beat.clip) {
        throw new Error("real beat " + beat.id + " has no matching clip switch in the stage script")
      }
    }
  }
  if (!staged || !real) throw new Error("the example needs both staged and real beats")
  const closing = byId.get("closing")
  if (closing.source !== "staged") throw new Error("the closing card beat must be staged")
  if (!(Number(closing.at) <= Number(plan.stage.duration))) {
    throw new Error("the closing beat at must not pass stage.duration")
  }
  if ((plan.stage.conversations ?? []).length < 5) {
    throw new Error("the list needs five conversations so it does not look empty")
  }
  for (const key of ["messages", "notifications", "reactions", "switches"]) {
    if (!plan.stage[key]?.length) throw new Error("the stage script lacks " + key)
  }
  for (const item of plan.stage.switches) {
    if (item.show === "clip" && !/^clips\//.test(item.src)) {
      throw new Error("stage clips live under stage/clips/, got " + item.src)
    }
  }

  const stage = readFileSync(join(SCREEN, "stage/index.html"), "utf8")
  const stageInvariants = [
    [/width: 1080px; height: 1920px/, "1080x1920 stage"],
    [/id="bubble"/, "reaction bubble slot"],
    [/id="notifs"/, "notification toasts"],
    [/face-smile/, "generic reactions"],
    [/__STAGE__/, "plan injection"],
    [/__stageReady/, "ready flag"],
    [/setStageTime/, "still mode"],
    [/stage\.messages/, "plan-driven messages"],
    [/__getStageErrors/, "clip failure channel"],
    [/video\.onerror/, "clip load error"],
  ]
  for (const [re, label] of stageInvariants) {
    if (!re.test(stage)) throw new Error("stage/index.html lost " + label)
  }
  if (/https?:\/\//.test(stage) || /@import/.test(stage) || /<script[^>]+src=/i.test(stage)) {
    throw new Error("stage/index.html must load no remote or external resource")
  }

  const record = readFileSync(join(SCREEN, "record-stage.mjs"), "utf8")
  const recorderInvariants = [
    [/Page\.startScreencast/, "CDP screencast"],
    [/quality: 95/, "screencast quality 95"],
    [/maxWidth: 1080/, "screencast max 1080"],
    [/maxHeight: 1920/, "screencast max 1920"],
    [/firstFrameOffset/, "firstFrameOffset"],
    [/setStageTime/, "still rehearsal frame"],
    [/MacAppCodeSignClone/, "Chrome clone flag"],
    [/missing clip/, "pre-launch clip check"],
    [/__getStageErrors/, "clip failure propagation"],
  ]
  for (const [re, label] of recorderInvariants) {
    if (!re.test(record)) throw new Error("record-stage.mjs lost " + label)
  }
  if (/playbackRate|setpts/.test(record)) throw new Error("record-stage.mjs speeds up the stage")

  const render = readFileSync(join(SCREEN, "render.mjs"), "utf8")
  const rendererInvariants = [
    [/sidechaincompress=threshold=0\.02:ratio=4:attack=20:release=450/, "preset 1 ducking"],
    [/loudnorm=I=-14:TP=-1\.5:LRA=11/, "loudness"],
    [/"-crf", "18"/, "CRF 18"],
    [/"192k"/, "AAC 192k"],
    [/"48000"/, "48 kHz"],
    [/atrim=0:/, "bounded audio trim"],
    [/apad=whole_dur=/, "bounded audio pad"],
    [/tpad=stop_mode=clone/, "freeze, never speed up"],
    [/firstFrameOffset/, "recorded capture offset"],
    [/trim=start=/, "capture offset trim"],
  ]
  for (const [re, label] of rendererInvariants) {
    if (!re.test(render)) throw new Error("render.mjs lost " + label)
  }
  if (/-vsync/.test(render)) throw new Error("render.mjs uses -vsync")
  if (/setpts\s*=\s*0?\.\d+|setpts=PTS\//.test(render)) {
    throw new Error("render.mjs looks like it speeds up the picture")
  }
  ok("screen-life: plan, stage, recorder and renderer invariants")
}

function writeScreenLifeFixture(work) {
  const frames = join(work, "frames")
  mkdirSync(frames, { recursive: true })
  const count = 7
  for (let i = 0; i < count; i++) {
    ffmpeg(
      "-f", "lavfi", "-i", "color=c=0x1e293b:s=1080x1920",
      "-frames:v", "1", join(frames, "f" + i + ".png")
    )
  }
  const concat = ["ffconcat version 1.0"]
  for (let i = 0; i < count; i++) {
    concat.push("file 'frames/f" + i + ".png'", "duration 1.0000")
  }
  concat.push("file 'frames/f" + (count - 1) + ".png'")
  writeFileSync(join(work, "stage.ffconcat"), concat.join("\n") + "\n")

  const vo = join(work, "vo")
  mkdirSync(vo)
  for (const name of ["intro", "b1", "b2", "b3", "b4", "b5"]) {
    ffmpeg(
      "-f", "lavfi", "-i", "sine=frequency=" + VOICE_HZ + ":sample_rate=48000:duration=1",
      "-ac", "1", join(vo, name + ".t.wav")
    )
  }
  ffmpeg(
    "-f", "lavfi", "-i", "sine=frequency=" + BED_HZ + ":sample_rate=48000:duration=12",
    "-ac", "2", join(work, "music.wav")
  )
  writeFileSync(join(work, "plan.json"), JSON.stringify({
    brand: "#1d4ed8",
    opening: { title: "A calmer day", subtitle: "Preset test", vo: "intro", hold: 0.4, caption: "Opening line." },
    stage: {
      duration: 7.5,
      switches: [
        { at: 2.6, show: "clip", src: "clips/panel.mp4" },
        { at: 4.2, show: "clip", src: "clips/agenda.mp4" },
      ],
    },
    beats: [
      { id: "hook", source: "staged", at: 0.2, vo: "b1", caption: "Hook line." },
      { id: "chaos", source: "staged", at: 1.4, vo: "b2", caption: "Chaos line." },
      { id: "resolve", source: "real", at: 2.6, vo: "b3", clip: "clips/panel.mp4", caption: "The product resolves this." },
      { id: "payoff", source: "real", at: 4.2, vo: "b4", clip: "clips/agenda.mp4", caption: "Payoff line." },
      { id: "closing", source: "staged", at: 7.0, vo: "b5", caption: "Closing line." },
    ],
    closing: { title: "Start free", subtitle: "example.test", hold: 0.6 },
    sfx: [
      { anchor: "opening", at: 0.2, name: "whoosh" },
      { at: 1.3, name: "pop-1" },
      { anchor: "closing", at: 0.4, name: "chime" },
    ],
  }))
}

// Render one rehearsal still of the stage at a plan time. The plan is injected
// before the stage script; setStageTime applies the timeline without transitions.
function screenLifeStill(work, name, at, chrome) {  const stage = readFileSync(join(SCREEN, "stage/index.html"), "utf8")
  const plan = readFileSync(join(SCREEN, "plan.example.json"), "utf8")
  const html = stage
    .replace("<body>", "<body><script>window.__STAGE__ = " + plan + ";</script>")
    .replace("</body>", "<script>window.setStageTime(" + at + ")</script></body>")
  const htmlFile = join(work, name + ".html")
  const png = join(work, name + ".png")
  writeFileSync(htmlFile, html)
  const shot = spawnSync(
    chrome,
    [
      "--headless",
      "--disable-features=MacAppCodeSignClone",
      "--disable-gpu",
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      "--force-device-scale-factor=1",
      "--window-size=1080,1920",
      "--virtual-time-budget=3000",
      "--user-data-dir=" + join(work, "chrome-profile"),
      "--screenshot=" + png,
      pathToFileURL(htmlFile).href,
    ],
    { encoding: "utf8", timeout: 120_000 }
  )
  if (!existsSync(png) || statSync(png).size < 20_000) {
    throw new Error("Chrome could not render the stage still " + name + " (exit " + shot.status + ")")
  }
  return png
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function until(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await fn()
    if (value) return value
    if (Date.now() >= deadline) {
      throw new Error((label ?? "condition") + " timed out after " + timeoutMs + " ms")
    }
    await sleep(100)
  }
}

// Chrome without Playwright: the stage's media behavior can be observed in a
// real browser when the developer has no Playwright install. A private profile
// and a port chosen by Chrome keep the probe off any fixed port.
async function chromeSession(chrome, work, name, url, expression) {
  if (typeof WebSocket === "undefined") {
    throw new Error("the stage probe needs Node >= 22 (global WebSocket)")
  }
  const profile = join(work, name + "-profile")
  const child = spawn(
    chrome,
    [
      "--headless",
      "--disable-gpu",
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-features=MacAppCodeSignClone",
      "--remote-debugging-port=0",
      "--user-data-dir=" + profile,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "ignore"] }
  )
  let socket = null
  try {
    const portFile = join(profile, "DevToolsActivePort")
    const port = await until(
      () => {
        if (!existsSync(portFile)) return null
        const lines = readFileSync(portFile, "utf8").split("\n")
        return lines[0] && lines[1] ? Number(lines[0]) : null
      },
      15_000,
      "Chrome DevTools port"
    )
    const target = await until(
      async () => {
        const list = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json()
        return list.find((entry) => entry.type === "page") ?? null
      },
      15_000,
      "Chrome page target"
    )
    socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true })
      socket.addEventListener("error", () => reject(new Error("DevTools socket failed")), {
        once: true,
      })
    })
    let id = 0
    const pending = new Map()
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data)
      const call = pending.get(message.id)
      if (!call) return
      pending.delete(message.id)
      if (message.error) call.reject(new Error(message.error.message))
      else call.resolve(message.result)
    })
    const call = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const callId = ++id
        pending.set(callId, { resolve, reject })
        socket.send(JSON.stringify({ id: callId, method, params }))
      })
    await call("Page.enable")
    await call("Page.navigate", { url })
    return await until(
      async () => {
        const result = await call("Runtime.evaluate", { expression, returnByValue: true })
        return result.result?.value ?? null
      },
      20_000,
      "stage probe"
    )
  } finally {
    if (socket) socket.close()
    const exited = new Promise((resolve) => child.once("exit", resolve))
    child.kill("SIGTERM")
    await Promise.race([exited, sleep(3000)])
    if (child.exitCode === null) {
      child.kill("SIGKILL")
      await Promise.race([exited, sleep(3000)])
    }
  }
}

// The stage page with a plan injected, plus a probe that runs the timeline for
// real (not output stills) and publishes what the video element did.
function writeStageProbe(stageDir, name, plan) {
  const stage = readFileSync(join(SCREEN, "stage/index.html"), "utf8")
  const tail =
    "<script>\n" +
    "setTimeout(() => {\n" +
    "  window.startStage();\n" +
    "  setTimeout(() => {\n" +
    "    const video = document.getElementById('real');\n" +
    "    window.__probe = {\n" +
    "      errors: window.__getStageErrors ? window.__getStageErrors() : null,\n" +
    "      readyState: video ? video.readyState : -1,\n" +
    "      currentTime: video ? Number(video.currentTime.toFixed(2)) : -1,\n" +
    "    };\n" +
    "  }, 1500);\n" +
    "}, 50);\n" +
    "</script>"
  const html = stage
    .replace("<body>", "<body><script>window.__STAGE__ = " + JSON.stringify(plan) + ";</script>")
    .replace("</body>", tail + "</body>")
  const file = join(stageDir, name + ".html")
  writeFileSync(file, html)
  return file
}

function classifyPixel([r, g, b]) {
  if (r > 150 && g < 100 && b < 100) return "red"
  if (g > 150 && r < 100 && b < 100) return "green"
  if (b > 150 && r < 100 && g < 100) return "blue"
  if (r < 40 && g < 40 && b < 40) return "black"
  return "other"
}

// One RGB triple per output frame, sampled far from the caption band.
function framePixels(file) {
  const raw = execFileSync(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-i",
      file,
      "-an",
      "-vf",
      "crop=8:8:20:20,scale=1:1,format=rgb24",
      "-f",
      "rawvideo",
      "pipe:1",
    ],
    { maxBuffer: 256 * 1024 * 1024 }
  )
  const pixels = []
  for (let i = 0; i + 2 < raw.length; i += 3) pixels.push([raw[i], raw[i + 1], raw[i + 2]])
  return pixels
}

function checkScreenLifeRender() {
  const work = mkdtempSync(join(tmpdir(), "create-video-screen-life-"))
  try {
    const chrome = findChromeForSmoke()
    const early = screenLifeStill(work, "stage-2", 2, chrome)
    const late = screenLifeStill(work, "stage-9", 9, chrome)
    for (const png of [early, late]) {
      const size = probe(png, "stream=width,height")
      if (!/width=1080/.test(size) || !/height=1920/.test(size)) {
        throw new Error("stage still is not 1080x1920: " + size.replace(/\n/g, " "))
      }
    }
    if (readFileSync(early).equals(readFileSync(late))) {
      throw new Error("stage stills at 2 s and 9 s are identical; the timeline did not apply")
    }
    ok("screen-life: stage stills render and change over time")

    writeScreenLifeFixture(work)
    const env = { ...process.env, X264_PRESET: "veryfast" }
    const base = [
      "--plan=" + join(work, "plan.json"),
      "--stage=" + join(work, "stage.ffconcat"),
      "--vo=" + join(work, "vo"),
      "--brand=#1d4ed8",
      "--chrome=" + chrome,
    ]
    const missing = spawnSync(
      "node",
      [join(SCREEN, "render.mjs"), ...base, "--out=" + join(work, "out-missing"), "--bgm=" + join(work, "missing.wav")],
      { encoding: "utf8", env }
    )
    if (missing.status === 0 || !/missing BGM/.test(missing.stderr ?? "")) {
      throw new Error("render.mjs accepted a missing BGM: " + (missing.stderr ?? "").slice(-300))
    }
    ok("screen-life: missing BGM throws")

    run("node", [join(SCREEN, "render.mjs"), ...base, "--out=" + join(work, "out"), "--bgm=" + join(work, "music.wav")], {
      stdio: "inherit",
      env,
    })
    const story = join(work, "out/story.mp4")
    const seconds = assertMp4(story, {
      minSec: 8,
      maxSec: 16,
      label: "screen-life story (bed)",
      lastCueFromEnd: 2.2,
    })
    const size = probe(story, "stream=width,height")
    if (!/width=1080/.test(size) || !/height=1920/.test(size)) {
      throw new Error("unexpected canvas: " + size.replace(/\n/g, " "))
    }
    if (!/r_frame_rate=30\/1/.test(probe(story, "stream=r_frame_rate"))) {
      throw new Error("unexpected frame rate")
    }
    if (!existsSync(join(work, "out/cards/cap-0.png"))) {
      throw new Error("caption PNG was not rendered")
    }
    ok("screen-life: rendered with bed (" + seconds.toFixed(1) + "s)")

    run("node", [join(SCREEN, "render.mjs"), ...base, "--out=" + join(work, "out-nobgm"), "--no-bgm"], {
      stdio: "inherit",
      env,
    })
    const noBed = assertMp4(join(work, "out-nobgm/story.mp4"), {
      minSec: 8,
      maxSec: 16,
      label: "screen-life story (no bed)",
      lastCueFromEnd: 2.2,
      silentAfterLastCue: true,
    })
    ok("screen-life: rendered without bed (" + noBed.toFixed(1) + "s)")
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

// A synthetic take with 0.5 s of capture pre-roll: the plan's time zero is at
// frame 5. The renderer must trim that pre-roll, or the 1.0 s beat lands at
// 1.5 s and the 1.9 s beat falls outside the 2.0 s stage and disappears.
function checkScreenLifeOffset() {
  const work = mkdtempSync(join(tmpdir(), "create-video-screen-offset-"))
  try {
    const chrome = findChromeForSmoke()
    const stageDir = join(work, "stage")
    const frames = join(stageDir, "frames")
    mkdirSync(frames, { recursive: true })
    const hex = { black: "000000", red: "ff0000", green: "00ff00", blue: "0000ff" }
    for (let i = 0; i < 25; i++) {
      const at = i / 10 - 0.5
      const color = at < 0 ? "black" : at < 1 ? "red" : at < 1.9 ? "green" : "blue"
      ffmpeg(
        "-f",
        "lavfi",
        "-i",
        "color=c=0x" + hex[color] + ":s=1080x1920",
        "-frames:v",
        "1",
        join(frames, "f" + i + ".png")
      )
    }
    const concat = ["ffconcat version 1.0"]
    for (let i = 0; i < 25; i++) {
      concat.push("file 'frames/f" + i + ".png'", "duration 0.1000")
    }
    concat.push("file 'frames/f24.png'")
    writeFileSync(join(stageDir, "offset.ffconcat"), concat.join("\n") + "\n")
    writeFileSync(
      join(stageDir, "offset.json"),
      JSON.stringify({ id: "offset", events: [], firstFrameOffset: -0.5, frames: 25, span: 2.4 })
    )

    const vo = join(work, "vo")
    mkdirSync(vo)
    for (const [name, seconds] of [["intro", 1], ["b1", 0.5], ["b2", 0.5]]) {
      ffmpeg(
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=" + VOICE_HZ + ":sample_rate=48000:duration=" + seconds,
        "-ac",
        "1",
        join(vo, name + ".t.wav")
      )
    }
    const planPath = join(work, "plan.json")
    writeFileSync(
      planPath,
      JSON.stringify({
        brand: "#1d4ed8",
        opening: { title: "Offset", subtitle: "Trim", vo: "intro", hold: 0.4, caption: "Opening line." },
        stage: { duration: 2.0 },
        beats: [
          { id: "hook", source: "staged", at: 1.0, vo: "b1", caption: "Hook line." },
          { id: "closing", source: "staged", at: 2.0, vo: "b2", caption: "Closing line." },
        ],
        closing: { title: "End", subtitle: "example.test", hold: 0.6 },
      })
    )
    run(
      "node",
      [
        join(SCREEN, "render.mjs"),
        "--plan=" + planPath,
        "--stage=" + join(stageDir, "offset.ffconcat"),
        "--vo=" + vo,
        "--out=" + join(work, "out"),
        "--no-bgm",
        "--chrome=" + chrome,
      ],
      { stdio: "inherit", env: { ...process.env, X264_PRESET: "veryfast" } }
    )
    const story = join(work, "out/story.mp4")
    if (!existsSync(story)) throw new Error("render.mjs wrote no story.mp4")
    const introVoice = Number(
      /duration=([\d.]+)/.exec(probe(join(vo, "intro.t.wav"), "format=duration"))[1]
    )
    const stageStart = Math.round((introVoice + 0.4) * 30)
    const pixels = framePixels(story)
    if (pixels.length < stageStart + 60) {
      throw new Error("story has " + pixels.length + " frames, too few to hold the stage")
    }
    const green = pixels.findIndex(
      (pixel, index) => index >= stageStart - 1 && classifyPixel(pixel) === "green"
    )
    if (green < 0) throw new Error("the plan's 1.0 s beat never reached the picture")
    const greenAt = (green - stageStart) / 30
    if (Math.abs(greenAt - 1.0) > 1 / 30 + 1e-6) {
      throw new Error(
        "the first plan beat landed at " + greenAt.toFixed(3) + "s, not 1.000s: the pre-roll was not trimmed"
      )
    }
    const stageEnd = stageStart + 60
    const blue = pixels.findIndex(
      (pixel, index) =>
        index >= stageStart && index < stageEnd && classifyPixel(pixel) === "blue"
    )
    if (blue < 0) throw new Error("the take tail was cut: the plan's 1.9 s beat is missing")
    const blueAt = (blue - stageStart) / 30
    if (blueAt < 1.9 - 1 / 30 || blueAt > 2.0) {
      throw new Error("the plan's 1.9 s beat landed at " + blueAt.toFixed(3) + "s")
    }
    ok("screen-life: recorded pre-roll is trimmed at render")
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

// F1: a real clip that cannot load must fail the take, and a readable one must
// still play. The pre-launch check runs the recorder itself (no browser yet);
// the media path is observed in Chrome, and the full recorder abort runs too
// when Playwright resolves.
async function checkScreenLifeClipGuard() {
  const work = mkdtempSync(join(tmpdir(), "create-video-clip-guard-"))
  try {
    const playwright = resolvePlaywright()
    const stageDir = join(work, "stage")
    const clips = join(stageDir, "clips")
    mkdirSync(clips, { recursive: true })
    copyFileSync(join(SCREEN, "stage/index.html"), join(stageDir, "index.html"))
    ffmpeg(
      "-f",
      "lavfi",
      "-i",
      "color=c=0x1d4ed8:s=720x1280:d=1:r=30",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      join(clips, "good.mp4")
    )
    writeFileSync(join(clips, "broken.mp4"), "not a video\n")
    writeFileSync(join(clips, "empty.mp4"), "")

    const writePlan = (name, src, duration) => {
      const file = join(work, name + ".json")
      writeFileSync(
        file,
        JSON.stringify({
          brand: "#1d4ed8",
          stage: { duration, switches: [{ at: 0.2, show: "clip", src }] },
        })
      )
      return file
    }
    const take = (name, src, duration) =>
      spawnSync(
        "node",
        [
          join(SCREEN, "record-stage.mjs"),
          "--plan=" + writePlan(name, src, duration),
          "--stage=" + join(stageDir, "index.html"),
          "--out=" + join(work, name + "-raw"),
          "--id=" + name,
        ],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            ...(playwright ? { PLAYWRIGHT_REQUIRE: playwright } : {}),
            PLAYWRIGHT_CHANNEL: process.env.PLAYWRIGHT_CHANNEL ?? "chrome",
          },
        }
      )

    const missing = take("missing", "clips/absent.mp4", 0.5)
    if (missing.status === 0 || !/missing clip clips\/absent\.mp4/.test(missing.stderr ?? "")) {
      throw new Error(
        "the recorder accepted a missing clip: status " + missing.status + ", " + (missing.stderr ?? "").slice(-300)
      )
    }
    const empty = take("empty", "clips/empty.mp4", 0.5)
    if (empty.status === 0 || !/empty clip clips\/empty\.mp4/.test(empty.stderr ?? "")) {
      throw new Error(
        "the recorder accepted an empty clip: status " + empty.status + ", " + (empty.stderr ?? "").slice(-300)
      )
    }
    ok("screen-life: recorder rejects a missing or empty clip before launch")

    const chrome = findChromeForSmoke()
    const brokenPlan = {
      brand: "#1d4ed8",
      stage: { duration: 2, switches: [{ at: 0.1, show: "clip", src: "clips/broken.mp4" }] },
    }
    const goodPlan = {
      brand: "#1d4ed8",
      stage: { duration: 2, switches: [{ at: 0.1, show: "clip", src: "clips/good.mp4" }] },
    }
    const brokenProbe = await chromeSession(
      chrome,
      work,
      "broken",
      pathToFileURL(writeStageProbe(stageDir, "probe-broken", brokenPlan)).href,
      "window.__probe || null"
    )
    const brokenMessage = brokenProbe.errors?.[0]?.message ?? ""
    if (!/clip failed to (load|play): clips\/broken\.mp4/.test(brokenMessage)) {
      throw new Error("the stage swallowed a corrupt clip: " + JSON.stringify(brokenProbe))
    }
    ok("screen-life: stage reports a clip that cannot play")

    const goodProbe = await chromeSession(
      chrome,
      work,
      "good",
      pathToFileURL(writeStageProbe(stageDir, "probe-good", goodPlan)).href,
      "window.__probe || null"
    )
    if ((goodProbe.errors ?? []).length > 0) {
      throw new Error("a readable clip raised a stage error: " + JSON.stringify(goodProbe.errors))
    }
    if (goodProbe.readyState < 2 || goodProbe.currentTime <= 0) {
      throw new Error("a readable clip did not play: " + JSON.stringify(goodProbe))
    }
    ok("screen-life: stage plays a readable clip")

    if (!playwright) {
      console.log("skip  screen-life: recorder take failure (Playwright not resolved)")
      return
    }
    const brokenTake = take("broken-take", "clips/broken.mp4", 1.2)
    if (
      brokenTake.status === 0 ||
      !/clip failed to (load|play): clips\/broken\.mp4/.test(brokenTake.stderr ?? "")
    ) {
      throw new Error(
        "the recorder wrote a take with a corrupt clip: status " +
          brokenTake.status +
          ", " +
          (brokenTake.stderr ?? "").slice(-400)
      )
    }
    ok("screen-life: recorder fails the take when the clip cannot play")

    const goodTake = take("good-take", "clips/good.mp4", 1.2)
    if (goodTake.status !== 0) {
      throw new Error("the recorder rejected a readable clip: " + (goodTake.stderr ?? "").slice(-400))
    }
    const meta = JSON.parse(
      readFileSync(join(work, "good-take-raw", "good-take.json"), "utf8")
    )
    if (!Number.isFinite(Number(meta.firstFrameOffset))) {
      throw new Error("the take wrote no firstFrameOffset: " + JSON.stringify(meta))
    }
    ok("screen-life: recorder writes firstFrameOffset for a readable clip")
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

// ── 6. Record (optional) ────────────────────────────────────────────────
function resolvePlaywright() {
  if (process.env.PLAYWRIGHT_REQUIRE && existsSync(process.env.PLAYWRIGHT_REQUIRE)) {
    return process.env.PLAYWRIGHT_REQUIRE
  }
  const guesses = [
    join(process.cwd(), "package.json"),
    join(process.cwd(), "node_modules/playwright/package.json"),
  ]
  for (const file of guesses) {
    if (!existsSync(file)) continue
    try {
      createRequire(file)("playwright")
      return file
    } catch {
      /* try next */
    }
  }
  return null
}

function startFixtureServer() {
  const html = (title, extra = "") => `<!doctype html>
<html data-hydrated="true" lang="en">
<head><meta charset="utf-8"><title>${title}</title>
<style>
  body { font-family: sans-serif; margin: 0; min-height: 1600px; background: #f8fafc; }
  header { padding: 24px; background: #0f172a; color: #fff; }
  main { padding: 32px; }
  button { font-size: 20px; padding: 12px 20px; }
</style></head>
<body>
<header><h1>${title}</h1></header>
<main>
  <p id="copy">Fixture page for create-video smoke.</p>
  ${extra}
</main>
</body></html>`

  const pages = {
    "/": html("Home", `<p>Scroll area</p>`),
    "/example": html(
      "Example",
      `<button type="button" id="start">Start</button>`
    ),
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1")
    const body = pages[url.pathname]
    if (!body) {
      res.writeHead(404)
      res.end("not found")
      return
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    res.end(body)
  })

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address()
      resolve({ server, port })
    })
  })
}

async function checkRecord() {
  const parent = resolvePlaywright()
  if (!parent) {
    console.log("skip  record: Playwright not resolved (set PLAYWRIGHT_REQUIRE)")
    return
  }
  try {
    createRequire(parent)("playwright")
  } catch (err) {
    console.log(`skip  record: ${err.message}`)
    return
  }

  const work = mkdtempSync(join(tmpdir(), "create-video-rec-"))
  const { server, port } = await startFixtureServer()
  try {
    writeBeats(work)
    writeFakeVo(work)
    writeFakeBgm(work)
    const recEnv = {
      ...process.env,
      BASE_URL: `http://127.0.0.1:${port}`,
      PLAYWRIGHT_REQUIRE: parent,
    }
    try {
      const { chromium } = createRequire(parent)("playwright")
      const exe = chromium.executablePath()
      if (!existsSync(exe) && !process.env.PLAYWRIGHT_CHANNEL) {
        console.log("record: bundled Chromium missing, using channel=chrome")
        recEnv.PLAYWRIGHT_CHANNEL = "chrome"
      }
    } catch {
      /* launch will surface a real error */
    }
    await spawnWait("node", ["record.mjs"], { cwd: work, env: recEnv })
    const webm = join(work, "demo-record", "clips", "continuous.webm")
    if (!existsSync(webm)) throw new Error("record.mjs did not write continuous.webm")
    const shots = JSON.parse(
      readFileSync(join(work, "demo-record", "shots.json"), "utf8")
    )
    if (shots.mode !== "continuous") throw new Error("shots.mode != continuous")
    if (shots.narrativeOrder?.length !== 4) {
      throw new Error(`expected 4 beats, got ${shots.narrativeOrder}`)
    }
    ok("record: continuous.webm + shots.json")

    run("node", ["assemble.mjs"], { cwd: work, stdio: "inherit" })
    const dur = assertMp4(join(work, "screencast.mp4"), { minSec: 8, maxSec: 30 })
    ok(`record+assemble: screencast.mp4 (${dur.toFixed(2)}s)`)
  } finally {
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    )
    rmSync(work, { recursive: true, force: true })
  }
}

// Iterating on one check should not cost the ten-minute full smoke under load,
// so SMOKE_ONLY selects checks by the short label used in the ok/FAIL lines.
// The cheap static checks still run: every dynamic check needs the package to
// be complete and syntactically valid. A partial run is never the gate.
const STATIC_CHECKS = ["package", "chrome", "privacy", "syntax", "nostdin"]
const CHECK_NAMES = [
  ...STATIC_CHECKS,
  "assemble",
  "preset",
  "preset-render",
  "teaser-render",
  "screen-life",
  "screen-life-render",
  "screen-life-offset",
  "screen-life-clip",
  "motion",
  "record",
]
const CHECK_ALIASES = new Map([["teaser", "teaser-render"]])

function smokeOnlyFilter() {
  const raw = process.env.SMOKE_ONLY
  if (raw === undefined) return null
  const requested = raw.split(",").map((name) => name.trim()).filter(Boolean)
  const selected = new Set(STATIC_CHECKS)
  const unknown = []
  for (const name of requested) {
    const target = CHECK_ALIASES.get(name) ?? name
    if (CHECK_NAMES.includes(target)) selected.add(target)
    else unknown.push(name)
  }
  if (requested.length === 0 || unknown.length > 0) {
    const reason = unknown.length > 0 ? "unknown check " + unknown.join(", ") : "no check name"
    console.error(
      "SMOKE_ONLY: " +
        reason +
        " — valid names: " +
        [...CHECK_NAMES, ...CHECK_ALIASES.keys()].sort().join(", ") +
        " (the cheap static checks " + STATIC_CHECKS.join(", ") + " always run)"
    )
    process.exit(2)
  }
  console.log("SMOKE_ONLY: " + requested.join(", ") + " — partial run, not a gate")
  return selected
}

async function main() {
  const only = smokeOnlyFilter()
  const enabled = (name) => only === null || only.has(name)

  for (const [name, fn] of [
    ["package", checkPackage],
    ["chrome", checkChromeLaunches],
    ["privacy", checkPrivacy],
    ["syntax", checkSyntax],
    ["nostdin", checkFfmpegNostdin],
    ["assemble", checkAssemble],
  ]) {
    if (!enabled(name)) continue
    try {
      fn()
    } catch (err) {
      fail(name, err)
    }
  }

  if (enabled("preset")) {
    try {
      await checkPreset()
    } catch (err) {
      fail("preset", err)
    }
  }

  if (enabled("preset-render")) {
    try {
      checkPresetRender()
    } catch (err) {
      fail("preset-render", err)
    }
  }

  if (enabled("teaser-render")) {
    try {
      checkTeaserRender()
    } catch (err) {
      fail("teaser-render", err)
    }
  }

  if (enabled("screen-life")) {
    try {
      checkScreenLifePreset()
    } catch (err) {
      fail("screen-life", err)
    }
  }

  if (enabled("screen-life-render")) {
    try {
      checkScreenLifeRender()
    } catch (err) {
      fail("screen-life-render", err)
    }
  }

  if (enabled("screen-life-offset")) {
    try {
      checkScreenLifeOffset()
    } catch (err) {
      fail("screen-life-offset", err)
    }
  }

  if (enabled("screen-life-clip")) {
    try {
      await checkScreenLifeClipGuard()
    } catch (err) {
      fail("screen-life-clip", err)
    }
  }

  if (enabled("motion")) {
    try {
      await checkMotion()
    } catch (err) {
      fail("motion", err)
    }
  }

  if (enabled("record")) {
    try {
      await checkRecord()
    } catch (err) {
      fail("record", err)
    }
  }

  console.log("")
  console.log(`${passed.length} passed, ${failed.length} failed`)
  if (failed.length) process.exit(1)
}

await main()
