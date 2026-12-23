# WhyDown

Open-source CLI that investigates production incidents: it reads metrics, logs and traces,
reduces them to ~20 numbered facts, asks an LLM what broke and why, verifies every claim,
and prints a report with evidence. Read-only. No changes to the monitored app's code.

I am learning: keep code simple and commented, explain changes in plain words,
work in small steps, and stop after each step so I can review.

## Stack
- TypeScript, Node.js 20+, pnpm 10 workspace, ESM (demo services: CommonJS, simpler with OpenTelemetry)
- Zod for config, schemas and LLM output
- Demo services: Express + OpenTelemetry Node SDK (auto-instrumentation) + pino
- Telemetry backend: `grafana/otel-lgtm` in Docker (Grafana :3000, OTLP :4317/:4318,
  Prometheus :9090, Loki :3100, Tempo :3200)
- LLM: provider interface with `openai-compatible` (OpenAI and Ollama) and `anthropic`.
  Develop with Ollama (free).
- History: SQLite (better-sqlite3). Tests: Vitest.

## Repo layout
```
packages/core/      engine: config, connectors/, collect/, reduce/, bundle/, llm/, analyze/,
                    verify/, report/, store/, types.ts, investigate.ts
packages/cli/       `whydown` command (investigate, history, show, doctor)
demo/orders/        Express service, calls payments
demo/payments/      Express service, uses Postgres and calls the gateway
demo/gateway/       fake external payment gateway, sends no telemetry on purpose
demo/shared/        tracing.ts, logger, chaos middleware
demo/load/          load generator
evals/              scenarios.yaml + run.ts
docker-compose.yml  otel-lgtm + postgres + demo services
```

## Pipeline (packages/core/investigate.ts)
collect → reduce → bundle → analyze (only LLM step) → verify → report + save

## Key types (packages/core/types.ts)
- Investigation { start, end, service?, trigger }
- EvidenceItem { id "E1", kind metric|trace|log|change, service, summary, numbers?, link? }
- EvidenceBundle { investigation, items, unavailable }
- Report (Zod): status root_cause_found|no_clear_cause, suspect, summary,
  claims[{text, evidence[] (E-ids, min 1)}], notTheCause[], nextSteps[] (max 3), confidence 0–1
- VerifiedReport = Report + claimChecks[{claim, ok, reason?}]

## Rules
- Connectors are read-only; every query has a time window, a limit and a timeout.
- A failed source never fails the run: record it in `unavailable`.
- Redact secrets/PII before anything goes to the LLM.
- Never put secrets in files; the API key comes from an env var (WHYDOWN_LLM_KEY).
- Ports: Grafana uses 3000, so demo services use 3001+.