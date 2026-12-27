import type { RequestPermissionRequest } from "@agentclientprotocol/sdk";

import type { PermissionOption } from "./client.js";
import { selectPermissionOptionId } from "./client.js";
import type { ToolKind } from "./agent-events.js";

export type PermissionPolicyContext = {
  sessionId: string;
  toolCall: RequestPermissionRequest["toolCall"];
};

export type PermissionDecision = "allow" | "deny";

/**
 * Per-kind overrides; omitted kinds default to allow (same as 0.2.x). A tool
 * call whose kind is unknown is denied when any kind is denied.
 */
export type PermissionPolicy = {
  byKind?: Partial<Record<ToolKind, PermissionDecision>>;
  decide?: (
    context: PermissionPolicyContext,
  ) => PermissionDecision | Promise<PermissionDecision>;
};

export const DEFAULT_PERMISSION_POLICY: PermissionPolicy = {};

function resolvePermissionDecisionFromPolicy(
  params: RequestPermissionRequest,
  policy: PermissionPolicy,
): PermissionDecision {
  if (policy.decide !== undefined) {
    const result = policy.decide({
      sessionId: params.sessionId,
      toolCall: params.toolCall,
    });
    if (result instanceof Promise) {
      throw new Error(
        "Synchronous permission resolution does not support async decide callbacks",
      );
    }
    return result;
  }

  const kind = params.toolCall.kind;
  if (kind === null || kind === undefined) {
    // It could be a kind the caller denied, so a deny rule has to win.
    return Object.values(policy.byKind ?? {}).includes("deny")
      ? "deny"
      : "allow";
  }

  const configured = policy.byKind?.[kind];
  return configured ?? "allow";
}

export function resolvePermissionDecisionSync(
  params: RequestPermissionRequest,
  policy: PermissionPolicy = DEFAULT_PERMISSION_POLICY,
): PermissionDecision {
  return resolvePermissionDecisionFromPolicy(params, policy);
}

export async function resolvePermissionDecision(
  params: RequestPermissionRequest,
  policy: PermissionPolicy = DEFAULT_PERMISSION_POLICY,
): Promise<PermissionDecision> {
  if (policy.decide !== undefined) {
    return policy.decide({
      sessionId: params.sessionId,
      toolCall: params.toolCall,
    });
  }

  return resolvePermissionDecisionFromPolicy(params, policy);
}

function selectDenyOptionId(options: PermissionOption[]): string | null {
  const rejectOnce = options.find((option) => option.kind === "reject_once");
  if (rejectOnce !== undefined) {
    return rejectOnce.optionId;
  }

  const rejectAlways = options.find(
    (option) => option.kind === "reject_always",
  );
  if (rejectAlways !== undefined) {
    return rejectAlways.optionId;
  }

  const anyReject = options.find((option) => option.kind.startsWith("reject"));
  return anyReject?.optionId ?? null;
}

export type PermissionOutcomeKind = "allowed" | "denied" | "cancelled";

export function buildPermissionResponseForDecision(
  params: RequestPermissionRequest,
  decision: PermissionDecision | "cancelled",
): {
  response: {
    outcome:
      { outcome: "cancelled" } | { outcome: "selected"; optionId: string };
  };
  outcome: PermissionOutcomeKind;
  optionId?: string;
} {
  if (decision === "cancelled") {
    return {
      response: { outcome: { outcome: "cancelled" } },
      outcome: "cancelled",
    };
  }

  if (decision === "deny") {
    const optionId = selectDenyOptionId(params.options);
    if (optionId === null) {
      return {
        response: { outcome: { outcome: "cancelled" } },
        outcome: "cancelled",
      };
    }

    return {
      response: {
        outcome: {
          outcome: "selected",
          optionId,
        },
      },
      outcome: "denied",
      optionId,
    };
  }

  const optionId = selectPermissionOptionId(params.options);
  if (optionId === null) {
    return {
      response: { outcome: { outcome: "cancelled" } },
      outcome: "cancelled",
    };
  }

  return {
    response: {
      outcome: {
        outcome: "selected",
        optionId,
      },
    },
    outcome: "allowed",
    optionId,
  };
}
