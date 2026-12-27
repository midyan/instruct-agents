import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  Composer,
  createTranscriptRun,
  runStructuredAgent,
} from "../../src/runtime/index.js";
import { createAgentRunObservability } from "../../src/runtime/run-observability.js";
import { fixturePath } from "../helpers/fixtures.js";
import { trackUnhandledRejections } from "../helpers/processes.js";

const definition = {
  name: "Recorder",
  cwd: process.cwd(),
  vendor: Composer.vendor,
  model: Composer.model.composer25,
  prompt: "Return structured success.",
  responseSchema: z.object({ ok: z.boolean() }),
  defaultTimeoutMs: 60_000,
};

async function createRun() {
  const rootDir = await mkdtemp(join(tmpdir(), "structured-agents-"));
  return createTranscriptRun({ rootDir });
}

function messageChunk(text: string) {
  return {
    sessionId: "session-1",
    update: {
      sessionUpdate: "agent_message_chunk" as const,
      content: { type: "text" as const, text },
    },
  };
}

async function settle(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 50);
  });
}

describe("transcript write failures", () => {
  it("contains failed session update writes and warns once", async () => {
    const transcriptRun = await createRun();
    const warnings = vi
      .spyOn(process, "emitWarning")
      .mockImplementation(() => undefined);
    const tracker = trackUnhandledRejections();

    try {
      const observability = await createAgentRunObservability({
        definition,
        timeoutMs: 60_000,
        startedAt: Date.now(),
        runOptions: { transcriptRun, onLog: () => {} },
      });
      await rm(transcriptRun.runDir, { recursive: true });

      observability.handleSessionUpdate(messageChunk("one"));
      observability.handleSessionUpdate(messageChunk("two"));
      await settle();

      expect(tracker.unhandled).toEqual([]);
      expect(warnings).toHaveBeenCalledOnce();
      expect(String(warnings.mock.calls[0]?.[0])).toContain("ENOENT");
    } finally {
      tracker.dispose();
      warnings.mockRestore();
    }
  });

  it("keeps the host alive when the transcript directory disappears mid-run", async () => {
    const transcriptRun = await createRun();
    const warnings = vi
      .spyOn(process, "emitWarning")
      .mockImplementation(() => undefined);
    const tracker = trackUnhandledRejections();

    try {
      await expect(
        runStructuredAgent(definition, "task", {
          process: {
            command: process.execPath,
            args: [fixturePath("remove-directory.mjs")],
          },
          env: { FIXTURE_REMOVE_DIR: transcriptRun.runDir },
          transcriptRun,
          onLog: () => {},
          trace: false,
        }),
      ).rejects.toMatchObject({ code: "ENOENT" });
      await settle();

      expect(tracker.unhandled).toEqual([]);
    } finally {
      tracker.dispose();
      warnings.mockRestore();
    }
  });
});
