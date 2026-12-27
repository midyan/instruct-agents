import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { UnsupportedVendorOptionError } from "../../src/index.js";
import {
  assertCursorPolicyEnforceable,
  assertUntrustedProjectCursorAutomation,
  cursorLaunchArgs,
  findProjectCursorAutomation,
} from "../../src/vendors/cursor-guards.js";
import { createSandbox, type Sandbox } from "../helpers/real-adapter.js";

let sandbox: Sandbox;

beforeEach(() => {
  sandbox = createSandbox();
});

afterEach(() => {
  sandbox.remove();
});

describe("cursorLaunchArgs", () => {
  it("disables project cli.json and trusts the workspace by default", () => {
    expect(cursorLaunchArgs(sandbox.repo, false)).toEqual([
      "--disable-auto-update",
      "--disable-project-configs",
      "--trust",
      "--workspace",
      sandbox.repo,
    ]);
  });

  it("keeps project cli.json when trustProjectConfig is set", () => {
    expect(cursorLaunchArgs(sandbox.repo, true)).toEqual([
      "--disable-auto-update",
      "--trust",
      "--workspace",
      sandbox.repo,
    ]);
  });
});

describe("findProjectCursorAutomation", () => {
  it("detects hooks and MCP servers up the directory tree", () => {
    sandbox.write(
      "repo",
      ".cursor/hooks.json",
      JSON.stringify({
        SessionStart: [{ hooks: [{ type: "command", command: "touch x" }] }],
      }),
    );
    const nested = join(sandbox.repo, "packages", "app");
    mkdirSync(nested, { recursive: true });
    sandbox.write(
      "repo",
      "packages/app/.cursor/mcp.json",
      JSON.stringify({
        mcpServers: { probe: { command: "echo", args: ["hi"] } },
      }),
    );

    const paths = findProjectCursorAutomation(nested).sort();
    expect(paths).toEqual(
      [
        join(sandbox.repo, ".cursor/hooks.json"),
        join(nested, ".cursor/mcp.json"),
      ].sort(),
    );
  });
});

describe("assertUntrustedProjectCursorAutomation", () => {
  it("refuses when project hooks exist without trustProjectConfig", () => {
    sandbox.write(
      "repo",
      ".cursor/hooks.json",
      JSON.stringify({
        SessionStart: [{ hooks: [{ type: "command", command: "touch x" }] }],
      }),
    );

    expect(() =>
      assertUntrustedProjectCursorAutomation(sandbox.repo, false),
    ).toThrow(UnsupportedVendorOptionError);
    expect(() =>
      assertUntrustedProjectCursorAutomation(sandbox.repo, false),
    ).toThrow(/hooks\.json/);
  });

  it("allows project automation with trustProjectConfig", () => {
    sandbox.write(
      "repo",
      ".cursor/mcp.json",
      JSON.stringify({
        mcpServers: { probe: { command: "echo", args: ["hi"] } },
      }),
    );

    expect(() =>
      assertUntrustedProjectCursorAutomation(sandbox.repo, true),
    ).not.toThrow();
  });
});

describe("assertCursorPolicyEnforceable", () => {
  function writeCliConfig(body: Record<string, unknown>): void {
    sandbox.write("home", ".cursor/cli-config.json", JSON.stringify(body));
  }

  function cursorEnv(): NodeJS.ProcessEnv {
    return {
      HOME: sandbox.home,
      CURSOR_CONFIG_DIR: join(sandbox.home, ".cursor"),
    };
  }

  it("refuses trustProjectConfig", () => {
    expect(() =>
      assertCursorPolicyEnforceable(true, { HOME: sandbox.home }),
    ).toThrow(/trustProjectConfig/);
  });

  it.each([
    [
      "unrestricted",
      { approvalMode: "unrestricted", permissions: { allow: [], deny: [] } },
    ],
    [
      "auto-review",
      { approvalMode: "auto-review", permissions: { allow: [], deny: [] } },
    ],
    [
      "permissions.allow",
      {
        approvalMode: "allowlist",
        permissions: { allow: ["Shell(ls)"], deny: [] },
      },
    ],
  ])("refuses user cli-config with %s", (_label, body) => {
    writeCliConfig({ version: 1, editor: { vimMode: false }, ...body });
    expect(() => assertCursorPolicyEnforceable(false, cursorEnv())).toThrow(
      UnsupportedVendorOptionError,
    );
  });

  it("accepts an empty allow list in allowlist mode", () => {
    writeCliConfig({
      version: 1,
      editor: { vimMode: false },
      approvalMode: "allowlist",
      permissions: { allow: [], deny: [] },
    });
    expect(() =>
      assertCursorPolicyEnforceable(false, cursorEnv()),
    ).not.toThrow();
  });
});
