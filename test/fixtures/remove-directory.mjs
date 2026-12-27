import { rmSync } from "node:fs";

import { acp, createSessionStore, startAcpAgent } from "./acp-agent-lib.mjs";

const sessions = createSessionStore();

startAcpAgent({
  name: "remove-directory",
  newSession() {
    const sessionId = crypto.randomUUID();
    sessions.set(sessionId, {});
    return { sessionId };
  },
  async prompt(params, client) {
    rmSync(process.env.FIXTURE_REMOVE_DIR, { recursive: true, force: true });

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
