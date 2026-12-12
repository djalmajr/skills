---
status: applied
reviewed: 2026-12-11
resolution: "agile-design asks the prototype format before the design tool only when neither the request nor the project settles it (design-file signals: named tool, existing file/designs folder/tool link, or connected MCP; HTML settled by a browser/HTML request; otherwise ask recommending HTML and hand off to agile-proto; no-pause picks the design file on any signal, otherwise hands off, stating the choice), lists OpenPencil as a first-class tool with its concept mapping and operating notes in references/tools.md, makes action badges a tool-neutral convention repeated in the paired note, and records one icon set, badged actions, non-crossing connectors, and a clean tool lint in its validation and prototype-index template. Fix round 2026-12-11 (review) applied those corrections and added the verified OpenPencil 0.18.0 lint lessons."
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

## Fix round (2026-12-11, review)

A review of the first version found three issues, all fixed in place:

- The format question contradicted the skill's own trigger: it asked (and in
  no-pause mode recommended HTML) even when the request named a design tool
  or the project/session already carried a design signal. The question is now
  conditional, with the settled-as-design-file and settled-as-HTML signals
  spelled out; no-pause picks the design file on any signal, otherwise hands
  off to `agile-proto`, and states the choice in the summary.
- Action badges and "flow notes" were defined only inside the OpenPencil
  section but checked universally. Badges are now a tool-neutral convention in
  `SKILL.md` (badge `<flow letter><n>` on the action, repeated in the paired
  note; connectors link to destinations without crossings when the tool draws
  them), "flow note" is defined once as the paired note, `screen-note.md`
  carries the badge on each action line, and `references/tools.md` keeps only
  the OpenPencil specifics (`create_connector` magnets, the "FLOW NOTE / <id>"
  frame title).
- OpenPencil was missing from the design-tool lists named by `agile-proto`'s
  description and the README index; both now list it.

The same round added lint lessons verified in real use with OpenPencil
0.18.0: `flatten_nodes` after `insert_icon` (else `prefer-auto-layout` flags
every icon frame), rounding a 16px icon vector's bounds with `update_node`,
screenshots in a `<Rectangle>` with `set_image_fill` (a frame holding only an
image fill trips `no-empty-frames`), decorative layer naming so
`touch-target-size` does not misread a control, `set_text_properties` width
and even (height − line height) for centered badge/button text, the scoped
`lint_fix` rule set (which does not round vectors inside icons),
`reparent_node` to reorder auto-layout children, and the quality goal of zero
errors and zero warnings (`prefer-auto-layout` info findings on
absolute-positioned mock-ups are recorded in the index, with the reason).

## Validation

- `npm test` passes (skill frontmatter, section, line-count, bundled-path,
  and skill-name checks).
- `git grep -n -i openpencil -- skills/agile-design docs/skills/agile-design.md`
  shows the table column, the operating section, the *Design tool* choice,
  and the *Prototype format* row with its `agile-proto` handoff.
