---
status: obsolete
reviewed: 2026-11-19
resolution: "ADS/Pencil gates removed with agile-pen in 0b62c7c; the traceability ideas (stable IDs, paired notes, no overlap, locale copy) carried into skills/agile-design/SKILL.md:48-100 as an advisory checklist."
---

# Skill Feedback: traceability and end-to-end validation in agile-proto

**Observed during:** rebuilding the Trello Clone example and consolidating the Pencil/ADS catalog
**Date:** 2026-07-20
**Reporter:** user + agent

## Auditability

- Source skill version/commit: `fcc88d0`
- Model/provider (if AI-generated): OpenAI Codex (GPT-5)
- Originating session/journal: continuation of session `019f7fed-4123-73e0-9538-76267a5e652c`
- Related findings/proposals: `2026-07-20-agile-proto-captured-catalog.md`; `2026-07-20-agile-proto-component-slices.md`

## Context

- Workflow being executed: use the canonical catalog to produce a Pencil prototype organized as `agility.pen`, with functional sections, explicit states, and paired notes.
- Artifact or code involved: `components.lib.pen`, `trello-clone.pen`, `ads.mjs`, the asset validator, and the CLI test.
- Skill/template affected: `skills/agile-proto/SKILL.md` and local references.
- Skill version/source, if known: worktree based on `fcc88d0`.

## Observation

- Expected behavior: the skill should lead through a reproducible catalog-to-prototype flow, preserve Pencil IDs, link planning without inventing IDs, and prevent overlap, overflow, or content outside the locale.
- Actual behavior: Trello Clone had one section, three states, and incomplete notes; legacy scripts could overwrite the catalog; visual problems found manually were not automatic gates.
- Evidence: user corrections about overlapping frames, content outside the frame, locale, and `agility.pen` structure; validated reconstruction of `trello-clone.pen`.
- Impact: visual rework, risk of corrupting the canonical catalog, and loss of traceability between epics, stories, and prototype states.

## Diagnosis

- Root cause: the move to Pencil had replaced the HTML flow but had not fully reconciled documentation, legacy generators, the notes contract, and geometric validation.
- Scope of issue: any project that installs the `nova` preset, consumes `components.lib.pen`, or uses an example as a prototyping base.
- Is this repeated or one-off? recurring; the same problems would appear in new slices and prototypes without gates.

## Recommended action

- [x] Refine existing skill/template
- [ ] Merge skills
- [ ] Split skill
- [ ] Deprecate skill
- [ ] Remove skill
- [ ] Create new skill

## Proposal

- Target files: `skills/agile-proto/SKILL.md`, `references/traceability-notes.md`, `scripts/ads.mjs`, `scripts/validate-pencil-assets.mjs`, tests, documentation, and Trello Clone.
- Proposed change: make `.pen` plus the manifest the provenance-agnostic canonical source; formalize required note fields; remove competing generators; automate naming, locale, clipping, intersections, slice geometry, and installation/verification E2E.
- Risk/tradeoff: deliberately strict geometric gates require updating the validator when the canonical structure is approved against another metric.
- Alternatives considered: keep manual visual validation (rejected for low reproducibility); keep v1 generators for compatibility (rejected because they could overwrite the v2 library); invent planning IDs in the example (rejected because it would create false traceability).

## Validation

- Artifact or workflow to retest: idempotent preset installation with Trello Clone, project and installed-example verification, plus visual inspection of the empty, confirmation, and success states.
- Expected improvement: six clear states across three sections, one complete note per state, no overlap/overflow, and automatic failure on structural regressions.
- Verification command/check: `npm run validate:pencil`; `npm run test:ads`; Pencil `snapshot_layout` with `problemsOnly`; screenshots; `git diff --check`.

## Approval

- Status: applied
- Approver: user, when requesting the goal and end-to-end test with Trello Clone.
- Partial application notes: none; the proposed change and E2E example were applied and validated in this session.
- Notes: nonexistent planning IDs are recorded as a pending hypothesis; Pencil IDs remain stable and explicit in the notes.
