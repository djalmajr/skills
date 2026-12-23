// The formats the coverage reads: Istanbul JSON, LCOV, Go cover profile and
// JaCoCo XML. Each file becomes, for each kind of item, which items it has and
// which ones ran. An item is named by its line ("12"), or by its line and its
// position in it ("12.1" is the second item of line 12), so pieces of a shard,
// of another system or of a short process add up. What cannot be read is an
// error, never a smaller number. No tool of a project is named here.

/** What each format counts, and whether two pieces of one content must have the same items. */
export const FORMATS = {
  istanbul: { kinds: ["functions", "lines", "branches"], parse: parseIstanbul, strict: true },
  lcov: { kinds: ["functions", "lines", "branches"], parse: parseLcov, strict: false },
  go: { kinds: ["functions", "statements"], parse: parseGo, strict: false },
  jacoco: { kinds: ["functions", "lines", "branches"], parse: parseJacoco, strict: false },
  none: { kinds: [], parse: null, strict: false },
}

const MAX_LINE = 5_000_000

// ---- items ----

const parts = (key) => key.split(".").map(Number)
const byKey = (a, b) => {
  const [x, i = 0] = parts(a)
  const [y, j = 0] = parts(b)
  return x - y || i - j
}
const keyOf = (line, position) => (position === 0 ? String(line) : `${line}.${position}`)

/** `1-3,7,7.1` for a set of items. */
export function encodeItems(items) {
  const out = []
  let last = null
  for (const key of [...items].sort(byKey)) {
    const [line, position] = parts(key)
    if (position === undefined && last !== null && last.to === line - 1) last.to = line
    else {
      last = position === undefined ? { from: line, to: line } : null
      out.push(last ?? key)
    }
  }
  return out.map((part) => (typeof part === "string" ? part : part.from === part.to ? `${part.from}` : `${part.from}-${part.to}`)).join(",")
}

/** The set of a text of encodeItems, or null when it is not one. */
export function decodeItems(text) {
  if (typeof text !== "string" || !/^(?:\d+(?:-\d+|\.\d+)?(?:,\d+(?:-\d+|\.\d+)?)*)?$/.test(text)) return null
  const out = new Set()
  for (const part of text === "" ? [] : text.split(",")) {
    const [from, to] = part.includes("-") ? part.split("-").map(Number) : [null, null]
    if (from === null) out.add(part)
    else if (to < from || to > MAX_LINE) return null
    else for (let line = from; line <= to; line += 1) out.add(String(line))
  }
  return out
}

/** From `[line, hit, name?]` in a stable order to the items of one kind. */
function itemsOf(rows) {
  const seen = new Map()
  const all = new Set()
  const ran = new Set()
  const names = new Map()
  for (const [line, hit, name] of rows) {
    if (!Number.isInteger(line) || line < 1 || line > MAX_LINE) throw new Error(`${JSON.stringify(line)} is not a line number`)
    const position = seen.get(line) ?? 0
    seen.set(line, position + 1)
    const key = keyOf(line, position)
    all.add(key)
    if (hit) ran.add(key)
    if (name !== undefined) names.set(key, name)
  }
  return { all, ran, names }
}

/** A line ran when something that starts on it ran. */
function linesOf(rows) {
  const lines = new Map()
  for (const [line, hit] of rows) lines.set(line, (lines.get(line) ?? false) || hit)
  return itemsOf([...lines].sort(([a], [b]) => a - b))
}

/** Counts of one file: `all` and `ran` map a kind to its items, `names` the functions. */
function counts(kinds) {
  const entries = Object.entries(kinds)
  return {
    all: Object.fromEntries(entries.map(([kind, items]) => [kind, items.all])),
    ran: Object.fromEntries(entries.map(([kind, items]) => [kind, items.ran])),
    names: kinds.functions.names,
  }
}

const sameSet = (a, b) => a.size === b.size && [...a].every((key) => b.has(key))

/** Whether two counts of one content name the same items. */
export const sameItems = (a, b) => Object.keys(a.all).every((kind) => b.all[kind] !== undefined && sameSet(a.all[kind], b.all[kind]))

