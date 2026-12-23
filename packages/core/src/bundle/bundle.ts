// Puts all facts in one numbered list, the most important ones first.
import { reduceLogs } from "../reduce/logs.js";
import { reduceMetrics } from "../reduce/metrics.js";
import { reduceTraces } from "../reduce/traces.js";
import type { EvidenceBundle, Investigation, RawData } from "../types.js";

// A short list keeps the LLM focused, and it is cheaper.
const MAX_ITEMS = 20;

export function buildBundle(investigation: Investigation, data: RawData): EvidenceBundle {
  const facts = [
    ...(data.metrics ? reduceMetrics(data.metrics) : []),
    ...(data.logs ? reduceLogs(data.logs) : []),
    ...(data.traces ? reduceTraces(data.traces) : []),
  ];
  facts.sort((a, b) => a.rank - b.rank);

  const items = facts.slice(0, MAX_ITEMS).map(({ rank, ...fact }, index) => ({ id: `E${index + 1}`, ...fact }));
  return { investigation, items, unavailable: data.unavailable };
}
