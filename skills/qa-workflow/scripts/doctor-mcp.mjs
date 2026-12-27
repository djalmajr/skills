// The e2e MCP server, for doctor.mjs: where each harness registers it, whether
// the registration has a documented form, and, only when the user asks, whether
// it answers. A registration is text of the project: nothing in it is run or
// printed. What is started is the installed e2e package, with the Node of the
// PATH of this check, a short list of variables, and no value of the project.
import { spawn } from "node:child_process"
import { accessSync, constants, existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile()
const has = (list) => Array.isArray(list) && list.includes("e2e")
const isInside = (dir, path) => path === dir || path.startsWith(dir.endsWith(sep) ? dir : dir + sep)
const real = (path) => {
  try { return realpathSync(path) } catch { return path }
}

/**
 * The folder and the ones above it, up to the top of its repository. A home
 * folder kept in Git is not the repository of the projects inside it.
 */
export function upwards(dir) {
  const out = [dir]
  while (!existsSync(join(out.at(-1), ".git"))) {
    const above = dirname(out.at(-1))
    if (above === out.at(-1)) return [dir] // not in a repository
    out.push(above)
  }
  return out.length > 1 && real(out.at(-1)) === real(homedir()) ? [dir] : out
}

/** Where each harness keeps the files of the user; a variable moves them. */
export function userPlaces(env = process.env) {
  const home = homedir()
  const place = (variable, usual, name) => (env[variable] ? { dir: env[variable], label: "$" + variable } : { dir: join(home, usual), label: "~/" + (name ?? usual) })
  const claude = place("CLAUDE_CONFIG_DIR", ".claude")
  const openCode = env.XDG_CONFIG_HOME ? { dir: join(env.XDG_CONFIG_HOME, "opencode"), label: "$XDG_CONFIG_HOME/opencode" } : { dir: join(home, ".config/opencode"), label: "~/.config/opencode" }
  return {
    claude,
    claudeState: env.CLAUDE_CONFIG_DIR ? { path: join(claude.dir, ".claude.json"), label: claude.label + "/.claude.json" } : { path: join(home, ".claude.json"), label: "~/.claude.json" },
    codex: place("CODEX_HOME", ".codex"),
    cursor: { dir: join(home, ".cursor"), label: "~/.cursor" },
    openCode: [openCode, ...(env.OPENCODE_CONFIG_DIR ? [{ dir: env.OPENCODE_CONFIG_DIR, label: "$OPENCODE_CONFIG_DIR" }] : [])],
    openCodeFile: env.OPENCODE_CONFIG,
    pi: place("PI_CODING_AGENT_DIR", ".pi/agent"),
  }
}

/** JSON, also with comments and trailing commas. */
function parseJson(text) {
  try { return JSON.parse(text) } catch { /* it may have comments */ }
  const plain = text.replace(/^\uFEFF/, "").replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (all, string) => string ?? " ")
  return JSON.parse(plain.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (all, string) => string ?? ""))
}

