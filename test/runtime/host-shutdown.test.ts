import { spawn } from "node:child_process";
import { once } from "node:events";

import { describe, expect, it } from "vitest";

import { isProcessAlive } from "../../src/runtime/process-group.js";
import { fixturePath } from "../helpers/fixtures.js";

/**
 * Runs the host in a process group of its own, next to an unrelated process in
 * that group, so a stray group signal cannot reach the test runner.
 */
async function runIsolatedHost(stopBy: string) {
  const env = { ...process.env };
  // The package does not install its signal handlers under Vitest.
  delete env.VITEST;

  const shell = spawn(
    "sh",
    [
      "-c",
      'sleep 60 >/dev/null 2>&1 & echo "neighbour: $!"; exec "$@"',
      "sh",
      process.execPath,
      fixturePath("host-after-failed-start.mjs"),
      stopBy,
    ],
    { detached: true, env, stdio: ["ignore", "pipe", "inherit"] },
  );

  let output = "";
  shell.stdout.on("data", (chunk: Buffer) => {
    output += chunk.toString();
  });

  try {
    const [code, signal] = (await once(shell, "close")) as [
      number | null,
      NodeJS.Signals | null,
    ];
    const neighbour = Number(/neighbour: (\d+)/.exec(output)?.[1]);
    return {
      code,
      signal,
      output,
      neighbourAlive: isProcessAlive(neighbour),
    };
  } finally {
    try {
      process.kill(-shell.pid!, "SIGKILL");
    } catch {
      // The whole group is already gone.
    }
  }
}

describe("host shutdown after an agent failed to start", () => {
  it.each([
    { stopBy: "shutdown", code: 0 },
    { stopBy: "SIGINT", code: 130 },
    { stopBy: "SIGTERM", code: 143 },
  ])(
    "leaves the host's process group alone on $stopBy",
    async ({ stopBy, code }) => {
      const result = await runIsolatedHost(stopBy);

      expect(result.output).toContain("start failed: AgentSpawnError");
      expect(result).toMatchObject({
        code,
        signal: null,
        neighbourAlive: true,
      });
    },
    20_000,
  );
});
