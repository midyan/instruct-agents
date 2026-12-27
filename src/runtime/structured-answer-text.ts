import type { SessionNotification } from "@agentclientprotocol/sdk";

function readAgentMessageText(update: Record<string, unknown>): string | null {
  const sessionUpdate = update.sessionUpdate;
  if (
    sessionUpdate !== "agent_message_chunk" &&
    sessionUpdate !== "agent_message"
  ) {
    return null;
  }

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

function isToolBoundary(update: Record<string, unknown>): boolean {
  const sessionUpdate = update.sessionUpdate;
  return (
    sessionUpdate === "tool_call" ||
    sessionUpdate === "tool_call_update" ||
    sessionUpdate === "tool_call_content_chunk"
  );
}

/** Tracks message text after the last tool call in a structured-output turn. */
export function createStructuredAnswerTextTracker(): {
  observe: (notification: SessionNotification) => void;
  resolveAnswerText: (fullRawText: string) => string;
  reset: () => void;
} {
  const segments: string[] = [""];

  return {
    observe(notification: SessionNotification) {
      const update = notification.update as Record<string, unknown>;
      if (isToolBoundary(update)) {
        segments.push("");
        return;
      }

      const text = readAgentMessageText(update);
      if (text !== null) {
        segments[segments.length - 1] += text;
      }
    },
    resolveAnswerText(fullRawText: string): string {
      if (segments.length === 1) {
        return fullRawText;
      }

      const tail = segments[segments.length - 1] ?? "";
      return tail.trim().length > 0 ? tail : fullRawText;
    },
    reset() {
      segments.length = 0;
      segments.push("");
    },
  };
}
