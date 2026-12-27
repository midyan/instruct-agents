import { describe, expect, it } from "vitest";

import { buildPermissionResponse } from "../../src/runtime/client.js";
import {
  buildPermissionResponseForDecision,
  resolvePermissionDecisionSync,
} from "../../src/runtime/permission-policy.js";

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

  it("denies unlisted kinds when byKind is set", () => {
    expect(
      resolvePermissionDecisionSync(
        {
          ...permissionParams,
          toolCall: {
            ...permissionParams.toolCall,
            kind: "other",
          },
        },
        {
          byKind: { execute: "deny", edit: "deny", fetch: "deny" },
        },
      ),
    ).toBe("deny");
  });

  it("treats a decide callback that returns undefined as deny", () => {
    expect(
      resolvePermissionDecisionSync(permissionParams, {
        decide: () => undefined as unknown as "allow",
      }),
    ).toBe("deny");
  });
});

describe("resolvePermissionDecisionSync without a tool kind", () => {
  const withoutKind = {
    ...permissionParams,
    toolCall: { toolCallId: "tool-1", title: "Run command" },
  };

  it.each([undefined, null])("obeys a deny rule when kind is %s", (kind) => {
    expect(
      resolvePermissionDecisionSync(
        { ...withoutKind, toolCall: { ...withoutKind.toolCall, kind } },
        { byKind: { read: "allow", execute: "deny" } },
      ),
    ).toBe("deny");
  });

  it("allows when no kind is denied", () => {
    expect(resolvePermissionDecisionSync(withoutKind)).toBe("allow");
    expect(
      resolvePermissionDecisionSync(withoutKind, {
        byKind: { execute: "allow" },
      }),
    ).toBe("allow");
  });

  it("leaves the decision to decide when it is set", () => {
    expect(
      resolvePermissionDecisionSync(withoutKind, {
        byKind: { execute: "deny" },
        decide: () => "allow",
      }),
    ).toBe("allow");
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

describe("buildPermissionResponseForDecision", () => {
  it("reports allowed only with the allow-once option", () => {
    expect(
      buildPermissionResponseForDecision(permissionParams, "allow"),
    ).toEqual({
      response: { outcome: { outcome: "selected", optionId: "allow-once" } },
      outcome: "allowed",
      optionId: "allow-once",
    });
  });

  it.each(["allow_always", "reject_once", "reject_always"] as const)(
    "cancels instead of answering an approval with %s",
    (kind) => {
      expect(
        buildPermissionResponseForDecision(
          {
            ...permissionParams,
            options: [{ kind, name: "Option", optionId: "only" }],
          },
          "allow",
        ),
      ).toEqual({
        response: { outcome: { outcome: "cancelled" } },
        outcome: "cancelled",
      });
    },
  );

  it("selects allow_always only when permanent grants are opted in", () => {
    expect(
      buildPermissionResponseForDecision(
        {
          ...permissionParams,
          options: [
            { kind: "allow_always", name: "Always", optionId: "always" },
          ],
        },
        "allow",
        { allowPermanentGrants: true },
      ),
    ).toEqual({
      response: { outcome: { outcome: "selected", optionId: "always" } },
      outcome: "allowed",
      optionId: "always",
    });
  });
});

describe("resolvePermissionDecisionSync with every kind denied", () => {
  const denyAllKinds = {
    read: "deny",
    edit: "deny",
    delete: "deny",
    move: "deny",
    execute: "deny",
    fetch: "deny",
    other: "deny",
  } as const;

  it("denies a permission request with no kind", () => {
    expect(
      resolvePermissionDecisionSync(
        {
          ...permissionParams,
          toolCall: { toolCallId: "tool-1", title: "Run command" },
        },
        { byKind: denyAllKinds },
      ),
    ).toBe("deny");
  });
});
