// Payments service: charges the customer through the gateway,
// then saves the payment in Postgres.
import "@demo/shared/tracing"; // must stay first, see that file
import { createChaos } from "@demo/shared/chaos";
import { logger } from "@demo/shared/logger";
import express, { type NextFunction, type Request, type Response } from "express";
import { Pool } from "pg";

const PORT = Number(process.env.PORT ?? 3002);
const GATEWAY_URL = process.env.GATEWAY_URL ?? "http://localhost:3003";
const GATEWAY_TIMEOUT_MS = 3000;

// A pool keeps a few database connections open and reuses them.
const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 3000,
});

// Without this handler, losing an idle connection would crash the process.
db.on("error", (err) => logger.error({ err }, "idle database connection failed"));

// Faults you can switch on, see demo/shared/src/chaos.ts.
const chaos = createChaos({
  errors: null, // about half of the payments crash, see calculateFee
  "slow-db": setSlowDatabase, // every INSERT takes 1 second longer
});

const app = express();
app.use(express.json());
app.use("/chaos", chaos.router);

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/payments", async (req, res) => {
  const { orderId, amountCents } = req.body ?? {};
  if (typeof orderId !== "string" || !Number.isInteger(amountCents) || amountCents <= 0) {
    res.status(400).json({ error: "orderId and a positive integer amountCents are required" });
    return;
  }

  const feeCents = calculateFee(amountCents);

  // 1. Ask the gateway to charge the customer.
  let chargeId: string;
  try {
    chargeId = await chargeCustomer(amountCents);
  } catch (err) {
    logger.error({ err, orderId }, "gateway charge failed");
    // 502 = "a service I depend on failed"
    res.status(502).json({ error: "payment gateway failed" });
    return;
  }

  // 2. Save the payment. $1, $2, $3 are placeholders that prevent SQL injection.
  try {
    const result = await db.query(
      "INSERT INTO payments (order_id, amount_cents, charge_id) VALUES ($1, $2, $3) RETURNING id",
      [orderId, amountCents, chargeId],
    );
    res.status(201).json({ paymentId: result.rows[0].id, feeCents, status: "paid" });
  } catch (err) {
    // Simplified: a real shop would refund the charge or retry the save here.
    logger.error({ err, orderId }, "saving payment failed");
    res.status(500).json({ error: "could not save payment" });
  }
});

// Express calls this when a handler throws an error that nobody caught.
// It must have exactly 4 parameters: that is how Express recognises it.
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  logger.error({ err }, "unexpected error");
  res.status(500).json({ error: "internal error" });
});

// The shop's own cost for a payment: 2% of the amount.
// With the "errors" fault on, the settings are sometimes missing, which causes
// a real TypeError. That looks like a typical bug from a bad release.
function calculateFee(amountCents: number): number {
  const settings: { feePercent: number } | undefined =
    chaos.isOn("errors") && Math.random() < 0.5 ? undefined : { feePercent: 2 };
  return Math.round((amountCents * settings!.feePercent) / 100);
}

// Makes Postgres itself slow, by adding a trigger that waits 1 second on every
// INSERT. The app's own query stays the same, as with a real database problem.
// The trigger has an ordinary name so that it doesn't give the answer away.
async function setSlowDatabase(on: boolean) {
  await db.query("DROP TRIGGER IF EXISTS payments_audit ON payments");
  if (!on) return;
  await db.query(`
    CREATE OR REPLACE FUNCTION payments_audit() RETURNS trigger AS $$
    BEGIN
      PERFORM pg_sleep(1);
      RETURN NEW;
    END $$ LANGUAGE plpgsql
  `);
  await db.query(`
    CREATE TRIGGER payments_audit BEFORE INSERT ON payments
    FOR EACH ROW EXECUTE FUNCTION payments_audit()
  `);
}

async function chargeCustomer(amountCents: number): Promise<string> {
  const response = await fetch(`${GATEWAY_URL}/charge`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ amountCents }),
    signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS), // never wait forever
  });
  if (!response.ok) throw new Error(`gateway answered with status ${response.status}`);
  const body = (await response.json()) as { chargeId: string };
  return body.chargeId;
}

async function main() {
  // Create the table on first start, so the demo needs no migration tool.
  await db.query(`
    CREATE TABLE IF NOT EXISTS payments (
      id           SERIAL PRIMARY KEY,
      order_id     TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      charge_id    TEXT NOT NULL,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  // The slow-db fault lives in Postgres and would survive a restart of this service.
  // Always start healthy, like the other faults do.
  await setSlowDatabase(false);

  app.listen(PORT, () => logger.info(`payments listening on ${PORT}`));
}

main().catch((err) => {
  logger.fatal({ err }, "payments failed to start");
  process.exit(1);
});
