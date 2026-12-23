// Tests how raw data becomes facts. No server needed: these are plain functions.
import { expect, test } from "vitest";
import { buildBundle } from "../src/bundle/bundle.js";
import type { LogLine } from "../src/connectors/loki.js";
import type { CallStats } from "../src/connectors/prometheus.js";
import type { Span, Trace } from "../src/connectors/tempo.js";
import { reduceLogs } from "../src/reduce/logs.js";
import { reduceMetrics } from "../src/reduce/metrics.js";
import { reduceTraces } from "../src/reduce/traces.js";

const call = (change: Partial<CallStats> = {}): CallStats => ({
  service: "orders",
  kind: "incoming",
  name: "/orders",
  calls: 100,
  errors: 0,
  avgMs: 100,
  ...change,
});
const span = (id: string, parentId: string | undefined, startMs: number, durationMs: number, change: Partial<Span> = {}): Span => ({
  id,
  parentId,
  service: "orders",
  name: id,
  kind: "server",
  startMs,
  durationMs,
  failed: false,
  ...change,
});
const trace = (spans: Span[]): Trace => ({ id: "t1", name: "orders POST /orders", start: new Date(0), durationMs: spans[0].durationMs, spans });
const line = (message: string, change: Partial<LogLine> = {}): LogLine => ({ time: new Date(0), service: "payments", message, ...change });

test("metrics: slower or failing calls are problems, small changes are not", () => {
  const rank = (now: Partial<CallStats>, before?: Partial<CallStats>) =>
    reduceMetrics({ now: [call(now)], before: before ? [call(before)] : [] })[0].rank;

  expect(rank({ avgMs: 1000 }, {})).toBe(1);
  expect(rank({ errors: 5 }, {})).toBe(1);
  expect(rank({ errors: 5 }, { errors: 5 })).toBe(1); // was already broken before
  expect(rank({ avgMs: 150 }, {})).toBe(3); // only 1.5x
  expect(rank({ avgMs: 5 }, { avgMs: 1 })).toBe(3); // 5x, but only 4 ms
  expect(rank({ avgMs: 1000 })).toBe(3); // nothing to compare with
});

test("metrics: the summary shows both periods", () => {
  const [fact] = reduceMetrics({ now: [call({ avgMs: 1160, errors: 50 })], before: [call()] });
  expect(fact.summary).toBe(
    "orders received requests on /orders: about 100 calls, 50% failed, average 1160 ms. Before: about 100 calls, 0% failed, average 100 ms.",
  );
});

test("metrics: reports calls that stopped", () => {
  const [fact] = reduceMetrics({ now: [], before: [call({ kind: "database", name: "INSERT postgres" })] });
  expect(fact.rank).toBe(2);
  expect(fact.summary).toContain("orders ran database query INSERT postgres: no calls in this period. Before: about 100 calls");
});

test("logs: the same message with different IDs becomes one fact", () => {
  const id = (n: number) => `8f3a0000-0000-4000-8000-00000000000${n}`;
  const facts = reduceLogs({
    now: {
      totals: [{ service: "payments", count: 900 }],
      latest: [line(`charge ${id(1)} got 503`), line(`charge ${id(2)} got 503`), line("disk full")],
    },
    before: { totals: [], latest: [line("disk full")] },
  });
  expect(facts.map((fact) => fact.summary)).toEqual([
    'payments logged "charge <id> got 503": seen 2x in the newest 3 error lines. All error lines from payments: 900, before: 0.',
    'payments logged "disk full": seen 1x in the newest 3 error lines. Also seen in the period before. All error lines from payments: 900, before: 0.',
  ]);
});

test("traces: finds the deepest failed step", () => {
  const failed = trace([
    span("a", undefined, 0, 100, { failed: true, statusCode: "502" }),
    span("handler", "a", 0, 100, { kind: "internal" }), // not marked as failed itself
    span("b", "handler", 10, 80, { failed: true, kind: "client", target: "gateway/charge", statusCode: "503" }),
  ]);
  const facts = reduceTraces({ failed: [failed, failed], slowest: [] });
  expect(facts).toHaveLength(1); // two equal examples, one fact
  expect(facts[0].summary).toContain('the deepest failed step is "orders calling gateway/charge (b)" with status 503');
});

test("traces: finds where the time went, also when steps overlap", () => {
  const slow = trace([
    span("root", undefined, 0, 1000),
    span("x", "root", 100, 400, { kind: "client", target: "x" }),
    span("y", "root", 200, 700, { kind: "client", target: "y" }), // overlaps with x
  ]);
  const [fact] = reduceTraces({ failed: [], slowest: [slow] });
  expect(fact.summary).toContain('took 1000 ms: 700 ms of it (70%) in "orders calling y (y)"');
});

test("bundle: problems first, numbered, at most 20", () => {
  const now = Array.from({ length: 30 }, (_, i) => call({ name: `/r${i}`, calls: 100 + i }));
  now.push(call({ name: "/broken", calls: 10, errors: 10 }));
  const latest = Array.from({ length: 30 }, (_, i) => line(`error number ${i}`));
  const bundle = buildBundle(
    { start: new Date(0), end: new Date(1), trigger: "manual" },
    { metrics: { now, before: [] }, logs: { now: { totals: [], latest }, before: { totals: [], latest: [] } }, unavailable: [] },
  );
  expect(bundle.items.length).toBeLessThanOrEqual(20);
  expect(bundle.items[0]).toMatchObject({ id: "E1", kind: "metric" });
  expect(bundle.items[0].summary).toContain("/broken");
  expect(bundle.items.map((item) => item.id)).toEqual(bundle.items.map((_, i) => `E${i + 1}`));
  expect(bundle.items[0]).not.toHaveProperty("rank");
});
