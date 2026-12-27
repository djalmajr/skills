// A small driver of a real Chrome, without a dependency. A project uses its
// own tool here (Playwright, e2e, Tear) and the hook browser-hook.mjs.
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { findChrome } from "./chrome.mjs"
import { used } from "../tools/coverage/report-surface.mjs"

const wait = (ms) => new Promise((done) => setTimeout(done, ms))

async function until(what, probe) {
  for (const end = Date.now() + 30_000; Date.now() < end; await wait(50)) {
    const value = await probe().catch(() => null)
    if (value) return value
  }
  throw new Error(`waited too long for ${what}`)
}

export async function openBrowser() {
  const profile = mkdtempSync(join(tmpdir(), "notes-chrome-"))
  const chrome = spawn(findChrome(), ["--headless=new", "--use-mock-keychain", "--no-sandbox", "--disable-gpu", "--no-first-run", "--disable-dev-shm-usage", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" })
  const ended = new Promise((done) => chrome.on("exit", done))
  const close = async () => {
    chrome.kill("SIGKILL")
    await ended
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
  try {
    const portFile = join(profile, "DevToolsActivePort")
    const port = await until("Chrome", async () => existsSync(portFile) && readFileSync(portFile, "utf8").split("\n")[0])
    const target = await until("a page", async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"))
    const socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail })
    const waiting = new Map()
    socket.onmessage = ({ data }) => {
      const { id, result, error } = JSON.parse(data)
      waiting.get(id)?.(error ? Promise.reject(new Error(error.message)) : result)
      waiting.delete(id)
    }
    let last = 0
    const send = (method, params) => new Promise((done, fail) => {
      const id = (last += 1)
      // A navigation may drop the answer to a call that was on its way.
      const timer = setTimeout(() => fail(new Error(`no answer to ${method}`)), 5_000)
      waiting.set(id, (answer) => { clearTimeout(timer); done(answer) })
      socket.send(JSON.stringify({ id, method, params }))
    })
    const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value
    let documents = 0
    /** Counters live in the page: keep them before it goes away. */
    const keep = async () => {
      const counters = await evaluate("globalThis.__coverage__ ?? null")
      if (process.env.COVERAGE_DIR && counters) writeFileSync(join(process.env.COVERAGE_DIR, `page-${process.pid}-${(documents += 1)}.json`), JSON.stringify(counters))
    }
    return {
      async open(url) {
        await keep()
        await send("Page.navigate", { url })
        await until(url, () => evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === "complete"`))
        used("screen", new URL(url).pathname)
      },
      click: (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`),
      type: (selector, text) => evaluate(`document.querySelector(${JSON.stringify(selector)}).value = ${JSON.stringify(text)}`),
      see: (selector, text) => until(`${selector} to show ${text}`, () => evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent === ${JSON.stringify(text)}`)),
      async close() {
        try {
          await keep()
        } finally {
          socket.close()
          await close()
        }
      },
    }
  } catch (err) {
    await close()
    throw err
  }
}
