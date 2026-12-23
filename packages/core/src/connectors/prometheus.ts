// Prometheus stores metrics: numbers over time, such as requests per second.
// Its query language is called PromQL.
import { z } from "zod";
import { getJson, toSeconds } from "./http.js";
import type { Connector, TimeWindow } from "./types.js";

// How one kind of call went during the period.
export interface CallStats {
  service: string;
  // incoming = requests the service received, outgoing = HTTP calls it made,
  // database = queries it sent
  kind: "incoming" | "outgoing" | "database";
  name: string; // "/orders", "gateway" or "INSERT postgres"
  calls: number;
  errors: number;
  avgMs: number;
}

export interface Prometheus extends Connector {
  getCallStats(window: TimeWindow, service?: string): Promise<CallStats[]>;
}

// We check the shape of every answer, so a surprise fails here with a clear error.
const LabelValues = z.object({ data: z.array(z.string()) });
const QueryResult = z.object({
  data: z.object({
    result: z.array(
      z.object({
        metric: z.record(z.string(), z.string()),
        value: z.tuple([z.number(), z.string()]), // [time, value]
      }),
    ),
  }),
});

const MAX_SERIES = 100;

// The standard OpenTelemetry metrics. For each one: which labels name the call,
// which calls to look at, and which of those count as an error.
const SOURCES = [
  {
    kind: "incoming",
    metric: "http_server_request_duration_seconds",
    labels: ["http_route"],
    only: 'http_route!=""',
    errors: 'http_response_status_code=~"5.."',
  },
  {
    kind: "outgoing",
    metric: "http_client_request_duration_seconds",
    labels: ["server_address"],
    // 4317 and 4318 are the ports for sending telemetry, not part of the app's work.
    only: 'server_port!~"4317|4318"',
    errors: 'error_type!=""',
  },
  {
    kind: "database",
    metric: "db_client_operation_duration_seconds",
    labels: ["db_operation_name", "server_address"],
    only: 'db_operation_name!=""',
    errors: 'error_type!=""',
  },
] as const;

export function createPrometheus(url: string): Prometheus {
  // Runs one PromQL query. Returns a number for each combination of labels.
  async function query(promql: string, labels: string[], end: Date): Promise<Map<string, number>> {
    const answer = await getJson(url, "/api/v1/query", {
      query: promql,
      time: toSeconds(end),
      timeout: "10s",
      limit: String(MAX_SERIES),
    });
    const { result } = QueryResult.parse(answer).data;
    return new Map(
      result.map(({ metric, value }) => [JSON.stringify(labels.map((l) => metric[l] ?? "")), Number(value[1])]),
    );
  }

  return {
    name: "prometheus",
    url,

    async listServices({ start, end }) {
      const answer = await getJson(url, "/api/v1/label/service_name/values", {
        start: toSeconds(start),
        end: toSeconds(end),
        limit: "100",
      });
      return LabelValues.parse(answer).data;
    },

    async getCallStats({ start, end }, service) {
      const seconds = Math.round((end.getTime() - start.getTime()) / 1000);
      const serviceFilter = service ? `,service_name=${JSON.stringify(service)}` : "";

      const perSource = await Promise.all(
        SOURCES.map(async ({ kind, metric, labels, only, errors }) => {
          const by = ["service_name", ...labels];
          // increase() = how much a counter grew during the period. Prometheus
          // estimates it from samples, so counts are close but not exact.
          const grew = (name: string, extra = "") =>
            query(
              `sum by (${by.join(", ")}) (increase(${name}{${only}${serviceFilter}${extra}}[${seconds}s]))`,
              by,
              end,
            );
          const [calls, failed, totalSeconds] = await Promise.all([
            grew(`${metric}_count`),
            grew(`${metric}_count`, `,${errors}`),
            grew(`${metric}_sum`),
          ]);

          const stats: CallStats[] = [];
          for (const [key, count] of calls) {
            if (Math.round(count) === 0) continue; // not used during this period
            const [service, ...names] = JSON.parse(key) as string[];
            stats.push({
              service,
              kind,
              name: names.filter(Boolean).join(" "),
              calls: Math.round(count),
              errors: Math.round(failed.get(key) ?? 0),
              avgMs: Math.round(((totalSeconds.get(key) ?? 0) / count) * 1000),
            });
          }
          return stats;
        }),
      );
      return perSource.flat();
    },
  };
}
