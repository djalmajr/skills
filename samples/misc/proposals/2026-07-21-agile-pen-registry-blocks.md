---
status: obsolete
reviewed: 2026-11-19
resolution: "agile-pen (registry harness, renderer, shadcn blocks matrix) removed in 0b62c7c; superseded by tool-neutral agile-design."
---

# Skill Feedback: materializing complete shadcn blocks

**Observed during:** end-to-end test of `agile-pen` with `npx shadcn add dashboard-01`
**Date:** 2026-07-21
**Reporter:** human/agent

## Auditability

- Source skill version/commit: `fcc88d0d91dbc0fba3e535e9c086e9ed5f1705bd` with local changes for the new `agile-pen` skill
- Model/provider (if AI-generated): OpenAI Codex
- Originating session/journal: current Trello Clone validation session
- Related findings/proposals: `2026-07-21-agile-proto-agile-pen-split.md`

## Context

- Workflow being executed: compatible shadcn command → ADS materialize → deterministic renderer → pen-capture → Pencil MCP → visual and structural validation.
- Artifact or code involved: `skills/agile-pen/assets/pencil/examples/trello-clone/trello-clone.pen` and `skills/agile-pen/scripts/lib/{catalog,renderer,registry-harness}.mjs`.
- Skill/template affected: `agile-pen`.
- Skill version/source, if known: local skill not yet published, based on the commit above.

## Observation

- Expected behavior: materialize `dashboard-01` with the official anatomy, capture it completely, and insert it into the `.pen` as a reusable origin and connected screen.
- Actual behavior: the first attempt truncated `shadcn view` at 65,536 bytes; the second did not copy relative `data.json`; the third broke the tree because the block assumed `TooltipProvider` in the global layout.
- Evidence: `Unterminated string in JSON at position 65536`; build failure in `./data.json`; React error ``Tooltip` must be used within `TooltipProvider``.
- Impact: small blocks worked, but complete layouts could not reach pen-capture without manual fixes or visual approximations.

## Diagnosis

- Root cause: large stdout from the Bun-executed CLI had to be captured in a file; the harness isolated the page outside its resource directory and without global providers installed.
- Scope of issue: any large block with relative files or layout-provider dependencies.
- Is this repeated or one-off? structural and reproducible with `dashboard-01`.

## Recommended action

- [x] Refine existing skill/template
- [ ] Merge skills
- [ ] Split skill
- [ ] Deprecate skill
- [ ] Remove skill
- [ ] Create new skill

## Proposal

- Target files: `skills/agile-pen/scripts/lib/catalog.mjs`, `renderer.mjs`, `registry-harness.mjs`, and `ads.test.mjs`.
- Proposed change: capture large stdout through a temporary file; materialize relative `registry:file` resources; install `TooltipProvider` when available; include the registry harness version in the renderer key.
- Risk/tradeoff: the harness adds only providers proven to be installed and relaxes only diagnostics for imports unused in the temporary capture project.
- Alternatives considered: truncate the block, copy the visual manually, or edit the official code; rejected because they would break fidelity and determinism.

## Validation

- Artifact or workflow to retest: `npx shadcn add dashboard-01` in Trello Clone.
- Expected improvement: compilable renderer, complete capture, reusable origin, screen by `ref`, zero overlap, and approved visual comparison.
- Verification command/check: `npm run test:ads`; `bun run build`; ADS `verify`; `validate-pen-assets.mjs`; layout audit; visual comparison at 1280×1522 with maximum normalized RMSE of 0.12.

## Approval

- Status: applied
- Approver: human, by explicit request to proceed with implementation and end-to-end testing
- Partial application notes:
- Notes: the final test produced normalized RMSE `0.083889`, identical dimensions, and a structural audit with no violations.

## Full official blocks matrix

- Scope: the 27 blocks exposed on the official `Featured`, `Sidebar`, `Login`, and `Signup` pages at `https://ui.shadcn.com/blocks`.
- Executor: `skills/agile-pen/scripts/validate-shadcn-blocks.mjs`, resumable with an incremental report per block.
- Pipeline per block: materialize → build → serve → capture → verify → convert → batch.
- First run: 24/27 passed; `sidebar-02`, `signup-01`, and `signup-05` failed during build.
- Root cause: the official code imported `ui/collapsible` or `ui/field`, but the items did not declare them in `registryDependencies`.
- Applied refinement: infer only missing official imports matching `@/registry/.../ui/*`, install them through the shadcn CLI, and include the inferred list in the checksum and renderer lock. No visual block code is rewritten.
- Final evidence: 27/27 passed all seven stages; 27 IR captures, 27 Pen trees, 27 screenshots, and 27 valid batches.
- Report: `skills/agile-pen/assets/pencil/examples/trello-clone/design/generated/compatibility/shadcn-blocks/report.md`.
