---
status: applied
reviewed: 2026-12-11
resolution: "agile-design asks the prototype format before the design tool (design file, recommended when the project already has a design tool or a designs/ folder, vs. navigable HTML prototype handed off to agile-proto), lists OpenPencil as a first-class tool with its concept mapping and operating notes in references/tools.md, and records one icon set, badged actions, non-crossing connectors, and a clean tool lint in its validation and prototype-index template."
---

# agile-design supports OpenPencil and asks for the prototype format

## Observed problem

`agile-design` assumed the deliverable was always a design file in whichever
tool the project used, so the run reached tool choice before asking whether
the user wanted a design file at all or a navigable HTML prototype instead.
OpenPencil was not a listed tool, so its proven workflow — how sections,
screens, notes, components, and identity map onto it, how to draw, where
icons must come from, how navigation badges and connectors keep a flow
readable, and which lint rules to fix before saving — lived only in one
project's practice and came out uneven on the next prototype.

## Change

- `skills/agile-design/SKILL.md`: a *Prototype format* row in `## Prompting`,
  asked before *Design tool*, with the options "Design file (`.fig` and
  similar, in OpenPencil, Figma, Penpot…)" and "Navigable HTML prototype
  (`agile-proto`)". The design file is recommended when the project already
  has a design tool or a `designs/` folder, otherwise the HTML prototype;
  picking HTML hands off to `agile-proto` and stops. No-pause mode uses the
  recommended option. OpenPencil joins the *Design tool* choices and the
  frontmatter tool list.
- `skills/agile-design/references/tools.md`: OpenPencil is a column of the
  concept table (section → page; screen/state → top-level frame; paired
  note → a "Note · <id>" frame titled "FLOW NOTE / <id>" in the user's
  language; reusable piece → component and instance; identity source →
  variables seeded from `DESIGN.md`), plus an *Operating OpenPencil*
  section covering setup, drawing, icons, navigation badges and
  connectors, flow notes, the optional "Today" row, and the lint/export
  quality bar — using only the tool names and behavior observed in real use.
- Validation in `SKILL.md` (tool-neutral): icons come from one recorded
  icon library, never from typed glyphs; navigation connectors do not
  cross; each flow note lists the badged actions; the tool's lint is clean.
- `skills/agile-design/templates/prototype-index.md`: an *Icon set* field
  and an action-badge table under *Flows* (flow letter, badge, step,
  action, destination ID), with matching validation checklist items.
- `docs/skills/agile-design.md` updated to match.

## Validation

- `npm test` passes (skill frontmatter, section, line-count, bundled-path,
  and skill-name checks).
- `git grep -n -i openpencil -- skills/agile-design docs/skills/agile-design.md`
  shows the table column, the operating section, the *Design tool* choice,
  and the *Prototype format* row with its `agile-proto` handoff.
