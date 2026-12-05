/**
 * Narrated demo 9:16 — renderer and mix.
 *
 * Reads the recorded frames (raw/<id>.ffconcat + raw/<id>.json), the plan
 * (narration + captions), the voice-over WAVs and an optional music bed.
 * Writes one MP4 per clip plus the long cut in the OUT dir.
 *
 *   node render.mjs --plan=plan.json --raw=raw --vo=vo --out=out \
 *     --bgm=music/bed.mp3 --brand='#005BC7' --logo=logo.png \
 *     --intro-title='Meet the assistant' --intro-sub='A calmer schedule' \
 *     --outro-title='Start free' --outro-sub='app.example'
 *
 * Config (CLI or env): brand color BRAND_COLOR, logo LOGO, intro/outro card
 * text INTRO_TITLE/INTRO_SUB/OUTRO_TITLE/OUTRO_SUB, BGM path BGM and bed gain
 * BED_DB (a volume expression such as -18dB), VO dir VO_DIR, OUT dir OUT_DIR,
 * clip order for the long video in plan.long. Caption text replacements come
 * from plan.captionReplacements (object, applied in order).
 *
 * Card and caption PNGs are rasterized by Chrome/Chromium headless (CHROME_BIN
 * overrides the lookup); ffmpeg does the rest. No network.
 */
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const W = 1080
const H = 1920
const APP_W = 900
const APP_H = 1600
const APP_X = 90
const APP_Y = 50
const CAP_Y = 1680
const CAP_H = 220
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
const RAW = resolve(args.raw ?? process.env.RAW_DIR ?? dirname(planPath))
const VO = resolve(args.vo ?? process.env.VO_DIR ?? "vo")
const OUT = resolve(args.out ?? process.env.OUT_DIR ?? "out")
const BGM_ARG = args.bgm ?? process.env.BGM
const BGM = BGM_ARG ? resolve(BGM_ARG) : ""
// Whether music is on comes first: --no-bgm must not require a bed to exist.
const useBed = Boolean(BGM) && args["no-bgm"] !== true
if (useBed && !existsSync(BGM)) throw new Error(`missing BGM ${BGM}`)
const BED = args.bed ?? process.env.BED_DB ?? "-18dB"
const BRAND = args.brand ?? process.env.BRAND_COLOR ?? "#005BC7"
const LOGO = args.logo ?? process.env.LOGO ?? ""
const CARD = {
  intro: {
    title: args["intro-title"] ?? process.env.INTRO_TITLE ?? plan.cards?.intro?.title ?? plan.intro ?? "",
    subtitle: args["intro-sub"] ?? process.env.INTRO_SUB ?? plan.cards?.intro?.subtitle ?? "",
  },
  outro: {
    title:
      args["outro-title"] ??
      process.env.OUTRO_TITLE ??
      plan.cards?.outro?.title ??
      plan.outroCaption ??
      plan.outro ??
      "",
    subtitle: args["outro-sub"] ?? process.env.OUTRO_SUB ?? plan.cards?.outro?.subtitle ?? "",
  },
}
const CHROME = args.chrome ?? process.env.CHROME_BIN ?? findChrome()

mkdirSync(join(OUT, "cards"), { recursive: true })
mkdirSync(join(OUT, "parts"), { recursive: true })
mkdirSync(join(OUT, ".html"), { recursive: true })

function ff(args, opts = {}) {
  execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", ...args], { stdio: "inherit", ...opts })
}
function dur(file) {
  return Number(
    execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file])
      .toString()
      .trim()
  )
}
function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
}
function readRaw(clip) {
  return JSON.parse(readFileSync(join(RAW, `${clip}.json`), "utf8"))
}
function eventTime(events, key) {
  const [name, nth = "1"] = String(key).split("#")
  return events.filter((e) => e.name === name)[Number(nth) - 1].t
}
function captionText(text) {
  let out = String(text)
  for (const [from, to] of Object.entries(plan.captionReplacements ?? {})) {
    out = out.split(from).join(to)
  }
  return out
}

function findChrome() {
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"]
  const paths = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ]
  const candidates = [...paths, ...names]
  for (const candidate of candidates) {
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
  const htmlFile = join(OUT, ".html", `${name}.html`)
  const png = join(OUT, "cards", `${name}.png`)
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
      `--window-size=${width},${height}`,
      "--default-background-color=00000000",
      `--user-data-dir=${join(OUT, ".chrome-profile")}`,
      `--screenshot=${png}`,
      pathToFileURL(htmlFile).href,
    ],
    { encoding: "utf8", timeout: 120_000 }
  )
  // Some Chrome builds write the screenshot and then exit nonzero on teardown.
  if (!existsSync(png) || statSync(png).size === 0) {
    throw new Error(
      `Chrome could not rasterize ${name} (exit ${shot.status}): ${shot.stderr?.slice(-400)}`
    )
  }
  return png
}

