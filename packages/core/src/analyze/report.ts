// The shape of the LLM's answer. The order matters: a model writes from top to
// bottom, so it has to go through the evidence before it names a suspect.
import { z } from "zod";

const Claim = z.object({
  text: z.string().describe("One short sentence"),
  evidence: z.array(z.string()).min(1).describe('IDs of the facts that support it, such as "E1"'),
});

export const ReportSchema = z.object({
  claims: z.array(Claim).describe("What went wrong, step by step, from the cause to its results"),
  notTheCause: z.array(Claim).describe("Things that look healthy or are only a result of the problem"),
  status: z.enum(["root_cause_found", "no_clear_cause"]),
  suspect: z.string().nullable().describe("The service, database or change that most likely caused it, or null"),
  summary: z.string().describe("What broke and why, in one or two plain sentences"),
  nextSteps: z.array(z.string()).max(3).describe("What a person should check or do next"),
  confidence: z.number().min(0).max(1).describe("How sure you are, from 0 to 1"),
});

export type Report = z.infer<typeof ReportSchema>;
