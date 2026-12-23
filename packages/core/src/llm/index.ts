import type { Config } from "../config.js";
import { createAnthropic } from "./anthropic.js";
import { createOpenAiCompatible } from "./openai-compatible.js";
import type { Llm } from "./types.js";

// The API key is passed in separately, because it must never be in the config file.
export function createLlm(config: NonNullable<Config["llm"]>, apiKey: string | undefined): Llm {
  if (config.provider === "anthropic") return createAnthropic({ model: config.model, apiKey });
  return createOpenAiCompatible({ url: config.url, model: config.model, apiKey });
}
