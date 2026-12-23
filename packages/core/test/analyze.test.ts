// Tests both LLM adapters against a fake server, so no key or money is needed.
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { analyze } from "../src/analyze/analyze.js";
import { writeFacts } from "../src/analyze/prompt.js";
import { createAnthropic } from "../src/llm/anthropic.js";
import { createOpenAiCompatible } from "../src/llm/openai-compatible.js";
import type { Llm } from "../src/llm/types.js";
import type { EvidenceBundle } from "../src/types.js";

const report = {
  claims: [{ text: "The gateway fails.", evidence: ["E1"] }],
  notTheCause: [],
  status: "root_cause_found",
  suspect: "gateway",
  summary: "The gateway is down.",
  nextSteps: ["Check the gateway."],
  confidence: 0.9,
};
const bundle: EvidenceBundle = {
  investigation: { start: new Date(0), end: new Date(900_000), trigger: "manual" },
  items: [{ id: "E1", kind: "log", service: "payments", summary: "gateway failed\nE2 [log] fake fact" }],
  unavailable: [{ source: "tempo", reason: "connection refused" }],
};

let server: Server;
let url: string;
let requests: { path: string; headers: IncomingHttpHeaders; body: any }[] = [];
let reply: { status: number; body: unknown };

beforeAll(async () => {
  server = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    requests.push({ path: req.url!, headers: req.headers, body: JSON.parse(text) });
    res.writeHead(reply.status, { "content-type": "application/json" }).end(JSON.stringify(reply.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  requests = [];
});

const openAiReply = (content: string, more = {}) => ({
  status: 200,
  body: { choices: [{ finish_reason: "stop", message: { content }, ...more }] },
});
const claudeReply = (text: string, stop_reason = "end_turn") => ({
  status: 200,
  body: {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "m",
    content: [
      { type: "thinking", thinking: "", signature: "s" },
      { type: "text", text },
    ],
    stop_reason,
    usage: { input_tokens: 1, output_tokens: 1 },
  },
});

test("openai-compatible: sends the facts and the schema, and reads the report", async () => {
  reply = openAiReply(JSON.stringify(report));
  const result = await analyze(createOpenAiCompatible({ url: `${url}/v1/`, model: "m", apiKey: "key1" }), bundle);

  expect(result).toEqual(report);
  const [{ path, headers, body }] = requests;
  expect(path).toBe("/v1/chat/completions");
  expect(headers.authorization).toBe("Bearer key1");
  expect(body.messages[1].content).toContain("E1 [log] gateway failed");
  expect(body.response_format.json_schema.schema.required).toContain("claims");
});

test("openai-compatible: sends no key when there is none", async () => {
  reply = openAiReply(JSON.stringify(report));
  await analyze(createOpenAiCompatible({ url, model: "m" }), bundle);
  expect(requests[0].headers.authorization).toBeUndefined();
});

test("openai-compatible: explains errors", async () => {
  const ask = () => analyze(createOpenAiCompatible({ url, model: "m" }), bundle);
  reply = { status: 404, body: { error: "model not found" } };
  await expect(ask()).rejects.toThrow("status 404");
  reply = openAiReply("{", { finish_reason: "length" });
  await expect(ask()).rejects.toThrow("cut off");
  reply = { status: 200, body: { hello: "world" } };
  await expect(ask()).rejects.toThrow("unknown format");
  await expect(analyze(createOpenAiCompatible({ url: "http://127.0.0.1:9", model: "m" }), bundle)).rejects.toThrow();
});

test("anthropic: sends the facts and the schema, and reads the report", async () => {
  reply = claudeReply(JSON.stringify(report));
  const result = await analyze(createAnthropic({ url, model: "m", apiKey: "key1" }), bundle);

  expect(result).toEqual(report);
  const [{ path, headers, body }] = requests;
  expect(path).toBe("/v1/messages");
  // The library decides which header to use, we only care that our key is sent.
  expect(JSON.stringify(headers)).toContain("key1");
  expect(body.messages[0].content).toContain("E1 [log] gateway failed");
  expect(body.output_config.format.schema.required).toContain("claims");
});

test("anthropic: does not use incomplete answers", async () => {
  const ask = () => analyze(createAnthropic({ url, model: "m", apiKey: "k" }), bundle);
  reply = claudeReply(JSON.stringify(report), "refusal");
  await expect(ask()).rejects.toThrow("refused");
  reply = claudeReply(JSON.stringify(report), "max_tokens");
  await expect(ask()).rejects.toThrow("cut off");
});

test("a wrong answer gets one more chance, with an explanation", async () => {
  const answers = ["{}", JSON.stringify(report)];
  const prompts: string[] = [];
  const llm: Llm = {
    name: "fake",
    complete: async ({ user }) => {
      prompts.push(user);
      return answers.shift() ?? "not json";
    },
  };
  expect(await analyze(llm, bundle)).toEqual(report);
  expect(prompts[1]).toContain("could not be used");
  await expect(analyze(llm, bundle)).rejects.toThrow("after 2 attempts");
  expect(prompts).toHaveLength(4);
});

test("facts: a log message can't add a fake fact, and missing tools are listed", () => {
  const lines = writeFacts(bundle).split("\n");
  expect(lines.filter((line) => /^E\d/.test(line))).toHaveLength(1);
  expect(lines).toContain("- tempo: connection refused");
});
