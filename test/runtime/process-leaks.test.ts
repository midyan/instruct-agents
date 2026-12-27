import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";

import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  AgentAbortedError,
  Composer,
  getProcessRegistryStateForTests,
  runAgentProcessWithTimeout,
  runStructuredAgent,
  spawnAgentProcess,
} from "../../src/runtime/index.js";
import type { SpawnableChild } from "../../src/runtime/spawn-agent.js";
import { fixturePath } from "../helpers/fixtures.js";
import { processExits } from "../helpers/processes.js";

const definition = {
  cwd: process.cwd(),
  vendor: Composer.vendor,
  model: Composer.model.composer25,
  prompt: "Return structured success.",
  responseSchema: z.object({ ok: z.boolean() }),
  defaultTimeoutMs: 60_000,
};

const hangingProcess = {
  command: process.execPath,
  args: [fixturePath("hang-in-prompt.mjs")],
};

const quiet = { onLog: () => {}, trace: false };

describe("agent process leaks", () => {
  it("stops the agent when the signal aborts while ready is pending", async () => {
    const controller = new AbortController();
    const child = new EventEmitter() as EventEmitter & {
      pid: number | undefined;
      stdin: PassThrough;
      stdout: PassThrough;
      stderr: PassThrough;
    };
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();

    const spawnSpy = vi
      .spyOn(
        await import("../../src/runtime/spawn-agent.js"),
        "spawnAgentProcess",
      )
      .mockImplementation((options, dependencies = {}) => {
        spawnSpy.mockRestore();
        return spawnAgentProcess(options, {
          ...dependencies,
          spawn: (): SpawnableChild => child as unknown as SpawnableChild,
        });
      });

    setTimeout(() => {
      child.pid = 7171;
      child.emit("spawn");
    }, 500);

    const runPromise = runStructuredAgent(definition, "task", {
      ...quiet,
      process: hangingProcess,
      signal: controller.signal,
    });

    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    controller.abort();

    await expect(runPromise).rejects.toBeInstanceOf(AgentAbortedError);
    expect(await processExits(7171)).toBe(true);
    expect(getProcessRegistryStateForTests()).toMatchObject({
      trackedProcessGroups: [],
      cleanupCallbackCount: 0,
    });
  });

  it("does not start an agent when the signal is already aborted", async () => {
    const started: number[] = [];

    await expect(
      runStructuredAgent(definition, "task", {
        ...quiet,
        process: hangingProcess,
        signal: AbortSignal.abort(),
        onAgentStarted: ({ pid }) => {
          started.push(pid);
        },
      }),
    ).rejects.toBeInstanceOf(AgentAbortedError);

    for (const pid of started) {
      expect(await processExits(pid)).toBe(true);
    }
    expect(started).toEqual([]);
  });

  it("stops the agent when the signal aborts while it is starting", async () => {
    const controller = new AbortController();
    let startedPid = 0;

    await expect(
      runStructuredAgent(definition, "task", {
        ...quiet,
        process: hangingProcess,
        signal: controller.signal,
        onAgentStarted: ({ pid }) => {
          startedPid = pid;
          controller.abort();
        },
      }),
    ).rejects.toBeInstanceOf(AgentAbortedError);

    expect(startedPid).toBeGreaterThan(0);
    expect(await processExits(startedPid)).toBe(true);
    expect(getProcessRegistryStateForTests()).toMatchObject({
      trackedProcessGroups: [],
      cleanupCallbackCount: 0,
    });
  });

  it("kills the process and skips the run when the signal is already aborted", async () => {
    const killSpy = vi.spyOn(process, "kill").mockImplementation(() => true);
    const child = Object.assign(new EventEmitter(), {
      pid: 5353,
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    });
    const agent = spawnAgentProcess(
      { command: "agent", args: [] },
      { spawn: () => child },
    );
    const run = vi.fn(async () => undefined);

    try {
      await expect(
        runAgentProcessWithTimeout(agent, 60_000, run, {
          signal: AbortSignal.abort(),
        }),
      ).rejects.toBeInstanceOf(AgentAbortedError);

      expect(run).not.toHaveBeenCalled();
      expect(killSpy).toHaveBeenCalledWith(-5353, "SIGKILL");
    } finally {
      killSpy.mockRestore();
    }
  });

  it("stops the agent when onAgentStarted throws", async () => {
    let startedPid = 0;

    await expect(
      runStructuredAgent(definition, "task", {
        ...quiet,
        process: hangingProcess,
        onAgentStarted: ({ pid }) => {
          startedPid = pid;
          throw new Error("callback failed");
        },
      }),
    ).rejects.toThrow("callback failed");

    expect(startedPid).toBeGreaterThan(0);
    expect(await processExits(startedPid)).toBe(true);
    expect(getProcessRegistryStateForTests()).toMatchObject({
      trackedProcessGroups: [],
      cleanupCallbackCount: 0,
    });
  });

  it("stops the agent when onSessionStarted throws", async () => {
    let startedPid = 0;

    await expect(
      runStructuredAgent(definition, "task", {
        ...quiet,
        process: hangingProcess,
        onAgentStarted: ({ pid }) => {
          startedPid = pid;
        },
        onSessionStarted: () => {
          throw new Error("callback failed");
        },
      }),
    ).rejects.toThrow("callback failed");

    expect(await processExits(startedPid)).toBe(true);
  });
});
