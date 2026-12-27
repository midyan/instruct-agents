import { acp, createSessionStore, startAcpAgent } from "./acp-agent-lib.mjs";

const sessions = createSessionStore();
let turns = 0;

startAcpAgent({
  name: "usage-agent",
  newSession() {
    const sessionId = crypto.randomUUID();
    sessions.set(sessionId, {});
    return { sessionId };
  },
  async prompt(params, client) {
    turns += 1;
    await client.notify(acp.methods.client.session.update, {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: "agent_message_chunk",
        content: {
          type: "text",
          text: turns === 1 ? "not json" : JSON.stringify({ ok: true }),
        },
      },
    });
    return {
      stopReason: "end_turn",
      usage: { inputTokens: 10 * turns, outputTokens: 5, totalTokens: 15 },
    };
  },
});
