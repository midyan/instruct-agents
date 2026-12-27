import { fileURLToPath } from "node:url";

import { runnerImport } from "vite";

const { module: api } = await runnerImport(
  fileURLToPath(new URL("../../src/index.ts", import.meta.url)),
);

const adapterFixture = fileURLToPath(
  new URL("./ignore-sighup-hang.mjs", import.meta.url),
);

const agent = api.defineVendor({
  id: "ignore-sighup",
  models: { default: "default" },
  resolveProcess: () => ({
    command: process.execPath,
    args: [adapterFixture],
  }),
});

const run = api.defineStructuredAgent({
  cwd: process.cwd(),
  vendor: agent.vendor,
  model: agent.model.default,
  prompt: "Never finishes.",
  responseSchema: { parse: (value) => value },
});

void run({
  onLog: () => {},
  trace: false,
  timeoutMs: 60_000,
  onAgentStarted: ({ pid }) => {
    console.log(`adapter: ${pid}`);
  },
});

setInterval(() => {}, 1_000);
