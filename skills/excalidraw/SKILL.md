---
name: excalidraw
description: "Author and edit Excalidraw scene files (`.excalidraw`): the JSON element model (rectangle, text, arrow), two-way arrow binding, ids/z-order, coordinates & sizing, groups, and reading/updating an existing scene. By hand for small scenes/edits, or with the `scripts/` builder on Excalidraw's own `convertToExcalidrawElements`; lint geometry; render PNG/SVG previews and convert Mermaid with the official `excalidraw` CLI (`@excalidraw/cli`). Use whenever you create or modify a `.excalidraw` file directly (not through the editor UI). Mermaid is a supported INPUT for standard diagrams, not the file format."
metadata:
  short-description: Author & edit .excalidraw scenes — by hand or via the official JS compiler + preview/lint
---

# excalidraw

Produce/edit **`.excalidraw` files**: a flat scene of *elements* (rectangles, text, arrows) on an infinite canvas. Two authoring ways, by scale:

- **By hand (JSON)** — a handful of boxes, or editing an existing scene (recolor, rename, re-wire, append). Format/binding/grouping rules below also describe programmatic output — read either way.
- **Programmatically** — bigger/maintained work. [`scripts/`](scripts/) builds with Excalidraw's **own** `convertToExcalidrawElements` (reciprocal binding, container labels, text sizing, z-order) and lints geometry. See **Programmatic authoring**.

Either way: preview with `excalidraw render`, look, then done. See **The official CLI**.

> `.excalidraw` is Excalidraw's on-disk JSON. **Mermaid** is a separate, useful **input**: for standard shapes (flowchart, sequence, class, ER) write Mermaid and convert to a native scene — editor's built-in "Mermaid to Excalidraw" or `excalidraw mermaid`. The file you then edit is Excalidraw JSON.

## Language

Write every artifact and reply in the user's language, with correct grammar and any required diacritics or script-specific characters. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. This skill and its templates are in English: translate headers and content. Code, identifiers, commands, file paths and tool names stay as they are.

## Project root

Scenes and PNG/SVG previews are written at paths relative to the **project root** (where the work happens), not the agent's cwd.

- Inside the project: use this skill's relative paths.
- From elsewhere (e.g. sibling repo): prepend `<project-root>/` to every path.
- Ambiguous root: confirm with the user via the harness question tool before writing.

## Prompting

Follow `CLAUDE.md`/`AGENTS.md` ("Skill Prompting Conventions"). Structured-question tool — `AskUserQuestion` (Claude Code), `ask_user_question` (Codex), `question` (OpenCode) — for:

| Decision point | Why structured | Suggested options |
|---|---|---|
| Authoring path (scale unclear) | Changes the toolchain | From Mermaid (`excalidraw mermaid`) · Builder (`scripts/`) · By hand (JSON) |
| Editing an existing scene | Hard to undo if unversioned | Append below · Replace a region · Edit in place |
| Arrow binding vs free label | Affects behavior when edited | Container-bound (editable) · Free-floating (deterministic) |

Free-form only (cannot be enumerated): output path/name; diagram content (boxes, labels, connections).

No-pause mode (user disabled mid-skill clarification, or delegated/non-interactive with nobody to ask): `excalidraw mermaid` if the diagram fits a Mermaid type, else builder; edit in place for small changes; state the choice in the summary.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/excalidraw/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.

## When to use

- Create a `.excalidraw` from scratch (architecture diagram, flow, boxes-and-arrows).
- Edit an existing scene: add a section, replace part, recolor/rename, re-wire arrows.
- Read a scene to summarize/reason (outline from elements).

If a real editor is available and the user just wants to *draw*, prefer the editor. This skill is for **generating/editing the file directly** — by hand for small/edit work, programmatic for non-trivial diagrams.

## The official CLI (render and Mermaid)

`@excalidraw/cli` (MIT, Node 22+) renders scenes and converts Mermaid **locally**, no account: drives an installed Chrome/Chromium/Edge/Firefox; nothing uploaded. Detect with `excalidraw --version`, use only when 1.x; otherwise `npx -y @excalidraw/cli@1 <command>` or `npm install -g @excalidraw/cli@1`.

