import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, test } from "node:test"
import { fileURLToPath } from "node:url"
import { used } from "../tools/coverage/report-surface.mjs"

const program = fileURLToPath(new URL("../bin/notes.mjs", import.meta.url))
let dir

function notes(...args) {
  const result = spawnSync(process.execPath, [program, ...args], { encoding: "utf8", env: { ...process.env, NOTES_FILE: join(dir, "notes.json") } })
  used("command", args[0], result.status)
  return result
}

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "notes-")) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test("add keeps a note, and list shows it", () => {
  assert.equal(notes("add", "buy", "milk").stdout, "added note 1\n")
  assert.equal(notes("list").stdout, "buy milk\n")
})

test("add without a text is refused", () => {
  assert.equal(notes("add").status, 2)
})
