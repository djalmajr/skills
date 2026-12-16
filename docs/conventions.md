# Skill conventions — using the library efficiently

Cross-cutting conventions that every skill in this repo honors. Reading this once saves time across many sessions; it consolidates the patterns that would otherwise have to be rediscovered per skill.

## Where artifacts get saved — `## Project root`

Every skill that writes an artifact has a `## Project root` section in its `SKILL.md` declaring the **project root** (the repo where the work happens). Paths shown in the skill are relative to that root, **not** the agent's current working directory.

- Inside the project → use the relative paths shown.
- From a sibling repo or with `--project <path>` → prepend `<project-root>/`.
- Ambiguous → confirm via the harness question tool before writing.

This matters most for multi-repo sessions (e.g., the skills repo open while planning a sample project as a sibling). Without the section, the first write tends to land in the wrong repo silently. With it, the agent has explicit guidance.

Covered: every skill that writes artifacts. `agile-onboarding` and `agile-router` write none, so they have no section.

Planning root: planning artifacts (intake, roadmap, epics, stories, business rules, status, closures, reconcile, sprint, review, retro, refinement reports, and the period folders `retros/` and `roadmaps/`) live under a planning root — `planning/` or `.agents/plans/` — resolved in this order:

1. The project's own instructions (`AGENTS.md` or `CLAUDE.md`) name a location: use it.
2. A `planning/` folder already exists at the project root: use `planning/`, which is versioned. If only `.agents/plans/` exists: use it, which is local.
3. Otherwise ask the user, as a structured prompt, whether the planning will be versioned. **Versioned:** `planning/<initiative>/`. **Not versioned:** `.agents/plans/<initiative>/`, the project's local, git-ignored workspace — suggest adding `/.agents/` to `.gitignore` if it is missing.
4. After an answer, suggest recording the choice in the project's instructions so the question is not repeated. Do not write the instructions file without the user's approval.

In the skills, `<planning-root>` stands for the resolved root. Design-tool prototypes from `agile-design` live flat in `<design-root>/<initiative>/` (visual file plus `README.md` index, no `design/` subfolder). Versioning them is optional: the `design` section of `skills.config.json` names the root (`root`, default `designs`) and the storage (`repository`, versioned; or `tracker`, a git-ignored working copy whose reviewed version is attached to the initiative's tracker item after the developer approves, with the index as its description). Without that section, project instructions win, then an existing `designs/<initiative>/` or `planning/<initiative>/design/` layout; otherwise the skill asks. Readers of the design index (`agile-epic`, `agile-story`, `agile-tdd`) look in `<design-root>/<initiative>/README.md` (or the tracker item) first, then `<planning-root>/<initiative>/design/README.md`. Static HTML prototypes from `agile-proto` go to `<planning-root>/<initiative>/proto/`.

## How a skill asks you a question — `## Prompting`

Every `SKILL.md` includes a `## Prompting` section listing the **decision points** that warrant the harness's **structured-question tool** vs. free-form text. The tool by harness:

| Harness | Tool name |
|---|---|
| Claude Code | `AskUserQuestion` |
| Codex | `ask_user_question` |
| OpenCode | `question` |

Structured prompts are used when the choice is a small discrete set (2–4 options), branches the skill's next steps, requires confirmation before something hard to undo, or selects from a known list (multi-select). Free-form is used for paths, names, descriptions, and any value the skill cannot enumerate.

When the user runs in **no-pause mode** (explicit "do not stop for clarifications"), or the skill runs as a delegated, non-interactive agent with nobody to ask, the skill applies the recommended option for every structured prompt, records it under *Open questions* (or equivalent), and proceeds without blocking. For *Planning root*, the recommended option is Local (`.agents/plans/`, not versioned): use it without asking and record it under *Open questions* — an unattended run must not add files to the repository by picking the versioned root.

## Verification vocabulary — shared by the agile skills

The agile skills share one way to say whether work is proven:

- **Validation contract:** each project keeps `VALIDATION.md` (or an equivalent it already uses) listing test layers with their commands, per-change checks, and manual checks. `agile-tdd` creates it from its template.
- **Verdicts:** every verification item ends in `PASS`, `FAIL`, `NOT RUN` (with why), `BLOCKED` (with what is missing), or `N/A` (with why it does not apply). Not proven is never `PASS`.
- **Applicable items:** chosen when the change is planned, in proportion to its size. Layers gated at release are reported at release, not per story.
- **Evidence kind:** each `PASS` says whether it rests on `real`, `simulated`, `fixture`, or `manual` evidence; a fixture or simulation does not prove the real path.
- **Blocked on the owner:** an item that only the owner can run (approval on their device, an exclusive session) may stay `BLOCKED` with the owner's recorded acceptance: who, when, and what stays unproven. It never covers a `FAIL`.
- **Done vs partial:** done only when every applicable item is `PASS`, `N/A`, or `BLOCKED` with the owner's recorded acceptance (a layer only the owner can run) on the final code (planning-only commits don't count); otherwise partial, listing what is missing (`agile-status`, `agile-review`).
- **Proof per acceptance criterion:** a command, test name, or checkable result (`agile-story`, `agile-epic`).
- **Independent review:** by a fresh session, another agent, or a person. Findings are `blocker` (security, in-scope correctness, acceptance without proof) or `minor`; verdict `ok` means no open blocker; every finding answered (`fixed`, `declined: <reason>`, or `backlog: <item>`) (`agile-refinement`).
- **Decisions:** decision, why, alternatives, cost to reverse, status (`agile-story`, `agile-epic`).
- **Publishing:** skills map findings and draft cards, comments, and release pages, but never publish to a tracker or code host (GitLab, GitHub, Jira, Linear, or similar) on their own. The developer decides, item by item, what gets published.

