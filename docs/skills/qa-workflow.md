# QA workflow, with `e2e`

Use `/qa-workflow` to document what a person, or another program, needs to do, walk through the journey, investigate what happens when they cancel, reload, or try again, and measure what the tests and explorations exercised. The catalog and reports live in the project. Exploration uses the `e2e` framework when the team enables it.

It fits projects without screens too: an HTTP API, a command line program, a library, or a service. A journey needs a goal, a start state and an observable result. A persona is optional: use one when who acts changes what is seen, allowed or understood. The examples below use a web application; the [skill](../../skills/qa-workflow/SKILL.md) has a command line and an API journey.

## When to use each mode

### Catalog

Open the consumer project in the assistant and choose an operation.

```text
/qa-workflow list
/qa-workflow new
/qa-workflow discover
/qa-workflow run <id-or-path>
/qa-workflow all
/qa-workflow explore <id-or-path>
/qa-workflow plan
/qa-workflow coverage [adopt|run|report|record|criteria]
/qa-workflow doctor
```

Use `plan` to see where the product runs (web, API, desktop, phones, command line), which tool drives each place, and which [kinds of test](../../skills/qa-workflow/references/kinds.md) exist or are missing there, on the front and on the back. It starts by asking the public registries what is new in the tools, and sends nothing of the project. It proposes; you decide what to do. Use `new` when a feature introduces a new user goal. Use `discover` when no catalog exists yet or when a migration left the list out of date.

A flow starts at the application's entry point. Describe the links a person follows, the fields they fill in, and the options they select. If they can reach the next screen only by typing its URL, record where navigation broke down.

### Usability walkthrough

Use `/qa-workflow run <id-or-path>` for one journey and `/qa-workflow all` for all journeys, always in sequence. The persona checks discoverability, clarity, feedback, friction, errors, design fidelity, and data authenticity. The report goes in the configured catalog's `usability` directory.

The walkthrough asks whether someone can find the right button, understand its label, and tell whether the action worked. Check the values on the screen against the action the person just took.

### Exploration with `e2e`

Use `/qa-workflow explore <id-or-path>` to investigate a variation on a journey. Give each exploration a short charter covering one question. The charter comes from the documented flow — its id, name, user goal, persona, entry, preconditions, steps and expected result — and the run returns the refined flow, a card draft for each confirmed defect (published to the tracker only if the developer approves it), and a regression test for each corrected card. Explorations are read-only by default: the agent does not submit a form, create or change data, pay or send a message unless the operator's written objective explicitly authorizes the action, the environment and the test data. It never signs in; a login runs only through the session the operator names in that request, which a project setup test saves before the run. A hypothesis the model writes is not authorization.

The variations below are questions to investigate; one that changes data runs only when the operator's written objective authorizes that action, the environment and the test data, and otherwise the report names what the run could not exercise.

- Claim a task and reload before opening the form. Does the task still belong to the same person?
- Cancel an edit. Does the saved record still contain the original value?
- Trigger a validation error. Does the message explain how to continue?
- Complete an operation and return to the dashboard. Does it show the new state?

The agent records the actions it took and what it observed. Reproduce a suspected defect in the project's native test runner. Use locators and deterministic assertions to keep the case in the regression suite.

The `e2e explore` command uses a model to choose actions. The MCP gives the assistant a live application session and returns the corresponding test line for each action. For a regression that must run without a model, use selectors and deterministic assertions in the project's runner. [Exploration](https://e2e.com/docs/explore) · [MCP](https://e2e.com/docs/coding-agents)

### Measured coverage

Use `/qa-workflow coverage` to answer with numbers what was never exercised. `adopt` copies the tool into the project and writes `coverage.config.json`, which names the surfaces of the project (screens, commands, operations, messages, files, deployments) and where the measurements come from. `run` runs a source and collects what it used, `report` shows the totals by surface, journey and persona, and `record` keeps in Git what an exploration exercised.

The records also say what to explore again. A journey that was never explored needs a full exploration. After a change, only the journeys whose files changed expire, so a partial one is enough. The number says that something ran, not that its result was checked.

A journey can also list its criteria, and a map in Markdown says which test checks each one or what is missing. `criteria` refuses a map that names a journey, a file or a test that does not exist, and counts what has no test. It compares names, so a person still confirms that the test checks its criterion, and a project may use only this part. [Measured coverage](../../skills/qa-workflow/references/coverage.md)

## Project configuration

A project can create `skills.config.json` at its root. The file is optional and records only project choices. A copyable template is available at [`skills/qa-workflow/templates/skills.config.json`](../../skills/qa-workflow/templates/skills.config.json). Dependency versions remain in the lockfile, runner configuration remains in the runner, and the validation contract remains in `VALIDATION.md` or the existing equivalent.

