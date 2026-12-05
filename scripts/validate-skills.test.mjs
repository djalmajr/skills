import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterEach, beforeEach, test } from "node:test"
import { MAX_SKILL_LINES, validate } from "./validate-skills.mjs"

let root

function write(rel, text) {
  const p = join(root, rel)
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, text)
}

function improving(name) {
  return `## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in \`skills/${name}/\`. Propose the change upstream.

- Keep the proposal generic.`
}

function skill(name, body = "", description = `Does ${name}. Use when testing.`) {
  const sections = `\n## Project root\n\n## Prompting\n\n${improving(name)}\n`
  write(`skills/${name}/SKILL.md`, `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n${sections}${body}\n`)
}

function manifest(names) {
  write("skills.json", JSON.stringify({ skills: [{ source: "x/y", skills: names }] }))
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "validate-skills-"))
  skill("agile-story", "See `templates/story.md`.")
  write("skills/agile-story/templates/story.md", "# story\n")
  skill("agile-router", "Use `/agile-story`.")
  skill("plan-goal")
  manifest(["agile-router", "agile-story", "plan-goal"])
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

test("a consistent package passes", () => {
  assert.deepEqual(validate(root), [])
})

test("manifest must match the skill directories", () => {
  manifest(["agile-router", "agile-story", "aim-init"])
  assert.deepEqual(validate(root).sort(), [
    "skills.json: does not list plan-goal",
    "skills.json: lists missing skill aim-init",
  ])
})

test("frontmatter name must match the directory", () => {
  write("skills/plan-goal/SKILL.md", `---\nname: plan\ndescription: x\n---\n## Project root\n## Prompting\n\n${improving("plan-goal")}\n`)
  assert.deepEqual(validate(root), ['skills/plan-goal/SKILL.md: frontmatter name "plan" differs from directory'])
})

test("folded multi-line descriptions are read", () => {
  write("skills/plan-goal/SKILL.md", `---\nname: plan-goal\ndescription: >\n  Line one\n  line two.\n---\n## Project root\n## Prompting\n\n${improving("plan-goal")}\n`)
  assert.deepEqual(validate(root), [])
})

test("missing bundled file is reported, .tmpl variant accepted", () => {
  skill("plan-goal", "Uses `templates/plan.md` and `scripts/run.sh`.")
  write("skills/plan-goal/scripts/run.sh.tmpl", "")
  assert.deepEqual(validate(root), ["skills/plan-goal/SKILL.md: references missing file templates/plan.md"])
})

test("unknown agile skill mention is reported", () => {
  skill("plan-goal", "Then run agile-pen.")
  assert.deepEqual(validate(root), ["skills/plan-goal/SKILL.md: mentions unknown skill agile-pen"])
})

test("router must cover every agile skill and only agile skills", () => {
  skill("agile-epic")
  manifest(["agile-epic", "agile-router", "agile-story", "plan-goal"])
  skill("agile-router", "Use `/agile-story` or `/plan-goal`.")
  assert.deepEqual(validate(root).sort(), [
    "skills/agile-router/SKILL.md: does not route to /agile-epic",
    "skills/agile-router/SKILL.md: routes to non-agile /plan-goal",
  ])
})

test("SKILL.md over the line budget is reported", () => {
  skill("plan-goal", "x\n".repeat(MAX_SKILL_LINES))
  assert.match(validate(root)[0], /plan-goal\/SKILL.md: \d+ lines/)
})

test("README table and count must match", () => {
  write("README.md", "## Skills (2)\n\n| agile-story | x |\n| agile-router | x |\n")
  assert.deepEqual(validate(root).sort(), [
    "README.md: heading says 2 skills, found 3",
    "README.md: skill table lacks plan-goal",
  ])
})

