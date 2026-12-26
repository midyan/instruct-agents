import { describe, expect, it } from "vitest";

import {
  createSessionStartedEvent,
  mapSessionNotificationToAgentEvent,
} from "../../src/runtime/agent-events.js";

describe("mapSessionNotificationToAgentEvent", () => {
  it("maps message chunks to typed agent events", () => {
    const event = mapSessionNotificationToAgentEvent(
      {
        sessionId: "session-1",
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "hello" },
        },
      },
      1,
    );

    expect(event).toEqual({
      type: "agent_message_chunk",
      sessionId: "session-1",
      at: 1,
      text: "hello",
    });
  });

  it("maps tool calls with kind and title", () => {
    const event = mapSessionNotificationToAgentEvent(
      {
        sessionId: "session-2",
        update: {
          sessionUpdate: "tool_call",
          toolCallId: "call-1",
          title: "Read file",
          kind: "read",
          status: "pending",
        },
      },
      2,
    );

    expect(event).toMatchObject({
      type: "tool_call",
      toolCallId: "call-1",
      title: "Read file",
      kind: "read",
    });
  });
});

describe("createSessionStartedEvent", () => {
  it("includes the session id", () => {
    expect(createSessionStartedEvent("abc", 9)).toEqual({
      type: "session_started",
      sessionId: "abc",
      at: 9,
    });
  });
});
