// The whole pipeline: collect -> reduce -> bundle -> analyze -> verify.
import { analyze } from "./analyze/analyze.js";
import { buildBundle } from "./bundle/bundle.js";
import { collect } from "./collect/collect.js";
import type { Connectors } from "./connectors/index.js";
import type { Llm } from "./llm/types.js";
import type { EvidenceBundle, Investigation, RawData } from "./types.js";
import { verify, type VerifiedReport } from "./verify/verify.js";

export interface InvestigateOptions {
  connectors: Connectors;
  investigation: Investigation;
  llm?: Llm; // without it, there are only facts and no report
  // Called when the facts are ready, because the LLM can take minutes.
  onFacts?: (bundle: EvidenceBundle, data: RawData) => void;
}

export async function investigate(options: InvestigateOptions): Promise<{ bundle: EvidenceBundle; report?: VerifiedReport }> {
  const { connectors, investigation, llm, onFacts } = options;

  const data = await collect(connectors, investigation);
  const bundle = buildBundle(investigation, data);
  onFacts?.(bundle, data);

  if (!data.metrics && !data.logs && !data.traces) throw new Error("No monitoring tool could be read, so there is nothing to explain");
  if (!llm) return { bundle };

  try {
    const report = await analyze(llm, bundle);
    return { bundle, report: verify(report, bundle) };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`Could not get an explanation from ${llm.name}: ${reason}`, { cause: err });
  }
}