## Project tracker — optional

Artifacts are files under the planning root (see *Where artifacts get saved* above). `agile-intake` asks once per initiative whether the team uses a tracker (Linear, Jira, GitHub Projects, or similar); if so, intake, epic, and story content also feeds its items. Skills never assume a specific tool.

## Real-world evidence — `samples/`

Every meaningful skill behavior is observed in [`samples/<project>/`](../samples/) and refined from there:

```
samples/<project>/
├── README.md         # context of the sample + scope
├── journal/          # one entry per significant session
├── findings/         # consolidated patterns (mature/draft)
└── proposals/        # drafted skill-library changes, pending human review
```

The current sample is [`samples/reserva-pwa/`](../samples/reserva-pwa/) — a PWA for restaurant table reservations that exercises the full agile flow. The sample's journals are the primary source of `[[finding-candidate]]` items that drive refinements through `proposals/` and human review.

Promotion criteria:
- **2+ evidences across sessions** → finding with `status: mature`.
- **1 strong evidence (structurally clear gap)** → finding with `status: draft` + rationale.
- **1 weak evidence (ambiguous)** → keep in journal as `[[finding-candidate]]`; wait for repetition.

## Optional enforcement layer — `agile-tdd`

`agile-tdd` ships with an opt-in enforcement layer that turns the TDD rule into a project-level guardrail via hooks. When the project has `.tdd-guardrails.yml`, the hooks check that source files have companion tests around `Write/Edit/MultiEdit` tool calls.

Per-harness mechanics:

| Harness | Entry point | Pre-write event | Stop equivalent | Session start |
|---|---|---|---|---|
| Claude Code | `.claude/settings.json` shell hooks | `PreToolUse` (matcher `Write\|Edit\|MultiEdit`) | `Stop` | `SessionStart` |
| Codex | `.codex/hooks.json` shell hooks | `PreToolUse` (matcher `apply_patch\|Edit\|Write\|MultiEdit`) | `Stop` | `SessionStart` |
| OpenCode | `.opencode/plugins/tdd-guardrails.js` JS plugin | `tool.execute.before` | `session.idle` (closest available; audit shell is idempotent) | `session.created` |

OpenCode does **not** invoke shell scripts directly. The JS plugin orchestrates the same `.opencode/hooks/tdd-*.sh` scripts via `node:child_process.spawn`, so policy logic lives once (shell) with three entry points. See [`agile-tdd`](skills/agile-tdd.md) for install steps and bypass options.

The same pattern can be mirrored for other skills that prescribe behavior at implementation time (e.g., future `agile-refinement-init`), once two projects' worth of evidence justifies the install side.

## Efficient invocation patterns

A few patterns recur across real sessions:

- **Pass enough context up front.** Each skill accepts `$ARGUMENTS`. The richer the args, the fewer back-and-forth questions. For most skills, an args block of 3–6 lines covering project path, goal, constraints, and output language is the sweet spot.
- **State the project root in the args** when the active CWD differs from the project (e.g., `Project root: /abs/path/to/project`). Avoids the silent-misplace failure mode the `## Project root` section was added to prevent.
- **Artifacts follow your language.** Every skill writes its artifacts in the language you write in, even though the skills themselves are in English. Two things override it: an explicit request (for example, `Output language: English`), and a language rule the project documents in `AGENTS.md`, `CLAUDE.md`, or its writing guide for committed files or for documents addressed to its client or users.
- **Pick `plan-only` vs `plan-then-implement`** for `/agile-story` based on the surrounding workflow. Plan-only when refining ahead of execution; plan-then-implement when ready to code in the same session.

## Chain of skills, by entry point

| If the work needs… | Start with |
|---|---|
| A vague problem to be made concrete | `/agile-intake` |
| Multi-phase initiative with dependencies | `/agile-roadmap` |
| An initiative decomposed into stories | `/agile-epic` |
| One executable plan for a single change | `/agile-story` |
| One plan with checklist, clipboard copy, and paste-ready goal prompt | `/plan-goal` |
| TDD coaching or enforcement install | `/agile-tdd` |
| Validate a planning artifact or review code | `/agile-refinement` |
| Daily / period / closure status | `/agile-status` |
| Sprint ceremony | `/agile-sprint`, `/agile-review` (includes metrics), `/agile-retro` |
| Decide which skill to use | `/agile-router` |
| Prototype a static browser UI | `/agile-proto` (+ `htm-ui` skill for components) |
| Prototype screens and states in a design tool (Paper, Figma, Pen.dev, Penpot…) | `/agile-design` |
| Production UI under the root DESIGN.md contract (contract/audit/bootstrap) | `/design-workflow` |
| Generate spoken audio (podcast / tutorial / VO) | `/create-audio` |
| Record a live UI tutorial or compose a Manim/HyperFrames video | `/create-video` |
| Onboard a new team member | `/agile-onboarding` |

The detailed end-to-end flows live in [`agile/guides/`](agile/).
