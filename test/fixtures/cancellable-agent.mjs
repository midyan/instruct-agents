import { appendFileSync } from "node:fs";

import { acp, createSessionStore, startAcpAgent } from "./acp-agent-lib.mjs";

const sessions = createSessionStore();
const askPermission = process.env.FIXTURE_ASK_PERMISSION;
let finishTurn;
let pendingPermission;

function record(entry) {
  appendFileSync(process.env.FIXTURE_LOG, `${JSON.stringify(entry)}\n`);
}

function requestPermission(params, client) {
  return client
    .request(acp.methods.client.session.requestPermission, {
      sessionId: params.sessionId,
      toolCall: { toolCallId: "tool", title: "Tool", kind: "execute" },
      options: [
        { kind: "allow_once", name: "Allow once", optionId: "allow-once" },
        { kind: "reject_once", name: "Reject", optionId: "reject" },
      ],
    })
    .then(({ outcome }) => record({ permission: outcome }));
}

let current;

startAcpAgent({
  name: "cancellable-agent",
  newSession() {
    const sessionId = crypto.randomUUID();
    sessions.set(sessionId, {});
    return { sessionId };
  },
  async prompt(params, client) {
    current = { params, client };
    record({ prompt: true });
    if (askPermission === "before-cancel") {
      pendingPermission = requestPermission(params, client);
    }
    await new Promise((resolve) => {
      finishTurn = resolve;
    });
    return { stopReason: "cancelled" };
  },
  async cancel({ sessionId }) {
    record({ cancel: sessionId });
    if (askPermission === "after-cancel") {
      pendingPermission = requestPermission(current.params, current.client);
    }
    await pendingPermission;
    finishTurn();
  },
});
