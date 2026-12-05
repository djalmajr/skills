# e2e exploration: the measured recipe

Use `e2e explore` to investigate one variation of a documented flow with a model-driven browser. This page records what was measured with `e2e@0.26.1` and `@e2e-dev/web@0.17.2` against an OpenAI-compatible endpoint. It complements the [official exploration guide](https://e2e.com/docs/explore); it does not replace it.

## Install

Add the runner, the web engine and the AI SDK provider to the project's suite directory, with the project's own package manager:

```text
npm install --save-dev e2e @e2e-dev/web ai @ai-sdk/openai-compatible
```

Measured on install: `e2e@0.26.1`, `@e2e-dev/web@0.17.2`, `ai@7.1.1`, `@ai-sdk/openai-compatible@3.0.100`. The CLI checks the Node version itself: `^22.22.3 || >=24.8.0`.

## Model

There is no default model. Agent steps use the model set in `e2e.config.ts` (`e2e/docs/models.mdx:11`). For its model section, `e2e init` scaffolds the Vercel AI Gateway flavor, `gateway('openai/gpt-6-luna-fast')` (`e2e/docs/quickstart.mdx:85-88`), and the `--yes` defaults pick `vercel` (`e2e/dist/cli/index.js:468`). It does not discover a self-hosted or OpenAI-compatible endpoint.

Recommended default: read the local OpenCode profile at runtime. The profile keeps the base URL, the model list and the API key handle for providers that already work in the editor; the config resolves them at load time, and the key handle (`{file:...}`) is re-read on every call, so no key is copied into the config, an artifact or a report. The provider key and model id can come from an environment variable or a constant at the top of the file. Nothing versioned beyond the profile path.

`e2e login` also supports four subscription logins for agent steps: `openai` (ChatGPT Plus/Pro, the Codex sign-in), `github-copilot`, `opencode-console`, and `spacexsi` (`SuperGrok` or `X Premium+`) (`e2e/dist/cli/index.js:497-505`). That is an option to evaluate in the project; this page does not claim a measured result for any of them.

## The recipe

Start from [the config template](../templates/e2e.config.ts). The options that decide whether a run works:

### `supportsMultiPartToolContent: true` (essential)

A screenshot arrives inside a tool result. Without this flag, the provider serializes the base64 image as JSON text (`@ai-sdk/openai-compatible/dist/index.js:317`). Measured on the same 64×64 PNG: **11,983 tokens as text against 124 tokens as an `image_url` part**; a 768×432 capture costs about 336 tokens as an image. This single flag is what keeps a multi-step run inside the context window; without it the request overflows before the first step finishes.

### `supportsStructuredOutputs: true`

Sends `response_format: { type: "json_schema", json_schema: { ..., strict: true } }` (`@ai-sdk/openai-compatible/dist/index.js:520-529`); `strict` defaults to true through `strictJsonSchema ?? true` (`index.js:491`). The explore planner runs as an `agent.extract` call (`e2e/dist/explore/plan.js:72`), so it depends on strict structured output.

### `thinking_token_budget` below the runner's 8192 output cap

`e2e` sends `max_tokens: 8192` for one judgment (`@e2e-dev/core/dist/agent/invocation.js:22`). Hidden reasoning consumes that same budget: with a 16,384 thinking budget and `max_tokens: 400`, the model ended at `finish_reason: length` with incomplete JSON. A budget of 2,048 leaves at least 6,144 tokens for the answer. Send it only when the endpoint uses the field, which the OpenCode profile shows as `chat_template_kwargs.enable_thinking`.

### `maxInputTokens` from the serving ceiling, not from `/v1/models`

The client accepts 1 through 1,000,000, default 64,000 (`e2e/docs/reference/config.mdx:1273-1281`). The model catalog can lag behind the deployment: it reported `context_window: 262144` while the serving already accepted `max_model_len: 1048576`. Probe the real ceiling with a request whose `max_tokens` is deliberately too large and read the error, then set `maxInputTokens` to a value the serving really accepts.

### viewport 1280×720 with `deviceScaleFactor: 1`

The engine defaults to 1280×720 (`@e2e-dev/web/dist/surface.d.ts:91-96`). The scale factor of 1 avoids a 2× capture on a Retina Mac (`surface.d.ts:98-108`).

### The capture history is fixed in code

There is no config option that limits how many old screenshots stay in the transcript. The newest 2 are kept verbatim and 3 stale images are elided in one batch, so the conversation carries at most five images (`@e2e-dev/core/dist/agent/transcript-compaction.js:139,152`). The image the model reads has a longest side of 768 px (`@e2e-dev/core/dist/agent/pixels.js:22`).

## Default agent prompts

Two fields carry the project's instructions:

- `system`: "How the acting agent should work, appended to the built-in rules. Only the act loop reads it." (`e2e/docs/reference/config.mdx:1193-1194`).
- `context`: "What the app calls things, told to every model call this agent makes, act turns and judgments alike." (`e2e/docs/reference/config.mdx:1182-1184`).

Suggested `system`:

```text
The exploration includes the visual layer. Use the screenshot tool on the main screens and after layout changes, and report visual defects with report_finding. Use the semantic tree to choose action targets. Stay read-only unless the charter's hypothesis needs a write.
```

Suggested `context`:

```text
When the request is "Plan the next step of an exploratory test run", the plan is the data to extract: answer found=true and return in value the object {"decision","title","instruction","summary"}. Never answer found=false for a planning request.
```

Why `context` is not optional: the planner is an `agent.extract` call, and the extract system prompt asks for structured data extraction. A model read that as "there is nothing to extract here" and answered `found: false`; two consecutive planner failures end the exploration as `aborted` (`e2e/dist/explore/body.js:95-96`). The `context` above removes the conflict between the extract framing and the planning request.

Password fields are masked by the runner in the pixels it sends to the model (`@e2e-dev/web/dist/observe.js:18,29-31`). A black bar where a password would be is the mask, not a rendering defect. Do not report it.

A finding is a hypothesis until it is reproduced deterministically. Reproduce it with the same persona, permissions and data in the project's native runner before calling it a defect.

## Known false positives and traps

| Symptom | Cause | What to do |
|---|---|---|
| A black bar in a password field | The secure-field mask (`@e2e-dev/web/dist/observe.js:18,29-31`) | Not a defect; do not report it. |
| `CONTEXT_OVERFLOW` early in the run | `supportsMultiPartToolContent` missing, so each capture is tokenized as text (`@ai-sdk/openai-compatible/dist/index.js:317`) | Set it to `true`. |
| Planner answers `found: false` twice; run ends `aborted` | The planner is `agent.extract`; `context` does not tell it the plan is the data to extract (`e2e/dist/explore/body.js:95-96`) | Add the `context` text above. |
| `status: failed` with `ended: step-limit` | Findings with severity `issue` fail the run by design (`e2e/dist/explore/body.js:176-186`) | Read findings and their severity in `.e2e/report.json`; treat the exit code as a gate only after that review. |
| No browser window appears | Headless is the default: the engine launches with `headless: !headed` (`@e2e-dev/web/dist/browser-connection.js:86`); MCP sessions were headed by default before 0.18 (`e2e/dist/cli/index.js:547`) | Add `--headed` to the explore command and watch the run (`e2e/dist/cli/index.js:744`). |
| Brand Chrome on macOS fails to launch | Playwright's `channel: "chrome"` on macOS can hit the code-sign clone failure; pass `--disable-features=MacAppCodeSignClone` (gotcha `gotchas/macos-chrome-code-sign-clone.md`) | Use the bundled Chromium, or pass the flag where the launch arguments are accepted. The `web()` engine launches `chromium`, `firefox` or `webkit` only (`@e2e-dev/web/dist/surface.d.ts:5,84`). |
| The browser build belongs to another project | Playwright's cache is global by default | Point `PLAYWRIGHT_BROWSERS_PATH` at a per-project directory (`e2e/docs/reference/environment.mdx:177`). |
| The model's context window looks smaller than the deployment | `/v1/models` can be stale | Probe the ceiling with the `max_tokens` error, as above. |

## Measured cost and step count

One `--max-steps 5` exploration took **7 to 9.5 minutes**, **77 to 78 model calls** and **about 1.6 million tokens**, with **70 to 78 % served from cache**. The step count is the charter's choice: 5 steps fit one narrow question, while exploring an area usually asks for 10 to 20, and the cost grows with every step. Budget an exploration as an on-demand investigation, not as a merge gate.

## Credentials outside Git

Put `.e2e/` (run output) and `.auth/` (saved sessions) in the project's `.gitignore`; `e2e init` already writes the `.e2e/` entries (`e2e/dist/cli/init.js:29-42`). Keep keys, tokens and session state out of artifacts and reports; the config reads the key through the profile's file handle at runtime.

## Verify the setup

```text
npx e2e doctor
npx e2e doctor --check-model
```

`doctor` checks Node, the config, the browser and the resolved `provider/modelId`; `--check-model` makes one short call and confirms the endpoint answers.
