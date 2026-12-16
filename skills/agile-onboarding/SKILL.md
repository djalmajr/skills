---
name: agile-onboarding
description: Onboarding guide for new team members in the agile flow with AI. Use when someone new joins the team and needs to understand how the planning, execution, and tracking flow works with AI agents.
compatibility: opencode
metadata:
  audience: engineering
  workflow: onboarding
---

# Onboarding

Guide new members through agile + AI flow: practical, progressive, practiced — not theory/documentation.

## Language

Write every artifact and reply in the user's language, with correct grammar and any required diacritics or script-specific characters. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. This skill and its templates are in English: translate headers and content. Code, identifiers, commands, file paths and tool names stay as they are.

## Prompting

Per `CLAUDE.md`/`AGENTS.md` "Skill Prompting Conventions": structured-question tool (`AskUserQuestion` Claude Code · `ask_user_question` Codex · `question` OpenCode) below.

| Decision point | Why structured | Suggested options |
|---|---|---|
| Role | Shapes depth and skill set | Engineer · PM · Designer · Mixed |
| Skill-flow depth | Affects scope | Quick (intake → story) · Full (all skills) · Wiki-only |

Free-form prompts (no structured tool): onboardee name; tenure/background notes.

No-pause mode (clarification disabled / delegated non-interactive): apply recommended options, record under *Open questions* (or equivalent), proceed unblocked.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/agile-onboarding/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.

## Objective · When to use

Objectives: operational model (Light Scrum + AI pair) in context; artifact flow taught in practice; autonomous operation in 1–2 sprints; never documentation-only. Use when: new dev/manager joins, role change (dev → tech lead), first adoption, retraining after time away.

## Onboarding trail

### Day 1 — Understand the model (know what exists and why)

1. Present the complete flow:

   ```mermaid
   flowchart LR
       A["/agile-intake"] --> B["/agile-roadmap"]
       B --> C["/agile-epic"]
       C --> D["/agile-story"]
       D --> E[execution]
       E --> F["/agile-status"]
       F --> G["/agile-retro"]
   ```

2. Role division: **Human** decides, validates, controls git, communicates · **AI** structures, implements, verifies, reports.
3. Decision tree: when to use task vs epic; scope assessment (small to large).
4. Available skills and how to invoke each (path-prefixed):

   `/agile-intake` capture problems · `/agile-roadmap` strategic direction · `/agile-epic` decompose and structure initiatives · `/agile-story` execution plans · `/agile-refinement` validate artifacts and review code · `/agile-status` track progress (checkpoint, consolidation, closure) · `/agile-sprint` sprint planning · `/agile-review` sprint review, metrics, and demo · `/agile-retro` retrospective · `/agile-proto` static browser prototypes (UI via the `htm-ui` skill) · `/agile-design` screens, states, and flows in any design tool · `/agile-router` guidance on which skill to use

### Day 2 — Practical: intake and planning (create an intake and a simple plan with AI support)

1. Small real problem (bug/improvement/task). 2. `/agile-intake` structures it. 3. Decision tree picks artifact. 4. `/agile-router` validates → plan via `/agile-story`/`/agile-epic`. 5. Mentor/tech-lead reviews, feedback.

### Day 3 — Practical: execution with TDD (implement via task → TDD → verification)

1. Day 2 plan. 2. TDD, AI pair: expected behavior → AI test (red) → AI implements (green) → dev requests refactor if needed. 3. Verify (lint/types/tests). 4. `/agile-refinement` code-review of diff pre-commit.

### Day 4 — Practical: tracking (status updates, close with a report)

1. `/agile-status` checkpoint → progress update. 2. `/agile-status` consolidation → simulated period report. 3. `/agile-status` closure → close the delivery. 4. Review the complete chain: task → execution → status → closure.

### Day 5 — Reflection and autonomy (assess readiness to operate autonomously)

Unaided: intake alone → plan/epic solo → TDD implement → status close. Mentor validates, final feedback.

## Onboarding checklist

- [ ] Understands the complete flow (intake to retro)
- [ ] Knows how to choose the right artifact (decision tree)
- [ ] Can create task or epic with AI support
- [ ] Knows how to use TDD with AI as pair
- [ ] Knows how to generate status updates and closure reports
- [ ] Understands the responsibility division (human vs AI)
- [ ] Knows which skills are available and when to use each one
- [ ] Completed at least one full cycle (intake → closure) with supervision

## Adaptation by profile

| Profile | Focus | Extra exercise |
|---|---|---|
| Devs | TDD, pair programming with AI, quality gates, git workflow | Implement a small feature from scratch using the flow |
| Managers / scrum masters | Roadmap, epic decomposition, sprint planning, retro, status reports | Conduct an epic decomposition and sprint planning with AI support |
| Tech leads | Both focuses: planning + execution | Review AI-generated code with `/agile-refinement`, give constructive feedback |

## Rules

- Practice, don't just read; mentor guides/reviews, never does it for them. Mistakes = opportunities; safe to experiment. Checklist incomplete at 5 days → suspect process, not person: discuss in retro.

## Relationship with the flow

Entry point to all skills; afterwards member autonomously invokes `/agile-router`, `/agile-story`, `/agile-status`, `/agile-sprint`, `/agile-retro`.
