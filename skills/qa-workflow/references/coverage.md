# Measured coverage

A code coverage command says which lines ran. This one says how much of what a project offers was really exercised, by journey: by its automated tests, by its explorations, by only one of them, and by none. It fits a web application, an HTTP API, a command line program, a library, a service, a desktop or a mobile application. It calls no model, and the same data always gives the same text.

- [Adopt it](#adopt-it)
- [Commands and exit codes](#commands-and-exit-codes)
- [Configuration, field by field](#configuration-field-by-field)
- [Journeys and personas](#journeys-and-personas)
- [Criteria and their tests](#criteria-and-their-tests)
- [What a run leaves](#what-a-run-leaves)
- [Records in Git](#records-in-git)
- [Recipes](#recipes)
- [Pieces: shards, systems, short processes](#pieces-shards-systems-short-processes)
- [What each number means](#what-each-number-means)
- [What it does not prove](#what-it-does-not-prove)

## Adopt it

The scripts need Git and Node 22 or later, and no package. Copy them into the project and commit them: its CI has no access to this skill.

```bash
mkdir -p tools
cp -R "<installed skill directory>/scripts/coverage" tools/coverage
cp "<installed skill directory>/templates/coverage/report-surface.mjs" tools/coverage/   # and the collectors you need
```

1. Write `coverage.config.json` at the root of the project. Start from the example closest to it: [a command line program](../templates/coverage/examples/cli/coverage.config.json) or [a page with an API](../templates/coverage/examples/web/coverage.config.json). Both are whole projects that run once the scripts are in their `tools/coverage`.
2. Run `node tools/coverage/coverage.mjs run`, then `node tools/coverage/coverage.mjs report --missing`.
3. Declare in `notMeasured`, with the reason, what cannot be measured.
4. Commit the configuration and the folder of the records. The runs (`.coverage-runs/`) stay out of Git: the first run writes a `.gitignore` there.

To update, copy the content of the folder over the old one (without the `/.`, `cp` would put a second folder inside it), then compare with `git status` and `git diff`:

```bash
cp -R "<installed skill directory>/scripts/coverage/." tools/coverage/
```

## Commands and exit codes

```bash
node tools/coverage/coverage.mjs run                                   # every source that has a command
node tools/coverage/coverage.mjs run --only unit -- test/one.test.js   # one source, with more arguments
node tools/coverage/coverage.mjs run --only unit --from ./artifacts    # data already collected; runs no command
node tools/coverage/coverage.mjs run --only explore --journey add-note --persona editor -- <command of the exploration>
node tools/coverage/coverage.mjs record --journey add-note --persona editor
node tools/coverage/coverage.mjs record --source release               # a suite that runs on one machine only
node tools/coverage/coverage.mjs report [--journey <id>] [--persona <id>] [--missing] [--json]
node tools/coverage/coverage.mjs criteria [--journey <id>] [--missing] [--json]   # compares names; measures nothing
```

Every command takes `--config <file>` and `--json`. With `--json`, the output of the measured commands goes to the standard error.

| Exit | `run` | `report` | `record` | `criteria` |
|---|---|---|---|---|
| 0 | every source collected all it declares; an absent optional source is a `SKIP` line | everything is measured | written | the map is right; it may have gaps, and journeys without criteria |
| 1 | a source failed, collected nothing, or left data that cannot be read; a `FAIL` line names it | the configuration, a list, a run or a record cannot be read; the rest is still reported | refused, with the reason | the map, a journey or the configuration is wrong; a `FAIL` line for each problem |
| 2 | wrong usage | wrong usage | wrong usage | wrong usage |
| 3 | | something is not measured at the present content of the files, or a run left a warning; the report says what | | |

`run` goes on when a source fails. The exit code of its command is in the message and in `run.json`. A low percentage, or a journey never explored, does not change the exit code of `report`: the project decides its own gate over `--json`.

## Configuration, field by field

An unknown field is an error, and each wrong field has its own message. Patterns take `*`, `?`, `**` and `{a,b}`. A path never leaves its folder.

| Field | Meaning |
|---|---|
| `version` | `1` |
| `data` | folder of the runs, `.coverage-runs` by default |
| `records` | folder of the records in Git, `coverage-records` by default |
| `roots.<name>.path` | a folder of code inside a Git repository. It may be another repository beside this one (`../core`); the report shows the commit of each. Default: one root, `app`, at `.` |
| `platforms` | code with counters: see below |
| `surfaces` | what the project offers: see below |
| `sources` | who measures: see below |
| `notMeasured` | a list of `{ "platform", "files", "reason" }` or `{ "surface", "ids", "reason" }`. Without `files` or `ids`, all of it |
| `journeys.path` | folder of the journeys |
| `journeys.personas` | optional: folder of the personas |
| `journeys.roles` | optional: the roles a persona may have |
| `journeys.credentials` | optional: `variable`, the environment variable that names the credentials an exploration may use, and `names`, the ones that exist, such as `["admin"]`. Names only, never a value |
| `criteria.map` | optional, as all of `criteria`: folder of the [map of the criteria](#criteria-and-their-tests). It needs `journeys` |
| `criteria.layers` | the layers a row may name: a kebab-case name with a text, or with `{ "title", "alone" }` |
| `criteria.tests` | optional: a list of `{ "files", "pattern" }`, readers for tests in other files |

**`platforms.<name>`**

| Field | Meaning |
|---|---|
| `title` | name in the report |
| `format` | `istanbul`, `lcov`, `go` or `jacoco`. `none` is for code that has no reader: it needs an entry in `notMeasured` |
| `root` | one of `roots`; the first one by default |
| `files`, `ignore` | patterns of the product files, relative to the root. A file no source loaded is still listed, as not measured |
| `paths` | turns the start of a path in the data into a folder of the root: `{ "example.com/app/": "" }` for a Go module, `{ "": ["src/main/java/", "src/main/kotlin/"] }` for JaCoCo, `{ "/ci/checkout/": "" }` for data of a CI job |

A platform has one format, so its sources count the same things. A path is read from the folder the command ran in, then from the root.

**`surfaces.<kind>`**: a kind is a screen, a command, an API operation, a message, a file, a deployment, or another thing the project offers.

| Field | Meaning |
|---|---|
| `title` | name in the report |
| `list` | what exists. Exactly one of: `items`, a list; `command`, a program that prints the list as JSON (with `root` and `cwd`); `files` with `pattern`, a regular expression over the source with the group `(?<id>...)` |
| an item | an id, or `{ "id", "outcomes", "files", "roles" }`: the outcomes it can have, the files that decide what it does, and the roles that may use it |
| `outcomes` | how a use can end: a list (`["0", "2"]` for exit codes) or a map to regular expressions (`{ "ok": "2\\d\\d", "refused": "4\\d\\d" }`) |
| `match` | `path` lets `/users/{id}` and `/users/:id` take `/users/7`; `exact` is the default |
| `files` | the files of every item that names none; `<root>:<pattern>` for another root |
| `report` | how a run says what it used: `files`, a pattern inside the folder of the run, and `pattern`, a regular expression for each line with `(?<id>...)` and `(?<outcome>...)`; `skip` names lines to ignore. Without it, the lines of `surface-*.jsonl` |

Name the `files` of each item. They decide when a use expires. Without them, any change of the product, in any root, expires it.

**`sources.<name>`**

| Field | Meaning |
|---|---|
| `command` | the program and its arguments, as a list. No shell reads it, so `&&`, `*` and `$X` are plain text |
| `manual` | instead of `command`: how a person or an agent does it. `run --only <name> -- <command>` measures it |
| `root`, `cwd`, `env` | where it runs, and more variables. `{dir}` is the folder of the run, `{root}` and `{root:<name>}` are folders of code; they also work in `command` |
| `inputs` | `{ "platform", "files" }`: which files of the run have counters. A `go` platform also takes `"format": "gocoverdir"`, and `files` then names folders |
| `surfaces` | the kinds it reports |
| `optional` | when it is absent, that is said and nothing fails. A source that is present and collects nothing always fails |
| `requires` | files that must exist in `cwd`; without them the source is absent |
| `machine` | text: the only place where it runs |
| `built` | `false` when it runs the source itself; or, for each platform, the patterns of its built files: `{ "page": ["dist/**/*.js"] }`. See below |

**The build that ran.** The hashes are of the source on disk. When a source runs a built program, build it in its `command`: a build of before would measure another content under the present hashes. With `built`, the newest built file of each pattern is compared with the newest source file of that platform, after the command. When it is older or absent, the run fails and nothing measured over that platform counts. A source and a build that were accepted together are remembered by content, in the folder of the runs. They are accepted again whatever their times, for example after a change of branch and back. When the source is the same and the build is another, only the command may have made it: a built file changed by hand is refused.

The first time, only the times speak, and two cases go wrong. A build made from other source and written later is not noticed, nor is a copy that keeps no times. And a builder that finds the same output for a changed source may write nothing, so a right build looks old: remove the output before the build, or write one more file after it. That file has to match the same pattern as the output, because each pattern is compared alone, and a shell has to run the line: `"command": ["sh", "-c", "npm run build && date > dist/built.txt && npm test"]` with `"built": { "page": ["dist/**"] }`. Without `built`, and always with `--from`, the report says that it cannot know.

## Journeys and personas

A journey is a Markdown file with a header. The flows of this skill already are journeys: add `files`, `surfaces`, or both.

```markdown
---
id: add-note
name: Keep a note
goal: keep a note and see it again
start: no note was kept
result: the list shows the note
files: [src/store.js, "core:lib/**"]
surfaces:
  - command:add
  - command:list
---
```

- `files` are patterns of the first root, or of `<root>:<pattern>`. `surfaces` are `<kind>:<id>`, and bring the files of that item.
- A persona is optional. A journey without one says `goal`, `start` and `result`. A journey with one uses `persona`, and `personas` for the others.
- Each journey and persona pair counts apart: exploring as an administrator does not cover the reader.
- A persona is a file with `id` in the folder `journeys.personas`. Copy the bundled ones you use into the project. When the configuration has `roles`, each persona has a `role`, the total of a persona has only the items its role may use, and a role without a persona is a gap in the report.
- `no_surfaces: [screen]` says that a journey uses none of that kind. Without it, an exploration that records none fails. It is refused for a journey that uses one, or already recorded one.
- `credentials: [admin]` names the credentials the exploration of this journey may use, from `journeys.credentials`. `run --journey` sets the variable from the header, over the shell and over `env` of the source; for a journey without the field it is empty, which means none. A run without a journey is not touched. A single name outside a list is refused. Without `journeys.credentials`, the program does not read this field.

## Criteria and their tests

The measured numbers say what ran. The criteria say what is meant to be checked, and which test does it. A project may use both, or only this one.

A journey lists its criteria in its body, one per line. The number is unique in the file:

```markdown
## Criteria

- **C1** An empty name is refused with a message.
- **C2** Two notes are listed in the order they were added.
```

The map is any Markdown file below the folder `criteria.map`. Under a heading `## <journey id>`, a table has six columns in this order. Their titles are not read, so write them in your language:

```markdown
## add-note

| Criterion | State | Layer | File | Test | Note |
| --- | --- | --- | --- | --- | --- |
| C1 | test | unit | `test/notes.test.mjs` | `add without a text is refused` |  |
| C2 | gap | unit |  |  | Add two notes and read their order. |
```

- `test` names a file and one test in it. `gap` says in the note what is missing. A criterion may have several rows: with only `test` it is tested, with both it is partly tested, with only gaps it is without a test. A row that is wrong does not count as a test.
- The file is a path of the first root, or `<root>:<path>`, and a file that Git sees. File and test are code spans. Use two backticks around a name that has one, and write a pipe as `\|`.
- A table counts when its `##` heading is a journey, or when one of its rows starts with `C` and a number. Other tables, code fences and comments (`<!-- -->`) are ignored.
- A gap may name a file and a test too, for example a skipped one. Both must exist.
- A name that is more than once in a file is refused, because nothing says which test is meant. This includes two modules of one Rust file that have a test of the same name.
- A line that looks like a criterion, a row or a heading of the map and is not in this form is a problem, and not a silence: bold `C2` without the list mark, or `- C2` beside a criterion.

```json
"criteria": {
  "map": "docs/ux/coverage",
  "layers": {
    "unit": "logic, with the test runner",
    "contract": { "title": "reads the source text and runs nothing", "alone": false }
  },
  "tests": [{ "files": "**/*.py", "pattern": "^\\s*def (?<name>test_\\w+)" }]
}
```

With `"alone": false`, tests of that layer are not enough: the criterion also needs a test of another layer, or a gap. With `criteria`, the fields `platforms`, `surfaces` and `sources` may all be absent. Then only the command `criteria` works, and the `surfaces` in the header of a journey are not compared.

`criteria` prints the counts, for each journey too, and the journeys without criteria. `--missing` prints only the gaps. `--journey` limits what is counted; the problems of the whole map are still said.

The name of a test is what the source has between its quotes, escapes included. These are read without starting a runner:

| Files | Tests |
|---|---|
| JavaScript and TypeScript | `test`, `it` and `propTest`, with `.only`, `.skip`, `.todo`, `.each(...)` and other modifiers. `.skip`, `.todo`, `.fixme`, the options `skip` and `todo`, and a skipped `describe` or `suite` mark a skipped test |
| `*.tear.ts`, `*.tear.tsx`, `*.system.ts` | the `id` of the Tear test |
| `*.rs` | the function below `#[test]` or `#[tokio::test]`, without its module; `#[ignore]` is skipped |
| `*_test.go` | `TestX`, `FuzzX` and `ExampleX`; an example without `// Output:` never runs, so it is skipped |

Everything else needs `criteria.tests`: `files` is a pattern or a list, as in the header of a journey, and `pattern` is a regular expression with the group `(?<name>...)`. An optional group `(?<skip>...)` marks a skipped test when it matched. The flags are `g` and `m`. When `files` or `pattern` takes more than 2 seconds on a file, that is a problem. Your reader wins over the ones above, and it also sees comments. Use it for subtests (`t.test`, `t.Run`), for names a program puts together, and for a page in JSX whose text has `/*` or a single backtick: the reader takes them as code, and the problem says on which line it stopped.

What it does not prove: it compares names. It does not know whether a test checks its criterion, nor whether it passes, nor whether the test decides to skip while it runs. A person confirms the first in the review of the map; the test runner says the others.

## What a run leaves

`run` starts the command with `COVERAGE_DIR`, a new folder. Whatever the tools write there is read when the command ends:

- counters, in the files that `inputs` names;
- uses of a surface, one JSON object for each line of `surface-<anything>.jsonl`: `{"surface": "command", "id": "add", "outcome": "0"}`. [report-surface.mjs](../templates/coverage/report-surface.mjs) writes it from Node; any language can append the same line;
- losses a collector knows of, one for each line of `warning-<anything>.txt`;
- when the exploration began, in `started-<anything>.txt`, one ISO date. Write it when a preparation, such as signing in, uses the same surfaces first: a use then needs `startedAt`, an ISO date too, in its line or as a group of `report.pattern`, and one that started before the mark is left out. The terminal says how many were. With several marks, the latest one counts. Both sides need milliseconds: against a log with whole seconds, a use of the same second as the mark falls on the wrong side. The mark takes out uses only: the code that ran in the preparation still counts in `files`.

The result is one `run.json`, with paths relative to the roots and the Git hash of each file. It has no absolute path of a counted file, so it can move to another machine. Runs add up until you remove their folders; the warning of a failed run stays until then.

`run.json` and the records keep only names the project already has in Git: files, items of the lists, outcomes. Arguments and environment values are not kept. An id that is not in its list, a path that is not a file of the project, or a line that cannot be read is counted there without its text; the terminal of the run shows the text. Two things are not filtered. The lines of `warning-*.txt` stay in `run.json` as the collector wrote them, and only their number goes to Git. When a run had a problem, the files of the tools stay beside it, in `raw/`, for you to look at. So never write a secret, a body or a query string in these files, and send only `run.json` to another machine.

## Records in Git

`record` writes what another machine cannot measure again, with the Git hash of each file:

- `coverage-records/journeys/<journey>.json`: for each persona, the runs, the files of the journey as they were, and what was exercised. The report says `explored`, `partly explored`, `expired` with the files that changed, or `never explored`. A changed file expires only the journeys that have it; the text of a persona expires only what was explored as that persona, and a new exploration does not add to what was done under the old text.
- `coverage-records/sources/<source>.json`: the same for a source that runs on one machine. Elsewhere the report shows its numbers and the date of its last measurement.

Commit the record with the change it proves. A record also says, on every machine, that a run of it failed or was not whole; a later record where every run is whole clears that. An exploration that ended with another exit code than 0, with a problem, or without using anything of its journey is `partial`; `--ended finished` is for a program that a person stops by hand. One that failed before using anything is recorded too, so that every machine shows its cause: it changes nothing of what was explored before, and cannot be `finished`. A journey that says `no_surfaces` for all it could record is not in that case: there, `--ended` is what you say it is. `record` names the surfaces of the journey that the run did not use, but they do not change the status. A new exploration of the same content adds to the record; one of another content replaces what changed.

The hash is of the file on disk, which is the one Git would store. The report says how many files are not committed.

## Recipes

| Project | Platforms | Surfaces | Collector |
|---|---|---|---|
| Web page | `istanbul` over the original source | `screen`, listed from the router by `pattern` or by a `command` | [vite-istanbul.mjs](../templates/coverage/vite-istanbul.mjs) in a measured build and in Vitest with [vitest.setup.mjs](../templates/coverage/vitest.setup.mjs); [browser-hook.mjs](../templates/coverage/browser-hook.mjs) for Playwright and Tear |
| HTTP API | the format of its language | `operation`, `match: "path"`, listed from the routes or from an OpenAPI file by a `command` | an access log of the test build with method, path and status, read by `report.pattern` |
| Command line program | the format of its language | `command`, with exit codes as `outcomes` | the helper of the tests that starts the program |
| Library | the format of its language | `function`, listed from the entry file by `pattern`; or none | the coverage of the test runner |
| Service that takes messages | the format of its language | `message`, with `handled` and `rejected` | one line for each message in the handler of the test build |
| Go program | `go`, with the module in `paths` | as its kind | `go test -coverprofile={dir}/unit.out -coverpkg=./... ./...`; [go-cover.mjs](../templates/coverage/go-cover.mjs) for a suite that starts the program |
| Java or Kotlin, Android included | `jacoco`, with the source folders in `paths` | `screen` or `operation` | the XML report of JaCoCo, copied to `{dir}` |
| iOS and macOS, Rust, C and C++ | `lcov`, from `llvm-cov export -format=lcov` | `screen` or `command` | the coverage build of the toolchain |
| Desktop with a web page | `istanbul` for the page, another platform for the rest | `screen` | as a web page |
| Deployment, installer, firmware | `none`, with the reason; or only a surface | `deployment`, `file` | the check that starts it, or `notMeasured` |

Not every recipe was run. Proved over the real tools: Node, Go, Vitest, Playwright, Tear, and C++ with `llvm-cov` on macOS. Not run yet: iOS, Android, Java, Kotlin, Rust and a desktop program; their readers were tested with written data only. Try yours on one test first, and compare a function you know.

Five notes:

- **Node.** `node --test --experimental-test-coverage --test-reporter=lcov --test-reporter-destination={dir}/unit.lcov` also counts the Node processes that a test starts. Its branches are the ones V8 saw, so their total can differ between runs. It does not list a file nothing loaded; the report does.
- **One instrumenter.** Istanbul data of one file from two instrumenters names other items. The report leaves the second one out and says so. Use the same plugin for Vitest and for the browser build.
- **Browser hook.** Load it with `NODE_OPTIONS=--import=<file>`, or `BUN_OPTIONS=--preload=<file>` under Bun. For a path with spaces, put the quotes around the whole option: `NODE_OPTIONS='"--import=<file>"'`, `BUN_OPTIONS='"--preload=<file>"'`. Bun 1.5.0 ignores `--preload "<file>"` without an error and refuses `--preload="<file>"`. A page that loads another document loses what the first one counted.
- **Bun.** `bun test` does not fire the `exit` event in a preload (seen in 1.5.0). A collector of yours that counts what `bun test` runs writes its data in an `afterAll` of the preload. It runs once, after the last file; with `--isolate` or `--parallel` it runs once per file, in the same process, so give each write a name of its own.
- **Solid.** `vite-istanbul.mjs` writes the counters in JSX so that Solid compiles the same program. One difference stays: a condition directly inside a branch of another one (`a() ? <A/> : b() ? <B/> : <C/>`) loses its memo, so a measured page can create a component again where the real one keeps it.

An `e2e explore` run is a manual source: `run --only explore --journey <id> --persona <id> -- npx e2e explore ...`, over a measured build. Keep the measured build apart from the production one, and test that the production one has no counters.

## Pieces: shards, systems, short processes

Everything of one source adds up: the files one `inputs` pattern matches, several folders of `GOCOVERDIR`, and several runs. For the shards of a CI, let each job run `run --only e2e -- --shard=1/4` and upload `.coverage-runs/**/run.json`. The last job downloads them all into its own `.coverage-runs/`, with the same folders, and runs `report`. That folder is never counted as files of the project. The same joins Linux, macOS and Windows: `paths` maps the folder of each machine.

With `--from`, nothing in the data says which commit it is of, nor which build ran: use it only for data of the present checkout. Data with lines beyond the end of a file is refused.

Items add up by what they are: a function by its line and name, an Istanbul item by its column. Where the data does not tell two items apart, the sum can be lower than the truth, and never above it:

- JaCoCo says how many branches of a line ran, not which ones. Two reports give the larger count. Merge the `.exec` files before the report when it matters.
- The branches of LCOV have only numbers, which start again in each piece. Two pieces add up on a line when both have the same branches and the same functions there. When they do not, the piece with more branches stands for that line. So the total is short when two test binaries use different C++ templates that share a line.
- When a function without a name is on the line, or the data names no function of the file, nobody knows whose branches they are: the larger count of the pieces stands. Istanbul JSON has the column and does not lose this; prefer it to LCOV in JavaScript.
- Functions without a name on one line give the larger count of the pieces.
- A function that a compiler names in two ways in two builds counts as two.

## What each number means

| Number | Counts | Total |
|---|---|---|
| `used` | items of a surface used at least once | the items of its list |
| `outcomes` | pairs of an item and a way to end | every outcome each item can have |
| `functions`, `lines`, `branches` | Istanbul, LCOV, JaCoCo; a line ran when something that starts on it ran | the items in the measured files |
| `functions`, `statements` | Go, which has no branches | the same |
| `only:` | what no other source ran: it would be lost without that source | |
| `sum` | what several sources ran counts once | |

- `not measured` is never 0%. The reason comes below the table. `-` means there is nothing of that kind, or that the data does not name it: the LCOV of `bun test` (seen in 1.5.0) has the number of the functions of a file, and not which ones. For a file whose data names no function, `--missing` lists the lines that never ran. When another source does name the functions of that file, one that only Bun ran is listed as never run.
- `*`: some files have no data, so the total is a part and has no percentage.
- `last measured` is the date, in UTC, of the newest data of the source, even when it expired.
- The numbers of a journey are of its files and surfaces, whoever ran them.
- The numbers of a persona are only what was done as that persona.
- What `notMeasured` lists is in no total, and the report always shows it with its reason. When a source measures it after all, the report says so.

## What it does not prove

- That a line ran does not say that a test checked its result. Mutation testing does.
- A use with the outcome `ok` does not say that the answer was right.
- Loading a file runs its first lines. Read the functions and the surfaces before the lines.
- A total is as good as its list. A `pattern` that misses a route gives a smaller total: prefer the list the program itself prints.
- `files` of a journey are written by hand. Its imports are not followed, so a shared file expires it only when the journey names it.
- An exploration is `explored` when it ended well and touched its journey. It may have left steps out: read what it did not use.
- A process killed by force writes no Go counters. The run says it for a folder where no process ended well; when others wrote to the same folder, nothing shows the loss. Give each process its own folder to see it.
