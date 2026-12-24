// What is new in the tools since the facts were read. The only file here that uses the network, and only when asked.
// It asks fixed addresses about public packages: nothing of the project is sent. It installs and runs nothing.
import { readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { ageOf, compareVersions, facts, isVersion, today, versionRead } from "./facts.mjs"
import { folderOf, nameOf, scan } from "./scan.mjs"

const scopes = ["e2e-dev", "anomaly"]
const isInScopes = (name) => /^@(e2e-dev|anomaly)\/[a-z0-9][a-z0-9._-]{0,80}$/.test(name)
const registry = "https://registry.npmjs.org/-/"
const docsIndex = "https://e2e.com/docs/llms.txt"
const releases = { "e2e-tauri": "https://api.github.com/repos/djalmajr/e2e-tauri/releases/latest" }
const limits = { bytes: 512 * 1024, answer: 10_000, all: 45_000, atOnce: 6 }

/** The text of an address, or an error that says why there is none. It follows no redirect. */
async function fetchText(url, all) {
  let response
  try { response = await fetch(url, { redirect: "error", signal: AbortSignal.any([all, AbortSignal.timeout(limits.answer)]), headers: { accept: "application/json, text/plain" } }) }
  catch (error) { throw new Error(/Timeout|Abort/.test(error?.name) ? "no answer in time" : "no connection") }
  if (response.status !== 200) throw new Error("the answer was " + Number(response.status))
  const parts = []
  let size = 0
  try {
    for await (const part of response.body) {
      size += part.length
      if (size > limits.bytes) throw new RangeError("size")
      parts.push(part)
    }
  } catch (error) { throw new Error(error instanceof RangeError ? "the answer is too large" : "the answer was cut") }
  return Buffer.concat(parts).toString("utf8")
}

async function fetchRecord(url, all) {
  const text = await fetchText(url, all)
  let value
  try { value = JSON.parse(text) } catch { throw new Error("the answer was not understood") }
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("the answer was not understood")
  return value
}

async function latestOf(name, all) {
  const answer = await fetchRecord(releases[name] ?? registry + "package/" + name.replace("/", "%2f") + "/dist-tags", all)
  const version = releases[name] ? String(answer.tag_name ?? "").replace(/^v/, "") : answer.latest
  if (!isVersion(version)) throw new Error("the answer has no version")
  return version
}

/** The version of a package installed in a folder; undefined when there is none, or it cannot be told. */
export function installedVersion(folder, name) {
  try {
    const path = join(folder, "node_modules", name, "package.json")
    if (statSync(path).size > 1024 * 1024) return undefined
    const { version } = JSON.parse(readFileSync(path, "utf8"))
    return isVersion(version) ? version : undefined
  } catch { return undefined }
}

/** The lowest version of each package of the facts that the project has installed, in any of its folders. */
export function installedIn(root, folders) {
  const found = new Map()
  for (const name of Object.keys(facts.packages)) {
    const versions = folders.map((folder) => installedVersion(join(root, folder), name)).filter(Boolean).sort(compareVersions)
    if (versions.length) found.set(name, { lowest: versions[0], highest: versions.at(-1) })
  }
  return found
}

export const packageFolders = (project) => [...new Set([".", ...project.files.filter((path) => nameOf(path) === "package.json").map(folderOf)])].slice(0, 200)

/** Runs the jobs a few at a time; each one answers for itself. */
async function each(items, job) {
  const out = []
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limits.atOnce, items.length) }, async () => {
    while (next < items.length) { const index = next++; out[index] = await job(items[index]) }
  }))
  return out
}

const attempt = async (job) => { try { return { value: await job() } } catch (error) { return { why: error.message } } }

