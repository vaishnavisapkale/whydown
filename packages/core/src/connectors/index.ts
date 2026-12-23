import type { Config } from "../config.js";
import { createChangeLog, type ChangeLog } from "./changes.js";
import { createLoki, type Loki } from "./loki.js";
import { createPrometheus, type Prometheus } from "./prometheus.js";
import { createTempo, type Tempo } from "./tempo.js";

// A tool that is not in the config is undefined here.
export interface Connectors {
  prometheus?: Prometheus;
  loki?: Loki;
  tempo?: Tempo;
  changes?: ChangeLog;
}

export function createConnectors(config: Config): Connectors {
  return {
    prometheus: config.prometheus && createPrometheus(config.prometheus.url),
    loki: config.loki && createLoki(config.loki.url),
    tempo: config.tempo && createTempo(config.tempo.url),
    changes: config.changes && createChangeLog(config.changes.file),
  };
}
