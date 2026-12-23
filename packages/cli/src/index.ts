#!/usr/bin/env node
// The `whydown` command. It reads the arguments, calls the engine
// (packages/core) and prints the result. The real work happens in the engine.
import { parseArgs } from "node:util";
import { createConnectors, loadConfig, runDoctor } from "@whydown/core";

const HELP = `Usage: whydown <command> [options]

Commands:
  doctor           check that WhyDown can reach your monitoring tools

Options:
  --config <file>  config file (default: whydown.config.json)
  --help           show this help`;

const EMPTY_HINT = "reachable, but no services found in the last hour (new data can take up to a minute to appear)";

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      config: { type: "string", default: "whydown.config.json" },
      help: { type: "boolean", default: false },
    },
  });
  const [command] = positionals;

  if (values.help || command === undefined) {
    console.log(HELP);
  } else if (command === "doctor") {
    await doctor(values.config);
  } else {
    throw new Error(`Unknown command "${command}"\n\n${HELP}`);
  }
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
