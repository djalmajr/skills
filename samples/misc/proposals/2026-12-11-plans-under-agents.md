---
status: applied
reviewed: 2026-12-11
resolution: "Planning artifacts now default to the local, git-ignored `.agents/plans/` workspace; design-tool prototypes live flat and versioned under `designs/<initiative>/`, and project instructions may name another location."
---

# Save planning artifacts under `.agents/plans/`, not `planning/`

## Observed problem

The agile skills defaulted to saving their artifacts under `planning/<initiative>/` at the project root. That path collides with a standing local convention that plans live in `.agents/plans/`. In one real project, an unwanted top-level `planning/` folder appeared holding only design prototypes, separate from the rest of the planning artifacts.

## Change

- Planning artifacts (intake, roadmap, epics, stories, business rules, status, closures, reconcile, sprint, review, retro, refinement reports) now default to `.agents/plans/<initiative>/…`, including the period folders `.agents/plans/retros/` and `.agents/plans/roadmaps/`. Each affected skill states once, in its `## Project root` section, that `.agents/plans/` is the project's local, git-ignored workspace.
- Design-tool prototypes from `agile-design` now live flat in `designs/<initiative>/` at the project root: the visual file plus its `README.md` index, with no `design/` subfolder, versioned so the team can review it. Every other skill that reads the design index reads it from `designs/<initiative>/README.md`.
- Static HTML prototypes from `agile-proto` now go to `.agents/plans/<initiative>/proto/`, beside the other planning artifacts.
- When the project's own instructions (`AGENTS.md` or `CLAUDE.md`) name another location, that location wins; each affected skill says so next to its default path.
- Historical samples are untouched.

## Validation

- `git grep -n -F planning/ -- skills docs` returns no matches.
- `git grep -n -F designs/ -- skills docs` shows `agile-design` and the readers of the design index using `designs/<initiative>/README.md`.
- `npm test` passes.
