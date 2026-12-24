# Destinations: where the product runs

A destination is a place where someone, or another program, uses the product: a page, an API, the app on Windows, the app on Android. The tests of one say little about another: an app tested only in its desktop window was never tested on a phone.

- [What the script does](#what-the-script-does)
- [How to read the answer](#how-to-read-the-answer)
- [Correct what was found](#correct-what-was-found)
- [What it does not see](#what-it-does-not-see)
- [Kinds of test](#kinds-of-test)
- [Update the facts](#update-the-facts)

## What the script does

```bash
node "<installed skill directory>/scripts/destinations.mjs" "<project root>"   # JSON, for /ux-flows plan
node "<installed skill directory>/scripts/doctor.mjs" "<project root>"         # one line per destination
```

It reads the files of the project as text. It runs nothing, calls no model, uses no network and writes nothing. The same files give the same answer.

- It follows no link, and says how many it met.
- It stops at a depth, a number of files and a size, and says what was left out. The limits are at the top of `scripts/destinations/scan.mjs`.
- It skips dependencies, build output, folders of test fixtures, folders whose name starts with a dot, and other Git worktrees of the repository.
- What an app generates for a system (`gen/` of Tauri, `android/` and `ios/` of Capacitor and React Native) belongs to that app and is not a second product.
- A broken JSON file is a warning with its path. Its name still counts as evidence.

## How to read the answer

| `status` | Meaning |
|---|---|
| `covered` | A target of an e2e or Playwright config drives this destination. It does not mean that a test exists, passed or checked something |
| `available, not configured` | A tool drives it and no target does. An installed package without a target is still this |
| `could not tell` | A config exists and its text does not say: the engine comes from another file, the platform is computed, or several pages could be the one it opens. Read the config |
| `no tool known` | None of these tools drives it; `instead` says what to use |
| `not applicable` | The project declared it, with the reason |

`evidence` has the file, and the field when there is one. `isAssumed` is true for a desktop system or a phone that the project does not name: a Tauri app without `bundle.targets`, for example, is taken as an app for the three desktop systems. `interfaces` lists the pages that are the inside of an app: they are not a web destination, unless the project also publishes them and declares `web`.

A driver has `from` (the computer it runs from), `reach`, `screenshots`, `experimental`, `stated`, `source` and `read` (the day the source was read). `"stated": false` means that the documentation does not say that it works: try one screen before planning more.

`tear` says what Tear offers for the languages of the project. It looks for races and wrong properties in the code, not on the screen of a device.

## Correct what was found

In `skills.config.json`:

```json
{
  "version": 1,
  "ux": {
    "destinations": [
      { "destination": "web", "path": "apps/site" },
      { "destination": "tauri-ios", "applies": false, "reason": "not published yet" }
    ]
  }
}
```

- `destination`: a name of the list in `scripts/destinations/matrix.json`. Another name is an error.
- `path`: the folder of that product, when there are several. A folder that does not exist is an error.
- `applies: false`: it does not apply. `reason` is mandatory, and is shown at each `doctor`. It may name a destination that was not detected, to record that it was considered.
- Without `applies: false`, the entry adds a destination that was not detected.

## What it does not see

It looks for known files and fields. A page that a server renders without a known framework, an API in another framework, or a Windows app made with the tools of that system is not found: declare it. Two products in one folder can be told as one. It does not know what is published, only what the files can build.

## Kinds of test

What to weigh for each cell of the table of `/ux-flows plan`:

| Kind | Fits when | Does not fit when |
|---|---|---|
| Journeys and walkthrough | Always: each destination has someone who uses it | Only when another destination has the same journey on the same surface; say which one |
| e2e | A driver exists, or the `request` fixture for an API | No tool is known: use what `instead` says |
| Exploration | There is a screen and a driver for it | Without a screen: the [exploration in the terminal](e2e-exploration.md#journeys-without-a-screen) |
| Permission refusals | The product asks the system for something (camera, files, notifications, network), or has roles | Nothing is asked and there is one role |
| Visual comparison | The driver has `screenshots: "yes"` | `"no"`, or no screen. With `"not stated"`, try one image first |
| Races with Tear | State that two actions can change at once: a server, a queue, an optimistic screen, a sync | There is no shared state and no late answer |
| Property tests with Tear | A parser, a format, a merge, a calculation, in a language of `tear` | The language has no Tear library: use the one of the language |
| Coverage | Always: see [measured coverage](coverage.md) | What cannot be measured goes in `notMeasured`, with the reason |

Order by risk: what loses data or money, or opens access, comes first; then the destinations with most users and no target; then what changed most. A destination that nothing opens comes before a second kind of test on one that is already covered.

Say from which computer each line runs. A plan that needs a Mac, a phone or a Windows computer that nobody has is `missing`, not `do`.

## Update the facts

The facts are only in `scripts/destinations/matrix.json`, one row each, with `source` and `read`. This page explains them and repeats none. When a source changes, open it again, change the row and its day, and keep the rule: what the source does not state is written as "not stated", never as supported.
