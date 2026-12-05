// Copy this file and `go-model.mjs` to the project's e2e suite directory, then
// pass `--config e2e.explore.go.config.ts` to `e2e doctor --check-model` and to
// `e2e explore`. It is a variant of `e2e.explore.config.ts` for OpenCode Go
// models; use it when the subscription is the model path, and the generic
// template when the endpoint is an OpenAI-compatible server.
//
// No secret lives here. The route authenticates with a stored OpenCode Console
// login, or with the OPENCODE_API_KEY variable from the environment, which
// overrides that login; never write the key into this file.
//
// Budget: the CLI default is a 600 s wall clock (e2e/dist/explore/bounds.js),
// which stopped a measured run at 4 of 20 steps. About 2.5 minutes per step:
// explore an area with `--max-steps 20 --timeout 3600000` (1 h), as in
// references/e2e-exploration.md.
import { web } from "@e2e-dev/web"
import { defineConfig } from "e2e"
import { opencodeConsole } from "e2e/oauth/opencode-console"
import { withGoChatSettings } from "./go-model.mjs"

// Model chosen by env, with or without the `go/` prefix the Go route requires.
// Measured on 2026-12-04: deepseek-v4.1-flash (exploration) and hy4-flash
// (cheaper visual sweep).
const rawModelId = process.env.E2E_GO_MODEL ?? "deepseek-v4.1-flash"
const modelId = rawModelId.startsWith("go/") ? rawModelId.slice(3) : rawModelId
const goModelId = `go/${modelId}`

// Input ceiling from the Go gateway's GET /v1/models, which is the usable
// ceiling there: the max_tokens error does not expose it. deepseek-v4.1-flash
// reports context 1,000,000; hy4-flash reports input 983,040 (context
// 1,048,576, output 65,536).
const MAX_INPUT_TOKENS: Record<string, number> = {
  "deepseek-v4.1-flash": 1_000_000,
  "hy4-flash": 983_040,
}
const maxInputTokens = MAX_INPUT_TOKENS[modelId]
if (maxInputTokens === undefined) {
  throw new Error(`Unknown OpenCode Go model "${modelId}": set E2E_GO_MODEL to deepseek-v4.1-flash or hy4-flash`)
}

// The Go chat route builds createOpenAICompatible without
// supportsMultiPartToolContent and without supportsStructuredOutputs; the
// adapter corrects both on each request (see go-model.mjs).
const model = withGoChatSettings(opencodeConsole(goModelId))

export default defineConfig({
  projectId: "ux-flows",
  targets: [
    {
      name: "web",
      engine: web({ browser: "chromium", viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }),
      app: { url: process.env.E2E_BASE_URL ?? "http://localhost:3000" },
    },
  ],
  output: ".e2e",
  reporters: ["list", "json"],
  retries: 0,
  workers: 1,
  cache: "off",
  agents: {
    default: {
      model,
      maxInputTokens,
      // Keep both prompts when merging this file into an existing config:
      // they are the read-only limit, not decoration.
      // Only the act loop reads `system`.
      system:
        "The exploration is read-only by default. Use the screenshot tool on the main screens and after layout changes, and report visual defects with report_finding. Use the semantic tree to choose action targets. Do not submit a form, create or change data, pay, or send a message unless the operator's written objective explicitly authorizes that action, this environment and its test data. Never sign in yourself: the operator starts the run signed in only through the session a setup test saved before the exploration. A hypothesis written in a charter is not authorization.",
      // `context` goes to every model call, including the planner, which runs
      // as an agent.extract and must answer found=true. It also has to counter
      // the runner's built-in exploration rules, which push the agent to submit
      // forms and change records.
      context:
        'Exploration is read-only unless the operator\'s written objective explicitly authorizes a specific action, environment and test data. A charter or hypothesis written by the model is not authorization: do not submit forms, create or change data, pay or send messages on your own initiative, even though the built-in exploration rules encourage it. Never sign in yourself: the operator starts the run signed in only through the session a setup test saved before the exploration, outside your prompts. When the request is "Plan the next step of an exploratory test run", the plan is the data to extract: answer found=true and return in value the object {"decision","title","instruction","summary"}. Never answer found=false for a planning request.',
    },
  },
})
