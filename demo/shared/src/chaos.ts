// Chaos switches: break a service on purpose, using curl.
//
//   curl localhost:3002/chaos                       show all switches
//   curl -X POST localhost:3002/chaos/errors/on     break it
//   curl -X POST localhost:3002/chaos/errors/off    repair it
//
// Nothing here writes a log, and tracing.ts ignores /chaos requests. WhyDown must
// find the cause from the symptoms, not by reading "chaos is on" somewhere.
import { Router } from "express";

// A function to run when a switch is flipped, or null if none is needed.
type OnChange = ((on: boolean) => Promise<void>) | null;

export function createChaos(faults: Record<string, OnChange>) {
  const active = new Set<string>();
  const status = () => Object.fromEntries(Object.keys(faults).map((f) => [f, active.has(f) ? "on" : "off"]));

  const router: Router = Router();

  router.get("/", (_req, res) => {
    res.json(status());
  });

  router.post("/:fault/:state", async (req, res) => {
    const { fault, state } = req.params;
    if (!Object.hasOwn(faults, fault) || (state !== "on" && state !== "off")) {
      res.status(404).json({ error: "use /chaos/<fault>/on or /off", faults: Object.keys(faults) });
      return;
    }
    const on = state === "on";
    await faults[fault]?.(on);
    if (on) active.add(fault);
    else active.delete(fault);
    res.json(status());
  });

  return { router, isOn: (fault: string) => active.has(fault) };
}
