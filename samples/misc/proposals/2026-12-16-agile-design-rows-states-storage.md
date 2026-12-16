---
status: applied
reviewed: 2026-12-16
resolution: "agile-design organizes the canvas as one row per flow under a title band (initial → loading → content → no results → variants and errors), checks five states for every listing and asynchronous action, records assumed behavior as open questions, adds screen conventions and OpenPencil layout mechanics, and makes versioning optional through the `design` section of `skills.config.json` (`root`, `storage`: `repository` or `tracker`)."
---

# agile-design: rows per flow, required states, optional versioning

## Observed problem

In a real project, a design-tool prototype for an access-control proposal went through several review rounds with the product owner. The skill's guidance fell short in the same places each round:

- **Canvas order.** "Screens in rows of at most three, states beside them" left the page hard to read once loading, empty and error states were added. The owner asked for one row per flow, the end user's view in its own row, and every row starting from the empty state, then loading, then content. Title bands above each row made the page readable in a review meeting.
- **Missing states.** The first version drew only the content of each listing and action. The owner had to ask for loading, empty and error states, and then for a progress-only state while a batch job ran (the first attempt showed a partial listing under the progress bar, which suggested results that would still change).
- **Invented behavior.** Drawing those states forced choices nobody had made: whether leaving the screen stops a running job, what cancel keeps, whether a failure keeps partial results. They went into the drawing silently.
- **Recurring layout corrections.** Actions that moved between states, hidden row actions, titles repeating what the box said, a support tool repeated on every screen, a red cancel button, a side panel closed by a top button, a preview of the user's message in colors the user does not see.
- **Versioning.** The skill required `designs/<initiative>/` versioned in the repository. The team decided the tracker item was the single place for the proposal: the prototype was attached there and the folder removed from the repository, kept only as a git-ignored working copy.
- **Tool mechanics.** Re-laying out the page in OpenPencil hit z-order traps (overlays falling under content after grouping), connectors with free endpoints left behind when frames moved, and full-page exports over the response limit.

## Change

- `SKILL.md`: design root resolved from `skills.config.json` `design` (`root`, `storage`), then project instructions, then an existing layout, otherwise a structured question; one row per flow under a title band; the five-state check and progress-only state for long jobs; assumed behavior recorded as open questions; a *Screen conventions* section; matching validation items; a *Publishing* section (iterate locally, publish to the tracker only after the round is final and approved).
- `templates/skills.config.json`: starter for the `design` section.
- `templates/prototype-index.md` and `templates/screen-note.md`: storage line, flow rows, *Assumed behavior to confirm*.
- `references/tools.md`: title band row in the concept table; OpenPencil *Moving and layering*, *Layout*, bound elbowed connectors, quick accessibility lint, export limits.
- Readers of the design index (`agile-epic`, `agile-story`, `agile-tdd`), `docs/conventions.md`, the getting-started guide and `docs/skills/agile-design.md` point at `<design-root>` and the tracker item.

## Validation

`npm test` (262 tests, 24 skills valid). The guidance was checked against the real prototype it came from: 25 frames in five rows with title bands, each with its paired note, lint clean on `color-contrast` and `min-text-size`.