function card(name, { title, subtitle }) {
  const logo =
    LOGO && existsSync(resolve(LOGO))
      ? `<img src="${pathToFileURL(resolve(LOGO)).href}" style="max-height:220px;max-width:520px;object-fit:contain" alt="">`
      : ""
  const html = `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="margin:0;background:transparent">
  <div style="width:${W}px;height:${H}px;background:${BRAND};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:56px;box-sizing:border-box;padding:0 120px;text-align:center">
    ${logo}
    <div style="font:700 92px/1.15 ${FONT};color:#fff;letter-spacing:-.02em">${escapeHtml(title)}</div>
    <div style="font:500 44px/1.3 ${FONT};color:rgba(255,255,255,.86);letter-spacing:-.01em">${escapeHtml(subtitle)}</div>
  </div>
</body></html>`
  return rasterize(`card-${name}`, html, W, H)
}

function caption(file, text) {
  const size = text.length > 58 ? 46 : 54
  const html = `<!doctype html><html><body style="margin:0;background:transparent">
  <div style="width:${W}px;height:${CAP_H}px;display:flex;align-items:center;justify-content:center;box-sizing:border-box;padding:0 70px">
    <div style="font:700 ${size}px/1.22 ${FONT};color:#fff;text-align:center;letter-spacing:-.01em">${escapeHtml(text)}</div>
  </div></body></html>`
  return rasterize(file, html, W, CAP_H)
}

// Cues of a clip: VO file, cue duration, start in the clip video, caption text.
function lines(clip) {
  const raw = readRaw(clip)
  let prevEnd = 0
  return plan.clips[clip].map((cue, i) => {
    const voName = cue.vo ?? `${clip.slice(0, 2)}-${i}`
    const file = join(VO, `${voName}.t.wav`)
    if (!existsSync(file)) throw new Error(`missing VO ${file}`)
    const d = dur(file)
    const want = Math.max(0, eventTime(raw.events, cue.at) - raw.firstFrameOffset) + (cue.off ?? 0)
    const t = Math.max(want, prevEnd + 0.25)
    if (t - want > 0.05) console.warn(`  ${clip} cue ${i} delayed ${(t - want).toFixed(2)}s`)
    prevEnd = t + d
    return { file, t, d, text: captionText(cue.caption ?? cue.text) }
  })
}

// Build one clip video: brand canvas + app take + caption overlays, freeze tail.
function clipVideo(clip) {
  const raw = readRaw(clip)
  const L = lines(clip)
  const inputs = [
    "-f", "lavfi", "-i", `color=c=${BRAND}:s=${W}x${H}:r=${FPS}`,
    "-f", "concat", "-safe", "0", "-i", join(RAW, `${clip}.ffconcat`),
  ]
  const lastEnd = Math.max(...L.map((l) => l.t + l.d))
  const freeze = Math.max(1.5, lastEnd + 0.8 - raw.span)
  let filter = `[1:v]fps=${FPS},scale=${APP_W}:${APP_H}:flags=lanczos,setsar=1,tpad=stop_mode=clone:stop_duration=${freeze.toFixed(2)}[app];[0:v][app]overlay=${APP_X}:${APP_Y}:shortest=1[v0]`
  for (const [i, line] of L.entries()) {
    const png = caption(`${clip}-cap${i}`, line.text)
    inputs.push("-i", png)
    const next = L[i + 1]?.t ?? Number.POSITIVE_INFINITY
    const tb = Math.min(next, line.t + line.d + 0.8)
    filter += `;[v${i}][${i + 2}:v]overlay=0:${CAP_Y}:enable='between(t,${line.t.toFixed(2)},${tb.toFixed(2)})'[v${i + 1}]`
  }
  ff([...inputs, "-filter_complex", filter, "-map", `[v${L.length}]`, ...ENC, join(OUT, "parts", `${clip}.mp4`)])
  console.log("video", clip, dur(join(OUT, "parts", `${clip}.mp4`)).toFixed(1) + "s")
  return L
}

function concat(seq, file) {
  const filter =
    seq.map((_, i) => `[${i}:v]fps=${FPS},setsar=1,format=yuv420p[s${i}]`).join(";") +
    ";" +
    seq.map((_, i) => `[s${i}]`).join("") +
    `concat=n=${seq.length}:v=1:a=0[vout]`
  ff([...seq.flat(), "-filter_complex", filter, "-map", "[vout]", ...ENC, file])
}

