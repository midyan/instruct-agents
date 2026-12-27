import type { PermissionPolicy } from "../runtime/permission-policy.js";
import type { StructuredAgentDefinitionBase } from "../runtime/types.js";
import {
  assertCodexPolicyEnforceable,
  untrustedCodexConfig,
} from "./codex-guards.js";
import { CODEX_CONFIG_ENV } from "./codex.js";
import {
  assertCursorPolicyEnforceable,
  assertUntrustedProjectCursorAutomation,
  cursorLaunchArgs,
} from "./cursor-guards.js";

/** Adapter settings that apply `trustProjectConfig` and `permissionPolicy`. */
export type LaunchGuards = {
  /** Inserts before the vendor's own argv tail (`--model`, `acp`, …). */
  argsPrefix?: string[];
  /** Replaces matching keys in the final adapter environment. */
  env?: Record<string, string>;
  /** `_meta` sent with `session/new`. */
  sessionMeta?: Record<string, unknown>;
  /** Session mode to switch to when the adapter starts in another one. */
  sessionMode?: string;
};

export type LaunchGuardInput = {
  definition: Pick<
    StructuredAgentDefinitionBase<unknown>,
    "vendor" | "cwd" | "trustProjectConfig"
  >;
  permissionPolicy?: PermissionPolicy;
  /** Final adapter environment, after vendor and per-call values are merged. */
  env: NodeJS.ProcessEnv;
};

/**
 * Claude tools that can change something or reach the network. An "ask" rule
 * outranks "allow" rules, hooks and Claude's own read-only shortcuts, while
 * "deny" rules still win. `Bash` also covers background commands.
 */
const CLAUDE_ASK_TOOLS = [
  "Bash",
  "PowerShell",
  "Edit",
  "Write",
  "NotebookEdit",
  "WebFetch",
  "WebSearch",
  "mcp__*",
];

function canDeny(policy: PermissionPolicy | undefined): boolean {
  return (
    policy?.decide !== undefined ||
    Object.values(policy?.byKind ?? {}).includes("deny")
  );
}

function codexGuards(input: LaunchGuardInput): LaunchGuards {
  const { definition, env, permissionPolicy } = input;
  const trusted = definition.trustProjectConfig === true;

  if (canDeny(permissionPolicy)) {
    assertCodexPolicyEnforceable(trusted, env);
  }

  return trusted
    ? {}
    : {
        env: { [CODEX_CONFIG_ENV]: untrustedCodexConfig(definition.cwd, env) },
      };
}

function cursorGuards(input: LaunchGuardInput): LaunchGuards {
  const trusted = input.definition.trustProjectConfig === true;

  assertUntrustedProjectCursorAutomation(input.definition.cwd, trusted);
  if (canDeny(input.permissionPolicy)) {
    assertCursorPolicyEnforceable(trusted, input.env);
  }

  return {
    argsPrefix: cursorLaunchArgs(input.definition.cwd, trusted),
  };
}

function claudeGuards(input: LaunchGuardInput): LaunchGuards {
  const trusted = input.definition.trustProjectConfig === true;
  const enforcePolicy = canDeny(input.permissionPolicy);

  if (trusted && !enforcePolicy) {
    return {};
  }

  return {
    sessionMeta: {
      claudeCode: {
        options: {
          ...(trusted ? {} : { settingSources: ["user"] }),
          ...(enforcePolicy
            ? { settings: { permissions: { ask: CLAUDE_ASK_TOOLS } } }
            : {}),
        },
      },
    },
    // The adapter picks the starting mode from every settings file, including
    // the repository's, whatever `settingSources` says.
    sessionMode: "default",
  };
}

/** Resolves the guards for a built-in vendor; custom vendors apply their own. */
export function resolveLaunchGuards(input: LaunchGuardInput): LaunchGuards {
  switch (input.definition.vendor) {
    case "openai":
      return codexGuards(input);
    case "anthropic":
      return claudeGuards(input);
    case "cursor":
      return cursorGuards(input);
    default:
      return {};
  }
}
