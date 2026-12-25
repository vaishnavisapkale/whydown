// Puts all facts in one numbered list, the most important ones first.
import { redact } from "../redact/redact.js";
import { reduceChanges } from "../reduce/changes.js";
import { reduceLogs } from "../reduce/logs.js";
import { reduceMetrics } from "../reduce/metrics.js";
import { reduceTraces } from "../reduce/traces.js";
import type { EvidenceBundle, Investigation, RawData } from "../types.js";

// A short list keeps the LLM focused, and it is cheaper. The reducers together
// make at most 20 facts (8 metrics + 5 logs + 4 traces + 3 changes).
const MAX_ITEMS = 20;

export function buildBundle(investigation: Investigation, data: RawData): EvidenceBundle {
  const facts = [
    ...(data.metrics ? reduceMetrics(data.metrics) : []),
    ...(data.logs ? reduceLogs(data.logs) : []),
    ...(data.traces ? reduceTraces(data.traces) : []),
    ...(data.changes ? reduceChanges(data.changes, investigation) : []),
  ];
  facts.sort((a, b) => a.rank - b.rank);

  // Everything that goes into the bundle passes through redact().
  const items = facts.slice(0, MAX_ITEMS).map(({ rank, ...fact }, index) => ({
    id: `E${index + 1}`,
    ...fact,
    service: redact(fact.service),
    summary: withoutControlCharacters(redact(fact.summary)),
  }));
  const unavailable = data.unavailable.map(({ source, reason }) => ({ source, reason: redact(reason) }));
  return { investigation, items, unavailable };
}

// Log text can contain invisible characters that change colours or hide text in a
// terminal, so they are replaced by a space.
function withoutControlCharacters(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ");
}
