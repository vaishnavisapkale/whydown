// Tests the real queries against a fake server that gives fixed answers.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { collect } from "../src/collect/collect.js";
import { createConnectors } from "../src/connectors/index.js";
import { parseDuration } from "../src/time.js";

const investigation = { start: new Date(1_000_000), end: new Date(1_900_000), trigger: "manual" };

let server: Server;
let url: string;
let requests: { method?: string; path: string; params: URLSearchParams }[] = [];

// Prometheus: 100 requests, 7 errors, 20 seconds in total. No outgoing calls.
function prometheusAnswer(query: string) {
  if (!query.includes("http_server")) return { data: { result: [] } };
  const value = query.includes("_sum") ? "20" : query.includes("5..") ? "7.2" : "100.4";
  return { data: { result: [{ metric: { service_name: "orders", http_route: "/orders" }, value: [1900, value] }] } };
}

const lokiLines = {
  data: {
    result: [
      { stream: { service_name: "orders" }, values: [["1500000000000", "older"]] },
      {
        stream: { service_name: "payments", exception_message: "boom", trace_id: "abc" },
        values: [["1600000000000", "newer"]],
      },
    ],
  },
};
const lokiCounts = { data: { result: [{ metric: { service_name: "payments" }, value: [1900, "321"] }] } };

const summary = (traceID: string, durationMs: number) => ({
  traceID,
  rootServiceName: "orders",
  rootTraceName: "POST /orders",
  startTimeUnixNano: "1500000000000",
  durationMs,
});
const fullTrace = {
  batches: [
    {
      resource: { attributes: [{ key: "service.name", value: { stringValue: "payments" } }] },
      scopeSpans: [
        {
          spans: [
            {
              spanId: "b",
              parentSpanId: "a",
              name: "POST",
              kind: "SPAN_KIND_CLIENT",
              startTimeUnixNano: "1500000000000",
              endTimeUnixNano: "1500250000000",
              attributes: [
                { key: "server.address", value: { stringValue: "gateway" } },
                { key: "url.path", value: { stringValue: "/charge" } },
                { key: "http.response.status_code", value: { intValue: "503" } },
              ],
              status: { code: "STATUS_CODE_ERROR" },
            },
          ],
        },
      ],
    },
  ],
};

beforeAll(async () => {
  server = createServer((req, res) => {
    const { pathname, searchParams } = new URL(req.url!, "http://fake");
    requests.push({ method: req.method, path: pathname, params: searchParams });
    const send = (body: unknown) => res.end(JSON.stringify(body));
    if (pathname === "/api/v1/query") return send(prometheusAnswer(searchParams.get("query")!));
    if (pathname === "/loki/api/v1/query_range") return send(lokiLines);
    if (pathname === "/loki/api/v1/query") return send(lokiCounts);
    if (pathname === "/api/search") return send({ traces: [summary("1", 5), summary("2", 900), summary("3", 300)] });
    if (pathname.startsWith("/api/traces/")) return send(fullTrace);
    res.writeHead(500).end("broken");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  requests = [];
});

test("collects metrics, logs and traces", async () => {
  const connectors = createConnectors({ prometheus: { url }, loki: { url }, tempo: { url } });
  const data = await collect(connectors, investigation);

  expect(data.unavailable).toEqual([{ source: "changes", reason: "not in the config" }]);
  expect(data.metrics!.now).toEqual([
    { service: "orders", kind: "incoming", name: "/orders", calls: 100, errors: 7, avgMs: 199 },
  ]);

  expect(data.logs!.now.totals).toEqual([{ service: "payments", count: 321 }]);
  expect(data.logs!.now.latest.map((line) => line.message)).toEqual(["newer", "older"]);
  expect(data.logs!.now.latest[0]).toMatchObject({ service: "payments", exception: "boom", traceId: "abc" });

  // The slowest traces come first, and their IDs have the full 32 characters.
  expect(data.traces!.slowest.map((trace) => trace.durationMs)).toEqual([900, 300]);
  expect(data.traces!.slowest[0].id).toBe("2".padStart(32, "0"));
  expect(data.traces!.slowest[0].spans[0]).toMatchObject({
    service: "payments",
    kind: "client",
    target: "gateway/charge",
    durationMs: 250,
    failed: true,
    statusCode: "503",
  });
});

test("every query is read-only and has a time and a limit", async () => {
  const connectors = createConnectors({ prometheus: { url }, loki: { url }, tempo: { url } });
  await collect(connectors, { ...investigation, service: 'a"b' });

  expect(requests.every((request) => request.method === "GET")).toBe(true);
  const queries = requests.filter((request) => !request.path.startsWith("/api/traces/"));
  // 9 for Prometheus and 2 for Loki, each for "now" and "before", and 2 for Tempo.
  expect(queries).toHaveLength(24);
  const ends = queries.map(({ params }) => params.get("end") ?? params.get("time"));
  // "before" ends where the investigated period starts.
  expect(ends.filter((end) => end === "1900")).toHaveLength(13);
  expect(ends.filter((end) => end === "1000")).toHaveLength(11);
  for (const { params } of queries) {
    expect(Number(params.get("limit"))).toBeGreaterThan(0);
    // The service name is escaped, so a quote can't change the query.
    expect(params.get("query") ?? params.get("q")).toContain('"a\\"b"');
  }
});

test("a broken or missing tool is reported and does not stop the others", async () => {
  const connectors = createConnectors({ prometheus: { url: `${url}/broken` }, loki: { url } });
  const data = await collect(connectors, investigation);

  expect(data.metrics).toBeUndefined();
  expect(data.logs!.now.totals).toHaveLength(1);
  expect(data.unavailable).toHaveLength(3);
  expect(data.unavailable).toContainEqual({ source: "tempo", reason: "not in the config" });
  expect(data.unavailable).toContainEqual({ source: "prometheus", reason: "answered with status 500: broken" });
});

test("reads periods such as 15m", () => {
  expect(parseDuration("30s")).toBe(30_000);
  expect(parseDuration("15m")).toBe(900_000);
  expect(parseDuration("24h")).toBe(86_400_000);
  for (const bad of ["", "15", "m", "-5m", "1.5h", "0m", "25h", "15 m"]) {
    expect(() => parseDuration(bad), bad).toThrow();
  }
});
