// The second example project, run for real: a page in Chrome, its API, and two
// personas with different roles.
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { findChrome } from "../skills/qa-workflow/templates/coverage/examples/web/test/chrome.mjs"
import { cleanUp, coverage, project, report, write } from "./qa-workflow-coverage-fixture.test.mjs"

// The runner of this repository has Chrome; a machine without it says so.
const skip = findChrome() === null && !process.env.CI ? "Chrome is not installed" : false

let root
before(() => {
  if (skip) return
  root = project({}, { example: "web" })
  const run = coverage(root, ["run"])
  assert.equal(run.status, 0, run.all)
})
after(cleanUp)

const walk = (persona, role) => coverage(root, ["run", "--only", "explore", "--journey", "keep-list", "--persona", persona, "--", "node", "test/walk.mjs", role])
const pairs = (result) => Object.fromEntries(result.journeys[0].explorations.map((e) => [e.persona, e.status]))

test("the tests are measured in the page, in the server, by screen and by operation", { skip }, () => {
  const { total, status, notMeasured, errors } = report(root)
  assert.equal(status, 3)
  assert.deepEqual(errors, [])
  assert.deepEqual(total["surface:screen"].sum.used, { hit: 1, total: 2 })
  assert.deepEqual(total["surface:operation"].sum, { used: { hit: 2, total: 3 }, outcomes: { hit: 3, total: 6 } })
  assert.deepEqual(total["platform:page"].sum.functions, { hit: 5, total: 7 })
  assert.ok(total["platform:server"].sum.functions.hit > 0)
  assert.deepEqual(notMeasured, [{ what: "deployments", reason: "the image is built and started only by the release job", items: ["container image"] }])
  assert.match(coverage(root, ["report"]).stdout, /deployments:\n {2}not measured: the image is built/)
})

test("each journey and persona pair counts apart, and only what its role may do", { skip }, () => {
  assert.equal(walk("editor", "admin").status, 0)
  assert.equal(coverage(root, ["record", "--journey", "keep-list", "--persona", "editor"]).status, 0)
  const one = report(root, "--missing")
  assert.deepEqual(pairs(one), { editor: "current", visitor: "never" })
  assert.deepEqual(one.missing.explorations, [{ journey: "keep-list", persona: "visitor", status: "never" }])
  const visitor = one.personas.find((p) => p.id === "visitor")
  assert.deepEqual(visitor.journeys, { current: 0, partial: 0, expired: 0, never: 1 })
  assert.deepEqual(visitor.surfaces.screen, { hit: 0, total: 1 }) // a reader may not open /admin
  const editor = one.personas.find((p) => p.id === "editor")
  assert.deepEqual([editor.surfaces.screen, editor.surfaces.operation], [{ hit: 1, total: 2 }, { hit: 3, total: 3 }])
  assert.deepEqual(one.rolesWithoutPersona, ["auditor"])

  assert.equal(walk("visitor", "reader").status, 0)
  assert.equal(coverage(root, ["record", "--journey", "keep-list", "--persona", "visitor"]).status, 0)
  const both = report(root)
  assert.deepEqual(pairs(both), { editor: "current", visitor: "current" })
  assert.deepEqual(both.total["surface:screen"].sum.used, { hit: 2, total: 2 })
  assert.deepEqual(both.total["platform:page"].sum.functions, { hit: 7, total: 7 })
  const only = report(root, "--persona", "visitor")
  assert.deepEqual(only.total["surface:screen"].sum.used, { hit: 1, total: 1 })
  assert.deepEqual(only.total["surface:operation"].sum.used, { hit: 2, total: 3 })

  // The text of a persona makes only its own explorations expire.
  write(root, "personas/visitor.md", "---\nid: visitor\nrole: reader\n---\n\nNow in a hurry.\n")
  const changed = report(root)
  assert.deepEqual(pairs(changed), { editor: "current", visitor: "expired" })
  assert.deepEqual(changed.journeys[0].explorations[1].changed, ["personas/visitor.md"])
  assert.deepEqual(changed.personas.find((p) => p.id === "visitor").surfaces.screen, { hit: 0, total: 1 })
})
