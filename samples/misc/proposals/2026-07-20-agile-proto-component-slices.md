---
status: obsolete
reviewed: 2026-11-19
resolution: "scripts/ads.mjs and components.lib.pen are gone from agile-proto (templates only); agile-design forbids component catalogs (skills/agile-design/SKILL.md:116)."
---

# Skill Feedback: vertical component slices in agile-proto

**Observed during:** evolution of the Pencil/ADS catalog
**Date:** 2026-07-20
**Reporter:** user + agent

## Observation

The category example catalog was still too broad to reproduce prototypes consistently. The user requested one vertical slice per shadcn component, with approximately 5–10 complete examples, preceded by a descriptive category section.

## Evidence

- `Data Entry → Form` pilot in `components.lib.pen` with nine facets: core, layout, validation, complex, choices, dynamic, feedback, disabled, and states.
- Ant Design was used only as occasional inspiration for organizing the pilot; it is not part of the skill's operational contract.
- `agility.pen` confirmed the functional separator pattern and paired traceability notes.

## Applied refinement

- `agile-proto` now runs `scripts/ads.mjs` directly, discovering slices first and then examples filtered by component/facet; there is no global binary.
- Each category receives an editorial section above the slices.
- `components.lib.pen` is the canonical reference; shadcn guides the visual and technical structure.
- Every Pencil layer follows `Name (id)`, without `#`.
- Paired notes record the epic, story, user stories, state/trigger, criteria, and transitions.

## Validation

- Pencil layout and screenshots of the separator, Form slice, and Trello notes.
- `node skills/agile-proto/scripts/ads.mjs slices --category data-entry --source shadcn`.
- `node skills/agile-proto/scripts/ads.mjs examples --component form` and facet filtering.
- Asset validation, CLI tests, and `git diff --check`.

## Approval

- Status: applied
- Approver: user, by direct request in this session.
