// First step of the pipeline: fetch the raw data from all tools at the same time.
import type { Connectors } from "../connectors/index.js";
import type { TimeWindow } from "../connectors/types.js";
import type { Compared, Investigation, RawData } from "../types.js";

export async function collect(connectors: Connectors, investigation: Investigation): Promise<RawData> {
  const { service } = investigation;
  const { prometheus, loki, tempo } = connectors;
  const unavailable: RawData["unavailable"] = [];

  // The period of the same length just before, to see what was normal.
  const lengthMs = investigation.end.getTime() - investigation.start.getTime();
  const before = { start: new Date(investigation.start.getTime() - lengthMs), end: investigation.start };

  async function compare<T>(fetchData: (window: TimeWindow) => Promise<T>): Promise<Compared<T>> {
    const [nowData, beforeData] = await Promise.all([fetchData(investigation), fetchData(before)]);
    return { now: nowData, before: beforeData };
  }

  // Runs one source. If it is missing or fails, we write down why and go on.
  async function attempt<T>(source: string, fetchData: (() => Promise<T>) | undefined): Promise<T | undefined> {
    if (!fetchData) {
      unavailable.push({ source, reason: "not in the config" });
      return undefined;
    }
    try {
      return await fetchData();
    } catch (err) {
      unavailable.push({ source, reason: err instanceof Error ? err.message : String(err) });
      return undefined;
    }
  }

  const [metrics, logs, traces] = await Promise.all([
    attempt("prometheus", prometheus && (() => compare((window) => prometheus.getCallStats(window, service)))),
    attempt("loki", loki && (() => compare((window) => loki.getErrorLogs(window, service)))),
    attempt(
      "tempo",
      tempo &&
        (async () => {
          const [failed, slowest] = await Promise.all([
            tempo.getFailedTraces(investigation, service),
            tempo.getSlowestTraces(investigation, service),
          ]);
          return { failed, slowest };
        }),
    ),
  ]);
  return { metrics, logs, traces, unavailable };
}
