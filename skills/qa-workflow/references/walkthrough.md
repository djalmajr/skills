# Walk a journey

Read the flow and its declared preconditions. When the flow names a persona, resolve it from the project's `personas/`, then the installed skill's `personas/`; if neither defines it, use a novice in a hurry and name the fallback in the report. When the flow names none, walk it from its `goal`, `start` and `result`, and write `Persona: none` in the report. The steps below are for a screen; [a journey without one](#a-journey-without-a-screen) follows the same order. Make the specified test account, data, and entry point available before evaluating the UI. Record an unmet precondition as an environment issue.

1. Open a dedicated tab at the flow's entry point. Use the test session and data intended for the flow. Describe each step briefly in the persona's voice.
2. Look at the rendered screen, capture evidence and reach each subsequent screen using visible controls. If a user cannot reach a required screen, record the blocker and where the journey stopped. After two or three failed attempts on the same control, stop and record what happened.
3. When the flow cites a design reference, enumerate its sections from top to bottom. Record each as present, missing, extra or different and cite the screen or section for any finding.
4. Match at least one value on a confirmation, detail or list to a value entered earlier or known in the fixture. After a save, check the resulting record when reopened. Record unclear feedback, misleading placeholders and stale results.
5. Apply the rubric below. Attach screenshots or traces that show the finding. Complete one report per flow. When repeating a run on the same date, add a run suffix to preserve both reports.

## A journey without a screen

Use the terminal of the session, or the client the project documents. Work in a disposable folder, account or environment.

1. Start from what a newcomer has: the help, the README, the API reference. Use only what it documents. An option you know only from the source is a discoverability finding.
2. Run each step exactly as written. Keep the input, the exit code or status, and the output. That text is the evidence, in place of the screenshot; remove tokens and personal data from it.
3. Check the result from the outside, not only the answer: list again, read the file, query the record, look at the queue.
4. After the expected path, try the refusals the flow declares: a missing argument, no permission, the same request twice. The message must say what to do next, and the state must not change.

The rubric reads the same way:

| Dimension | On a command | On an API or a message |
|---|---|---|
| Discoverability | is it in `--help`, with an example? | is it in the reference, with its errors? |
| Clarity | names of options and arguments | names of fields, one meaning for each status |
| Feedback | output on success; progress on a long run | body and status that say what happened |
| Friction | arguments it could infer | calls needed to reach the goal |
| Error/Dead-end | exit code other than 0, and the way out | an error with a code and a cause, never a bare 500 |
| Fidelity | matches its documented contract | matches its schema |
| Data authenticity | prints the data given | returns what was stored |

One line of each in `## Walkthrough`:

- Command: "`notes add` without a text → exit 2, prints the usage, and `notes list` is unchanged."
- API: "`DELETE /notes/1` as a reader → 403 `{"error":"only an administrator removes a note"}`, and `GET /notes` still has it."

In the report, `Entry` is the command or the address, and `## Key screens` becomes `## Key outputs`.

## Usability rubric (assess every step)

| Dimension | The persona's question |
|---|---|
| **Discoverability** | Did I find the path without guessing? Was the action/entry visible? |
| **Clarity** | Were labels, titles and instructions clear? Did I know what to fill in? |
| **Feedback** | Did the system confirm/respond to each action (success, error, loading)? |
| **Friction** | Too many steps/fields? Redundant requests? Info I didn't have? |
| **Error/Dead-end** | Did it break, error out, or leave me with no next step? |
| **Fidelity** | Does the coded screen match its planned design (`design_ref`)? Brand/header, layout, components, copy, colors/tokens. |
| **Data authenticity** | Does the screen show MY real data — the values I entered and the genuine results of my actions — or placeholder/sample/lorem/hardcoded data? Mock content shown to a real user is a finding even on a faithful-looking screen. |

Each finding gets a **severity**: `blocker` (prevents completion) · `high` (completes with heavy friction) · `medium` (annoying) · `low` (polish).

## Output (reviewed report)

Write to `<catalogRoot>/usability/<flow-id>--<YYYY-MM-DD>.md` (get the date from the environment; ask/derive — don't invent):

```markdown
# Usability — <flow name> (<flow-id>)
- **Persona:** <persona, or none> · **Date:** <YYYY-MM-DD> · **Entry:** <flow url>
- **Verdict:** ✅ completable | ⚠️ completable with friction | ❌ blocked at "<step>"

## Walkthrough
<one line per step: what the persona did and saw>

## Findings (prioritized)
| # | Severity | Step | What happened | Suggested fix |
|---|---|---|---|---|
| 1 | blocker | ... | ... | ... |

## Key screens
<reference to the saved screenshots>
```

Include the flow ID, persona or `none`, run identifier when available, and last completed step. For each observation, say what you saw, how you checked it, and what the team should do. A missing shortcut can be correct for one role. A control that appears disabled while loading should be checked again once data arrives.

Commit the reviewed report when it records a finding, decision, material limitation or reproducible acceptance evidence. Keep routine results with the run according to the project's retention policy. Link only to selected, redacted evidence that the intended audience can access. Keep cookies, credentials, authentication state, token-bearing URLs and unreviewed captures out of reports and shared artifacts.

Return at the end: verdict + number of findings per severity + the report path.
