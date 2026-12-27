---
name: agile-proto
description: Create static, browser-based UI prototypes with a zero-build stack built from z-proto, HTM UI, Tailwind CSS v4, Preact/htm, and preact-iso. Use when asked for an HTML prototype, clickable browser mockup, interaction demo, or stakeholder flow that runs without a backend or build pipeline. Component, theme, and API implementation lives in the complementary htm-ui skill. For prototypes in a design tool (Paper, Figma, Pen.dev, Penpot, OpenPencil), use agile-design.
---

# Static browser prototyping

Standalone, zero-build prototypes validating flows/interactions before production. "Static" = delivery only: directly servable HTML/CSS/JS, no backend/build required; client-side interaction allowed. No build tool, package install, JSX, or TypeScript required.

## Complementary skill: htm-ui

`/agile-proto` = **process** (where to write, scenes, z-proto, Figma capture, chaining). Components, tokens, importmap, API, **UI examples** = **`htm-ui`** (`https://github.com/djalmajr/htm-ui`); not bundled or catalogued here — never duplicate official examples in this package.

Before implementing scenes:

1. Look for `htm-ui/SKILL.md` in the harness skill roots (`.agents/skills/`, `.claude/skills/`, `.opencode/skills/`, and their `~/` equivalents).
2. If present, read and follow it for component choice, theme, API validation.
3. If absent, say the complement is missing — do not pretend this skill replaces `htm-ui`. Ask before installing, since it changes the agent's skills (`--agent` flags: reuse those used to install this package when the machine has several agents):

```bash
bunx skills add djalmajr/htm-ui --skill htm-ui
```

