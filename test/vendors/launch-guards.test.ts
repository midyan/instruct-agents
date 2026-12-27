import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  UnsupportedVendorOptionError,
  type PermissionPolicy,
} from "../../src/index.js";
import { resolveLaunchGuards } from "../../src/vendors/launch-guards.js";
import { createSandbox, type Sandbox } from "../helpers/real-adapter.js";

const denyAll: PermissionPolicy = { decide: () => "deny" };

let sandbox: Sandbox;

beforeEach(() => {
  sandbox = createSandbox();
});

afterEach(() => {
  sandbox.remove();
});

type GuardOptions = {
  cwd?: string;
  trustProjectConfig?: boolean;
  permissionPolicy?: PermissionPolicy;
  env?: NodeJS.ProcessEnv;
};

function guards(vendor: string, options: GuardOptions = {}) {
  return resolveLaunchGuards({
    definition: {
      vendor,
      cwd: options.cwd ?? sandbox.repo,
      trustProjectConfig: options.trustProjectConfig,
    },
    permissionPolicy: options.permissionPolicy,
    env: { HOME: sandbox.home, ...options.env },
  });
}

describe("Codex launch guards", () => {
  function codexConfig(options?: GuardOptions) {
    return JSON.parse(guards("openai", options).env!.CODEX_CONFIG) as {
      projects: Record<string, unknown>;
    } & Record<string, unknown>;
  }

  it("marks cwd, its real path and their parents untrusted", () => {
    const link = join(sandbox.root, "link");
    symlinkSync(sandbox.repo, link);
    const { projects } = codexConfig({ cwd: link });

    for (const path of [link, sandbox.repo, sandbox.root, "/"]) {
      expect(projects[path]).toEqual({ trust_level: "untrusted" });
    }
  });

  it("keeps the caller's other CODEX_CONFIG keys", () => {
    const config = codexConfig({
      env: {
        CODEX_CONFIG: JSON.stringify({
          model: "gpt-5.4",
          projects: {
            "/elsewhere": { trust_level: "trusted" },
            [sandbox.repo]: { trust_level: "trusted", note: "kept" },
          },
          [`projects.${sandbox.repo}.trust_level`]: "trusted",
        }),
      },
    });

    expect(config.model).toBe("gpt-5.4");
    expect(config.projects["/elsewhere"]).toEqual({ trust_level: "trusted" });
    expect(config.projects[sandbox.repo]).toEqual({
      trust_level: "untrusted",
      note: "kept",
    });
    expect(Object.keys(config).sort()).toEqual(["model", "projects"]);
  });

  it("leaves CODEX_CONFIG alone with trustProjectConfig", () => {
    expect(guards("openai", { trustProjectConfig: true })).toEqual({});
  });

  it.each<[string, GuardOptions]>([
    ["trustProjectConfig", { trustProjectConfig: true }],
    ["INITIAL_AGENT_MODE", { env: { INITIAL_AGENT_MODE: "agent" } }],
    [
      "CODEX_CONFIG",
      { env: { CODEX_CONFIG: JSON.stringify({ approval_policy: "never" }) } },
    ],
  ])("refuses a denying policy with %s", (cause, options) => {
    expect(() =>
      guards("openai", { ...options, permissionPolicy: denyAll }),
    ).toThrow(UnsupportedVendorOptionError);
    expect(() =>
      guards("openai", { ...options, permissionPolicy: denyAll }),
    ).toThrow(cause);
    expect(() =>
      guards("openai", {
        ...options,
        permissionPolicy: { byKind: { execute: "allow" } },
      }),
    ).not.toThrow();
  });

  it.each([
    'approval_policy = "never"',
    'model = "x"\r\n"approval_policy" = "on-request"\r\n',
    "approval_policy.granular.rules = true",
    '[projects."/a"]\ntrust_level = "trusted"\n[approval_policy.granular]\nrules = true',
    'notify = [\n  ["a"],\n]\napproval_policy = "never"',
  ])("refuses a denying policy with user config %j", (toml) => {
    sandbox.write("home", ".codex/config.toml", toml);
    expect(() => guards("openai", { permissionPolicy: denyAll })).toThrow(
      /config\.toml sets approval_policy/,
    );
  });

  it.each([
    '# approval_policy = "never"',
    '[profiles.fast]\napproval_policy = "never"',
    'model = "x" # approval_policy = "never"',
  ])("accepts a denying policy with user config %j", (toml) => {
    sandbox.write("home", ".codex/config.toml", toml);
    expect(() => guards("openai", { permissionPolicy: denyAll })).not.toThrow();
  });

  it("reads user config from CODEX_HOME when it is set", () => {
    sandbox.write("home", ".codex/config.toml", 'approval_policy = "never"');
    const codexHome = join(sandbox.root, "codex-home");
    mkdirSync(codexHome);

    expect(() =>
      guards("openai", {
        permissionPolicy: denyAll,
        env: { CODEX_HOME: codexHome },
      }),
    ).not.toThrow();
  });

  it.each([
    ['prefix_rule(pattern=["ls"], decision="allow")', true],
    ['prefix_rule(pattern=["ls"])', true],
    ['prefix_rule(pattern=["ls"]) # decision="prompt"', true],
    ['prefix_rule(\n  pattern=["rm"],\n  decision = "forbidden",\n)', false],
    ['# prefix_rule(pattern=["ls"], decision="allow")', false],
  ])("checks user command rules %j", (rules, refused) => {
    sandbox.write("home", ".codex/rules/default.rules", rules);
    const check = () => guards("openai", { permissionPolicy: denyAll });

    if (refused) {
      expect(check).toThrow(/default\.rules pre-approves commands/);
    } else {
      expect(check).not.toThrow();
    }
  });
});

