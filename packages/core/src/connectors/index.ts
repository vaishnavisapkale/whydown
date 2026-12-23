import type { Config } from "../config.js";
import { createLoki } from "./loki.js";
import { createPrometheus } from "./prometheus.js";
import { createTempo } from "./tempo.js";
import type { Connector } from "./types.js";

// Creates a connector for each tool that is listed in the config.
export function createConnectors(config: Config): Connector[] {
  const connectors: Connector[] = [];
  if (config.prometheus) connectors.push(createPrometheus(config.prometheus.url));
  if (config.loki) connectors.push(createLoki(config.loki.url));
  if (config.tempo) connectors.push(createTempo(config.tempo.url));
  return connectors;
}
