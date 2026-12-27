import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as acp from "@agentclientprotocol/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  Composer,
  createTranscriptRun,
  runStructuredAgent,
} from "../../src/runtime/index.js";
import { fixturePath } from "../helpers/fixtures.js";
import { trackUnhandledRejections } from "../helpers/processes.js";

const definition = {
  cwd: process.cwd(),
  name: "Turn agent",
  vendor: Composer.vendor,
  model: Composer.model.composer25,
  prompt: "Return structured success.",
  responseSchema: z.object({ ok: z.boolean() }),
  defaultTimeoutMs: 60_000,
};

const quiet = { onLog: () => {}, trace: false };

function fixtureProcess(name: string) {
  return { command: process.execPath, args: [fixturePath(name)] };
}

describe("final prompt response", () => {
  let rootDir: string;

  beforeEach(async () => {
    rootDir = await mkdtemp(join(tmpdir(), "turn-response-"));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(rootDir, { recursive: true, force: true });
  });

  async function readTranscript(
    runDir: string,
  ): Promise<Array<Record<string, unknown>>> {
    const text = await readFile(join(runDir, "01-turn-agent.jsonl"), "utf8");
    return text
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  it("records the usage of every turn in the transcript", async () => {
    const transcriptRun = await createTranscriptRun({ rootDir });

    await runStructuredAgent(definition, "task", {
      ...quiet,
      process: fixtureProcess("usage-agent.mjs"),
      transcriptRun,
    });

    const events = await readTranscript(transcriptRun.runDir);
    expect(events.filter((event) => event.type === "usage")).toEqual([
      {
        type: "usage",
        attemptIndex: 0,
        usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
      },
      {
        type: "usage",
        attemptIndex: 1,
        usage: { inputTokens: 20, outputTokens: 5, totalTokens: 15 },
      },
    ]);
  });

  it("writes no usage line when the agent reports none or in lifecycle mode", async () => {
    const withoutUsage = await createTranscriptRun({
      rootDir,
      startedAt: 1_000,
    });
    const lifecycle = await createTranscriptRun({
      rootDir,
      lifecycleOnly: true,
      startedAt: 2_000,
    });

    await runStructuredAgent(definition, "task", {
      ...quiet,
      process: fixtureProcess("structured-success.mjs"),
      transcriptRun: withoutUsage,
    });
    await runStructuredAgent(definition, "task", {
      ...quiet,
      process: fixtureProcess("usage-agent.mjs"),
      transcriptRun: lifecycle,
    });

    for (const run of [withoutUsage, lifecycle]) {
      const events = await readTranscript(run.runDir);
      expect(events.some((event) => event.type === "usage")).toBe(false);
    }
  });

  it("fails the run when the agent's text cannot be read", async () => {
    const readError = new Error("update queue failed");
    vi.spyOn(acp.ActiveSession.prototype, "readText").mockRejectedValue(
      readError,
    );
    const rejections = trackUnhandledRejections();

    try {
      await expect(
        runStructuredAgent(definition, "task", {
          ...quiet,
          process: fixtureProcess("structured-success.mjs"),
        }),
      ).rejects.toBe(readError);
      expect(rejections.unhandled).toEqual([]);
    } finally {
      rejections.dispose();
    }
  });
});
