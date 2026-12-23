// Fake payment gateway: stands in for an external company such as Stripe.
import { createChaos } from "@demo/shared/chaos";
import express from "express";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const PORT = Number(process.env.PORT ?? 3003);

// Faults you can switch on, see demo/shared/src/chaos.ts.
const chaos = createChaos({
  errors: null, // every charge is refused with status 503
  slow: null, // every charge takes 2 seconds longer
});

const app = express();
app.use(express.json());
app.use("/chaos", chaos.router);

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

// Approves every charge after a short, slightly random delay (50-150 ms),
// because a real call over the internet takes some time too.
app.post("/charge", async (_req, res) => {
  await sleep(50 + Math.random() * 100);
  if (chaos.isOn("slow")) await sleep(2000);
  if (chaos.isOn("errors")) {
    res.status(503).json({ error: "service unavailable" });
    return;
  }
  res.json({ chargeId: randomUUID(), status: "approved" });
});

app.listen(PORT, () => console.log(`gateway listening on ${PORT}`));
