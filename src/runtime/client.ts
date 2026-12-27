import * as acp from "@agentclientprotocol/sdk";
import type {
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionNotification,
} from "@agentclientprotocol/sdk";

import {
  createPermissionOutcomeEvent,
  createPermissionRequestEvent,
} from "./agent-event-helpers.js";
import type { AgentEvent, ToolKind } from "./agent-events.js";
import {
  buildPermissionResponseForDecision,
  DEFAULT_PERMISSION_POLICY,
  resolvePermissionDecision,
  resolvePermissionDecisionSync,
  type PermissionDecision,
  type PermissionPolicy,
} from "./permission-policy.js";
import { resolveTraceStream, writeTraceUpdate } from "./trace.js";
import type { ClientInfo } from "./types.js";

export const CURSOR_LOGIN_METHOD_ID = "cursor_login";
export const CURSOR_ASK_QUESTION_METHOD = "cursor/ask_question";
export const CURSOR_CREATE_PLAN_METHOD = "cursor/create_plan";

export type PermissionOption = RequestPermissionRequest["options"][number];

export type StructuredAgentClientOptions = {
  clientInfo: ClientInfo;
  trace?: boolean | NodeJS.WritableStream;
  onSessionUpdate?: (notification: SessionNotification) => void;
  permissionPolicy?: PermissionPolicy;
  onAgentEvent?: (event: AgentEvent) => void;
  /** Once aborted, every permission request is answered with `cancelled`. */
  cancelSignal?: AbortSignal;
};

/**
 * Picks the option that approves this one request, or null when none is offered.
 * "Always allow" is not a substitute: it also approves later requests that the
 * policy has not seen.
 */
export type SelectPermissionOptionIdOptions = {
  allowPermanentGrants?: boolean;
};

export function selectPermissionOptionId(
  options: PermissionOption[],
  selectionOptions: SelectPermissionOptionIdOptions = {},
): string | null {
  const allowOnce = options.find((option) => option.kind === "allow_once");
  if (allowOnce !== undefined) {
    return allowOnce.optionId;
  }
  if (selectionOptions.allowPermanentGrants === true) {
    const allowAlways = options.find(
      (option) => option.kind === "allow_always",
    );
    return allowAlways?.optionId ?? null;
  }
  return null;
}

/** Auto-approves tool permissions unless a policy refuses the action. */
export function buildPermissionResponse(
  params: RequestPermissionRequest,
  policy: PermissionPolicy = DEFAULT_PERMISSION_POLICY,
): RequestPermissionResponse {
  const decision = resolvePermissionDecisionSync(params, policy);
  return buildPermissionResponseForDecision(params, decision, {
    allowPermanentGrants: policy.allowPermanentGrants,
  }).response;
}

async function decideUnlessCancelled(
  params: RequestPermissionRequest,
  policy: PermissionPolicy,
  signal: AbortSignal | undefined,
): Promise<PermissionDecision | "cancelled"> {
  if (signal === undefined) {
    return resolvePermissionDecision(params, policy);
  }
  if (signal.aborted) {
    return "cancelled";
  }

  let onAbort: () => void = () => {};
  const cancelled = new Promise<"cancelled">((resolve) => {
    onAbort = () => {
      resolve("cancelled");
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });

  try {
    const decision = await Promise.race([
      resolvePermissionDecision(params, policy),
      cancelled,
    ]);
    // `decide` may itself have aborted the run before it returned.
    return signal.aborted ? "cancelled" : decision;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

/** Resolves policy and returns the ACP permission response. */
export async function resolvePermissionResponse(
  params: RequestPermissionRequest,
  options: Pick<
    StructuredAgentClientOptions,
    "permissionPolicy" | "onAgentEvent" | "cancelSignal"
  >,
): Promise<RequestPermissionResponse> {
  const policy = options.permissionPolicy ?? DEFAULT_PERMISSION_POLICY;
  options.onAgentEvent?.(createPermissionRequestEvent(params));
  const decision = await decideUnlessCancelled(
    params,
    policy,
    options.cancelSignal,
  );
  const built = buildPermissionResponseForDecision(params, decision, {
    allowPermanentGrants: policy.allowPermanentGrants,
  });
  options.onAgentEvent?.(
    createPermissionOutcomeEvent(params, built.outcome, built.optionId),
  );
  return built.response;
}

/** Skips Cursor blocking question prompts during unattended runs. */
export function buildSkippedAskQuestionResponse(): {
  outcome: { outcome: "skipped" };
} {
  return { outcome: { outcome: "skipped" } };
}

/** Accepts Cursor plan approval so structured turns can continue. */
export function buildAcceptedCreatePlanResponse(): {
  outcome: { outcome: "accepted" };
} {
  return { outcome: { outcome: "accepted" } };
}

function handleSessionUpdate(
  notification: SessionNotification,
  options: StructuredAgentClientOptions,
  traceStream: NodeJS.WritableStream | null,
): void {
  options.onSessionUpdate?.(notification);
  writeTraceUpdate(traceStream, notification);
}

/**
 * Remembers the kind each tool call was announced with. Agents may leave it out
 * of the permission request, and `byKind` rules cannot apply without it.
 */
function createToolKindTracker(): {
  observe: (notification: SessionNotification) => void;
  fillIn: (params: RequestPermissionRequest) => RequestPermissionRequest;
} {
  const kinds = new Map<string, ToolKind>();
  const keyFor = (sessionId: string, toolCallId: string): string =>
    JSON.stringify([sessionId, toolCallId]);

  return {
    observe({ sessionId, update }) {
      if (
        update.sessionUpdate !== "tool_call" &&
        update.sessionUpdate !== "tool_call_update"
      ) {
        return;
      }
      if (update.kind !== undefined && update.kind !== null) {
        kinds.set(keyFor(sessionId, update.toolCallId), update.kind);
      }
    },
    fillIn(params) {
      const { toolCall } = params;
      if (toolCall.kind !== undefined && toolCall.kind !== null) {
        return params;
      }
      const kind = kinds.get(keyFor(params.sessionId, toolCall.toolCallId));
      return kind === undefined
        ? params
        : { ...params, toolCall: { ...toolCall, kind } };
    },
  };
}

/** Builds the ACP client app with permission and Cursor extension handlers. */
export function createStructuredAgentClientApp(
  options: StructuredAgentClientOptions,
): acp.ClientApp {
  const traceStream = resolveTraceStream(options.trace);
  const toolKinds = createToolKindTracker();

  return acp
    .client({
      name: options.clientInfo.name,
    })
    .onRequest(acp.methods.client.session.requestPermission, (ctx) =>
      resolvePermissionResponse(toolKinds.fillIn(ctx.params), options),
    )
    .onRequest(
      CURSOR_ASK_QUESTION_METHOD,
      (params: unknown) => params,
      () => buildSkippedAskQuestionResponse(),
    )
    .onRequest(
      CURSOR_CREATE_PLAN_METHOD,
      (params: unknown) => params,
      () => buildAcceptedCreatePlanResponse(),
    )
    .onNotification(acp.methods.client.session.update, (ctx) => {
      toolKinds.observe(ctx.params);
      handleSessionUpdate(ctx.params, options, traceStream);
    });
}
