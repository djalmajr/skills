// Walks one journey as one persona. It stands for what an agent or a person
// does in an exploration: node test/walk.mjs <admin|reader>
import { startServer } from "../server/server.mjs"
import { openBrowser } from "./browser.mjs"

const as = process.argv[2]
const server = await startServer()
const browser = await openBrowser()
try {
  await browser.open(`${server.url}${as === "admin" ? "/admin" : "/"}?as=${as}`)
  await browser.see("#message", "0 note(s)")
  await browser.type("#text", "old note")
  await browser.click("#add")
  await browser.see("#message", "1 note(s)")
  if (as === "admin") {
    await browser.click("#notes button")
    await browser.see("#message", "0 note(s)")
  }
} finally {
  await browser.close()
  await server.stop()
}
