# Skill guides

Human-facing notes moved out of individual skill folders.

`SKILL.md` remains the agent entrypoint and source of truth for invocation behavior. These pages are for humans who want to understand the workflow before using or changing a skill. Conventions that span every skill (Project root, Prompting, samples) are documented once at [`../conventions.md`](../conventions.md) — not duplicated here.

## Agile (16)

| Skill | One-liner |
|---|---|
| [agile-intake](agile-intake.md) | Vague problem → structured intake + recommended next artifact |
| [agile-roadmap](agile-roadmap.md) | Multi-phase initiative → sequenced roadmap with dependencies |
| [agile-epic](agile-epic.md) | Initiative → epic overview + N story files |
| [agile-story](agile-story.md) | Drafted story → execution plan with Test-first plan |
| [agile-tdd](agile-tdd.md) | Red-Green-Refactor coaching + optional enforcement layer |
| [agile-refinement](agile-refinement.md) | Validate planning artifacts + review code |
| [agile-status](agile-status.md) | Checkpoint / consolidation / closure modes |
| [agile-sprint](agile-sprint.md) | Plan a sprint: objective, items, capacity |
| [agile-reconcile](agile-reconcile.md) | Planned vs done: added value outside the scope, mapped to cards |
| [agile-release](agile-release.md) | Release record of a version for the client, built from the reconciliation |
| [agile-review](agile-review.md) | Sprint review, metrics, and demo for stakeholders |
| [agile-retro](agile-retro.md) | Retrospective with improvement actions |
| [agile-router](agile-router.md) | Decide which skill to invoke |
| [agile-onboarding](agile-onboarding.md) | Onboard a new team member |
| [agile-proto](agile-proto.md) | Static browser prototype process; UI via the `htm-ui` skill |
| [agile-design](agile-design.md) | Screens, states, and flows in any design tool |

## Documentation (1)

| Skill | One-liner |
|---|---|
| [docs-workflow](docs-workflow.md) | Document an existing system from its code: three audiences, retroactive ADRs, script-verified `file:line` citations; write, adopt, lint, update |

## Design (2)

| Skill | One-liner |
|---|---|
| [design-workflow](design-workflow.md) | Set up the UI contract in the root DESIGN.md and check that the implementation matches it |
| [excalidraw](../../skills/excalidraw/SKILL.md) | Author & edit `.excalidraw` scenes; render and convert Mermaid with the official CLI |

## Media (2)

| Skill | One-liner |
|---|---|
| [create-audio](create-audio.md) | Spoken audio (podcast / tutorial / VO); asks which engine |
| [create-video](create-video.md) | Screencast (Playwright) or composed video (Manim primary, HyperFrames HTML/JS) |

## Orchestration

| Skill | Purpose |
|---|---|
| [create-checklist](create-checklist.md) | Install and check session checklist guards |

`herdr-agents` moved to [djalmajr/herdr-soho](https://github.com/djalmajr/herdr-soho)
as `herdr-soho`; see [herdr-agents.md](herdr-agents.md).

## Planning (1)

| Skill | One-liner |
|---|---|
| [plan-goal](plan-goal.md) | One plan with checklist + clipboard copy + paste-ready goal prompt |

## Product (1)

| Skill | One-liner |
|---|---|
| [product-interview](product-interview.md) | Exhaustive requirements interview → confirmed scope for planning, design, or estimating |

## UX (1)

| Skill | One-liner |
|---|---|
| [ux-flows](ux-flows.md) | Set up a project, walk a journey as a persona, explore it with e2e, and turn findings into regressions. |
