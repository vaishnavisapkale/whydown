import { expect, test } from "vitest";
import type { Report } from "../src/analyze/report.js";
import type { Span } from "../src/connectors/tempo.js";
import { reduceTraces } from "../src/reduce/traces.js";
import { renderReport } from "../src/report/render.js";
import type { EvidenceBundle } from "../src/types.js";
import { verify } from "../src/verify/verify.js";

const bundle: EvidenceBundle = {
  investigation: { start: new Date(0), end: new Date(1), trigger: "manual" },
  items: [
    {
      id: "E1",
      kind: "metric",
      service: "payments",
      summary: "payments ran database query INSERT postgres: about 299 calls, 87% failed, average 1005 ms. Before: about 133 calls, 0% failed, average 100 ms.",
      numbers: { calls: 299, errors: 260, avgMs: 1005, callsBefore: 133, errorsBefore: 0, avgMsBefore: 100 },
    },
    {
      id: "E2",
      kind: "trace",
      service: "payments",
      summary: 'the deepest failed step is "payments calling gateway/charge" with status 503. Answers in this request: orders 502, payments 502, gateway 503.',
      statuses: [
        { service: "orders", status: "502" },
        { service: "payments", status: "502" },
        { service: "gateway", status: "503" },
      ],
    },
  ],
  unavailable: [],
};
const base: Report = {
  claims: [{ text: "The gateway fails.", evidence: ["E2"] }],
  notTheCause: [],
  status: "root_cause_found",
  suspect: "gateway",
  summary: "The gateway fails.",
  nextSteps: [],
  confidence: 0.8,
};
const check = (text: string, evidence = ["E1", "E2"]) => verify({ ...base, claims: [{ text, evidence }] }, bundle).claimChecks[0];

test.each([
  "The INSERT takes about 1 second.",
  "The INSERT takes 1,005 ms, up from 100ms.",
  "The INSERT is about 10 times slower.",
  "Nearly 90% of 300 calls failed.",
  "The gateway returned 503 errors.",
  "Payments got a 503 from the gateway and returned 502.",
  "The gateway's 503 answers cause payments to return 502.",
  "Both of the 2 services failed at 14:05 after version 1.4.2 (E1).",
])("accepts: %s", (text) => {
  expect(check(text)).toEqual({ claim: text, ok: true });
});

test.each([
  ["The INSERT takes 3 seconds.", "3 seconds"],
  ["The INSERT is 50 times slower.", "50 times"],
  ["40% of the calls failed.", "40%"],
  ["The gateway answered with 504.", "504"],
  ["The gateway is failing, causing payments to return 503 errors.", "payments answering 502, not 503"],
  ["There were 503 errors returned by payments.", "payments answering 502, not 503"],
])("rejects: %s", (text, reason) => {
  const result = check(text);
  expect(result.ok).toBe(false);
  expect(result.reason).toContain(reason);
});

test("rejects claims that cite the wrong facts or facts that don't exist", () => {
  expect(check("The gateway fails.", ["E9"]).reason).toContain("E9, which does not exist");
  expect(check("The INSERT takes 1005 ms.", ["E2"]).ok).toBe(false); // the number is in E1
});

test("lowers the confidence when claims fail", () => {
  const claims = [
    { text: "The gateway fails.", evidence: ["E2"] },
    { text: "It takes 9 seconds.", evidence: ["E1"] },
  ];
  expect(verify({ ...base, claims }, bundle).confidence).toBeCloseTo(0.4);
});

test("notices reports that contradict themselves", () => {
  const badClaim = [{ text: "x", evidence: ["E9"] }];
  expect(verify({ ...base, claims: badClaim }, bundle).status).toBe("no_clear_cause");
  expect(verify({ ...base, suspect: null }, bundle).status).toBe("no_clear_cause");
  expect(verify({ ...base, status: "no_clear_cause" }, bundle).problems[0]).toContain("names a suspect");
  expect(verify({ ...base, suspect: "redis service" }, bundle).problems[0]).toContain("does not appear");
  expect(verify({ ...base, summary: "payments returned 503" }, bundle).problems[0]).toContain("Summary:");
  expect(verify(base, bundle)).toMatchObject({ status: "root_cause_found", problems: [], confidence: 0.8 });
});

test("the report shows which claims are confirmed", () => {
  const notTheCause = [{ text: "The database takes 9 seconds.", evidence: ["E1"] }];
  const text = renderReport(verify({ ...base, notTheCause }, bundle));
  expect(text).toContain("[ok] The gateway fails. (E2)");
  expect(text).toContain("[??] The database takes 9 seconds. (E1)");
  expect(text).toContain("1 of 2 claims");
});

test("trace facts say which service answered with which status", () => {
  const span = (id: string, parentId: string | undefined, change: Partial<Span>): Span => ({
    id, parentId, service: "payments", name: id, kind: "server", startMs: 0, durationMs: 1, failed: true, ...change,
  });
  const spans = [
    span("a", undefined, { statusCode: "502" }),
    span("b", "a", { kind: "client", target: "gateway/charge", statusCode: "503" }),
  ];
  const [fact] = reduceTraces({ failed: [{ id: "t", name: "n", start: new Date(0), durationMs: 1, spans }], slowest: [] });
  expect(fact.summary).toContain("Answers in this request: payments 502, gateway 503.");
});
