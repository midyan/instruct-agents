import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PassThrough } from "node:stream";

import { describe, expect, it, vi } from "vitest";

import {
  runCommand,
  type CommandDeps,
  type SpawnCommandChild,
  type SpawnCommandFn,
} from "../../src/shared/command.js";
import {
  CommandError,
  CommandOutputLimitError,
  CommandTimeoutError,
} from "../../src/shared/errors.js";
import { processExits } from "../helpers/processes.js";

function createMockChild(
  exitCode: number | null,
  stdout = "",
  stderr = "",
  delayMs = 0,
): SpawnCommandChild {
  const stdoutStream = new PassThrough();
  const stderrStream = new PassThrough();
  const stdinStream = new PassThrough();
  const kill = vi.fn((): boolean => true) as (
    signal?: NodeJS.Signals,
  ) => boolean;

  setTimeout(() => {
    if (stdout) {
      stdoutStream.write(stdout);
    }
    if (stderr) {
      stderrStream.write(stderr);
    }
    stdoutStream.end();
    stderrStream.end();
    closeListener?.(exitCode, null);
  }, delayMs);

  let closeListener:
    ((code: number | null, signal: NodeJS.Signals | null) => void) | undefined;

  return {
    stdout: stdoutStream,
    stderr: stderrStream,
    stdin: stdinStream,
    kill,
    once: (event, listener) => {
      if (event === "close") {
        closeListener = listener;
      }
    },
  };
}

