# @yannunes/instruct-agents

Define agents that call a coding vendor (Cursor, Claude, or Codex), run a task in a project directory, and return **structured JSON** validated with [Zod](https://zod.dev/).

**Requirements:** Node.js 22+, the vendor CLI you use available on `PATH`, and a checkout of the repo you pass as `cwd`.

**Current version:** 0.3.1 — Claude and Codex vendor adapters are optional peer dependencies (install only the agent you use); see **Install** below.

**Supply chain:** dependency policy, inventory, CI audit gates, and weekly Dependabot (dev group vs isolated runtime PRs) are documented in [`docs/dependency-security.md`](docs/dependency-security.md). Maintainers: `npm run security:audit`.

## Install

```bash
npm install @yannunes/instruct-agents
```

**Cursor** and **Jev** need only the base package. **Claude** and **Codex** require an extra adapter package (not installed by default):

```bash
npm install @agentclientprotocol/claude-agent-acp   # Claude
npm install @agentclientprotocol/codex-acp         # Codex
```

If the adapter for your vendor is missing, `resolveVendorProcess` throws `MissingVendorAdapterError` naming the package before any agent process starts.

## Usage

Import `defineStructuredAgent`, pick a vendor catalog (`Composer` / `Cursor`, `Claude`, `Codex`, or `Jev`), and describe the task with a prompt plus an output schema (JEV uses `responseOptions` instead — see below).

**Task with no input:**

```ts
import { z } from "zod";
import { Composer, defineStructuredAgent } from "@yannunes/instruct-agents";

const ResponseSchema = z.object({
  summary: z.string(),
  filesChanged: z.array(z.string()),
});

const review = defineStructuredAgent({
  name: "review",
  cwd: "/path/to/your/repo",
  vendor: Composer.vendor,
  model: Composer.model.composer25,
  prompt: "Review the working tree and list what changed.",
  responseSchema: ResponseSchema,
});

const result = await review();
// result is typed from ResponseSchema
```

**Task with typed input:**

```ts
import { z } from "zod";
import { Composer, defineStructuredAgent } from "@yannunes/instruct-agents";

const InputSchema = z.object({ ticketId: z.string() });
const ResponseSchema = z.object({ plan: z.string() });

const plan = defineStructuredAgent({
  cwd: "/path/to/your/repo",
  vendor: Composer.vendor,
  model: Composer.model.composer25,
  inputSchema: InputSchema,
  responseSchema: ResponseSchema,
  prompt: ({ ticketId }) => `Draft an implementation plan for ${ticketId}.`,
});

const result = await plan({ ticketId: "ENG-42" });
```

Pass an optional second argument for `timeoutMs`, `trace`, `onLog`, and related runtime settings. Agent tracing to stderr is **off by default**; set `trace: true` (or pass a writable stream) to stream message and tool-title updates while a turn runs.

**Remote runners:** agents also support `run`, `launch`, and `attach` for hosted runs (Cursor cloud, etc.). Defaults for incomplete logs, journal persistence, and cloud MCP checks follow report §8 — see [`docs/runners.md`](docs/runners.md).

### Events, MCP servers, permissions, and env

- **`onEvent`** — typed streaming events (session start, message chunks, tool calls, permission prompts). The session id is on `session_started` and on every event.
- **`onSessionStarted`** — `{ sessionId }` as soon as the ACP session is created.
- **`mcpServers`** — MCP server definitions passed to `session/new` for this run ([ACP shapes](https://agentclientprotocol.com/protocol/v1/session-setup#mcp-servers)).
- **`permissionPolicy`** — approve or deny tool permission requests by `ToolKind` or a custom `decide` callback. **Default: approve everything** with the vendor's allow-once option. A Codex run throws `UnsupportedVendorOptionError` if its settings would skip a policy that can deny.
- **`env`** — extra environment variables merged into the adapter process for this call.
- **`inheritEnv`** — how much of the host `process.env` is inherited: `true` (everything), `false` (nothing), or an array of variable names. When omitted, the adapter receives `PATH`, common locale paths, and the current vendor's credential variables only (not other vendors' keys or unrelated host secrets).

Custom vendors can mark `envIsComplete: true` on `resolveProcess` so only the returned `env` (plus per-call `env`) is used.

See [`docs/vendors-mcp-permissions.md`](https://github.com/midyan/instruct-agents/blob/development/docs/vendors-mcp-permissions.md) for which actions reach the policy with each vendor.

### Trusting the project's own configuration

A repository can carry agent configuration that runs commands, such as hooks and MCP servers. By default, Codex and Claude runs treat `cwd` as untrusted and don't load it. Your user-level configuration still loads.

If you trust the repository, set `trustProjectConfig` on the agent:

```ts
const review = defineStructuredAgent({
  cwd: "/path/to/your/repo",
  trustProjectConfig: true,
  vendor: Claude.vendor,
  model: Claude.model.sonnet,
  prompt: "Review the working tree.",
  responseSchema: ResponseSchema,
});
```

**Changed from 0.2.4 and earlier**, which always loaded project configuration:

- `.codex/`, `.claude/`, `.mcp.json`, `AGENTS.md` (Codex) and `CLAUDE.md` (Claude) in `cwd` are ignored unless you set `trustProjectConfig: true`.
- Codex now asks before every shell command, so `onEvent` reports more permission events. Without a policy they are approved, as before.
- A policy that denies a Codex command or edit ends the run with `Agent stopped with reason "cancelled"`. Claude carries on without the denied action.
- With a policy that can deny, Claude also asks before read-only shell commands and before tools your own settings allow.

For Cursor, the package passes `--trust` and `--workspace` for ACP, ignores project `.cursor/cli.json` unless you opt in, and refuses runs when project hooks or MCP servers would load without `trustProjectConfig`. See [`docs/vendors-mcp-permissions.md`](./docs/vendors-mcp-permissions.md).

### Stopping agents and cleaning up

- Pass `signal` with an `AbortController`'s signal to stop the agent adapter and any child processes it started. On an abort or timeout the agent is first asked to cancel its turn (`session/cancel`), then killed after at most one second.
- Use `onAgentStarted` to receive the adapter `pid` and process-group id as soon as spawn succeeds.
- Import `shutdownAllProcessGroups()` to stop every agent process group the package is tracking, for example when your host shuts down. The package also installs `installProcessSignalHandlers()` on import so `SIGHUP`, `SIGINT` and `SIGTERM` trigger the same cleanup when not running under Vitest.
- Abort, timeout, and those signals stop processes that stay in the agent's original process group. A child that detaches into its own session (for example with `setsid`) is not tracked and is not stopped by this package.

Catchable errors for failed runs include `TurnTimeoutError`, `AgentSpawnError` (missing CLI or spawn failure), `AgentAbortedError`, and `AgentConnectionError` when the adapter exits before the turn completes.

The run doesn't wait for `on...` callbacks. If an `async` one rejects, or `onStderr` throws, the run continues and Node emits one `AgentReportingWarning` per callback.

`StructuredOutputError` keeps the full prompts and raw output in `error.attempts`. They are left out of `JSON.stringify(error)` and console output, which show only their length, so log `error.attempts` only where private data is allowed.

## System 1 (JEV)

Use **JEV** for fast, constrained routing decisions (pick one of N labels + a confidence score). Prefer **Codex / Claude / Cursor** when the agent must edit code, call tools, or return an open-ended Zod schema.

JEV definitions take `responseOptions` instead of `responseSchema`. The runtime always validates:

```ts
{ next: /* one of responseOptions */, confidence: /* number in [0, 1] */ }
```

| Catalog          | Id         |
| ---------------- | ---------- |
| `Jev.model.fast` | `jev-fast` |
| `Jev.model.v1`   | `jev-v1`   |

### Environment

| Variable                                  | Required        | Notes                                          |
| ----------------------------------------- | --------------- | ---------------------------------------------- |
| `JEV_API_KEY`                             | yes (live runs) | Bearer token for TypeSafe System One           |
| `TYPESAFE_API_KEY` / `OPENROUTER_API_KEY` | fallback        | Accepted by the shim if `JEV_API_KEY` is unset |
| `JEV_BASE_URL`                            | no              | Defaults to `https://api.typesafe.ai`          |
| `JEV_MODEL`                               | set by runtime  | From `definition.model` — do not set manually  |

See [`.env.example`](.env.example) for local names. When developing **this repository**, offline runs use the in-repo ACP **fixture** at [`test/fixtures/jev-decision.mjs`](test/fixtures/jev-decision.mjs) via a `process` override (no live API key). Fixture paths are **repo-only** — after `npm install` in another project, point `process.args` at your own shim or copy the fixture into your tree.

### Reference agent

```ts
import { z } from "zod";
import { defineStructuredAgent, Jev } from "@yannunes/instruct-agents";

export const routeNextStep = defineStructuredAgent({
  name: "jev-route-next",
  vendor: Jev.vendor,
  model: Jev.model.fast,
  cwd: process.cwd(),
  defaultTimeoutMs: 45_000,
  responseOptions: ["implement", "review_only", "escalate_system2"] as const,
  inputSchema: z.object({
    summary: z.string(),
  }),
  prompt: (input) =>
    `Choose the next orchestration step for this task.\n${input.summary}\n` +
    `Return JSON with next (one of: implement, review_only, escalate_system2) and confidence 0-1.`,
});

// Live: await routeNextStep({ summary: "..." });
// Repo checkout / tests (fixture path is not published with the package):
// await routeNextStep(
//   { summary: "..." },
//   {
//     process: {
//       command: process.execPath,
//       args: ["test/fixtures/jev-decision.mjs"],
//     },
//   },
// );
```

The full reference (including the process override comment) is [`examples/jev-route-next-step.ts`](examples/jev-route-next-step.ts); coverage lives in [`test/runtime/define-jev-agent.test.ts`](test/runtime/define-jev-agent.test.ts).

## Custom vendors

Ship your own vendor id, model catalog, and local ACP adapter spawn path with `defineVendor`. Built-in catalogs (`Composer` / `Cursor`, `Claude`, `Codex`, `Jev`) use the same primitive. Register the vendor once at module load, then pass its `vendor` / `model` into `defineStructuredAgent`.

```ts
import { z } from "zod";
import { defineStructuredAgent, defineVendor } from "@yannunes/instruct-agents";

const Acme = defineVendor({
  id: "acme",
  models: {
    default: "acme-1",
    fast: "acme-1-fast",
  },
  resolveProcess: (definition) => ({
    command: "acme-acp",
    args: ["--model", definition.model],
  }),
  // Optional; omitted flags default to false
  capabilities: {
    reasoningEffort: false,
    modelContextWindow: false,
  },
});

const ResponseSchema = z.object({
  summary: z.string(),
});

const review = defineStructuredAgent({
  name: "acme-review",
  cwd: "/path/to/your/repo",
  vendor: Acme.vendor,
  model: Acme.model.default,
  prompt: "Review the working tree and summarize what changed.",
  responseSchema: ResponseSchema,
});

const result = await review();
```

`resolveProcess` must return a `{ command, args, env? }` spawn description for a local ACP adapter. Registering the same vendor id twice throws `DuplicateVendorError`. Unknown ids fail at resolve time with `UnknownVendorError`.

Exports also include `Codex`, `Claude`, `Composer`, `Cursor`, and `Jev` model catalogs, `defineVendor` / vendor types, structured-output errors, and git/worktree helpers for custom pipelines. See [`docs/git-helpers.md`](https://github.com/midyan/instruct-agents/blob/development/docs/git-helpers.md) for snapshot coverage limits and how helpers harden git config.
