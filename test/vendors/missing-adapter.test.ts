import { describe, expect, it, vi } from "vitest";

import { Claude, Codex } from "../../src/runtime/vendors.js";
import { MissingVendorAdapterError } from "../../src/runtime/errors.js";
import * as resolvePackageBinModule from "../../src/vendors/resolve-package-bin.js";
import {
  resolveClaudeProcess,
  resolveCodexProcess,
} from "../../src/vendors/index.js";

describe("missing vendor adapter packages", () => {
  it("throws MissingVendorAdapterError naming the Claude package before spawn", () => {
    vi.spyOn(resolvePackageBinModule, "resolvePackageBin").mockImplementation(
      (packageName: string) => {
        throw new MissingVendorAdapterError(packageName);
      },
    );

    expect(() => resolveClaudeProcess({ model: Claude.model.sonnet })).toThrow(
      MissingVendorAdapterError,
    );
    expect(() => resolveClaudeProcess({ model: Claude.model.sonnet })).toThrow(
      /@agentclientprotocol\/claude-agent-acp/,
    );
    vi.restoreAllMocks();
  });

  it("throws MissingVendorAdapterError naming the Codex package before spawn", () => {
    vi.spyOn(resolvePackageBinModule, "resolvePackageBin").mockImplementation(
      (packageName: string) => {
        throw new MissingVendorAdapterError(packageName);
      },
    );

    expect(() => resolveCodexProcess({ model: Codex.model.sol })).toThrow(
      MissingVendorAdapterError,
    );
    expect(() => resolveCodexProcess({ model: Codex.model.sol })).toThrow(
      /@agentclientprotocol\/codex-acp/,
    );
    vi.restoreAllMocks();
  });
});
