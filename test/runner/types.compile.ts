// Compile-time regressions for runner API (design review T1–T6).
import type {
  InputStructuredAgent,
  RunStructuredAgentOptions,
} from "../../src/index.js";
import { cursorCloud } from "../../src/runner/adapters.js";
import type {
  AgentRunner,
  Run,
  Runnable,
  RunOutcome,
  RunRequest,
  RunStore,
} from "../../src/runner/interface.js";

declare const runner: AgentRunner;
declare const store: RunStore;
declare const today: RunStructuredAgentOptions;
declare const request: RunRequest;
declare const agent: Runnable<{ pr: number }, string>;
declare const anyInput: Runnable<{ pr: number }, string>;
declare const noInput: Runnable<void, string>;
declare const run: Run<string>;
declare const outcome: RunOutcome<string>;

void (() => [
  agent.attach(
    { runId: "r" },
    {
      runner,
      store,
      permissionPolicy: { byKind: { execute: "deny" } },
    },
  ),
  run.respond("call", "deny"),
  outcome.ref.runId,
  agent.run({ pr: 1 }, { runner, store, onRunStarted: (r) => void r.cancel() }),
  anyInput.run({ pr: 1 }, { runner }),
  noInput.run({ runner }),
  noInput.run(),
  agent.run({ pr: 1 }, today),
  agent.run(
    { pr: 1 },
    {
      mcpServers: [{ name: "fs", command: "mcp-fs", args: [], env: [] }],
    },
  ),
  request.reasoningEffort,
  request.modelContextWindow,
]);

export const double: InputStructuredAgent<{ pr: number }, string> =
  Object.assign(async () => "x", {
    definition: {} as InputStructuredAgent<
      { pr: number },
      string
    >["definition"],
  });

// @ts-expect-error a remote runner must state its network
cursorCloud({ apiKey: async () => "k" });
// @ts-expect-error Cursor's API cannot set an allowlist
cursorCloud({ apiKey: async () => "k", network: { allow: ["x.dev"] } });
// @ts-expect-error an empty key would match any run
void store.load({});
// @ts-expect-error a detached run needs a launch key
void agent.launch({ pr: 1 }, { runner });
