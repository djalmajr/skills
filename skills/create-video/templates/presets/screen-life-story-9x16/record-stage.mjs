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
 * stage/clips/; remote URLs are rejected so a take stays offline. A clip that
 * is missing, empty or unreadable fails before the browser launches, and a
 * clip that fails to load or play stops the take with a non-zero exit.
 *
 * Writes, per take:
 *   <out>/<id>-frames/*.jpg   CDP screencast frames (jpeg q95, 1080x1920)
 *   <out>/<id>.ffconcat       frame list with variable durations
 *   <out>/<id>.json           event marks, firstFrameOffset, span
 *   <out>/<id>-final.png      last screen (review only)
 *
 * firstFrameOffset is the capture pre-roll before the plan's time zero; the
 * renderer trims it, so the picture shares the plan's clock.
 */
import { createRequire } from "node:module"
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const __dirname = dirname(fileURLToPath(import.meta.url))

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

// The id names the frame directory that is deleted and recreated under OUT, and
// the still is written where the caller says: keep both inside known roots.
if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(id) || id.includes("..")) {
  throw new Error("--id must be letters, digits, dot, dash or underscore: " + id)
}
const insideCwd = (file) => {
  const rel = relative(process.cwd(), file)
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)
}
if (stillPath && !insideCwd(stillPath)) {
  throw new Error("--still must be a path inside the current directory: " + stillPath)
}

if (!plan.stage) throw new Error(planPath + " has no stage object")
if (!stillPath && (!Number.isFinite(duration) || duration <= 0)) {
  throw new Error("set plan.stage.duration or --duration to the take length in seconds")
}
for (const item of plan.stage.switches ?? []) {
  if (typeof item.src === "string" && /^(https?:)?\/\//i.test(item.src)) {
    throw new Error("remote clip is not allowed: " + item.src + "; put the cut under stage/clips/")
  }
}

// A take whose real clip is absent, unreadable or empty would hide the chat and
// play nothing, so reject it before spending a browser launch. Rehearsal stills
// skip this: they may run before the cuts exist.
if (!stillPath) {
  const stageDir = dirname(stagePath)
  const checked = new Set()
  for (const item of plan.stage.switches ?? []) {
    if (item.show !== "clip") continue
    if (typeof item.src !== "string" || item.src.length === 0) {
      throw new Error('stage switch at ' + item.at + ' has show "clip" without src')
    }
    if (checked.has(item.src)) continue
    checked.add(item.src)
    const file = resolve(stageDir, item.src)
    const rel = relative(stageDir, file)
    if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
      throw new Error("clip " + item.src + " must live under " + stageDir)
    }
    if (!existsSync(file)) throw new Error("missing clip " + item.src + " (" + file + ")")
    try {
      accessSync(file, constants.R_OK)
    } catch {
      throw new Error("unreadable clip " + item.src + " (" + file + ")")
    }
    const stat = statSync(file)
    if (!stat.isFile()) throw new Error("clip is not a file " + item.src + " (" + file + ")")
    if (stat.size === 0) throw new Error("empty clip " + item.src + " (" + file + ")")
  }
}

const { chromium } = createRequire(
  process.env.PLAYWRIGHT_REQUIRE ?? join(__dirname, "package.json")
)("playwright")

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
  const browserErrors = []
  page.on("console", (message) => {
    if (message.type() !== "error") return
    const text = message.text()
    browserErrors.push("console.error: " + text)
    console.log("console.error:", text)
  })
  page.on("pageerror", (err) => {
    browserErrors.push("pageerror: " + err.message)
    console.log("pageerror:", err.message)
  })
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
    const ackErrors = []
    cdp.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
      const file = join(frameDir, String(frames.length).padStart(5, "0") + ".jpg")
      writeFileSync(file, Buffer.from(data, "base64"))
      frames.push({ file, ts: metadata.timestamp })
      await cdp.send("Page.screencastFrameAck", { sessionId }).catch((err) => {
        ackErrors.push(err.message)
      })
    })
    await cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 95,
      maxWidth: 1080,
      maxHeight: 1920,
      everyNthFrame: 1,
    })
    await page.waitForTimeout(400)
    const beforeStart = Date.now()
    // The stage returns its timeline start on Chrome's clock, so the pre-roll
    // (frames captured before the first planned second) is measured without the
    // Node/Chrome clock skew; the renderer trims exactly that offset.
    const reportedStart = await page.evaluate(() => window.startStage())
    const timelineMs = Number.isFinite(Number(reportedStart)) ? Number(reportedStart) : beforeStart
    const deadline = Date.now() + Math.round(duration * 1000)
    const assertTakeHealthy = async () => {
      const failure = await page.evaluate(() =>
        window.__getStageErrors ? window.__getStageErrors()[0] : null
      )
      if (failure) throw new Error(failure.message)
      if (browserErrors.length) throw new Error(browserErrors[0])
    }
    while (Date.now() < deadline) {
      await assertTakeHealthy()
      await page.waitForTimeout(Math.min(100, Math.max(1, deadline - Date.now())))
    }
    await assertTakeHealthy()
    const marks = await page.evaluate(() => window.__getMarks())
    await page.screenshot({ path: join(OUT, id + "-final.png") })
    try {
      await cdp.send("Page.stopScreencast")
    } catch (err) {
      // The frames are already captured; surface the teardown failure but keep
      // the take that they prove.
      console.warn("stopScreencast failed:", err.message)
    }
    await page.waitForTimeout(300)
    await context.close()

    if (ackErrors.length) {
      throw new Error("the screencast stopped acknowledging frames: " + ackErrors[0])
    }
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
          // Seconds of picture captured before the plan's time zero; positive
          // when the take starts late. render.mjs trims this back to zero.
          firstFrameOffset: startTs - timelineMs / 1000,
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
