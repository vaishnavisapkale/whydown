// Talks to Claude, using Anthropic's official library.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { LLM_TIMEOUT_MS, type Llm } from "./types.js";

export function createAnthropic(options: { model: string; apiKey?: string; url?: string }): Llm {
  const { model, apiKey, url } = options;
  return {
    name: model,
    async complete({ system, user, schema }) {
      // Without a key from us, the library looks for its own settings, such as
      // the ANTHROPIC_API_KEY variable. It also retries by itself when Claude is busy.
      const client = new Anthropic({ apiKey, baseURL: url, timeout: LLM_TIMEOUT_MS });

      const response = await client.messages.create({
        model,
        max_tokens: 16_000,
        system,
        messages: [{ role: "user", content: user }],
        // Forces the model to answer with JSON in the shape of our schema.
        output_config: { format: zodOutputFormat(schema) },
      });

      // Anything other than "end_turn" means the answer is not complete.
      if (response.stop_reason === "refusal") throw new Error("refused to answer");
      if (response.stop_reason === "max_tokens") throw new Error("the answer was cut off because it was too long");
      if (response.stop_reason !== "end_turn") throw new Error(`no usable answer (${response.stop_reason})`);

      // Claude may send its thinking first. The answer is the last text block.
      return response.content.findLast((block) => block.type === "text")?.text ?? "";
    },
  };
}
