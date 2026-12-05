// Copy to the consumer project's suite directory, next to its e2e.config.ts,
// and set the constants below. No secret lives here: the API key is read
// through the OpenCode profile's file handle at call time.
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { createOpenAICompatible } from "@ai-sdk/openai-compatible"
import { web } from "@e2e-dev/web"
import { defineConfig } from "e2e"

// Provider key and model id as declared in the OpenCode profile's `providers`.
const PROVIDER = process.env.E2E_MODEL_PROVIDER ?? "your-provider"
const MODEL_ID = process.env.E2E_MODEL_ID ?? "your-model-id"
// Ceiling the serving really accepts; probe it with the max_tokens error first.
const MAX_INPUT_TOKENS = Number(process.env.E2E_MAX_INPUT_TOKENS ?? 128_000)

type ProviderProfile = {
  settings?: { baseURL?: string; apiKey?: string }
  models?: Record<string, unknown>
  body?: { chat_template_kwargs?: { enable_thinking?: boolean } }
}

const configHome = process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config")
const profile = JSON.parse(readFileSync(join(configHome, "opencode", "opencode.json"), "utf8")) as {
  providers?: Record<string, ProviderProfile>
}

const provider = profile.providers?.[PROVIDER]
if (!provider?.settings?.baseURL) throw new Error(`Provider "${PROVIDER}" is missing from the OpenCode profile`)
if (!provider.models?.[MODEL_ID]) throw new Error(`Provider "${PROVIDER}" does not declare model "${MODEL_ID}"`)

function apiKeyFrom(value: string | undefined): string | (() => string) | undefined {
  if (!value) return undefined
  const file = /^\{file:(.+)\}$/.exec(value)
  if (!file) return value
  const path = file[1].startsWith("~/") ? join(homedir(), file[1].slice(2)) : file[1]
  return () => readFileSync(path, "utf8").trim()
}

const enableThinking = provider.body?.chat_template_kwargs?.enable_thinking

const model = createOpenAICompatible({
  name: PROVIDER,
  baseURL: provider.settings.baseURL,
  apiKey: apiKeyFrom(provider.settings.apiKey),
  // Sends response_format json_schema with strict: true.
  supportsStructuredOutputs: true,
  // A screenshot inside a tool result becomes an image_url part instead of
  // JSON text with the base64 image. Without it a capture costs about 100x
  // more tokens and the run overflows the context window.
  supportsMultiPartToolContent: true,
  ...(typeof enableThinking === "boolean"
    ? {
        transformRequestBody: (body: Record<string, unknown>) => ({
          ...body,
          chat_template_kwargs: {
            ...((body.chat_template_kwargs as Record<string, unknown> | undefined) ?? {}),
            enable_thinking: enableThinking,
          },
          // The runner sends max_tokens 8192; the reasoning must leave room
          // for the answer.
          thinking_token_budget: 2048,
        }),
      }
    : {}),
})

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
      model: model.chatModel(MODEL_ID),
      maxInputTokens: MAX_INPUT_TOKENS,
      // Only the act loop reads `system`.
      system:
        "The exploration includes the visual layer. Use the screenshot tool on the main screens and after layout changes, and report visual defects with report_finding. Use the semantic tree to choose action targets. Stay read-only unless the charter's hypothesis needs a write.",
      // `context` goes to every model call, including the planner, which runs
      // as an agent.extract and must answer found=true.
      context:
        'When the request is "Plan the next step of an exploratory test run", the plan is the data to extract: answer found=true and return in value the object {"decision","title","instruction","summary"}. Never answer found=false for a planning request.',
    },
  },
})
