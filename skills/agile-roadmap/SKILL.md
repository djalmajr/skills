---
name: agile-roadmap
description: Maps multi-phase trajectories with dependencies into sequenced roadmaps. Use when work has multiple phases to sequence, today's decisions affect future ones, stakeholders need the whole journey, or external dependencies exist. Any duration — a 4-week, 5-phase initiative benefits as much as a quarterly roadmap.
compatibility: opencode
metadata:
  audience: engineering
  workflow: roadmap-planning
---

# Roadmap Planning

Turn broad objectives into clear, prioritized roadmaps tied to the executable backlog.

Initial context via slash: `$ARGUMENTS` — if filled, use as starting point (e.g., intake, initiative list, period); if empty, ask for the roadmap objective.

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
| Roadmap type | Affects template variant | Trajectory · Quarterly |
| Next initiative to decompose | Branches the next skill | first initiative · pick from list |

Free-form (no structured tool): period bounds (if quarterly), initiative descriptions.

No-pause mode (clarification disabled, or delegated/non-interactive run): apply the recommended option, record it under *Open questions* (or equivalent), proceed without blocking.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/agile-roadmap/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.

## When to use

Defined by **trajectory complexity**, not duration — use when 2+ apply: phases need sequencing (can't all run in parallel); today's decisions affect future ones (local optimization → tech debt); stakeholders need the whole journey before approving steps; external dependencies (teams, vendors, deadlines); complexity exceeds one epic. Even a 4-week, 5-phase initiative benefits — not "too short".

## When NOT to use

- Isolated, self-contained initiative / single epic with no ramifications (one epic covers it) — go straight to `/agile-epic`
- Team already has the trajectory clear; no stakeholder needs the map

## Scope (types of roadmap)

- **Trajectory:** multi-phase, inter-phase dependencies (any duration) · **Initiative:** phases/stories/unblocks/delivery order for a named initiative · **Quarterly:** direction, period objectives, macro priorities (one specific type, not the only one)

## Operating rules

- Focus on results and capabilities, not extensive technical lists.
- Every item: expected value, dependencies, progress signal.
- Show what is a commitment, a risk, and outside the period.
- Point each initiative to a corresponding epic whenever possible.

## How to build a trajectory roadmap (default)

1. Declare the overarching objective.
2. List 2–5 phases/initiatives (sequenced or parallel).
3. Order by dependency and value — sequencing explicit.
4. Per phase: expected outcome, dependencies, progress signal, risks.
5. Register commitments, risks, and out of scope (per Operating rules).
6. Validate the narrative is observable and stakeholder-ready.

**Quarterly:** same steps, period (quarter) objective as boundary — for period-based views (common product/exec).

**By epic:** declare epic objective; define phases/waves; relate stories by phase; explicit unblocks, risks, intermediate validations; roadmap guides execution without replacing plans.

## Where to save

- Initiative/trajectory: `<planning-root>/<initiative>/roadmap.md`
- Quarterly: `<planning-root>/roadmaps/Q<N>-YYYY.md`

## Collaborative work

With 2+ developers: parallel tracks (e.g., Backend, Frontend, AI Engineering); interface contracts between tracks (minimize blocking); parallelizable stories/phases shown in timeline; ask team size/composition during creation.

**Solo dev:** no execution parallelism — serial sequence. Track structure still future-proofs: annotate tracks that *could* split if a second dev joins. `flowchart` (dependencies) over `gantt` (schedules).

## Chaining

Offer **only** `/agile-epic` at the end: "Do you want me to run `/agile-epic` to decompose the first initiative into stories?"

> The roadmap identifies initiatives at macro level; decompose each via `/agile-epic` before execution.

## Template

Use `templates/roadmap.md` from this skill as base.

## Relationship with the flow

```mermaid
flowchart LR
    A["/agile-intake"] --> B["/agile-roadmap"]
    B --> C["/agile-epic"]
    C --> D["/agile-story"]
    D --> E[execution]
    E --> F["/agile-status"]
```

Strategy → execution (decomposition `/agile-epic`, execution planning `/agile-story` — see *Chaining*).
