import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { loadConfig } from "../src/config.js";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "whydown-"));
});
afterAll(() => rm(dir, { recursive: true }));

async function load(text: string) {
  const path = join(dir, "config.json");
  await writeFile(path, text);
  return loadConfig(path);
}

test("accepts a config with only some of the tools", async () => {
  const config = await load('{ "loki": { "url": "http://localhost:3100" } }');
  expect(config).toEqual({ loki: { url: "http://localhost:3100" } });
});

test("explains what is wrong with a bad config", async () => {
  await expect(load("{ oops")).rejects.toThrow("not valid JSON");
  await expect(load("{}")).rejects.toThrow("at least one of");
  await expect(load('{ "promethues": {} }')).rejects.toThrow("promethues");
  await expect(load('{ "loki": { "url": "localhost:3100" } }')).rejects.toThrow("loki.url");
  await expect(loadConfig(join(dir, "missing.json"))).rejects.toThrow("Cannot read");
});

test("reads LLM settings, but refuses an API key in the file", async () => {
  const withLlm = (llm: object) => load(JSON.stringify({ loki: { url: "http://localhost:3100" }, llm }));
  const ollama = { provider: "openai-compatible", url: "http://localhost:11434/v1", model: "qwen3:8b" };
  expect((await withLlm(ollama)).llm).toEqual(ollama);
  expect((await withLlm({ provider: "anthropic", model: "claude-opus-5-6" })).llm?.provider).toBe("anthropic");
  await expect(withLlm({ ...ollama, apiKey: "secret" })).rejects.toThrow("apiKey");
});
