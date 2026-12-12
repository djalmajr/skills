---
name: agile-epic
description: Structures large initiatives into a decomposed backlog with roadmap, dependencies, and verification. Generates an overview file plus individual story files with tasks. Use when work requires several coordinated stories, has dependencies between deliveries, or needs a roadmap.
compatibility: opencode
metadata:
  audience: engineering
  workflow: epic
---

# Epic

Use this skill to transform an intake, roadmap, or large initiative into a structured epic with decomposed stories, a roadmap, and acceptance criteria.

Initial context received via slash: $ARGUMENTS

If `$ARGUMENTS` is filled (e.g., intake path, description, initiative name), use as starting point.
If empty, ask which initiative will be structured.

## Language

Write the artifact in the user's language. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. Apply correct grammar and any required diacritics or script-specific characters. If the user's language is unclear, ask before generating output. Templates are in English — translate headers and content to match.

## Project root

This skill writes artifacts at paths relative to the **project root** (the repo where the work happens), not the agent's current working directory.

- If invoked from inside the project, use the relative paths shown in this skill.
- If invoked from another directory (e.g., a sibling repo, or when the project lives elsewhere), prepend `<project-root>/` to every artifact path.
- Planning root: resolve it in order — (1) project instructions (`AGENTS.md` or `CLAUDE.md`) naming a location win; (2) an existing `planning/` at the project root (versioned), or only `.agents/plans/` existing (local, git-ignored — suggest adding `/.agents/` to `.gitignore` if missing); (3) otherwise ask, as a structured prompt, whether planning will be versioned (see *Planning root* in `## Prompting`). After an answer, suggest recording the choice in the project instructions; do not write that file without the user's approval. Paths below use `<planning-root>/…` for the resolved root.
- When the project root is ambiguous, confirm with the user via the harness question tool before writing.

## Prompting

Follow the project-wide convention in `CLAUDE.md` / `AGENTS.md` ("Skill Prompting Conventions"). Use the harness's structured-question tool — `AskUserQuestion` (Claude Code), `ask_user_question` (Codex), or `question` (OpenCode) — for the decision points below. Use free-form text only where a path/name/value cannot be enumerated.

| Decision point | Why structured | Suggested options |
|---|---|---|
| Planning root | Decides where planning artifacts live; versioned adds files to the repository (only when instructions or an existing folder do not settle it) | Versioned (`planning/`) · Local (`.agents/plans/`, not versioned) (recommended) |
| Save path when user-passed path conflicts with convention | Hard-to-undo write | Use convention · Honor user path · Ask |
| Roadmap diagram type | Affects template fit | Mermaid flowchart · Mermaid gantt |
| Which story to detail first via /agile-story | Branches the next skill | first by dependency · pick |
| Project tracker (only if the intake did not record it) | Decides where story items live | No, files only · Yes (name it) |

Free-form prompts (no structured tool):

- Story names (kebab-case)
- Epic title and outcome wording

No-pause mode: if the user has explicitly disabled mid-skill clarification, or the skill runs as a delegated, non-interactive agent with nobody to ask, apply the recommended option for every structured prompt, record it under *Open questions* (or equivalent), and proceed without blocking.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/agile-epic/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.

## Objective

- Decompose large initiatives into proportional, executable stories
- Structure a story backlog with dependencies and order
- Define an epic roadmap (phases, unblocks, intermediate validations)
- Ensure each story can be planned and executed separately
- Produce artifacts that guide execution without replacing individual task plans

## When to use

- After an `/agile-intake` or `/agile-roadmap` identified a large initiative
- When the initiative requires multiple coordinated stories
- When there are dependencies between deliveries that need sequencing
- When a roadmap is needed to guide the delivery order
- For medium-to-large work that needs richer structure than a simple `/agile-story`

## When NOT to use

- The work is small and localized — use `/agile-story` directly
- The problem hasn't been captured yet — use `/agile-intake` first
- You need strategic direction — use `/agile-roadmap` first
- You need to validate existing artifacts — use `/agile-refinement`

## Process

### 1. Analyze context

Read the intake, roadmap, or provided material. Identify:

- Macro problem and objective
- Which areas are impacted
- Constraints and premises
- Estimated scope and complexity
- Existing prototypes under `<planning-root>/<initiative>/proto/`, when UI/product flows matter
- Existing design index at `designs/<initiative>/README.md` first, then `<planning-root>/<initiative>/design/README.md`, when a design-tool prototype exists
- Existing business rules under `<planning-root>/<initiative>/business/*.md`, when domain behavior matters

If the initiative is UI-heavy and prototypes are an agreed gate, do not finalize epics until the relevant prototype routes/screens exist or the user explicitly waives the gate.

### 2. Decompose into stories

Break by **vertical value slice**, not by technical layer:

- Each story must deliver something observable
- Prefer independent stories when possible
- Identify dependencies between stories (what unblocks what)

For each story, define:

- Name and objective (1 line)
- Estimated scope (small, medium, or large)
- Dependencies (which stories it depends on)
- Prototype routes/screens involved, when applicable
- Business rule IDs/files involved, when applicable
- Summarized acceptance criteria

### 3. Structure the epic overview

Fill in the required sections:

- **Context:** problem, AS-IS, TO-BE, out of scope
- **Story backlog:** list with objective, size, and dependency of each
- **Roadmap:** phases/sprints, what unblocks what, intermediate validations
- **Risks:** what could go wrong and how to mitigate
- **Epic acceptance criteria:** how to know the initiative is complete

