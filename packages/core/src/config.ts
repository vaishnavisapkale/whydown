// Reads whydown.config.json, which says where the monitoring tools are.
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { z } from "zod";

// strictObject refuses unknown keys, so a typo like "promethues" gives an error
// instead of being silently ignored.
const Source = z.strictObject({ url: z.url({ protocol: /^https?$/ }) });

// There is no place for the API key here on purpose: config files end up in git.
// It comes from the environment variable WHYDOWN_LLM_KEY.
const LlmSettings = z.discriminatedUnion("provider", [
  z.strictObject({
    provider: z.literal("openai-compatible"),
    url: z.url({ protocol: /^https?$/ }), // http://localhost:11434/v1 for Ollama
    model: z.string().min(1),
  }),
  z.strictObject({ provider: z.literal("anthropic"), model: z.string().min(1) }),
]);

const ConfigSchema = z
  .strictObject({
    // Each one is optional: not every team has all three.
    prometheus: Source.optional(),
    loki: Source.optional(),
    tempo: Source.optional(),
    // A file with recent deploys and other changes, see connectors/changes.ts
    changes: z.strictObject({ file: z.string().min(1) }).optional(),
    // Without it, WhyDown only shows the facts.
    llm: LlmSettings.optional(),
  })
  .refine((c) => c.prometheus || c.loki || c.tempo, "add at least one of: prometheus, loki, tempo");

export type Config = z.infer<typeof ConfigSchema>;

export async function loadConfig(path: string): Promise<Config> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (err) {
    throw new Error(`Cannot read the config file ${path}`, { cause: err });
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new Error(`${path} is not valid JSON: ${(err as Error).message}`, { cause: err });
  }

  const result = ConfigSchema.safeParse(json);
  if (!result.success) throw new Error(`${path} has a problem:\n${z.prettifyError(result.error)}`);

  const config = result.data;
  // A relative path starts from the folder of the config file.
  if (config.changes) config.changes.file = resolve(dirname(path), config.changes.file);
  return config;
}