```json
{
  "version": 1,
  "ux": {
    "catalogRoot": "docs/ux",
    "walkthrough": {
      "tool": "session-browser",
      "requirement": "required"
    },
    "exploration": {
      "tool": "e2e",
      "requirement": "optional"
    },
    "regression": {
      "tool": "playwright",
      "root": "e2e"
    },
    "races": {
      "tool": "tear",
      "requirement": "optional"
    },
    "coverage": {
      "config": "coverage.config.json",
      "requirement": "optional"
    }
  }
}
```

`catalogRoot` contains the journeys, personas, and reports. Group flows by feature. When a journey crosses features, file it once under the feature that serves its primary goal. For example, “claim a task” belongs under `tasks/` even if the reviewer opens the opinion form afterward.

```text
docs/ux/
  flows/tasks/claim-task.md
  flows/opinions/issue-opinion.md
  personas/reviewer.md
  usability/
e2e/tests/                 # this project's executable suite
```

A small project can start with `flows/<id>.md`. When an area grows, it can gain subfolders. The frontmatter ID stays the same. The skill finds files recursively, and the diagnostic reports duplicate ID paths. Keep specs in the suite's usual directory, such as `e2e/` or `tests/e2e/`. The framework uses `.e2e/` for execution artifacts.

Without explicit configuration, the skill looks for `docs/ux/flows/`, `docs/e2e/flows/`, and `e2e/flows/`. If it finds one catalog, it uses it. If it finds more than one, the team chooses one in `ux.catalogRoot`. This lets a legacy project adopt the new skill while keeping its files where they are.

### Tools and requirements

