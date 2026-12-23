// Starts OpenTelemetry. Each service must import this file FIRST:
//
//   import "@demo/shared/tracing";
//
// Auto-instrumentation works by wrapping libraries (express, pg, pino...) at the
// moment they are loaded. A library loaded before this file is not wrapped.
//
// Where the data goes and which service it belongs to is set by environment
// variables in docker-compose.yml (OTEL_SERVICE_NAME, OTEL_EXPORTER_OTLP_ENDPOINT...).
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { NodeSDK } from "@opentelemetry/sdk-node";

const sdk = new NodeSDK({
  instrumentations: [
    getNodeAutoInstrumentations({
      // Low-level network steps. Switched off to keep traces easy to read.
      "@opentelemetry/instrumentation-net": { enabled: false },
      "@opentelemetry/instrumentation-dns": { enabled: false },
      // Leave the chaos switches out of the telemetry, see chaos.ts.
      "@opentelemetry/instrumentation-http": {
        ignoreIncomingRequestHook: (req) => req.url?.startsWith("/chaos") ?? false,
      },
      // Records the same steps as the express instrumentation, so we'd see them twice.
      "@opentelemetry/instrumentation-router": { enabled: false },
    }),
  ],
});

sdk.start();

// Telemetry is sent in batches. When Docker stops the container (SIGTERM),
// send what is still waiting before exiting.
process.once("SIGTERM", () => {
  sdk
    .shutdown()
    .catch((err) => console.error("could not send the last telemetry:", err))
    .finally(() => process.exit(0));
});
