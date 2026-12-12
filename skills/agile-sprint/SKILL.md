---
name: agile-sprint
description: Plans sprint by selecting items from backlog, defining objective, capacity, and execution order. Use at the beginning of a work cycle to align what will be done.
compatibility: opencode
metadata:
  audience: engineering
  workflow: ceremonies
---

# Sprint Planning

Use this skill to plan a work cycle (sprint) with clear objective, selected items, and execution order.

Initial context received via slash: $ARGUMENTS

If `$ARGUMENTS` is filled, use as reference (e.g., epic, backlog, period).
If empty, ask which backlog or initiative will be planned.

## Language

Write the artifact in the user's language. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. Apply correct grammar and any required diacritics or script-specific characters. If the user's language is unclear, ask before generating output. Templates are in English — translate headers and content to match.

## Project root

This skill writes artifacts at paths relative to the **project root** (the repo where the work happens), not the agent's current working directory.

- If invoked from inside the project, use the relative paths shown in this skill.
- If invoked from another directory (e.g., a sibling repo, or when the project lives elsewhere), prepend `<project-root>/` to every artifact path.
- Planning root: resolve it in order — (1) project instructions (`AGENTS.md` or `CLAUDE.md`) naming a location win; (2) an existing `planning/` at the project root (versioned), or only `.agents/plans/` existing (local, git-ignored — suggest adding `/.agents/` to `.gitignore` if missing); (3) otherwise ask, as a structured prompt, whether planning will be versioned (see *Planning root* in `## Prompting`). After an answer, suggest recording the choice in the project instructions; do not write that file without the user's approval. Paths below use `<planning-root>/…` for the resolved root (e.g. `<planning-root>/<initiative>/sprints/…`, or `<planning-root>/sprints/…` when the sprint spans initiatives).
- When the project root is ambiguous, confirm with the user via the harness question tool before writing.

## Prompting

Follow the project-wide convention in `CLAUDE.md` / `AGENTS.md` ("Skill Prompting Conventions"). Use the harness's structured-question tool — `AskUserQuestion` (Claude Code), `ask_user_question` (Codex), or `question` (OpenCode) — for the decision points below. Use free-form text only where a path/name/value cannot be enumerated.

| Decision point | Why structured | Suggested options |
|---|---|---|
| Planning root | Decides where planning artifacts live; versioned adds files to the repository (only when instructions or an existing folder do not settle it) | Versioned (`planning/`) · Local (`.agents/plans/`, not versioned) (recommended) |
| Backlog items to include (multi-select) | Affects sprint scope | select from backlog list |
| Sprint duration | Affects capacity math | 1 week · 2 weeks · custom |

Free-form prompts (no structured tool):

- Sprint goal text
- Capacity overrides

No-pause mode: if the user has explicitly disabled mid-skill clarification, or the skill runs as a delegated, non-interactive agent with nobody to ask, apply the recommended option for every structured prompt, record it under *Open questions* (or equivalent), and proceed without blocking.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/agile-sprint/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.

## Objective

- Declare the sprint objective
- Select backlog items based on value, risk, and dependency
- Record capacity and constraints
- Define execution order and highlight blockers
- Validate that each item has Definition of Ready

## Process

### 1. Declare objective

- What should the sprint deliver as an observable result?
- One phrase that guides trade-off decisions during the sprint

### 2. Review backlog

Consult:
- Epic with pending stories
- Retro with pending improvement actions
- Backlog items that have been validated via `/agile-refinement`

### 3. Select items

For each selected item, register:
- Name and objective
- Estimated size
- Value (why now?)
- Dependencies and blockers

### 4. Validate DoR

Each item must have:
- Clear problem and objective
- Scope and out of scope recorded
- Files/areas mapped
- Verifiable acceptance criteria, each with its proof (command, test name, or checkable result)
- Test-first path for product behavior, especially validation, API contracts, permissions, offline/sync behavior, and critical flows

If an item doesn't have DoR, it doesn't enter the sprint — needs decomposition via `/agile-epic` or validation via `/agile-refinement`.

**Definition of Done (DoD):** every applicable per-change item of the project's validation contract (`VALIDATION.md` or equivalent) is PASS, N/A with reason, or BLOCKED with the owner's recorded acceptance (a layer only the owner can run, as defined in the validation contract), on the final code (planning-only commits don't count), and the independent review verdict is `ok`. Release-gate layers are reported at release and do not hold a sprint item. An item closed with anything less counts as partial in `/agile-review`, not as delivered. If the project has no contract, agree on the DoD in the sprint plan and suggest `/agile-tdd` to write one.

### 5. Order execution

- What must be done first (unblocks the rest)?
- What can run in parallel?
- What is the critical path?

### 6. Distribute across team

When 2+ developers are available:
- Assign items to developers or tracks (e.g., Backend, Frontend)
- Identify items that can be worked on simultaneously
- Define interface contracts or mocks to avoid blocking between tracks
- Use Mermaid diagrams to visualize parallel assignments

### 7. Register commitments

- Available capacity (days, constraints, number of developers)
- Sprint commitment (selected items, assigned to whom)
- What is left out (postponed items)

## Where to save

- `<planning-root>/<initiative>/sprints/sprint-YYYY-MM-DD.md` (co-located with the initiative)
- `<planning-root>/sprints/sprint-YYYY-MM-DD.md` (if the sprint spans multiple initiatives)

## Chaining

- To detail the first item: suggest `/agile-story` for the first story in the backlog
- For items that need decomposition: suggest `/agile-epic`
- For items that need validation: suggest `/agile-refinement`
- For process or skill friction discovered while planning: record it for the retro and human review

## Reference template

Use `templates/sprint.md` from this skill as base.

## Rules

- Don't select more items than capacity allows. Over-commitment generates frustration and inconsistency.
- Each item must have DoR. Without DoR, it doesn't enter the sprint.
- The sprint objective must be observable, not vague.
- Dependencies must be explicit — don't assume "it will fit".
- Sprint planning feeds execution. If planning doesn't generate clarity, execution will suffer.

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

This skill starts the sprint cycle. For decomposing work, use `/agile-epic`. For execution plans, use `/agile-story`. For tracking during the sprint, use `/agile-status`.