test("convention sections are required, project root only where artifacts are written", () => {
  write("skills/plan-goal/SKILL.md", "---\nname: plan-goal\ndescription: x\n---\n")
  write("skills/agile-router/SKILL.md", `---\nname: agile-router\ndescription: x\n---\n## Prompting\nUse \`/agile-story\`.\n\n${improving("agile-router")}\n`)
  assert.deepEqual(validate(root).sort(), [
    "skills/plan-goal/SKILL.md: missing ## Improving this skill section",
    "skills/plan-goal/SKILL.md: missing ## Project root section",
    "skills/plan-goal/SKILL.md: missing ## Prompting section",
  ])
})

test("the Improving this skill section is required", () => {
  write("skills/plan-goal/SKILL.md", "---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n")
  assert.deepEqual(validate(root), ["skills/plan-goal/SKILL.md: missing ## Improving this skill section"])
})

test("the Improving this skill section must name the skill's own folder", () => {
  write("skills/plan-goal/SKILL.md", `---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n${improving("agile-story")}\n`)
  assert.deepEqual(validate(root), ["skills/plan-goal/SKILL.md: Improving this skill section does not name skills/plan-goal/"])
})

test("the Improving this skill section must point at the repository", () => {
  write("skills/plan-goal/SKILL.md", "---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n## Improving this skill\n\nMaintained in `skills/plan-goal/`.\n")
  assert.deepEqual(validate(root), ["skills/plan-goal/SKILL.md: Improving this skill section does not point at https://github.com/djalmajr/skills"])
})

test("a correct Improving this skill section passes", () => {
  skill("plan-goal")
  assert.deepEqual(validate(root), [])
})

test("a section heading inside a fence does not count", () => {
  write(
    "skills/plan-goal/SKILL.md",
    "---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n```md\n## Improving this skill\n\nMaintained at https://github.com/djalmajr/skills, in `skills/plan-goal/`.\n```\n",
  )
  assert.deepEqual(validate(root), ["skills/plan-goal/SKILL.md: missing ## Improving this skill section"])
})

test("a fenced ## heading inside the Improving section does not end it", () => {
  write(
    "skills/plan-goal/SKILL.md",
    "---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n## Improving this skill\n\n```md\n## Example\nSample.\n```\n\nThis skill is maintained at https://github.com/djalmajr/skills, in `skills/plan-goal/`.\n",
  )
  assert.deepEqual(validate(root), [])
})

test("a fenced ## Prompting does not satisfy the requirement", () => {
  write(
    "skills/plan-goal/SKILL.md",
    `---\nname: plan-goal\ndescription: x\n---\n## Project root\n\n\`\`\`\n## Prompting\n\`\`\`\n\n${improving("plan-goal")}\n`,
  )
  assert.deepEqual(validate(root), ["skills/plan-goal/SKILL.md: missing ## Prompting section"])
})

test("a fenced ## Project root does not satisfy the requirement", () => {
  write(
    "skills/plan-goal/SKILL.md",
    `---\nname: plan-goal\ndescription: x\n---\n## Prompting\n\n~~~\n## Project root\n~~~\n\n${improving("plan-goal")}\n`,
  )
  assert.deepEqual(validate(root), ["skills/plan-goal/SKILL.md: missing ## Project root section"])
})

test("tilde fences are fences too", () => {
  write(
    "skills/plan-goal/SKILL.md",
    "---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n~~~md\n## Improving this skill\n\nMaintained at https://github.com/djalmajr/skills, in `skills/plan-goal/`.\n~~~\n",
  )
  assert.deepEqual(validate(root), ["skills/plan-goal/SKILL.md: missing ## Improving this skill section"])
})

test("an unclosed fence swallows the rest of the file", () => {
  write(
    "skills/plan-goal/SKILL.md",
    "---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n```md\n## Improving this skill\n\nMaintained at https://github.com/djalmajr/skills, in `skills/plan-goal/`.\n",
  )
  assert.deepEqual(validate(root), ["skills/plan-goal/SKILL.md: missing ## Improving this skill section"])
})

test("a fence closes only on a fence of at least the same length and character", () => {
  write(
    "skills/plan-goal/SKILL.md",
    "---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n````md\n```\n~~~~\n## Improving this skill\n\nMaintained at https://github.com/djalmajr/skills, in `skills/plan-goal/`.\n````\n",
  )
  assert.deepEqual(validate(root), ["skills/plan-goal/SKILL.md: missing ## Improving this skill section"])
})

