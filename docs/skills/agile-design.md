# agile-design

Prototype screens, states, and flows in **any design tool** (Paper, Figma, Pen.dev, Penpot, OpenPencil, Excalidraw, tldraw, or another canvas). The skill owns the process: a tool-neutral canvas organization, stable screen and state IDs, one paired note per frame, and a prototype index that planning and implementation read. It does not own a component catalog, a capture pipeline, or a design-to-code mapping.

Before choosing a tool, the skill asks which prototype format the user wants — a design file (`.fig` and similar, in OpenPencil, Figma, Penpot…) or a navigable HTML prototype (`/agile-proto`) — but only when neither the request nor the project already settles it. A design file is settled when the request names a design tool, the project has a design file, a design root folder, or a tool link in its planning docs, or a design tool's MCP is connected in the session; HTML is settled when the request asks for a browser or HTML prototype. Otherwise the skill asks, recommending the navigable HTML prototype; picking HTML hands off to `/agile-proto` with the same initiative and IDs and stops. In no-pause mode it picks the design file when any of those signals exists, otherwise hands off, and states the choice in the summary.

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

The prototype format is asked before the design tool, and only when neither the request nor the project already settles it (see above). For a design file, the tool is inferred from the project (existing file, link in planning docs, or MCP connected in the session); otherwise the skill asks — OpenPencil is one of the choices.

## Contract

- IDs are assigned before drawing (`<initiative>-<screen>`, `<initiative>-<screen>-<state>`) and never change after a story cites them.
- One page or board per functional section; one row per flow under a title band naming the flow and who uses it, frames in the order initial → loading → content → no results → variants and errors; what the affected end user sees gets its own row.
- Every listing, panel and asynchronous action is checked for its initial, loading, content, no-results and error states; long jobs get a progress-only state with cancel right below the progress. Behavior the drawing must assume is recorded as an open question, never as a decision.
- Screen conventions apply unless `DESIGN.md` says otherwise: no layout shift between states, row actions as icons with tooltips (disabled, never hidden), information inside its container, a separate section for another audience, danger color only for destructive actions, side panels closed by an X.
- Versioning is optional: the `design` section of `skills.config.json` (template in the skill) sets the design root (`root`, default `designs`) and the storage (`repository` or `tracker`); without it, project instructions win, then an existing layout (versioned only if git tracks it), and otherwise the skill asks, recommending the repository. Iterations stay local; publishing to a tracker item happens only after the developer calls the round final and approves.
- Every screen and state has one paired note (`templates/screen-note.md`) with refs, trigger, actions with destination IDs, visible rules, and open questions.
- `<design-root>/<initiative>/README.md` — or the existing `<planning-root>/<initiative>/design/README.md`, when the project already keeps it there — (`templates/prototype-index.md`) lists tool, file, identity source, icon set, flows with their badged actions, screens, states, and validation.
- Every on-screen action carries a badge `<flow letter><n>` (A1, A2, B1…), repeated in the frame's paired note (the flow note); when the tool draws connectors, they link the action to its destination without crossing. The prototype index records the badges per flow.
- In OpenPencil: a section is a page, a screen or state is a top-level frame, its paired note is a "Note · \<id\>" frame titled "FLOW NOTE / \<id\>", reusable pieces are components and instances, and identity is variables seeded from `DESIGN.md`. Badged actions are wired to destination frames with `create_connector` (magnets chosen so connectors run along the gutters and do not cross); icons come from one recorded Iconify set, never from typed glyphs; the tool's `lint` (preset `recommended`) is fixed to the goal of zero errors and zero warnings before saving.
- Root `DESIGN.md` is the identity source when it exists; otherwise a short brief is recorded in the index.
- Internal commentary stays in notes and the index, never in the product surface.

## Validation

IDs and names match between tool and index; one row per flow under a title band, in initial → loading → content order; every listing and asynchronous action has its states; assumed behavior is listed; every action has a destination ID; every flow walks end to end; every referenced planning ID exists; behavior-changing states have their own frame; no overlaps; no placeholder copy; icons come from one recorded icon library, never from typed glyphs; when connectors are drawn they do not cross; each paired note lists the badged actions; the tool's lint is clean. Gaps are warnings and debt, not blockers.

## Chaining

- **Before:** `/agile-intake`, `/agile-epic` (requirement and story IDs).
- **After:** `/agile-epic` or `/agile-story` with **Prototype refs**; `/design-workflow` for production UI; `/qa-workflow` for the flow catalog.

Tool mechanics per design tool: `skills/agile-design/references/tools.md`.
