# Tool adapters

How `SKILL.md`'s tool-neutral organization maps to each tool, and how to operate it. Use the project's tool; if several are available, prefer the one with an MCP connection in this session.

| Concept in SKILL.md | Paper | Figma | Pen.dev (`.pen`) | Penpot | OpenPencil | Excalidraw / tldraw |
|---|---|---|---|---|---|---|
| Functional section | Page | Page or Section | Section frame | Page | Page | Region of the canvas with a title |
| Screen / state | Artboard | Frame | Frame | Board | Top-level frame | Rectangle group with a title |
| Flow row title band | Wide rectangle with title text above the row | Section named after the flow, or a band frame | Band frame above the row | Board used as a band | Band frame above the row (see *Layout*) | Rectangle with a title above the row |
| Paired note | Text block below the artboard, or a comment thread | Text layer or sticky below the frame | Note frame below the frame | Text below the board | "Note · \<id\>" frame under the screen, titled "FLOW NOTE / \<id\>" (in the user's language) | Text element below the group |
| Reusable piece | Component | Component / variant | Reusable node with `ref` | Component | Component and instance | Library item or duplicated group |
| Identity source | Tokens in the file, seeded from `DESIGN.md` | Variables / styles, seeded from `DESIGN.md` | Variables, seeded from `DESIGN.md` | Tokens / typographies | Variables, seeded from `DESIGN.md` | Palette recorded in the index |

## Operating each tool

**Paper.** Paper MCP tools only: load the guide once per session, read basic info/selection, write one visual group per call, name artboards by the ID convention, finish with the tool's completion call. Fonts/tokens from the file or `DESIGN.md`.

**Figma.** Load `figma-use` before any write, `figma-generate-design` for full pages. Name frames/pages by the ID convention. Identity from file variables; never hardcode values `DESIGN.md` defines.

**Pen.dev.** Pencil MCP only; never read/write `.pen` with generic file tools. Frames, notes, sections per `SKILL.md` naming; variables for identity.

**Penpot.** Penpot MCP when connected, else instruct the user through the UI. Boards = screens; text below boards = notes.

**OpenPencil.** See *Operating OpenPencil* below.

**Excalidraw / tldraw.** The `excalidraw` skill or `tldraw-offline` agent. Group each screen, title + ID in a text element, notes as adjacent text. Wireframe fidelity suits these tools.

**Another tool.** Same concepts: one container per section, one frame per screen/state, one note per frame, IDs in names. Record tool + file location in the index.

## Operating OpenPencil

**Setup.** Desktop app open; MCP package `@open-pencil/mcp`, binary `openpencil-mcp` over stdio. App and MCP versions must match. RPC timeout = app closed/busy. `save_document` refuses hidden folders — save the `.fig` in a visible folder, the design root (`designs/<initiative>/` by default, versioned or not per `SKILL.md`). With `tracker` storage, keep dated copies of the working file in a git-ignored folder while iterating.

**Drawing.** `render` takes a JSX string (`Frame`, `Text`, `flex`, `gap`, `p`, `w`/`h` with `"hug"`/`"fill"`, `bg`, `stroke`, `rounded`, `size`, `weight`, `color`). Text containing `{`/`}`: a JS string expression inside braces. Edit in place (`update_node`, `set_text`, `set_layout`, `set_fill`, `render` with `replace_id`), never delete+redraw (loses ids/instances). `reparent_node` moves a child to the end of its parent — use to reorder in auto-layout.

**Moving and layering.** `render` with `replace_id` keeps the node where it was (x/y in the JSX are ignored); `render` with `parent_id` and `insert_index: 0` puts the node at the bottom of the z-order, under scrims and panels. `reparent_node` appends the node last, so it also brings it to the top — use it to put a scrim and its side panel back above content. To move many siblings at once: `group_nodes`, `update_node` on the group, `ungroup_nodes`; the group lands on top of the z-order, so reparent the overlays afterwards. `batch_update` does not move nodes; use `update_node` for x/y. JSX has no `mt` prop: to offset one child, wrap it in a frame with padding. Before re-laying out an old frame, delete hidden leftover layers under the boxes that replaced them.

**Layout.** One row per flow, frames at a fixed horizontal step (frame width plus gutter) and each note directly below its frame. Above each row, a title band: a frame as wide as the longest row, brand fill, rounded, the flow letter and name in large bold text followed by who uses it in a lighter tone. Bands for "Today" and "Proposal" sit above their rows the same way. Rows keep a constant vertical step large enough for the tallest note.

**Icons.** Iconify only, via `search_icons`, `get_icons`, `insert_icon`. One set per project (e.g. `lucide`), recorded in the index. Never type a glyph (⋮, ›, ✓, →) as an icon — a font lacking it yields a "NO GLYPH" box. Arrows in note text only if the font has them; prefer words. After `insert_icon`, `flatten_nodes` the icon's children into one vector, else `prefer-auto-layout` flags every icon frame. Icons scaled from a 24px grid to 16px leave subpixel vector bounds (`pixel-perfect`): round vector x/y/width/height with `update_node` (looks the same at 16px).

**Navigation.** Wire each badged action (see *Paired notes* in `SKILL.md`) with `create_connector`, ends bound to nodes (`{id, magnet}`, magnets `TOP`/`RIGHT`/`BOTTOM`/`LEFT`) and `line_type` `ELBOWED` for paths between rows, chosen so connectors run in the gutters — no crossings, never over other screens. A connector with free endpoints does not follow its frames: move it with them, or recreate it bound. When a route crosses frames, try another start magnet before adding bends. Check by exporting.

**Paired notes.** The "Note · \<id\>" frame under the screen, titled "FLOW NOTE / \<id\>" in the user's language, in plain language: who uses it, how one reaches it, what each badged action does and where it leads. No separate page-level panel.

**Optional "Today" row.** Screenshots of current screens above the proposal rows, under their own band, one per screen, captioned with the proposal frame to compare. Each in a **rectangle** with image fill (`render` a `<Rectangle>`, then `set_image_fill`) — a frame holding only an image fill trips `no-empty-frames`. Keep originals beside the `.fig`.

**Quality bar.** Zero errors, zero warnings. Run `lint` (preset `recommended`) to that goal; `lint_fix` applies safe fixes — with `suggestions: true` and `rules: [min-text-size, consistent-radius, consistent-spacing, pixel-perfect]` it applies the safe scale fixes but does not round vectors inside icons (see *Icons*). Absolute-positioned mock-ups may keep `prefer-auto-layout` info findings: record them and the reason in the index. Rules seen in real use: `color-contrast`, `touch-target-size`, `no-default-names`, `consistent-spacing`, `pixel-perfect`, `no-empty-frames`, `no-deeply-nested`, `no-detached-instances`, `prefer-auto-layout`. Traps: `touch-target-size` flags small layers named like controls (e.g. containing "Menu") — name decorative layers for what they are ("Side divider", user's language); centered badge/button text lands on half pixels — give the text the badge's width via `set_text_properties` (`align_horizontal: CENTER`) and pick heights where (height − line height) is even. For a quick pass while iterating, `lint` with preset `accessibility` and rules `color-contrast` and `min-text-size` (12px minimum) catches the common regressions. Verify visually (`export_image`, `maxEdge` 1600–2400 for a full page) before `save_document`; a large page can exceed the response limit — use `format: JPG`, a smaller `maxEdge`, or export by ids. `export_image` with `path` writes one file per frame (named by ID) for review attachments. (Lint lessons verified in real use with OpenPencil 0.18.0.)

## Common rules across tools

- Index (`<design-root>/<initiative>/README.md`, or existing `<planning-root>/<initiative>/design/README.md`; with `tracker` storage, the published tracker item description) is what planning reads; the design file is the visual source.
- No screenshots as primary record; export by ID only for stakeholder review.
- No catalog mirroring a code component library; no design-layer-to-code mappings.
- Where the tool has native prototyping links, wire actions to destination frames; the note still lists destination IDs so the flow reads without the tool.
