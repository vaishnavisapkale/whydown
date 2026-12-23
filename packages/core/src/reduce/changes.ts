// Turns recent changes into facts that say when they happened.
import type { Change } from "../connectors/changes.js";
import type { Investigation } from "../types.js";
import type { Fact } from "./types.js";

const MAX_FACTS = 3;

export function reduceChanges(changes: Change[], { start }: Investigation): Fact[] {
  if (changes.length === 0) {
    return [{ kind: "change", service: "all", summary: "No deploys or other changes were recorded recently.", rank: 3 }];
  }
  return changes.slice(0, MAX_FACTS).map(({ time, service, summary }) => {
    const minutesBefore = Math.round((start.getTime() - time.getTime()) / 60_000);
    const when = time >= start ? "during this period" : `about ${minutesBefore} min before this period started`;
    return {
      kind: "change",
      service: service ?? "all",
      summary: `Change${service ? ` to ${service}` : ""}: "${summary}" at ${time.toISOString()}, ${when}.`,
      // Rank 1: we can't know yet if a change caused the problem, but it's always worth a look.
      rank: 1,
    };
  });
}
