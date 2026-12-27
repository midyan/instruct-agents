import assert from "node:assert/strict";
import { describe, expect, it } from "vitest";

import { cursorPayloadSlot } from "../../src/runner/cursor-limitation-mappers.js";
import { outcomeFromBody } from "../../src/runner/outcome.js";
import {
  agent,
  calls,
  end,
  fakeCursor,
  input,
  reasons,
  states,
} from "./helpers/contract-harness.js";
import {
  ptHangShellTimeout,
  ptMoutCutUnflagged,
  ptOut3Omitted,
  taskNestedSubagent,
} from "./fixtures/ia3-cursor-sse.js";

describe("IA-3 cursor mapper contracts", () => {
  it("PT-out3: flagged omission → incomplete arguments/output", async () => {
    const o = await agent().run(input, {
      runner: fakeCursor({
        runs: [{ events: [...ptOut3Omitted, ...end("9")], text: "{}" }],
      }).runner,
    });
    expect(o.logs.overall).toBe("incomplete");
    expect(states(o)[2]).toBe("incomplete");
    expect(reasons(o)).toContain("omitted_by_provider");
  });

  it("PT-mout1: cut output without truncated flag → cut loss", () => {
    const slot = cursorPayloadSlot(
      {
        success: {
          content: [{ text: { outputLocation: { sizeBytes: "67617" } } }],
        },
      },
      {},
      "result",
    );
    assert.ok("cutFrom" in slot && slot.cutFrom === null);
  });

  it("PT-mout1: run outcome marks tool_output incomplete", async () => {
    const o = await agent().run(input, {
      runner: fakeCursor({
        runs: [{ events: [...ptMoutCutUnflagged(), ...end("9")], text: "{}" }],
      }).runner,
    });
    assert.equal(o.logs.channels.tool_output.state, "incomplete");
    assert.ok(reasons(o).includes("cut"));
  });

  it("PT-hang: SHELL_BACKGROUND_REASON_TIMEOUT → failed, not success", () => {
    const seen = outcomeFromBody({
      success: {
        stdout: "HANG PT-hang started\n",
        backgroundReason: "SHELL_BACKGROUND_REASON_TIMEOUT",
      },
    });
    assert.equal(seen.status, "failed");
  });

  it("PT-hang: mapper marks shell timeout as failed", async () => {
    const o = await agent().run(input, {
      runner: fakeCursor({
        runs: [{ events: [...ptHangShellTimeout, ...end("9")], text: "{}" }],
      }).runner,
    });
    assert.deepEqual(
      o.toolCalls!.map((c) => [c.callId, c.status]),
      [["c-hang", "failed"]],
    );
  });

  it("Task subagent: nested parent stream when child id unreadable", async () => {
    const o = await agent().run(input, {
      runner: fakeCursor({
        runs: [{ events: [...taskNestedSubagent(), ...end("9")], text: "{}" }],
      }).runner,
    });
    expect(calls(o)).toEqual([
      "c-task:task:completed",
      "c-suba:run_terminal_cmd:completed",
    ]);
    expect(o.toolCalls!.find((c) => c.callId === "c-suba")?.agent).toBe(
      "bc-sub",
    );
    expect(reasons(o)).toContain("subagent_nested_only");
    expect(reasons(o)).not.toContain("subagent_log_not_read");
    expect(o.logs.overall).toBe("incomplete");
    expect(o.logs.channels.tool_calls.because).toContain(
      "subagent_nested_only",
    );
  });
});
