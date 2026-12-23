import type { z } from "zod";

export interface LlmRequest {
  system: string; // the rules: who the LLM is and how it must answer
  user: string; // the facts to look at
  schema: z.ZodType; // the shape the answer must have
}

// What every LLM can do for us. Adding a provider means writing one of these.
export interface Llm {
  name: string; // shown to the user, such as "qwen3:8b"
  // Returns the answer as JSON text. The caller checks it against the schema.
  complete(request: LlmRequest): Promise<string>;
}

// Local models can be slow, so this is much longer than for the monitoring tools.
export const LLM_TIMEOUT_MS = 5 * 60 * 1000;
