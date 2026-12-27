import { closeSync, openSync, writeSync } from "node:fs";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";

import { runnerImport } from "vite";
import { z } from "zod";

// Heartbeats normally start after 30 seconds.
const startInterval = globalThis.setInterval;
globalThis.setInterval = (handler, ms, ...args) =>
  startInterval(handler, ms >= 30_000 ? 10 : ms, ...args);

const { module: api } = await runnerImport(
  fileURLToPath(new URL("../../src/index.ts", import.meta.url)),
);

// Synchronous, so it works while the host is out of file descriptors.
function report(entry) {
  writeSync(1, `${JSON.stringify(entry)}\n`);
}

function fixtureProcess(name) {
  return {
    command: process.execPath,
    args: [fileURLToPath(new URL(name, import.meta.url))],
  };
}

const fail = () => {
  throw new Error("callback failed");
};
const failLater = async () => fail();
const failLaterOn = (type) => (event) =>
  event.type === type ? failLater() : undefined;

function runAgent(options) {
  const agent = api.defineStructuredAgent({
    cwd: process.cwd(),
    vendor: "cursor",
    model: "composer-2.5",
    prompt: "Return structured success.",
    responseSchema: z.object({ ok: z.boolean() }),
  });
  return agent({
    onLog: () => {},
    trace: false,
    process: fixtureProcess("log-to-stderr.mjs"),
    ...options,
  });
}

async function withoutFileDescriptors(run) {
  const descriptors = [];
  try {
    for (;;) {
      descriptors.push(openSync("/dev/null"));
    }
  } catch {
    // The limit is reached.
  }
  try {
    return await run();
  } finally {
    descriptors.forEach((descriptor) => closeSync(descriptor));
  }
}

const scenarios = {
  "onLog throws on agent_start": () => runAgent({ onLog: fail }),
  "onLog rejects on agent_start": () =>
    runAgent({ onLog: failLaterOn("agent_start") }),
  "onLog rejects on heartbeat": () =>
    runAgent({ onLog: failLaterOn("heartbeat") }),
  "onLog rejects on agent_end": () =>
    runAgent({ onLog: failLaterOn("agent_end") }),
  "onLog rejects on a failed agent_end": () =>
    runAgent({
      onLog: failLaterOn("agent_end"),
      process: fixtureProcess("die-mid-prompt.mjs"),
    }),
  "onEvent rejects": () => runAgent({ onEvent: failLater }),
  "onEvent rejects on permission events": () =>
    runAgent({
      onEvent: (event) =>
        event.type.startsWith("permission_") ? failLater() : undefined,
      process: fixtureProcess("permission-agent.mjs"),
    }),
  "onAgentStarted rejects": () => runAgent({ onAgentStarted: failLater }),
  "onSessionStarted rejects": () => runAgent({ onSessionStarted: failLater }),
  "onStderr rejects": () => runAgent({ onStderr: failLater }),
  "onStderr throws": () => runAgent({ onStderr: fail }),
  "trace stream fails": () =>
    runAgent({
      trace: new Writable({
        write: (_chunk, _encoding, done) => done(new Error("disk full")),
      }),
    }),
  "stderr is closed": () =>
    runAgent({
      onLog: undefined,
      trace: undefined,
      process: fixtureProcess("structured-success.mjs"),
    }),
  "no file descriptors for an agent": () =>
    withoutFileDescriptors(() => runAgent({})),
  "no file descriptors for a command": () =>
    withoutFileDescriptors(() => api.runCommand({ command: "true" })),
  "command does not exist": () =>
    api.runCommand({ command: "/no/such/command" }),
  "command ignores its input": () =>
    api.runCommand({ command: "true", input: "x".repeat(5_000_000) }),
};

process.on("warning", (warning) => {
  if (warning.name === "AgentReportingWarning") {
    report({ warning: warning.message });
  }
});

await scenarios[process.argv[2]]().then(
  () => report({ outcome: "resolved" }),
  (error) => report({ outcome: "rejected", name: error.name }),
);
// Leaves time for an unhandled error to end the process.
setTimeout(() => {
  report({ survived: true });
  process.exit(0);
}, 200);
