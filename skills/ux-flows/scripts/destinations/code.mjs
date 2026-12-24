// Reads JavaScript and TypeScript as text. It never runs it, and says when it is in doubt.

/**
 * Two copies of the text with the same length: `text` without the comments, and
 * `code` also without what is inside strings. `isWhole` is false when a string
 * or a comment does not end: what follows cannot be trusted.
 */
export function lex(source) {
  const text = source.split("")
  const code = source.split("")
  let isWhole = true
  let before = "" // the last character of code that is not a space
  let word = ""
  const blank = (list, from, to) => { for (let i = from; i < to; i++) if (list[i] !== "\n") list[i] = " " }
  for (let i = 0; i < source.length; ) {
    const c = source[i]
    const two = source.slice(i, i + 2)
    if (two === "//" || two === "/*") {
      const end = two === "//" ? source.indexOf("\n", i) : source.indexOf("*/", i + 2)
      if (end < 0 && two === "/*") isWhole = false
      const to = end < 0 ? source.length : two === "//" ? end : end + 2
      blank(text, i, to)
      blank(code, i, to)
      i = to
      continue
    }
    const isPattern = c === "/" && (before === "" || "(,=:[!&|?{};+-*%<>~^".includes(before) || /^(return|typeof|case|in|of)$/.test(word))
    if (c === '"' || c === "'" || c === "`" || isPattern) {
      let to = i + 1
      let inClass = false
      while (to < source.length && (source[to] !== c || inClass) && (c === "`" || source[to] !== "\n")) {
        if (isPattern && source[to] === "[") inClass = true
        if (isPattern && source[to] === "]") inClass = false
        to += source[to] === "\\" ? 2 : 1
      }
      if (source[to] !== c) isWhole = false
      blank(code, i + 1, Math.min(to, source.length))
      i = to + 1
      before = c === "/" ? ")" : c
      word = ""
      continue
    }
    if (/[\w$]/.test(c)) word = /[\w$]/.test(source[i - 1] ?? "") ? word + c : c
    else if (!/\s/.test(c)) word = ""
    if (!/\s/.test(c)) before = c
    i++
  }
  return { text: text.join(""), code: code.join(""), isWhole }
}

/** Where the bracket that opens at `from` closes, or -1. */
export function closes(code, from) {
  let open = 0
  for (let i = from; i < code.length; i++) {
    if ("([{".includes(code[i])) open++
    else if (")]}".includes(code[i]) && --open === 0) return i
  }
  return -1
}

const maxConfig = 256 * 1024
const maxTargets = 200
const plain = (name) => name.replace(/\$/g, "\\$")

/** What a value written at `from` is: an object, a list, a call, a name, or something this does not read. */
function valueAt(code, from) {
  const at = from + code.slice(from).match(/^\s*/)[0].length
  const other = { kind: "other", at }
  let node
  if (code[at] === "{" || code[at] === "[") node = { kind: code[at] === "{" ? "object" : "list", at, open: at, end: closes(code, at) }
  else {
    const name = code.slice(at, at + 200).match(/^[A-Za-z_$][\w$]*(?:\s{0,20}\.\s{0,20}[\w$]+)*/)?.[0]
    if (!name || /^(new|await|async|function|typeof|void)$/.test(name)) return other
    const call = code.slice(at + name.length, at + name.length + 20).match(/^\s*\(/)
    const open = at + name.length + (call ? call[0].length - 1 : 0)
    node = { kind: call ? "call" : "name", at, name: name.replace(/\s/g, ""), open, end: call ? closes(code, open) : at + name.length - 1 }
  }
  if (node.end < 0) return other
  // Something after the value changes it: `a ? b : c`, `[...].filter(...)`, `a && b`.
  const rest = code.slice(node.end + 1, node.end + 400).replace(/^\s*as\s+const\b/, "").replace(/^\s*(as|satisfies)\s+[\w$.]+(<[\w$.,\s]*>)?/, "")
  if (/^\s*([,;:)\]}]|$)/.test(rest) || (/^[^\S\n]*\n/.test(rest) && !/^\s*[.?(&|[+]/.test(rest))) return node
  return other
}

/** The fields of an object, or the items of a list, at its own level. */
function partsOf(code, { open, end }, isObject) {
  const parts = []
  for (let i = open + 1; i < end && parts.length < maxTargets; ) {
    if (/[\s,]/.test(code[i])) { i++; continue }
    const part = { from: i, isSpread: code.startsWith("...", i) }
    if (isObject && !part.isSpread) {
      const key = code.slice(i, i + 200).match(/^([\w$]+)\s*(:)?/)
      part.key = key?.[1]
      part.value = key?.[2] ? i + key[0].length : i
    } else part.value = part.isSpread ? i + 3 : i
    while (i < end && code[i] !== ",") i = "([{".includes(code[i]) ? closes(code, i) + 1 : i + 1
    part.to = i
    parts.push(part)
  }
  return parts
}

