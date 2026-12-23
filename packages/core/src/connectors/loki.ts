// Loki stores logs: lines of text, grouped by labels such as service_name.
// Its query language is called LogQL.
import { z } from "zod";
import { getJson, toSeconds } from "./http.js";
import type { Connector, TimeWindow } from "./types.js";

export interface LogLine {
  time: Date;
  service: string;
  message: string;
  exception?: string; // the error message, when the app logged an error object
  traceId?: string; // leads to the trace of the same request
}

export interface ErrorLogs {
  totals: { service: string; count: number }[]; // all error lines in the period
  latest: LogLine[]; // only the newest ones, there can be thousands
}

export interface Loki extends Connector {
  getErrorLogs(window: TimeWindow, service?: string): Promise<ErrorLogs>;
}

const MAX_LINES = 200;

// Loki leaves "data" out when it has nothing to show.
const LabelValues = z.object({ data: z.array(z.string()).default([]) });
const Labels = z.record(z.string(), z.string());
const Lines = z.object({
  data: z.object({
    result: z.array(z.object({ stream: Labels, values: z.array(z.tuple([z.string(), z.string()])) })),
  }),
});
const Counts = z.object({
  data: z.object({
    result: z.array(z.object({ metric: Labels, value: z.tuple([z.number(), z.string()]) })),
  }),
});

export function createLoki(url: string): Loki {
  return {
    name: "loki",
    url,

    async listServices({ start, end }) {
      // This Loki endpoint has no "limit" option, so we cut the list ourselves.
      const answer = await getJson(url, "/loki/api/v1/label/service_name/values", {
        start: toSeconds(start),
        end: toSeconds(end),
      });
      return LabelValues.parse(answer).data.slice(0, 100);
    },

    async getErrorLogs({ start, end }, service) {
      const seconds = Math.round((end.getTime() - start.getTime()) / 1000);
      const services = service ? `service_name=${JSON.stringify(service)}` : `service_name=~".+"`;
      const errors = `{${services}} | detected_level=~"error|critical|fatal"`;

      const [lines, counts] = await Promise.all([
        getJson(url, "/loki/api/v1/query_range", {
          query: errors,
          start: toSeconds(start),
          end: toSeconds(end),
          limit: String(MAX_LINES),
          direction: "backward", // newest first
        }),
        getJson(url, "/loki/api/v1/query", {
          query: `sum by (service_name) (count_over_time(${errors} [${seconds}s]))`,
          time: toSeconds(end),
          limit: "100",
        }),
      ]);

      const latest: LogLine[] = [];
      for (const { stream, values } of Lines.parse(lines).data.result) {
        for (const [nanoseconds, message] of values) {
          latest.push({
            time: new Date(Number(nanoseconds) / 1e6),
            service: stream.service_name ?? "unknown",
            message,
            exception: stream.exception_message,
            traceId: stream.trace_id,
          });
        }
      }
      latest.sort((a, b) => b.time.getTime() - a.time.getTime());

      const totals = Counts.parse(counts).data.result.map(({ metric, value }) => ({
        service: metric.service_name ?? "unknown",
        count: Number(value[1]),
      }));
      return { totals, latest };
    },
  };
}
