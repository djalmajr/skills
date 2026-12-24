// The facts about the tools: what drives each destination and which kinds of test fit. Each one has its source, its day and its version.
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const read = (name) => JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), name), "utf8"))
const matrix = read("matrix.json")
const kindsFile = read("kinds.json")
const sourcesFile = read("sources.json")
export const facts = { ...matrix, ...kindsFile, sources: sourcesFile.sources, packages: sourcesFile.packages }

const required = { drivers: ["reach", "from", "install", "screenshots"], withoutDriver: ["why", "instead"], tear: ["properties", "races", "from"], kinds: ["proves", "limits"], notStated: ["why", "instead"] }

/** What is wrong with the facts: a fact without its source, or a source without its page, its day or its version. */
export function problemsOf(data) {
  const problems = []
  for (const [name, source] of Object.entries(data.sources)) {
    if (!/^https:\/\/\S+$/.test(source.url ?? "")) problems.push("source " + name + " has no page")
    if (!/^\d{4}-\d\d-\d\d$/.test(source.read ?? "")) problems.push("source " + name + " has no day")
    if (!source.package || !/^\d+\.\d+/.test(source.version ?? "")) problems.push("source " + name + " has no version of a package")
  }
  const ids = new Set(Object.keys(data.destinations))
  const drivers = new Set(data.drivers.map(({ id }) => id))
  for (const [group, needed] of Object.entries(required)) for (const [index, row] of data[group].entries()) {
    const label = group + " " + (row.id ?? row.name ?? row.language ?? index)
    for (const fact of needed) {
      if (row[fact] === undefined) problems.push(label + " does not say " + fact)
      const names = [row.sources?.[fact] ?? []].flat()
      if (!names.length || names.some((name) => !Object.hasOwn(data.sources, name))) problems.push(label + " has no source for " + fact)
    }
    for (const id of row.destinations ?? []) if (!ids.has(id)) problems.push(label + " names no known destination: " + id)
    for (const id of [...(row.drivers ?? []), ...(row.attempt ?? [])]) if (!drivers.has(id)) problems.push(label + " names no known driver: " + id)
    if (group === "kinds" && !row.drivers?.length && !row.destinations?.length) problems.push(label + " fits nowhere")
  }
  return problems
}

const wrong = problemsOf(facts)
if (wrong.length) throw new Error("the facts of this skill are not complete:\n" + wrong.join("\n"))

/** The sources of a row, for a person to open: each page once, with the facts that came from it. */
export function sourcesOf(row) {
  const pages = new Map()
  for (const [fact, names] of Object.entries(row.sources)) for (const name of [names].flat()) {
    if (!pages.has(name)) pages.set(name, { facts: [], ...facts.sources[name] })
    pages.get(name).facts.push(fact)
  }
  return [...pages.values()]
}

/** The kinds of test that fit one destination, in a project with these languages and these other destinations. `has` looks for a file in its folder. */
export function kindsFor(id, languages, others, has = () => false) {
  const rows = facts.drivers.filter((row) => row.destinations.includes(id))
  const kinds = []
  for (const kind of facts.kinds) {
    if (kind.languages && !kind.languages.some((language) => languages.includes(language))) continue
    if (kind.together && !kind.together.every((other) => others.includes(other))) continue
    if (kind.files && !kind.files.some(has)) continue
    const usable = rows.filter((row) => !kind.screenshots || row.screenshots === "yes")
    const works = usable.filter((row) => kind.drivers?.includes(row.id))
    const tries = usable.filter((row) => kind.attempt?.includes(row.id))
    if (!works.length && !tries.length && !kind.destinations?.includes(id)) continue
    // What the documentation does not say, of the kind or of the destination, is only an attempt.
    const isStated = kind.destinations?.includes(id) === true || works.some((row) => row.stated)
    kinds.push({ id: kind.id, tool: kind.tool, name: kind.name, side: kind.side === "either" ? (facts.destinations[id].screen ? "front" : "back") : kind.side, stated: isStated })
  }
  return kinds
}

const cell = (text) => String(text).replace(/\|/g, "\\|")
const source = (name) => { const { url, package: pkg, version, read: day } = facts.sources[name]; return "[" + pkg + " " + version + ", " + day + "](" + url + ")" }

