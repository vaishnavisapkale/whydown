// Fake payment gateway: stands in for an external company such as Stripe.
import express from "express";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const PORT = Number(process.env.PORT ?? 3003);

const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

// Approves every charge after a short, slightly random delay (50-150 ms),
// because a real call over the internet takes some time too.
app.post("/charge", async (_req, res) => {
  await sleep(50 + Math.random() * 100);
  res.json({ chargeId: randomUUID(), status: "approved" });
});

app.listen(PORT, () => console.log(`gateway listening on ${PORT}`));
