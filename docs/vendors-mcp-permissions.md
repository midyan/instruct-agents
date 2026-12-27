# Vendors, MCP servers, and permissions

This page covers three things for each vendor: which configuration loads from the project directory, which actions reach `permissionPolicy`, and how MCP servers are attached.

The Codex and Claude behavior is tested in `test/runtime/project-config.test.ts`, which runs the installed adapters against a mock model. Cursor launch guards are tested in `test/vendors/cursor-guards.test.ts` and `test/vendors/launch-guards.test.ts`. Live Cursor CLI behaviour is covered manually per H11-239.

## Summary

| Vendor                               | Project configuration in `cwd`                                                               | Permission policy                                              | `mcpServers` option          |
| ------------------------------------ | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------- |
| **Codex** (`codex-acp`)              | Ignored unless `trustProjectConfig` is set                                                   | Enforced, or the run throws                                    | Passed through `session/new` |
| **Claude Code** (`claude-agent-acp`) | Ignored unless `trustProjectConfig` is set                                                   | Enforced for commands, edits, web and MCP tools                | Passed through `session/new` |
| **Cursor** (`agent acp`)             | Project `.cursor/cli.json` ignored unless `trustProjectConfig`; hooks/MCP refused without it | Applied when Cursor asks; run throws if settings would skip it | Passed through `session/new` |
| **JEV** (hosted routing)             | None                                                                                         | Not used; JEV has no tools                                     | Not used                     |

## Project configuration

`cwd` is untrusted by default. Set `trustProjectConfig: true` on the agent definition only for repositories you trust, because these files can run commands on your machine.

| Vendor     | Loaded from the repository only with `trustProjectConfig`                                                                                        | Still loaded from your user configuration                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| **Codex**  | `.codex/` (`config.toml`, including MCP servers and sandbox settings; `hooks.json`; `rules/`) and `AGENTS.md`                                    | `$CODEX_HOME/config.toml` and the rest of `$CODEX_HOME`     |
| **Claude** | `.claude/settings.json`, `.claude/settings.local.json` (including hooks), `.claude/skills` and other `.claude` content, `.mcp.json`, `CLAUDE.md` | `~/.claude/settings.json`, `~/.claude/CLAUDE.md` and so on  |
| **Cursor** | `.cursor/cli.json` (permissions), `.cursor/hooks.json`, `.cursor/mcp.json` in `cwd` and parent folders                                           | `~/.cursor/cli-config.json`, `~/.cursor/mcp.json` and so on |

This also covers the same files in folders above `cwd` for Codex and Claude. For Cursor, hooks and MCP files are checked on the same path walk.

User-level configuration keeps loading because you wrote it, not the repository. It often holds the sign-in, proxy or model settings a run needs.

- **Codex:** the package marks `cwd` and every folder above it as untrusted in `CODEX_CONFIG` for that run. Your other `CODEX_CONFIG` keys are kept, and your own config file isn't changed. This also applies when you trusted the folder in Codex earlier. Codex still lists skills from `.agents/skills` to the model.
- **Claude:** the package asks for user settings only. The adapter itself still reads the repository's settings for display options such as the default effort level.
- **Cursor:** each run passes `--trust` and `--workspace <cwd>` so ACP can start without an interactive trust dialog (Cursor CLI 2026.12+). Without `trustProjectConfig`, the package also passes `--disable-project-configs`, which skips project `.cursor/cli.json`. The Cursor CLI has no per-run switch to skip `.cursor/hooks.json` or `.cursor/mcp.json`, so the run throws `UnsupportedVendorOptionError` when those files define hooks or servers unless you set `trustProjectConfig: true`.
- **Custom vendors:** `resolveProcess` receives `trustProjectConfig` on the definition and has to apply it.

If you relied on project configuration before this change, set `trustProjectConfig: true`, or pass what you need through `mcpServers`, `env` and the prompt.

## Permission policy

- **Default:** every permission request is **approved** with the vendor's allow-once option. If the vendor offers no allow-once option, the request is answered as **cancelled**: the package never picks "always allow" or a rejection in its place.
- **Configure per run** with `permissionPolicy` on the run options:
  - `byKind`: map ACP `ToolKind` values (`read`, `edit`, `execute`, …) to `"allow"` or `"deny"`. Kinds you leave out default to **deny** once you set any `byKind` entry. If the request has no kind, the kind from the agent's earlier tool call update is used. If that is missing too, the request is denied when every listed kind is `"deny"` or any listed kind is `"deny"` (whichever applies).
  - `decide`: custom callback receiving the session id and tool call metadata; return exactly `"allow"` to approve. Any other return value denies.
  - `allowPermanentGrants`: when `true`, an allow decision may select `allow_always`. Defaults to `false` (only `allow_once` is used).
