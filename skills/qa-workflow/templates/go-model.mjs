// Wrap the LanguageModelV4 returned by opencodeConsole() because its chat route
// builds createOpenAICompatible() without supportsMultiPartToolContent (so a
// screenshot tool result is serialized as JSON text) and without
// supportsStructuredOutputs (so response_format degrades to json_object).
// Both settings are read from provider config that the wrapper cannot reach,
// so this adapter rewrites the call before it reaches the provider:
//  - image file parts inside tool results move to a user message that follows
//    the tool message, which the openai-compatible converter always maps to
//    image_url (index.js:175-179);
//  - the provider options passthrough (index.js:531-534) carries the strict
//    json_schema response_format the schema-aware branch would have built
//    (index.js:520-528).
//
// Copy this file beside e2e.explore.go.config.ts; that config imports it.
const PROVIDER_OPTIONS_KEY = 'opencode'; // provider name 'opencode.go' -> split('.')[0]

function splitToolOutput(output) {
  const texts = [];
  const images = [];
  let unsupported = false;
  for (const part of output.value) {
    if (part.type === 'text') texts.push(part.text);
    else if (part.type === 'file' && typeof part.mediaType === 'string' && part.mediaType.startsWith('image/')) images.push(part);
    else unsupported = true;
  }
  return { texts, images, unsupported };
}

const IMAGE_NOTE = '[screenshot attached as an image in the following message]';

function rewritePrompt(prompt) {
  const out = [];
  for (const message of prompt ?? []) {
    if (message.role !== 'tool') {
      out.push(message);
      continue;
    }
    const images = [];
    const content = message.content.map((part) => {
      if (part.type !== 'tool-result' || part.output?.type !== 'content') return part;
      const { texts, images: found, unsupported } = splitToolOutput(part.output);
      if (unsupported || found.length === 0) return part;
      images.push(...found);
      const text = texts.join('\n');
      return {
        ...part,
        output: { type: 'text', value: text.length > 0 ? `${text}\n${IMAGE_NOTE}` : IMAGE_NOTE },
      };
    });
    out.push({ ...message, content });
    if (images.length > 0) {
      out.push({
        role: 'user',
        content: [
          { type: 'text', text: 'Screenshot produced by the tool in this step:' },
          ...images,
        ],
      });
    }
  }
  return out;
}

function rewriteOptions(options) {
  const next = { ...options, prompt: rewritePrompt(options.prompt) };
  const rf = options.responseFormat;
  if (rf?.type === 'json' && rf.schema != null) {
    next.providerOptions = {
      ...options.providerOptions,
      [PROVIDER_OPTIONS_KEY]: {
        ...options.providerOptions?.[PROVIDER_OPTIONS_KEY],
        response_format: {
          type: 'json_schema',
          json_schema: {
            schema: rf.schema,
            strict: true,
            name: rf.name ?? 'response',
            description: rf.description,
          },
        },
      },
    };
  }
  return next;
}

export function withGoChatSettings(model) {
  return {
    specificationVersion: model.specificationVersion,
    provider: model.provider,
    modelId: model.modelId,
    get supportedUrls() {
      return model.supportedUrls;
    },
    doGenerate: (options) => model.doGenerate(rewriteOptions(options)),
    doStream: (options) => model.doStream(rewriteOptions(options)),
  };
}