/** Follows a name to its only `const` in the same file. */
function resolve(code, node, isKnown = () => false) {
  for (let step = 0; node.kind === "name" && step < 5; step++) {
    if (isKnown(node.name)) return node
    if (node.name.includes(".")) return { ...node, kind: "other" }
    const found = [...code.matchAll(new RegExp("\\b(const|let|var)\\s{1,20}" + plain(node.name) + "\\s{0,20}(?::[^=;\\n]{0,200})?=(?!=)", "g"))]
    if (found.length !== 1 || found[0][1] !== "const") return { ...node, kind: "other" }
    node = valueAt(code, found[0].index + found[0][0].length)
  }
  return node
}

/** The names under which a file imports what a package exports; a namespace gives `name.exported`. */
function importedNames(text, code, name, exported) {
  const quoted = "[\"']" + name.replace(/[/.]/g, "\\$&") + "[\"']"
  const names = new Set()
  // With limits: a file written to be slow must not be. What does not fit ends as a doubt.
  const patterns = [
    new RegExp("\\bimport\\s{1,20}(type\\s{1,20})?([\\w$*{][\\w$*{},\\s]{0,400}?)\\s{0,20}from\\s{0,20}" + quoted, "g"),
    new RegExp("\\b(?:const|let|var)\\s{1,20}()([\\w${][\\w${},:\\s]{0,400}?)\\s{0,20}=\\s{0,20}(?:await\\s{1,20}import|require)\\s{0,20}\\(\\s{0,20}" + quoted, "g"),
  ]
  for (const pattern of patterns) for (const match of text.matchAll(pattern)) {
    if (code[match.index] === " " || match[1]) continue // inside a string, or only a type
    const braces = match[2].match(/\{([^}]*)\}/)?.[1]
    for (const item of (braces ?? "").split(",")) {
      const m = item.trim().match(/^([\w$]+)(?:\s*(?:\bas\b|:)\s*([\w$]+))?$/)
      if (m && m[1] === exported) names.add(m[2] ?? m[1])
    }
    const whole = match[2].replace(/\{[^}]*\}/, "").match(/(?:\*\s*as\s+)?([\w$]+)/)?.[1]
    if (whole) names.add(whole + "." + exported)
  }
  return names
}

/** The object that a config exports, or a reason why it was not found. */
function exported(source) {
  if (source.length > maxConfig) return { why: "it has more than " + maxConfig + " characters" }
  const { text, code, isWhole } = lex(source)
  if (!code.trim()) return { why: "it is empty" }
  let open = 0
  for (const c of code) if ("([{".includes(c)) open++; else if (")]}".includes(c) && --open < 0) break
  if (!isWhole || open !== 0) return { why: "its text could not be read to the end" }
  const start = [...code.matchAll(/\bexport\s{1,20}default\b|\bmodule\s{0,5}\.\s{0,5}exports\s{0,20}=(?!=)/g)]
  if (start.length !== 1) return { why: "it does not export one configuration" }
  let node = resolve(code, valueAt(code, start[0].index + start[0][0].length))
  if (node.kind === "call" && node.name === "defineConfig") node = resolve(code, valueAt(code, node.open + 1))
  if (node.kind !== "object") return { why: "its configuration is not written in the file" }
  return { text, code, node, fields: partsOf(code, node, true) }
}

