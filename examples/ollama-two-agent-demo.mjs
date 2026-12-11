import { pathToFileURL } from 'node:url';
import { runDemo } from './openai-two-agent-demo.mjs';

const DEFAULT_MODEL = 'qwen3:8b';
const DEFAULT_ENDPOINT = 'http://127.0.0.1:11434/v1/responses';

export async function runOllamaDemo({
  model = process.env.OLLAMA_MODEL ?? DEFAULT_MODEL,
  endpoint = process.env.OLLAMA_RESPONSES_ENDPOINT ?? DEFAULT_ENDPOINT,
  log = console.log,
} = {}) {
  return runDemo({
    // Ollama's local OpenAI-compatible endpoint ignores this placeholder value.
    apiKey: 'ollama-local',
    model,
    openAIEndpoint: endpoint,
    // Prevent a local thinking model from spending the output budget before
    // producing the concise task response expected by this demo.
    think: false,
    log,
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  runOllamaDemo().catch((error) => {
    console.error([
      error.message,
      `Make sure Ollama is running and ${process.env.OLLAMA_MODEL ?? DEFAULT_MODEL} is installed.`,
    ].join('\n'));
    process.exitCode = 1;
  });
}