test("a heading on the last line does not crash", () => {
  write(
    "skills/plan-goal/SKILL.md",
    "---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n## Improving this skill",
  )
  assert.deepEqual(validate(root).sort(), [
    "skills/plan-goal/SKILL.md: Improving this skill section does not name skills/plan-goal/",
    "skills/plan-goal/SKILL.md: Improving this skill section does not point at https://github.com/djalmajr/skills",
  ])
})

test("the repository URL must be an exact token", () => {
  for (const suffix of ["-evil", "2", ".md", "/../other", "/_x", ".extra"]) {
    write(
      "skills/plan-goal/SKILL.md",
      `---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n## Improving this skill\n\nMaintained at https://github.com/djalmajr/skills${suffix}, in \`skills/plan-goal/\`.\n`,
    )
    assert.deepEqual(
      validate(root),
      ["skills/plan-goal/SKILL.md: Improving this skill section does not point at https://github.com/djalmajr/skills"],
      `suffix ${JSON.stringify(suffix)} must be rejected`,
    )
  }
})

test("the URL host dots are literal, not any character", () => {
  for (const host of ["https://github-com/djalmajr/skills", "https://githubXcom/djalmajr/skills"]) {
    write(
      "skills/plan-goal/SKILL.md",
      `---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n## Improving this skill\n\nMaintained at ${host}, in \`skills/plan-goal/\`.\n`,
    )
    assert.deepEqual(
      validate(root),
      ["skills/plan-goal/SKILL.md: Improving this skill section does not point at https://github.com/djalmajr/skills"],
      `host ${JSON.stringify(host)} must be rejected`,
    )
  }
})

test("the repository URL must not be embedded in another URL", () => {
  for (const prefix of [
    "https://evil.example/?next=",
    "https://evil.example/",
    "https://evil.example?",
    "https://evil.example/?a=1&",
  ]) {
    write(
      "skills/plan-goal/SKILL.md",
      `---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n## Improving this skill\n\nMaintained at ${prefix}https://github.com/djalmajr/skills, in \`skills/plan-goal/\`.\n`,
    )
    assert.deepEqual(
      validate(root),
      ["skills/plan-goal/SKILL.md: Improving this skill section does not point at https://github.com/djalmajr/skills"],
      `prefix ${JSON.stringify(prefix)} must be rejected`,
    )
  }
})

test("a bare URL counts at a line start, after ( and inside <>", () => {
  for (const body of [
    "https://github.com/djalmajr/skills, in `skills/plan-goal/`.",
    "See (https://github.com/djalmajr/skills) for `skills/plan-goal/`.",
    "See <https://github.com/djalmajr/skills> for `skills/plan-goal/`.",
  ]) {
    write(
      "skills/plan-goal/SKILL.md",
      `---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n## Improving this skill\n\n${body}\n`,
    )
    assert.deepEqual(validate(root), [], `body ${JSON.stringify(body)} must be accepted`)
  }
})

test("a link whose text is the URL but whose destination is elsewhere is rejected", () => {
  for (const destination of [
    "https://evil.example",
    "https://github.com/djalmajr/skills-evil",
  ]) {
    write(
      "skills/plan-goal/SKILL.md",
      `---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n## Improving this skill\n\nThis skill is maintained at https://github.com/djalmajr/skills, in \`skills/plan-goal/\`.\n\nSee [https://github.com/djalmajr/skills](${destination}).\n`,
    )
    assert.deepEqual(
      validate(root),
      [
        `skills/plan-goal/SKILL.md: Improving this skill section links https://github.com/djalmajr/skills to ${destination}, which is not the repository URL`,
      ],
      `destination ${JSON.stringify(destination)} must be named`,
    )
  }
})

