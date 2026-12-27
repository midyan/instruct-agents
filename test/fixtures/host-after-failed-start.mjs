import { fileURLToPath } from "node:url";

import { runnerImport } from "vite";

const stopBy = process.argv[2];
const { module: api } = await runnerImport(
  fileURLToPath(new URL("../../src/index.ts", import.meta.url)),
);

const agent = api.defineVendor({
  id: "missing-cli",
  models: { default: "default" },
  resolveProcess: () => ({ command: "/no/such/agent-cli", args: [] }),
});

const run = api.defineStructuredAgent({
  cwd: process.cwd(),
  vendor: agent.vendor,
  model: agent.model.default,
  prompt: "Never runs.",
  responseSchema: { parse: (value) => value },
});

await run({ onLog: () => {}, trace: false }).catch((error) => {
  console.log(`start failed: ${error.name}`);
});

if (stopBy === "shutdown") {
  await api.shutdownAllProcessGroups();
  process.exit(0);
}

setInterval(() => {}, 1_000);
process.kill(process.pid, stopBy);
