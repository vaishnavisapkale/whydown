// Tempo stores traces: the journey of one request through the services.
import { z } from "zod";
import { getJson, toSeconds } from "./http.js";
import type { Connector } from "./types.js";

const TagValues = z.object({ tagValues: z.array(z.object({ value: z.string() })).default([]) });

export function createTempo(url: string): Connector {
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
  };
}
