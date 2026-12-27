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
 * Per-kind overrides. With no policy, everything is allowed. When `byKind` has
 * entries, kinds you omit default to deny. A request with no kind is denied when
 * every listed kind is deny, or when any listed kind is deny.
 */
export type PermissionPolicy = {
  byKind?: Partial<Record<ToolKind, PermissionDecision>>;
  decide?: (
    context: PermissionPolicyContext,
  ) => PermissionDecision | Promise<PermissionDecision>;
  /** When true, an allow decision may select `allow_always`. Defaults to false. */
  allowPermanentGrants?: boolean;
};

export const DEFAULT_PERMISSION_POLICY: PermissionPolicy = {};

function normalizeDecideResult(
  result: PermissionDecision | undefined,
): PermissionDecision {
  return result === "allow" ? "allow" : "deny";
}

function hasByKindRules(policy: PermissionPolicy): boolean {
  const rules = policy.byKind;
  return rules !== undefined && Object.keys(rules).length > 0;
}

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
    return normalizeDecideResult(result);
  }

  const kind = params.toolCall.kind;
  if (kind === null || kind === undefined) {
    if (!hasByKindRules(policy)) {
      return "allow";
    }
    const decisions = Object.values(policy.byKind ?? {});
    if (decisions.length > 0 && decisions.every((d) => d === "deny")) {
      return "deny";
    }
    return decisions.includes("deny") ? "deny" : "allow";
  }

  const configured = policy.byKind?.[kind];
  if (configured !== undefined) {
    return configured;
  }
  return hasByKindRules(policy) ? "deny" : "allow";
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
    const result = await policy.decide({
      sessionId: params.sessionId,
      toolCall: params.toolCall,
    });
    return normalizeDecideResult(result);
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

export type BuildPermissionResponseOptions = {
  allowPermanentGrants?: boolean;
};

export function buildPermissionResponseForDecision(
  params: RequestPermissionRequest,
  decision: PermissionDecision | "cancelled",
  options: BuildPermissionResponseOptions = {},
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

  const optionId = selectPermissionOptionId(params.options, {
    allowPermanentGrants: options.allowPermanentGrants === true,
  });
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
