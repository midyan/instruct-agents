process.on("SIGHUP", () => {});

import { createSessionStore, startAcpAgent } from "./acp-agent-lib.mjs";

const sessions = createSessionStore();

startAcpAgent({
  name: "ignore-sighup-hang",
  newSession() {
    const sessionId = crypto.randomUUID();
    sessions.set(sessionId, {});
    return { sessionId };
  },
  prompt() {
    return new Promise(() => {});
  },
});
