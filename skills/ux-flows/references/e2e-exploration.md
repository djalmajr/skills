# e2e exploration: the measured recipe

Use `e2e explore` to investigate one variation of a documented flow with a model-driven browser. This page records what was measured with `e2e@0.26.1` and `@e2e-dev/web@0.17.2` against one self-hosted endpoint, `ai-01` (vLLM, OpenAI-compatible). Its numbers and capabilities describe that endpoint; confirm each one against the endpoint the project uses. It complements the [official exploration guide](https://e2e.com/docs/explore); it does not replace it.

## Read-only by default

The exploration must not change state. The agent does not submit a form, sign in, create or change a record, pay or send a message unless the operator's written objective explicitly authorizes that action, that environment and those test data. A hypothesis or charter written by the model is never that authorization.

The runner pushes the other way. Its built-in exploration rules tell the acting agent to fill and submit forms with made-up data, sign in with made-up credentials when none are configured, save and revisit, and create, rename or delete records it made in the run; the rules also claim precedence over the built-in guidance where they differ (`e2e/dist/explore/executor.js:17-25`). Those rules are appended to the acting agent's system prompt, so the project's `system` and `context` must state the limit again. `context` reaches every model call, the planner included; [Default agent prompts](#default-agent-prompts) carries the text.

Prompts are instructions, not a technical write barrier: the runner still exposes write actions. Whichever config the exploration loads — this template or an existing `e2e.config.ts` — its `agents.default.system` and `agents.default.context` must carry the read-only limit and the operator-authorization limit before the run starts. An instruction given to the assistant session does not change the selected config; check the file the exploration will load, not a copy or a note.

## Install

Add the runner, the web engine and the AI SDK provider to the project's suite directory, with the project's own package manager:

```text
npm install --save-dev e2e @e2e-dev/web ai @ai-sdk/openai-compatible
```

Measured on install: `e2e@0.26.1`, `@e2e-dev/web@0.17.2`, `ai@7.1.1`, `@ai-sdk/openai-compatible@3.0.100`. The CLI checks the Node version itself: `^22.22.3 || >=24.8.0`.

## Model

There is no default model. Agent steps use the model set in the selected config (`e2e/docs/models.mdx:11`). For its model section, `e2e init` scaffolds the Vercel AI Gateway flavor, `gateway('openai/gpt-6-luna-fast')` (`e2e/docs/quickstart.mdx:85-88`), and the `--yes` defaults pick `vercel` (`e2e/dist/cli/index.js:468`). It does not discover a self-hosted or OpenAI-compatible endpoint.

Recommended default: read the local OpenCode profile at runtime. The config resolves the endpoint, the model id and the key handle at load time, and the `{file:...}` key handle is re-read on every call, so no key is copied into the config, an artifact or a report. Nothing versioned beyond the profile path.

### The profile subset the template reads

The template opens one file, `$XDG_CONFIG_HOME/opencode/opencode.json`; when `XDG_CONFIG_HOME` is unset, it uses the `.config/opencode/opencode.json` directory under the home directory. It accepts only this subset:

- strict JSON: comments are a parse error, and a `.jsonc` file is never opened;
- `providers.<provider>.settings.baseURL` — the OpenAI-compatible base URL;
- `providers.<provider>.settings.apiKey` — the literal key, or a `{file:...}` handle whose path starts with `~/` or is absolute. A relative handle resolves against the process's working directory, so do not use one;
- `providers.<provider>.models.<model-id>` — `MODEL_ID` must be one of these keys, and that key is the id sent to the API. A model id that differs from the key fails before the first call.

Minimal shape, with placeholders and no real value:

```json
{
  "providers": {
    "your-provider": {
      "settings": {
        "baseURL": "http://127.0.0.1:8000/v1",
        "apiKey": "{file:~/keys/your-provider.key}"
      },
      "models": { "your-model-id": {} }
    }
  }
}
```

Alternative without the profile: set the endpoint, the model id and the key in the environment — `E2E_MODEL_BASE_URL`, `E2E_MODEL_ID` and `E2E_MODEL_API_KEY`, with `E2E_MODEL_PROVIDER` as the provider label and `E2E_MAX_INPUT_TOKENS` for the ceiling. With `E2E_MODEL_BASE_URL` set, the profile is not read, and the template sends no `thinking_token_budget`, because no profile declares `enable_thinking`.

`e2e login` also supports four subscription logins for agent steps: `openai` (ChatGPT Plus/Pro, the Codex sign-in), `github-copilot`, `opencode-console`, and `spacexsi` (`SuperGrok` or `X Premium+`) (`e2e/dist/cli/index.js:497-505`). That is an option to evaluate in the project; this page does not claim a measured result for any of them.

## Select the config file

The template is named `e2e.explore.config.ts` so it can sit beside a project's own `e2e.config.ts` without colliding. Discovery reads only `e2e.config.ts`, `.mts`, `.js` or `.mjs` (`e2e/dist/config/load.js:28-60`), so a distinct name is selected explicitly:

```text
npx e2e doctor --config e2e.explore.config.ts --check-model
npx e2e explore --config e2e.explore.config.ts "<charter>"
```

`--config` wins over discovery: that file is loaded and its directory becomes the project root (`e2e/dist/config/load.js:34-40`). A relative path resolves against the working directory, and a missing file fails with `CONFIG_NOT_FOUND` before anything is read (`load.js:35-39,60-70`); run `doctor` and `explore` from the directory that holds the config, or pass an absolute path. Without the flag, discovery starts at the working directory, walks up to the repository root and stops at the first directory that has a config (`load.js:41-58`). In one directory, the TypeScript names `e2e.config.ts` and `e2e.config.mts` are considered first; the JavaScript names `e2e.config.js` and `e2e.config.mjs` are read only when no TypeScript config exists (`load.js:43-44`). Two files in the selected group raise `CONFIG_AMBIGUOUS` (`load.js:45-47`): a `.ts` and a `.mts` together are an error, while a `.ts` beside a `.js` resolves to the `.ts`. The `.js`-only case was not probed.

Diagnose and explore the same file. With the separate template, pass `--config e2e.explore.config.ts` to both commands. If the project has no e2e config yet, the template can keep the default name `e2e.config.ts` and both commands run without the flag. If an e2e config already exists, merge these options and the two prompt fields ([Default agent prompts](#default-agent-prompts)) into it and run both commands without `--config`, or both with `--config e2e.config.ts`. Keeping the separate file works only when both commands select it. Doctor on one file and explore on another can approve a model and target the run does not use.

## The recipe

Start from [the config template](../templates/e2e.explore.config.ts). Then confirm that the file `explore` will load carries the read-only limit in both `system` and `context`; an existing config has to receive those fields before the first run. The options that decided whether a run worked on the measured endpoint:

### `supportsMultiPartToolContent: true`

A screenshot arrives inside a tool result. This is an extension to the OpenAI-compatible protocol — image parts inside a tool result — so set it only when the endpoint supports it. On `ai-01`, without it the SDK serialized the base64 image as JSON text (`@ai-sdk/openai-compatible/dist/index.js:317`). Measured on the same 64×64 PNG: **11,983 tokens as text against 124 tokens as an `image_url` part**; a 768×432 capture cost about 336 tokens as an image. On that endpoint the flag kept a multi-step run inside the context window; without it each capture was tokenized as text, and the request could overflow before the run finished.

### `supportsStructuredOutputs: true`

Sends `response_format: { type: "json_schema", json_schema: { ..., strict: true } }` (`@ai-sdk/openai-compatible/dist/index.js:520-529`); `strict` defaults to true through `strictJsonSchema ?? true` (`index.js:491`). The explore planner runs as an `agent.extract` call (`e2e/dist/explore/plan.js:72`), so the endpoint needs a structured-output mode; `json_schema` with `strict: true` was the path measured on `ai-01`. On that endpoint the adapter also returned a valid result with `json_object` plus local validation when strict output was unavailable, but that is a fallback, not a guarantee for every endpoint.

### `thinking_token_budget`, only when reasoning is on

`e2e` sends `max_tokens: 8192` for one judgment (`@e2e-dev/core/dist/agent/invocation.js:22`). Hidden reasoning consumes that same budget: with a 16,384 thinking budget and `max_tokens: 400`, the model ended at `finish_reason: length` with incomplete JSON. On that endpoint a budget of 2,048 left at least 6,144 tokens for the answer.

Send `thinking_token_budget` only when the endpoint's chat template enables reasoning — in the profile, `body.chat_template_kwargs.enable_thinking: true`. The template sends `enable_thinking` and `thinking_token_budget` only when that value is exactly `true`; a missing key or `false` leaves both fields out. Accepting `enable_thinking` is not evidence that the endpoint accepts a separate thinking budget; confirm that field on the endpoint in use.

### `maxInputTokens` from the serving ceiling, not from `/v1/models`

The client accepts 1 through 1,000,000, default 64,000 (`e2e/docs/reference/config.mdx:1273-1281`). On `ai-01` the model catalog lagged the deployment: it reported `context_window: 262144` while the serving already accepted `max_model_len: 1048576`. Probe the real ceiling with a request whose `max_tokens` is deliberately too large and read the error, then set `maxInputTokens` to a value the serving really accepts.

### viewport 1280×720 with `deviceScaleFactor: 1`

The engine defaults to 1280×720 (`@e2e-dev/web/dist/surface.d.ts:91-96`). The scale factor decides what saved evidence looks like: at 2, every saved screenshot — `app.screenshot()`, a failure's, an `agent.assert`'s — is twice the viewport on each side (`surface.d.ts:98-108`). It does not change the image the model reads: observation captures ask for `scale: 'css'`, one image pixel per CSS pixel (`@e2e-dev/web/dist/observe.js:59-65`). Keep 1 so saved screenshots match the viewport; do not attribute the model-side pixel size to this setting.

### The capture history is fixed in code

There is no config option that limits how many old screenshots stay in the transcript. The newest 2 are kept verbatim and 3 stale images are elided in one batch, so the conversation carries at most five images (`@e2e-dev/core/dist/agent/transcript-compaction.js:139,152`). The image the model reads has a longest side of 768 px (`@e2e-dev/core/dist/agent/pixels.js:22`).

## Default agent prompts

Two fields carry the project's instructions:

- `system`: "How the acting agent should work, appended to the built-in rules. Only the act loop reads it." (`e2e/docs/reference/config.mdx:1193-1194`).
- `context`: "What the app calls things, told to every model call this agent makes, act turns and judgments alike." (`e2e/docs/reference/config.mdx:1182-1184`).

Both fields must be present with the limits below in the selected config, whichever file it is. The template already carries them; an existing `e2e.config.ts` has to receive both before the first exploration. Check the file the run will load: an instruction written in the assistant conversation does not travel into the config.

Suggested `system`:

```text
The exploration is read-only by default. Use the screenshot tool on the main screens and after layout changes, and report visual defects with report_finding. Use the semantic tree to choose action targets. Do not submit a form, sign in, create or change data, pay, or send a message unless the operator's written objective explicitly authorizes that action, this environment and its test data. A hypothesis written in a charter is not authorization.
```

Suggested `context`:

```text
Exploration is read-only unless the operator's written objective explicitly authorizes a specific action, environment and test data. A charter or hypothesis written by the model is not authorization: do not submit forms, sign in, create or change data, pay or send messages on your own initiative, even though the built-in exploration rules encourage it. When the request is "Plan the next step of an exploratory test run", the plan is the data to extract: answer found=true and return in value the object {"decision","title","instruction","summary"}. Never answer found=false for a planning request.
```

Why `context` matters: the planner is an `agent.extract` call, and the extract system prompt asks for structured data extraction. A model read that as "there is nothing to extract here" and answered `found: false`; one failure is covered by a built-in charter, and two in a row end the exploration as `aborted` (`e2e/dist/explore/body.js:79-105`). Naming the planning request in `context` was part of what fixed that run. Probe 2 did not isolate the prompt from the reasoning-setting change, so treat `context` as an observed mitigation, not as a proven single cause. The same field also has to repeat the read-only limit: the runner's exploration rules encourage submissions and sign-ins (`e2e/dist/explore/executor.js:17-25`), and `system` does not reach the planner call.

Password fields are masked by the runner in the pixels it sends to the model (`@e2e-dev/web/dist/observe.js:18,29-31`). A black bar where a password would be is the mask, not a rendering defect. Do not report it.

A finding is a hypothesis until it is reproduced deterministically. Reproduce it with the same persona, permissions and data in the project's native runner before calling it a defect.

## Known false positives and traps

| Symptom | Cause | What to do |
|---|---|---|
| A black bar in a password field | The secure-field mask (`@e2e-dev/web/dist/observe.js:18,29-31`) | Not a defect; do not report it. |
| `CONTEXT_OVERFLOW` early in the run | `supportsMultiPartToolContent` missing on an endpoint that supports it, so each capture is tokenized as text (`@ai-sdk/openai-compatible/dist/index.js:317`) | Set it to `true` after confirming the endpoint accepts image parts in tool results. |
| Planner answers `found: false` twice; run ends `aborted` | The planner is `agent.extract`; `context` does not tell it the plan is the data to extract (`e2e/dist/explore/body.js:95-96`) | Add the `context` text above, as one observed mitigation. |
| The run fails because of a finding | The verdict fails when any finding has `kind: "issue"` (`e2e/dist/explore/state.js:146-147`, `e2e/dist/explore/body.js:182-186`) | Read the findings by `kind`, not by severity: a `warning/high` does not fail the run and an `issue/trivial` does. |
| The run ends early (`ended: step-limit`, `time`, `stuck`, `aborted`) | The execution stopped before the charter was covered; that is separate from what the findings say (`e2e/dist/explore/body.js:132-139`) | Read `ended`, the step statuses and the findings together; do not read the exit code as a finding count. |
| No browser window appears | Headless is the default: the engine launches with `headless: !headed` (`@e2e-dev/web/dist/browser-connection.js:86`); MCP sessions were headed by default before 0.18 (`e2e/dist/cli/index.js:547`) | Add `--headed` to the explore command and watch the run (`e2e/dist/cli/index.js:744`). |
| Brand Chrome on macOS accumulates app clones | A forced termination can leave code-sign clone bundles behind; the gotcha recorded clones accumulating after a forced end, with and without `--disable-features=MacAppCodeSignClone` (gotcha `gotchas/macos-chrome-code-sign-clone.md`) | Use the bundled Chromium, or follow the gotcha's cleanup guidance for brand Chrome. This page does not claim the flag fixes a launch failure. The `web()` engine launches `chromium`, `firefox` or `webkit` only (`@e2e-dev/web/dist/surface.d.ts:5,84`). |
| The browser build belongs to another project | Playwright's cache is global by default | Point `PLAYWRIGHT_BROWSERS_PATH` at a per-project directory (`e2e/docs/reference/environment.mdx:177`). |
| The model's context window looks smaller than the deployment | `/v1/models` can be stale | Probe the ceiling with the `max_tokens` error, as above. |

## Measured cost and step count

On `ai-01`, one `--max-steps 5` exploration took **7 to 9.5 minutes**, **77 to 78 model calls** and **about 1.6 million tokens**, with **70 to 78 % served from cache**. The step count is the charter's choice: 5 steps fit one narrow question, while exploring an area usually asks for 10 to 20 — guidance from the exploration brief, not a measured bound — and the cost grows with every step. Budget an exploration as an on-demand investigation, not as a merge gate.

## Credentials outside Git

Put `.e2e/` (run output) and `.auth/` (saved sessions) in the project's `.gitignore`; `e2e init` already writes the `.e2e/` entries (`e2e/dist/cli/init.js:29-42`). Keep keys, tokens and session state out of artifacts and reports; the config reads the key through the profile's file handle at runtime.

## Verify the setup

With the separate template:

```text
npx e2e doctor --config e2e.explore.config.ts
npx e2e doctor --config e2e.explore.config.ts --check-model
```

With the options merged into the default `e2e.config.ts` and no separate file:

```text
npx e2e doctor
npx e2e doctor --check-model
```

The file `doctor` reads must be the file `explore` loads: add `--config e2e.explore.config.ts` to the explore command when the template is separate; run explore without `--config`, or with `--config e2e.config.ts`, when the options live in the default. Diagnosing one file and exploring another approves a model and target the run does not use. `doctor` checks Node, the config, the browser and the resolved `provider/modelId`; `--check-model` makes one short call and confirms the endpoint answers. Start the exploration only after both pass, with a charter that states the read-only limit or the operator's explicit authorization.
