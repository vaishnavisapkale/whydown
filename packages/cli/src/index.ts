#!/usr/bin/env node
// The `whydown` command. It reads the arguments, calls the engine
// (packages/core) and prints the result. The real work happens in the engine.
import { parseArgs } from "node:util";
import { buildBundle, collect, createConnectors, loadConfig, parseDuration, runDoctor } from "@whydown/core";
import { printBundle, printRawData } from "./print.js";

const HELP = `Usage: whydown <command> [options]

Commands:
  investigate      collect facts about the last minutes from your monitoring tools
  doctor           check that WhyDown can reach your monitoring tools

Options:
  --since <time>   how far to look back, such as 30s, 15m or 2h (default: 15m)
  --service <name> look at one service only
  --raw            also show the raw data behind the facts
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
      config: { type: "string", default: "whydown.config.json" },
      help: { type: "boolean", default: false },
    },
  });
  const [command] = positionals;

  if (values.help || command === undefined) {
    console.log(HELP);
  } else if (command === "investigate") {
    await investigate(values.config, values.since, values.service, values.raw);
  } else if (command === "doctor") {
    await doctor(values.config);
  } else {
    throw new Error(`Unknown command "${command}"\n\n${HELP}`);
  }
}

async function investigate(configPath: string, since: string, service: string | undefined, raw: boolean) {
  const end = new Date();
  const start = new Date(end.getTime() - parseDuration(since));
  const investigation = { start, end, service, trigger: "manual" };

  const connectors = createConnectors(await loadConfig(configPath));
  const data = await collect(connectors, investigation);
  if (raw) printRawData(data);
  printBundle(buildBundle(investigation, data));

  // One missing source is fine, but with none at all there is nothing to show.
  if (!data.metrics && !data.logs && !data.traces) process.exitCode = 1;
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
