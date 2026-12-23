// The main data types that move through WhyDown.
import type { ErrorLogs } from "./connectors/loki.js";
import type { RouteStats } from "./connectors/prometheus.js";
import type { Trace } from "./connectors/tempo.js";

// What we were asked to look into.
export interface Investigation {
  start: Date;
  end: Date;
  service?: string; // look at one service only
  trigger: string; // what started it, "manual" for now
}

// Everything we fetched, before it is reduced to a short list of facts (step 3).
// A source is missing when it isn't configured or could not be read.
export interface RawData {
  metrics?: RouteStats[];
  logs?: ErrorLogs;
  traces?: { failed: Trace[]; slowest: Trace[] };
  unavailable: { source: string; reason: string }[];
}
