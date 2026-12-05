/**
 * Screen-life story 9:16 — renderer and mix.
 *
 * Reads a real-time stage take (record-stage.mjs: <stage>.ffconcat), the plan
 * (opening, beats, closing, stage script, SFX), the split voice-over lines and
 * an optional music bed. Writes one MP4: opening sting card, the phone story,
 * closing sting card, with captions equal to the spoken text, synthesized SFX
 * and a ducked bed.
 *
 *   node render.mjs --plan=plan.json --stage=raw/stage-take.ffconcat \
 *     --vo=vo --out=out --bgm=music/bed.mp3
 *
 * Config (CLI or env): PLAN, STAGE, VO_DIR, OUT_DIR, BGM, BED_DB (a volume
 * expression such as -18dB), BRAND_COLOR, LOGO, CHROME_BIN. VO files are
 * <vo>.t.wav, split from ONE take; never one TTS call per line. Cards and
 * caption PNGs are rasterized by Chrome/Chromium headless. The picture is never
 * sped up: the stage is cut or frozen to the planned length. Nothing here
 * reaches the network.
 */
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const W = 1080
const H = 1920
const CAP_Y = 1660
const CAP_H = 240
const FPS = 30
const FONT = "-apple-system, 'SF Pro Display', 'Inter', system-ui, sans-serif"
const ENC = ["-c:v", "libx264", "-preset", process.env.X264_PRESET ?? "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-r", String(FPS)]

function parseArgs(argv) {
  const flags = {}
  for (const arg of argv) {
    if (!arg.startsWith("--")) continue
    const [key, ...rest] = arg.slice(2).split("=")
    flags[key] = rest.length ? rest.join("=") : true
  }
  return flags
}

const args = parseArgs(process.argv.slice(2))
const planPath = resolve(args.plan ?? process.env.PLAN ?? "plan.json")
const plan = JSON.parse(readFileSync(planPath, "utf8"))
const STAGE = resolve(args.stage ?? process.env.STAGE ?? "raw/stage.ffconcat")
const VO = resolve(args.vo ?? process.env.VO_DIR ?? "vo")
const OUT = resolve(args.out ?? process.env.OUT_DIR ?? "out")
const BRAND = args.brand ?? process.env.BRAND_COLOR ?? plan.brand ?? "#1d4ed8"
const LOGO = args.logo ?? process.env.LOGO ?? plan.logo ?? ""
const BED = args.bed ?? process.env.BED_DB ?? "-18dB"
const BGM_ARG = args.bgm ?? process.env.BGM
const BGM = BGM_ARG ? resolve(BGM_ARG) : ""
// Whether music is on comes first: --no-bgm must not require a bed to exist.
const useBed = Boolean(BGM) && args["no-bgm"] !== true
if (useBed && !existsSync(BGM)) throw new Error("missing BGM " + BGM)
const CHROME = args.chrome ?? process.env.CHROME_BIN ?? findChrome()