### 4. Define roadmap

- Group stories by phase/sprint
- Show what can run in parallel
- Highlight the critical path
- Include intermediate validations (milestones)

### 5. Consider collaborative work

When the team has 2+ developers:
- Identify parallel tracks or lanes so devs can work simultaneously
- Define interface contracts between tracks (types, schemas, APIs) to minimize blocking
- Assign stories to tracks when possible
- Use Mermaid `gantt` diagrams to visualize parallel work across tracks

### 6. Generate files

The epic produces multiple files:

```
<planning-root>/<initiative>/epics/NN-<epic-name>/
├── 00-overview.md         (the epic overview: context, backlog, roadmap, risks)
├── 01-story-name.md       (first story: context + tasks inline)
├── 02-story-name.md       (second story: context + tasks inline)
└── ...
```

- `00-overview.md` contains the epic-level context, story backlog summary, roadmap, risks, and acceptance criteria.
- Each `NN-story-name.md` contains the story context, acceptance criteria, files, tasks, and verification — all in one file.

> NN is a zero-padded sequential number. Each epic gets its own folder under `epics/`.

## Where to save

- Epic folder: `<planning-root>/<initiative>/epics/NN-<epic-name>/`
- If the initiative doesn't have a folder under the planning root, ask the user for the name
- **Project tracker:** if the team uses one (Linear, Jira, GitHub Projects, Azure Boards, or similar), the artifact's content also feeds its items: one item draft per story, with its acceptance criteria and proofs, linked from the story file once it exists. Publishing to a tracker or code host (cards, comments, issues, release pages) is never automatic: draft it, show it to the developer, and publish only what they approve, item by item. The file under the planning root stays the artifact; reuse the answer recorded in the intake; when there is none, ask and record it in the epic overview (`Context`), and do not assume a specific tool.
- **Path-conflict gate:** if the user passes a save path that does not match the convention above (e.g., `<planning-root>/<initiative>/<epic-name>/` instead of the `epics/NN-<epic-name>/` shape), surface the conflict before writing. Honor the user's path only after explicit confirmation; otherwise apply the convention and tell the user why. Use the harness's question tool (see `## Prompting`) to disambiguate.

## Roadmap diagram

Pick the Mermaid type that fits the work:

- **`flowchart`** — preferred for trajectory roadmaps with dependencies but no fixed schedule (the common case for solo dev or long-running initiatives).
- **`gantt`** — use only when real team scheduling exists (concrete start dates, capacity per track). For solo dev or no-deadline work, gantt produces fake precision; pick flowchart instead.

## Cross-reference

Always include at the top of `00-overview.md`:

```
**Origin:** `<planning-root>/<initiative>/intake.md`
```

Each story file includes:

```
**Origin:** `<planning-root>/<initiative>/epics/NN-<epic-name>/00-overview.md`
```

When available, also include:

```
**Prototype refs:** `<planning-root>/<initiative>/proto` route/screen IDs
**Business rules:** `<planning-root>/<initiative>/business/*.md` rule IDs
```

## Chaining

At the end of the epic, offer:

- "Do you want me to create the execution plan for Story 1 with `/agile-story`?"
- "Do you want me to validate the artifacts with `/agile-refinement`?"

Ask the user which story they want to detail first.

## Reference template

Use `templates/epic.md` from this skill as base for the overview artifact.

## Rules

- The epic now handles decomposition directly — there is no separate refinement step for decomposing. Use `/agile-refinement` only for validation/lint.
- Break by behavior/delivery (vertical slices), not by technical layer.
- Each story in the backlog must have a clear objective and be executable separately.
- The roadmap must show dependencies, not just chronological order.
- Epic acceptance criteria must be verifiable: each names its proof (command, test name, or checkable result).
- Record choices made while decomposing in the `Decisions` table (why, alternatives, cost to reverse, status).
- If the project has no validation contract (`VALIDATION.md` or equivalent), note it as a risk and suggest `/agile-tdd` to create one before the first story closes.
- Update story statuses as the epic progresses.
- Each story file must contain enough context to be planned and executed independently.

## Required sections for 00-overview.md

1. **Context** (problem, AS-IS, TO-BE, out of scope)
2. **Traceability** (prototype routes/screens and business rule IDs/files)
3. **Story backlog** (list with objective, size, dependency, status)
4. **Roadmap** (phases, parallelism, critical path)
5. **Epic acceptance criteria**
6. **Risks**

## Required sections for NN-story-name.md

1. **Context** (problem, objective, value, constraints)
2. **Traceability** (prototype routes/screens and business rule IDs/files)
3. **Files** (exact paths, action, reason)
4. **Detail** (AS-IS, TO-BE, scope, acceptance criteria, dependencies)
5. **Tasks** (verifiable checklist in vertical phases; at epic time they are phase outlines, and per-task acceptance is detailed later by `/agile-story`)
6. **Verification** (commands, validations, evidence)

## Relationship with the flow

```mermaid
flowchart LR
    A["/agile-intake"] --> B["/agile-roadmap"]
    B --> C["/agile-epic"]
    C --> D["/agile-story"]
    D --> E[execution]
    E --> F["/agile-status"]
    F --> G["/agile-retro"]
```

This skill acts after intake/roadmap and before task-level execution. For validating artifacts, use `/agile-refinement`. For execution plans, use `/agile-story`.
