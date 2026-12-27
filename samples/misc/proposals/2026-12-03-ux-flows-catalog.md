---
status: applied
reviewed: 2026-12-03
resolution: "One UX skill now owns the catalog and walkthrough. The project can opt into e2e exploration and check its setup with doctor."
---

# Keep UX journeys distinct from executable tests

A consumer already kept its human-readable journeys under a documentation directory, grouped by feature, while its browser suite occupied `e2e/`. The previous default could lead discovery to propose a second catalog. The walkthrough also required a second installed skill to run one existing flow.

Use `docs/ux/flows/<feature>/<id>.md` for a new catalog. Resolve existing catalogs first and keep IDs stable across directory moves. The same skill runs the persona walkthrough and can explore a specific question with e2e. Project-specific tool requirements live in the consumer's optional configuration. The [usage guide](../../../docs/skills/qa-workflow.md) shows the migration and how to turn a finding into a regression.
