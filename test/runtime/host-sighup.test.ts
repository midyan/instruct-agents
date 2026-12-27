import { spawn } from "node:child_process";
import { once } from "node:events";

import { describe, expect, it } from "vitest";

import { isProcessAlive } from "../../src/runtime/process-group.js";
import { fixturePath } from "../helpers/fixtures.js";

async function runIsolatedHostOnSighup() {
  const env = { ...process.env };
  delete env.VITEST;

  const shell = spawn(
    "sh",
    [
      "-c",
      'exec "$@"',
      "sh",
      process.execPath,
      fixturePath("host-sighup-cleanup.mjs"),
    ],
    { detached: true, env, stdio: ["ignore", "pipe", "inherit"] },
  );

  let output = "";
  shell.stdout.on("data", (chunk: Buffer) => {
    output += chunk.toString();
  });

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("timed out waiting for adapter pid"));
    }, 10_000);

    const onData = (chunk: Buffer) => {
      if (/adapter: \d+/.test(chunk.toString())) {
        clearTimeout(timeout);
        shell.stdout.off("data", onData);
        resolve();
      }
    };
    shell.stdout.on("data", onData);
    if (/adapter: \d+/.test(output)) {
      clearTimeout(timeout);
      shell.stdout.off("data", onData);
      resolve();
    }
  });

  const adapterPid = Number(/adapter: (\d+)/.exec(output)?.[1]);
  expect(adapterPid).toBeGreaterThan(0);
  expect(isProcessAlive(adapterPid)).toBe(true);

  process.kill(shell.pid!, "SIGHUP");

  const [code, signal] = (await Promise.race([
    once(shell, "close"),
    new Promise<never>((_, reject) => {
      setTimeout(
        () => reject(new Error("host did not exit on SIGHUP")),
        10_000,
      );
    }),
  ])) as [number | null, NodeJS.Signals | null];

  try {
    process.kill(-shell.pid!, "SIGKILL");
  } catch {
    // already gone
  }

  await new Promise((resolve) => {
    setTimeout(resolve, 200);
  });

  return {
    code,
    signal,
    adapterAlive: isProcessAlive(adapterPid),
  };
}

describe("host SIGHUP cleanup", () => {
  it("stops agents that ignore SIGHUP before the host exits", async () => {
    const result = await runIsolatedHostOnSighup();

    expect(result).toMatchObject({
      code: 129,
      signal: null,
      adapterAlive: false,
    });
  }, 25_000);
});
