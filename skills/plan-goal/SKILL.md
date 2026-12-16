---
name: plan-goal
description: >
  Write one implementation plan with a sequential checklist under
  .agents/plans/, copy that plan to the clipboard, then give a paste-ready
  prompt to execute the goal. Use on /plan-goal or when asked for a plan + paste-ready goal
  prompt, in any language.
argument-hint: "<objective>"
user-invocable: true
metadata:
  short-description: One plan with checklist + paste-ready goal prompt
---

# /plan-goal

Write **one** plan, copy it to the clipboard, return paste-ready goal text. Do not implement or start execution.

`$ARGUMENTS` is the objective; if empty, ask in one sentence what to plan and wait.

## Language

Write every artifact and reply in the user's language, with correct grammar and any required diacritics or script-specific characters. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. This skill and its templates are in English: translate headers and content. Code, identifiers, commands, file paths and tool names stay as they are.

## Project root

Write artifacts in the repo where the work happens, not the agent's cwd if different. Paths are relative to that root. If ambiguous, ask before writing.

## Files

One markdown file from a stable objective slug: `.agents/plans/<slug>.md`

Create `.agents/plans/` if missing; if not in `.gitignore`, add it there (do not ignore the rest of `.agents/`). Do not commit the plan unless asked.

Plan contents, in order:

1. Context, decisions, AS-IS/TO-BE, files, phases, tests.
2. `Goal kind`, numbered `Acceptance criteria`, `Verification plan` (gating/evidence), `Non-goals`, `Assumed scope`, `Implementation approach`.
3. `Task checklist` — the progress machine.
4. `Risks`.

Never write a second `*.goal.md`.

## Clipboard

After writing, copy **that file's contents** to the system clipboard and say that it is there. Prefer, in order:

- macOS: `pbcopy < .agents/plans/<slug>.md`
- Linux: `wl-copy < .agents/plans/<slug>.md` or `xclip -selection clipboard`
- Windows: `clip < .agents/plans/<slug>.md` (or `Get-Content … | Set-Clipboard`)

On failure, say so; still print the closing fence.

## Prompting

Empty objective: free-form text (one sentence), then wait — no structured-question tool (the objective is free-form). In a delegated run with nobody to ask, stop and report the missing objective.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/plan-goal/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.

## Content

- Plan language: user's; code identifiers in English.
- Acceptance criteria the agent can verify locally (tests, curl, already-logged-in browser); avoid depending on a human click.
- Git only what this conversation authorized. No merge to `main` unless asked.
- **One goal per objective.** Phases/cycles are ordered `Task checklist` items (`- [ ]`), each with its done-when in the item. The implementer marks `[x]` and continues — no waiting, no new goal. First open box = next step; goal reached only when checklist and gates are `[x]`.
- Each checklist item touches ≤5 code files (locales, CHANGELOG, generated migrations extra) — limits the step, not the goals. `Implementation approach` must walk the checklist in that order.

## Required closing

One fence, paste-ready into any agent, self-contained, citing **plan path**, branch, deliverable, non-goals, and acceptance. Do not ask the user to rewrite the objective. If the product has a goal runner (`/goal` or equivalent), the user may prefix it; whoever ran `/plan-goal` does not start that run.
