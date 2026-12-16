# Prototype sources for front-end TDD

Read from `SKILL.md` step 1 when a front-end change may have prototype evidence.

## Agile-Proto source

Discover browser prototypes in established locations (`<planning-root>/*/proto/`, `{app}/client-proto/`). Read stable scene IDs/routes; inspect actual `htm-ui/<module>.js` imports — direct component evidence:

- `htm-ui/button.js` → maintained HTM UI Button module
- prototype-specific compositions are compositions, not a copied primitive catalog
- custom markup without a maintained import = unresolved-mapping warning, not a stop

Use observable behavior/route flow as interaction evidence. Confirm production equivalents from the target app's installed component system and repo conventions; don't mechanically copy prototype-only markup.

## Agile-Design source

Read `<design-root>/<initiative>/README.md` (design root from `design.root` in `skills.config.json`, default `designs/`; with `design.storage` `tracker`, the description of the tracker item the index's **Tracker item** line and the epic's **Prototype refs** name; the local working copy counts only while nothing is published) (prototype index) first, then `<planning-root>/<initiative>/design/README.md` if kept there, plus the paired notes it summarizes. Screen/state IDs, triggers, destinations, visible rules = behavior evidence. The design file is visual reference only: no design-to-code component mapping — component choice comes from the target app's installed system and `/design-workflow`.

## When both exist

Combined source map for the target story/screen:

1. Match by stable story/requirement IDs and screen/scene purpose
2. Agile-Design notes: states, transitions, visible rules
3. Agile-Proto imports/interactions: browser behavior, HTM UI identities
4. Prefer an already-installed production component when either source maps to it
5. Sources disagree: warn; choose the source closest to target acceptance criteria and current product code. Ask the user only when disagreement changes user-visible behavior or scope materially

Never refuse implementation over an absent/incomplete/stale/multi-format prototype: use every signal, state confidence where useful, proceed with the best-supported component choice.
