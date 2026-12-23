// Runs commands of the program, one for each argument, and stands for what an
// agent or a person does in an exploration: node test/walk.mjs "add milk" list
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { used } from "../tools/coverage/report-surface.mjs"

const dir = mkdtempSync(join(tmpdir(), "notes-"))
try {
  for (const line of process.argv.slice(2)) {
    const args = line.split(" ")
    const { status } = spawnSync(process.execPath, [fileURLToPath(new URL("../bin/notes.mjs", import.meta.url)), ...args], { stdio: "inherit", env: { ...process.env, NOTES_FILE: join(dir, "notes.json") } })
    used("command", args[0], status)
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
