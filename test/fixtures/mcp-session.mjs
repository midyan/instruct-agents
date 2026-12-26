import { acp, createSessionStore, startAcpAgent } from "./acp-agent-lib.mjs";

const sessions = createSessionStore();

startAcpAgent({
  name: "mcp-session",
  newSession(params) {
    const sessionId = crypto.randomUUID();
    sessions.set(sessionId, { mcpServers: params.mcpServers ?? [] });
    return { sessionId };
  },
  async prompt(params, client) {
    const session = sessions.get(params.sessionId);
    const names = (session?.mcpServers ?? []).map((server) => server.name);

    await client.notify(acp.methods.client.session.update, {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: "agent_message_chunk",
        content: {
          type: "text",
          text: JSON.stringify({ ok: true, mcpServerNames: names }),
        },
      },
    });

    return { stopReason: "end_turn" };
  },
});
