---
status: applied
reviewed: 2026-12-11
resolution: "Skills resolve a planning root per project — project instructions first, then an existing `planning/` (versioned) or `.agents/plans/` (local), otherwise ask whether planning will be versioned; design-tool prototypes default to `designs/<initiative>/` unless already kept under `planning/<initiative>/design/`."
---

# Ask where planning artifacts live: a planning root, versioned or local

## Observed problem

The agile skills first defaulted to `planning/<initiative>/` at the project
root, and a later change forced `.agents/plans/<initiative>/` everywhere.
Neither single default fits every project: forcing `.agents/plans/` breaks
projects that already version their `planning/` folder, and forcing
`planning/` collides with projects that keep plans in the local,
git-ignored `.agents/plans/` workspace. In one real project, an unwanted
top-level `planning/` folder appeared holding only design prototypes,
separate from the rest of the planning artifacts.

## Change

- Planning artifacts (intake, roadmap, epics, stories, business rules,
  status, closures, reconcile, sprint, review, retro, refinement reports,
  and the period folders `retros/` and `roadmaps/`) live under a planning
  root — `planning/` or `.agents/plans/` — resolved in this order:
  1. The project's own instructions (`AGENTS.md` or `CLAUDE.md`) name a
     location: use it.
  2. A `planning/` folder already exists at the project root: use it
     (versioned). If only `.agents/plans/` exists: use it (local).
  3. Otherwise ask, as a structured prompt, whether the planning will be
     versioned. Versioned: `planning/<initiative>/`. Not versioned:
     `.agents/plans/<initiative>/`, suggesting `/.agents/` in `.gitignore`
     if missing.
  4. After an answer, suggest recording the choice in the project
     instructions; never write that file without the user's approval.
- Each affected skill carries a *Planning root* row in its `## Prompting`
  table with the options "Versioned (`planning/`)" and "Local
  (`.agents/plans/`, not versioned)" (recommended). In no-pause mode it
  uses Local without asking and records it under *Open questions*, so an
  unattended run never adds files to the repository.
- The full rule lives once for humans in `docs/conventions.md`; each skill
  states the resolution order compactly in its `## Project root` and uses
  `<planning-root>/…` in templates and examples.
- Design-tool prototypes from `agile-design` default to
  `designs/<initiative>/` at the project root: the visual file plus its
  `README.md` index, flat and versioned, with no `design/` subfolder. If
  a project already keeps them at `planning/<initiative>/design/`, keep
  that layout; project instructions win. Readers of the design index
  (`agile-epic`, `agile-story`, `agile-tdd`) look in
  `designs/<initiative>/README.md` first, then
  `<planning-root>/<initiative>/design/README.md`.
- Static HTML prototypes from `agile-proto` go to
  `<planning-root>/<initiative>/proto/`.
- Historical samples are untouched.

## Validation

- `git grep -n -F .agents/plans -- skills docs` shows `.agents/plans/` only
  as the local option of the rule (plus `plan-goal`, whose single plan file
  is local and git-ignored by design), never as a forced default.
- `git grep -n -F planning/ -- skills docs` shows `planning/` only as the
  versioned option, an existing-folder case, or the kept design layout.
- Every affected `SKILL.md` has the *Planning root* row in `## Prompting`
  and the resolution order in `## Project root`.
- `npm test` passes.
