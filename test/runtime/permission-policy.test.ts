import { describe, expect, it } from "vitest";

import { buildPermissionResponse } from "../../src/runtime/client.js";
import { resolvePermissionDecisionSync } from "../../src/runtime/permission-policy.js";

const permissionParams = {
  sessionId: "session-1",
  toolCall: {
    toolCallId: "tool-1",
    title: "Run command",
    kind: "execute" as const,
  },
  options: [
    {
      kind: "reject_once" as const,
      name: "Reject",
      optionId: "reject",
    },
    {
      kind: "allow_once" as const,
      name: "Allow once",
      optionId: "allow-once",
    },
  ],
};

describe("resolvePermissionDecisionSync", () => {
  it("approves everything by default", () => {
    expect(resolvePermissionDecisionSync(permissionParams)).toBe("allow");
  });

  it("denies when the tool kind is blocked", () => {
    expect(
      resolvePermissionDecisionSync(permissionParams, {
        byKind: { execute: "deny" },
      }),
    ).toBe("deny");
  });
});

describe("buildPermissionResponse with policy", () => {
  it("selects reject when the policy denies the kind", () => {
    expect(
      buildPermissionResponse(permissionParams, {
        byKind: { execute: "deny" },
      }),
    ).toEqual({
      outcome: {
        outcome: "selected",
        optionId: "reject",
      },
    });
  });
});
