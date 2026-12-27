import type { SessionNotification } from "@agentclientprotocol/sdk";

import { describe, expect, it } from "vitest";

import { createStructuredAnswerTextTracker } from "../../src/runtime/structured-answer-text.js";

function messageChunk(text: string): SessionNotification {
  return {
    sessionId: "s1",
    update: {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text },
    },
  };
}

function toolCall(): SessionNotification {
  return {
    sessionId: "s1",
    update: {
      sessionUpdate: "tool_call",
      toolCallId: "call-1",
      title: "Read",
    },
  } as unknown as SessionNotification;
}

describe("createStructuredAnswerTextTracker", () => {
  it("returns full raw text when no tool calls were observed", () => {
    const tracker = createStructuredAnswerTextTracker();
    tracker.observe(messageChunk('{"verdict":"pass"}'));
    tracker.observe(messageChunk(' then {"verdict":"fail"}'));

    expect(tracker.resolveAnswerText('full {"verdict":"fail"}')).toBe(
      'full {"verdict":"fail"}',
    );
  });

  it("uses only text after the last tool call", () => {
    const tracker = createStructuredAnswerTextTracker();
    tracker.observe(messageChunk('{"verdict":"pass"}'));
    tracker.observe(toolCall());
    tracker.observe(messageChunk('{"verdict":"fail"}'));

    expect(
      tracker.resolveAnswerText(
        '{"verdict":"pass"} then tool then {"verdict":"fail"}',
      ),
    ).toBe('{"verdict":"fail"}');
  });
});
