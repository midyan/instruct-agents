import {
  DEFAULT_GIT_COMMAND_TIMEOUT_MS,
  runCommand,
  type CommandDeps,
  type CommandResult,
} from "./command.js";

/** Git config overrides so repository-local settings cannot spawn hooks or fsmonitor. */
export const GIT_SAFE_CONFIG_ARGS = [
  "-c",
  "core.fsmonitor=false",
  "-c",
  "core.hooksPath=/dev/null",
] as const;

/** Runs git with {@link GIT_SAFE_CONFIG_ARGS} prepended. All shared git helpers use this. */
export async function runGitCommand(
  args: readonly string[],
  cwd: string,
  deps: CommandDeps = {},
): Promise<CommandResult> {
  return runCommand(
    {
      command: "git",
      args: [...GIT_SAFE_CONFIG_ARGS, ...args],
      cwd,
      timeoutMs: DEFAULT_GIT_COMMAND_TIMEOUT_MS,
    },
    deps,
  );
}
