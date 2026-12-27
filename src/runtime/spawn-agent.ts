import { spawn, type SpawnOptions } from "node:child_process";
import { PassThrough, type Readable, type Writable } from "node:stream";

import {
  registerCleanupCallback,
  registerProcessGroup,
} from "./agent-children.js";
import { AgentAbortedError, AgentSpawnError } from "./errors.js";
import {
  createNdjsonTransport,
  type NdjsonTransport,
} from "./ndjson-transport.js";
import { killProcessGroup } from "./process-group.js";

export const GRACEFUL_TERMINATION_MS = 1000;

export type SpawnAgentProcessOptions = {
  command: string;
  args?: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  captureStderr?: boolean;
  onStderr?: (chunk: Buffer) => void;
};

export type AgentProcess = {
  pid: number;
  pgid: number;
  stdin: NodeJS.WritableStream;
  stdout: NodeJS.ReadableStream;
  stderr: NodeJS.ReadableStream | null;
  ndjson: NdjsonTransport;
  /** Resolves once spawn succeeded; rejects if the adapter cannot start. */
  ready: Promise<void>;
  waitForExit: () => Promise<number | null>;
  terminateGracefully: () => Promise<void>;
  killImmediately: () => void;
  dispose: () => Promise<void>;
};

export type SpawnableChild = {
  pid: number | undefined;
  stdin: NodeJS.WritableStream;
  stdout: NodeJS.ReadableStream;
  stderr: NodeJS.ReadableStream | null;
  once: (event: string, listener: (...args: unknown[]) => void) => void;
  on: (event: string, listener: (...args: unknown[]) => void) => void;
};

export type SpawnFn = (
  command: string,
  args: string[],
  options: SpawnOptions,
) => SpawnableChild;

function attachStderrHandlers(
  child: SpawnableChild,
  captureStderr: boolean | undefined,
  onStderr: ((chunk: Buffer) => void) | undefined,
): NodeJS.ReadableStream | null {
  if (!captureStderr || !child.stderr) {
    return null;
  }

  child.stderr.on("data", (chunk: Buffer) => {
    onStderr?.(chunk);
  });

  return child.stderr;
}

function waitForChildExit(child: SpawnableChild): Promise<number | null> {
  return new Promise((resolve) => {
    child.once("exit", (code: unknown) => {
      resolve(code as number | null);
    });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function spawnAgentProcess(
  options: SpawnAgentProcessOptions,
  dependencies: { spawn?: SpawnFn } = {},
): AgentProcess {
  const spawnImpl = dependencies.spawn ?? (spawn as SpawnFn);
  const args = options.args ?? [];
  const spawned = spawnImpl(options.command, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: ["pipe", "pipe", options.captureStderr ? "pipe" : "inherit"],
    detached: true,
  });

  // Without file descriptors, Node creates no streams and reports the reason in
  // an "error" event. Stand-ins let `ready` reject with it.
  const neverStarted = spawned.pid === undefined;
  const stdin = spawned.stdin ?? (neverStarted ? new PassThrough() : null);
  const stdout = spawned.stdout ?? (neverStarted ? new PassThrough() : null);
  if (stdin === null || stdout === null) {
    throw new Error("Failed to spawn agent process");
  }

  const child: SpawnableChild = {
    pid: spawned.pid,
    stdin,
    stdout,
    stderr: spawned.stderr,
    once: spawned.once.bind(spawned),
    on: spawned.on.bind(spawned),
  };

  let pid = spawned.pid ?? 0;
  let pgid = pid;
  let unregisterProcessGroup: (() => void) | undefined;
  let unregisterCleanup: () => void = () => {};
  let disposed = false;

  const killIfDisposedAfterSpawn = (
    reject: (error: Error) => void,
  ): boolean => {
    if (!disposed || spawned.pid === undefined) {
      return false;
    }

    pid = spawned.pid;
    pgid = pid;
    killProcessGroup(pgid, "SIGKILL");
    unregisterProcessGroup?.();
    unregisterProcessGroup = undefined;
    unregisterCleanup();
    reject(new AgentAbortedError());
    return true;
  };

  const ready = new Promise<void>((resolve, reject) => {
    let settled = false;

    const finish = (run: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      run();
    };

    child.once("error", (error: unknown) => {
      const spawnError = error as NodeJS.ErrnoException;
      finish(() => {
        unregisterProcessGroup?.();
        unregisterProcessGroup = undefined;
        unregisterCleanup();
        reject(
          new AgentSpawnError(
            `Failed to start agent process "${options.command}": ${spawnError.message}`,
            spawnError,
          ),
        );
      });
    });

    child.once("spawn", () => {
      finish(() => {
        if (spawned.pid === undefined) {
          unregisterCleanup();
          reject(
            new AgentSpawnError(
              "Failed to start agent process",
              new Error("missing pid after spawn"),
            ),
          );
          return;
        }

        if (killIfDisposedAfterSpawn(reject)) {
          return;
        }

        pid = spawned.pid;
        pgid = pid;
        if (unregisterProcessGroup === undefined) {
          unregisterProcessGroup = registerProcessGroup(pgid);
        }
        resolve();
      });
    });

    if (spawned.pid !== undefined) {
      queueMicrotask(() => {
        finish(() => {
          if (killIfDisposedAfterSpawn(reject)) {
            return;
          }
          resolve();
        });
      });
    }
  });

  child.on("error", () => {
    // Errors are surfaced through `ready`; this prevents an unhandled event.
  });

  if (spawned.pid !== undefined) {
    pid = spawned.pid;
    pgid = pid;
    unregisterProcessGroup = registerProcessGroup(pgid);
  }
  const ndjson = createNdjsonTransport(
    child.stdin as Writable,
    child.stdout as Readable,
  );
  const stderr = attachStderrHandlers(
    child,
    options.captureStderr,
    options.onStderr,
  );

  const cleanup = async (signal: "graceful" | "immediate"): Promise<void> => {
    if (disposed) {
      return;
    }

    disposed = true;
    ndjson.close();

    if (spawned.pid === undefined) {
      return;
    }

    if (signal === "immediate") {
      killProcessGroup(pgid, "SIGKILL");
    } else {
      killProcessGroup(pgid, "SIGTERM");
      await Promise.race([
        waitForChildExit(child),
        sleep(GRACEFUL_TERMINATION_MS),
      ]);
      killProcessGroup(pgid, "SIGKILL");
    }

    unregisterProcessGroup?.();
    unregisterProcessGroup = undefined;
  };

  unregisterCleanup = registerCleanupCallback(() => {
    void cleanup("immediate");
  });

  void ready.catch((error: unknown) => {
    if (error instanceof AgentAbortedError) {
      return;
    }
  });

  return {
    get pid() {
      return pid;
    },
    get pgid() {
      return pgid;
    },
    stdin: child.stdin,
    stdout: child.stdout,
    stderr,
    ndjson,
    ready,
    waitForExit: () => waitForChildExit(child),
    terminateGracefully: async () => {
      await cleanup("graceful");
      unregisterCleanup();
    },
    killImmediately: () => {
      void cleanup("immediate");
      unregisterCleanup();
    },
    dispose: async () => {
      await cleanup("graceful");
      unregisterCleanup();
    },
  };
}
