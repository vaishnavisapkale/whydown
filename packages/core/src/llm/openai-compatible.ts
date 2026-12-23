// Talks to OpenAI, Ollama and other tools that copy OpenAI's API.
import { z } from "zod";
import { explainNetworkError } from "../connectors/http.js";
import { LLM_TIMEOUT_MS, type Llm } from "./types.js";

const Completion = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        message: z.object({ content: z.string().nullish(), refusal: z.string().nullish() }),
      }),
    )
    .min(1),
});

export function createOpenAiCompatible(
  options: { url: string; model: string; apiKey?: string },
  timeoutMs = LLM_TIMEOUT_MS,
): Llm {
  const { url, model, apiKey } = options;
  return {
    name: model,
    async complete({ system, user, schema }) {
      let status: number;
      let text: string;
      try {
        const response = await fetch(`${url.replace(/\/+$/, "")}/chat/completions`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            // Ollama needs no key, so the header is only sent when there is one.
            ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
            // Forces the model to answer with JSON in the shape of our schema.
            response_format: {
              type: "json_schema",
              json_schema: { name: "report", strict: true, schema: z.toJSONSchema(schema) },
            },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        status = response.status;
        text = await response.text();
      } catch (err) {
        throw new Error(explainNetworkError(err, timeoutMs), { cause: err });
      }

      if (status < 200 || status > 299) {
        throw new Error(`answered with status ${status}: ${text.trim().slice(0, 300)}`);
      }
      let completion: z.infer<typeof Completion>;
      try {
        completion = Completion.parse(JSON.parse(text));
      } catch (err) {
        throw new Error("the answer has an unknown format, is this the right URL?", { cause: err });
      }

      const { message, finish_reason } = completion.choices[0];
      if (message.refusal) throw new Error(`refused to answer: ${message.refusal}`);
      if (finish_reason === "length") throw new Error("the answer was cut off because it was too long");
      return message.content ?? "";
    },
  };
}
