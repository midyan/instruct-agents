import { acp, startAcpAgent } from "./acp-agent-lib.mjs";

const pause = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 50);
  });

startAcpAgent({
  name: "log-to-stderr",
  newSession: () => ({ sessionId: crypto.randomUUID() }),
  async prompt(params, client) {
    for (const line of ["one", "two"]) {
      process.stderr.write(line);
      await pause();
    }
    await client.notify(acp.methods.client.session.update, {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: '{"ok":true}' },
      },
    });
    return { stopReason: "end_turn" };
  },
});
