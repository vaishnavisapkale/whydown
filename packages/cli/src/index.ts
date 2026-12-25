#!/usr/bin/env node
// The `whydown` command. It reads the arguments, calls the engine
// (packages/core) and prints the result. The real work happens in the engine.
import { parseArgs } from "node:util";
import { createConnectors, createLlm, investigate, loadConfig, parseDuration, renderReport, runDoctor } from "@whydown/core";
import { printBundle, printRawData } from "./print.js";

const HELP = `Usage: whydown <command> [options]

Commands:
  investigate      find out what went wrong in the last minutes
  doctor           check that WhyDown can reach your monitoring tools

Options:
  --since <time>   how far to look back, such as 30s, 15m or 2h (default: 15m)
  --service <name> look at one service only
  --raw            also show the raw data behind the facts
  --no-llm         only show the facts, don't ask the LLM
  --config <file>  config file (default: whydown.config.json)
  --help           show this help`;

const EMPTY_HINT = "reachable, but no services found in the last hour (new data can take up to a minute to appear)";

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      since: { type: "string", default: "15m" },
      service: { type: "string" },
      raw: { type: "boolean", default: false },
      "no-llm": { type: "boolean", default: false },
      config: { type: "string", default: "whydown.config.json" },
      help: { type: "boolean", default: false },
    },
  });
  const [command] = positionals;

  if (values.help || command === undefined) {
    console.log(HELP);
  } else if (command === "investigate") {
    await runInvestigation(values.config, values.since, values.service, { raw: values.raw, useLlm: !values["no-llm"] });
  } else if (command === "doctor") {
    await doctor(values.config);
  } else {
    throw new Error(`Unknown command "${command}"\n\n${HELP}`);
  }
}

async function runInvestigation(
  configPath: string,
  since: string,
  service: string | undefined,
  { raw, useLlm }: { raw: boolean; useLlm: boolean },
) {
  const end = new Date();
  const start = new Date(end.getTime() - parseDuration(since));
  const investigation = { start, end, service, trigger: "manual" };

  const config = await loadConfig(configPath);
  const llm = useLlm && config.llm ? createLlm(config.llm, process.env.WHYDOWN_LLM_KEY) : undefined;

  const { report } = await investigate({
    connectors: createConnectors(config),
    investigation,
    llm,
    onFacts(bundle, data) {
      if (raw) printRawData(data);
      printBundle(bundle);
      if (llm) console.log(`\nAsking ${llm.name}, this can take a few minutes with a local model...`);
    },
  });

  if (report) console.log(`\n${renderReport(report)}`);
  else if (!config.llm) console.log('\nAdd "llm" to the config file to get an explanation of these facts.');
}

async function doctor(configPath: string) {
  const connectors = createConnectors(await loadConfig(configPath));
  const end = new Date();
  const start = new Date(end.getTime() - 60 * 60 * 1000); // the last hour
  const checks = await runDoctor(connectors, { start, end });

  for (const { name, url, services, error } of checks) {
    const label = `${name.padEnd(10)} ${url}`;
    if (error) console.log(`FAIL   ${label}\n       ${error}`);
    else if (services.length === 0) console.log(`EMPTY  ${label}\n       ${EMPTY_HINT}`);
    else console.log(`OK     ${label}\n       services: ${services.join(", ")}`);
  }

  // Exit code 1 lets scripts notice that something is wrong.
  if (checks.some((check) => check.error)) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
