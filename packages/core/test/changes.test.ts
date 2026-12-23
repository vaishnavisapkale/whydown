import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { buildBundle } from "../src/bundle/bundle.js";
import { collect } from "../src/collect/collect.js";
import { loadConfig } from "../src/config.js";
import { createConnectors } from "../src/connectors/index.js";

const investigation = {
  start: new Date("2026-01-31T14:00:00Z"),
  end: new Date("2026-01-31T14:15:00Z"),
  trigger: "manual",
};

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "whydown-"));
});
afterAll(() => rm(dir, { recursive: true }));

test("finds recent changes, newest first, and reports bad lines", async () => {
  // A relative path in the config starts from the folder of the config file.
  await writeFile(join(dir, "config.json"), '{ "loki": { "url": "http://127.0.0.1:1" }, "changes": { "file": "c.jsonl" } }');
  await writeFile(
    join(dir, "c.jsonl"),
    [
      '{"time":"2026-01-31T12:00:00Z","summary":"too old"}',
      '{"time":"2026-01-31T13:30:00Z","summary":"New feature flag"}',
      "oops, not JSON",
      '{"time":"2026-01-31T19:35:00+05:30","service":"payments","summary":"Deployed 1.4.2"}', // = 14:05 UTC
      '{"time":"2026-01-31T15:00:00Z","summary":"after the period"}',
      "",
    ].join("\n"),
  );
  const connectors = createConnectors(await loadConfig(join(dir, "config.json")));
  const data = await collect(connectors, investigation);
  const bundle = buildBundle(investigation, data);

  expect(bundle.items.map((item) => item.summary)).toEqual([
    'Change to payments: "Deployed 1.4.2" at 2026-01-31T14:05:00.000Z, during this period.',
    'Change: "New feature flag" at 2026-01-31T13:30:00.000Z, about 30 min before this period started.',
  ]);
  expect(bundle.unavailable).toContainEqual({ source: "changes", reason: "skipped 1 invalid lines" });
});

test("a missing file is reported", async () => {
  const connectors = createConnectors({ changes: { file: join(dir, "nope.jsonl") } });
  const data = await collect(connectors, investigation);
  expect(data.changes).toBeUndefined();
  expect(data.unavailable.find((u) => u.source === "changes")!.reason).toBe("nope.jsonl does not exist (yet)");
});
