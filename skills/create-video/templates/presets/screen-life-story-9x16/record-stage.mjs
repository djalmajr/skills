/**
 * Screen-life story 9:16 — stage recorder.
 *
 * Records the staged phone composition (stage/index.html) in real time: a CDP
 * screencast of the 1080x1920 page, one frame list with variable durations and
 * an event log. The plan drives the stage (conversations, message timings,
 * notifications, reactions, and the switches that play a real UI clip inside
 * the phone). Nothing is sped up; the renderer cuts or freezes the picture.
 *
 *   node record-stage.mjs --plan=plan.json --id=stage-take --out=raw
 *   node record-stage.mjs --plan=plan.json --still=probes/stage.png --at=6.2
 *
 * Config (CLI or env): PLAN, STAGE_HTML, STAGE_ID, RAW_DIR, DURATION (defaults
 * to plan.stage.duration), PLAYWRIGHT_REQUIRE, PLAYWRIGHT_CHANNEL, LOCALE,
 * TZ_ID. Real UI clips named by the plan live next to the stage page, under
 * stage/clips/; remote URLs are rejected so a take stays offline.
 *
 * Writes, per take:
 *   <out>/<id>-frames/*.jpg   CDP screencast frames (jpeg q95, 1080x1920)
 *   <out>/<id>.ffconcat       frame list with variable durations
 *   <out>/<id>.json           event marks, firstFrameOffset, span
 *   <out>/<id>-final.png      last screen (review only)
 */
import { createRequire } from "node:module"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const require = createRequire(
  process.env.PLAYWRIGHT_REQUIRE ?? join(__dirname, "package.json")
)
const { chromium } = require("playwright")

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
const stagePath = resolve(
  args.stage ?? process.env.STAGE_HTML ?? join(__dirname, "stage/index.html")
)
const id = String(args.id ?? process.env.STAGE_ID ?? "stage-take")
const OUT = resolve(args.out ?? process.env.RAW_DIR ?? "raw")
const duration = Number(args.duration ?? process.env.DURATION ?? plan.stage?.duration)
const stillPath = args.still ? resolve(String(args.still)) : ""
const stillAt = Number(args.at ?? 0)

if (!plan.stage) throw new Error(planPath + " has no stage object")
if (!stillPath && (!Number.isFinite(duration) || duration <= 0)) {
  throw new Error("set plan.stage.duration or --duration to the take length in seconds")
}
for (const item of plan.stage.switches ?? []) {
  if (typeof item.src === "string" && /^(https?:)?\/\//i.test(item.src)) {
    throw new Error("remote clip is not allowed: " + item.src + "; put the cut under stage/clips/")
  }
}

const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL ?? "chrome",
  args: [
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    "--disable-features=MacAppCodeSignClone",
  ],
})
try {
  const context = await browser.newContext({
    viewport: { width: 1080, height: 1920 },
    deviceScaleFactor: 1,
    locale: process.env.LOCALE ?? "pt-BR",
    timezoneId: process.env.TZ_ID ?? "America/Sao_Paulo",
  })
  const page = await context.newPage()
  page.on("console", (message) => {
    if (message.type() === "error") console.log("console.error:", message.text())
  })
  page.on("pageerror", (err) => console.log("pageerror:", err.message))
  await page.addInitScript((value) => {
    window.__STAGE__ = value
  }, plan)
  await page.goto(pathToFileURL(stagePath).href, { waitUntil: "load" })
  await page.waitForFunction(() => window.__stageReady === true, null, { timeout: 15_000 })

  if (stillPath) {
    await page.evaluate((seconds) => window.setStageTime(Number(seconds)), stillAt)
    mkdirSync(dirname(stillPath), { recursive: true })
    await page.screenshot({ path: stillPath })
    console.log("ok still " + stillPath + " at " + stillAt + "s")
    await context.close()
  } else {
    mkdirSync(OUT, { recursive: true })
    const frameDir = join(OUT, id + "-frames")
    rmSync(frameDir, { recursive: true, force: true })
    mkdirSync(frameDir, { recursive: true })

    const cdp = await context.newCDPSession(page)
    const frames = []
    cdp.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
      const file = join(frameDir, String(frames.length).padStart(5, "0") + ".jpg")
      writeFileSync(file, Buffer.from(data, "base64"))
      frames.push({ file, ts: metadata.timestamp })
      await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {})
    })
    await cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 95,
      maxWidth: 1080,
      maxHeight: 1920,
      everyNthFrame: 1,
    })
    await page.waitForTimeout(400)
    const t0 = Date.now()
    await page.evaluate(() => window.startStage())
    await page.waitForTimeout(Math.round(duration * 1000))
    const marks = await page.evaluate(() => window.__getMarks())
    await page.screenshot({ path: join(OUT, id + "-final.png") })
    await cdp.send("Page.stopScreencast").catch(() => {})
    await page.waitForTimeout(300)
    await context.close()

    if (frames.length < 2) throw new Error("the screencast produced fewer than two frames")
    const startTs = frames[0].ts
    const rel = (file) => relative(OUT, file).split(sep).join("/")
    const lines = ["ffconcat version 1.0"]
    frames.forEach((frame, index) => {
      const next = frames[index + 1]?.ts ?? frame.ts + 0.5
      lines.push("file '" + rel(frame.file) + "'", "duration " + (next - frame.ts).toFixed(4))
    })
    lines.push("file '" + rel(frames.at(-1).file) + "'")
    writeFileSync(join(OUT, id + ".ffconcat"), lines.join("\n") + "\n")
    writeFileSync(
      join(OUT, id + ".json"),
      JSON.stringify(
        {
          id,
          events: marks,
          firstFrameOffset: startTs - t0 / 1000,
          frames: frames.length,
          span: frames.at(-1).ts - startTs,
        },
        null,
        2
      )
    )
    console.log(
      JSON.stringify({
        id,
        frames: frames.length,
        span: (frames.at(-1).ts - startTs).toFixed(2),
        marks: marks.length,
      })
    )
  }
} finally {
  await browser.close()
}
