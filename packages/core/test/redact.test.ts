import { expect, test } from "vitest";
import { buildBundle } from "../src/bundle/bundle.js";
import { redact } from "../src/redact/redact.js";

// Fake secrets, put together from two parts so that secret scanners don't
// mistake this test file for a real leak.
const fake = (prefix: string, rest: string) => prefix + rest;

test.each([
  ["connect postgres://shop:hunter2@db:5432/shop", "hunter2"],
  ["Authorization: Bearer abcdef123456", "abcdef123456"],
  ['{"password":"my secret words"}', "secret words"],
  ['body: {\\"password\\":\\"my secret words\\"}', "secret words"], // JSON inside JSON
  ["DB_PASSWORD=hunter2 failed", "hunter2"],
  ["apiKey: 'hunter2'", "hunter2"],
  ["/login?token=hunter2&page=1", "hunter2"],
  ["Cookie: session=hunter2; theme=dark", "hunter2"],
  [`bad key ${fake("sk-", "proj-abcdefghij1234567890")}`, "abcdefghij"],
  [`bad key ${fake("ghp_", "abcdefghij1234567890")}`, "abcdefghij"],
  [`bad key ${fake("AKIA", "ABCDEFGHIJ123456")}`, "ABCDEFGHIJ"],
  [`jwt ${fake("eyJ", "hbGciOi.eyJzdWIi.c2lnbmF0dXJl")}`, "hbGciOi"],
  [`${fake("-----BEGIN RSA ", "PRIVATE KEY-----")}\nMIIabc`, "MIIabc"],
  ["mail to anna.smith+shop@example.co.uk bounced", "anna.smith"],
  ["card 4111 1111 1111 1111 declined", "4111"],
  ["call +49 170 1234567 now", "1234567"],
  ["blocked 203.0.113.9", "203.0.113.9"],
])("hides the secret in: %s", (text, secret) => {
  const result = redact(text);
  expect(result).not.toContain(secret);
  expect(redact(result)).toBe(result); // doing it twice changes nothing
});

test.each([
  "gateway answered with status 503",
  "order 12345678-1234-4000-8000-123456789012 failed",
  "connect ECONNREFUSED 172.18.0.5:5432",
  "Cannot read properties of undefined (reading 'feePercent')",
  "took 1295 ms: 1004 ms of it (78%) in payments calling postgres (pg.query:INSERT shop)",
  "trace 4c02a1bd1c219c91a7a0db7f6b2694db at 2026-01-31T14:05:00.000Z",
])("keeps useful text: %s", (text) => {
  expect(redact(text)).toBe(text);
});

test("no secret gets into the bundle, even when a long line is cut off", () => {
  const time = new Date(0);
  const latest = Array.from({ length: 40 }, (_, i) => ({
    time,
    service: "payments",
    // The secret moves around the place where the text is cut (300 characters).
    message: `${"x".repeat(250 + i)} password=hunter2hunter2`,
  }));
  const bundle = buildBundle(
    { start: time, end: time, trigger: "manual" },
    {
      logs: { now: { totals: [], latest }, before: { totals: [], latest: [] } },
      changes: [{ time, summary: "Set API_KEY=hunter2" }],
      unavailable: [{ source: "loki", reason: "http://admin:hunter2@loki failed" }],
    },
  );
  expect(bundle.items.length).toBeGreaterThan(1);
  expect(JSON.stringify(bundle)).not.toContain("hunter");
});
