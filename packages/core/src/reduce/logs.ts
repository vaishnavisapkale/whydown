// Turns error logs into facts: the same message 1000 times becomes one fact.
import type { ErrorLogs, LogLine } from "../connectors/loki.js";
import { redact } from "../redact/redact.js";
import type { Compared } from "../types.js";
import type { Fact } from "./types.js";

const MAX_FACTS = 5;
const MAX_TEXT = 300; // some error messages are very long

export function reduceLogs({ now, before }: Compared<ErrorLogs>): Fact[] {
  if (now.latest.length === 0) {
    return [{ kind: "log", service: "all", summary: "No error logs in this period.", rank: 3 }];
  }

  const groups = new Map<string, LogLine[]>();
  for (const line of now.latest) {
    const key = describe(line);
    groups.set(key, [...(groups.get(key) ?? []), line]);
  }
  const seenBefore = new Set(before.latest.map(describe));

  // We only have the newest lines, so say so when there were more.
  const total = now.totals.reduce((sum, t) => sum + t.count, 0);
  const sample = total > now.latest.length ? ` in the newest ${now.latest.length} error lines` : "";

  return [...groups]
    .sort(([, a], [, b]) => b.length - a.length)
    .slice(0, MAX_FACTS)
    .map(([text, lines]) => {
      const { service } = lines[0];
      const count = (logs: ErrorLogs) => logs.totals.find((t) => t.service === service)?.count ?? 0;
      const summary =
        `${text}: seen ${lines.length}x${sample}. ` +
        (seenBefore.has(text) ? "Also seen in the period before. " : "") +
        `All error lines from ${service}: ${count(now)}, before: ${count(before)}.`;
      return {
        kind: "log",
        service,
        summary,
        numbers: { lines: lines.length, serviceErrors: count(now), serviceErrorsBefore: count(before) },
        rank: 1,
      };
    });
}

function describe({ service, message, exception }: LogLine): string {
  const text = `${service} logged "${message}"${exception ? ` (${exception})` : ""}`;
  // Redact before cutting: half a password would no longer be recognised as one.
  // The first cut only keeps extremely long lines from slowing us down.
  return withoutIds(redact(text.slice(0, 5000))).slice(0, MAX_TEXT);
}

// "order 8f3a... failed" is different for every order. Replacing the ID makes the
// lines equal, so they can be counted. Short numbers stay: 503 is useful.
function withoutIds(text: string): string {
  return text
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>")
    .replace(/\b[0-9a-f]{16,}\b/gi, "<id>")
    .replace(/\b\d{6,}\b/g, "<number>");
}
