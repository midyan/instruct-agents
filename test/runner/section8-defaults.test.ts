import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { RunNotStartedError, cursorCloud } from "../../src/runner/index.js";
import {
  agent,
  fakeCursor,
  healthy,
  input,
  key,
  resetHarness,
  warnings,
} from "./helpers/contract-harness.js";

describe("H11-350 §8 defaults", () => {
  it("QA-002: incomplete logs warn by default without requireLogs", async () => {
    resetHarness();
    const lossy = () =>
      fakeCursor({ runs: [healthy], expired: () => true }).runner;
    const outcome = await agent().run(input, { runner: lossy() });
    expect(outcome.state).toBe("succeeded");
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toMatch(/Logs are/);
  });

  it("QA-004: persistRawJournal writes journal.jsonl under a temp dir", async () => {
    resetHarness();
    const root = await mkdtemp(join(tmpdir(), "ia-journal-"));
    const f = fakeCursor({ runs: [healthy], expired: () => false });
    const bound = agent();
    const outcome = await bound.run(input, {
      runner: f.runner,
      persistRawJournal: true,
      persistRawJournalDir: root,
    });
    expect(outcome.state).toBe("succeeded");
    const journal = await readFile(
      join(root, outcome.ref.runId, "journal.jsonl"),
      "utf8",
    );
    expect(journal.length).toBeGreaterThan(0);
  });

  it("QA-005: cursorCloud refuses localhost MCP before launch", async () => {
    await assert.rejects(
      agent().run(input, {
        runner: cursorCloud({ apiKey: key, network: "open" }),
        mcpServers: [
          {
            type: "http",
            name: "local",
            url: "http://127.0.0.1:3000/mcp",
            headers: [],
          },
        ],
      }),
      RunNotStartedError,
    );
  });
});
