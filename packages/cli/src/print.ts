// Prints the facts, and with --raw also the data behind them.
import type { CallStats, ErrorLogs, EvidenceBundle, RawData, Report, Span, Trace } from "@whydown/core";

const LOG_LINES_TO_PRINT = 5;

const clock = (date: Date) => date.toLocaleTimeString("en-GB"); // 24-hour clock

export function printBundle({ investigation, items, unavailable }: EvidenceBundle) {
  const { start, end, service } = investigation;
  const before = new Date(start.getTime() - (end.getTime() - start.getTime()));
  console.log(`\nPeriod: ${clock(start)} to ${clock(end)}${service ? `, service: ${service}` : ""}`);
  console.log(`Compared with "before": ${clock(before)} to ${clock(start)}`);

  console.log("\nFACTS");
  if (items.length === 0) console.log("  none");
  for (const { id, kind, summary } of items) console.log(`  ${id.padEnd(4)}${kind.padEnd(8)}${summary}`);

  if (unavailable.length > 0) {
    console.log("\nCOULD NOT READ");
    for (const { source, reason } of unavailable) console.log(`  ${source}: ${reason}`);
  }
}

export function printReport(report: Report) {
  const { status, suspect, summary, claims, notTheCause, nextSteps, confidence } = report;
  console.log(`\nREPORT (not checked yet)`);
  console.log(`  ${status === "root_cause_found" ? "Likely cause found" : "No clear cause found"}`);
  console.log(`  Suspect: ${suspect ?? "none"}   Confidence: ${Math.round(confidence * 100)}%`);
  console.log(`  ${summary}`);

  const printClaims = (title: string, list: Report["claims"]) => {
    if (list.length === 0) return;
    console.log(`\n  ${title}`);
    for (const { text, evidence } of list) console.log(`  - ${text} [${evidence.join(", ")}]`);
  };
  printClaims("What happened:", claims);
  printClaims("Not the cause:", notTheCause);

  if (nextSteps.length > 0) {
    console.log("\n  Next steps:");
    nextSteps.forEach((step, index) => console.log(`  ${index + 1}. ${step}`));
  }
}

export function printRawData({ metrics, logs, traces }: RawData) {
  if (metrics) {
    printCalls("CALLS NOW (Prometheus)", metrics.now);
    printCalls("CALLS BEFORE (Prometheus)", metrics.before);
  }
  if (logs) printLogs(logs.now);
  if (traces) {
    printTraces("FAILED REQUESTS, examples (Tempo)", traces.failed);
    printTraces("SLOWEST REQUESTS, examples (Tempo)", traces.slowest);
  }
}

function printCalls(title: string, stats: CallStats[]) {
  console.log(`\n${title}`);
  if (stats.length === 0) return console.log("  none");
  console.log(`  ${"service".padEnd(12)}${"kind".padEnd(10)}${"name".padEnd(20)}${"calls".padStart(7)}${"errors".padStart(8)}${"average".padStart(10)}`);
  for (const { service, kind, name, calls, errors, avgMs } of stats) {
    console.log(`  ${service.padEnd(12)}${kind.padEnd(10)}${name.padEnd(20)}${String(calls).padStart(7)}${String(errors).padStart(8)}${`${avgMs} ms`.padStart(10)}`);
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
