/**
 * Narrated demo 9:16 — recorder.
 *
 * Product-neutral: base URL, storage state, off-camera preparation, the steps,
 * the "answer arrived" predicate and the confirm step all live in the scenario
 * module (see scenario.example.mjs).
 *
 *   node record.mjs 01-overview --scenario=./scenario.mjs
 *   BASE_URL=http://127.0.0.1:3000 STORAGE_STATE=state.json node record.mjs 01-overview
 *
 * Playwright is resolved from PLAYWRIGHT_REQUIRE (a package.json or a
 * node_modules directory), otherwise from this folder's package.json.
 *
 * Writes, per clip:
 *   raw/<id>-frames/*.jpg   CDP screencast frames (jpeg q92, max 2000 px)
 *   raw/<id>.ffconcat       frame list with variable durations
 *   raw/<id>.json           event log, transcript, firstFrameOffset, span
 *   raw/<id>-final.png      last screen (review only)
 */
import { createRequire } from "node:module"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const require = createRequire(
  process.env.PLAYWRIGHT_REQUIRE ?? join(__dirname, "package.json")
)
const { chromium } = require("playwright")

const DEFAULTS = {
  viewport: { width: 405, height: 720 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: false,
  locale: "pt-BR",
  timezoneId: "America/Sao_Paulo",
  slowMo: 40,
  channel: "chrome",
  launchArgs: ["--force-device-scale-factor=2"],
  screencast: { format: "jpeg", quality: 92, maxWidth: 2000, maxHeight: 2000, everyNthFrame: 1 },
  typeDelayMs: 75,
  moveMs: 350,
  clickMs: 500,
  answerTimeoutMs: 30_000,
  pollMs: 500,
  leadInMs: 1500,
  afterAnswerMs: 3500,
  afterAppliedMs: 3500,
  tailMs: 1500,
  tapSizePx: 44,
  tapColor: "rgba(0,91,199,.28)",
  tapBorder: "rgba(0,91,199,.75)",
  outDir: "raw",
}
const num = (name, fallback) => {
  const raw = process.env[name]
  return raw === undefined || raw === "" ? fallback : Number(raw)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Branded Chrome clones its app on launch; killed Chrome leaves the clone under
// X/com.google.Chrome.code_sign_clone. Merge into an existing
// --disable-features argument: two of them do not combine.
function mergeChromeArgs(args = []) {
  const feature = "MacAppCodeSignClone"
  const index = args.findIndex((arg) => arg.startsWith("--disable-features="))
  if (index === -1) return [...args, `--disable-features=${feature}`]
  const names = args[index]
    .slice("--disable-features=".length)
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean)
  if (!names.includes(feature)) names.push(feature)
  const merged = args.slice()
  merged[index] = `--disable-features=${names.join(",")}`
  return merged
}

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
const id = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? args.clip
if (!id || typeof id !== "string") {
  throw new Error("usage: node record.mjs <clip-id> --scenario=./scenario.mjs")
}
const scenarioPath = resolve(args.scenario ?? process.env.SCENARIO ?? "scenario.mjs")
const scenario = (await import(pathToFileURL(scenarioPath).href)).default
if (!scenario) throw new Error(`${scenarioPath} has no default export`)

const stepList = scenario.steps?.[id] ?? (Array.isArray(scenario.steps) ? scenario.steps : null)
if (!Array.isArray(stepList) || stepList.length === 0) {
  throw new Error(`no steps for clip "${id}" in ${scenarioPath}`)
}
if (typeof scenario.answerArrived !== "function") {
  throw new Error("scenario must export answerArrived(ctx)")
}

const envViewport = process.env.VIEWPORT
  ? {
      width: Number(process.env.VIEWPORT.split("x")[0]),
      height: Number(process.env.VIEWPORT.split("x")[1]),
    }
  : null
const cfg = {
  ...DEFAULTS,
  ...scenario,
  viewport: envViewport ?? scenario.viewport ?? DEFAULTS.viewport,
  baseUrl: process.env.BASE_URL ?? scenario.baseUrl,
  storageState: process.env.STORAGE_STATE ?? scenario.storageState,
  locale: process.env.LOCALE ?? scenario.locale ?? DEFAULTS.locale,
  timezoneId: process.env.TZ_ID ?? scenario.timezoneId ?? DEFAULTS.timezoneId,
  slowMo: num("SLOW_MO", scenario.slowMo ?? DEFAULTS.slowMo),
  deviceScaleFactor: num(
    "DEVICE_SCALE_FACTOR",
    scenario.deviceScaleFactor ?? DEFAULTS.deviceScaleFactor
  ),
  typeDelayMs: num("TYPE_DELAY_MS", scenario.typeDelayMs ?? DEFAULTS.typeDelayMs),
  outDir: process.env.OUT_DIR ?? scenario.outDir ?? DEFAULTS.outDir,
}
if (!scenario.ui?.input || !scenario.ui?.send || !scenario.ui?.confirm) {
  throw new Error("scenario.ui needs input, send and confirm helpers")
}
if (!cfg.baseUrl) throw new Error("scenario.baseUrl or BASE_URL is required")
if (!cfg.storageState) throw new Error("scenario.storageState or STORAGE_STATE is required")

const outDir = resolve(cfg.outDir)
mkdirSync(outDir, { recursive: true })
const frameDir = join(outDir, `${id}-frames`)
rmSync(frameDir, { recursive: true, force: true })
mkdirSync(frameDir, { recursive: true })

const browser = await chromium.launch({
  channel: cfg.channel,
  slowMo: cfg.slowMo,
  args: mergeChromeArgs(cfg.launchArgs),
})
const context = await browser.newContext({
  storageState: cfg.storageState,
  viewport: cfg.viewport,
  deviceScaleFactor: cfg.deviceScaleFactor,
  isMobile: cfg.isMobile,
  hasTouch: cfg.hasTouch,
  locale: cfg.locale,
  timezoneId: cfg.timezoneId,
})
await context.addInitScript(
  ({ size, color, border }) => {
    addEventListener(
      "pointerdown",
      (e) => {
        const dot = document.createElement("div")
        Object.assign(dot.style, {
          position: "fixed",
          left: `${e.clientX - size / 2}px`,
          top: `${e.clientY - size / 2}px`,
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: "50%",
          background: color,
          border: `2px solid ${border}`,
          zIndex: 2147483647,
          pointerEvents: "none",
          transition: "transform .5s ease-out, opacity .5s ease-out",
        })
        document.documentElement.appendChild(dot)
        requestAnimationFrame(() => {
          dot.style.transform = "scale(1.6)"
          dot.style.opacity = "0"
        })
        setTimeout(() => dot.remove(), 700)
      },
      true
    )
  },
  { size: cfg.tapSizePx, color: cfg.tapColor, border: cfg.tapBorder }
)

const page = await context.newPage()
const cdp = await context.newCDPSession(page)
const dialog = () => scenario.dialog({ page })
const world = { page, dialog, tap, sleep, scenario, cfg }

async function tap(locator) {
  const box = await locator.boundingBox()
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForTimeout(cfg.moveMs)
  await locator.click()
  await page.waitForTimeout(cfg.clickMs)
}

// Always land on the scenario's base URL; prepare is optional and may navigate further.
await page.goto(cfg.baseUrl, { waitUntil: "networkidle" })
if (typeof scenario.prepare === "function") {
  await scenario.prepare(world)
}

const frames = []
cdp.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
  const file = join(frameDir, `${String(frames.length).padStart(5, "0")}.jpg`)
  writeFileSync(file, Buffer.from(data, "base64"))
  frames.push({ file, ts: metadata.timestamp })
  await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {})
})

