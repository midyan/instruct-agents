import { spawn } from "node:child_process";
import { once } from "node:events";

import { describe, expect, it } from "vitest";

import { fixturePath } from "../helpers/fixtures.js";

type HostReport = {
  outcome?: string;
  name?: string;
  warning?: string;
  survived?: boolean;
};

/** Runs one scenario in a real host process, where an unhandled error is fatal. */
async function runHost(scenario: string) {
  const host = spawn(
    "sh",
    [
      "-c",
      'ulimit -n 256; exec "$@"',
      "sh",
      process.execPath,
      fixturePath("fault-host.mjs"),
      scenario,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  let stderr = "";
  host.stdout.on("data", (chunk: Buffer) => {
    output += chunk.toString();
  });
  if (scenario === "stderr is closed") {
    host.stderr.destroy();
  } else {
    host.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
  }

  const [code] = (await once(host, "close")) as [number | null];
  const reports = output
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as HostReport);
  return {
    code,
    stderr,
    survived: reports.some((report) => report.survived),
    outcome: reports.find((report) => report.outcome !== undefined),
    warnings: reports.flatMap((report) => report.warning ?? []),
  };
}

describe("host process faults", () => {
  it.concurrent.each([
    ["onLog rejects on agent_start", "onLog failed on agent_start"],
    ["onLog rejects on heartbeat", "onLog failed on heartbeat"],
    ["onLog rejects on agent_end", "onLog failed on agent_end"],
    ["onEvent rejects", "onEvent failed on session_started"],
    [
      "onEvent rejects on permission events",
      "onEvent failed on permission_request",
    ],
    ["onAgentStarted rejects", "onAgentStarted failed"],
    ["onSessionStarted rejects", "onSessionStarted failed"],
    ["onStderr rejects", "onStderr failed"],
    ["onStderr throws", "onStderr failed"],
  ])(
    "finishes the run with one warning when %s",
    async (scenario, warning) => {
      const host = await runHost(scenario);

      expect(host.stderr).not.toContain("Unhandled");
      expect(host).toMatchObject({
        code: 0,
        survived: true,
        outcome: { outcome: "resolved" },
        warnings: [`${warning}: callback failed`],
      });
    },
    30_000,
  );

  it.concurrent.each([
    ["trace stream fails", "Agent trace is incomplete: disk full"],
    ["stderr is closed", "Agent log is incomplete: write EPIPE"],
  ])(
    "finishes the run with one warning when %s",
    async (scenario, warning) => {
      expect(await runHost(scenario)).toMatchObject({
        code: 0,
        survived: true,
        outcome: { outcome: "resolved" },
        warnings: [warning],
      });
    },
    30_000,
  );

  it.concurrent.each([
    ["no file descriptors for an agent", "AgentSpawnError"],
    ["no file descriptors for a command", "CommandError"],
    ["command does not exist", "CommandError"],
    ["onLog throws on agent_start", "Error"],
  ])(
    "rejects and survives: %s",
    async (scenario, name) => {
      expect(await runHost(scenario)).toMatchObject({
        code: 0,
        survived: true,
        outcome: { outcome: "rejected", name },
      });
    },
    30_000,
  );

  it.concurrent(
    "keeps the agent's error when onLog rejects on a failed agent_end",
    async () => {
      expect(
        await runHost("onLog rejects on a failed agent_end"),
      ).toMatchObject({
        code: 0,
        survived: true,
        outcome: { outcome: "rejected" },
        warnings: ["onLog failed on agent_end: callback failed"],
      });
    },
    30_000,
  );

  it.concurrent(
    "survives a command that does not read its input",
    async () => {
      expect(await runHost("command ignores its input")).toMatchObject({
        code: 0,
        survived: true,
        outcome: { outcome: "resolved" },
      });
    },
    30_000,
  );
});
