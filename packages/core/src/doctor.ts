// Checks whether WhyDown can reach each monitoring tool and finds data in it.
import type { Connector, TimeWindow } from "./connectors/types.js";

export interface SourceCheck {
  name: string;
  url: string;
  services: string[];
  error?: string; // set when the tool could not be read
}

export async function runDoctor(connectors: Connector[], window: TimeWindow): Promise<SourceCheck[]> {
  // All checks run at the same time. A failing tool becomes a result with an
  // error, so it never stops the others.
  return Promise.all(
    connectors.map(async ({ name, url, listServices }) => {
      try {
        return { name, url, services: await listServices(window) };
      } catch (err) {
        return { name, url, services: [], error: err instanceof Error ? err.message : String(err) };
      }
    }),
  );
}
