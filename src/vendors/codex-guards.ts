import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { UnsupportedVendorOptionError } from "../runtime/errors.js";
import { CODEX_CONFIG_ENV } from "./codex.js";

const INITIAL_AGENT_MODE_ENV = "INITIAL_AGENT_MODE";
const APPROVAL_POLICY_KEY = "approval_policy";

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseCodexConfig(env: NodeJS.ProcessEnv): JsonObject {
  const raw = env[CODEX_CONFIG_ENV];
  if (raw === undefined || raw.trim() === "") {
    return {};
  }

  const parsed: unknown = JSON.parse(raw);
  if (!isObject(parsed)) {
    throw new TypeError(`${CODEX_CONFIG_ENV} must be a JSON object`);
  }
  return parsed;
}

function withAncestors(path: string): string[] {
  const parent = dirname(path);
  return parent === path ? [path] : [path, ...withAncestors(parent)];
}

/**
 * Codex decides trust per directory between the repository root and `cwd`, so
 * a parent the user trusted earlier has to be covered as well as `cwd` itself.
 */
function untrustedPaths(cwd: string): Set<string> {
  const absolute = resolve(cwd);
  let real = absolute;
  try {
    real = realpathSync(absolute);
  } catch {
    // A missing cwd is reported when the adapter is spawned.
  }
  return new Set([...withAncestors(absolute), ...withAncestors(real)]);
}

/** Returns `CODEX_CONFIG` with `cwd` marked untrusted and other keys kept. */
export function untrustedCodexConfig(
  cwd: string,
  env: NodeJS.ProcessEnv,
): string {
  const config = parseCodexConfig(env);
  // codex-acp expands dotted `projects.<path>` keys over the `projects` table,
  // which would undo the entries below.
  const kept = Object.fromEntries(
    Object.entries(config).filter(([key]) => !key.startsWith("projects.")),
  );
  const existing = isObject(kept.projects) ? kept.projects : {};
  const projects: JsonObject = { ...existing };
  for (const path of untrustedPaths(cwd)) {
    const entry = existing[path];
    projects[path] = {
      ...(isObject(entry) ? entry : {}),
      trust_level: "untrusted",
    };
  }

  return JSON.stringify({ ...kept, projects });
}

function readIfPresent(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return "";
    }
    throw error;
  }
}

/**
 * Looks for a top-level `approval_policy` without a TOML parser. Lines it can't
 * recognize as a table header count as top level, so mistakes refuse the run
 * instead of letting it skip the policy.
 */
function tomlSetsApprovalPolicy(toml: string): boolean {
  const key = `(["']?)${APPROVAL_POLICY_KEY}\\1\\s*`;
  const assignment = new RegExp(`^\\s*${key}[.=]`);
  const table = new RegExp(`^\\s*\\[\\s*${key}[.\\]]`);
  const anyHeader = /^\s*\[{1,2}[^[\]=,]+\]{1,2}\s*(#.*)?$/;

  let topLevel = true;
  for (const line of toml.split("\n")) {
    if (table.test(line) || (topLevel && assignment.test(line))) {
      return true;
    }
    if (anyHeader.test(line)) {
      topLevel = false;
    }
  }
  return false;
}

/** Codex treats a `prefix_rule` without a decision as "allow". */
function rulesPreApproveCommands(rules: string): boolean {
  const code = rules.replace(/#.*$/gm, "");
  const total = code.match(/\bprefix_rule\s*\(/g)?.length ?? 0;
  const asking =
    code.match(/\bdecision\s*=\s*["'](?:prompt|forbidden)["']/g)?.length ?? 0;
  return total > asking;
}

function findPreApprovalRules(codexHome: string): string | undefined {
  const rulesDir = join(codexHome, "rules");
  let names: string[];
  try {
    names = readdirSync(rulesDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw error;
  }

  return names
    .filter((name) => name.endsWith(".rules"))
    .map((name) => join(rulesDir, name))
    .find((path) => rulesPreApproveCommands(readIfPresent(path)));
}

/**
 * Codex asks before every command only for an untrusted project with no
 * approval settings of its own. Anything else runs commands without a
 * permission request, so refuse the run rather than ignore the policy.
 */
export function assertCodexPolicyEnforceable(
  trustProjectConfig: boolean,
  env: NodeJS.ProcessEnv,
): void {
  const refuse = (cause: string): never => {
    throw new UnsupportedVendorOptionError(
      `permissionPolicy cannot be enforced for vendor "openai": ${cause}`,
    );
  };

  if (trustProjectConfig) {
    refuse("trustProjectConfig lets Codex run commands without asking");
  }

  if (env[INITIAL_AGENT_MODE_ENV]) {
    refuse(`${INITIAL_AGENT_MODE_ENV} is set; unset it`);
  }

  const setsApproval = Object.keys(parseCodexConfig(env)).some(
    (key) =>
      key === APPROVAL_POLICY_KEY || key.startsWith(`${APPROVAL_POLICY_KEY}.`),
  );
  if (setsApproval) {
    refuse(`${CODEX_CONFIG_ENV} sets ${APPROVAL_POLICY_KEY}; remove it`);
  }

  const codexHome = env.CODEX_HOME || join(env.HOME || homedir(), ".codex");
  const configPath = join(codexHome, "config.toml");
  if (tomlSetsApprovalPolicy(readIfPresent(configPath))) {
    refuse(
      `${configPath} sets ${APPROVAL_POLICY_KEY}; remove it or use another CODEX_HOME`,
    );
  }

  const rulesPath = findPreApprovalRules(codexHome);
  if (rulesPath !== undefined) {
    refuse(
      `${rulesPath} pre-approves commands; remove those rules or use another CODEX_HOME`,
    );
  }
}
