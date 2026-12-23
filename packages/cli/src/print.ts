// Prints the raw data in a readable way. In step 4 a real report replaces this.
import type { ErrorLogs, Investigation, RawData, RouteStats, Span, Trace } from "@whydown/core";

const LOG_LINES_TO_PRINT = 5;

const clock = (date: Date) => date.toLocaleTimeString("en-GB"); // 24-hour clock

export function printRawData({ start, end, service }: Investigation, data: RawData) {
  console.log(`Period: ${clock(start)} to ${clock(end)}${service ? `, service: ${service}` : ""}`);
  if (data.metrics) printMetrics(data.metrics);
  if (data.logs) printLogs(data.logs);
  if (data.traces) {
    printTraces("FAILED REQUESTS, examples (Tempo)", data.traces.failed);
    printTraces("SLOWEST REQUESTS, examples (Tempo)", data.traces.slowest);
  }
  if (data.unavailable.length > 0) {
    console.log("\nCOULD NOT READ");
    for (const { source, reason } of data.unavailable) console.log(`  ${source}: ${reason}`);
  }
}

function printMetrics(stats: RouteStats[]) {
  console.log("\nREQUESTS, estimated (Prometheus)");
  if (stats.length === 0) return console.log("  none");
  console.log(`  ${"service".padEnd(12)}${"route".padEnd(16)}${"requests".padStart(9)}${"errors".padStart(14)}${"p95".padStart(10)}`);
  for (const { service, route, requests, errors, p95Ms } of stats) {
    const errorText = `${errors} (${Math.round((errors / requests) * 100)}%)`;
    const p95Text = p95Ms === undefined ? "-" : `${p95Ms} ms`;
    console.log(`  ${service.padEnd(12)}${route.padEnd(16)}${String(requests).padStart(9)}${errorText.padStart(14)}${p95Text.padStart(10)}`);
  }
}

function printLogs({ totals, latest }: ErrorLogs) {
  console.log("\nERROR LOGS (Loki)");
  if (totals.length === 0 && latest.length === 0) return console.log("  none");
  console.log(`  total: ${totals.map((t) => `${t.service} ${t.count}`).join(", ")}`);
  console.log("  latest:");
  for (const line of latest.slice(0, LOG_LINES_TO_PRINT)) {
    console.log(`  ${clock(line.time)}  ${line.service}: ${line.message}${line.exception ? ` | ${line.exception}` : ""}`);
  }
}

function printTraces(title: string, traces: Trace[]) {
  console.log(`\n${title}`);
  if (traces.length === 0) return console.log("  none");
  for (const trace of traces) {
    console.log(`  ${clock(trace.start)}  ${trace.name}  ${trace.durationMs} ms  trace ${trace.id}`);
    printSpans(trace.spans, undefined, 2);
  }
}

// Prints the steps as a tree. A function that calls itself fits well here,
// because every step can have smaller steps inside it.
function printSpans(spans: Span[], parentId: string | undefined, depth: number) {
  const ids = new Set(spans.map((span) => span.id));
  for (const span of spans) {
    // A step whose parent is missing from the trace is shown at the top.
    const parent = span.parentId && ids.has(span.parentId) ? span.parentId : undefined;
    if (parent !== parentId) continue;

    // "internal" steps are details inside Express. Skip them, but not their children.
    const visible = span.kind !== "internal";
    if (visible) {
      const name = span.target ? `${span.name} -> ${span.target}` : span.name;
      const failure = span.failed ? `  FAILED ${[span.statusCode, span.error].filter(Boolean).join(" ")}` : "";
      console.log(`${"  ".repeat(depth)}${span.service}: ${name}  ${Math.round(span.durationMs)} ms${failure}`);
    }
    printSpans(spans, span.id, visible ? depth + 1 : depth);
  }
}
