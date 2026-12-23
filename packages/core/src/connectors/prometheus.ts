// Prometheus stores metrics: numbers over time, such as requests per second.
// Its query language is called PromQL.
import { z } from "zod";
import { getJson, toSeconds } from "./http.js";
import type { Connector, TimeWindow } from "./types.js";

// Traffic of one route (such as "/orders") during the period.
export interface RouteStats {
  service: string;
  route: string;
  requests: number;
  errors: number; // answers with a 5xx status
  p95Ms?: number; // 95% of the requests were at least this fast
}

export interface Prometheus extends Connector {
  getRouteStats(window: TimeWindow, service?: string): Promise<RouteStats[]>;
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

const MAX_ROUTES = 100;

// The standard OpenTelemetry metric: how long each incoming HTTP request took.
const METRIC = "http_server_request_duration_seconds";

export function createPrometheus(url: string): Prometheus {
  // Runs one PromQL query and returns a value for each service + route.
  async function queryByRoute(promql: string, end: Date): Promise<Map<string, number>> {
    const answer = await getJson(url, "/api/v1/query", {
      query: promql,
      time: toSeconds(end),
      timeout: "10s",
      limit: String(MAX_ROUTES),
    });
    const values = new Map<string, number>();
    for (const { metric, value } of QueryResult.parse(answer).data.result) {
      values.set(JSON.stringify([metric.service_name, metric.http_route]), Number(value[1]));
    }
    return values;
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

    async getRouteStats({ start, end }, service) {
      // Example of the finished filter: {http_route!="",service_name="orders"}[900s]
      const seconds = Math.round((end.getTime() - start.getTime()) / 1000);
      const filter = `http_route!=""${service ? `,service_name=${JSON.stringify(service)}` : ""}`;
      const by = "service_name, http_route";

      // increase() = how much a counter grew during the period. Prometheus
      // estimates it from samples, so the numbers are close but not exact.
      const [requests, errors, p95] = await Promise.all([
        queryByRoute(`sum by (${by}) (increase(${METRIC}_count{${filter}}[${seconds}s]))`, end),
        queryByRoute(
          `sum by (${by}) (increase(${METRIC}_count{${filter},http_response_status_code=~"5.."}[${seconds}s]))`,
          end,
        ),
        queryByRoute(
          `histogram_quantile(0.95, sum by (le, ${by}) (increase(${METRIC}_bucket{${filter}}[${seconds}s])))`,
          end,
        ),
      ]);

      const stats: RouteStats[] = [];
      for (const [key, count] of requests) {
        if (Math.round(count) === 0) continue; // no traffic during this period
        const [service, route] = JSON.parse(key) as [string, string];
        const seconds = p95.get(key);
        stats.push({
          service,
          route,
          requests: Math.round(count),
          errors: Math.round(errors.get(key) ?? 0),
          // Also an estimate: requests are counted in groups such as "1 s to 2.5 s".
          // Prometheus answers "NaN" when it can't calculate a p95.
          p95Ms: seconds !== undefined && Number.isFinite(seconds) ? Math.round(seconds * 1000) : undefined,
        });
      }
      return stats;
    },
  };
}
