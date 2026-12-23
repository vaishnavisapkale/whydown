// Loki stores logs: lines of text, grouped by labels such as service_name.
import { z } from "zod";
import { getJson, toSeconds } from "./http.js";
import type { Connector } from "./types.js";

// Loki leaves "data" out when it has nothing to show.
const LabelValues = z.object({ data: z.array(z.string()).default([]) });

export function createLoki(url: string): Connector {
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
  };
}