if (!existsSync(STAGE)) throw new Error("missing stage frame list " + STAGE)
// The take's sidecar records where the plan's time zero fell inside the
// ffconcat. Its first frames are capture pre-roll (the screencast starts before
// the timeline), so the picture must be trimmed to that mark or every beat and
// the tail land late.
const STAGE_META = /\.ffconcat$/i.test(STAGE) ? STAGE.replace(/\.ffconcat$/i, ".json") : ""
let stageLead = 0
let stageLate = 0
if (STAGE_META && existsSync(STAGE_META)) {
  let meta
  try {
    meta = JSON.parse(readFileSync(STAGE_META, "utf8"))
  } catch (err) {
    throw new Error("unreadable stage metadata " + STAGE_META + ": " + err.message)
  }
  const offset = Number(meta?.firstFrameOffset)
  if (!Number.isFinite(offset)) {
    throw new Error("stage metadata " + STAGE_META + " has no numeric firstFrameOffset")
  }
  stageLead = Math.max(0, -offset)
  stageLate = Math.max(0, offset)
  const span = Number(meta?.span)
  if (Number.isFinite(span) && stageLead >= span) {
    throw new Error(
      "stage metadata " + STAGE_META + " starts after its timeline (" + offset + "s)"
    )
  }
}
const beats = plan.beats
if (!Array.isArray(beats) || beats.length === 0) throw new Error("plan.beats is empty")
const closingBeat = beats.find((beat) => beat.id === "closing")
if (!closingBeat) throw new Error('plan.beats needs the closing card beat with id "closing"')
if (closingBeat.source !== "staged") {
  throw new Error('the closing card is designed, not a product capability: its source must be "staged"')
}
for (const beat of beats) {
  if (!beat.id) throw new Error("every beat needs an id")
  if (beat.source !== "staged" && beat.source !== "real") {
    throw new Error("beat " + beat.id + ': source must be "staged" or "real"')
  }
  if (beat.source === "real" && !beat.clip) {
    throw new Error("real beat " + beat.id + " needs clip")
  }
  if (!beat.caption) throw new Error("beat " + beat.id + " needs caption (the spoken text)")
  if (!beat.vo) throw new Error("beat " + beat.id + " needs vo")
  if (beat.source === "real") {
    const switchAt = (plan.stage?.switches ?? []).find(
      (item) => item.show === "clip" && Math.abs(Number(item.at) - Number(beat.at)) < 0.01
    )
    if (!switchAt) {
      throw new Error("real beat " + beat.id + " has no stage switch (show=clip) at " + beat.at)
    }
    if (switchAt.src !== beat.clip) {
      throw new Error("real beat " + beat.id + " clips " + beat.clip + " but the stage plays " + switchAt.src)
    }
  }
}
const opening = plan.opening ?? {}
if (!opening.vo) throw new Error("plan.opening.vo is required")
if (!opening.caption) {
  throw new Error("plan.opening.caption is required: captions are the spoken text")
}
const stageD = Number(closingBeat.at)
if (!(stageD > 0)) throw new Error("the closing beat at must be the stage length in seconds")
if (stageLead >= stageD) {
  throw new Error(
    "the stage take starts at " + stageLead.toFixed(3) + "s, past its " + stageD + "s timeline"
  )
}
const stageLimit = plan.stage?.duration === undefined ? Infinity : Number(plan.stage.duration)
if (stageD > stageLimit + 0.001) {
  throw new Error("closing beat at " + stageD + " is past plan.stage.duration " + stageLimit)
}
const LEAD = Number(plan.voLead ?? 0.25)

mkdirSync(join(OUT, "cards"), { recursive: true })
mkdirSync(join(OUT, "parts", "sfx"), { recursive: true })
mkdirSync(join(OUT, ".html"), { recursive: true })

function ff(argv, opts = {}) {
  execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", ...argv], { stdio: "inherit", ...opts })
}
const durCache = new Map()
function dur(file) {
  if (!file) return 0
  if (!durCache.has(file)) {
    durCache.set(
      file,
      Number(
        execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file])
          .toString()
          .trim()
      )
    )
  }
  return durCache.get(file)
}
function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
}
function voFile(id) {
  const file = join(VO, id + ".t.wav")
  if (!existsSync(file)) throw new Error("missing VO " + file)
  return file
}

function findChrome() {
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"]
  const paths = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ]
  for (const candidate of [...paths, ...names]) {
    if (candidate.includes("/")) {
      if (existsSync(candidate)) return candidate
      continue
    }
    const probe = spawnSync(candidate, ["--version"], { encoding: "utf8" })
    if (probe.status === 0) return candidate
  }
  throw new Error("Chrome/Chromium not found; set CHROME_BIN to the executable")
}

function rasterize(name, html, width, height) {
  const htmlFile = join(OUT, ".html", name + ".html")
  const png = join(OUT, "cards", name + ".png")
  writeFileSync(htmlFile, html)
  rmSync(png, { force: true })
  const shot = spawnSync(
    CHROME,
    [
      "--headless",
      "--disable-features=MacAppCodeSignClone",
      "--disable-gpu",
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      "--force-device-scale-factor=1",
      "--window-size=" + width + "," + height,
      "--default-background-color=00000000",
      "--user-data-dir=" + join(OUT, ".chrome-profile"),
      "--screenshot=" + png,
      pathToFileURL(htmlFile).href,
    ],
    { encoding: "utf8", timeout: 120_000 }
  )
  // Some Chrome builds write the screenshot and then exit nonzero on teardown.
  if (!existsSync(png) || statSync(png).size === 0) {
    throw new Error(
      "Chrome could not rasterize " + name + " (exit " + shot.status + "): " + (shot.stderr ?? "").slice(-400)
    )
  }
  return png
}

