// Tests the connectors against a small fake server, so no Docker is needed.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { getJson } from "../src/connectors/http.js";
import { createConnectors } from "../src/connectors/index.js";
import { runDoctor } from "../src/doctor.js";

const window = { start: new Date(1_000_000), end: new Date(2_000_000) };

let server: Server;
let url: string;
let requests: { method?: string; url: URL }[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    const parsed = new URL(req.url!, "http://fake");
    requests.push({ method: req.method, url: parsed });
    if (parsed.pathname === "/slow") return; // never answers
    if (parsed.pathname === "/html") return res.end("<html>");
    if (parsed.pathname.startsWith("/broken")) return res.writeHead(500).end("disk full");
    if (parsed.pathname.startsWith("/empty")) return res.end('{"status":"success"}');
    if (parsed.pathname.includes("/search/tag/")) return res.end('{"tagValues":[{"type":"string","value":"orders"}]}');
    res.end('{"status":"success","data":["orders"]}');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  requests = [];
});

test("every connector lists services, read-only and with a time window", async () => {
  const connectors = createConnectors({ prometheus: { url }, loki: { url }, tempo: { url } });
  const checks = await runDoctor(connectors, window);

  expect(checks.map((c) => [c.name, c.services, c.error])).toEqual([
    ["prometheus", ["orders"], undefined],
    ["loki", ["orders"], undefined],
    ["tempo", ["orders"], undefined],
  ]);
  expect(requests).toHaveLength(3);
  for (const request of requests) {
    expect(request.method).toBe("GET");
    expect(request.url.searchParams.get("start")).toBe("1000");
    expect(request.url.searchParams.get("end")).toBe("2000");
  }
});

test("one broken tool does not stop the others", async () => {
  const connectors = createConnectors({ prometheus: { url: `${url}/broken` }, loki: { url: `${url}/empty/` } });
  const [prometheus, loki] = await runDoctor(connectors, window);

  expect(prometheus.error).toBe("answered with status 500: disk full");
  expect(loki).toMatchObject({ services: [] });
  expect(loki.error).toBeUndefined();
});

test("network problems get a clear message", async () => {
  await expect(getJson(url, "/slow", {}, 100)).rejects.toThrow("no answer within 0.1 s");
  await expect(getJson(url, "/html", {})).rejects.toThrow("not JSON");
  await expect(getJson("http://127.0.0.1:1", "/", {})).rejects.toThrow(/refused|bad port/);
});
