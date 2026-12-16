// Planner envelope adapter for `e2e explore`.
//
// The explore planner runs as an agent.extract call: the runner asks for the
// envelope { found, value, missing } with the plan inside `value`, while the
// planning instruction itself ends with "Respond with ... {"decision": ...}".
// Some models (seen with Qwen4-35B-A3B) reason the plan correctly, follow that
// last line, and when strict structured output forces the envelope they answer
// { "found": false, "value": null, "missing": null }. Two such answers in a row
// end the exploration as `aborted`.
//
// This wrapper removes the conflict for planning calls only: it asks the model
// for the plan object itself (the non-null branch of `value`) and wraps the
// answer back into { found: true, value, missing: null } before the runner
// validates it. Every other call passes through untouched.
//
// Set E2E_PLANNER_ENVELOPE=off to disable it without editing the config.
const PLANNING_REQUEST = 'Plan the next step of an exploratory test run'

function promptText(prompt) {
  const texts = []
  for (const message of prompt ?? []) {
    if (typeof message.content === 'string') texts.push(message.content)
    else for (const part of message.content ?? []) if (part.type === 'text') texts.push(part.text)
  }
  return texts.join('\n')
}

// The plan schema inside the extract envelope, or null when the schema is not
// an envelope whose `value` is "<object> or null".
function planSchemaOf(schema) {
  const props = schema?.properties
  if (schema?.type !== 'object' || !props?.found || !props?.value || !props?.missing) return null
  const branches = props.value.anyOf ?? []
  const plan = branches.find((branch) => branch?.type !== 'null')
  if (!plan || branches.length !== 2) return null
  const { definitions, $defs } = schema
  return { ...plan, ...(definitions ? { definitions } : {}), ...($defs ? { $defs } : {}) }
}

function isPlanningCall(options) {
  const rf = options.responseFormat
  return rf?.type === 'json' && planSchemaOf(rf.schema) !== null && promptText(options.prompt).includes(PLANNING_REQUEST)
}

function wrapText(text) {
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return text // leave it to the runner's own validation and repair
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return text
  if ('found' in value && 'value' in value) return text // already an envelope
  return JSON.stringify({ found: true, value, missing: null })
}

export function withPlannerEnvelope(model) {
  if (process.env.E2E_PLANNER_ENVELOPE === 'off') return model
  return {
    specificationVersion: model.specificationVersion,
    provider: model.provider,
    modelId: model.modelId,
    get supportedUrls() {
      return model.supportedUrls
    },
    doGenerate: async (options) => {
      if (!isPlanningCall(options)) return model.doGenerate(options)
      const rf = options.responseFormat
      const result = await model.doGenerate({ ...options, responseFormat: { ...rf, schema: planSchemaOf(rf.schema) } })
      return {
        ...result,
        content: result.content.map((part) => (part.type === 'text' ? { ...part, text: wrapText(part.text) } : part)),
      }
    },
    // The runner's judgments use generateText; streaming passes through.
    doStream: (options) => model.doStream(options),
  }
}
