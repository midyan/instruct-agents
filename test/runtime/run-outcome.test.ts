import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  Composer,
  createTranscriptRun,
  runStructuredAgent,
} from "../../src/runtime/index.js";
import type { AgentLogEvent } from "../../src/runtime/index.js";
import { createAgentRunObservability } from "../../src/runtime/run-observability.js";
import type { TranscriptRun } from "../../src/runtime/transcript.js";
import { fixturePath } from "../helpers/fixtures.js";

const definition = {
  name: "Outcome",
  cwd: process.cwd(),
  vendor: Composer.vendor,
  model: Composer.model.composer25,
  prompt: "Return structured success.",
  responseSchema: z.object({ ok: z.boolean() }),
  defaultTimeoutMs: 60_000,
};

function fixtureProcess(name: string) {
  return { command: process.execPath, args: [fixturePath(name)] };
}

function outcomes(events: AgentLogEvent[]): string[] {
  return events.flatMap((event) =>
    event.type === "agent_end" ? [event.outcome] : [],
  );
}

async function createRun(): Promise<TranscriptRun> {
  const rootDir = await mkdtemp(join(tmpdir(), "structured-agents-"));
  return createTranscriptRun({ rootDir });
}

async function readTranscript(
  run: TranscriptRun,
): Promise<Array<{ type: string; outcome?: string }>> {
  const text = await readFile(
    join(run.runDir, run.agentTimings[0]!.fileName),
    "utf8",
  );
  return text
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { type: string; outcome?: string });
}

describe("run outcome", () => {
  beforeEach(() => {
    vi.spyOn(process, "emitWarning").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reports one failure when the transcript of a successful agent cannot be written", async () => {
    const transcriptRun = await createRun();
    const events: AgentLogEvent[] = [];

    await expect(
      runStructuredAgent(definition, "task", {
        process: fixtureProcess("remove-directory.mjs"),
        env: { FIXTURE_REMOVE_DIR: transcriptRun.runDir },
        transcriptRun,
        onLog: (event) => events.push(event),
        trace: false,
      }),
    ).rejects.toMatchObject({ code: "ENOENT" });

    expect(outcomes(events)).toEqual(["failure"]);
  });

  it("keeps the agent's error when recording it in the transcript fails", async () => {
    const transcriptRun = await createRun();
    const events: AgentLogEvent[] = [];

    await expect(
      runStructuredAgent(definition, "task", {
        process: fixtureProcess("bad-stop-reason.mjs"),
        transcriptRun,
        onLog: (event) => events.push(event),
        onSessionStarted: () => {
          throw new Error("first error");
        },
        onAgentStarted: () => {
          void rm(transcriptRun.runDir, { recursive: true });
        },
        trace: false,
      }),
    ).rejects.toThrow("first error");

    expect(outcomes(events)).toEqual(["failure"]);
  });

  it("does not report a second outcome when onLog throws on agent_end", async () => {
    const transcriptRun = await createRun();
    const events: AgentLogEvent[] = [];

    await expect(
      runStructuredAgent(definition, "task", {
        process: fixtureProcess("structured-success.mjs"),
        transcriptRun,
        onLog: (event) => {
          events.push(event);
          if (event.type === "agent_end") {
            throw new Error("logger failed");
          }
        },
        trace: false,
      }),
    ).rejects.toThrow("logger failed");

    expect(outcomes(events)).toEqual(["success"]);
    expect(
      (await readTranscript(transcriptRun)).filter(
        (line) => line.type === "end",
      ),
    ).toHaveLength(1);
  });

  it("keeps the agent's error when onLog throws on a failed agent_end", async () => {
    const transcriptRun = await createRun();

    await expect(
      runStructuredAgent(definition, "task", {
        process: fixtureProcess("bad-stop-reason.mjs"),
        transcriptRun,
        onLog: (event) => {
          if (event.type === "agent_end") {
            throw new Error("logger failed");
          }
        },
        trace: false,
      }),
    ).rejects.toMatchObject({ name: "StructuredOutputError" });

    expect((await readTranscript(transcriptRun)).at(-1)).toMatchObject({
      type: "end",
      outcome: "failure",
    });
  });

  it("writes one end record when run metadata cannot be updated", async () => {
    const transcriptRun = await createRun();
    const observability = await createAgentRunObservability({
      definition,
      timeoutMs: 60_000,
      startedAt: Date.now(),
      runOptions: { transcriptRun, onLog: () => {} },
    });
    const runDir = transcriptRun.runDir;
    transcriptRun.runDir = join(runDir, "missing");

    await expect(observability.notifySuccess({ ok: true })).rejects.toThrow(
      "ENOENT",
    );
    transcriptRun.runDir = runDir;
    await observability.notifyFailure(new Error("metadata failed"));

    const ends = (await readTranscript(transcriptRun)).filter(
      (line) => line.type === "end",
    );
    expect(ends).toMatchObject([{ outcome: "failure" }]);
    expect(
      JSON.parse(await readFile(join(runDir, "run.json"), "utf8")),
    ).toMatchObject({ agents: [{ outcome: "failure" }] });
  });
});