// Voice + optional music bed with ducking, normalized to -14 LUFS.
function mux(video, list, file) {
  const D = dur(video)
  const inputs = ["-i", video]
  if (useBed) inputs.push("-stream_loop", "-1", "-i", BGM)
  const firstVo = useBed ? 2 : 1
  const parts = list.map((cue, i) => {
    inputs.push("-i", cue.file)
    return `[${i + firstVo}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(cue.t * 1000)}:all=1[a${i}]`
  })
  const voices = `${list.map((_, i) => `[a${i}]`).join("")}amix=inputs=${list.length}:normalize=0:duration=longest,atrim=0:${D.toFixed(3)},apad=whole_dur=${D.toFixed(3)}`
  const filter = useBed
    ? [
        ...parts,
        `${voices},asplit=2[vo1][vo2]`,
        `[1:a]aresample=48000,atrim=0:${D.toFixed(3)},volume=${BED},afade=t=in:d=1,afade=t=out:st=${(D - 1.5).toFixed(3)}:d=1.5[bed]`,
        `[bed][vo1]sidechaincompress=threshold=0.02:ratio=4:attack=20:release=450[bedd]`,
        `[bedd][vo2]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]`,
      ].join(";")
    : [...parts, `${voices},loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]`].join(";")
  ff([
    ...inputs,
    "-filter_complex", filter,
    "-map", "0:v", "-c:v", "copy",
    "-map", "[aout]", "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
    "-t", D.toFixed(3), "-movflags", "+faststart", file,
  ])
  for (const cue of list) if (cue.t + dur(cue.file) > D) console.warn("voice passes the end:", cue.file)
}

const CARDS = { intro: card("intro", CARD.intro), outro: card("outro", CARD.outro) }
const INTRO_VO = join(VO, "intro.t.wav")
const OUTRO_VO = join(VO, "outro.t.wav")
if (!existsSync(INTRO_VO) || !existsSync(OUTRO_VO)) {
  throw new Error(`missing ${existsSync(INTRO_VO) ? OUTRO_VO : INTRO_VO}`)
}
const INTRO = dur(INTRO_VO) + 1.1
const OUTRO = Math.max(2.5, dur(OUTRO_VO) + 0.9)

const CLIPS = Object.keys(plan.clips)
const L = {}
for (const clip of CLIPS) L[clip] = clipVideo(clip)

// Short cut per clip: the clip plus the outro card.
for (const clip of CLIPS) {
  const part = join(OUT, "parts", `${clip}.mp4`)
  const tmp = join(OUT, "parts", `_${clip}-v.mp4`)
  const main = dur(part)
  concat(
    [
      ["-i", part],
      ["-loop", "1", "-t", OUTRO.toFixed(2), "-framerate", String(FPS), "-i", CARDS.outro],
    ],
    tmp
  )
  mux(tmp, [...L[clip], { file: OUTRO_VO, t: main + 0.25 }], join(OUT, `${clip}.mp4`))
  rmSync(tmp)
  console.log("ok", clip, dur(join(OUT, `${clip}.mp4`)).toFixed(1) + "s")
}

// Long cut: intro card, the plan.long order (optionally trimmed from an event), outro card.
const longSpec = (plan.long ?? CLIPS).map((entry) =>
  typeof entry === "string" ? { clip: entry } : entry
)
const longSeq = [["-loop", "1", "-t", INTRO.toFixed(2), "-framerate", String(FPS), "-i", CARDS.intro]]
const longOffsets = []
let offset = INTRO
for (const spec of longSpec) {
  const part = join(OUT, "parts", `${spec.clip}.mp4`)
  const raw = readRaw(spec.clip)
  const trim = spec.from
    ? Math.max(0, eventTime(raw.events, spec.from) - raw.firstFrameOffset - (spec.pad ?? 0.6))
    : 0
  longSeq.push(trim > 0 ? ["-ss", trim.toFixed(2), "-i", part] : ["-i", part])
  longOffsets.push({ ...spec, offset, trim })
  offset += dur(part) - trim
}
longSeq.push(["-loop", "1", "-t", OUTRO.toFixed(2), "-framerate", String(FPS), "-i", CARDS.outro])
const tmpLong = join(OUT, "parts", "_long-v.mp4")
concat(longSeq, tmpLong)

const longVo = [{ file: INTRO_VO, t: 0.4 }]
for (const entry of longOffsets) {
  for (const line of L[entry.clip]) {
    if (line.t + 1e-6 < entry.trim) continue
    longVo.push({ ...line, t: line.t - entry.trim + entry.offset })
  }
}
longVo.push({ file: OUTRO_VO, t: offset + 0.25 })
mux(tmpLong, longVo, join(OUT, "complete.mp4"))
rmSync(tmpLong)
console.log("ok complete", dur(join(OUT, "complete.mp4")).toFixed(1) + "s")