/** Adds the piece `from` to `into`. */
export function addCounts(into, from) {
  for (const kind of Object.keys(from.all)) {
    for (const key of from.all[kind]) into.all[kind].add(key)
    for (const key of from.ran[kind]) into.ran[kind].add(key)
  }
  for (const [key, name] of from.names) into.names.set(key, name)
}

export function copyCounts(file) {
  const copy = (sets) => Object.fromEntries(Object.entries(sets).map(([kind, set]) => [kind, new Set(set)]))
  return { all: copy(file.all), ran: copy(file.ran), names: new Map(file.names) }
}

export const ranAnything = (file) => Object.values(file.ran).some((set) => set.size > 0)

/** The highest line an item names: beyond the end of the file, the data is of another content. */
export const lastLine = (file) => Object.values(file.all).reduce((max, set) => [...set].reduce((m, key) => Math.max(m, parts(key)[0]), max), 0)

// ---- readers: (text, { locate, read }) -> [path, counts][] ----
// `locate` turns a path of the data into a file of the root, or null when it
// is not to be counted; `read` gives the text of that file.

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

function parseIstanbul(text, { locate }) {
  const data = JSON.parse(text)
  if (!isRecord(data)) throw new Error("it is not Istanbul JSON: an object with one entry for each file")
  const out = []
  for (const [name, entry] of Object.entries(data)) {
    const file = isRecord(entry?.data) ? entry.data : entry // some versions wrap it
    for (const [map, hits] of [["fnMap", "f"], ["statementMap", "s"], ["branchMap", "b"]]) {
      if (!isRecord(file?.[map]) || !isRecord(file?.[hits])) throw new Error(`it is not Istanbul JSON: ${name} has no ${map} or no ${hits}`)
      if (Object.keys(file[map]).length !== Object.keys(file[hits]).length) throw new Error(`${name}: ${map} and ${hits} do not match`)
      for (const id of Object.keys(file[map])) {
        const n = file[hits][id]
        const isCount = (value) => typeof value === "number" && value >= 0
        if (hits === "b" ? !Array.isArray(n) || !Array.isArray(file[map][id]?.locations) || n.length !== file[map][id].locations.length || !n.every(isCount) : !isCount(n)) throw new Error(`${name}: ${hits}.${id} is not a count`)
      }
    }
    const path = locate(name)
    if (path === null) continue
    const functions = Object.entries(file.fnMap).map(([id, f]) => [(f.decl ?? f.loc)?.start?.line, file.f[id] > 0, String(f.name ?? "(anonymous)")])
    const statements = Object.entries(file.statementMap).map(([id, s]) => [s.start?.line, file.s[id] > 0])
    const branches = Object.entries(file.branchMap).flatMap(([id, b]) => b.locations.map((l, i) => [l?.start?.line ?? b.loc?.start?.line ?? b.line, file.b[id][i] > 0]))
    out.push([path, counts({ functions: itemsOf(functions), lines: linesOf(statements), branches: itemsOf(branches) })])
  }
  return out
}

/** Totals and other lines of LCOV that this reader does not need. */
const LCOV_IGNORED = /^(?:TN|VER|FNF|FNH|LF|LH|BRF|BRH|MRF|MRH|MCF|MCH|MCDC):|^#/

