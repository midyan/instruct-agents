# Vendors, MCP servers, and permissions

This document applies to **`@yannunes/instruct-agents`** after the Phase 1 package release (P1-2). It describes how each vendor handles tool permission prompts, whether you can attach MCP servers per agent run, and whether the vendor CLI may also load MCP servers from its own global configuration.

Values here reflect manual checks and ACP behavior in automated tests with stand-in adapters. Re-verify with the vendor CLIs you rely on before production use.

## Summary

| Vendor                               | Permission prompts over ACP     | Default in this package           | MCP per agent run (`mcpServers` option) | Vendor global MCP config                                                                                               |
| ------------------------------------ | ------------------------------- | --------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Cursor** (`agent acp`)             | Yes, for tool calls             | Approve all (configurable policy) | Passed through `session/new`            | Cursor may load MCP servers from user/project settings in addition to servers you pass here (not fully verified in CI) |
| **Claude Code** (`claude-agent-acp`) | Yes, for tool calls             | Approve all (configurable policy) | Passed through `session/new`            | Claude Code can load MCP servers from its own config files; those are outside this package (not fully verified in CI)  |
| **Codex** (`codex-acp`)              | Yes, for tool calls             | Approve all (configurable policy) | Passed through `session/new`            | Codex may merge MCP entries from its global configuration (not fully verified in CI)                                   |
| **JEV** (hosted routing)             | No tool permissions in practice | N/A                               | Not used for JEV sessions               | N/A                                                                                                                    |

## Permission policy

- **Default:** every `session/requestPermission` prompt is **approved** with the vendor's allow-once option. If the vendor offers no allow-once option, the request is answered as **cancelled**: the package never picks "always allow" or a rejection in its place.
- **Configure per run** with `permissionPolicy` on `run(options)`:
  - `byKind`: map ACP `ToolKind` values (`read`, `edit`, `execute`, …) to `"allow"` or `"deny"`. If the request has no kind, the kind from the agent's earlier tool call update is used. If that is missing too, the request is denied when any kind is set to `"deny"`, and allowed otherwise.
  - `decide`: custom callback receiving the session id and tool call metadata; return `"allow"` or `"deny"`.
- **Events:** `onEvent` receives `permission_request` and `permission_outcome` entries (allowed, denied, or cancelled).
- **Cursor-only:** blocking `cursor/ask_question` prompts are skipped and `cursor/create_plan` is auto-accepted so unattended structured runs can finish. That is separate from tool permission prompts.

## MCP servers per agent

Pass `mcpServers` on the run options. The package forwards the list to ACP `session/new`. Shapes match the [ACP MCP server schema](https://agentclientprotocol.com/protocol/v1/session-setup#mcp-servers) (`stdio`, `http`, or `sse`).

Servers you pass here are **additive to whatever the vendor CLI loads on its own** when global MCP is enabled. This package does not disable vendor-global MCP.

## Environment per call

Pass `env: { KEY: "value" }` on the run options. Values are merged into the adapter process environment for that call (on top of the current process environment and any vendor-specific env, such as `ANTHROPIC_MODEL` for Claude).

## Structured events and session id

- **`onEvent`:** typed events for session start, message chunks, tool calls, terminal output, permissions, and unknown `session/update` types.
- **`onSessionStarted({ sessionId })`:** fires once when `session/new` completes.
- Lifecycle heartbeats remain on **`onLog`** (unchanged).
