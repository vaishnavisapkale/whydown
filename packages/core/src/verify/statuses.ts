// Catches sentences that give a status code to the wrong service, such as
// "payments returned 503" when it was the gateway that did.
import type { EvidenceItem } from "../types.js";

export function wrongStatuses(sentence: string, items: EvidenceItem[]): string[] {
  // Which service answered with which codes, according to the traces.
  const known = new Map<string, Set<string>>();
  for (const { service, status } of items.flatMap((item) => item.statuses ?? [])) {
    known.set(service, (known.get(service) ?? new Set()).add(status));
  }

  const problems: string[] = [];
  const services = [...known.keys()];
  for (const [service, statuses] of known) {
    const others = services.filter((s) => s !== service).map(escapeRegExp);
    // Any text, but without the name of another service in it.
    const gap = others.length > 0 ? `(?:(?!\\b(?:${others.join("|")})\\b)[^.;])` : "[^.;]";
    const name = `\\b${escapeRegExp(service)}\\b`;
    const patterns = [
      // "payments (to) return(s) 503 errors"
      // but not "got 503 from payments and returned 502": there, someone else returns it
      `(?<!\\b(?:from|by|to|of|with|calling|called) (?:the )?)${name}${gap}{0,30}?\\b(?:return|answer|respond|repl)\\w*${gap}{0,25}?\\b([1-5]\\d\\d)\\b`,
      // "503 errors returned by payments"
      `\\b([1-5]\\d\\d)\\b${gap}{0,20}?\\b(?:returned |answered |sent )?(?:by|from) (?:the )?${name}`,
    ];
    for (const pattern of patterns) {
      for (const [, status] of sentence.matchAll(new RegExp(pattern, "gi"))) {
        if (!statuses.has(status)) problems.push(`the facts show ${service} answering ${[...statuses].join(", ")}, not ${status}`);
      }
    }
  }
  return [...new Set(problems)];
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