test("a link pointing at the repository counts as the reference", () => {
  write(
    "skills/plan-goal/SKILL.md",
    "---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n## Improving this skill\n\nSee [the repository](https://github.com/djalmajr/skills), in `skills/plan-goal/`.\n",
  )
  assert.deepEqual(validate(root), [])
})

test("a URL only inside a fence does not satisfy the Improving section", () => {
  write(
    "skills/plan-goal/SKILL.md",
    "---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n## Improving this skill\n\nPropose the change in `skills/plan-goal/`; the repository is shown below.\n\n```md\nMaintained at https://github.com/djalmajr/skills.\n```\n",
  )
  assert.deepEqual(validate(root), ["skills/plan-goal/SKILL.md: Improving this skill section does not point at https://github.com/djalmajr/skills"])
})

test("a folder name only inside a fence does not satisfy the Improving section", () => {
  write(
    "skills/plan-goal/SKILL.md",
    "---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n## Improving this skill\n\nThis skill is maintained at https://github.com/djalmajr/skills.\n\n```md\nPropose the change in `skills/plan-goal/`.\n```\n",
  )
  assert.deepEqual(validate(root), ["skills/plan-goal/SKILL.md: Improving this skill section does not name skills/plan-goal/"])
})

test("the repository URL passes before a comma, a sentence period, a space or the end of the line", () => {
  for (const tail of [", in `skills/plan-goal/`.", ".", " and `skills/plan-goal/`.", ""]) {
    write(
      "skills/plan-goal/SKILL.md",
      `---\nname: plan-goal\ndescription: x\n---\n## Project root\n## Prompting\n\n## Improving this skill\n\nSee \`skills/plan-goal/\`, maintained at https://github.com/djalmajr/skills${tail}\n`,
    )
    assert.deepEqual(validate(root), [], `tail ${JSON.stringify(tail)} must be accepted`)
  }
})

test("CRLF files parse, the line budget is exact, and plain paths are not commands", () => {
  write("skills/plan-goal/SKILL.md", "---\r\nname: plan-goal\r\ndescription: x\r\n---\r\n## Project root\r\n## Prompting\r\n\r\n## Improving this skill\r\n\r\nThis skill is maintained at https://github.com/djalmajr/skills, in `skills/plan-goal/`.\r\n")
  skill("agile-router", "Use `/agile-story`; scratch files go to `/tmp`.")
  assert.deepEqual(validate(root), [])
  const header = `---\nname: agile-story\ndescription: x\n---\n## Project root\n## Prompting\n\n${improving("agile-story")}\n`
  const pad = MAX_SKILL_LINES - header.split("\n").length + 1
  write("skills/agile-story/SKILL.md", header + "x\n".repeat(pad))
  assert.deepEqual(validate(root), [])
})

test("router coverage needs the exact skill name", () => {
  skill("agile-pro")
  manifest(["agile-pro", "agile-router", "agile-story", "plan-goal"])
  skill("agile-router", "Use `/agile-story` or `/agile-prototype`.")
  assert.ok(validate(root).includes("skills/agile-router/SKILL.md: does not route to /agile-pro"))
})

test("machine-local paths are rejected in references and templates too", () => {
  write("skills/plan-goal/references/notes.md", "Copy from $HOME/.config/x.md or /root/.agents/y.md.")
  assert.deepEqual(validate(root).sort(), [
    "skills/plan-goal/references/notes.md: points at a machine-local path $HOME/.config/x.md; bundle the file in the skill instead",
    "skills/plan-goal/references/notes.md: points at a machine-local path /root/.agents/y.md; bundle the file in the skill instead",
  ])
})

test("machine-local paths are rejected", () => {
  skill("plan-goal", "Apply `~/.agents/rules/code-review.md` and /home/me/notes.md. Import alias `~/components/ui/` is fine.")
  assert.deepEqual(validate(root).sort(), [
    "skills/plan-goal/SKILL.md: points at a machine-local path /home/me/notes.md; bundle the file in the skill instead",
    "skills/plan-goal/SKILL.md: points at a machine-local path ~/.agents/rules/code-review.md; bundle the file in the skill instead",
  ])
})
