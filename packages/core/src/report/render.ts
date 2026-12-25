// Writes the checked report as text for the terminal.
import type { ClaimCheck, VerifiedReport } from "../verify/verify.js";

export function renderReport(report: VerifiedReport): string {
  const { status, suspect, summary, claims, notTheCause, nextSteps, confidence, claimChecks, problems } = report;
  const lines = [
    "REPORT",
    `  ${status === "root_cause_found" ? "Likely cause found" : "No clear cause found"}`,
    `  Suspect: ${suspect ?? "none"}   Confidence: ${Math.round(confidence * 100)}%`,
    `  ${summary}`,
  ];

  const addClaims = (title: string, list: typeof claims, checks: ClaimCheck[]) => {
    if (list.length === 0) return;
    lines.push("", `  ${title}`);
    list.forEach(({ text, evidence }, index) => {
      const { ok, reason } = checks[index];
      lines.push(`  ${ok ? "[ok]" : "[??]"} ${text} (${evidence.join(", ")})`);
      if (!ok) lines.push(`       Not confirmed: ${reason}`);
    });
  };
  addClaims("What happened:", claims, claimChecks.slice(0, claims.length));
  addClaims("Not the cause:", notTheCause, claimChecks.slice(claims.length));

  if (nextSteps.length > 0) {
    lines.push("", "  Next steps:");
    nextSteps.forEach((step, index) => lines.push(`  ${index + 1}. ${step}`));
  }
  if (problems.length > 0) {
    lines.push("", "  Be careful:");
    for (const problem of problems) lines.push(`  - ${problem}`);
  }

  const confirmed = claimChecks.filter((check) => check.ok).length;
  lines.push(
    "",
    `  ${confirmed} of ${claimChecks.length} claims fit the facts they cite. Written by an AI: check it before you act on it.`,
  );
  return lines.join("\n");
}
