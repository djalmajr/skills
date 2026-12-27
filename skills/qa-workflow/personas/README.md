# Bundled personas (qa-workflow)

Common, project-agnostic personas shipped with the `qa-workflow` skill. A flow's `persona:` field can reference any of these by `id`. Projects may also define their own under `<catalogRoot>/personas/`, which take precedence over these.

**Copy the ones you use into the project**, at `<catalogRoot>/personas/<id>.md`, and commit them. Without a copy a walkthrough still works on a machine that has this skill, but the [coverage command](../references/coverage.md#journeys-and-personas) and the CI do not read the skill: a journey that names a persona the project does not have is an error there. The copy also fixes the text a journey was explored with, so an update of the skill does not expire anything. Edit the copy freely; add `role` when the coverage configuration declares roles.

A persona is optional. A journey of a command line program, an API or a service needs one only when who acts changes the result: an operator and a reader with different permissions, or a newcomer who has only the help text.

| id | Persona | Primary lens |
|---|---|---|
| `novice` | Novice user (low digital literacy) | Discoverability — does the system explain itself? |
| `rushed` | Rushed user (in a hurry) | Friction — shortest path, step count |
| `skeptical` | Skeptical user (privacy-conscious) | Trust — why this data, is it safe/reversible |
| `mobile` | Mobile user (small screen, touch) | Responsiveness & touch ergonomics |
| `accessibility` | Assistive-tech user (keyboard / screen reader) | Accessibility (keyboard, focus, names, contrast) |
| `power-user` | Power user (expert, efficiency) | Efficiency — shortcuts, density, bulk actions |

Each file follows the same shape: `Profile`, `How this persona judges (lenses)`, and `Typical phrases` (used for first-person narration during the walkthrough). To add a new common persona, copy one of these and keep it generic (no project/stack specifics).
