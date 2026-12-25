// The main data types that move through WhyDown.
import type { Change } from "./connectors/changes.js";
import type { ErrorLogs } from "./connectors/loki.js";
import type { CallStats } from "./connectors/prometheus.js";
import type { Trace } from "./connectors/tempo.js";

// What we were asked to look into.
export interface Investigation {
  start: Date;
  end: Date;
  service?: string; // look at one service only
  trigger: string; // what started it, "manual" for now
}

// "before" is the period of the same length just before the investigation.
// It tells us what was normal.
export interface Compared<T> {
  now: T;
  before: T;
}

// Everything we fetched, before it is reduced to a short list of facts.
// A source is missing when it isn't configured or could not be read.
export interface RawData {
  metrics?: Compared<CallStats[]>;
  logs?: Compared<ErrorLogs>;
  traces?: { failed: Trace[]; slowest: Trace[] };
  changes?: Change[]; // newest first
  unavailable: { source: string; reason: string }[];
}

// One numbered fact. The report may only make claims that point to these.
export interface EvidenceItem {
  id: string; // "E1", "E2"...
  kind: "metric" | "trace" | "log" | "change";
  service: string;
  summary: string;
  numbers?: Record<string, number>; // the same numbers as in the summary, for checking claims
  statuses?: { service: string; status: string }[]; // who answered with which HTTP status
  link?: string;
}

// Everything the LLM gets to see.
export interface EvidenceBundle {
  investigation: Investigation;
  items: EvidenceItem[];
  unavailable: RawData["unavailable"];
}
