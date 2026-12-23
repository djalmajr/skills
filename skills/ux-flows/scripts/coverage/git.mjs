// Which files a folder has, and the Git hash of each one as it is on disk.
// Every call uses an argument list, so no path reaches a shell.
import { execFileSync } from "node:child_process"
import { lstatSync } from "node:fs"
import { join } from "node:path"

const MAX_BUFFER = 512 * 1024 * 1024

function git(dir, args, input) {
  // Inside a Git hook these variables point at another repository.
  const env = { ...process.env }
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_PREFIX"]) delete env[name]
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: MAX_BUFFER, stdio: ["pipe", "pipe", "pipe"], env, input })
}

export function isInGit(dir) {
  try {
    return git(dir, ["rev-parse", "--is-inside-work-tree"]).trim() === "true"
  } catch {
    return false
  }
}

/** The commit of the folder, or null before the first one. */
export function commitOf(dir) {
  try {
    return git(dir, ["rev-parse", "--verify", "--quiet", "HEAD"]).trim()
  } catch {
    return null
  }
}

/** Files under `dir`, relative to it: tracked and new ones, without what Git ignores. */
export function listFiles(dir) {
  const names = git(dir, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).split("\0")
  return [...new Set(names)].filter((path) => path !== "" && !/[\r\n]/.test(path) && lstatSync(join(dir, path), { throwIfNoEntry: false })?.isFile()).sort()
}

/** How many files under `dir` differ from the commit. */
export function uncommittedCount(dir) {
  return git(dir, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", "."]).split("\0").filter((line) => /^[ MADRCUT?!]{2} /.test(line)).length
}

/** Map of path to Git hash. The filters of Git apply, so CRLF on disk does not change a hash. */
export function hashFiles(dir, paths) {
  if (paths.length === 0) return new Map()
  const out = git(dir, ["hash-object", "--stdin-paths"], `${paths.map((path) => `./${path}`).join("\n")}\n`).trim().split("\n")
  return new Map(paths.map((path, i) => [path, out[i]]))
}