/** Where a kind works, in words: the names of its destinations, together when it is all of a group. */
function placesOf(kind) {
  const ids = new Set(kind.destinations ?? [])
  const tries = new Set()
  for (const row of facts.drivers) for (const id of row.destinations) {
    if (kind.drivers?.includes(row.id)) (row.stated ? ids : tries).add(id)
    if (kind.attempt?.includes(row.id)) tries.add(id)
  }
  const all = Object.keys(facts.destinations)
  if (ids.size === all.length) return "all"
  const list = (set) => all.filter((id) => set.has(id)).join(", ")
  const only = new Set([...tries].filter((id) => !ids.has(id)))
  return [list(ids), only.size ? "not stated: " + list(only) : ""].filter(Boolean).join("; ")
}

/** The tables of references/kinds.md: they are written from the facts, so that both never differ. */
export function kindTables() {
  const out = []
  for (const [tool, title] of [["e2e", "e2e"], ["tear", "Tear"]]) {
    out.push("### " + title, "", "| Kind | Proves | Side | Where | Call or command | Fits | Does not fit | Limits | Source |", "|---|---|---|---|---|---|---|---|---|")
    for (const kind of facts.kinds.filter((row) => row.tool === tool)) {
      const from = [...new Set(Object.values(kind.sources).flat())].map(source).join("; ")
      const where = placesOf(kind) + (kind.languages ? "; in " + kind.languages.join(", ") : "") + (kind.files ? "; beside " + kind.files.join(" or ") : "")
      out.push("| " + [kind.name, kind.proves, kind.side, where, kind.how, kind.fits, kind.not, kind.limits, from].map(cell).join(" | ") + " |")
    }
    out.push("")
  }
  out.push("### Not stated by the documentation", "", "| Kind | Where | What the documentation has | Use instead | Source |", "|---|---|---|---|---|")
  for (const row of facts.notStated) out.push("| " + [row.name, row.destinations.join(", "), row.why, row.instead, [...new Set(Object.values(row.sources).flat())].map(source).join("; ")].map(cell).join(" | ") + " |")
  return out.join("\n") + "\n"
}

/** Today, or the day given by who calls: tests do not depend on the calendar. */
export function today(env = process.env) {
  const given = env.UX_FLOWS_TODAY
  const now = new Date()
  return given && /^\d{4}-\d\d-\d\d$/.test(given) && !Number.isNaN(Date.parse(given)) ? given : [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-")
}

export const maxAge = 30

/** The oldest day among the sources, and how many days passed since. */
export function ageOf(day, sources = facts.sources) {
  const oldest = Object.values(sources).map((row) => row.read).sort()[0]
  return { oldest, days: Math.floor((Date.parse(day) - Date.parse(oldest)) / 86_400_000) }
}

/** The lowest version of a package that a fact was read for. */
export function versionRead(name) {
  const versions = [facts.packages[name]?.version, ...Object.values(facts.sources).filter((row) => row.package === name).map((row) => row.version)].filter(Boolean)
  return versions.sort(compareVersions)[0]
}

export const isVersion = (text) => typeof text === "string" && text.length <= 64 && /^\d{1,9}\.\d{1,9}\.\d{1,9}(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(text)

/** Order of two versions, by the rules of npm. */
export function compareVersions(a, b) {
  const parts = (version) => { const [main, ...pre] = version.replace(/\+.*$/, "").split("-"); return [main.split(".").map(Number), pre.join("-")] }
  const [[mainA, preA], [mainB, preB]] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i++) if ((mainA[i] ?? 0) !== (mainB[i] ?? 0)) return (mainA[i] ?? 0) - (mainB[i] ?? 0)
  if (!preA || !preB) return preA ? -1 : preB ? 1 : 0
  const [listA, listB] = [preA.split("."), preB.split(".")]
  for (let i = 0; i < Math.max(listA.length, listB.length); i++) {
    if (listA[i] === listB[i]) continue
    if (listA[i] === undefined || listB[i] === undefined) return listA[i] === undefined ? -1 : 1
    const [isA, isB] = [/^\d+$/.test(listA[i]), /^\d+$/.test(listB[i])]
    if (isA && isB) return Number(listA[i]) - Number(listB[i])
    if (isA !== isB) return isA ? -1 : 1
    return listA[i] < listB[i] ? -1 : 1
  }
  return 0
}