await cdp.send("Page.startScreencast", cfg.screencast)
let t0 = Date.now()
const events = []
const mark = (name, extra = {}) => events.push({ name, t: (Date.now() - t0) / 1000, ...extra })

mark("start")
await page.waitForTimeout(cfg.leadInMs)

for (const step of stepList) {
  const input = scenario.ui.input({ page, dialog })
  await tap(input)
  mark("type", { text: step.ask })
  await input.pressSequentially(step.ask, { delay: cfg.typeDelayMs })
  await page.waitForTimeout(400)

  const prev =
    typeof scenario.answerCount === "function"
      ? await scenario.answerCount({ page, dialog })
      : 0
  await tap(scenario.ui.send({ page, dialog }))
  mark("sent")

  let arrived = false
  for (let waited = 0; waited <= cfg.answerTimeoutMs; waited += cfg.pollMs) {
    await page.waitForTimeout(cfg.pollMs)
    if (await scenario.answerArrived({ page, dialog, step, prev })) {
      arrived = true
      break
    }
  }
  if (!arrived) throw new Error(`answer did not arrive within ${cfg.answerTimeoutMs} ms`)
  mark("answered")
  await page.waitForTimeout(cfg.afterAnswerMs)

  if (step.confirm) {
    if (typeof scenario.applied !== "function") {
      throw new Error("step.confirm needs scenario.applied({ page, dialog, before })")
    }
    const before =
      typeof scenario.answerCount === "function"
        ? await scenario.answerCount({ page, dialog })
        : 0
    await tap(scenario.ui.confirm({ page, dialog }))
    mark("confirmed")
    let done = false
    for (let waited = 0; waited <= cfg.answerTimeoutMs; waited += cfg.pollMs) {
      await page.waitForTimeout(cfg.pollMs)
      if (await scenario.applied({ page, dialog, before })) {
        done = true
        break
      }
    }
    if (!done) throw new Error(`confirm did not apply within ${cfg.answerTimeoutMs} ms`)
    mark("applied")
    await page.waitForTimeout(cfg.afterAppliedMs)
  }
}

await page.waitForTimeout(cfg.tailMs)
mark("end")
await page.screenshot({ path: join(outDir, `${id}-final.png`) })
const transcript =
  typeof scenario.transcript === "function"
    ? await scenario.transcript({ page, dialog }).catch(() => "")
    : ""
await cdp.send("Page.stopScreencast").catch(() => {})
await page.waitForTimeout(300)
await context.close()
await browser.close()

if (!frames.length) throw new Error("screencast captured no frames")

// ffconcat with variable durations; t=0 is the "start" mark.
const startTs = frames[0].ts
const lines = ["ffconcat version 1.0"]
frames.forEach((frame, i) => {
  const next = frames[i + 1]?.ts ?? frame.ts + 0.5
  lines.push(`file '${relative(outDir, frame.file)}'`, `duration ${(next - frame.ts).toFixed(4)}`)
})
lines.push(`file '${relative(outDir, frames.at(-1).file)}'`)
writeFileSync(join(outDir, `${id}.ffconcat`), lines.join("\n") + "\n")
writeFileSync(
  join(outDir, `${id}.json`),
  JSON.stringify(
    {
      id,
      events,
      transcript,
      firstFrameOffset: startTs - t0 / 1000,
      frames: frames.length,
      span: frames.at(-1).ts - startTs,
    },
    null,
    2
  )
)
console.log(JSON.stringify({ id, events }))
