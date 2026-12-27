import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  Jev,
  createTranscriptRun,
  runStructuredAgent,
} from "../../src/runtime/index.js";
import type { AgentLogEvent } from "../../src/runtime/index.js";
import {
  JEV_BASE_URL_ENV,
  resolveJevProcess,
} from "../../src/vendors/index.js";
import { resolveJevBaseUrl } from "../../src/vendors/jev/shim-security.mjs";

const SECRET_URL = "https://canary:secret-pwd@bad host:99999";

const jevDefinition = {
  name: "jev-url-check",
  cwd: process.cwd(),
  vendor: Jev.vendor,
  model: Jev.model.fast,
  prompt: "noop",
  responseOptions: ["implement", "review_only"] as const,
  responseSchema: z.object({ next: z.string() }),
  defaultTimeoutMs: 60_000,
};

describe("JEV_BASE_URL log redaction", () => {
  it("does not echo the supplied value in validation errors", () => {
    expect(() => resolveJevBaseUrl(SECRET_URL)).toThrow(
      /JEV_BASE_URL must be a valid https URL/,
    );
    try {
      resolveJevBaseUrl(SECRET_URL);
    } catch (error) {
      const text = String(error);
      expect(text).not.toContain("canary");
      expect(text).not.toContain("secret-pwd");
    }
  });

  it("does not leak credentials in resolve errors, logs, or transcripts", async () => {
    expect(() =>
      resolveJevProcess(
        {
          model: Jev.model.fast,
          responseOptions: ["implement"],
        },
        { [JEV_BASE_URL_ENV]: SECRET_URL },
      ),
    ).toThrow(/JEV_BASE_URL must be a valid https URL/);

    const rootDir = await mkdtemp(join(tmpdir(), "structured-agents-"));
    const transcriptRun = await createTranscriptRun({ rootDir });
    const events: AgentLogEvent[] = [];
    const stderrChunks: string[] = [];
    const originalWrite = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((
      chunk: string | Uint8Array,
      ...args: unknown[]
    ) => {
      stderrChunks.push(String(chunk));
      return originalWrite(chunk as never, ...(args as never[]));
    }) as typeof process.stderr.write;

    try {
      await expect(
        runStructuredAgent(jevDefinition, "task", {
          env: { [JEV_BASE_URL_ENV]: SECRET_URL },
          transcriptRun,
          onLog: (event) => {
            events.push(event);
          },
          trace: false,
        }),
      ).rejects.toThrow(/JEV_BASE_URL must be a valid https URL/);
    } finally {
      process.stderr.write = originalWrite;
    }

    const combined = [
      ...events.map((event) => JSON.stringify(event)),
      ...stderrChunks,
    ].join("\n");
    expect(combined).not.toContain("canary");
    expect(combined).not.toContain("secret-pwd");
  });
});
