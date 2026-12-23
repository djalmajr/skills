import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { startServer } from "../server/server.mjs"
import { openBrowser } from "./browser.mjs"

let server
let browser
before(async () => {
  server = await startServer()
  browser = await openBrowser()
})
after(async () => {
  await browser?.close()
  await server?.stop()
})

test("a reader adds a note, and the page shows it", async () => {
  await browser.open(`${server.url}/?as=reader`)
  await browser.see("#message", "0 note(s)")
  await browser.type("#text", "buy milk")
  await browser.click("#add")
  await browser.see("#notes li", "buy milk")
})

test("the API refuses an empty note", async () => {
  assert.equal((await fetch(`${server.url}/api/notes`, { method: "POST", body: " " })).status, 400)
})
