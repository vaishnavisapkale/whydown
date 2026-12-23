// Checks whether WhyDown can reach each monitoring tool and finds data in it.
import type { Connectors } from "./connectors/index.js";
import type { Connector, TimeWindow } from "./connectors/types.js";

export interface SourceCheck {
  name: string;
  url: string;
  services: string[];
  error?: string; // set when the tool could not be read
}

export async function runDoctor(connectors: Connectors, window: TimeWindow): Promise<SourceCheck[]> {
  const { prometheus, loki, tempo } = connectors;
  const all: (Connector | undefined)[] = [prometheus, loki, tempo];
  const configured = all.filter((c) => c !== undefined);

  // All checks run at the same time. A failing tool becomes a result with an
  // error, so it never stops the others.
  return Promise.all(
    configured.map(async ({ name, url, listServices }) => {
      try {
        return { name, url, services: await listServices(window) };
      } catch (err) {
        return { name, url, services: [], error: err instanceof Error ? err.message : String(err) };
      }
    }),
  );
}
