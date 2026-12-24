// Builds the page with counters, in the measured run itself: so it can never be
// older than the source. A project runs its bundler and its instrumenter here.
// This example has no dependency, so the instrumented text is kept beside the
// source, with the hash of what it was made from, and an old one is refused.
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"

export function buildCounted() {
  const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8")
  const counted = read("page.counted.js")
  const hash = createHash("sha256").update(read("page.js")).digest("hex")
  if (!counted.includes(hash)) throw new Error("page.counted.js was made from another page.js: instrument it again")
  mkdirSync(new URL("built/", import.meta.url), { recursive: true })
  writeFileSync(new URL("built/page.js", import.meta.url), counted)
}
