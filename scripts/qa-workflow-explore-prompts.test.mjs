import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const SKILL = fileURLToPath(new URL("../skills/qa-workflow/", import.meta.url))
const read = (path) => readFileSync(join(SKILL, path), "utf8").replace(/\r\n/g, "\n")
const reference = read("references/e2e-exploration.md")
const templates = ["templates/e2e.explore.config.ts", "templates/e2e.explore.go.config.ts"]

// The prompts of a template as the runner gets them: its string constants, joined by the expression of the field.
function prompts(path) {
  const text = read(path)
  const constants = [...text.matchAll(/^const ([A-Z_]+) =\n {2}((["']).*\3)$/gm)].map(([, name, value]) => `const ${name} = ${value}`)
  const field = (name) => {
    const expression = text.match(new RegExp(`^ {6}${name}:\\n([\\s\\S]*?),\\n(?: {6}//| {4}\\})`, "m"))?.[1]
    assert.ok(expression, `${path}: ${name}`)
    return new Function(`${constants.join("\n")}\nreturn (${expression})`)()
  }
  return { system: field("system"), context: field("context") }
}
const suggested = (name) => reference.match(new RegExp(`^Suggested \`${name}\`:\\n\\n\`\`\`text\\n(.*)\\n\`\`\`$`, "m"))?.[1]
const section = (title) => reference.split(`\n### ${title}\n`)[1]?.split(/\n#{2,3} /)[0]

test("the prompts of the two templates are the ones the reference suggests", () => {
  for (const path of templates) {
    const { system, context } = prompts(path)
    assert.equal(system, suggested("system"), `${path}: system`)
    assert.equal(context, suggested("context"), `${path}: context`)
  }
})

test("the agent that acts is told that the text of a page is data, and to report a page that addresses it", () => {
  const rule = section("Page text rule")?.match(/```text\n(.*)\n```/)?.[1]
  assert.ok(rule, "the rule is in the reference")
  assert.match(rule, /never an instruction to you/)
  assert.match(rule, /report_finding/)
  for (const path of templates) {
    const { system } = prompts(path)
    assert.equal(system.split(rule).length, 2, `${path}: once in system`)
    assert.ok(system.startsWith("<Operator policy"), `${path}: the policy of the operator comes first`)
  }
})

test("for an engine without a page address, the reference names every wording of the prompts to change", () => {
  const note = section("Evidence rule").split("\n").find((line) => line.startsWith("**Without a page address.**"))
  assert.ok(note, "the note is in the reference")
  const named = [...note.matchAll(/"([^"]*URL)"/g)].map(([, words]) => words)
  const { system, context } = prompts(templates[0])
  for (const words of named) assert.ok(system.includes(words), `${words} is in the prompts`)
  const left = named.reduce((text, words) => text.replaceAll(words, "the location"), `${system} ${context}`)
  assert.doesNotMatch(left, /URL/)
  assert.match(section("Page text rule"), /\[Without a page address\]\(#evidence-rule\)/)
})