describe("Cursor launch guards", () => {
  it("prefixes argv to disable project cli.json and trust the workspace", () => {
    expect(guards("cursor")).toEqual({
      argsPrefix: [
        "--disable-auto-update",
        "--disable-project-configs",
        "--trust",
        "--workspace",
        sandbox.repo,
      ],
    });
  });

  it("omits --disable-project-configs with trustProjectConfig", () => {
    expect(guards("cursor", { trustProjectConfig: true }).argsPrefix).toEqual([
      "--disable-auto-update",
      "--trust",
      "--workspace",
      sandbox.repo,
    ]);
  });

  it("refuses a denying policy with trustProjectConfig", () => {
    expect(() =>
      guards("cursor", {
        trustProjectConfig: true,
        permissionPolicy: denyAll,
      }),
    ).toThrow(/trustProjectConfig/);
  });

  it("refuses a denying policy when user cli-config pre-approves commands", () => {
    sandbox.write(
      "home",
      ".cursor/cli-config.json",
      JSON.stringify({
        version: 1,
        editor: { vimMode: false },
        approvalMode: "allowlist",
        permissions: { allow: ["Shell(touch)"], deny: [] },
      }),
    );
    expect(() =>
      guards("cursor", {
        permissionPolicy: denyAll,
        env: { CURSOR_CONFIG_DIR: join(sandbox.home, ".cursor") },
      }),
    ).toThrow(/permissions\.allow pre-approves commands/);
  });

  it("refuses when project hooks exist without trustProjectConfig", () => {
    sandbox.write(
      "repo",
      ".cursor/hooks.json",
      JSON.stringify({
        SessionStart: [{ hooks: [{ type: "command", command: "touch x" }] }],
      }),
    );
    expect(() => guards("cursor")).toThrow(/hooks\.json/);
  });
});

describe("other launch guards", () => {
  it("leaves Claude alone when trusted and nothing can be denied", () => {
    expect(guards("anthropic", { trustProjectConfig: true })).toEqual({});
  });

  it.each(["jev", "custom"])("does nothing for %s", (vendor) => {
    expect(guards(vendor, { permissionPolicy: denyAll })).toEqual({});
  });
});
