// The logger used by the demo services. It writes JSON lines to the terminal.
//
// OpenTelemetry wraps pino (see tracing.ts) and does two more things for us:
//   1. adds the current trace_id to every line, so a log leads to its trace
//   2. sends every line to Loki through OTLP
import pino from "pino";

export const logger = pino({
  base: undefined, // leave out pid and hostname, we don't need them
});