```sh
excalidraw render scene.excalidraw --out scene.png --scale 2   # PNG preview to look at
excalidraw render scene.excalidraw --out scene.svg             # SVG with embedded fonts
excalidraw render deck.excalidraw --all-frames --out slides/   # one image per frame
excalidraw mermaid flow.mmd --out flow.excalidraw --elbow      # editable native scene
node build.mjs | excalidraw render - --out -  > scene.png      # stdin/stdout pipes
```

- Flags: `--theme light|dark`, `--transparent`, `--frame-id <id>`, `--padding`, `--timeout <ms>`; `excalidraw <command> --help` lists all.
- `excalidraw mermaid`: flowcharts, sequence, class, ER, state, Gantt, quadrant, timelines → editable shapes; other types (pie) → one image. Prefer it over hand-placing whenever the diagram fits a Mermaid type.
- Invalid JSON exits non-zero with the parse error — a render doubles as a load check.
- No browser: `--browser-path` (or `EXCALIDRAW_BROWSER_PATH`); if none exists, say the preview was not rendered; don't call the scene done.
- **Excalidraw+ commands** (`login`, `scenes`, `collections`, `mcp`) need an account and act on the user's workspace (`scenes`/`collections` upload/change remote drawings; `mcp` runs the Excalidraw+ MCP server's tools via CLI login, drawing into workspace scenes). Only on request; confirm before creating/sharing/changing remote scenes.

## Programmatic authoring (build, lint, render loop)

For non-trivial/maintained diagrams Mermaid can't lay out, use the `Diagram` builder in [`scripts/`](scripts/) — don't hand-place dozens of elements. It wraps `convertToExcalidrawElements(skeleton)`: give it high-level shapes + which boxes arrows connect; get valid elements (reciprocal binding, container labels, measured text, ids, z-order). The **Gotchas** below become *its* job.

One-time setup (installs/bundles `@excalidraw/excalidraw`; needs node+npm, plus `canvas`/`jsdom` for headless text measurement):

```sh
sh scripts/setup.sh
```

Loop — **build → lint → render → look → iterate**:

```sh
node examples/architecture.example.mjs              # build with the Diagram builder
node scripts/lint-scene.mjs  /tmp/arch.excalidraw   # unbound arrows, crossings, overflow, overlap
excalidraw render /tmp/arch.excalidraw --out /tmp/arch.png --scale 2   # then actually LOOK
```

`lint-scene.mjs` needs no setup — any scene, incl. hand-written and `excalidraw mermaid` output. **Looking at the render matters most**: valid JSON still yields unreadable diagrams (arrows through unrelated boxes, labels off-card); the linter catches mechanical faults, your eyes catch routing. Iterate on builder code, not JSON.

Builder (`scripts/excalidraw-lib.mjs`): `card()`, `zone()`, `note()`, `group()`, `arrow(a, b, label, {waypoints, dashed, color})` — binds both ends, routes via absolute waypoints (keep axis-aligned). The format below is what it emits and what you hand-edit/reason over.

## The file envelope

Every `.excalidraw` file:

```json
{
  "type": "excalidraw",
  "version": 2,
  "source": "your-tool-name",
  "elements": [ /* the scene, in draw order */ ],
  "appState": { "viewBackgroundColor": "#ffffff", "gridSize": null },
  "files": {}
}
```

- `type`/`version` fixed (`"excalidraw"`/`2`, current schema).
- `source`: free string stamped by the writer (e.g. `"my-tool"`).
- `elements`: whole scene — **array order is paint order** (later on top). Rectangles before text/arrows on them.
- `appState`: minimal; `viewBackgroundColor` is usually the only field needed.
- `files`: binary blobs for embedded images, keyed by file-id. `{}` for diagrams.

## The element model