- **Events:** `onEvent` receives `permission_request` and `permission_outcome` entries (allowed, denied, or cancelled).

A policy only sees the actions a vendor asks about:

| Vendor     | Reaches the policy                                                                                    | Does not reach the policy                                                                                                                                                                          |
| ---------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Codex**  | Shell commands, including read-only ones (`execute`); file edits (`edit`); MCP tool calls (`execute`) | Hosted web search; MCP tools your Codex config approves in advance; hooks and MCP servers starting up                                                                                              |
| **Claude** | Shell commands, including read-only ones; file edits; web fetch and search; MCP tool calls            | File reads and searches with Claude's own tools; anything your settings deny; hooks and MCP servers starting up                                                                                    |
| **Cursor** | Shell commands, file edits, MCP tool calls and other actions Cursor forwards over ACP                 | Actions Cursor approves from `~/.cursor/cli-config.json` or project `.cursor/cli.json` when you trusted the repo. `cursor/ask_question` is always skipped and `cursor/create_plan` always accepted |

### When a Cursor run throws

If a policy can deny something and Cursor would skip permission requests, the run throws `UnsupportedVendorOptionError` before the agent starts. That happens when:

- `trustProjectConfig` is `true`
- `~/.cursor/cli-config.json` sets `approvalMode` to `unrestricted` or `auto-review`, or lists entries in `permissions.allow`
- `.cursor/hooks.json` or `.cursor/mcp.json` exists under `cwd` or a parent folder, and `trustProjectConfig` is not set

To keep your own Cursor setup unchanged, pass a separate `CURSOR_CONFIG_DIR` in `env`, as you would with `CODEX_HOME` for Codex.

For Claude, that list applies when the policy can deny something, meaning it has `decide` or a `"deny"` entry. The package then makes Claude ask even where your settings allow a tool. Otherwise Claude asks only when its own rules say so.

### When a Codex run throws

Codex asks before every command only in an untrusted project with no approval settings. If a policy can deny something and Codex would skip it, the run throws `UnsupportedVendorOptionError` before the agent starts. That happens when:

- `trustProjectConfig` is `true`
- `INITIAL_AGENT_MODE` is set
- `CODEX_CONFIG` or `$CODEX_HOME/config.toml` sets `approval_policy`
- a file in `$CODEX_HOME/rules` allows commands in advance. Codex adds these rules when you choose "always allow".

To keep your own Codex setup unchanged, pass a separate `CODEX_HOME` in `env`. The package doesn't check configuration installed by an administrator.

### After a denial

- **Codex** ends the turn when a command or edit is denied, so the run fails with `Agent stopped with reason "cancelled"`. A denied MCP tool call doesn't end it.
- **Claude** tells the model and carries on.

## MCP servers per agent

Pass `mcpServers` on the run options. The package forwards the list to ACP `session/new`. Shapes match the [ACP MCP server schema](https://agentclientprotocol.com/protocol/v1/session-setup#mcp-servers) (`stdio`, `http`, or `sse`).

Servers you pass here are **added to the ones in your user-level vendor configuration**, which this package does not disable. Servers defined in the repository load only with `trustProjectConfig` (Codex and Claude).

## Environment per call

Pass `env: { KEY: "value" }` on the run options. Values are merged into the adapter process for that call. By default the host contributes `PATH`, locale paths, and the current vendor's credential variables only — not the full host environment. Pass `inheritEnv: true` to merge all of `process.env`, `inheritEnv: false` for no host variables, or `inheritEnv: ["NAME"]` for a named subset. Vendor adapters still receive their own env from `resolveProcess` (for example `ANTHROPIC_MODEL` for Claude).

## Structured events and session id

- **`onEvent`:** typed events for session start, message chunks, tool calls, terminal output, permissions, and unknown `session/update` types.
- **`onSessionStarted({ sessionId })`:** fires once when `session/new` completes.
- Lifecycle heartbeats remain on **`onLog`** (unchanged).
