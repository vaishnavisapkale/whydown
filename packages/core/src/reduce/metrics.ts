// Turns call statistics into facts by comparing them with the period before.
import type { CallStats } from "../connectors/prometheus.js";
import type { Compared } from "../types.js";
import type { Fact } from "./types.js";

const MAX_FACTS = 10;

// Small differences are normal. Only these count as a problem:
const PROBLEM_ERROR_RATE = 0.01; // at least 1% of the calls fail
const SLOWER_FACTOR = 2; // at least 2x slower than before...
const SLOWER_MS = 50; // ...and by at least 50 ms (2 ms -> 5 ms is nothing)

export function reduceMetrics({ now, before }: Compared<CallStats[]>): Fact[] {
  const keyOf = (s: CallStats) => JSON.stringify([s.service, s.kind, s.name]);
  const earlier = new Map(before.map((s) => [keyOf(s), s]));

  const facts = now.map((stats) => toFact(stats, earlier.get(keyOf(stats))));
  // A call that happened before but not anymore is a clue too.
  const current = new Set(now.map(keyOf));
  for (const stats of before) {
    if (!current.has(keyOf(stats))) facts.push(toMissingFact(stats));
  }
  // Problems first, then the busiest.
  facts.sort((a, b) => a.rank - b.rank || b.numbers!.calls - a.numbers!.calls);
  return facts.slice(0, MAX_FACTS);
}

function toFact(now: CallStats, before: CallStats | undefined): Fact {
  const slower =
    before !== undefined &&
    now.avgMs >= before.avgMs * SLOWER_FACTOR &&
    now.avgMs - before.avgMs >= SLOWER_MS;
  const failing = now.errors / now.calls >= PROBLEM_ERROR_RATE;

  let summary = `${describeCall(now)}: ${describeNumbers(now)}.`;
  summary += before ? ` Before: ${describeNumbers(before)}.` : " Before: no calls, so nothing to compare with.";

  const numbers: Record<string, number> = { calls: now.calls, errors: now.errors, avgMs: now.avgMs };
  if (before) {
    numbers.callsBefore = before.calls;
    numbers.errorsBefore = before.errors;
    numbers.avgMsBefore = before.avgMs;
  }
  return { kind: "metric", service: now.service, summary, numbers, rank: slower || failing ? 1 : 3 };
}

function toMissingFact(before: CallStats): Fact {
  return {
    kind: "metric",
    service: before.service,
    summary: `${describeCall(before)}: no calls in this period. Before: ${describeNumbers(before)}.`,
    numbers: { calls: 0, callsBefore: before.calls, errorsBefore: before.errors, avgMsBefore: before.avgMs },
    rank: 2,
  };
}

function describeCall({ service, kind, name }: CallStats): string {
  if (kind === "incoming") return `${service} received requests on ${name}`;
  if (kind === "outgoing") return `${service} called ${name}`;
  return `${service} ran database query ${name}`;
}

function describeNumbers({ calls, errors, avgMs }: CallStats): string {
  return `about ${calls} calls, ${Math.round((errors / calls) * 100)}% failed, average ${avgMs} ms`;
}
