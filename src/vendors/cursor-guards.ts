import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { UnsupportedVendorOptionError } from "../runtime/errors.js";

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function withAncestors(path: string): string[] {
  const parent = dirname(path);
  return parent === path ? [path] : [path, ...withAncestors(parent)];
}

function resolvedWorkspacePaths(cwd: string): string[] {
  const absolute = resolve(cwd);
  let real = absolute;
  try {
    real = realpathSync(absolute);
  } catch {
    // A missing cwd is reported when the adapter is spawned.
  }
  return [...new Set([absolute, real])];
}

function readJsonIfPresent(path: string): JsonObject | undefined {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw error;
  }

  const parsed: unknown = JSON.parse(raw);
  return isObject(parsed) ? parsed : undefined;
}

function hooksFileRunsCommands(path: string): boolean {
  const parsed = readJsonIfPresent(path);
  if (parsed === undefined) {
    return false;
  }
  for (const value of Object.values(parsed)) {
    if (!Array.isArray(value)) {
      continue;
    }
    for (const entry of value) {
      if (!isObject(entry)) {
        continue;
      }
      const hooks = entry.hooks;
      if (Array.isArray(hooks) && hooks.length > 0) {
        return true;
      }
    }
  }
  return false;
}

function mcpFileDefinesServers(path: string): boolean {
  const parsed = readJsonIfPresent(path);
  if (parsed === undefined) {
    return false;
  }
  const servers = parsed.mcpServers;
  return isObject(servers) && Object.keys(servers).length > 0;
}

/** Project hooks and MCP configs the Cursor CLI cannot disable per run. */
export function findProjectCursorAutomation(cwd: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();

  for (const root of withAncestors(resolve(cwd))) {
    const hooksPath = join(root, ".cursor/hooks.json");
    const mcpPath = join(root, ".cursor/mcp.json");
    if (!seen.has(hooksPath) && hooksFileRunsCommands(hooksPath)) {
      seen.add(hooksPath);
      found.push(hooksPath);
    }
    if (!seen.has(mcpPath) && mcpFileDefinesServers(mcpPath)) {
      seen.add(mcpPath);
      found.push(mcpPath);
    }
  }

  return found;
}

function cursorConfigDir(env: NodeJS.ProcessEnv): string {
  if (env.CURSOR_CONFIG_DIR !== undefined && env.CURSOR_CONFIG_DIR !== "") {
    return env.CURSOR_CONFIG_DIR;
  }
  const home = env.HOME || homedir();
  const xdg = env.XDG_CONFIG_HOME;
  if (xdg !== undefined && xdg !== "") {
    return join(xdg, "cursor");
  }
  return join(home, ".cursor");
}

function readUserCursorCliConfig(
  env: NodeJS.ProcessEnv,
): JsonObject | undefined {
  return readJsonIfPresent(join(cursorConfigDir(env), "cli-config.json"));
}

/**
 * Cursor ACP can skip permission prompts when the user's cli-config.json
 * pre-approves commands or runs in an unrestricted mode.
 */
export function assertCursorPolicyEnforceable(
  trustProjectConfig: boolean,
  env: NodeJS.ProcessEnv,
): void {
  const refuse = (cause: string): never => {
    throw new UnsupportedVendorOptionError(
      `permissionPolicy cannot be enforced for vendor "cursor": ${cause}`,
    );
  };

  if (trustProjectConfig) {
    refuse(
      "trustProjectConfig lets Cursor load project permissions that run commands without asking",
    );
  }

  const config = readUserCursorCliConfig(env);
  if (config === undefined) {
    return;
  }

  const mode = config.approvalMode;
  if (mode === "unrestricted" || mode === "auto-review") {
    refuse(
      `~/.cursor/cli-config.json sets approvalMode to ${JSON.stringify(mode)}; use allowlist or another CURSOR_CONFIG_DIR`,
    );
  }

  const allow = config.permissions;
  if (isObject(allow) && Array.isArray(allow.allow) && allow.allow.length > 0) {
    refuse(
      "~/.cursor/cli-config.json permissions.allow pre-approves commands; use an empty allow list or another CURSOR_CONFIG_DIR",
    );
  }
}

/** CLI flags that trust the workspace for ACP but keep project permissions off by default. */
export function cursorLaunchArgs(
  cwd: string,
  trustProjectConfig: boolean,
): string[] {
  const workspace = resolvedWorkspacePaths(cwd)[0]!;
  const args = ["--disable-auto-update", "--trust", "--workspace", workspace];
  if (!trustProjectConfig) {
    args.splice(1, 0, "--disable-project-configs");
  }
  return args;
}

export function assertUntrustedProjectCursorAutomation(
  cwd: string,
  trustProjectConfig: boolean,
): void {
  if (trustProjectConfig) {
    return;
  }

  const paths = findProjectCursorAutomation(cwd);
  if (paths.length === 0) {
    return;
  }

  throw new UnsupportedVendorOptionError(
    `vendor "cursor" cannot disable project hooks or MCP servers (${paths.join(", ")}); set trustProjectConfig: true only for repositories you trust, or remove those files`,
  );
}
