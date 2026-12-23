// The only step that uses an LLM: facts in, report out.
import { z } from "zod";
import type { Llm } from "../llm/types.js";
import type { EvidenceBundle } from "../types.js";
import { SYSTEM_PROMPT, writeFacts } from "./prompt.js";
import { ReportSchema, type Report } from "./report.js";

const MAX_ATTEMPTS = 2;

export async function analyze(llm: Llm, bundle: EvidenceBundle): Promise<Report> {
  const facts = writeFacts(bundle);
  let user = facts;
  let problem = "";

  // Small models sometimes answer in the wrong shape. Tell them what was wrong
  // and let them try once more.
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const answer = await llm.complete({ system: SYSTEM_PROMPT, user, schema: ReportSchema });
    const result = parseReport(answer);
    if (result.report) return result.report;

    problem = result.problem;
    user = `${facts}\n\nYour previous answer could not be used:\n${problem}\nAnswer again in the correct format.`;
  }
  throw new Error(`no usable answer after ${MAX_ATTEMPTS} attempts: ${problem}`);
}

function parseReport(answer: string): { report: Report } | { report?: undefined; problem: string } {
  let json: unknown;
  try {
    json = JSON.parse(answer);
  } catch {
    return { problem: "the answer is not valid JSON" };
  }
  const result = ReportSchema.safeParse(json);
  return result.success ? { report: result.data } : { problem: z.prettifyError(result.error) };
}
