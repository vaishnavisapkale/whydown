// Turns whole traces into facts: where did it fail, and where did the time go?
import type { Span, Trace } from "../connectors/tempo.js";
import type { RawData } from "../types.js";
import type { Fact } from "./types.js";

export function reduceTraces({ failed, slowest }: NonNullable<RawData["traces"]>): Fact[] {
  const facts = [...failed.map(whereItFailed), ...slowest.map(whereTheTimeWent)];

  // Two examples that show the same thing count as one fact.
  const seen = new Set<string>();
  const unique: Fact[] = [];
  for (const entry of facts) {
    if (!entry || seen.has(entry.key)) continue;
    seen.add(entry.key);
    unique.push(entry.fact);
  }
  return unique;
}

type KeyedFact = { key: string; fact: Fact } | undefined;

// When a call fails, every step above it fails too. So the interesting step is a
// failed one that has no failed step inside it.
function whereItFailed(trace: Trace): KeyedFact {
  const failed = trace.spans.filter((span) => span.failed);
  const deepest = failed.find((span) => !failed.some((other) => other.parentId !== undefined && isInside(other, span, trace)));
  if (!deepest) return undefined;

  const statuses = whoAnsweredWhat(trace);
  const reason = [deepest.statusCode && `status ${deepest.statusCode}`, deepest.error].filter(Boolean).join(", ");
  return {
    key: `failed ${describeStep(deepest)} ${reason}`,
    fact: {
      kind: "trace",
      service: deepest.service,
      summary:
        `Example of a failed request, ${trace.name} (trace ${trace.id}): ` +
        `the deepest failed step is "${describeStep(deepest)}"${reason ? ` with ${reason}` : ""}.` +
        (statuses.length > 0 ? ` Answers in this request: ${statuses.map((s) => `${s.service} ${s.status}`).join(", ")}.` : ""),
      statuses,
      rank: 1,
    },
  };
}

// Without this list, an LLM easily mixes up which service sent which status code.
function whoAnsweredWhat({ spans }: Trace): { service: string; status: string }[] {
  const answers = new Map<string, { service: string; status: string }>();
  for (const { kind, service, target, statusCode } of spans) {
    if (!statusCode) continue;
    // A "server" step is the service answering. A "client" step shows the answer it
    // got, which is all we know about systems that send no traces themselves.
    const who = kind === "server" ? service : kind === "client" ? target?.split("/")[0] : undefined;
    if (who) answers.set(`${who} ${statusCode}`, { service: who, status: statusCode });
  }
  return [...answers.values()];
}

// A step's own time = its duration minus the time spent in the steps inside it.
function whereTheTimeWent(trace: Trace): KeyedFact {
  let slowest: Span | undefined;
  let slowestMs = -1;
  for (const span of trace.spans) {
    const own = ownTime(span, trace.spans);
    if (own > slowestMs) [slowest, slowestMs] = [span, own];
  }
  if (!slowest) return undefined;

  const ownMs = Math.round(slowestMs);
  const totalMs = Math.round(trace.durationMs);
  const percent = totalMs > 0 ? Math.min(100, Math.round((slowestMs / totalMs) * 100)) : 100;
  return {
    key: `slow ${describeStep(slowest)}`,
    fact: {
      kind: "trace",
      service: slowest.service,
      summary:
        `One of the slowest requests, ${trace.name} (trace ${trace.id}), took ${totalMs} ms: ` +
        `${ownMs} ms of it (${percent}%) in "${describeStep(slowest)}".`,
      numbers: { totalMs, stepMs: ownMs, percent },
      rank: 2,
    },
  };
}

function describeStep({ service, kind, name, target }: Span): string {
  if (kind === "client") return `${service} calling ${target ?? "another service"} (${name})`;
  if (kind === "server") return `${service} handling ${name}`;
  return `${service}'s own code (${name})`;
}

// Is `inner` somewhere inside `outer`? Walks up from parent to parent.
function isInside(inner: Span, outer: Span, trace: Trace): boolean {
  const byId = new Map(trace.spans.map((span) => [span.id, span]));
  const visited = new Set<string>(); // protects against broken traces that form a circle
  let current: Span | undefined = inner;
  while (current?.parentId && !visited.has(current.id)) {
    if (current.parentId === outer.id) return true;
    visited.add(current.id);
    current = byId.get(current.parentId);
  }
  return false;
}

function ownTime(span: Span, spans: Span[]): number {
  const end = span.startMs + span.durationMs;
  let covered = 0;
  let coveredUntil = span.startMs;
  // Steps can run at the same time, so overlapping parts must count only once.
  // This works because spans are sorted by start time.
  for (const child of spans) {
    if (child.parentId !== span.id) continue;
    const childStart = Math.max(child.startMs, coveredUntil);
    const childEnd = Math.min(child.startMs + child.durationMs, end);
    if (childEnd > childStart) {
      covered += childEnd - childStart;
      coveredUntil = childEnd;
    }
  }
  return span.durationMs - covered;
}