function card(name, title, subtitle) {
  const logo =
    LOGO && existsSync(resolve(LOGO))
      ? '<img src="' + pathToFileURL(resolve(LOGO)).href + '" style="max-height:200px;max-width:480px;object-fit:contain" alt="">'
      : ""
  const html =
    '<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:transparent">' +
    '<div style="width:' + W + 'px;height:' + H + 'px;background:' + BRAND + ';display:flex;flex-direction:column;align-items:center;justify-content:center;gap:52px;box-sizing:border-box;padding:0 120px;text-align:center">' +
    logo +
    '<div style="font:800 92px/1.15 ' + FONT + ';color:#fff;letter-spacing:-.02em">' + escapeHtml(title) + "</div>" +
    '<div style="font:500 44px/1.3 ' + FONT + ';color:rgba(255,255,255,.86);letter-spacing:-.01em">' + escapeHtml(subtitle) + "</div>" +
    "</div></body></html>"
  return rasterize("card-" + name, html, W, H)
}

function caption(name, text) {
  const size = text.length > 58 ? 44 : 52
  const html =
    '<!doctype html><html><body style="margin:0;background:transparent">' +
    '<div style="width:' + W + 'px;height:' + CAP_H + 'px;display:flex;align-items:center;justify-content:center;box-sizing:border-box;padding:0 64px">' +
    '<div style="font:800 ' + size + "px/1.2 " + FONT + ';color:#fff;text-align:center;letter-spacing:-.01em;text-shadow:0 3px 14px rgba(0,20,60,.35)">' + escapeHtml(text) + "</div>" +
    "</div></body></html>"
  return rasterize(name, html, W, CAP_H)
}

// ---------- synthesized SFX (no downloads) ----------
const SFX = {
  "pop-1": { expr: "0.30*sin(2*PI*(660+2400*t)*t)*exp(-24*t)", d: 0.16 },
  "pop-2": { expr: "0.30*sin(2*PI*(760+2600*t)*t)*exp(-24*t)", d: 0.16 },
  "pop-3": { expr: "0.30*sin(2*PI*(840+2800*t)*t)*exp(-24*t)", d: 0.16 },
  "pop-4": { expr: "0.26*sin(2*PI*(900+3000*t)*t)*exp(-26*t)", d: 0.16 },
  "pop-5": { expr: "0.26*sin(2*PI*(980+3200*t)*t)*exp(-26*t)", d: 0.16 },
  "pop-6": { expr: "0.26*sin(2*PI*(1060+3400*t)*t)*exp(-26*t)", d: 0.16 },
  tick: { expr: "0.28*sin(2*PI*1050*t)*exp(-40*t)", d: 0.08 },
  ding: { expr: "0.16*(sin(2*PI*1318*t)+0.6*sin(2*PI*1760*t))*exp(-7*t)", d: 0.7 },
  chime: { expr: "0.16*(sin(2*PI*1046*t)*exp(-5*t)+0.8*sin(2*PI*1568*t)*exp(-6*t))", d: 0.9 },
}
function sfxFile(name) {
  const file = join(OUT, "parts", "sfx", name + ".wav")
  if (existsSync(file)) return file
  if (name === "whoosh") {
    ff([
      "-f", "lavfi", "-i", "anoisesrc=d=0.24:c=pink:r=48000:a=0.10",
      "-af", "bandpass=f=1500:w=2200,afade=t=in:d=0.05,afade=t=out:st=0.10:d=0.14",
      "-c:a", "pcm_s16le", file,
    ])
    return file
  }
  const recipe = SFX[name]
  if (!recipe) throw new Error("unknown SFX " + name + "; known: " + Object.keys(SFX).join(", ") + ", whoosh")
  ff(["-f", "lavfi", "-i", "aevalsrc=" + recipe.expr + ":s=48000:d=" + recipe.d, "-c:a", "pcm_s16le", file])
  return file
}

// ---------- timing ----------
const OPEN_VO = voFile(opening.vo)
const INTRO_D = dur(OPEN_VO) + Number(opening.hold ?? 0.9)
const CLOSE_VO = voFile(closingBeat.vo)
const CLOSING_D = Math.max(2.5, dur(CLOSE_VO) + Number(plan.closing?.hold ?? 0.6))
const D = INTRO_D + stageD + CLOSING_D

const cues = [{ file: OPEN_VO, t: 0.15, text: opening.caption }]
const beatTimes = new Map()
for (const beat of beats) {
  const t = beat === closingBeat ? INTRO_D + stageD + 0.3 : INTRO_D + Number(beat.at) + LEAD
  beatTimes.set(beat, t)
  cues.push({ file: voFile(beat.vo), t, text: beat.caption })
}
for (const cue of cues) {
  if (cue.t + dur(cue.file) > D) console.warn("voice passes the end:", cue.file)
}

