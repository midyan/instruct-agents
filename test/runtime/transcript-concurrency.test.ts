import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  createTranscriptRun,
  openTranscriptAgent,
} from "../../src/runtime/transcript.js";

describe("concurrent transcript runs", () => {
  it("gives concurrent runs with the same startedAt separate complete transcripts", async () => {
    const rootDir = await mkdtemp(join(tmpdir(), "structured-agents-"));
    const startedAt = Date.parse("2026-09-22T20:30:00.000Z");

    const [first, second] = await Promise.all([
      createTranscriptRun({ rootDir, startedAt }),
      createTranscriptRun({ rootDir, startedAt }),
    ]);

    expect(first.runDir).not.toBe(second.runDir);

    const firstRecorder = await openTranscriptAgent(first, {
      name: "First",
      model: "composer-2.5",
      vendor: "cursor",
    });
    const secondRecorder = await openTranscriptAgent(second, {
      name: "Second",
      model: "composer-2.5",
      vendor: "cursor",
    });

    await firstRecorder.recordPrompt("first-only", 0);
    await secondRecorder.recordPrompt("second-only", 0);
    await firstRecorder.finish("success", Date.now());
    await secondRecorder.finish("success", Date.now());

    const firstText = await readFile(firstRecorder.filePath, "utf8");
    const secondText = await readFile(secondRecorder.filePath, "utf8");

    expect(firstText).toContain("first-only");
    expect(firstText).not.toContain("second-only");
    expect(secondText).toContain("second-only");
    expect(secondText).not.toContain("first-only");
  });
});
