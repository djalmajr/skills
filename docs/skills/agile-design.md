# agile-design

Prototype screens, states, and flows in **any design tool** (Paper, Figma, Pen.dev, Penpot, OpenPencil, Excalidraw, tldraw, or another canvas). The skill owns the process: a tool-neutral canvas organization, stable screen and state IDs, one paired note per frame, and a prototype index that planning and implementation read. It does not own a component catalog, a capture pipeline, or a design-to-code mapping.

Before choosing a tool, the skill asks which prototype format the user wants — a design file (`.fig` and similar, in OpenPencil, Figma, Penpot…) or a navigable HTML prototype (`/agile-proto`). The design file is recommended when the project already has a design tool or a `designs/` folder; otherwise the HTML prototype is. Picking HTML hands off to `/agile-proto` and stops.

> In paths, `<planning-root>` stands for `planning/` or `.agents/plans/`, per the planning root rule in [`docs/conventions.md`](../conventions.md).

## Use it when

- validating a UI flow in a design tool before production implementation;
- creating screens or behavior-changing states (loading, empty, error, confirmation, dialogs);
- organizing an existing design file so stories can cite it;
- aligning requirements, stories, and business rules with design screens.

Do not use it for browser HTML prototypes (`/agile-proto`), production UI under the root `DESIGN.md` contract (`/design-workflow`), backend integration, or delivery tracking.

## Invoke

```text
/agile-design onboarding wizard with account, team, and review states
```

The prototype format is asked first (design file vs. navigable HTML prototype, see above). For a design file, the tool is inferred from the project (existing file, link in planning docs, or MCP connected in the session); otherwise the skill asks — OpenPencil is one of the choices.

## Contract

- IDs are assigned before drawing (`<initiative>-<screen>`, `<initiative>-<screen>-<state>`) and never change after a story cites them.
- One page or board per functional section; screens in rows of at most three; states next to their screen in trigger order.
- Every screen and state has one paired note (`templates/screen-note.md`) with refs, trigger, actions with destination IDs, visible rules, and open questions.
- `designs/<initiative>/README.md` — or the existing `<planning-root>/<initiative>/design/README.md`, when the project already keeps it there — (`templates/prototype-index.md`) lists tool, file, identity source, icon set, flows with their badged actions, screens, states, and validation.
- In OpenPencil: a section is a page, a screen or state is a top-level frame, its paired note is a "Note · \<id\>" frame titled "FLOW NOTE / \<id\>", reusable pieces are components and instances, and identity is variables seeded from `DESIGN.md`. On-screen actions carry numbered badges (A1, A2, B1…), repeated in the flow note and wired to destination frames with non-crossing connectors; icons come from one recorded Iconify set, never from typed glyphs; the tool's `lint` (preset `recommended`) is fixed to zero before saving.
- Root `DESIGN.md` is the identity source when it exists; otherwise a short brief is recorded in the index.
- Internal commentary stays in notes and the index, never in the product surface.

## Validation

IDs and names match between tool and index; every action has a destination ID; every flow walks end to end; every referenced planning ID exists; behavior-changing states have their own frame; no overlaps; no placeholder copy; icons come from one recorded icon library, never from typed glyphs; navigation connectors do not cross; each flow note lists the badged actions; the tool's lint is clean. Gaps are warnings and debt, not blockers.

## Chaining

- **Before:** `/agile-intake`, `/agile-epic` (requirement and story IDs).
- **After:** `/agile-epic` or `/agile-story` with **Prototype refs**; `/design-workflow` for production UI; `/ux-flows` for the flow catalog.

Tool mechanics per design tool: `skills/agile-design/references/tools.md`.
