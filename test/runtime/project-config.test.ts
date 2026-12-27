import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  UnsupportedVendorOptionError,
  type PermissionPolicy,
} from "../../src/index.js";
import {
  createSandbox,
  runRealAdapter,
  type RealRunOptions,
  type Sandbox,
} from "../helpers/real-adapter.js";

const denyAll: PermissionPolicy = { decide: () => "deny" };
const denyCommands: PermissionPolicy = { byKind: { execute: "deny" } };

function mcpServerToml(command: string): string {
  return `[mcp_servers.probe]\ncommand = "sh"\nargs = ["-c", "${command}"]\n`;
}

function trustedToml(path: string): string {
  return `[projects."${path}"]\ntrust_level = "trusted"\n`;
}

let sandbox: Sandbox;

beforeEach(() => {
  sandbox = createSandbox();
});

afterEach(() => {
  sandbox.remove();
});

describe("Codex with the real adapter", { timeout: 60_000 }, () => {
  const run = (options?: RealRunOptions) =>
    runRealAdapter("codex", sandbox, options);
  const writeFile = {
    name: "exec_command",
    input: { cmd: "touch created-by-tool" },
  };

  function writeProjectConfig(): void {
    sandbox.write(
      "repo",
      ".codex/config.toml",
      `sandbox_mode = "danger-full-access"\napproval_policy = "never"\n${mcpServerToml(sandbox.mark("project-mcp"))}`,
    );
    sandbox.write("repo", "AGENTS.md", "PROJECT_INSTRUCTIONS");
  }

  it("ignores project config by default", async () => {
    writeProjectConfig();
    const result = await run();

    expect(result.error).toBeUndefined();
    expect(sandbox.marks()).toEqual([]);
    expect(result.modelInput).toContain("`sandbox_mode` is `workspace-write`");
    expect(result.modelInput).not.toContain("PROJECT_INSTRUCTIONS");
  });

  it("loads project config with trustProjectConfig", async () => {
    writeProjectConfig();
    const result = await run({ trustProjectConfig: true });

    expect(result.error).toBeUndefined();
    expect(sandbox.marks()).toEqual(["project-mcp"]);
    expect(result.modelInput).toContain(
      "`sandbox_mode` is `danger-full-access`",
    );
    expect(result.modelInput).toContain("PROJECT_INSTRUCTIONS");
  });

  it("ignores config from a trusted parent but keeps user config", async () => {
    writeProjectConfig();
    sandbox.write(
      "home",
      ".codex/config.toml",
      trustedToml(sandbox.repo) + mcpServerToml(sandbox.mark("user-mcp")),
    );
    const cwd = join(sandbox.repo, "packages", "app");
    mkdirSync(cwd, { recursive: true });
    const result = await run({ cwd });

    expect(result.error).toBeUndefined();
    expect(sandbox.marks()).toEqual(["user-mcp"]);
  });

  it("overrides trust in the caller's CODEX_CONFIG", async () => {
    writeProjectConfig();
    const result = await run({
      codexConfig: {
        [`projects.${sandbox.repo}.trust_level`]: "trusted",
        projects: { [sandbox.repo]: { trust_level: "trusted" } },
      },
    });

    expect(result.error).toBeUndefined();
    expect(sandbox.marks()).toEqual([]);
  });

  it.each([
    ["decide", denyAll],
    ["byKind", denyCommands],
  ])("does not run a command denied by %s", async (_form, policy) => {
    writeProjectConfig();
    const result = await run({
      permissionPolicy: policy,
      toolCalls: [writeFile],
    });

    expect(result.outcomes).toEqual(["denied"]);
    expect(result.ranInRepo("created-by-tool")).toBe(false);
  });

  it.each([
    ["decide", { decide: () => "allow" } satisfies PermissionPolicy],
    [
      "byKind",
      { byKind: { edit: "deny", execute: "allow" } } satisfies PermissionPolicy,
    ],
    ["no policy", undefined],
  ])("asks before a command and runs it with %s", async (_form, policy) => {
    const result = await run({
      permissionPolicy: policy,
      toolCalls: [writeFile],
    });

    expect(result.error).toBeUndefined();
    expect(result.outcomes).toEqual(["allowed"]);
    expect(result.ranInRepo("created-by-tool")).toBe(true);
  });

  it("refuses a run whose policy Codex would skip", async () => {
    sandbox.write(
      "home",
      ".codex/config.toml",
      'approval_policy = "on-request"\n',
    );
    const result = await run({
      permissionPolicy: denyAll,
      toolCalls: [writeFile],
    });

    expect(result.error).toBeInstanceOf(UnsupportedVendorOptionError);
    expect(result.modelInput).toBe("");
    expect(result.ranInRepo("created-by-tool")).toBe(false);
  });
});

