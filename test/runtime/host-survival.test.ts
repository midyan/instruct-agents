import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  AgentAbortedError,
  AgentSpawnError,
  Composer,
  TurnTimeoutError,
  defineStructuredAgent,
} from "../../src/index.js";
import { isProcessAlive } from "../../src/runtime/process-group.js";
import { fixturePath } from "../helpers/fixtures.js";

const ResponseSchema = z.object({ ok: z.boolean() });

const baseDefinition = {
  cwd: process.cwd(),
  vendor: Composer.vendor,
  model: Composer.model.composer25,
  prompt: "Return structured success.",
  responseSchema: ResponseSchema,
  defaultTimeoutMs: 60_000,
};

function fixtureProcess(name: string) {
  return {
    command: process.execPath,
    args: [fixturePath(name)],
  };
}

async function flushMicrotasks(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 50);
  });
}

function trackUnhandledRejections() {
  const unhandled: unknown[] = [];
  const listener = (reason: unknown) => {
    unhandled.push(reason);
  };
  process.on("unhandledRejection", listener);
  return {
    unhandled,
    dispose() {
      process.off("unhandledRejection", listener);
    },
  };
}

describe("host process survival", () => {
  it("survives a turn timeout without unhandled rejections", async () => {
    const agent = defineStructuredAgent({
      ...baseDefinition,
      defaultTimeoutMs: 50,
    });
    const tracker = trackUnhandledRejections();

    try {
      await expect(
        agent({ process: fixtureProcess("slow-agent.mjs") }),
      ).rejects.toBeInstanceOf(TurnTimeoutError);
      await flushMicrotasks();
      expect(tracker.unhandled).toEqual([]);
    } finally {
      tracker.dispose();
    }
  });

  it("survives an agent dying mid-turn without unhandled rejections", async () => {
    const agent = defineStructuredAgent(baseDefinition);
    const tracker = trackUnhandledRejections();

    try {
      await expect(
        agent({ process: fixtureProcess("die-mid-prompt.mjs") }),
      ).rejects.toBeInstanceOf(Error);
      await flushMicrotasks();
      expect(tracker.unhandled).toEqual([]);
    } finally {
      tracker.dispose();
    }
  });

  it("survives a missing CLI without unhandled rejections", async () => {
    const agent = defineStructuredAgent(baseDefinition);
    const tracker = trackUnhandledRejections();

    try {
      await expect(
        agent({
          process: {
            command: "missing-instruct-agent-cli",
            args: [],
          },
        }),
      ).rejects.toBeInstanceOf(AgentSpawnError);
      await flushMicrotasks();
      expect(tracker.unhandled).toEqual([]);
    } finally {
      tracker.dispose();
    }
  });

  it("reports the agent pid as soon as the adapter starts", async () => {
    const agent = defineStructuredAgent(baseDefinition);
    let startedPid: number | undefined;

    const result = await agent({
      process: fixtureProcess("structured-success.mjs"),
      onAgentStarted: ({ pid }) => {
        startedPid = pid;
      },
    });

    expect(result).toEqual({ ok: true });
    expect(startedPid).toBeTypeOf("number");
    expect(startedPid).toBeGreaterThan(0);
  });

  it("stops a slow agent when the abort signal fires", async () => {
    const agent = defineStructuredAgent({
      ...baseDefinition,
      defaultTimeoutMs: 60_000,
    });
    const controller = new AbortController();
    let startedPid: number | undefined;

    const runPromise = agent({
      process: fixtureProcess("slow-agent.mjs"),
      signal: controller.signal,
      onAgentStarted: ({ pid }) => {
        startedPid = pid;
      },
    });

    setTimeout(() => {
      controller.abort();
    }, 50);

    await expect(runPromise).rejects.toBeInstanceOf(AgentAbortedError);
    await flushMicrotasks();

    if (startedPid !== undefined) {
      expect(isProcessAlive(startedPid)).toBe(false);
    }
  });
});
