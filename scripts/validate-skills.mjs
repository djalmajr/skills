#!/usr/bin/env node
// Structural lint for the skills package.
//
//   node scripts/validate-skills.mjs [repo-root]
//
// Exits 1 and prints one line per problem when the package is inconsistent.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const MAX_SKILL_LINES = 500
export const MAX_DESCRIPTION = 1024
export const REPO_URL = "https://github.com/djalmajr/skills"

// Skills that write no artifacts and so declare no project root.
const NO_PROJECT_ROOT = new Set(["agile-onboarding", "agile-router"])

const ASSET_DIRS = ["templates", "references", "scripts", "assets", "agents"]

// Paths a skill tells the agent to create in the consumer project, not files it ships.
const CONSUMER_PATHS = {
  "design-workflow": ["scripts/design/"],
}

export function parseFrontmatter(text) {
  const m = text.replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---\n/)
  if (!m) return null
  const fields = {}
  const lines = m[1].split("\n")
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z_-]+):\s*(.*)$/)
    if (!kv) continue
    let [, key, value] = kv
    if (/^[>|][+-]?$/.test(value)) {
      const block = []
      while (i + 1 < lines.length && /^(\s+|$)/.test(lines[i + 1]) && lines[i + 1] !== "") {
        block.push(lines[++i].trim())
      }
      value = block.join(" ")
    }
    fields[key] = value.replace(/^["']|["']$/g, "").trim()
  }
  return fields
}

function listSkills(root) {
  const dir = join(root, "skills")
  return readdirSync(dir)
    .filter((n) => statSync(join(dir, n)).isDirectory())
    .sort()
}

const LOCAL_PATH = /(?<![\w.])((?:~\/\.|\$HOME\/|\/root\/|\/home\/[\w.-]+\/|\/Users\/[\w.-]+\/)[\w./-]*[\w/])/g

// Markdown files a skill ships (SKILL.md, references, templates), skipping installed deps.
function skillMarkdown(dir, rel = "") {
  return readdirSync(join(dir, rel), { withFileTypes: true }).flatMap((e) => {
    const p = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) return e.name === "node_modules" ? [] : skillMarkdown(dir, p)
    return /\.md(\.tmpl)?$/.test(e.name) ? [p] : []
  })
}

function shippedPathExists(skillDir, rel) {
  const clean = rel.replace(/[.,;:)]+$/, "")
  return [clean, `${clean}.tmpl`].some((p) => existsSync(join(skillDir, p)))
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/

// An HTML comment block opens, per CommonMark "HTML blocks" start condition 2,
// with `<!--` at the start of a line after at most three spaces of indentation.
// It ends on the first line that contains `-->`, that line included.
const COMMENT_OPEN = /^ {0,3}<!--/
const COMMENT_CLOSE = /-->/

