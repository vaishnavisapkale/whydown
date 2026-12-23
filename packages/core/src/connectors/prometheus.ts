// Prometheus stores metrics: numbers over time, such as requests per second.
import { z } from "zod";
import { getJson, toSeconds } from "./http.js";
import type { Connector } from "./types.js";

// We check the shape of every answer, so a surprise fails here with a clear error.
const LabelValues = z.object({ data: z.array(z.string()) });

export function createPrometheus(url: string): Connector {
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
  };
}