Discriminated union on `type`; `rectangle`, `text`, `arrow` cover most diagrams. Every field/default/per-type shape: `references/element-reference.md` — read before hand-writing. Scene-breakers:

- **Common block (every element):** `id`, `type`, `x`/`y` (Y **down**), `width`/`height`, `strokeColor`, `backgroundColor`, `groupIds`, `boundElements`, `seed`, `version`, `isDeleted`.
- **Omit `index`** (z-order): editor assigns from array order; partial indices corrupt stacking.
- **rectangle:** `roundness: { "type": 3 }` rounded, `null` sharp. Labelled box = rectangle **plus** text (see **Labels**).
- **text:** `originalText` = `text`; `fontFamily` 1 hand-drawn, 2 normal, 3 code. Size to rendered text (`width ≈ longestLineChars × fontSize × 0.58`, `height ≈ lineCount × fontSize × 1.25`) or `autoResize: true`.
- **arrow:** `points` **relative** to arrow's `x`/`y`, starting `[0, 0]`; elbows = extra axis-aligned points; `roundness: { "type": 2 }` rounds bends.

## Binding — make arrows follow their shapes

Binding is **two-way, reciprocal**. Touch *three* places or the arrow won't track moves:

1. `arrow.startBinding = { elementId: from.id, focus: 0, gap: 4 }`
2. `arrow.endBinding   = { elementId: to.id,   focus: 0, gap: 4 }`
3. Back-reference in **each shape's** `boundElements`: `from.boundElements.push({ id: arrow.id, type: "arrow" })`, same for `to`.

- `focus` (`-1`..`1`): attach point along bound edge; `0` = centered.
- `gap`: px gap arrowhead keeps from shape (2–6 looks right).
- Arrow bindings without shapes' `boundElements`: renders, detaches on first drag. Always both directions.
- **Prefer the builder:** `diagram.arrow(a, b)` does all three via the official compiler; hand-bind only for raw JSON. Either way **`lint-scene.mjs` fails (exit 1) on unbound, one-way, or dangling arrows** — run before calling done: an arrow that doesn't follow on move is an error, not a style nit.

## Labels — text inside a box (two ways)

**A. Container-bound (Excalidraw-native).** Editor auto-centers/wraps in the box; reflows on resize. Best when a human keeps editing.
- text: `containerId = rect.id`, positioned inside rect.
- rect: `boundElements` includes `{ "type": "text", "id": text.id }`.

**B. Free-floating (deterministic).** Independent element at absolute `x`/`y` inside the box, `containerId: null`, not in box's `boundElements`. Simpler, fully predictable, no auto-reflow. Good for generated/static diagrams. Common "card": rounded rect + title text top-left + optional smaller body below, all sharing `groupIds`.

## Groups

Shared id in every member's `groupIds` — no group object. Nested groups stack ids (outermost last). Visual labelled "container": dashed rect behind members (`strokeStyle: "dashed"`, muted stroke, `backgroundColor: "transparent"`) — a normal rectangle, optionally same group.

**Programmatic:** `diagram.group(ids, { title })` stamps the shared groupId on every part of placed cards (rect + title + body) + optional dashed frame/label behind. Pass the `card()` ids; use whenever blocks move as a unit. (`groupIds` survives `convertToExcalidrawElements`.)

## Coordinates & layout conventions

- Infinite canvas, any origin (e.g. near `0,0`); Y **down**.
- Columns left→right (increasing `x`); rows top→down (increasing `y`).
- Gutters between boxes (e.g. 80–90px columns, ~28px stacked) so arrows have room, don't cross unrelated shapes.
- **Don't overlap boxes** if arrows must read cleanly; overlaps and arrows through unrelated boxes are the usual mess.
- Palette: default stroke `#1e1e1e`; muted greys `#495057`/`#868e96`/`#adb5bd`; accents blue `#1971c2`, orange `#e8590c`, violet `#7048e8`, green `#2f9e44`. Color encodes meaning (one hue per edge kind), not decoration.

## Reading an existing scene

Parse JSON, walk `elements`. Compact outline (easier to reason over than raw JSON):

