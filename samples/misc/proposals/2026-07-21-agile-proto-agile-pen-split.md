---
status: obsolete
reviewed: 2026-11-19
resolution: "Split superseded: agile-proto stayed web-only (skills/agile-proto/SKILL.md:3), but agile-pen was replaced by tool-neutral agile-design in 0b62c7c."
---

# Skill Feedback: splitting web and Pen.dev prototypes

**Observed during:** evolution of the deterministic ADS renderer and end-to-end Trello Clone test
**Date:** 2026-07-21
**Reporter:** human/agent

## Auditability

- Source skill version/commit: `fcc88d0d91dbc0fba3e535e9c086e9ed5f1705bd`
- Model/provider (if AI-generated): OpenAI Codex
- Originating session/journal: session started from `019f7fed-4123-73e0-9538-76267a5e652c`
- Related findings/proposals: `2026-07-20-agile-proto-captured-catalog.md`; `2026-07-20-agile-proto-component-slices.md`; `2026-07-20-agile-proto-traceability-e2e.md`

## Context

- Workflow being executed: create static web prototypes with HTM UI and editable prototypes in Pen.dev.
- Artifact or code involved: `skills/agile-proto`, ADS, shadcn/Dice catalogs, `pen-capture`, `.pen`, and Trello Clone.
- Skill/template affected: `skills/agile-proto/SKILL.md`.
- Skill version/source, if known: local repository at `fcc88d0d91dbc0fba3e535e9c086e9ed5f1705bd` plus uncommitted ADS changes.

## Observation

- Expected behavior: select one skill with a single prototyping surface and a coherent validation contract.
- Actual behavior: `agile-proto` switched between HTM UI web prototypes and exclusive `.pen` editing, with incompatible tools, assets, and gates.
- Evidence: the original HTML flow had to be removed to accommodate ADS/Pen.dev; when static prototypes resumed, the two contracts competed for the same trigger.
- Impact: ambiguous routing, excessive context, and risk of using the wrong tools or formats.

## Diagnosis

- Root cause: one skill came to represent two surfaces with different artifacts, tools, and validations.
- Scope of issue: triggers, documentation, templates, scripts, catalogs, and manifests.
- Is this repeated or one-off? Repeated during the evolution of the ADS experiment.

## Recommended action

- [ ] Refine existing skill/template
- [ ] Merge skills
- [x] Split skill
- [ ] Deprecate skill
- [ ] Remove skill
- [x] Create new skill

## Proposal

- Target files: `skills/agile-proto/**`, `skills/agile-pen/**`, `skills.json`, documentation, and routing.
- Proposed change: keep `agile-proto` as a static and interactive HTM UI web prototyping skill; create `agile-pen` exclusively for Pen.dev, `.pen`, ADS, capture, refs, notes, and visual auditing.
- Risk/tradeoff: historical references continue to use the `agile-proto` name; consumers of the Pen.dev approach need to migrate to the new trigger.
- Alternatives considered: keep one skill with surface selection, rejected because the flows have different tools and gates; turn `agile-proto` into a router, rejected because the user reserved that name for HTM UI prototypes.

## Validation

- Artifact or workflow to retest: the original HTM UI template and ADS/Trello Clone suite after moving to `agile-pen`.
- Expected improvement: mutually exclusive triggers and zero Pen.dev dependency in `agile-proto`.
- Verification command/check: `quick_validate.py` on both skills; `npm run test:ads`; `npm run validate:pen`; manifest validation; `git diff --check`.

## Approval

- Status: applied
- Approver: user
- Partial application notes:
- Notes: split explicitly approved with “proceed” on 2026-07-21; `pen-capture` adopted as the canonical name, with the old binary and IR retained only as compatibility aliases.
