import { spawn, type SpawnOptions } from "node:child_process";
import { setImmediate } from "node:timers/promises";

import { killProcessGroup } from "../runtime/process-group.js";
import { CommandError, CommandTimeoutError } from "./errors.js";

export type RunCommandOptions = {
  command: string;
  args?: readonly string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: string;
  timeoutMs?: number;
  allowFailure?: boolean;
};

export type CommandResult = {
  command: string;
  args: readonly string[];
  exitCode: number;
  stdout: string;
  stderr: string;
};

export type SpawnCommandChild = {
  pid?: number;
  stdout: NodeJS.ReadableStream;
  stderr: NodeJS.ReadableStream;
  stdin: NodeJS.WritableStream;
  once: (
    event: "close",
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ) => void;
  kill: (signal?: NodeJS.Signals) => boolean;
};

export type SpawnCommandFn = (
  command: string,
  args: string[],
  options: SpawnOptions,
) => SpawnCommandChild;

export type CommandDeps = {
  spawn?: SpawnCommandFn;
};

const defaultSpawn: SpawnCommandFn = (command, args, options) =>
  spawn(command, args, options) as unknown as SpawnCommandChild;

function collectStream(stream: NodeJS.ReadableStream): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];

    stream.on("data", (chunk: Buffer | string) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    stream.on("error", reject);
    stream.on("end", () => {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
  });
}

function writeInput(
  stdin: NodeJS.WritableStream,
  input: string | undefined,
): void {
  // A command may exit without reading its input. Its exit code decides the result.
  stdin.on("error", () => {});

  if (!input) {
    stdin.end();
    return;
  }

  stdin.end(input);
}

function waitForClose(child: SpawnCommandChild): Promise<number | null> {
  return new Promise((resolve) => {
    child.once("close", (code) => {
      resolve(code);
    });
  });
}

function createStartError(
  options: RunCommandOptions,
  args: readonly string[],
  cause: Error,
): CommandError {
  const location = options.cwd === undefined ? "" : ` in ${options.cwd}`;
  const error = new CommandError(
    `Could not start "${options.command}"${location}: ${cause.message}`,
    { command: options.command, args, exitCode: -1, stdout: "", stderr: "" },
  );
  error.cause = cause;
  return error;
}

/** Rejects if the command cannot start; otherwise it never settles. */
function rejectOnStartFailure(
  child: SpawnCommandChild,
  options: RunCommandOptions,
  args: readonly string[],
): Promise<never> {
  // `SpawnCommandChild` is public and only declares "close".
  const { once } = child as unknown as {
    once: (event: "error", listener: (error: unknown) => void) => void;
  };

  return new Promise((_, reject) => {
    once.call(child, "error", (error) => {
      // A custom child may call every listener with its exit code.
      if (error instanceof Error) {
        reject(createStartError(options, args, error));
      }
    });
  });
}

async function waitForCommandExit(
  closed: Promise<number | null>,
  child: SpawnCommandChild,
  timeoutMs?: number,
): Promise<number | null> {
  if (!timeoutMs) {
    return closed;
  }

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      closed,
      new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          // Reject first, because a refused kill makes the child emit "error".
          reject(new CommandTimeoutError(timeoutMs));
          const { pid } = child;
          if (typeof pid === "number" && pid > 0) {
            killProcessGroup(pid, "SIGKILL");
          } else {
            child.kill("SIGKILL");
          }
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}

function ensureSuccessfulExit(
  options: RunCommandOptions,
  result: CommandResult,
): void {
  if (!options.allowFailure && result.exitCode !== 0) {
    throw new CommandError(
      `${options.command} exited with code ${result.exitCode}`,
      result,
    );
  }
}

/** Runs a subprocess and returns captured stdout/stderr. */
export async function runCommand(
  options: RunCommandOptions,
  deps: CommandDeps = {},
): Promise<CommandResult> {
  const spawnFn = deps.spawn ?? defaultSpawn;
  const args = options.args ? [...options.args] : [];
  const child = spawnFn(options.command, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: ["pipe", "pipe", "pipe"],
    detached: true,
  });
  const startFailure = rejectOnStartFailure(child, options, args);

  if (!child.stdin || !child.stdout || !child.stderr) {
    // Node reports the reason on the next tick.
    await Promise.race([startFailure, setImmediate()]);
    throw new Error("Failed to spawn command with piped stdio");
  }

  writeInput(child.stdin, options.input);

  const output = [
    collectStream(child.stdout),
    collectStream(child.stderr),
  ] as const;
  const closed = Promise.race([waitForClose(child), startFailure]);
  const [exitCode, stdout, stderr] = await Promise.all([
    waitForCommandExit(closed, child, options.timeoutMs),
    ...output,
  ]);

  const result: CommandResult = {
    command: options.command,
    args,
    exitCode: exitCode ?? -1,
    stdout,
    stderr,
  };

  ensureSuccessfulExit(options, result);
  return result;
}