- rectangle → label = text whose `containerId` = rect id, **or** free-floating text inside rect bounds.
- arrow → resolve `startBinding.elementId`/`endBinding.elementId` to shape labels: `Arrow: "A" → "B"`.
- Skip `isDeleted: true`. Cap very large scenes (e.g. first ~200 elements).

Example lines: `Rectangle "Login"`, `Arrow: "Login" → "Session" (label: "auth")`.

## Updating sections of a scene

### 1. Append a block below existing content

Measure and shift — don't guess coordinates:

1. Union box of **existing** elements (`minX/minY`, `maxX = max(x+width)`, `maxY = max(y+height)`).
2. Union box of **incoming** elements.
3. `dy = existing.maxY + gap − incoming.minY` (`gap` ~60px reads well), `dx = 0`.
4. Translate every incoming element by `(dx, dy)` (add to `x`/`y`). Arrow `points` are **relative** to `x`/`y`, so moving `x`/`y` moves the whole arrow — no point rewrite; bindings reference ids, survive untouched.
5. `existing.concat(shiftedIncoming)`.

### 2. Replace a region

1. Identify elements to drop (by id or shared `groupIds`).
2. Remove from `elements` (hard delete), **or** `isDeleted: true` to keep history.
3. **Re-wire dangling arrows:** any arrow whose binding pointed at a removed shape — delete it too, or repoint `elementId` to the replacement and update that shape's `boundElements`. Also drop stale `boundElements` entries on survivors referencing deleted arrows.
4. Insert replacements; bind new arrows per **Binding**.

### 3. Edit an element in place

Mutate fields, then signal for clean editor reconciliation:

- bump `version` (`version + 1`), new integer `versionNonce`, `updated` = now.
- **Text:** update **both** `text` and `originalText`; recompute `width`/`height` (or `autoResize: true`).
- **Move/resize:** `x`/`y`/`width`/`height`; bound arrows follow via bindings — don't edit the arrow.
- **Recolor:** `strokeColor`/`backgroundColor`.

## Gotchas (what actually breaks a scene)

`convertToExcalidrawElements` handles the first four automatically (reciprocal binding, relative points, text sizing, z-order). These bite mainly **hand-authoring**:

- **One-way binding** → detaches on drag. Arrow `*Binding` **and** shapes' `boundElements`, always.
- **Absolute arrow points** → wrong place. Points relative; first `[0,0]`.
- **Missing text `width`/`height`** → mis-sized until reload. Approximate, or `autoResize: true`.
- **Partial `index`** → corrupted z-order. Omit entirely when hand-authoring.
- **Overlapping boxes / arrows through unrelated shapes** → unreadable. Gutters, orthogonal routing.
- **Soft-delete leftovers** → `isDeleted: true` shapes still leave `boundElements` entries pointing at them; clean up if you want bound arrows gone.
- **`text`/`originalText` drift** → keep equal unless intentionally different.

## Reference & worked example

- `references/element-reference.md` — exhaustive per-field tables, enumerations (fontFamily, arrowhead, roundness, appState keys), binding/grouping semantics.
- `references/minimal-scene.excalidraw` — complete, loadable two-box-and-arrow scene to copy and adapt.
- `scripts/` — `excalidraw-lib.mjs` (the `Diagram` builder + `writeScene`), `lint-scene.mjs` (geometry linter, no setup), `smoke.mjs` (toolchain check), `setup.sh` (one-time install + bundle for the builder). See `scripts/README.md`.
- Rendering/Mermaid: **The official CLI** above. `examples/architecture.example.mjs` — runnable end-to-end diagram built with the builder.

## Source of truth

The format above is the **minimal subset real Excalidraw loads**, validated against Excalidraw `0.18.1` scenes. The editor may add/carry extra fields (`index`, custom per-element data) on round-trips; documented fields suffice to author files the editor opens cleanly. Field not covered? Draw it once in the editor, save, inspect JSON — a round-tripped file is ground truth.
