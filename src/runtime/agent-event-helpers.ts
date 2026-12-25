import type { RequestPermissionRequest } from "@agentclientprotocol/sdk";

import type {
  AgentPermissionOutcomeEvent,
  AgentPermissionRequestEvent,
  ToolKind,
} from "./agent-events.js";
import type { PermissionOutcomeKind } from "./permission-policy.js";

function toolCallFields(toolCall: RequestPermissionRequest["toolCall"]): {
  toolCallId: string;
  title?: string;
  kind?: ToolKind;
  name?: string;
} {
  return {
    toolCallId: toolCall.toolCallId,
    title: toolCall.title ?? undefined,
    kind: toolCall.kind ?? undefined,
    name: toolCall.name ?? undefined,
  };
}

export function createPermissionRequestEvent(
  params: RequestPermissionRequest,
  at: number = Date.now(),
): AgentPermissionRequestEvent {
  return {
    type: "permission_request",
    sessionId: params.sessionId,
    at,
    ...toolCallFields(params.toolCall),
  };
}

export function createPermissionOutcomeEvent(
  params: RequestPermissionRequest,
  outcome: PermissionOutcomeKind,
  optionId: string | undefined,
  at: number = Date.now(),
): AgentPermissionOutcomeEvent {
  return {
    type: "permission_outcome",
    sessionId: params.sessionId,
    at,
    ...toolCallFields(params.toolCall),
    outcome,
    ...(optionId === undefined ? {} : { optionId }),
  };
}
