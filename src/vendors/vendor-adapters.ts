import { Claude, Codex } from "./builtins.js";

export const CLAUDE_ADAPTER_PACKAGE = "@agentclientprotocol/claude-agent-acp";
export const CODEX_ADAPTER_PACKAGE = "@agentclientprotocol/codex-acp";

/** Returns the optional npm adapter package required for a built-in vendor, if any. */
export function requiredVendorAdapterPackage(
  vendor: string,
): string | undefined {
  if (vendor === Claude.vendor) {
    return CLAUDE_ADAPTER_PACKAGE;
  }
  if (vendor === Codex.vendor) {
    return CODEX_ADAPTER_PACKAGE;
  }
  return undefined;
}
