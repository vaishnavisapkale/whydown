// Orders service: the shop's front door. It checks the order,
// works out the price and asks the payments service to charge for it.
import "@demo/shared/tracing"; // must stay first, see that file
import { logger } from "@demo/shared/logger";
import express from "express";
import { randomUUID } from "node:crypto";

const PORT = Number(process.env.PORT ?? 3001);
const PAYMENTS_URL = process.env.PAYMENTS_URL ?? "http://localhost:3002";
// Longer than payments' own 3 s gateway timeout, so payments can answer first.
const PAYMENTS_TIMEOUT_MS = 5000;

// Prices in cents: whole numbers avoid rounding errors with money.
const PRICES = new Map([
  ["book", 1500],
  ["mug", 900],
  ["shirt", 2500],
]);

const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/orders", async (req, res) => {
  const { item, quantity = 1 } = req.body ?? {};
  const price = PRICES.get(item);
  if (price === undefined) {
    res.status(400).json({ error: `item must be one of: ${[...PRICES.keys()].join(", ")}` });
    return;
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
    res.status(400).json({ error: "quantity must be a whole number from 1 to 100" });
    return;
  }

  const orderId = randomUUID();
  const amountCents = price * quantity;

  try {
    const response = await fetch(`${PAYMENTS_URL}/payments`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ orderId, amountCents }),
      signal: AbortSignal.timeout(PAYMENTS_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`payments answered with status ${response.status}`);
    const payment = (await response.json()) as { paymentId: number };

    logger.info({ orderId, amountCents }, "order paid");
    res.status(201).json({ orderId, item, quantity, amountCents, paymentId: payment.paymentId });
  } catch (err) {
    logger.error({ err, orderId }, "order failed");
    res.status(502).json({ orderId, error: "payment failed" });
  }
});

app.listen(PORT, () => logger.info(`orders listening on ${PORT}`));