// ---------- picture ----------
const introPng = card("intro", opening.title ?? "", opening.subtitle ?? "")
const closingPng = card("closing", plan.closing?.title ?? "", plan.closing?.subtitle ?? "")
const inputs = [
  "-loop", "1", "-t", INTRO_D.toFixed(2), "-framerate", String(FPS), "-i", introPng,
  "-f", "concat", "-safe", "0", "-i", STAGE,
  "-loop", "1", "-t", CLOSING_D.toFixed(2), "-framerate", String(FPS), "-i", closingPng,
]
let filter =
  "[0:v]fps=" + FPS + ",setsar=1,format=yuv420p[i];" +
  "[1:v]fps=" + FPS + "," +
  (stageLead > 0 ? "trim=start=" + stageLead.toFixed(4) + ",setpts=PTS-STARTPTS," : "") +
  "scale=" + W + ":" + H + ":flags=lanczos,setsar=1," +
  (stageLate > 0
    ? "tpad=start_mode=clone:start_duration=" + stageLate.toFixed(4) + ","
    : "") +
  "tpad=stop_mode=clone:stop_duration=" + stageD.toFixed(3) + ",trim=duration=" + stageD.toFixed(3) +
  ",setpts=PTS-STARTPTS[s];" +
  "[2:v]fps=" + FPS + ",setsar=1,format=yuv420p[c];" +
  "[i][s][c]concat=n=3:v=1:a=0[v0]"

const captions = []
for (const [index, cue] of cues.entries()) {
  const file = caption("cap-" + index, cue.text)
  const next = cues[index + 1]?.t ?? Math.min(D - 0.1, cue.t + dur(cue.file) + 0.8)
  const to = Math.min(next, cue.t + dur(cue.file) + 0.8)
  captions.push({ file, from: cue.t, to })
  inputs.push("-i", file)
  filter +=
    ";[v" + index + "][" + (index + 3) + ":v]overlay=0:" + CAP_Y +
    ":enable='between(t," + cue.t.toFixed(2) + "," + to.toFixed(2) + ")'[v" + (index + 1) + "]"
}
const picture = join(OUT, "parts", "picture.mp4")
ff([...inputs, "-filter_complex", filter, "-map", "[v" + captions.length + "]", "-t", D.toFixed(3), ...ENC, picture])

// ---------- voice + SFX + bed ----------
const absolute = (sfx) => {
  const at = Number(sfx.at ?? 0)
  if (sfx.anchor === "opening") return at
  if (sfx.anchor === "closing") return INTRO_D + stageD + at
  return INTRO_D + at
}
const sfxCues = (plan.sfx ?? []).map((item) => ({ file: sfxFile(item.name), t: absolute(item) }))
const audioIn = ["-i", picture]
if (useBed) audioIn.push("-stream_loop", "-1", "-i", BGM)
const firstVo = useBed ? 2 : 1
const all = [...cues, ...sfxCues]
const parts = all.map((cue, index) => {
  audioIn.push("-i", cue.file)
  return (
    "[" + (index + firstVo) + ":a]aresample=48000,aformat=channel_layouts=stereo," +
    "adelay=" + Math.round(cue.t * 1000) + ":all=1[a" + index + "]"
  )
})
const voices =
  all.map((_, index) => "[a" + index + "]").join("") +
  "amix=inputs=" + all.length + ":normalize=0:duration=longest," +
  "atrim=0:" + D.toFixed(3) + ",apad=whole_dur=" + D.toFixed(3)
const audioFilter = useBed
  ? [
      ...parts,
      voices + ",asplit=2[vo1][vo2]",
      "[1:a]aresample=48000,atrim=0:" + D.toFixed(3) + ",volume=" + BED +
        ",afade=t=in:d=1,afade=t=out:st=" + (D - 1.5).toFixed(3) + ":d=1.5[bed]",
      "[bed][vo1]sidechaincompress=threshold=0.02:ratio=4:attack=20:release=450[bedd]",
      "[bedd][vo2]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]",
    ].join(";")
  : [...parts, voices + ",loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]"].join(";")

const output = join(OUT, "story.mp4")
ff([
  ...audioIn,
  "-filter_complex", audioFilter,
  "-map", "0:v", "-c:v", "copy",
  "-map", "[aout]", "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
  "-t", D.toFixed(3), "-movflags", "+faststart", output,
])

const voice = cues.reduce((sum, cue) => sum + dur(cue.file), 0)
console.log(
  "ok " + output + " " + dur(output).toFixed(2) + "s, voice " +
    ((voice / D) * 100).toFixed(1) + "%"
)
