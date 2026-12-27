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
import type { AgentEvent } from "./agent-events.js";
import {
  buildPermissionResponseForDecision,
  DEFAULT_PERMISSION_POLICY,
  resolvePermissionDecision,
  resolvePermissionDecisionSync,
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
};

/**
 * Picks the option that approves this one request, or null when none is offered.
 * "Always allow" is not a substitute: it also approves later requests that the
 * policy has not seen.
 */
export function selectPermissionOptionId(
  options: PermissionOption[],
): string | null {
  const allowOnce = options.find((option) => option.kind === "allow_once");
  return allowOnce?.optionId ?? null;
}

/** Auto-approves tool permissions unless a policy refuses the action. */
export function buildPermissionResponse(
  params: RequestPermissionRequest,
  policy: PermissionPolicy = DEFAULT_PERMISSION_POLICY,
): RequestPermissionResponse {
  const decision = resolvePermissionDecisionSync(params, policy);
  return buildPermissionResponseForDecision(params, decision).response;
}

/** Resolves policy and returns the ACP permission response. */
export async function resolvePermissionResponse(
  params: RequestPermissionRequest,
  options: Pick<
    StructuredAgentClientOptions,
    "permissionPolicy" | "onAgentEvent"
  >,
): Promise<RequestPermissionResponse> {
  const policy = options.permissionPolicy ?? DEFAULT_PERMISSION_POLICY;
  options.onAgentEvent?.(createPermissionRequestEvent(params));
  const decision = await resolvePermissionDecision(params, policy);
  const built = buildPermissionResponseForDecision(params, decision);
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

/** Builds the ACP client app with permission and Cursor extension handlers. */
export function createStructuredAgentClientApp(
  options: StructuredAgentClientOptions,
): acp.ClientApp {
  const traceStream = resolveTraceStream(options.trace);

  return acp
    .client({
      name: options.clientInfo.name,
    })
    .onRequest(acp.methods.client.session.requestPermission, (ctx) =>
      resolvePermissionResponse(ctx.params, options),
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
      handleSessionUpdate(ctx.params, options, traceStream);
    });
}