For each mode, `required` makes the diagnostic fail when the tool is missing, `optional` produces a suggestion, and `disabled` turns the mode off. An exploration problem still allows the team to list and document flows. The walkthrough uses `session-browser` by default and also accepts `e2e` when the MCP is the selected browser. For regressions, the configuration accepts `playwright` or `e2e`. The `races` mode accepts `tear`: a defect that only shows with a particular arrival order (a cancel while a request is in flight, an older response replacing a newer one; on the back end, concurrent writers on one record or a retry after a timeout) is reproduced with [Tear](https://github.com/anomalyco/tear), which drives the real page or service under a controlled clock and network, shrinks the failure to the shortest steps and prints a replay token that is pinned in the test, with run instructions in a README next to it (not in the card). Long searches stay outside the fast gate. Where heavy runs go (the full regression suite, long race searches) is the developer's choice, recorded as `heavyRuns` on `regression` and `races`: `ci` by default and recommended, or `local`. Tear's own agent skill installs with `npx skills add anomalyco/tear -s tear`; it tracks the repository's default branch, so the guide of the installed package (`npx tear skill`) wins for the API. The skill's `references/tear-races.md` has the procedure, the upstream examples by shape, and the path for a back end in a language Tear has no host for.

To declare project prerequisites, add a `requirements` array under `ux`. Each entry declares either a `command` or a `file` and sets its `requirement` to `required` or `optional`. Add a `hint` to explain how to satisfy it.

```json
{
  "requirements": [
    { "command": "docker", "requirement": "optional", "hint": "Install Docker to use the local stack." },
    { "file": "fixtures/tasks.json", "requirement": "required", "hint": "Prepare the demonstration task fixtures." }
  ]
}
```

## Diagnose and install

Run `/qa-workflow doctor` in the assistant. It reads the catalog and configuration, checks local executables and files, and indicates how to prepare each missing dependency. Optional warnings allow work to continue. Package presence can be checked locally. Each line names the package that is absent. Tear needs only `@anomaly/tear`; `@anomaly/tear-browser` is a suggestion, for a project with a page. For a tool the project uses, it also checks that the agent skills of `e2e` and Tear are installed, that the installed package accepts the Node version, and that the `e2e` MCP server is registered. For each place the product runs, it says whether a configured target drives it, and it says when what it knows of the tools may be old; it uses no network. It starts nothing that a project registers. With the option `--start-mcp`, given in that call and never by a file of the project, it also starts the installed `e2e` server to know whether it answers, and ends it. That runs the package in the project's `node_modules`, so use it only in a project you trust. "Not checked" means that the doctor could not know, not that something is missing. The Tear CLI has no MCP server. When `coverage.config.json` exists, its wrong fields are errors. The session browser, model availability, and valid journey data are checked when the selected mode runs.

If the project already declares dependencies, restore them with the existing package manager and lockfile. To adopt the framework in an npm project, the assistant can suggest `npx e2e init`. This command prepares configuration files, an example, and agent instructions. Choose the web engine, configure the address and model for exploration, and install dependencies in the indicated directory. Once the CLI is installed, `e2e doctor` checks the framework-specific configuration. [Official installation](https://e2e.com/docs/quickstart)

Diagnose the same config file that `e2e explore` will load. When the exploration template is kept separate, pass `--config e2e.explore.config.ts` to both commands; when its options are merged into the default `e2e.config.ts`, run both without the flag, or both with `--config e2e.config.ts`. That file must also carry the read-only and operator-authorization limits in `agents.default.system` and `agents.default.context`; an instruction written in the conversation does not change it. The [exploration recipe](../../skills/qa-workflow/references/e2e-exploration.md) has the prompt texts and the selection rules.

For OpenCode Go models, start from the [Go config template](../../skills/qa-workflow/templates/e2e.explore.go.config.ts) and its [adapter](../../skills/qa-workflow/templates/go-model.mjs). Explore an area with `--max-steps 20 --timeout 3600000`; the 600000 default stops a long charter early. Start signed in only when the operator's written request names the session: `--session <name>` restores the session a project setup test saved, and without a named session the exploration runs signed out.

## Verify the outcome

After an action that writes data, check what the user can observe after the success notification disappears. Choose a check that matches the journey.

- Reload the row and check the new assignee.
- Reopen the record and check the edited value.
- Cancel a selection and check that the option remains available.
- Check the score, status, or history against the latest operation.
- Submit invalid input and check that the screen preserves a safe state and explains how to recover.

Use values produced by the journey itself and compare them with the application's actual response. Fixed text, sample data, or a result that does not match the input are authenticity findings even when the interface looks correct.

## Worked example

Consider the “claim a review task” flow. As the reviewer, start at the dashboard, find an unassigned task, claim it, and check the assignee after reloading. Extend the exploration, under the operator's written authorization for that claim, environment and test data, with the charter “Claim the task, reload, and open the review form. Does it still show me as the assignee?”

If exploration finds that the row still has no assignee, reproduce the case with a test in the native runner. The test should prepare a disposable task, perform the UI actions, and assert the assignee after reloading and opening the form. The exploration report helps locate the problem. The deterministic test then prevents the regression.

## Reports and CI

A walkthrough produces a reviewed Markdown report at `<catalogRoot>/usability/<flow-id>--<YYYY-MM-DD>.md`. Commit the report when the team needs it to decide, fix, or accept something. Record the persona, preconditions, observed step, and any follow-up. An unchanged repeat can stay with the run.

An `e2e` runner can produce a machine-readable report. In an exploration, check the completion reason as well as the findings. If a reviewer sees no task to claim, repeat with a known unassigned task before filing a defect. If the model runs out of context halfway through, record the completed steps and limit the next charter to one question. Keep raw reports and reviewed diagnostic captures in access-controlled CI artifacts with an expiry. Exclude session state and credentials.

For a merge request that changes task assignment, run the deterministic claim-and-reload test against a disposable fixture and let its exit status decide the job. On a redesign of the assignment screen, run the exploratory charter manually or on a schedule. A reviewed observation about unclear wording belongs in the UX report. A reproducible loss of the assignee belongs in the regression suite.

## Migration

`ux-flows` is now `qa-workflow`: it also serves an API, a command line program or a library, and it plans and measures tests. The commands are the same, under the new name. `docs/ux/`, the `ux` section of `skills.config.json`, `coverage.config.json` and the scripts a project copied stay as they are. `ux-flows` remains for a while as a small skill that points to this one.

```bash
npx skills add djalmajr/skills --skill qa-workflow -g
npx skills remove ux-flows -g
```

`ux-persona` has been incorporated into `qa-workflow`. Common personas remain available inside the skill, and project personas continue to take precedence in `personas/`. The command for a journey remains `qa-workflow run <id-or-path>`.

Existing flows and reports can remain in the configured directory. Only references to `/ux-persona` need to be updated to `/qa-workflow run <flow>`. Historical reports do not need to be rewritten. The `docs/ux/` convention applies to new projects and does not require a retroactive migration.

Webwright is no longer part of this flow. Old scripts and artifacts can remain archived for reference, but new explorations use `e2e` and new regressions use the project's native runner. A flow definition should not be replaced with generated scripts.

## References

- [The `qa-workflow` skill](../../skills/qa-workflow/SKILL.md)
- [The `e2e` exploration recipe](../../skills/qa-workflow/references/e2e-exploration.md)
- [Measured coverage](../../skills/qa-workflow/references/coverage.md)
- [Destinations: where the product runs](../../skills/qa-workflow/references/destinations.md)
- [Kinds of test](../../skills/qa-workflow/references/kinds.md)
- [`e2e` for coding agents](https://e2e.com/docs/coding-agents)
- [`e2e` exploration](https://e2e.com/docs/explore)
- [`e2e` cache and replay](https://e2e.com/docs/cache)
- [`e2e` quickstart](https://e2e.com/docs/quickstart)
