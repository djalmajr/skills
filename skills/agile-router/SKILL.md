---
name: agile-router
description: Routes to the appropriate agile skill based on context. Use when you need guidance on which agile skill to use — planning, ceremonies, tracking, prototypes, TDD, or onboarding. Knows only the agile-* skills.
compatibility: opencode
metadata:
  audience: engineering
  workflow: routing
---

# Router

Decide which agile skill fits; direct the user there. Slash $ARGUMENTS: filled → context for choosing; empty → ask what they need.

## Language

Write every artifact and reply in the user's language, with correct grammar and any required diacritics or script-specific characters. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. This skill and its templates are in English: translate headers and content. Code, identifiers, commands, file paths and tool names stay as they are.

## Prompting

Per `CLAUDE.md`/`AGENTS.md` "Skill Prompting Conventions": structured-question tool (`AskUserQuestion` Claude Code · `ask_user_question` Codex · `question` OpenCode) below.

| Decision point | Why structured | Suggested options |
|---|---|---|
| Suggested skill when ambiguous | Routes the work | list the 2–4 candidates with the recommendation flagged |

Free-form prompt (no structured tool): problem description (so the router can decide).

No-pause mode (clarification disabled / delegated non-interactive): pick highest-confidence recommendation, surface decision + reasoning, proceed.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/agile-router/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.

## Scope

Only `agile-*`. Outside (UX walkthroughs, production UI, media, memory): say so; agent picks from its own list. **Resolve prototype/test/onboarding first**, then planning/ceremony/tracking — pick by trigger:

| Skill | Use when |
|---|---|
| `/agile-proto` | Clickable browser prototype; validate screen/mockup/flow pre-build, no backend |
| `/agile-design` | Screens and states in a design tool (Paper, Figma, Pen.dev, Penpot…) |
| `/agile-tdd` | TDD, coverage, red-green, test enforcement |
| `/agile-onboarding` | Someone new needs to learn the flow |
| `/agile-intake` | Problem/new request not yet clear — capture vague problems; also suggest before routing when the problem isn't clear |
| `/agile-roadmap` | Multi-phase trajectory with dependencies, any duration (see *Roadmap vs epic*) |
| `/agile-epic` | Structure initiative, decompose into stories; medium work needing richer criteria (or `/agile-story` direct if single vertical delivery) |
| `/agile-story` | Execution plan for a single story or localized standalone change |
| `/agile-refinement` | Validate artifacts, review code; unclear backlog → here, or decompose via `/agile-epic` |
| `/agile-sprint` | Starting a sprint (sprint planning) |
| `/agile-review` | Sprint ended: demo + sprint review incl. metrics (section of review artifact) |
| `/agile-retro` | Retrospective with improvement actions |
| `/agile-status` | Report progress: checkpoint (quick daily) · consolidation (period/milestone) · closure (delivery finished) |
| `/agile-reconcile` | Beyond-plan work, added value, cardless items (planned vs done, card map); sprint-end: before review; release range: before `/agile-release` |
| `/agile-release` | Client-facing release record of a (tagged) version |
| `/agile-router` | This skill — guidance on which skill to use |

Sequences: sprint ended → `/agile-reconcile` → `/agile-review` → `/agile-retro`. Tagged version, client release record → `/agile-reconcile` (range) → `/agile-release`.

## Planning decision tree

```mermaid
flowchart TD
    A[New problem or request] --> B{Is the problem clear?}
    B -- No --> C["/agile-intake"]
    B -- Yes --> D{Multi-phase trajectory<br/>with dependencies?}
    D -- Yes --> I["/agile-roadmap"]
    I --> G["/agile-epic"]
    D -- "No, single initiative" --> E{What size?}
    E -- "Small, localized" --> F["/agile-story"]
    E -- "Medium/large, needs decomposition" --> G
    C --> H{Intake recommends...}
    H -- Multi-phase trajectory --> I
    H -- Single initiative --> G
    H -- Small/clear --> F
```

## Light sizing

> Agent-internal — never shown to users; plain language only, no size codes.

| Size | Description | Artifact | Skill |
|---|---|---|---|
| Extra small | Localized adjustment, 1 file, low risk | Task | `/agile-story` |
| Small | Small delivery, few files, simple validation | Task | `/agile-story` |
| Medium | Vertical delivery, several files, moderate validation | Epic story file or Task | `/agile-epic` or `/agile-story` |
| Large | Multiple coordinated stories, needs decomposition | Epic | `/agile-epic` |
| Extra large | Multi-story initiative, coordination needed | Epic | `/agile-epic` |

## Roadmap vs epic

Criterion: **trajectory complexity**, not duration/sizing (4-week 5-phase hard-ordered work also fits; anti-pattern: roadmap = long-term plan). **`/agile-roadmap` when 2+ apply** (any duration): sequencing multiple initiatives (not all parallelizable); today's decisions constrain future ones (local optimization → tech debt); stakeholders need whole journey pre-approval; external dependencies (teams/vendors/deadlines); complexity > one epic.

**`/agile-epic` when**: single scoped initiative; decomposes without parent plan; one delivery wave (no distinct-goal phases). Epic = overview + decomposition; `/agile-story` = single/localized.

## Process

1. Listen. 2. Area: prototype/test/onboarding, planning, ceremony, tracking — outside: say uncovered. 3. Apply that area's tree. 4. Recommend skill + brief plain-language reason. 5. Confirm before proceeding.

## Rules

- Evaluates/directs only, no artifacts; always confirm. Unclear problem → `/agile-intake` first.

## Relationship with the flow

```mermaid
flowchart LR
    A["/agile-intake"] --> B["/agile-roadmap"]
    B --> C["/agile-epic"]
    C --> D["/agile-story"]
    D --> E[execution]
    E --> F["/agile-status"]
    F --> G["/agile-review"]
    G --> H["/agile-retro"]
```

Recommended skill produces the artifact — use it directly.
