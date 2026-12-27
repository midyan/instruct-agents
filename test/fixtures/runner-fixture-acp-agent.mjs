// A local ACP agent with four awkward habits. It writes raw JSON lines, because the SDK would refuse some.
import { createInterface } from "node:readline";
const send = (m) =>
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
const update = (u) =>
  send({ method: "session/update", params: { sessionId: "s1", update: u } });
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method } = JSON.parse(line);
  if (method === "initialize")
    send({ id, result: { protocolVersion: 1, agentCapabilities: {} } });
  else if (method === "session/new") send({ id, result: { sessionId: "s1" } });
  else if (method === "session/prompt") {
    // 1. An MCP call that failed: "completed", and no result (Cursor's local agent, forum thread 179314).
    update({
      sessionUpdate: "tool_call",
      toolCallId: "call-1",
      title: "deploy (MCP)",
      kind: "execute",
      status: "pending",
      rawInput: { env: "prod" },
      vendorTraceId: "t-1",
    }); // 2. a field ACP does not know
    update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call-1",
      status: "in_progress",
    });
    update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call-1",
      status: "completed",
    });
    if (process.argv.includes("--unknown"))
      update({ sessionUpdate: "tool_batch", calls: ["x"] }); // 3. an update type ACP does not know
    update({
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: '{"ok":true}' },
    });
    send({
      id,
      result: {
        stopReason: "end_turn",
        usage: { totalTokens: 12, inputTokens: 10, outputTokens: 2 },
      },
    });
    setTimeout(
      () =>
        update({
          sessionUpdate: "tool_call_update",
          toolCallId: "call-1",
          title: "late title",
        }),
      5,
    ); // 4. an update after the reply
  }
});