/** Prints what changed. Gives 0 when everything was checked, and 3 when something could not be. */
export async function news(root, print, env = process.env) {
  const say = (level, text) => print(level.padEnd(7) + " " + text)
  const all = AbortSignal.timeout(limits.all)
  const project = scan(root)
  const installed = installedIn(root, packageFolders(project))
  const { oldest, days } = ageOf(today(env))
  say("INFO", "the facts of this skill were read from " + oldest + " on, " + days + (days === 1 ? " day" : " days") + " ago; compared with the published packages now, and with what the project has installed")

  const known = new Set(Object.keys(facts.packages))
  // Any page can answer 200: a list is one only when it has a package that the facts know.
  const lists = await each(scopes, (scope) => attempt(async () => {
    const list = await fetchRecord(registry + "org/" + scope + "/package", all)
    if (!Object.keys(list).some((name) => name.startsWith("@" + scope + "/") && known.has(name))) throw new Error("the answer is not the list of its packages")
    return list
  }))
  const index = await attempt(async () => {
    const text = await fetchText(docsIndex, all)
    if (!/@e2e-dev\/web(?![\w-])/.test(text)) throw new Error("the answer is not the index of the documentation")
    return text
  })
  const published = new Set(lists.flatMap(({ value }) => Object.keys(value ?? {})).filter(isInScopes))
  const documented = new Set((index.value?.match(/@e2e-dev\/[a-z0-9][a-z0-9._-]*/g) ?? []).map((name) => name.replace(/[._-]+$/, "")).filter(isInScopes))
  const unknown = [...new Set([...published, ...documented])].filter((name) => !known.has(name)).sort()

  // The parts and what is no test tool are listed when they appear, and not followed after.
  const followed = [...known].filter((name) => !/^(a part of|not a test tool|deprecated)/.test(facts.packages[name].what))
  const answers = await each([...followed, ...unknown.slice(0, 50)], async (name) => ({ name, ...(await attempt(() => latestOf(name, all))) }))
  const failures = []
  let changes = 0

  for (const name of unknown) {
    changes++
    const answer = answers.find((other) => other.name === name)
    const version = answer?.value ?? "version not checked"
    const isReserved = version === "0.0.0"
    say("NEW", name + " " + version + (isReserved ? ", which may only reserve the name" : "") + ": the facts do not know this package" + (documented.has(name) ? "; the e2e documentation names it" : "") + "; read https://www.npmjs.com/package/" + name)
  }
  for (const { name, value, why } of answers.slice(0, followed.length)) {
    const read = versionRead(name)
    const mine = installed.get(name)
    const has = mine ? "; the project has " + (mine.lowest === mine.highest ? mine.lowest : mine.lowest + " to " + mine.highest) : ""
    if (why) { failures.push(name); say("WARN", name + ": could not check: " + why + "; the facts are of " + read + has); continue }
    if (compareVersions(value, read) > 0) {
      changes++
      const pages = [...new Set(Object.values(facts.sources).filter((row) => row.package === name).map((row) => row.url))]
      say("NEWS", name + ": " + value + " is published; the facts are of " + read + has + (pages.length ? "; read again " + pages.slice(0, 3).join(" and ") : "; " + facts.packages[name].what))
    } else if (value !== read) { changes++; say("NEWS", name + ": the published version is " + value + ", older than the " + read + " of the facts" + has) }
    else if (mine && compareVersions(mine.lowest, value) < 0) say("INFO", name + ": " + value + " is published and known" + has)
  }
  for (const [index, { why }] of lists.entries()) if (why) { failures.push("@" + scopes[index]); say("WARN", "new packages of @" + scopes[index] + ": could not check: " + why) }
  if (index.why) { failures.push(docsIndex); say("WARN", "packages named by the e2e documentation: could not check: " + index.why) }
  if (unknown.length > 50) failures.push("some of the new packages")

  if (failures.length) say("WARN", failures.length + " of " + (followed.length + scopes.length + 1) + " could not be checked: this does not mean that nothing is new")
  else if (!changes) say("OK", "nothing new: " + followed.length + " packages have the version of the facts, and the scopes " + scopes.map((scope) => "@" + scope).join(" and ") + " have no other package")
  else say("INFO", "releases to read: https://github.com/e2e-inc/e2e/releases, https://github.com/anomalyco/tear/releases, https://github.com/djalmajr/e2e-tauri/releases")
  return failures.length ? 3 : 0
}
