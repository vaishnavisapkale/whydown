import type { EvidenceItem } from "../types.js";

// A fact that has no number yet. The bundle step sorts them and adds the ids.
export interface Fact extends Omit<EvidenceItem, "id"> {
  // 1 = a problem, 2 = useful detail, 3 = normal. Normal facts matter too:
  // they show what is NOT the cause.
  rank: 1 | 2 | 3;
}
