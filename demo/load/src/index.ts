// Load generator: plays the part of customers by sending a steady stream of orders.
//
//   pnpm load                          5 orders per second, until Ctrl+C
//   pnpm load --rate 10 --seconds 60   10 per second, for one minute
import { parseArgs } from "node:util";

const ORDERS_URL = process.env.ORDERS_URL ?? "http://localhost:3001";
const REPORT_EVERY_MS = 5000;
const ITEMS = ["book", "mug", "shirt"];

const { values } = parseArgs({
  options: {
    rate: { type: "string", default: "5" },
    seconds: { type: "string" }, // not given = run until Ctrl+C
  },
});
const rate = Number(values.rate);
const seconds = values.seconds === undefined ? Infinity : Number(values.seconds);
if (!(rate > 0 && rate <= 100) || !(seconds > 0)) {
  console.error("--rate must be between 0 and 100, and --seconds must be above 0");
  process.exit(1);
}

// Results since the last printed line.
let ok = 0;
let failed = 0;
let durations: number[] = [];

async function sendOrder() {
  const start = performance.now();
  try {
    const response = await fetch(`${ORDERS_URL}/orders`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        item: ITEMS[Math.floor(Math.random() * ITEMS.length)],
        quantity: 1 + Math.floor(Math.random() * 3),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    await response.arrayBuffer(); // read the body so the connection can be reused
    if (response.ok) ok++;
    else failed++;
  } catch {
    failed++; // no answer at all: service down or timeout
  }
  durations.push(performance.now() - start);
}

function report() {
  if (durations.length === 0) return;
  // p95: 95% of orders were at least this fast. Unlike an average,
  // it shows what the slowest customers experience.
  durations.sort((a, b) => a - b);
  const p95 = durations[Math.ceil(durations.length * 0.95) - 1];
  const time = new Date().toLocaleTimeString();
  console.log(`${time}  ok ${ok}  failed ${failed}  p95 ${Math.round(p95)} ms`);
  ok = 0;
  failed = 0;
  durations = [];
}

console.log(`sending ${rate} orders per second to ${ORDERS_URL} (Ctrl+C to stop)`);

// Orders go out on a fixed schedule, even when earlier ones are still waiting.
// Real customers don't slow down because the shop is slow.
const sender = setInterval(() => void sendOrder(), 1000 / rate);
const reporter = setInterval(report, REPORT_EVERY_MS);

if (seconds !== Infinity) {
  setTimeout(() => {
    clearInterval(sender);
    clearInterval(reporter);
    // Node exits by itself once the last orders are answered. Print those too.
    process.once("beforeExit", report);
  }, seconds * 1000);
}