describe("runCommand", () => {
  it("returns captured stdout and stderr on success", async () => {
    const spawn: SpawnCommandFn = () => createMockChild(0, "hello\n", "warn");
    const deps: CommandDeps = { spawn };
    const result = await runCommand({ command: "echo", args: ["hello"] }, deps);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("hello\n");
    expect(result.stderr).toBe("warn");
  });

  it("throws CommandError when the process exits non-zero", async () => {
    const spawn: SpawnCommandFn = () => createMockChild(1, "", "fatal");
    const deps: CommandDeps = { spawn };
    await expect(
      runCommand({ command: "git", args: ["status"] }, deps),
    ).rejects.toBeInstanceOf(CommandError);
  });

  it("returns non-zero results when allowFailure is set", async () => {
    const spawn: SpawnCommandFn = () => createMockChild(2, "", "oops");
    const deps: CommandDeps = { spawn };
    const result = await runCommand(
      { command: "git", args: ["status"], allowFailure: true },
      deps,
    );

    expect(result.exitCode).toBe(2);
  });

  it("writes stdin input before closing", async () => {
    const child = createMockChild(0, "ok");
    const endSpy = vi.spyOn(child.stdin, "end");

    const spawn: SpawnCommandFn = () => child;
    await runCommand({ command: "cat", input: "payload" }, { spawn });

    expect(endSpy).toHaveBeenCalledWith("payload");
  });

  it("collects string stdout chunks and null exit codes", async () => {
    const stdoutStream = new PassThrough();
    const stderrStream = new PassThrough();
    const stdinStream = new PassThrough();
    const spawn: SpawnCommandFn = () => ({
      stdout: stdoutStream,
      stderr: stderrStream,
      stdin: stdinStream,
      kill: () => true,
      once: (event, listener) => {
        if (event === "close") {
          stdoutStream.emit("data", "plain-text");
          stdoutStream.end();
          stderrStream.end();
          listener(null, null);
        }
      },
    });

    const result = await runCommand(
      { command: "echo", allowFailure: true },
      { spawn },
    );

    expect(result.stdout).toBe("plain-text");
    expect(result.exitCode).toBe(-1);
  });

  it("throws when spawn does not provide piped stdio", async () => {
    const spawn: SpawnCommandFn = () =>
      ({
        stdout: null,
        stderr: null,
        stdin: null,
        once: () => undefined,
        kill: () => true,
      }) as unknown as SpawnCommandChild;

    await expect(
      runCommand({ command: "git", args: ["status"] }, { spawn }),
    ).rejects.toThrow("Failed to spawn command with piped stdio");
  });

  it("kills background children in the command process group on timeout", async () => {
    const dir = await mkdtemp(join(tmpdir(), "run-command-timeout-"));
    const marker = join(dir, "bg.pid");

    try {
      await expect(
        runCommand({
          command: "sh",
          args: ["-c", `sleep 77 & echo $! > '${marker}'; wait`],
          timeoutMs: 300,
        }),
      ).rejects.toBeInstanceOf(CommandTimeoutError);

      const bgPid = Number(await readFile(marker, "utf8"));
      expect(bgPid).toBeGreaterThan(0);
      expect(await processExits(bgPid, 3_000)).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects with CommandTimeoutError and kills the process", async () => {
    vi.useFakeTimers();
    const child = createMockChild(0, "late", "", 500);

    const spawn: SpawnCommandFn = () => child;
    const runPromise = runCommand(
      { command: "sleep", timeoutMs: 100 },
      { spawn },
    );

    const rejection =
      expect(runPromise).rejects.toBeInstanceOf(CommandTimeoutError);
    await vi.advanceTimersByTimeAsync(100);
    await rejection;
    expect(vi.mocked(child.kill)).toHaveBeenCalledWith("SIGKILL");

    vi.useRealTimers();
  });

  it.each([false, true])(
    "rejects with a CommandError when the command cannot start (allowFailure: %s)",
    async (allowFailure) => {
      const error = await runCommand({
        command: "/no/such/command",
        args: ["--flag"],
        allowFailure,
      }).catch((reason: unknown) => reason);

      expect(error).toBeInstanceOf(CommandError);
      expect(error).toMatchObject({
        message:
          'Could not start "/no/such/command": spawn /no/such/command ENOENT',
        cause: { code: "ENOENT" },
        result: {
          command: "/no/such/command",
          args: ["--flag"],
          exitCode: -1,
          stdout: "",
          stderr: "",
        },
      });
    },
  );

  it("names the working directory, which may be what is missing", async () => {
    await expect(
      runCommand({ command: "git", cwd: "/no/such/directory" }),
    ).rejects.toThrow(
      'Could not start "git" in /no/such/directory: spawn git ENOENT',
    );
  });

  it("returns the result of a command that does not read its input", async () => {
    const result = await runCommand({
      command: "true",
      input: "x".repeat(5_000_000),
    });

    expect(result.exitCode).toBe(0);
  });

  it("rejects when the output cannot be read", async () => {
    const child = createMockChild(0, "", "", 20);
    const readError = new Error("read failed");
    const runPromise = runCommand({ command: "git" }, { spawn: () => child });
    (child.stdout as PassThrough).destroy(readError);

    await expect(runPromise).rejects.toBe(readError);
  });

  it("rejects when combined output exceeds maxOutputBytes", async () => {
    const stdoutStream = new PassThrough();
    const stderrStream = new PassThrough();
    const stdinStream = new PassThrough();
    const spawn: SpawnCommandFn = () => ({
      stdout: stdoutStream,
      stderr: stderrStream,
      stdin: stdinStream,
      kill: vi.fn(() => true),
      once: () => undefined,
    });

    const runPromise = runCommand(
      { command: "yes", maxOutputBytes: 16 },
      { spawn },
    );
    stdoutStream.write("x".repeat(20));
    stdoutStream.end();
    stderrStream.end();

    await expect(runPromise).rejects.toBeInstanceOf(CommandOutputLimitError);
  });

  it("reports the timeout when the kill is refused", async () => {
    const listeners = new Map<string, (value: unknown) => void>();
    const child = {
      ...createMockChild(0, "", "", 60_000),
      once: (event: string, listener: (value: unknown) => void) => {
        listeners.set(event, listener);
      },
      kill: () => {
        listeners.get("error")?.(new Error("kill EPERM"));
        return false;
      },
    } as unknown as SpawnCommandChild;

    await expect(
      runCommand({ command: "git", timeoutMs: 10 }, { spawn: () => child }),
    ).rejects.toBeInstanceOf(CommandTimeoutError);
  });
});