function parseLcov(text, { locate }) {
  const records = []
  let file = null
  for (const line of text.split(/\r?\n/)) {
    if (line === "") continue
    if (line === "end_of_record") {
      if (!file) throw new Error("end_of_record outside a record")
      records.push(file)
      file = null
      continue
    }
    if (LCOV_IGNORED.test(line)) continue
    const [, kind, rest] = line.match(/^([A-Z]+):(.*)$/) ?? []
    if (kind === "SF") {
      if (file) throw new Error(`the record of ${file.name} does not end`)
      file = { name: rest, functions: [], hits: new Map(), indexes: new Map(), lines: new Map(), branches: new Map() }
      continue
    }
    // A name may have commas: only the numbers before it are fields.
    const m = { FN: /^(\d+),(?:\d+,)?(.*)$/, FNDA: /^(\d+),(.*)$/, FNL: /^(\d+),(\d+)(?:,\d+)?$/, FNA: /^(\d+),(\d+),(.*)$/, DA: /^(\d+),(\d+)(?:,.*)?$/, BRDA: /^((\d+),.+),(\d+|-)$/ }[kind]?.exec(rest)
    if (!m) throw new Error(`cannot read the line ${JSON.stringify(line.slice(0, 80))}`)
    if (!file) throw new Error(`${kind} outside a record`)
    if (kind === "FN") file.functions.push({ line: Number(m[1]), name: m[2] })
    else if (kind === "FNDA") file.hits.set(m[2], [...(file.hits.get(m[2]) ?? []), Number(m[1]) > 0])
    else if (kind === "FNL") file.indexes.set(m[1], { line: Number(m[2]), names: [], hit: false })
    else if (kind === "FNA") {
      const fn = file.indexes.get(m[1])
      if (!fn) throw new Error(`FNA:${m[1]} has no FNL`)
      fn.names.push(m[3])
      fn.hit ||= Number(m[2]) > 0
    } else if (kind === "DA") file.lines.set(Number(m[1]), (file.lines.get(Number(m[1])) ?? false) || Number(m[2]) > 0)
    else file.branches.set(m[1], { line: Number(m[2]), hit: (file.branches.get(m[1])?.hit ?? false) || (m[3] !== "-" && Number(m[3]) > 0) })
  }
  if (file) throw new Error(`it ends in the middle of the record of ${file.name}`)
  return records.flatMap((record) => {
    const path = locate(record.name)
    if (path === null) return []
    // Two functions of one name: the counts come in the order of the functions.
    const nth = new Map()
    const functions = record.functions.map(({ line, name }) => {
      const i = nth.get(name) ?? 0
      nth.set(name, i + 1)
      return [line, record.hits.get(name)?.[i] ?? false, name]
    })
    for (const name of record.hits.keys()) if (!nth.has(name)) throw new Error(`${record.name}: FNDA of ${name}, which has no FN`)
    for (const fn of record.indexes.values()) functions.push([fn.line, fn.hit, fn.names[0] ?? "(anonymous)"])
    functions.sort(([a, , x], [b, , y]) => a - b || (x < y ? -1 : x > y ? 1 : 0))
    return [[path, counts({ functions: itemsOf(functions), lines: linesOf([...record.lines]), branches: itemsOf([...record.branches.values()].sort((a, b) => a.line - b.line).map((b) => [b.line, b.hit])) })]]
  })
}

/** The functions of a formatted Go source, as `go tool cover -func` lists them. */
export function goFunctions(text) {
  const bare = text.replace(/"(?:\\.|[^"\\\n])*"|`[^`]*`|'(?:\\.|[^'\\\n])+'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
  return bare.split("\n").flatMap((line, i) => {
    const name = line.match(/^func (?:\([^)]*\) )?(\w+)/)?.[1]
    return name ? [{ name, line: i + 1 }] : []
  })
}

/** A profile has blocks and no names, so the functions come from the source. */
function parseGo(text, { locate, read }) {
  if (text !== "" && !text.endsWith("\n")) throw new Error("it ends in the middle of a line")
  const lines = text.split("\n").filter((line) => line !== "")
  if (lines.length > 0 && !lines[0].startsWith("mode: ")) throw new Error("it is not a Go cover profile: the first line is not the mode")
  const files = new Map()
  for (const line of lines) {
    if (/^mode: (?:set|count|atomic)$/.test(line)) continue
    const m = line.match(/^(.+):(\d+)\.(\d+),(\d+)\.(\d+) (\d+) (\d+)$/)
    if (!m) throw new Error(`cannot read the line ${JSON.stringify(line.slice(0, 80))}`)
    if (!files.has(m[1])) files.set(m[1], new Map())
    const blocks = files.get(m[1])
    const key = `${m[2]}.${m[3]},${m[4]}.${m[5]}`
    // The same block comes once for each test binary that has the package.
    const block = blocks.get(key) ?? { line: Number(m[2]), column: Number(m[3]), statements: Number(m[6]), hit: false }
    block.hit ||= Number(m[7]) > 0
    blocks.set(key, block)
  }
  return [...files].flatMap(([name, found]) => {
    const path = locate(name)
    if (path === null) return []
    const blocks = [...found.values()].sort((a, b) => a.line - b.line || a.column - b.column)
    const functions = goFunctions(read(path)).map((fn) => ({ ...fn, blocks: [] }))
    for (const block of blocks) functions.findLast((fn) => fn.line <= block.line)?.blocks.push(block)
    // A function with an empty body has nothing to run.
    const measured = functions.filter((fn) => fn.blocks.length > 0)
    return [[path, counts({
      functions: itemsOf(measured.map((fn) => [fn.line, fn.blocks.some((b) => b.hit), fn.name])),
      statements: itemsOf(blocks.flatMap((b) => Array.from({ length: b.statements }, () => [b.line, b.hit]))),
    })]]
  })
}