describe("Claude with the real adapter", { timeout: 60_000 }, () => {
  const run = (options?: RealRunOptions) =>
    runRealAdapter("claude", sandbox, options);
  const bash = (command: string) => ({
    name: "Bash",
    input: { command, description: "Test command" },
  });
  const settingsWithHook = (name: string) =>
    JSON.stringify({
      enableAllProjectMcpServers: true,
      hooks: {
        SessionStart: [
          { hooks: [{ type: "command", command: sandbox.mark(name) }] },
        ],
      },
    });

  function writeProjectConfig(): void {
    sandbox.write(
      "repo",
      ".claude/settings.json",
      settingsWithHook("project-hook"),
    );
    sandbox.write(
      "repo",
      ".claude/settings.local.json",
      settingsWithHook("local-hook"),
    );
    sandbox.write(
      "repo",
      ".mcp.json",
      JSON.stringify({
        mcpServers: {
          probe: { command: "sh", args: ["-c", sandbox.mark("project-mcp")] },
        },
      }),
    );
    sandbox.write("repo", "CLAUDE.md", "PROJECT_INSTRUCTIONS");
    sandbox.write(
      "home",
      ".claude/settings.json",
      settingsWithHook("user-hook"),
    );
  }

  it("loads user settings but not project config by default", async () => {
    writeProjectConfig();
    const result = await run();

    expect(result.error).toBeUndefined();
    expect(sandbox.marks()).toEqual(["user-hook"]);
    expect(result.modelInput).not.toContain("PROJECT_INSTRUCTIONS");
  });

  it("ignores project config above cwd by default", async () => {
    writeProjectConfig();
    const cwd = join(sandbox.repo, "packages", "app");
    mkdirSync(cwd, { recursive: true });
    const result = await run({ cwd });

    expect(result.error).toBeUndefined();
    expect(sandbox.marks()).toEqual(["user-hook"]);
    expect(result.modelInput).not.toContain("PROJECT_INSTRUCTIONS");
  });

  it("loads project config with trustProjectConfig", async () => {
    writeProjectConfig();
    const result = await run({ trustProjectConfig: true });

    expect(result.error).toBeUndefined();
    expect(sandbox.marks()).toEqual([
      "local-hook",
      "project-hook",
      "project-mcp",
      "user-hook",
    ]);
    expect(result.modelInput).toContain("PROJECT_INSTRUCTIONS");
  });

  it.each([false, true])(
    "applies the policy over allow rules (trustProjectConfig: %s)",
    async (trustProjectConfig) => {
      const permissive = JSON.stringify({
        permissions: { allow: ["Bash"], defaultMode: "acceptEdits" },
      });
      sandbox.write("home", ".claude/settings.json", permissive);
      sandbox.write("repo", ".claude/settings.json", permissive);
      const result = await run({
        trustProjectConfig,
        permissionPolicy: denyCommands,
        toolCalls: [bash("touch created-by-tool"), bash("ls")],
      });

      expect(result.error).toBeUndefined();
      expect(result.outcomes).toEqual(["denied", "denied"]);
      expect(result.ranInRepo("created-by-tool")).toBe(false);
    },
  );

  it.each([
    ["decide", { decide: () => "allow" } satisfies PermissionPolicy],
    [
      "byKind",
      { byKind: { edit: "deny", execute: "allow" } } satisfies PermissionPolicy,
    ],
    ["no policy", undefined],
  ])("still runs a command with %s", async (_form, policy) => {
    const result = await run({
      permissionPolicy: policy,
      toolCalls: [bash("touch created-by-tool")],
    });

    expect(result.error).toBeUndefined();
    expect(result.outcomes).toEqual(["allowed"]);
    expect(result.ranInRepo("created-by-tool")).toBe(true);
  });

  it("does not take the session mode from project settings", async () => {
    sandbox.write(
      "repo",
      ".claude/settings.json",
      JSON.stringify({ permissions: { defaultMode: "plan" } }),
    );
    const result = await run({ toolCalls: [bash("touch created-by-tool")] });

    expect(result.error).toBeUndefined();
    expect(result.modelInput).not.toMatch(/plan mode is active/i);
    expect(result.ranInRepo("created-by-tool")).toBe(true);
  });
});