// An ATX heading line, level 1 (`# `) or level 2 (`## `), or null when the line
// is not one. Up to three spaces may precede the marker, a marker without a
// following space is a paragraph, and CommonMark drops a closing `#` sequence
// preceded by a space.
function atxHeading(line) {
  const m = line.match(/^ {0,3}(#{1,2})(?:[ \t]+(.*))?$/)
  if (!m) return null
  return { level: m[1].length, text: (m[2] ?? "").replace(/(?:^|[ \t])#+$/, "").trim(), style: "atx" }
}

// The level of a setext underline (`===` is 1, `---` is 2), or null.
const SETEXT_UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/

function setextUnderline(line) {
  const m = line.match(SETEXT_UNDERLINE)
  if (!m) return null
  return m[1][0] === "=" ? 1 : 2
}

// Every real heading -- ATX level 1/2 or setext level 1/2 -- indexed by the line
// where it starts. A setext heading starts on its text line, with its underline
// on the next line; a `---` after a blank line is a thematic break, not an
// underline. A heading inside a fenced code block or an HTML comment block is
// not real.
function realHeadings(lines, masked) {
  const headings = new Array(lines.length).fill(null)
  for (let i = 0; i < lines.length; i++) {
    if (masked[i]) continue
    const atx = atxHeading(lines[i])
    if (atx) {
      headings[i] = atx
      continue
    }
    if (i === 0) continue
    const level = setextUnderline(lines[i])
    if (level === null) continue
    const text = lines[i - 1]
    if (masked[i - 1] || text.trim() === "" || atxHeading(text) || setextUnderline(text) !== null) continue
    headings[i - 1] = { level, text: text.trim(), style: "setext" }
  }
  return headings
}

// Marks the lines that belong to a fenced code block or an HTML comment block:
// a `## ` on one of them is not a rendered heading. Both blocks open only at
// the start of a line, so a marker inside a fence is literal code and a `<!--`
// after other text on a line is inline HTML, not a block. Delimiter lines count
// as masked, like the fence delimiters. An unclosed block runs to the end of
// the file.
function maskedLines(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n")
  const masked = new Array(lines.length).fill(false)
  let fence = null
  let comment = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (fence !== null) {
      masked[i] = true
      const m = line.match(FENCE_CLOSE)
      if (m && m[1][0] === fence.char && m[1].length >= fence.length) fence = null
      continue
    }
    if (comment) {
      masked[i] = true
      if (COMMENT_CLOSE.test(line)) comment = false
      continue
    }
    const m = line.match(FENCE_OPEN)
    // A backtick fence's info string cannot contain a backtick, so such a line
    // is a paragraph, not a fence.
    if (m && !(m[1][0] === "`" && m[2].includes("`"))) {
      fence = { char: m[1][0], length: m[1].length }
      masked[i] = true
      continue
    }
    if (COMMENT_OPEN.test(line)) {
      masked[i] = true
      if (!COMMENT_CLOSE.test(line)) comment = true
    }
  }
  return { lines, masked }
}

// Ranges of the real ATX `## <heading>` sections, from a heading to the next
// real level-1 or level-2 heading (ATX or setext), or the end of the file. A
// heading inside a fenced code block or an HTML comment block is not real.
function sectionRanges(text, heading) {
  const { lines, masked } = maskedLines(text)
  const headings = realHeadings(lines, masked)
  const ranges = []
  for (let i = 0; i < lines.length; i++) {
    const h = headings[i]
    if (!h || h.style !== "atx" || h.level !== 2 || h.text !== heading) continue
    let end = lines.length
    for (let j = i + 1; j < lines.length; j++) {
      if (headings[j]) {
        end = j
        break
      }
    }
    ranges.push({ start: i, end })
  }
  return { lines, ranges, headings }
}

// Body of the first `## <heading>` section, fenced content included. Null when
// the heading is absent or appears only inside a fence or an HTML comment.
export function sectionText(text, heading) {
  const { lines, ranges } = sectionRanges(text, heading)
  return ranges.length === 0 ? null : lines.slice(ranges[0].start + 1, ranges[0].end).join("\n")
}

// Escapes every regex metacharacter of a literal such as a folder name.
export function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

// The exact body every `## Improving this skill` section carries, with the
// skill's own folder in place of `<name>`. The section is compared literally:
// any other wording, URL or folder is an error.
const IMPROVING_BODY = `
This skill is maintained at ${REPO_URL}, in \`skills/<name>/\`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's \`AGENTS.md\`: English, \`npm test\` before the pull request.
`

function canonicalImproving(name) {
  return IMPROVING_BODY.replace("<name>", () => name)
}

// A section body compares after normalizing line endings and trailing
// whitespace at its end; every other difference is a mismatch.
function normalizeSection(body) {
  return body.replace(/\r\n/g, "\n").replace(/\s+$/, "")
}

// First line where the actual body leaves the canonical one, or null. A line
// one text has and the other does not is shown as the end of the section; a
// trailing newline alone is not a difference.
function firstDifferentLine(expected, actual) {
  const canonical = expected.split("\n")
  const found = actual.split("\n")
  for (let i = 0; i < Math.max(canonical.length, found.length); i++) {
    if ((canonical[i] ?? "") === (found[i] ?? "")) continue
    const want = canonical[i] === undefined ? "end of section" : JSON.stringify(canonical[i])
    const got = found[i] === undefined ? "end of section" : JSON.stringify(found[i])
    return `line ${i + 1}: expected ${want}, found ${got}`
  }
  return null
}

// Strict YAML parsers (the skills CLI's included) reject a plain scalar that
// contains ": ", and the installer then skips the whole skill.
export function plainScalarColons(text) {
  const match = text.match(/^---\n([\s\S]*?)\n---/)
  if (!match) return []
  // A colon followed by a space or a tab, or a colon ending the value, is a
  // mapping indicator in a plain scalar. A "#" after whitespace starts a comment.
  const indicator = (value) => /:[ \t]/.test(value) || value.endsWith(":")
  const stripComment = (value) => value.replace(/[ \t]#.*$/, "").trim()
  const keys = []
  let block = null // indent of the key that opened a > or | block scalar
  let quote = null // open quote of a quoted scalar that spans lines
  let plain = null // { indent, key } of the plain scalar that may continue
  for (const line of match[1].split("\n")) {
    const trimmed = line.trim()
    if (trimmed === "" || trimmed.startsWith("#")) continue
    const indent = line.length - line.trimStart().length
    if (block !== null) {
      if (indent > block) continue
      block = null
    }
    if (quote !== null) {
      if (trimmed.includes(quote)) quote = null
      continue
    }
    if (plain !== null && indent > plain.indent) {
      if (indicator(stripComment(trimmed)) && !keys.includes(plain.key)) keys.push(plain.key)
      continue
    }
    plain = null
    const m = line.match(/^\s*(?:-\s+)?([A-Za-z_][\w.-]*):(?:[ \t]+(.*))?$/)
    if (!m) continue
    const key = m[1]
    const value = stripComment(m[2] ?? "")
    if (value === "") continue
    if (/^[>|]/.test(value)) {
      block = indent
      continue
    }
    if (/^["']/.test(value)) {
      if (value.length === 1 || !value.endsWith(value[0])) quote = value[0]
      continue
    }
    if (/^[[{&*!]/.test(value)) continue
    if (indicator(value)) {
      if (!keys.includes(key)) keys.push(key)
      continue
    }
    plain = { indent, key }
  }
  return keys
}

export function validate(root) {
  const errors = []
  const err = (where, msg) => errors.push(`${where}: ${msg}`)
  const skills = listSkills(root)
  const known = new Set(skills)
  const agile = skills.filter((s) => s.startsWith("agile-"))

  for (const name of skills) {
    const dir = join(root, "skills", name)
    const file = join(dir, "SKILL.md")
    const where = `skills/${name}/SKILL.md`
    if (!existsSync(file)) {
      err(`skills/${name}`, "missing SKILL.md")
      continue
    }
    const text = readFileSync(file, "utf8")
    const fm = parseFrontmatter(text)
    if (!fm) {
      err(where, "missing YAML frontmatter")
      continue
    }
    for (const key of plainScalarColons(text))
      err(where, `frontmatter ${key} has an unquoted ": " that strict YAML parsers reject; quote the value or fold it with >`)
    if (fm.name !== name) err(where, `frontmatter name "${fm.name}" differs from directory`)
    if (!fm.description) err(where, "empty description")
    else if (fm.description.length > MAX_DESCRIPTION)
      err(where, `description has ${fm.description.length} chars (max ${MAX_DESCRIPTION})`)

    const language = sectionText(text, "Language")
    if (language === null) err(where, "missing ## Language section")
    else if (!/user's language/.test(language) || !/explicitly asks/.test(language) || !/documents a language rule/.test(language) || !/rule wins/.test(language))
      err(where, "Language section must default to the user's language, allow another when the user explicitly asks, and defer to a language rule the project documents")
    if (sectionText(text, "Prompting") === null) err(where, "missing ## Prompting section")
    if (!NO_PROJECT_ROOT.has(name) && sectionText(text, "Project root") === null)
      err(where, "missing ## Project root section")

    const { lines: skillLines, ranges: improvingRanges, headings } = sectionRanges(text, "Improving this skill")
    const improvingHeadings = headings.filter((h) => h !== null && h.text === "Improving this skill")
    if (improvingRanges.length === 0) err(where, "missing ## Improving this skill section")
    else if (improvingHeadings.length > 1) err(where, "Improving this skill section appears more than once")
    else {
      const improving = skillLines.slice(improvingRanges[0].start + 1, improvingRanges[0].end).join("\n")
      const diff = firstDifferentLine(normalizeSection(canonicalImproving(name)), normalizeSection(improving))
      if (diff !== null) err(where, `Improving this skill section differs from the canonical text (${diff})`)
    }

    const lines = text.replace(/\n$/, "").split("\n").length
    if (lines > MAX_SKILL_LINES)
      err(where, `${lines} lines (max ${MAX_SKILL_LINES}); move detail to references/`)

    const consumer = CONSUMER_PATHS[name] ?? []
    const pathRe = new RegExp(`(?<![\\w./-])((?:${ASSET_DIRS.join("|")})/[\\w./-]*[\\w/])`, "g")
    for (const [, rel] of text.matchAll(pathRe)) {
      if (consumer.some((c) => rel.startsWith(c))) continue
      if (!shippedPathExists(dir, rel)) err(where, `references missing file ${rel}`)
    }

    for (const rel of skillMarkdown(dir)) {
      const md = readFileSync(join(dir, rel), "utf8")
      for (const [, path] of md.matchAll(LOCAL_PATH))
        err(`skills/${name}/${rel}`, `points at a machine-local path ${path}; bundle the file in the skill instead`)
    }

    for (const [, ref] of text.matchAll(/(?<![\w./-])((?:agile|qa|ux)-[a-z]+(?:-[a-z]+)*)\b/g)) {
      if (!known.has(ref)) err(where, `mentions unknown skill ${ref}`)
    }
  }

  // Manifest
  const manifestPath = join(root, "skills.json")
  if (!existsSync(manifestPath)) err("skills.json", "missing")
  else {
    const listed = JSON.parse(readFileSync(manifestPath, "utf8")).skills.flatMap((g) => g.skills)
    for (const s of skills) if (!listed.includes(s)) err("skills.json", `does not list ${s}`)
    for (const s of listed) if (!known.has(s)) err("skills.json", `lists missing skill ${s}`)
    if (new Set(listed).size !== listed.length) err("skills.json", "has duplicate entries")
  }

  // Router knows every agile skill and nothing else.
  const routerPath = join(root, "skills/agile-router/SKILL.md")
  if (existsSync(routerPath)) {
    const router = readFileSync(routerPath, "utf8")
    for (const s of agile) {
      if (s !== "agile-router" && !new RegExp(`/${escapeRegExp(s)}(?![\\w-])`).test(router))
        err("skills/agile-router/SKILL.md", `does not route to /${s}`)
    }
    for (const [, cmd] of router.matchAll(/`\/([a-z]+-[a-z][\w-]*)`/g)) {
      if (!cmd.startsWith("agile-")) err("skills/agile-router/SKILL.md", `routes to non-agile /${cmd}`)
    }
  }

  // Human indexes list every skill and keep the total right.
  const readme = join(root, "README.md")
  if (existsSync(readme)) {
    const text = readFileSync(readme, "utf8")
    for (const s of skills)
      if (!new RegExp(`^\\|\\s*${escapeRegExp(s)}\\s*\\|`, "m").test(text)) err("README.md", `skill table lacks ${s}`)
    const total = text.match(/^## Skills \((\d+)\)/m)
    if (total && Number(total[1]) !== skills.length)
      err("README.md", `heading says ${total[1]} skills, found ${skills.length}`)
  }
  const docsIndex = join(root, "docs/skills/README.md")
  if (existsSync(docsIndex)) {
    const text = readFileSync(docsIndex, "utf8")
    for (const s of skills) if (!text.includes(`[${s}]`)) err("docs/skills/README.md", `lacks ${s}`)
  }

  return errors
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), ".."))
  const errors = validate(root)
  if (errors.length) {
    for (const e of errors) console.error(e)
    console.error(`\n${errors.length} problem(s) in ${listSkills(root).length} skills`)
    process.exit(1)
  }
  console.log(`ok  ${listSkills(root).length} skills valid`)
}
