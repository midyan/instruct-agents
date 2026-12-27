import { inspect } from "node:util";

import { describe, expect, it } from "vitest";

import {
  AgentAbortedError,
  AgentConnectionError,
  AgentRuntimeNotImplementedError,
  AgentSpawnError,
  DuplicateVendorError,
  OverallRuntimeBudgetExhaustedError,
  StructuredOutputError,
  TurnTimeoutError,
  UnknownVendorError,
  UnsupportedVendorOptionError,
} from "../../src/runtime/errors.js";

describe("StructuredOutputError", () => {
  it("stores reason and attempts", () => {
    const attempts = [
      {
        prompt: "task",
        rawText: "{",
        failure: "invalid json",
      },
    ];
    const error = new StructuredOutputError(
      "max_attempts",
      "structured output failed",
      attempts,
    );

    expect(error.name).toBe("StructuredOutputError");
    expect(error.reason).toBe("max_attempts");
    expect(error.message).toBe("structured output failed");
    expect(error.attempts).toEqual(attempts);
  });

  it("serializes to JSON without prompts or raw output", () => {
    const error = new StructuredOutputError(
      "stop_reason",
      "agent stopped early",
      [
        {
          prompt: "task",
          rawText: "done",
          stopReason: "cancelled",
        },
      ],
    );

    expect(error.toJSON()).toEqual({
      name: "StructuredOutputError",
      reason: "stop_reason",
      message: "agent stopped early",
      attempts: [
        {
          prompt: "[redacted: 4 characters]",
          rawText: "[redacted: 4 characters]",
          stopReason: "cancelled",
        },
      ],
    });
  });

  it.each([
    ["JSON.stringify", (error: Error) => JSON.stringify({ error })],
    ["console output", (error: Error) => inspect(error, { depth: 10 })],
    ["copied properties", (error: Error) => JSON.stringify({ ...error })],
  ])("keeps prompts and raw output out of %s", (_name, print) => {
    const error = new StructuredOutputError("max_attempts", "failed", [
      { prompt: "secret prompt", rawText: "secret output", failure: "bad" },
    ]);

    expect(print(error)).toContain("max_attempts");
    expect(print(error)).not.toContain("secret");
    expect(error.attempts[0]).toMatchObject({
      prompt: "secret prompt",
      rawText: "secret output",
    });
  });
});

describe("UnsupportedVendorOptionError", () => {
  it("uses a stable error name", () => {
    const error = new UnsupportedVendorOptionError("unsupported option");
    expect(error.name).toBe("UnsupportedVendorOptionError");
    expect(error.message).toBe("unsupported option");
  });
});

describe("AgentRuntimeNotImplementedError", () => {
  it("uses a stable error name", () => {
    const error = new AgentRuntimeNotImplementedError();
    expect(error.name).toBe("AgentRuntimeNotImplementedError");
  });
});

describe("AgentSpawnError", () => {
  it("wraps the spawn cause", () => {
    const cause = Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    const error = new AgentSpawnError("missing cli", cause);
    expect(error.name).toBe("AgentSpawnError");
    expect(error.cause).toBe(cause);
  });
});

describe("AgentAbortedError", () => {
  it("uses agent_aborted as its message", () => {
    const error = new AgentAbortedError();
    expect(error.name).toBe("AgentAbortedError");
    expect(error.message).toBe("agent_aborted");
  });
});

describe("AgentConnectionError", () => {
  it("uses a stable error name", () => {
    const error = new AgentConnectionError();
    expect(error.name).toBe("AgentConnectionError");
  });
});

describe("TurnTimeoutError", () => {
  it("uses turn_timeout as its message", () => {
    const error = new TurnTimeoutError();
    expect(error.name).toBe("TurnTimeoutError");
    expect(error.message).toBe("turn_timeout");
  });
});

describe("UnknownVendorError", () => {
  it("names the unknown vendor", () => {
    const error = new UnknownVendorError("cursor");
    expect(error.name).toBe("UnknownVendorError");
    expect(error.message).toBe('Unknown vendor "cursor"');
  });
});

describe("DuplicateVendorError", () => {
  it("names the duplicate vendor", () => {
    const error = new DuplicateVendorError("cursor");
    expect(error.name).toBe("DuplicateVendorError");
    expect(error.message).toBe('Vendor "cursor" is already registered');
  });
});

describe("OverallRuntimeBudgetExhaustedError", () => {
  it("uses overall_runtime_budget_exhausted as its message", () => {
    const error = new OverallRuntimeBudgetExhaustedError();
    expect(error.name).toBe("OverallRuntimeBudgetExhaustedError");
    expect(error.message).toBe("overall_runtime_budget_exhausted");
  });
});
