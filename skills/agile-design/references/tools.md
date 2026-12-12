# Tool adapters

How the tool-neutral organization in `SKILL.md` maps onto each design tool, and how the agent operates it. Use the tool the project already uses. When several are available, prefer the one with an MCP connection in the current session.

| Concept in SKILL.md | Paper | Figma | Pen.dev (`.pen`) | Penpot | OpenPencil | Excalidraw / tldraw |
|---|---|---|---|---|---|---|
| Functional section | Page | Page or Section | Section frame | Page | Page | Region of the canvas with a title |
| Screen / state | Artboard | Frame | Frame | Board | Top-level frame | Rectangle group with a title |
| Paired note | Text block beside the artboard, or a comment thread | Text layer or sticky beside the frame | Note frame | Text beside the board | "Note · \<id\>" frame under the screen, titled "FLOW NOTE / \<id\>" (in the user's language) | Text element beside the group |
| Reusable piece | Component | Component / variant | Reusable node with `ref` | Component | Component and instance | Library item or duplicated group |
| Identity source | Tokens in the file, seeded from `DESIGN.md` | Variables / styles, seeded from `DESIGN.md` | Variables, seeded from `DESIGN.md` | Tokens / typographies | Variables, seeded from `DESIGN.md` | Palette recorded in the index |

## Operating each tool

**Paper.** Use the Paper MCP tools. Load the guide once per session, read basic info and selection, write one visual group per call, name artboards with the ID convention, and finish with the tool's completion call. Fonts and tokens come from the file or from `DESIGN.md`.

**Figma.** Load the `figma-use` skill before any write call, and `figma-generate-design` when composing full pages. Name frames and pages with the ID convention. Use the file's variables for identity; do not hardcode values that `DESIGN.md` already defines.

**Pen.dev.** Use the Pencil MCP tools only; never read or write `.pen` files with generic file tools. Frames, notes, and sections follow the naming in `SKILL.md`. Use variables for identity.

**Penpot.** Use the Penpot MCP when connected; otherwise instruct the user through the UI. Boards are screens; text beside boards are notes.

**OpenPencil.** See *Operating OpenPencil* below.

**Excalidraw / tldraw.** Use the `excalidraw` skill or the `tldraw-offline` agent. Group each screen and put its title and ID in a text element; keep notes as adjacent text. These tools suit wireframe fidelity.

**Another tool.** Apply the same concepts: one container per section, one frame per screen or state, one note per frame, IDs in names. Record the tool and the file location in the prototype index.

## Operating OpenPencil

**Setup.** The desktop app must be open. The MCP package is `@open-pencil/mcp`, whose `openpencil-mcp` binary talks stdio. Keep the app and MCP versions equal. An RPC timeout means the app is closed or busy. `save_document` refuses paths inside hidden folders, so save the `.fig` in a visible, versioned folder such as `designs/<initiative>/`.

**Drawing.** `render` takes a JSX string (`Frame`, `Text`, `flex`, `gap`, `p`, `w`/`h` with `"hug"`/`"fill"`, `bg`, `stroke`, `rounded`, `size`, `weight`, `color`). A text that contains `{` or `}` must be a JS string expression inside braces. Edit in place (`update_node`, `set_text`, `set_layout`, `set_fill`, `render` with `replace_id`) rather than deleting and redrawing, which loses ids and instances. `reparent_node` moves a child to the end of its parent; use it to reorder children in an auto-layout frame.

**Icons.** Always use Iconify through `search_icons`, `get_icons` and `insert_icon`. Pick one icon set per project, for example `lucide`, and record it in the prototype index. Never type a glyph character (⋮, ›, ✓, →) as an icon: when the font lacks the glyph, OpenPencil draws a "NO GLYPH" box. Arrows in note text are fine only if the font has them; prefer words. After `insert_icon`, flatten each icon's children into one vector with `flatten_nodes` — otherwise `prefer-auto-layout` flags every icon frame. Icons scaled from a 24px grid to 16px leave subpixel vector bounds (`pixel-perfect`): round the vector's x, y, width and height with `update_node`; at 16px the result looks the same.

**Navigation.** Wire each badged action (see *Paired notes* in `SKILL.md`) to its destination frame with `create_connector`, choosing the magnets (`TOP`/`RIGHT`/`BOTTOM`/`LEFT`) so connectors run along the gutters between frames and do not cross each other or pass over other screens. Check by exporting.

**Paired notes.** Each screen's paired note — the "Note · \<id\>" frame under the screen, titled "FLOW NOTE / \<id\>" in the user's language — says, in plain language, who uses the screen, how one reaches it, and what each badged action does and where it leads. Do not put this guidance in a separate page-level panel.

**Optional "Today" row.** Screenshots of the current screens, placed under the proposal, one per screen with a caption naming the proposal frame to compare. Put each screenshot in a **rectangle** with an image fill (`render` a `<Rectangle>`, then `set_image_fill`): a frame holding only an image fill is reported by `no-empty-frames`. Keep the original image files beside the `.fig`.

**Quality bar.** Goal: zero errors and zero warnings. Run `lint` (preset `recommended`) and fix to that goal, using `lint_fix` for the safe fixes — `lint_fix` with `suggestions: true` and `rules: [min-text-size, consistent-radius, consistent-spacing, pixel-perfect]` applies the safe scale fixes, but it does not round vectors inside icons (see *Icons* above). Screen mock-ups composed with absolute positioning may keep `prefer-auto-layout` info findings; record them, and the reason, in the prototype index. Rules seen in real use: `color-contrast`, `touch-target-size`, `no-default-names`, `consistent-spacing`, `pixel-perfect`, `no-empty-frames`, `no-deeply-nested`, `no-detached-instances`, `prefer-auto-layout`. Two naming/layout traps: `touch-target-size` flags small layers whose name suggests a control, for example a name with "Menu" — name decorative layers for what they are, such as "Side divider" (in the user's language); and centered text inside a badge or button falls on half pixels — give the text the badge's width with `set_text_properties` (`align_horizontal: CENTER`) and choose heights where (height − line height) is even. Verify visually with `export_image` (a `maxEdge` of 1600–2400 for a full page) before saving with `save_document`. (Lint lessons verified in real use with OpenPencil 0.18.0.)

## Common rules across tools

- The prototype index under `designs/<initiative>/README.md` (or the existing `<planning-root>/<initiative>/design/README.md`, when the project already keeps it there) is the artifact planning reads; the design file is the visual source.
- Do not export screenshots as the primary record. Export by ID only for stakeholder review.
- Do not maintain a catalog that mirrors a code component library, and do not record design-layer-to-code mappings.
- When the tool has native prototyping links, wire actions to destination frames; the note still lists destination IDs so the flow is readable without the tool.
