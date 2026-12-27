import { mkdir, mkdtemp, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

const fixedSuffix = vi.hoisted(() => ({
  value: Buffer.from("a1b2c3d4", "hex"),
}));

vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:crypto")>();
  return {
    ...actual,
    randomBytes: () => fixedSuffix.value,
  };
});

import { createTranscriptRun } from "../../src/runtime/transcript.js";
import { TranscriptRunConflictError } from "../../src/runtime/errors.js";

describe("transcript run path conflicts", () => {
  it("refuses a pre-existing transcript run directory", async () => {
    const rootDir = await mkdtemp(join(tmpdir(), "structured-agents-"));
    const startedAt = Date.parse("2026-09-22T20:30:00.000Z");

    await createTranscriptRun({ rootDir, startedAt });
    await expect(
      createTranscriptRun({ rootDir, startedAt }),
    ).rejects.toBeInstanceOf(TranscriptRunConflictError);
  });

  it("refuses a symlink at the transcript run path", async () => {
    const startedAt = Date.parse("2026-09-22T20:30:00.000Z");
    const stamp = new Date(startedAt).toISOString().replaceAll(":", "-");
    const suffixHex = fixedSuffix.value.toString("hex");
    const rootDir = await mkdtemp(join(tmpdir(), "structured-agents-"));
    const target = join(rootDir, "target");
    await mkdir(target);
    await symlink(target, join(rootDir, `${stamp}-${suffixHex}`), "dir");

    await expect(
      createTranscriptRun({ rootDir, startedAt }),
    ).rejects.toBeInstanceOf(TranscriptRunConflictError);
  });
});
