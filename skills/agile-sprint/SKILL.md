---
name: agile-sprint
description: Plans a sprint by selecting backlog items and defining the objective, capacity, and execution order. Use at the start of a work cycle to align what will be done.
compatibility: opencode
metadata:
  audience: engineering
  workflow: ceremonies
---

# Sprint Planning

Plan a work cycle (sprint) with a clear objective, selected items, and execution order.

Initial context via slash: `$ARGUMENTS` — if filled, use as reference (e.g., epic, backlog, period); if empty, ask which backlog/initiative to plan.

## Language

Write the artifact in the user's language. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. Apply correct grammar and any required diacritics or script-specific characters. If the user's language is unclear, ask before generating output. Templates are in English — translate headers and content to match.

## Project root

Artifacts are relative to the **project root** (where the work happens), not the agent's working directory.

- Inside the project: use the relative paths shown.
- From another directory: prepend `<project-root>/` to every artifact path.
- Planning root, in order: (1) project instructions (`AGENTS.md`/`CLAUDE.md`) naming a location win; (2) existing `planning/` (versioned) or only `.agents/plans/` (local, git-ignored — suggest `/.agents/` in `.gitignore` if missing); (3) else ask (structured) versioned or not (see `## Prompting`). Paths use `<planning-root>/…` (concrete paths under *Where to save*). After an answer, suggest recording the choice in project instructions; write that file only with approval.
- Ambiguous project root: confirm via the harness question tool before writing.

## Prompting

Per `CLAUDE.md`/`AGENTS.md` ("Skill Prompting Conventions"): structured-question tool (`AskUserQuestion` Claude Code · `ask_user_question` Codex · `question` OpenCode) for decisions below; free-form only where a path/name/value can't be enumerated.

| Decision point | Why structured | Suggested options |
|---|---|---|
| Planning root | Decides where artifacts live; versioned adds files to the repo (only when instructions/existing folder don't settle it) | Versioned (`planning/`) · Local (`.agents/plans/`, not versioned) (recommended) |
| Backlog items to include (multi-select) | Affects sprint scope | select from backlog list |
| Sprint duration | Affects capacity math | 1 week · 2 weeks · custom |

Free-form (no structured tool): sprint goal text, capacity overrides.

No-pause mode (clarification disabled, or delegated/non-interactive run): apply the recommended option, record it under *Open questions* (or equivalent), proceed without blocking.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/agile-sprint/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.

## Objective

One pass: observable objective; items selected by value/risk/dependency, within capacity; capacity+constraints recorded; execution order defined, blockers highlighted; every item DoR-validated. Planning must generate clarity, or execution suffers.

## Process

### 1. Declare objective

- Observable result the sprint delivers — one phrase guiding trade-off decisions during the sprint (not vague).

### 2. Review backlog

Consult epic (pending stories), retro (pending improvements), items validated via `/agile-refinement`.

### 3. Select items

Per item register: name/objective; estimated size; value (why now?); dependencies/blockers (explicit — don't assume "it will fit"). Cap selection at capacity: over-commitment breeds frustration/inconsistency.

### 4. Validate DoR

Each item must have: clear problem and objective; scope and out of scope recorded; files/areas mapped; verifiable acceptance criteria, each with its proof (command, test name, or checkable result); test-first path for product behavior, especially validation, API contracts, permissions, offline/sync behavior, and critical flows.

No DoR → item doesn't enter. Needs decomposition via `/agile-epic` or validation via `/agile-refinement`.

**Definition of Done (DoD):** every applicable per-change item of the project's validation contract (`VALIDATION.md` or equivalent) is PASS, N/A with reason, or BLOCKED with the owner's recorded acceptance (a layer only the owner can run, per the contract), on the final code (planning-only commits don't count), and the independent review verdict is `ok`. Release-gate layers are reported at release and don't hold a sprint item. Closed with anything less = partial in `/agile-review`, not delivered. No contract → agree the DoD in the sprint plan and suggest `/agile-tdd` to write one.

### 5. Order execution

Unblockers first; parallelizable work; critical path.

### 6. Distribute across team

With 2+ developers: assign to developers/tracks (e.g., Backend, Frontend); simultaneous items; interface contracts/mocks between tracks; Mermaid for parallel assignments.

### 7. Register commitments

Capacity (days, constraints, headcount); commitment (items + assignees); left out (postponed).

## Where to save

- `<planning-root>/<initiative>/sprints/sprint-YYYY-MM-DD.md` (co-located with the initiative)
- `<planning-root>/sprints/sprint-YYYY-MM-DD.md` (sprint spans multiple initiatives)

## Chaining

- First item → suggest `/agile-story`. Decomposition → `/agile-epic`; validation → `/agile-refinement`. Process/skill friction → record for retro + human review.

## Reference template

Use `templates/sprint.md` from this skill as base.

## Relationship with the flow

```mermaid
flowchart LR
    A["/agile-retro"] --> B["/agile-sprint"]
    B --> C["/agile-story"]
    C --> D[execution]
    D --> E["/agile-status"]
    E --> F["/agile-review"]
    F --> G["/agile-retro"]
```

`/agile-epic` decomposes · `/agile-story` plans execution · `/agile-status` tracks (see *Chaining*).