const ENTITIES = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }
const unescape = (text) => text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (hex || dec ? String.fromCodePoint(parseInt(hex ?? dec, hex ? 16 : 10)) : (ENTITIES[name] ?? all)))

/** The elements of an XML text in order, with their parents; a text that is not whole is an error. */
function* xmlElements(text) {
  const stack = []
  let at = 0
  let closedRoot = false
  for (const m of text.matchAll(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?[^>]*>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/g)) {
    if (text.slice(at, m.index).includes("<")) break
    at = m.index + m[0].length
    if (m[2] === undefined) continue
    if (m[1] === "/") {
      if (stack.pop()?.name !== m[2]) throw new Error(`</${m[2]}> closes nothing`)
      closedRoot = stack.length === 0
      continue
    }
    const attributes = Object.fromEntries([...m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((a) => [a[1], unescape(a[2] ?? a[3])]))
    const element = { name: m[2], attributes, parents: [...stack] }
    yield element
    if (m[4] !== "/") stack.push(element)
  }
  if (stack.length > 0 || !closedRoot || text.slice(at).trim() !== "") throw new Error("the XML ends in the middle, or is not well formed")
}

function parseJacoco(text, { locate }) {
  const files = new Map()
  const fileOf = (element, name) => {
    const folder = element.parents.findLast((p) => p.name === "package")?.attributes.name
    if (folder === undefined || !name) throw new Error(`a ${element.name} has no package or no source file`)
    const path = folder === "" ? name : `${folder}/${name}`
    if (!files.has(path)) files.set(path, { methods: [], lines: [], branches: [] })
    return files.get(path)
  }
  const number = (element, name) => {
    const value = element.attributes[name]
    if (!/^\d+$/.test(value ?? "")) throw new Error(`a ${element.name} has no ${name}`)
    return Number(value)
  }
  let first = true
  for (const element of xmlElements(text)) {
    if (first && element.name !== "report") throw new Error("it is not a JaCoCo report")
    first = false
    const parent = element.parents.at(-1)
    if (element.name === "counter" && parent?.name === "method" && element.attributes.type === "METHOD") {
      const owner = element.parents.findLast((p) => p.name === "class")
      fileOf(element, owner?.attributes.sourcefilename).methods.push([number(parent, "line"), number(element, "covered") > 0, parent.attributes.name, parent.attributes.desc ?? ""])
    }
    if (element.name === "line" && parent?.name === "sourcefile") {
      const file = fileOf(element, parent.attributes.name)
      const line = number(element, "nr")
      file.lines.push([line, number(element, "ci") > 0])
      // JaCoCo says how many branches of a line ran, not which ones.
      const covered = number(element, "cb")
      for (let i = 0; i < covered + number(element, "mb"); i += 1) file.branches.push([line, i < covered])
    }
  }
  return [...files].flatMap(([name, file]) => {
    const path = locate(name)
    if (path === null) return []
    const methods = file.methods.sort((a, b) => a[0] - b[0] || (a[2] + a[3] < b[2] + b[3] ? -1 : 1)).map(([line, hit, method]) => [line, hit, method])
    return [[path, counts({ functions: itemsOf(methods), lines: linesOf(file.lines), branches: itemsOf(file.branches.sort(([a], [b]) => a - b)) })]]
  })
}
