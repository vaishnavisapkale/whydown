// Tempo stores traces: the journey of one request through the services.
// Its query language is called TraceQL.
import { z } from "zod";
import { getJson, toSeconds } from "./http.js";
import type { Connector, TimeWindow } from "./types.js";

// One step of a trace.
export interface Span {
  id: string;
  parentId?: string; // the step that started this one
  service: string;
  name: string;
  kind: string; // "server" = received a request, "client" = called something, "internal"...
  target?: string; // what a client span called, such as "gateway/charge"
  startMs: number;
  durationMs: number;
  failed: boolean;
  statusCode?: string; // HTTP status, such as "503"
  error?: string; // error text, such as "connect ECONNREFUSED"
}

export interface Trace {
  id: string;
  name: string; // the first request, such as "orders POST /orders"
  start: Date;
  durationMs: number;
  spans: Span[]; // sorted by start time
}

export interface Tempo extends Connector {
  getFailedTraces(window: TimeWindow, service?: string): Promise<Trace[]>;
  getSlowestTraces(window: TimeWindow, service?: string): Promise<Trace[]>;
}

const TRACES_TO_FETCH = 2; // whole traces are big, a few examples are enough
const TRACES_TO_COMPARE = 100; // the slowest ones are picked from this many

const TagValues = z.object({ tagValues: z.array(z.object({ value: z.string() })).default([]) });

const TraceSummary = z.object({
  traceID: z.string(),
  rootServiceName: z.string().default("unknown"),
  rootTraceName: z.string().default("unknown"),
  startTimeUnixNano: z.string(),
  durationMs: z.number().default(0), // left out when it is below 1 ms
});
const SearchResult = z.object({ traces: z.array(TraceSummary).default([]) });

// Attributes look like { key: "server.address", value: { stringValue: "gateway" } }
const Attributes = z
  .array(z.object({ key: z.string(), value: z.record(z.string(), z.unknown()) }))
  .default([])
  .transform((list) => new Map(list.map(({ key, value }) => [key, String(Object.values(value)[0])])));
const FullTrace = z.object({
  batches: z.array(
    z.object({
      resource: z.object({ attributes: Attributes }),
      scopeSpans: z.array(
        z.object({
          spans: z.array(
            z.object({
              spanId: z.string(),
              parentSpanId: z.string().optional(),
              name: z.string(),
              kind: z.string().default("SPAN_KIND_INTERNAL"),
              startTimeUnixNano: z.string(),
              endTimeUnixNano: z.string(),
              attributes: Attributes,
              status: z.object({ code: z.string().optional(), message: z.string().optional() }).default({}),
            }),
          ),
        }),
      ),
    }),
  ),
});

export function createTempo(url: string): Tempo {
  // Finds traces that contain a matching incoming request ("kind = server").
  async function search(window: TimeWindow, service: string | undefined, extra: string, limit: number) {
    const filter = service ? ` && resource.service.name = ${JSON.stringify(service)}` : "";
    const answer = await getJson(url, "/api/search", {
      q: `{ kind = server${filter}${extra} }`,
      start: toSeconds(window.start),
      end: toSeconds(window.end),
      limit: String(limit),
    });
    return SearchResult.parse(answer).traces;
  }

  async function fetchTrace(summary: z.infer<typeof TraceSummary>): Promise<Trace> {
    // Tempo's search drops zeros at the start of an ID. Put them back, so that
    // the ID is the same as the trace_id in the logs.
    const id = summary.traceID.padStart(32, "0");
    const answer = FullTrace.parse(await getJson(url, `/api/traces/${id}`, {}));

    const spans: Span[] = [];
    for (const { resource, scopeSpans } of answer.batches) {
      for (const span of scopeSpans.flatMap((scope) => scope.spans)) {
        const kind = span.kind.replace("SPAN_KIND_", "").toLowerCase();
        const address = span.attributes.get("server.address");
        const startMs = Number(span.startTimeUnixNano) / 1e6;
        spans.push({
          id: span.spanId,
          parentId: span.parentSpanId || undefined,
          service: resource.attributes.get("service.name") ?? "unknown",
          name: span.name,
          kind,
          target: kind === "client" && address ? address + (span.attributes.get("url.path") ?? "") : undefined,
          startMs,
          durationMs: Number(span.endTimeUnixNano) / 1e6 - startMs,
          failed: span.status.code === "STATUS_CODE_ERROR",
          statusCode: span.attributes.get("http.response.status_code"),
          error: span.status.message || undefined,
        });
      }
    }
    spans.sort((a, b) => a.startMs - b.startMs);

    return {
      id,
      name: `${summary.rootServiceName} ${summary.rootTraceName}`,
      start: new Date(Number(summary.startTimeUnixNano) / 1e6),
      durationMs: summary.durationMs,
      spans,
    };
  }

  return {
    name: "tempo",
    url,

    async listServices({ start, end }) {
      const answer = await getJson(url, "/api/v2/search/tag/resource.service.name/values", {
        start: toSeconds(start),
        end: toSeconds(end),
        limit: "100",
      });
      return TagValues.parse(answer).tagValues.map((tag) => tag.value);
    },

    async getFailedTraces(window, service) {
      const found = await search(window, service, " && status = error", TRACES_TO_FETCH);
      return Promise.all(found.map(fetchTrace));
    },

    async getSlowestTraces(window, service) {
      // Tempo can't sort by duration, so we compare a sample and keep the slowest.
      const found = await search(window, service, "", TRACES_TO_COMPARE);
      found.sort((a, b) => b.durationMs - a.durationMs);
      return Promise.all(found.slice(0, TRACES_TO_FETCH).map(fetchTrace));
    },
  };
}
