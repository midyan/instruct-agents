import type { SessionNotification, ToolKind } from "@agentclientprotocol/sdk";

export type { ToolKind };

export type AgentEventBase = {
  sessionId: string;
  at: number;
};

export type AgentSessionStartedEvent = AgentEventBase & {
  type: "session_started";
};

export type AgentMessageEvent = AgentEventBase & {
  type: "agent_message" | "agent_message_chunk";
  text: string;
};

export type AgentThoughtEvent = AgentEventBase & {
  type: "agent_thought" | "agent_thought_chunk";
  text: string;
};

export type AgentToolCallEvent = AgentEventBase & {
  type: "tool_call" | "tool_call_update" | "tool_call_content_chunk";
  toolCallId: string;
  title?: string;
  kind?: ToolKind;
  status?: string;
  name?: string;
};

export type AgentTerminalEvent = AgentEventBase & {
  type: "terminal_output_chunk" | "terminal_update";
  text: string;
};

export type AgentPermissionRequestEvent = AgentEventBase & {
  type: "permission_request";
  toolCallId: string;
  title?: string;
  kind?: ToolKind;
  name?: string;
};

export type AgentPermissionOutcomeEvent = AgentEventBase & {
  type: "permission_outcome";
  toolCallId: string;
  title?: string;
  kind?: ToolKind;
  outcome: "allowed" | "denied" | "cancelled";
  optionId?: string;
};

export type AgentUnknownUpdateEvent = AgentEventBase & {
  type: "unknown_update";
  sessionUpdate: string;
};

export type AgentEvent =
  | AgentSessionStartedEvent
  | AgentMessageEvent
  | AgentThoughtEvent
  | AgentToolCallEvent
  | AgentTerminalEvent
  | AgentPermissionRequestEvent
  | AgentPermissionOutcomeEvent
  | AgentUnknownUpdateEvent;

function readStringField(
  value: Record<string, unknown>,
  key: string,
): string | undefined {
  const field = value[key];
  return typeof field === "string" ? field : undefined;
}

function readTextContent(update: Record<string, unknown>): string | null {
  const content = update.content;
  if (
    typeof content !== "object" ||
    content === null ||
    (content as { type?: string }).type !== "text" ||
    typeof (content as { text?: unknown }).text !== "string"
  ) {
    return null;
  }

  return (content as { text: string }).text;
}

function baseFields(
  notification: SessionNotification,
  at: number,
): AgentEventBase {
  return {
    sessionId: notification.sessionId,
    at,
  };
}

function mapToolCallUpdate(
  base: AgentEventBase,
  sessionUpdate: AgentToolCallEvent["type"],
  update: Record<string, unknown>,
): AgentToolCallEvent | null {
  const toolCallId = readStringField(update, "toolCallId");
  if (toolCallId === undefined) {
    return null;
  }

  const kind = update.kind;
  const normalizedKind =
    typeof kind === "string" ? (kind as ToolKind) : undefined;

  return {
    ...base,
    type: sessionUpdate,
    toolCallId,
    title: readStringField(update, "title"),
    kind: normalizedKind,
    status: readStringField(update, "status"),
    name: readStringField(update, "name"),
  };
}

const KNOWN_SESSION_UPDATES = new Set([
  "agent_message",
  "agent_message_chunk",
  "agent_thought",
  "agent_thought_chunk",
  "tool_call",
  "tool_call_update",
  "tool_call_content_chunk",
  "terminal_output_chunk",
  "terminal_update",
]);

/** Maps one ACP session notification to zero or one structured agent event. */
export function mapSessionNotificationToAgentEvent(
  notification: SessionNotification,
  at: number = Date.now(),
): AgentEvent | null {
  const update = notification.update as Record<string, unknown>;
  const sessionUpdate = readStringField(update, "sessionUpdate");
  if (sessionUpdate === undefined) {
    return null;
  }

  const base = baseFields(notification, at);

  if (
    sessionUpdate === "agent_message" ||
    sessionUpdate === "agent_message_chunk"
  ) {
    const text = readTextContent(update);
    if (text === null) {
      return null;
    }

    return {
      ...base,
      type: sessionUpdate,
      text,
    };
  }

  if (
    sessionUpdate === "agent_thought" ||
    sessionUpdate === "agent_thought_chunk"
  ) {
    const text = readTextContent(update);
    if (text === null) {
      return null;
    }

    return {
      ...base,
      type: sessionUpdate,
      text,
    };
  }

  if (
    sessionUpdate === "tool_call" ||
    sessionUpdate === "tool_call_update" ||
    sessionUpdate === "tool_call_content_chunk"
  ) {
    return mapToolCallUpdate(base, sessionUpdate, update);
  }

  if (
    sessionUpdate === "terminal_output_chunk" ||
    sessionUpdate === "terminal_update"
  ) {
    const delta = readStringField(update, "delta");
    const output = readStringField(update, "output");
    const text = delta ?? output;
    if (text === undefined) {
      return null;
    }

    return {
      ...base,
      type: sessionUpdate,
      text,
    };
  }

  if (KNOWN_SESSION_UPDATES.has(sessionUpdate)) {
    return null;
  }

  return {
    ...base,
    type: "unknown_update",
    sessionUpdate,
  };
}

export function createSessionStartedEvent(
  sessionId: string,
  at: number = Date.now(),
): AgentSessionStartedEvent {
  return {
    type: "session_started",
    sessionId,
    at,
  };
}
