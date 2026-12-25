// Checks the LLM's report with plain code. An LLM can sound convincing and still be
// wrong, so nothing is shown as confirmed before it passes these checks.
//
// This proves that a claim fits the facts it cites. It can't prove that the
// conclusion is right: that is still for a person to judge.
import type { Report } from "../analyze/report.js";
import type { EvidenceBundle, EvidenceItem } from "../types.js";
import { unsupportedNumbers } from "./numbers.js";
import { wrongStatuses } from "./statuses.js";

export interface ClaimCheck {
  claim: string;
  ok: boolean;
  reason?: string; // why it failed
}

export interface VerifiedReport extends Report {
  claimChecks: ClaimCheck[]; // first all "claims", then all "notTheCause"
  problems: string[]; // things that are wrong with the report as a whole
}

export function verify(report: Report, bundle: EvidenceBundle): VerifiedReport {
  const checks = (list: Report["claims"]) => list.map((claim) => checkClaim(claim, bundle.items));
  const claims = checks(report.claims);
  const claimChecks = [...claims, ...checks(report.notTheCause)];

  const problems = findTextProblems(report.summary, bundle.items, bundle.items).map((p) => `Summary: ${p}`);
  let { status, confidence } = report;

  if (report.suspect && !isMentioned(report.suspect, bundle.items)) {
    problems.push(`The suspect "${report.suspect}" does not appear in the facts`);
  }
  if (status === "no_clear_cause" && report.suspect) {
    problems.push("The report names a suspect, but also says that there is no clear cause");
  }
  if (status === "root_cause_found" && (!report.suspect || !claims.some((check) => check.ok))) {
    status = "no_clear_cause";
    problems.push("The report says it found the cause, but no suspect or no confirmed claim supports that");
  }

  // Be less sure when some claims failed: 3 of 4 confirmed = 75% of the confidence.
  if (claimChecks.length > 0) confidence *= claimChecks.filter((check) => check.ok).length / claimChecks.length;

  return { ...report, status, confidence, claimChecks, problems };
}

function checkClaim({ text, evidence }: Report["claims"][number], items: EvidenceItem[]): ClaimCheck {
  const unknown = evidence.filter((id) => !items.some((item) => item.id === id));
  if (unknown.length > 0) return { claim: text, ok: false, reason: `it cites ${unknown.join(", ")}, which does not exist` };

  const cited = items.filter((item) => evidence.includes(item.id));
  const problems = findTextProblems(text, cited, items);
  return problems.length > 0 ? { claim: text, ok: false, reason: problems.join("; ") } : { claim: text, ok: true };
}

function findTextProblems(text: string, cited: EvidenceItem[], all: EvidenceItem[]): string[] {
  const numbers = unsupportedNumbers(text, cited);
  return [
    ...(numbers.length > 0 ? [`${numbers.join(", ")} can't be found in the cited facts`] : []),
    ...wrongStatuses(text, all),
  ];
}

// True when at least one word of the suspect's name is somewhere in the facts.
function isMentioned(suspect: string, items: EvidenceItem[]): boolean {
  const facts = items.map((item) => item.summary).join(" ").toLowerCase();
  const general = ["the", "service", "database", "api", "server", "system"]; // these say nothing
  const words = suspect.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  return words.some((word) => !general.includes(word) && facts.includes(word));
}
