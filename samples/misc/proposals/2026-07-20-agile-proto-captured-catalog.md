---
status: obsolete
reviewed: 2026-11-19
resolution: "Pencil/ADS catalog left agile-proto (now HTML-only via htm-ui, skills/agile-proto/SKILL.md:3,16); successor agile-design forbids catalogs/capture pipelines (skills/agile-design/SKILL.md:116)."
---

# Skill Feedback: captured catalog for agile-proto

**Observed during:** resuming the Pencil/ADS catalog in the skills repository
**Date:** 2026-07-20
**Reporter:** user + agent

## Auditability

- Source skill version/commit: `fcc88d0`
- Model/provider (if AI-generated): OpenAI Codex (GPT-5)
- Originating session/journal: `agile-proto` resumption session on 2026-07-20
- Related findings/proposals: ai-memory `default/development/follow-ups/agile-proto-ads.md`

## Context

- Workflow being executed: evolving `agile-proto` from isolated cards into a Pencil catalog of real examples.
- Artifact or code involved: `components.lib.pen`, `components.manifest.json`, the `ads` CLI, and the `pencil-capture` skill.
- Skill/template affected: `skills/agile-proto/SKILL.md`.
- Skill version/source, if known: worktree based on `fcc88d0`.

## Observation

- Expected behavior: the catalog should make it possible to discover realistic compositions grouped by category and reuse them in prototypes configured by `DESIGN.md`.
- Actual behavior: the library showed 77 origins in isolated vertical cards; the `Captured · Nova - Noto Sans` capture demonstrated 31 complete examples in a much more useful gallery.
- Evidence: `Catalog · Data Entry · Captured examples` pilot (`#zKsTp`) with six reusable, manifested roots.
- Impact: improves discoverability, visual context, fidelity, and composition speed; reduces the need to rebuild synthetic examples.

## Diagnosis

- Root cause: the previous catalog organized technical origins rather than usage-oriented examples.
- Scope of issue: all ADS catalog categories; the pilot limits the change to Data Entry.
- Is this repeated or one-off? recurring for any prototyping flow that needs to choose a composition, not only one primitive.

## Recommended action

- [x] Refine existing skill/template
- [ ] Merge skills
- [ ] Split skill
- [ ] Deprecate skill
- [ ] Remove skill
- [ ] Create new skill

## Proposal

- Target files: `skills/agile-proto/SKILL.md`, the local capture reference, manifest, validator, CLI, and public documentation.
- Proposed change: make curated examples the primary discovery surface; use `pencil-capture` only as an ingestion adapter; promote examples through Pencil MCP with names, tokens, provenance, and visual gates.
- Risk/tradeoff: captures use absolute geometry and may retain internal warnings; excessive tokenization may reduce fidelity.
- Alternatives considered: keep isolated cards (rejected for low utility); use the raw capture directly (rejected for DOM names, fixed values, and lack of reuse); duplicate the converter in ADS (rejected because it overlaps with `pencil-capture`).

## Validation

- Artifact or workflow to retest: the Data Entry category with Environment Variables, Shipping Address, Invite Team, Feedback Form, Profile, and File Upload.
- Expected improvement: complete, grouped, reusable examples that use the full card width and are configured by the project tokens.
- Verification command/check: Pencil screenshot/layout; `ads examples --category data-entry --source pencil-capture`; `npm run validate:pencil`; `npm run test:ads`; `git diff --check`.

## Approval

- Status: applied
- Approver: user (`proceed`)
- Partial application notes: pilot applied only to Data Entry; expansion to other categories awaits visual acceptance.
- Notes: the raw capture and old catalog were preserved without removals.