/** The e2e table of a Codex file: only command, args, cwd, whether it has env, and enabled. */
function parseCodex(text) {
  const tables = text.split(/^(?=[ \t]*\[)/m)
  const table = (name) => tables.find((part) => part.replace(/["']/g, "").trimStart().startsWith("[" + name + "]"))
  const mine = table("mcp_servers.e2e")
  if (!mine) {
    // Another way to write the same table, such as an inline one.
    const code = text.replace(/^[ \t]*#.*$/gm, "")
    if (/mcp_servers/.test(code) && /^[^=\n]*\be2e\b/m.test(code)) throw new Error("a form this does not read")
    return undefined
  }
  const strings = (source) => [...source.matchAll(/"((?:\\.|[^"\\])*)"|'([^']*)'/g)].map((m) => (m[1] === undefined ? m[2] : JSON.parse('"' + m[1] + '"')))
  const list = mine.match(/^[ \t]*args\s*=\s*\[((?:"(?:\\.|[^"\\])*"|'[^']*'|[^\]"'])*)\]/m)
  return {
    command: strings(mine.match(/^[ \t]*command\s*=(.*)$/m)?.[1] ?? "")[0],
    args: list ? strings(list[1]) : /^[ \t]*args\s*=/m.test(mine) ? null : [],
    cwd: /^[ \t]*cwd\s*=/m.test(mine) ? "set" : undefined,
    env: /^[ \t]*env\s*=/m.test(mine) || table("mcp_servers.e2e.env") ? { set: "" } : undefined,
    enabled: !/^[ \t]*enabled\s*=\s*false/m.test(mine),
  }
}

const inServers = (config) => config?.mcpServers?.e2e
function inOpenCode(config) {
  const entry = config?.mcp?.servers?.e2e ?? config?.mcp?.e2e
  if (!isRecord(entry) || !Array.isArray(entry.command)) return entry
  return { ...entry, command: entry.command[0], args: entry.command.slice(1), env: entry.environment }
}

/**
 * Every registration of the server in the files of these folders and of the
 * user, and the files that could not be read. `off` is the file where the user
 * turned it off.
 */
export function registrations(root, folders) {
  const user = userPlaces()
  const found = []
  const unread = []
  const read = (path, label, parse = parseJson) => {
    try {
      return isFile(path) ? parse(readFileSync(path, "utf8")) : undefined
    } catch {
      unread.push(label)
    }
  }
  const add = (label, dir, entry, off = null) => {
    if (entry === undefined || entry === null) return
    const mine = isRecord(entry) ? entry : {}
    found.push({ place: label, dir, command: mine.command, args: mine.args ?? [], cwd: mine.cwd, hasEnv: isRecord(mine.env) && Object.keys(mine.env).length > 0, off: mine.enabled === false || mine.disabled === true ? label : off })
  }
  const state = read(user.claudeState.path, user.claudeState.label)
  const projects = folders.flatMap((dir) => [...new Set([dir, real(dir)])].map((path) => state?.projects?.[path])).filter(isRecord)
  const settings = [
    ...folders.flatMap((dir) => [".claude/settings.local.json", ".claude/settings.json"].map((name) => [join(dir, name), relative(root, join(dir, name))])),
    [join(user.claude.dir, "settings.json"), user.claude.label + "/settings.json"],
  ]
  const rejected = settings.find(([path, label]) => has(read(path, label)?.disabledMcpjsonServers))?.[1] ?? (projects.some((project) => has(project.disabledMcpjsonServers)) ? user.claudeState.label : null)

  for (const dir of folders) {
    const each = (name, pick, off, parse) => add(relative(root, join(dir, name)), dir, pick(read(join(dir, name), relative(root, join(dir, name)), parse)), off)
    each(".mcp.json", inServers, rejected)
    each(".cursor/mcp.json", inServers)
    each(".pi/mcp.json", inServers)
    for (const name of ["opencode.json", "opencode.jsonc", ".opencode/opencode.json", ".opencode/opencode.jsonc"]) each(name, inOpenCode)
    each(".codex/config.toml", (entry) => entry, null, parseCodex)
  }
  const ofUser = (place, name, pick, parse) => add(place.label + "/" + name, null, pick(read(join(place.dir, name), place.label + "/" + name, parse)))
  add(user.claudeState.label, null, projects.map(inServers).find(Boolean) ?? inServers(state), projects.some((project) => has(project.disabledMcpServers)) ? user.claudeState.label : null)
  ofUser(user.codex, "config.toml", (entry) => entry, parseCodex)
  ofUser(user.cursor, "mcp.json", inServers)
  for (const place of user.openCode) for (const name of ["opencode.json", "opencode.jsonc"]) ofUser(place, name, inOpenCode)
  if (user.openCodeFile) add("$OPENCODE_CONFIG", null, inOpenCode(read(user.openCodeFile, "$OPENCODE_CONFIG")))
  ofUser(user.pi, "mcp.json", inServers)
  return { found, unread: [...new Set(unread)] }
}

const launchers = [["npx", "-y"], ["npx", "--yes"], ["npx"], ["pnpm", "exec"], ["yarn", "exec"], ["bunx"]]
const PINNED = /^e2e@(\d+\.\d+\.\d+(?:-(?:alpha|beta|rc|next|canary)(?:\.\d+)*)?)$/

/**
 * A registration in one of the forms the e2e documentation has, else null.
 * `text` is the command without the values of its options: they are of the
 * project, and stay in its file.
 */
export function documentedForm({ command, args, cwd }) {
  if (cwd !== undefined || !Array.isArray(args)) return null
  const words = [command, ...args]
  if (!words.every((word) => typeof word === "string" && word !== "" && !/[\0-\x1f\x7f]/.test(word))) return null
  const launcher = launchers.find((form) => form.every((word, i) => words[i] === word))
  if (!launcher) return null
  const [name, mode, ...rest] = words.slice(launcher.length)
  const version = name?.match(PINNED)?.[1]
  if ((name !== "e2e" && !version) || mode !== "mcp") return null
  const text = [...launcher, name, "mcp"]
  const options = []
  while (rest.length) {
    const [option, joined] = rest[0].startsWith("--") && rest[0].includes("=") ? [rest[0].slice(0, rest[0].indexOf("=")), rest[0].slice(rest[0].indexOf("=") + 1)] : [rest[0]]
    rest.shift()
    if (option === "--headed" && joined === undefined) {
      options.push(option)
      text.push(option)
      continue
    }
    const value = joined ?? rest.shift()
    const isValid = {
      "--config": (path) => !isAbsolute(path) && !path.split(/[\\/]/).includes(".."),
      "--target": () => true,
      "--max-sessions": (n) => /^\d{1,2}$/.test(n) && Number(n) >= 1 && Number(n) <= 16,
    }[option]
    if (!isValid || !value || value.startsWith("-") || !isValid(value)) return null
    options.push(option, value)
    text.push(option, "<" + option.slice(2) + ">")
  }
  return { launcher: launcher[0], version, options, text: text.join(" ") }
}

/** The e2e package a folder uses, with the program it declares, or null. */
export function installedE2E(dir) {
  for (const folder of upwards(dir)) {
    const place = join(folder, "node_modules/e2e")
    if (!isFile(join(place, "package.json"))) continue
    try {
      const { name, version, bin } = JSON.parse(readFileSync(join(place, "package.json"), "utf8"))
      const program = realpathSync(join(place, typeof bin === "string" ? bin : bin.e2e))
      if (name === "e2e" && isFile(program) && isInside(realpathSync(place), program)) return { program, version: String(version) }
    } catch { /* it is not a package with a program */ }
    return null
  }
  return null
}

/** The folders of the PATH that are not of the project. */
function trustedPath(top) {
  return (process.env.PATH ?? "").split(delimiter).filter((dir) => isAbsolute(dir) && !isInside(real(top), real(dir)))
}

function findIn(dirs, name) {
  const names = process.platform === "win32" ? [name + ".exe", name + ".cmd"] : [name]
  return dirs.flatMap((dir) => names.map((file) => join(dir, file))).filter((path) => {
    try {
      accessSync(path, constants.X_OK)
      return isFile(path)
    } catch { return false }
  })
}

/** A link in a folder outside may still lead into the project. */
const findTrusted = (name, top) => findIn(trustedPath(top), name).find((path) => !isInside(real(top), real(path)))

/** Where a launcher is: null when it can be trusted, else what to say of it. */
export function launcherProblem(name, top) {
  if (findTrusted(name, top)) return null
  const [other] = findIn((process.env.PATH ?? "").split(delimiter).filter(Boolean).map((dir) => resolve(dir)), name)
  if (!other) return { isKnown: true, text: "registered, but " + name + " is not on the PATH" }
  return { isKnown: false, text: "registered; not checked: the only " + name + " on the PATH is " + (isInside(real(top), real(other)) ? "inside the project" : "in a folder given by a relative path") }
}

const PASSED = ["HOME", "USERPROFILE", "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL", "SYSTEMROOT", "APPDATA", "LOCALAPPDATA"]
const SIGNALS = { SIGHUP: 1, SIGINT: 2, ...(process.platform === "win32" ? {} : { SIGQUIT: 3 }), SIGTERM: 15 }
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

/** How long to wait for an answer, in seconds, with a limit whatever is asked. */
export const waitSeconds = (asked) => Math.min(Number(asked) || 30, 120)

/**
 * Whether a process of the group still runs, from the texts of /proc/<pid>/stat.
 * One that ended and that nobody collected (Z) does not. When no text is of the
 * group, nothing is known, and it counts as running.
 */
export function runsInGroup(stats, group) {
  // The name comes in parentheses and may have any character: the fields follow the last one.
  const states = stats.map((text) => text.slice(text.lastIndexOf(")") + 1).trim().split(/\s+/)).filter((fields) => Number(fields[2]) === group).map(([state]) => state)
  return states.length === 0 || states.some((state) => state !== "Z" && state !== "X")
}

function readStats() {
  try {
    return readdirSync("/proc").filter((name) => /^\d+$/.test(name)).flatMap((pid) => {
      try { return [readFileSync("/proc/" + pid + "/stat", "utf8")] } catch { return [] } // it ended just now
    })
  } catch { return [] }
}

/** The server and all it starts are one process group: signal it, wait for all of it, then force it. */
function group(child) {
  const alone = process.platform === "win32"
  let isOver = false // its number may be of another program from then on: no more signals
  const signal = (name) => {
    if (isOver) return false
    try { return alone ? child.kill(name) : process.kill(-child.pid, name) } catch { return false }
  }
  const isEmpty = () => (alone ? child.exitCode !== null || child.signalCode !== null : !signal(0) || (process.platform === "linux" && !runsInGroup(readStats(), child.pid)))
  const becomesEmpty = async (ms) => {
    for (const end = Date.now() + ms; !isEmpty(); await wait(25)) if (Date.now() > end) return false
    isOver = true
    return true
  }
  return {
    force: () => signal("SIGKILL"),
    async end() {
      signal("SIGTERM")
      if (await becomesEmpty(2000)) return true
      signal("SIGKILL")
      return becomesEmpty(2000)
    },
  }
}

/**
 * Starts the installed server and asks for its name. Resolves to the reason it
 * is not good, or null, when nothing it started is left; never with its text,
 * which may quote a secret.
 */
export async function askServer({ program, options }, cwd, top) {
  const seconds = waitSeconds(process.env.UX_FLOWS_MCP_TIMEOUT)
  const env = { PATH: trustedPath(top).join(delimiter) }
  for (const name of PASSED) if (process.env[name] !== undefined) env[name] = process.env[name]
  const child = spawn(findTrusted("node", top) ?? process.execPath, [program, "mcp", ...options], { cwd, env, stdio: ["pipe", "pipe", "ignore"], detached: process.platform !== "win32" })
  const mine = group(child)
  let stopping = false
  const handlers = Object.entries(SIGNALS).map(([name, number]) => [name, async () => {
    if (stopping) mine.force() // asked twice: do not wait
    else {
      stopping = true
      if (child.pid) await mine.end()
    }
    process.exit(128 + number)
  }])
  const last = () => { if (child.pid) mine.force() }
  for (const [name, handler] of handlers) process.on(name, handler)
  process.on("exit", last)

  const reason = await new Promise((done) => {
    const timer = setTimeout(() => done("did not answer in " + seconds + " s"), seconds * 1000)
    const finish = (text) => { clearTimeout(timer); done(text) }
    child.on("error", (error) => finish("did not start (" + error.code + ")"))
    child.on("close", (code, signal) => finish("ended with " + (signal ?? "exit " + code) + " before it answered"))
    child.stdin.on("error", () => {})
    let out = ""
    child.stdout.on("data", (data) => {
      const lines = (out + data).split("\n")
      out = lines.pop().slice(0, 1_000_000)
      for (const line of lines) {
        let answer
        try { answer = JSON.parse(line) } catch { continue }
        if (answer?.id === 1) return finish(isRecord(answer.result?.serverInfo) ? null : "answered with an error")
      }
    })
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "qa-workflow-doctor", version: "1" } } }) + "\n")
  })
  const ended = child.pid === undefined || (await mine.end())
  for (const stream of [child.stdin, child.stdout]) stream?.destroy()
  if (!stopping) for (const [name, handler] of handlers) process.off(name, handler)
  process.off("exit", last)
  return { reason, left: ended ? null : child.pid }
}