/** Where the expression at `at` ends: at a comma, at the bracket around it, or at the end of its statement. */
function endOf(code, at) {
  let i = at
  let choices = 0
  while (i < code.length && !",;)]}".includes(code[i])) {
    // The first value of `a ? b : c` ends at its colon.
    if (code[i] === "?" && !/[?.]/.test(code[i + 1] ?? "") && code[i - 1] !== "?") choices++
    if (code[i] === ":" && --choices < 0) break
    if (code[i] === "\n" && !/^\s*[.?:&|+]/.test(code.slice(i, i + 200)) && !/[?:&|+(=]\s*$/.test(code.slice(Math.max(at, i - 20), i))) break
    if ("([{".includes(code[i])) { const end = closes(code, i); if (end < 0) return code.length; i = end }
    i++
  }
  return i
}

/** A value as it is written: a string, also through a `const`, or an expression, which `isPlain: false` says. */
function written(text, code, from) {
  const at = resolve(code, valueAt(code, from)).at
  const raw = text.slice(at, endOf(code, at)).trim()
  const quoted = raw.replace(/\s+(as\s+const|satisfies\s+[\w$.]+)$/, "").match(/^(["'`])((?:\\.|(?!\1)[^\\])*)\1$/)
  if (quoted) return { text: quoted[2].replace(/\\(.)/g, "$1"), isPlain: true }
  if (/^\d+$/.test(raw)) return { text: raw, isPlain: true }
  const other = raw.match(/^([A-Za-z_$][\w$]*(?:\.[\w$]+)*)(?:\[["'](\w+)["']\])?\s*(?:\?\?|\|\|)\s*(["'`])((?:\\.|(?!\3)[^\\])+)\3$/) ?? raw.match(/^([A-Za-z_$][\w$]*(?:\.[\w$]+)*)(?:\[["'](\w+)["']\])?\s*(?:\?\?|\|\|)\s*()(\d+)$/)
  if (other) return { text: raw.replace(/\s+/g, " "), isPlain: false, variable: other[1] + (other[2] ? "." + other[2] : ""), fallback: other[4].replace(/\\(.)/g, "$1") }
  return { text: raw.replace(/\s+/g, " "), isPlain: false }
}

/** An address: `process.env.NAME ?? "<text>"` opens the text, unless the variable says another one. */
const addressAt = (value) => (value?.fallback !== undefined && value.variable.startsWith("process.env.") ? { text: value.fallback, isPlain: true, variable: value.variable } : value)

/** The fields of an object: `node(key)` and `value(key)`. A field that a spread may replace is not known. */
function record(text, code, from) {
  const node = from === undefined ? undefined : resolve(code, valueAt(code, from))
  if (node?.kind !== "object") return { isObject: false, isWhole: from === undefined, has: () => false, at: () => undefined, value: () => undefined }
  const parts = partsOf(code, node, true)
  const spread = parts.findLast((part) => part.isSpread)
  const own = (key) => parts.findLast((part) => part.key === key)
  return {
    isObject: true,
    isWhole: !spread,
    has: (key) => own(key) !== undefined,
    at: (key) => own(key)?.value,
    value: (key) => { const part = own(key); if (!part) return undefined; const value = written(text, code, part.value); return spread && spread.from > part.from ? { ...value, isPlain: false } : value },
  }
}

/** The strings of a list, such as the arguments of a command, also the ones of a list that it spreads. */
function wordsOf(text, code, from, depth = 0) {
  const node = from === undefined ? undefined : resolve(code, valueAt(code, from))
  return node?.kind === "list" && depth < 3 ? partsOf(code, node, false).flatMap((part) => {
    if (part.isSpread) return wordsOf(text, code, part.value, depth + 1)
    const value = written(text, code, part.value)
    return [value.isPlain ? value.text : "..."] // its place is kept: what follows is not the value of what precedes
  }) : from === undefined ? [] : ["..."]
}

/** The two values of `a ? b : c`, or nothing. */
function choiceAt(code, from) {
  const { kind, at } = resolve(code, valueAt(code, from))
  if (kind !== "other") return undefined
  const end = endOf(code, at)
  let first
  for (let i = at; i < end; i++) {
    if ("([{".includes(code[i])) { i = closes(code, i); if (i < 0) return undefined }
    else if (first === undefined && code[i] === "?") { if (code[i + 1] === "?" || code[i + 1] === ".") i++; else first = i + 1 }
    else if (first !== undefined && code[i] === "?") return undefined
    else if (first !== undefined && code[i] === ":") return [first, i + 1]
  }
}

/** The commands of a field: one, or the two that a condition chooses from, each with its `option`. */
function commandsAt(text, code, field, from) {
  const choice = from === undefined ? undefined : choiceAt(code, from)
  return choice ? choice.map((at, option) => ({ ...commandAt(text, code, field, at), option })) : [commandAt(text, code, field, from)].filter(Boolean)
}

/** A command written as one string, or as a program with its arguments and its folder. */
function commandAt(text, code, field, from) {
  if (from === undefined) return undefined
  const parts = record(text, code, from)
  if (!parts.isObject) return { field, ...written(text, code, from) }
  const program = parts.value("executable") ?? parts.value("command")
  const args = wordsOf(text, code, parts.at("args"))
  return { field, text: [program?.text, ...args].filter(Boolean).join(" "), isPlain: program?.isPlain === true, program, args, cwd: parts.value("cwd") }
}

/** What a target says that it opens, field by field, as it is written. */
function opensOf(text, code, app, options) {
  const opens = []
  const add = (field, value) => { if (value) opens.push({ field, ...value }) }
  add("app.url", addressAt(app.value("url")))
  for (const key of ["bundleId", "appPath"]) add("app." + key, app.value(key))
  opens.push(...commandsAt(text, code, "app.command", app.at("command")))
  if (!options) return opens
  add("executablePath", options.value("executablePath"))
  const inner = record(text, code, options.at("app"))
  opens.push(...commandsAt(text, code, "app.command", inner.at("command")))
  const build = inner.at("build") === undefined ? undefined : resolve(code, valueAt(code, inner.at("build")))
  if (build?.kind === "list") for (const part of partsOf(code, build, false)) add("app.build", commandAt(text, code, "app.build", part.value))
  else if (build) add("app.build", commandAt(text, code, "app.build", inner.at("build")))
  return opens
}

/**
 * The targets of an e2e config, each with the engine it calls. A target counts
 * only when the exported configuration has it: an engine that is called
 * anywhere else is a doubt about its own destinations.
 */
export function readConfig(source, packages) {
  const read = exported(source)
  if (read.why) return { targets: [], doubts: [{ why: read.why }] }
  const { text, code, fields } = read
  const doubts = []
  const targets = []
  const engines = new Map()
  for (const { package: name, export: what } of packages) for (const local of importedNames(text, code, name, what)) engines.set(local, name)
  const used = new Set()

  const field = fields.findLast((part) => part.key === "targets")
  // A spread after the list can replace it, and one without a list can bring it.
  if (fields.some((part) => part.isSpread && (!field || part.from > field.from))) return { targets: [], doubts: [{ why: "its targets may come from another place" }] }
  const list = field ? resolve(code, valueAt(code, field.value)) : undefined
  if (!field) doubts.push({ why: "it has no list of targets" })
  else if (list.kind !== "list") doubts.push({ why: "its targets are not written as a plain list" })
  else for (const item of partsOf(code, list, false)) {
    const node = resolve(code, valueAt(code, item.value))
    if (item.isSpread || node.kind !== "object") { doubts.push({ why: "one of its targets is not written in the list" }); continue }
    const parts = partsOf(code, node, true)
    if (parts.some((part) => part.isSpread || part.key === undefined)) { doubts.push({ why: "one of its targets takes fields from another place" }); continue }
    const engine = parts.findLast((part) => part.key === "engine")
    const app = record(text, code, parts.findLast((part) => part.key === "app")?.value)
    if (!engine) { if (parts.length) targets.push({ isFree: true, isWhole: app.isWhole, opens: opensOf(text, code, app) }); continue }
    const call = resolve(code, valueAt(code, engine.value), (name) => engines.has(name))
    if (call.kind !== "call" || !engines.has(call.name)) { doubts.push({ why: "it has an engine this check does not know" }); continue }
    used.add(call.at)
    const options = valueAt(code, call.open + 1)
    const platform = options.kind === "object" ? partsOf(code, options, true).findLast((part) => part.key === "platform") : undefined
    const isKept = options.kind !== "object" || !partsOf(code, options, true).some((part) => part.isSpread && (!platform || part.from > platform.from))
    targets.push({
      package: engines.get(call.name),
      platform: platform && isKept ? text.slice(platform.value, platform.to).match(/^\s*(["'])(\w+)\1\s*$/)?.[2] : undefined,
      isWhole: app.isWhole,
      opens: opensOf(text, code, app, record(text, code, code.slice(call.open + 1, call.end).trim() ? call.open + 1 : undefined)),
    })
  }
  for (const [local, name] of engines) {
    const calls = [...code.matchAll(new RegExp("(?<![\\w$.])" + plain(local).replace(".", "\\s{0,20}\\.\\s{0,20}") + "\\s{0,20}\\(", "g"))]
    if (!calls.length) doubts.push({ package: name, why: name + " is imported, and no target calls it" })
    else if (calls.some((call) => !used.has(call.index))) doubts.push({ package: name, why: "it calls the engine of " + name + " outside its list of targets" })
  }
  return { targets, doubts }
}

/** What the text of a Playwright config says that it opens. */
export function readPlaywright(source) {
  const read = exported(source)
  if (read.why) return { targets: [], doubts: [{ why: read.why }] }
  const { text, code, node, fields } = read
  const config = record(text, code, node.at)
  const doubt = (why) => ({ targets: [], doubts: [{ why }] })
  const use = record(text, code, config.at("use"))
  const base = addressAt(use.value("baseURL"))
  if (!base && !config.has("webServer")) return doubt("it shows no page that it opens: it has no `use.baseURL` and no `webServer`")
  // Its tests may use only requests, or open an app: the names of their files are the only sign.
  const own = (key) => fields.findLast((part) => part.key === key)
  const files = ["testDir", "testMatch"].map(own).filter(Boolean).map((part) => text.slice(part.value, part.to)).join(" ")
  const other = files.match(/(?<![a-z])(api|electron|tauri|component|storybook)s?(?![a-z])/i)?.[1]
  if (other) return doubt("the names of its tests say " + other.toLowerCase() + ", and not a page")
  const projects = config.at("projects") === undefined ? undefined : resolve(code, valueAt(code, config.at("projects")))
  if (projects && (projects.kind !== "list" || /\bbaseURL\b/.test(code.slice(projects.open, projects.end)))) return doubt("its projects may open other addresses")

  const opens = base ? [{ field: "use.baseURL", ...base }] : []
  const at = config.at("webServer")
  const list = at === undefined ? undefined : resolve(code, valueAt(code, at))
  const servers = list?.kind === "list" ? partsOf(code, list, false).map((part) => part.value) : at === undefined ? [] : [at]
  let isWhole = config.isWhole && use.isWhole
  const portOf = (value) => value?.text.match(/:(\d+)(?=[/?#]|$)/)?.[1]
  const all = servers.map((from) => record(text, code, from))
  const portAt = (port) => port && { ...port, text: port.isPlain ? "http://localhost:" + port.text : port.text }
  const addressOf = (server) => addressAt(server.value("url")) ?? portAt(addressAt(server.value("port")))
  // With several servers, the page is the one that answers at the port of the base address.
  const same = base ? all.filter((server) => portOf(base) !== undefined && portOf(addressOf(server)) === portOf(base)) : []
  for (const server of same.length ? same : all) {
    if (!server.isObject || !server.isWhole) isWhole = false
    for (const command of commandsAt(text, code, "webServer.command", server.at("command"))) opens.push({ ...command, cwd: server.value("cwd") })
    const address = addressOf(server)
    if (address && !base) opens.push({ field: "webServer.url", ...address })
  }
  return { targets: [{ isWhole, opens }], doubts: [] }
}

/**
 * The path in `fileURLToPath(new URL("<path>", import.meta.url))`, which starts at the folder of the config, or
 * nothing. Only a path that means the same in an address and on the disk: no escapes, no spaces, no query, no other start.
 */
function besideConfig(text, code, value) {
  const [, call, , path] = value?.text.match(/^([\w$.]+)\(\s*new URL\(\s*(["'`])([\w@.-][\w@./-]*)\2\s*,\s*import\.meta\.url\s*,?\s*\)\s*,?\s*\)$/) ?? []
  return call && ["node:url", "url"].some((name) => importedNames(text, code, name, "fileURLToPath").has(call)) ? path : undefined
}

/**
 * The folder of the page of a Vite config, and the folder it writes to, as they
 * are written. A value that is computed is undefined: it is not guessed. The one
 * exception is a root that starts at the address of the config itself, in a
 * configuration written as an object: in a function, a `root` may be of something else.
 */
export function readVite(source) {
  const read = exported(source)
  if (!read.why) {
    const { text, code, node } = read
    const config = record(text, code, node.at)
    const build = record(text, code, config.at("build"))
    const plainOf = (fields, key, usual, value = fields.value(key)) => (value ? (value.isPlain ? value.text : undefined) : fields.isWhole ? usual : undefined)
    const at = config.value("root")
    // A spread may bring another root.
    const root = plainOf(config, "root", ".", at) ?? (config.isWhole ? besideConfig(text, code, at) : undefined)
    return { root, outDir: config.has("build") || config.isWhole ? plainOf(build, "outDir", "dist") : undefined }
  }
  // The configuration is what a function gives back: a field that is written once has one value.
  if (source.length > maxConfig) return {}
  const { text, code, isWhole } = lex(source)
  if (!isWhole || /\bmergeConfig\b/.test(code)) return {}
  const only = (key, usual) => {
    const all = [...code.matchAll(new RegExp("(?<![\\w$.])" + key + "\\b\\s{0,20}([:,}])", "g"))]
    if (!all.length) return usual
    const value = all.length === 1 && all[0][1] === ":" ? written(text, code, all[0].index + all[0][0].length) : undefined
    return value?.isPlain ? value.text : undefined
  }
  return { root: only("root", "."), outDir: only("outDir", "dist") }
}