4. If not installed, do not block this session: use live docs `https://djalmajr.github.io/htm-ui/` and CDN modules. Official examples: [`apps/docs`](https://github.com/djalmajr/htm-ui/tree/main/apps/docs), [`apps/todo`](https://github.com/djalmajr/htm-ui/tree/main/apps/todo). Never copy the component catalog into the prototype.

## Language

Write every artifact and reply in the user's language, with correct grammar and any required diacritics or script-specific characters. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. This skill and its templates are in English: translate headers and content. Code, identifiers, commands, file paths and tool names stay as they are. Product UI copy, sample data, text quoted from the product and the locale of a recorded app follow the product's locale.

## Project root

Resolve paths from the prototype's repository, not the skills repository; from a sibling repo, prepend the explicit project root. Ask only if genuinely ambiguous.

- Initiative prototypes: `<planning-root>/<initiative>/proto/`, beside intake, roadmap, business rules, future epic artifacts. Use `{app}/client-proto/` only if the project already follows that convention.
- Resolve `<planning-root>` in order: (1) project instructions (`AGENTS.md`/`CLAUDE.md`) naming a location; (2) existing `planning/` at project root (versioned), or only `.agents/plans/` existing (local, git-ignored — suggest adding `/.agents/` to `.gitignore` if missing); (3) otherwise ask, as a structured prompt, whether planning will be versioned (see *Planning root* in `## Prompting`). After an answer, suggest recording it in project instructions; never write that file without user approval.
- A project-named location (e.g. established `{app}/client-proto/`) wins over the above.

## Prompting

Use the harness's structured-question tool for choices that materially branch the result:

| Decision | Suggested choices |
|---|---|
| Planning root | Versioned (`planning/`) · Local (`.agents/plans/`, not versioned) (recommended) |
| Fidelity | Sketch · Wireframe · Hi-fi |
| Figma handoff | No · Yes |
| Existing prototype | Extend existing · Start fresh |
| `htm-ui` skill missing | Install now · Continue with CDN/docs only |

If the user requested uninterrupted execution, or the skill runs as a delegated agent with nobody to ask: record unresolved choices, proceed with the safest reversible assumption. For *Planning root*, use recommended Local (`.agents/plans/`, not versioned) unasked; record under *Open questions*.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/agile-proto/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.

## Stack

- **z-proto**: device presets, zoom, framing, capture controls.
- **HTM UI**: components — verified public origin, never a catalog copied into the prototype.
- **Tailwind CSS v4 browser mode**: canonical HTM UI semantic-token mapping (see `htm-ui` skill / `THEMING.md`).
- **Preact + htm + preact-iso**: rendering, state, scene routing.
- **Iconify**: via HTM UI's `Icon` — `<${Icon} icon="lucide:..." />`; never add `lucide-react`.

Consumer importmap: `https://cdn.jsdelivr.net/gh/djalmajr/htm-ui@<commit>/packages/ui/`

Bootstrap pins HTM UI and z-proto to the commit current at prototype creation (`HTM_UI_REF`, `Z_PROTO_REF`). Never pin a branch name — a later push would change the code it runs. Do not point at `esm.sh/htm-ui` until an npm release is verified. Do not copy HTM UI source modules into `components/ui/`.

## What comes from HTM UI (live)

Never freeze UI copies in this skill. At boot, pull from HTM UI:

| Piece | Source |
|---|---|
| Components | importmap `htm-ui/<module>.js` (CDN) |
| Tokens | `packages/ui/theme.css`, `ui.css` (CDN) |
| Tailwind `@theme` mapping | HTM UI `THEMING.md`, injected by `templates/scripts/bootstrap.sh` |
| Product shell / scenes | compose with HTM UI primitives via the `htm-ui` skill |

Never import `AppShell` from HTM UI `apps/docs` — documentation chrome (HTM UI branding, GitHub stars), not a product starter.

## Structure

This skill's template is only the **proto glue** (z-proto, routes, Figma); UI/theme come from HTM UI.

```text
<planning-root>/<initiative>/proto/
├── index.html
├── index.css
├── index.js
└── routes/
    └── home.js
```

One scene/file in `routes/`, registered in `SCENES`. Shell (sidebar/topbar): compose with `htm-ui/sidebar.js` etc., never copy a catalog.

## Bootstrap

```bash
SKILL_DIR="<folder containing this SKILL.md>"
bash "$SKILL_DIR/templates/scripts/bootstrap.sh" <planning-root>/<initiative>/proto
cd <planning-root>/<initiative>/proto
bunx serve -s .
# application convention instead: bash "$SKILL_DIR/templates/scripts/bootstrap.sh" my-app/client-proto && cd my-app/client-proto && bunx serve -s .
```

Script: copies glue, pins HTM UI/z-proto to current commits, injects `@theme` from HTM UI `THEMING.md` at that commit. SPA mode: direct preact-iso route reloads resolve to `index.html`.

## Scene implementation

Follow the `htm-ui` skill (or docs/CDN if uninstalled):

1. Inspect existing prototype and project rules.
2. Check live documentation and actual module exports.
3. Prefer existing components/variants over custom markup.
4. Import per file:

```js
import { Button } from "htm-ui/button.js";
import { Card, CardContent, CardHeader, CardTitle } from "htm-ui/card.js";
```

5. Component opening/closing expressions each on own line (multi-line templates).
6. Promised interactions observable, reversible where appropriate.

Docs: `https://djalmajr.github.io/htm-ui/components/<slug>`. Runtime: `https://cdn.jsdelivr.net/gh/djalmajr/htm-ui@<commit>/packages/ui/<module>.js` (commit pinned in the importmap). Never infer the API from React shadcn.

## Implementation handoff

Self-describing evidence: stable scene IDs/routes identify flows; `htm-ui/<module>.js` imports identify primitives. No second mandatory catalog duplicating imports. Missing mappings = warnings, never blockers.

## Scene pattern

Own file per scene, registered in `SCENES` with stable `id` and `path`. Skeleton renders the scene directly; compose a shell with HTM UI primitives when needed.

```js
import { html } from "htm/preact";
import { useState } from "preact/hooks";
import { Button } from "htm-ui/button.js";

export function InvitePage() {
  const [sent, setSent] = useState(false);
  return html`
    <main class="flex h-full w-full flex-1 flex-col gap-4 overflow-y-auto p-6">
      <${Button} onClick=${() => setSent(true)}>
        Send invitation
      <//>
      <p aria-live="polite" class="text-sm text-muted-foreground">
        ${sent ? "Invitation sent." : "No invitation sent yet."}
      </p>
    </main>
  `;
}
```

Keep `?route=<scene-id>`. Figma capture uses URL hash: route bridge preserves `#figmacapture`, scene selected from query string.

## Product fidelity

- Pre-fill forms; realistic inline mock data, local to the scene; no backend.
- No internal architecture/testing notes/providers/business-rule explanations in visible UI unless shipped product shows them.
- Record discovered domain rules in `<planning-root>/<initiative>/business/*.md` with stable IDs.
- Basic and variant examples meaningfully different in data, configuration, behavior.
- Semantic tokens/variants, not raw colors/palette classes on product surfaces.
- Preserve standard input/select/button heights.
- `ScrollArea` for bounded scroll; no competing document scroll. Single explicit scroll owner per scene.
- Overlay collision handling tested; dropdown/popover not clipped by frame.

## Interaction validation

Page by page — never wait for reviewers to find inert examples. Per interactive scene (validation = part of done):

- click all primary/secondary actions; edit inputs/selects → observable state;
- keyboard: focus, Enter/Space, Escape, Tab order; outside-click dismissal (menus/overlays);
- narrow/wide presets; overflow + internal scrolling;
- no console errors/failed modules; UI copy = implemented behavior.

Static screenshots are insufficient for buttons, forms, toggles, menus, sortable lists, segmented inputs, overlays.

## Figma export

Validate HTML first, then capture running surface — never hand-redraw an approximation as primary deliverable.

1. `index.html` loads `https://mcp.figma.com/mcp/html-to-design/capture.js`.
2. Serve on localhost or HTTPS.
3. Open each scene with `?route=<scene-id>#figmacapture=<captureId>&figmaselector=%23app`.
4. Reuse the same capture ID while polling; never generate a replacement while pending.
5. Place captures on a dedicated source-captures page; name by route; arrange for review.
6. Label any earlier hand-built approximation outdated.

Manual Figma desktop paste: set `figma-key` on `<z-proto>`, use capture action. Personal credential: user pastes into local capture copy; never commit/print it; remove after.

## Checklist

- [ ] `htm-ui` skill located, or user warned + CDN/docs fallback used
- [ ] Bootstrap ran (`templates/scripts/bootstrap.sh`) at correct root (`<planning-root>/<initiative>/proto/`)
- [ ] Importmap points to verified public origin or explicit local source
- [ ] `theme.css` + `ui.css` linked from HTM UI CDN
- [ ] `@theme` injected from `THEMING.md` (`htm-ui-theme` markers)
- [ ] No `~/components/ui/` imports or copied primitives
- [ ] Components imported per file from `htm-ui/`
- [ ] Every multi-line component on its own line
- [ ] Scenes/variants differ meaningfully
- [ ] Buttons, forms, toggles, menus, overlays exercised
- [ ] Dropdown/popover positioning avoids clipping
- [ ] Standard control heights consistent
- [ ] Scroll ownership works at every device preset
- [ ] `?route=<scene-id>` works for capture
- [ ] Figma captures (when requested) from the running prototype

## Chaining

After validation:

- UI-heavy → `/agile-epic` (`/agile-story` if localized); scene IDs under **Prototype refs**.
- Optional: `/qa-workflow new`/`discover` (proto routes = first catalog), then `/qa-workflow run <id>` to walk the served prototype or running product as its persona.
- No production jump from unvalidated prototype unless user waives gate.
