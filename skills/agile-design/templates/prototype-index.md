# Design prototype: <Initiative>

**Tool:** <OpenPencil | Paper | Figma | Pen.dev | Penpot | other>
**Storage:** <repository | tracker item> (from `skills.config.json` `design`, or the answer recorded here)
**File / link:** <path in the design root, or the tracker attachment>
**Tracker item:** <key or URL of the item holding the published version | none> — cite it in the epic's **Prototype refs**
**Icon set:** <one Iconify set for the project, e.g. `lucide` | none>
**Identity source:** <root `DESIGN.md` | brief below | tool defaults>
**Planning refs:** <intake / roadmap / epic paths>

## Brief (only when there is no root `DESIGN.md`)

- Palette:
- Type scale:
- Spacing:
- Tone / voice:

## Flows

### <Flow letter> · <Flow name> (<flow-id>)

Goal: <what the user achieves>
Who uses it: <role> · Canvas row: <letter>, under its title band

Order in the row: initial → loading → content → no results → variants and errors.

1. `<screen-id>` — <one line>
2. `<screen-id-state>` — <one line>
3. `<screen-id>` — <one line>

### Action badges

| Flow | Badge | Step | Action | Destination ID |
|---|---|---|---|---|
| <A> | A1 | 1 | <action on screen> | `<screen-id>` |
| <A> | A2 | 1 | <action on screen> | `<screen-id>` |

## Screens and states

| ID | Type | Section / page | Note summary | Refs |
|---|---|---|---|---|
| `<screen-id>` | screen | <section> | <one line> | REQ-.., ST-.., BR-.. |
| `<screen-id-state>` | state | <section> | <one line> | REQ-.., ST-.., BR-.. |

## Reusable pieces

| Name | Where | Used by |
|---|---|---|
| <Shell / Nav / Card> | <page or section> | `<screen-id>`, … |

## Validation

- [ ] Every screen and state has a stable ID, a matching name in the tool, and one paired note
- [ ] Every action points to an existing destination ID or is marked out of scope
- [ ] Every flow walks from entry to exit using only IDs in this index
- [ ] Every referenced requirement, story, and business-rule ID exists in the planning artifacts under `<planning-root>/<initiative>/`
- [ ] Identity follows `DESIGN.md` or the brief above
- [ ] No overlapping frames; one row per flow under a title band, frames ordered initial → loading → content → no results → variants and errors
- [ ] Every listing, panel and asynchronous action has initial, loading, content, no-results and error states, or a note saying why not
- [ ] Persistent actions keep their place across a screen's states (no layout shift)
- [ ] Every assumed behavior is listed under *Assumed behavior to confirm*
- [ ] Visible copy has no internal notes, IDs, or placeholder text
- [ ] Icons come from the recorded icon set, never from typed glyphs
- [ ] When connectors are drawn, they do not cross; every badged action is listed in its screen's paired note
- [ ] The tool's lint is clean (when the tool has one)

## Assumed behavior to confirm

Behavior the drawing had to assume because no requirement describes it. Each one needs a decision before implementation.

- <assumption> — `<screen-or-state-id>` — <who decides>

## Open questions

- <question> — <who decides>

## Recommended next step

- `/agile-epic` or `/agile-story` with these IDs under **Prototype refs**

<!-- Save to: <design-root>/<initiative>/README.md (design root from skills.config.json `design.root`, default designs/). With tracker storage, publish it as the tracker item's description after approval. -->
