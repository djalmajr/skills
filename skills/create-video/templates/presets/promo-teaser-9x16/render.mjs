/**
 * Promo teaser 9:16 — hook card, three cuts, big captions, end card, mix.
 *
 * Cuts the raw recordings produced by the narrated-demo recorder
 * (raw/<clip>.ffconcat + raw/<clip>.json), not a fresh screen capture.
 *
 *   node render.mjs --plan=plan.json --raw=raw --vo=vo --out=out \
 *     --bgm=music/bed.mp3 --brand='#111827'
 *
 * Config (CLI or env): PLAN, RAW_DIR, VO_DIR, OUT_DIR, BGM, BED_DB (a volume
 * expression such as -8dB), BRAND_COLOR, LOGO, CHROME_BIN. Card and caption
 * PNGs are rasterized by Chrome/Chromium headless; ffmpeg does the rest.
 * Nothing here reaches the network, and the picture is never sped up.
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
const RAW = resolve(args.raw ?? process.env.RAW_DIR ?? "raw")
const VO = resolve(args.vo ?? process.env.VO_DIR ?? "vo")
const OUT = resolve(args.out ?? process.env.OUT_DIR ?? "out")
const BRAND = args.brand ?? process.env.BRAND_COLOR ?? plan.brand ?? "#111827"
const LOGO = args.logo ?? process.env.LOGO ?? plan.logo ?? plan.hook?.logo ?? ""
const BED = args.bed ?? process.env.BED_DB ?? plan.bed ?? "-8dB"
const BGM_ARG = args.bgm ?? process.env.BGM
const BGM = BGM_ARG
  ? resolve(BGM_ARG)
  : plan.bgm
    ? resolve(dirname(planPath), plan.bgm)
    : ""
// Whether music is on comes first: --no-bgm must not require a bed to exist.
const useBed = Boolean(BGM) && args["no-bgm"] !== true
if (useBed && !existsSync(BGM)) throw new Error(`missing BGM ${BGM}`)
const CHROME = args.chrome ?? process.env.CHROME_BIN ?? findChrome()

const HOOK = plan.hook ?? {}
const CTA = plan.cta ?? {}
const CUTS = plan.cuts
if (!Array.isArray(CUTS) || CUTS.length < 2) {
  throw new Error("plan.cuts needs at least two cuts")
}

mkdirSync(join(OUT, "cards"), { recursive: true })
mkdirSync(join(OUT, ".html"), { recursive: true })

function ff(argv, opts = {}) {
  execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", ...argv], { stdio: "inherit", ...opts })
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
  if (!existsSync(png) || statSync(png).size === 0) {
    throw new Error(`Chrome could not rasterize ${name} (exit ${shot.status}): ${shot.stderr?.slice(-400)}`)
  }
  return png
}

function logoSrc() {
  const path = LOGO ? resolve(LOGO) : ""
  return path && existsSync(path)
    ? `<img src="${pathToFileURL(path).href}" style="width:150px;height:150px;object-fit:contain" alt="">`
    : ""
}

function hookCard() {
  const html = `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="margin:0;background:${BRAND}">
  <div style="width:${W}px;height:${H}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:56px;padding:0 100px;box-sizing:border-box;color:#fff;text-align:center;font-family:${FONT}">
    ${logoSrc()}
    <div style="font:800 104px/1.08 ${FONT};letter-spacing:-.025em">${escapeHtml(HOOK.text ?? "")}</div>
  </div>
</body></html>`
  return rasterize("hook", html, W, H)
}

function ctaCard() {
  const logo = CTA.logo ?? LOGO
  const logoPath = logo ? resolve(logo) : ""
  const logoHtml =
    logoPath && existsSync(logoPath)
      ? `<img src="${pathToFileURL(logoPath).href}" style="max-height:220px;max-width:520px;object-fit:contain" alt="">`
      : ""
  const subtitle = CTA.subtitle
    ? `<div style="font:500 44px/1.3 ${FONT};color:rgba(255,255,255,.86)">${escapeHtml(CTA.subtitle)}</div>`
    : ""
  const html = `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="margin:0;background:${BRAND}">
  <div style="width:${W}px;height:${H}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:48px;padding:0 120px;box-sizing:border-box;color:#fff;text-align:center;font-family:${FONT}">
    ${logoHtml}
    <div style="font:800 84px/1.12 ${FONT};letter-spacing:-.02em">${escapeHtml(CTA.title ?? "")}</div>
    ${subtitle}
  </div>
</body></html>`
  return rasterize("cta", html, W, H)
}

function caption(file, text) {
  const html = `<!doctype html><html><body style="margin:0;background:transparent">
  <div style="width:${W}px;height:${CAP_H}px;display:flex;align-items:center;justify-content:center;padding:0 60px;box-sizing:border-box">
    <div style="font:800 64px/1.15 ${FONT};color:#fff;text-align:center;letter-spacing:-.015em">${escapeHtml(text)}</div>
  </div></body></html>`
  return rasterize(file, html, W, CAP_H)
}

function voFile(id) {
  const file = join(VO, `${id}.t.wav`)
  if (!existsSync(file)) throw new Error(`missing VO ${file}`)
  return file
}

const HOOK_VO = voFile(HOOK.vo ?? "hook")
const CTA_VO = voFile(CTA.vo ?? "cta")
const HOOK_D = dur(HOOK_VO) + (HOOK.hold ?? 0.8)
const CTA_D = dur(CTA_VO) + (CTA.hold ?? 1.3)

const hookPng = hookCard()
const ctaPng = ctaCard()

// ---- picture ---------------------------------------------------------------
const inputs = ["-loop", "1", "-t", HOOK_D.toFixed(2), "-framerate", String(FPS), "-i", hookPng]
let filter = `[0:v]fps=${FPS},setsar=1,format=yuv420p[s0]`
const cues = [{ file: HOOK_VO, t: 0.3 }]
let t = HOOK_D

CUTS.forEach((cut, i) => {
  const from = Number(cut.from)
  const to = Number(cut.to)
  if (!(to > from)) throw new Error(`cut ${i + 1}: to must be after from`)
  const length = to - from
  const base = i * 3 + 1
  const cap = caption(`cap-${i + 1}`, cut.caption ?? "")
  inputs.push(
    "-f", "lavfi", "-t", String(length), "-i", `color=c=${BRAND}:s=${W}x${H}:r=${FPS}`,
    "-f", "concat", "-safe", "0", "-i", join(RAW, `${cut.clip}.ffconcat`),
    "-i", cap
  )
  filter += `;[${base + 1}:v]fps=${FPS},trim=start=${from}:end=${to},setpts=PTS-STARTPTS,scale=${APP_W}:${APP_H}:flags=lanczos,setsar=1[a${i}]`
  filter += `;[${base}:v][a${i}]overlay=${APP_X}:${APP_Y}:shortest=1[b${i}];[b${i}][${base + 2}:v]overlay=0:${CAP_Y},format=yuv420p,setsar=1[s${i + 1}]`
  cues.push({ file: voFile(cut.vo ?? `cut-${i + 1}`), t: t + 0.25 })
  t += length
})

const ctaInput = CUTS.length * 3 + 1
inputs.push("-loop", "1", "-t", CTA_D.toFixed(2), "-framerate", String(FPS), "-i", ctaPng)
filter += `;[${ctaInput}:v]fps=${FPS},setsar=1,format=yuv420p[s${CUTS.length + 1}]`
cues.push({ file: CTA_VO, t: t + 0.3 })
const D = t + CTA_D
const segments = Array.from({ length: CUTS.length + 2 }, (_, i) => `[s${i}]`).join("")
filter += `;${segments}concat=n=${CUTS.length + 2}:v=1:a=0[vout]`

const silent = join(OUT, "_picture.mp4")
ff([...inputs, "-filter_complex", filter, "-map", "[vout]", ...ENC, silent])

// ---- voice + bed -----------------------------------------------------------
const audioIn = ["-i", silent]
if (useBed) audioIn.push("-stream_loop", "-1", "-i", BGM)
const firstVo = useBed ? 2 : 1
const parts = cues.map((cue, i) => {
  audioIn.push("-i", cue.file)
  return `[${i + firstVo}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(cue.t * 1000)}:all=1[a${i}]`
})
const voices = `${cues.map((_, i) => `[a${i}]`).join("")}amix=inputs=${cues.length}:normalize=0:duration=longest,atrim=0:${D.toFixed(3)},apad=whole_dur=${D.toFixed(3)}`
const audioFilter = useBed
  ? [
      ...parts,
      `${voices},asplit=2[vo1][vo2]`,
      `[1:a]aresample=48000,atrim=0:${D.toFixed(3)},volume=${BED},afade=t=in:d=0.3,afade=t=out:st=${(D - 1.2).toFixed(3)}:d=1.2[bed]`,
      `[bed][vo1]sidechaincompress=threshold=0.03:ratio=3:attack=15:release=300[bedd]`,
      `[bedd][vo2]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]`,
    ].join(";")
  : [...parts, `${voices},loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]`].join(";")

ff([
  ...audioIn,
  "-filter_complex", audioFilter,
  "-map", "0:v", "-c:v", "copy",
  "-map", "[aout]", "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
  "-t", D.toFixed(3), "-movflags", "+faststart", join(OUT, "teaser.mp4"),
])
rmSync(silent)
console.log("ok", join(OUT, "teaser.mp4"), `${dur(join(OUT, "teaser.mp4")).toFixed(1)}s`)
