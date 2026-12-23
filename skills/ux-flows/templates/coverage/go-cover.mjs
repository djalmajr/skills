#!/usr/bin/env node
// Builds a Go program with counters and runs a command that uses it, such as
// an end-to-end suite. Without COVERAGE_DIR it builds the plain program, so
// the same command serves both. A program killed by force writes no counters:
// end it with a signal it handles.
//
//   node go-cover.mjs --package ./cmd/app --variable APP_BINARY [--module <folder>] -- <command> [arguments]
//
// The command finds the program in the variable. Input of the source:
//   { "platform": "...", "format": "gocoverdir", "files": "go" }
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const argv = process.argv.slice(2)
const split = argv.indexOf("--")
const options = {}
for (let i = 0; i < split; i += 2) options[argv[i]] = argv[i + 1]
const command = argv.slice(split + 1)
if (split < 0 || command.length === 0 || !options["--package"] || !options["--variable"] || Object.keys(options).some((name) => !["--package", "--variable", "--module"].includes(name))) {
  console.error("usage: go-cover.mjs --package <package> --variable <name> [--module <folder>] -- <command> [arguments]")
  process.exit(2)
}

const dir = process.env.COVERAGE_DIR
const out = mkdtempSync(join(tmpdir(), "go-cover-"))
try {
  const program = join(out, "program")
  const run = (name, args, extra) => {
    const result = spawnSync(name, args, { stdio: "inherit", ...extra })
    if (result.error) console.error(`${name}: ${result.error.message}`)
    return result.status ?? 1
  }
  const counted = dir ? ["-cover", "-covermode=atomic", "-coverpkg=./..."] : []
  process.exitCode = run("go", ["build", ...counted, "-o", program, options["--package"]], { cwd: resolve(options["--module"] ?? ".") })
  if (process.exitCode === 0) {
    const env = { ...process.env, [options["--variable"]]: program }
    if (dir) {
      env.GOCOVERDIR = join(dir, "go")
      mkdirSync(env.GOCOVERDIR, { recursive: true })
    }
    process.exitCode = run(command[0], command.slice(1), { env })
  }
} finally {
  rmSync(out, { recursive: true, force: true })
}
