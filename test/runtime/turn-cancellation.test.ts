import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  AgentAbortedError,
  Composer,
  runStructuredAgent,
  TurnTimeoutError,
  type AgentEvent,
  type RunStructuredAgentOptions,
} from "../../src/runtime/index.js";
import { fixturePath } from "../helpers/fixtures.js";
import {
  processExits,
  trackUnhandledRejections,
} from "../helpers/processes.js";

const definition = {
  cwd: process.cwd(),
  vendor: Composer.vendor,
  model: Composer.model.composer25,
  prompt: "Return structured success.",
  responseSchema: z.object({ ok: z.boolean() }),
  defaultTimeoutMs: 60_000,
};

describe("cancelling the agent's turn", () => {
  let dir: string;
  let logPath: string;
  let sessionId: string;
  let pid: number;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "turn-cancellation-"));
    logPath = join(dir, "agent.jsonl");
    sessionId = "";
    pid = 0;
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function readAgentLog(): Promise<Array<Record<string, unknown>>> {
    const text = await readFile(logPath, "utf8").catch(() => "");
    return text
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  async function waitForPrompt(): Promise<void> {
    await vi.waitFor(
      async () => {
        expect(await readAgentLog()).toContainEqual({ prompt: true });
      },
      { timeout: 5_000 },
    );
  }

  function start(
    options: RunStructuredAgentOptions,
    askPermission?: "before-cancel" | "after-cancel",
    fixture = "cancellable-agent.mjs",
  ) {
    return runStructuredAgent(definition, "task", {
      onLog: () => {},
      trace: false,
      process: { command: process.execPath, args: [fixturePath(fixture)] },
      env: {
        FIXTURE_LOG: logPath,
        ...(askPermission === undefined
          ? {}
          : { FIXTURE_ASK_PERMISSION: askPermission }),
      },
      onAgentStarted: (info) => {
        pid = info.pid;
      },
      onSessionStarted: (info) => {
        sessionId = info.sessionId;
      },
      ...options,
    });
  }

  it("sends session/cancel before stopping an aborted agent", async () => {
    const controller = new AbortController();
    const run = start({ signal: controller.signal });
    const rejection = expect(run).rejects.toBeInstanceOf(AgentAbortedError);
    await waitForPrompt();
    controller.abort();
    await rejection;

    expect(await readAgentLog()).toEqual([
      { prompt: true },
      { cancel: sessionId },
    ]);
    expect(await processExits(pid)).toBe(true);
  });

  it("sends session/cancel when the turn times out", async () => {
    await expect(start({ timeoutMs: 1_500 })).rejects.toBeInstanceOf(
      TurnTimeoutError,
    );

    expect(await readAgentLog()).toContainEqual({ cancel: sessionId });
    expect(await processExits(pid)).toBe(true);
  });

  it("kills an agent that ignores session/cancel", async () => {
    const controller = new AbortController();
    const run = start(
      {
        signal: controller.signal,
        onSessionStarted: () => {
          setTimeout(() => {
            controller.abort();
          }, 100);
        },
      },
      undefined,
      "hang-in-prompt.mjs",
    );

    await expect(run).rejects.toBeInstanceOf(AgentAbortedError);
    expect(await processExits(pid)).toBe(true);
  });

  it("answers a pending permission request with cancelled", async () => {
    const controller = new AbortController();
    const events: AgentEvent[] = [];
    const tracker = trackUnhandledRejections();
    let failDecision: (error: Error) => void = () => {};

    try {
      await expect(
        start(
          {
            signal: controller.signal,
            permissionPolicy: {
              decide: () => {
                setTimeout(() => {
                  controller.abort();
                }, 0);
                return new Promise((_, reject) => {
                  failDecision = reject;
                });
              },
            },
            onEvent: (event) => {
              events.push(event);
            },
          },
          "before-cancel",
        ),
      ).rejects.toBeInstanceOf(AgentAbortedError);
      failDecision(new Error("prompt closed"));
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });

      expect(tracker.unhandled).toEqual([]);
    } finally {
      tracker.dispose();
    }

    expect(await readAgentLog()).toEqual([
      { prompt: true },
      { cancel: sessionId },
      { permission: { outcome: "cancelled" } },
    ]);
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "permission_outcome",
        outcome: "cancelled",
      }),
    );
  });

  it("does not approve a tool when decide aborts the run and allows it", async () => {
    const controller = new AbortController();

    await expect(
      start(
        {
          signal: controller.signal,
          permissionPolicy: {
            decide: () => {
              controller.abort();
              return "allow";
            },
          },
        },
        "before-cancel",
      ),
    ).rejects.toBeInstanceOf(AgentAbortedError);

    expect(await readAgentLog()).toContainEqual({
      permission: { outcome: "cancelled" },
    });
  });

  it("does not consult decide for requests made after the cancel", async () => {
    const controller = new AbortController();
    const decide = vi.fn(() => "allow" as const);
    const run = start(
      { signal: controller.signal, permissionPolicy: { decide } },
      "after-cancel",
    );
    const rejection = expect(run).rejects.toBeInstanceOf(AgentAbortedError);
    await waitForPrompt();
    controller.abort();
    await rejection;

    expect(decide).not.toHaveBeenCalled();
    expect(await readAgentLog()).toContainEqual({
      permission: { outcome: "cancelled" },
    });
  });
});
