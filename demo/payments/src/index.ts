// Payments service: charges the customer through the gateway,
// then saves the payment in Postgres.
import "@demo/shared/tracing"; // must stay first, see that file
import { logger } from "@demo/shared/logger";
import express from "express";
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

const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/payments", async (req, res) => {
  const { orderId, amountCents } = req.body ?? {};
  if (typeof orderId !== "string" || !Number.isInteger(amountCents) || amountCents <= 0) {
    res.status(400).json({ error: "orderId and a positive integer amountCents are required" });
    return;
  }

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
    res.status(201).json({ paymentId: result.rows[0].id, status: "paid" });
  } catch (err) {
    // Simplified: a real shop would refund the charge or retry the save here.
    logger.error({ err, orderId }, "saving payment failed");
    res.status(500).json({ error: "could not save payment" });
  }
});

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
  app.listen(PORT, () => logger.info(`payments listening on ${PORT}`));
}

main().catch((err) => {
  logger.fatal({ err }, "payments failed to start");
  process.exit(1);
});
