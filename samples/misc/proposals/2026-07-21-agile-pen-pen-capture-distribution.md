---
status: obsolete
reviewed: 2026-11-19
resolution: "agile-pen and its pen-capture script were removed in 0b62c7c; agile-design owns no capture pipeline (skills/agile-design/SKILL.md:8,116)."
---

# Skill Feedback: reproducible pen-capture distribution

**Observed during:** end-to-end test of `agile-pen` with `dashboard-01`
**Date:** 2026-07-21
**Reporter:** human/agent

## Auditability

- Source skill version/commit: local worktree for this repository
- Model/provider (if AI-generated): Codex / OpenAI
- Originating session/journal: Trello Clone test in Pen.dev
- Related findings/proposals: `2026-07-21-agile-pen-registry-blocks.md`

## Context

- Workflow being executed: shadcn materialization → pen-capture → ADS → Pencil MCP
- Artifact or code involved: `skills/agile-pen/SKILL.md` and `skills/agile-pen/scripts/pen-capture.mjs`
- Skill/template affected: `agile-pen`
- Skill version/source, if known: current worktree

## Observation

- Expected behavior: a skill installed on any machine resolves an auditable CLI version without depending on another local checkout.
- Actual behavior: the skill told the agent to look for the CLI in an installed skill or sibling repository.
- Evidence: the E2E had to use `<pencil-capture>/bin/pen-capture.mjs` (a local checkout).
- Impact: an isolated `agile-pen` installation did not reproduce the capture flow.

## Diagnosis

- Root cause: no CLI distribution channel or bootstrap owned by the skill.
- Scope of issue: every machine without a local `pen-capture` checkout.
- Is this repeated or one-off? recurring by definition in new installations.

## Recommended action

- [x] Refine existing skill/template
- [ ] Merge skills
- [ ] Split skill
- [ ] Deprecate skill
- [ ] Remove skill
- [ ] Create new skill

## Proposal

- Target files: `skills/agile-pen/SKILL.md`, `skills/agile-pen/scripts/pen-capture.mjs`, tests, and the `pen-capture` repository's publication metadata.
- Proposed change: publish `@djalmajr/pen-capture` to GitHub Packages, pin the version in the skill, install it in the project cache, and reserve `PEN_CAPTURE_CLI` for explicit local development.
- Risk/tradeoff: GitHub Packages requires a credential with `read:packages`; Playwright Chromium increases the local cache.
- Alternatives considered: bundle the CLI in the skill, depend on a sibling checkout, or use only source archives/releases.

## Validation

- Artifact or workflow to retest: capture `dashboard-01` in a directory without a sibling checkout.
- Expected improvement: bootstrap, capture, conversion, and batch work using only the skill and GitHub credentials.
- Verification command/check: `bun skills/agile-pen/scripts/pen-capture.mjs --project <tmp> bootstrap`, followed by `verify`, `convert`, and `batch`.

## Approval

- Status: applied
- Approver: user, when requesting GitHub Packages and replying “proceed”.
- Partial application notes:
- Notes: effective publication depends on creating the next `pen-capture` tag.
