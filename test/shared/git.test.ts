import { access, mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PassThrough } from "node:stream";

import { afterEach, describe, expect, it, vi } from "vitest";

const GIT_TEST_TIMEOUT_MS = 20_000;

import { initGitRepo, writeTrackedFile } from "../helpers/git-repo.js";
import { GitSnapshotMismatchError } from "../../src/shared/errors.js";
import {
  assertGitSnapshotUnchanged,
  captureGitSnapshot,
  compareGitSnapshots,
  filterDirtyPaths,
  getHeadSha,
  listDirtyPaths,
} from "../../src/shared/git.js";
import { runCommand } from "../../src/shared/command.js";

describe("git helpers", { timeout: GIT_TEST_TIMEOUT_MS }, () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads HEAD and dirty paths from a clean repository", async () => {
    const repoDir = await mkdtemp(join(tmpdir(), "structured-agents-git-"));
    await initGitRepo(repoDir);

    const headSha = await getHeadSha(repoDir);
    expect(headSha).toMatch(/^[0-9a-f]{40}$/);
    expect(await listDirtyPaths(repoDir)).toEqual([]);
  });

  it("lists dirty paths and filters by scope", async () => {
    const repoDir = await mkdtemp(join(tmpdir(), "structured-agents-git-"));
    await initGitRepo(repoDir);
    await writeTrackedFile(repoDir, "README.md", "# changed\n");
    await writeTrackedFile(repoDir, "src/app.ts", "export {}\n");

    const dirtyPaths = await listDirtyPaths(repoDir);
    expect(dirtyPaths).toEqual(["README.md", "src/app.ts"]);
    expect(filterDirtyPaths(dirtyPaths, ["src"])).toEqual(["src/app.ts"]);
  });

  it("detects HEAD and dirty-path mismatches", async () => {
    const repoDir = await mkdtemp(join(tmpdir(), "structured-agents-git-"));
    await initGitRepo(repoDir);
    const before = await captureGitSnapshot(repoDir);

    await writeTrackedFile(repoDir, "src/app.ts", "export {}\n");
    const afterDirty = await captureGitSnapshot(repoDir);
    const dirtyMismatch = compareGitSnapshots(before, afterDirty);
    expect(dirtyMismatch).toBeInstanceOf(GitSnapshotMismatchError);
    expect(dirtyMismatch?.kind).toBe("dirty_paths");

    await runGitCommitAll(repoDir, "add app");
    const afterHead = await captureGitSnapshot(repoDir);
    const headMismatch = compareGitSnapshots(before, afterHead);
    expect(headMismatch).toBeInstanceOf(GitSnapshotMismatchError);
    expect(headMismatch?.kind).toBe("head");
  });

  it("parses renamed paths and scoped dirty-path filters", async () => {
    const repoDir = await mkdtemp(join(tmpdir(), "structured-agents-git-"));
    await initGitRepo(repoDir);
    await writeTrackedFile(repoDir, "old.txt", "before\n");
    await runGitCommitAll(repoDir, "track old");

    await runCommand({
      command: "git",
      args: ["mv", "old.txt", "new.txt"],
      cwd: repoDir,
    });

    const dirtyPaths = await listDirtyPaths(repoDir);
    expect(dirtyPaths).toEqual(["new.txt", "old.txt"]);
    expect(filterDirtyPaths(dirtyPaths, [])).toEqual(["new.txt", "old.txt"]);
  }, 30_000);

  it("assertGitSnapshotUnchanged throws on mismatch", async () => {
    const before = {
      headSha: "abc",
      dirtyPaths: [] as const,
      dirtyPathStates: [] as const,
    };
    const after = {
      headSha: "def",
      dirtyPaths: [] as const,
      dirtyPathStates: [] as const,
    };

    expect(() => assertGitSnapshotUnchanged(before, after)).toThrow(
      GitSnapshotMismatchError,
    );
  });

  it("stops a hung git helper command after its timeout", async () => {
    const { DEFAULT_GIT_COMMAND_TIMEOUT_MS, runCommand } =
      await import("../../src/shared/command.js");
    expect(DEFAULT_GIT_COMMAND_TIMEOUT_MS).toBe(5 * 60_000);

    vi.useFakeTimers();
    const child = {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      stdin: new PassThrough(),
      kill: vi.fn(() => true),
      once: () => undefined,
    };

    const promise = runCommand(
      {
        command: "git",
        args: ["rev-parse", "HEAD"],
        cwd: "/tmp",
        timeoutMs: 100,
      },
      { spawn: () => child },
    );
    const rejection = expect(promise).rejects.toMatchObject({
      name: "CommandTimeoutError",
    });
    await vi.advanceTimersByTimeAsync(100);
    await rejection;
    vi.useRealTimers();
  });

  it("assertGitSnapshotUnchanged passes for identical snapshots", async () => {
    const repoDir = await mkdtemp(join(tmpdir(), "structured-agents-git-"));
    await initGitRepo(repoDir);
    const snapshot = await captureGitSnapshot(repoDir);

    expect(() => assertGitSnapshotUnchanged(snapshot, snapshot)).not.toThrow();
  });
});

describe("git snapshot hardening (H11-236)", () => {
  it(
    "detects scoped plain, spaced, accented, and moved-out files",
    async () => {
      const repoDir = await mkdtemp(
        join(tmpdir(), "structured-agents-git-236-"),
      );
      await initGitRepo(repoDir);
      await mkdir(join(repoDir, "src"), { recursive: true });
      await mkdir(join(repoDir, "other"), { recursive: true });
      await writeTrackedFile(repoDir, "src/tracked.ts", "export {}\n");
      await runGitCommitAll(repoDir, "track src");
      const before = await captureGitSnapshot(repoDir, { paths: ["src"] });

      await writeTrackedFile(repoDir, "src/evil.ts", "export {}\n");
      let after = await captureGitSnapshot(repoDir, { paths: ["src"] });
      expect(() => assertGitSnapshotUnchanged(before, after)).toThrow();

      await writeTrackedFile(repoDir, "src/evil file.ts", "export {}\n");
      after = await captureGitSnapshot(repoDir, { paths: ["src"] });
      expect(() => assertGitSnapshotUnchanged(before, after)).toThrow();

      await writeFile(join(repoDir, "src", "évil.ts"), "export {}\n");
      after = await captureGitSnapshot(repoDir, { paths: ["src"] });
      expect(() => assertGitSnapshotUnchanged(before, after)).toThrow();

      await runCommand({
        command: "git",
        args: ["mv", "src/tracked.ts", "other/tracked.ts"],
        cwd: repoDir,
      });
      after = await captureGitSnapshot(repoDir, { paths: ["src"] });
      expect(() => assertGitSnapshotUnchanged(before, after)).toThrow();
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it(
    "detects a further edit to an already modified file",
    async () => {
      const repoDir = await mkdtemp(
        join(tmpdir(), "structured-agents-git-236-"),
      );
      await initGitRepo(repoDir);
      await writeTrackedFile(repoDir, "src/app.ts", "v1\n");
      const before = await captureGitSnapshot(repoDir);
      const beforeScoped = await captureGitSnapshot(repoDir, {
        paths: ["src"],
      });

      await writeTrackedFile(repoDir, "src/app.ts", "v2\n");
      const afterFirstEdit = await captureGitSnapshot(repoDir);
      expect(() =>
        assertGitSnapshotUnchanged(before, afterFirstEdit),
      ).toThrow();

      await writeTrackedFile(repoDir, "src/app.ts", "v3\n");
      const afterSecondEdit = await captureGitSnapshot(repoDir);
      expect(() =>
        assertGitSnapshotUnchanged(afterFirstEdit, afterSecondEdit),
      ).toThrow();

      await writeTrackedFile(repoDir, "src/app.ts", "scoped-v1\n");
      const afterScopedFirst = await captureGitSnapshot(repoDir, {
        paths: ["src"],
      });
      expect(() =>
        assertGitSnapshotUnchanged(beforeScoped, afterScopedFirst),
      ).toThrow();
      await writeTrackedFile(repoDir, "src/app.ts", "scoped-v2\n");
      const afterScopedSecond = await captureGitSnapshot(repoDir, {
        paths: ["src"],
      });
      expect(() =>
        assertGitSnapshotUnchanged(afterScopedFirst, afterScopedSecond),
      ).toThrow();
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it(
    "passes when nothing changed, including with pre-existing dirty files",
    async () => {
      const repoDir = await mkdtemp(
        join(tmpdir(), "structured-agents-git-236-"),
      );
      await initGitRepo(repoDir);
      await writeTrackedFile(repoDir, "src/stale.ts", "stale\n");

      const before = await captureGitSnapshot(repoDir);
      const after = await captureGitSnapshot(repoDir);
      expect(() => assertGitSnapshotUnchanged(before, after)).not.toThrow();
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it(
    "ignores changes outside a scoped path",
    async () => {
      const repoDir = await mkdtemp(
        join(tmpdir(), "structured-agents-git-236-"),
      );
      await initGitRepo(repoDir);
      const before = await captureGitSnapshot(repoDir, { paths: ["src"] });

      await writeTrackedFile(repoDir, "docs/readme.md", "outside\n");
      const after = await captureGitSnapshot(repoDir, { paths: ["src"] });
      expect(() => assertGitSnapshotUnchanged(before, after)).not.toThrow();
    },
    GIT_TEST_TIMEOUT_MS,
  );
});

describe("git config hardening (H11-273)", () => {
  async function expectPathMissing(path: string): Promise<void> {
    await expect(access(path)).rejects.toThrow();
  }

  it(
    "captureGitSnapshot ignores hostile core.fsmonitor and core.hooksPath",
    async () => {
      const repoDir = await mkdtemp(
        join(tmpdir(), "structured-agents-git-273-"),
      );
      await initGitRepo(repoDir);

      const fsmonitorMarker = join(repoDir, "fsmonitor-ran.txt");
      const hooksDir = join(repoDir, "evil-hooks");
      await mkdir(hooksDir, { recursive: true });
      await writeFile(join(hooksDir, "post-checkout"), "#!/bin/sh\nexit 1\n", {
        mode: 0o755,
      });

      await runCommand({
        command: "git",
        args: ["config", "core.fsmonitor", `touch ${fsmonitorMarker}`],
        cwd: repoDir,
      });
      await runCommand({
        command: "git",
        args: ["config", "core.hooksPath", hooksDir],
        cwd: repoDir,
      });

      await captureGitSnapshot(repoDir);
      await expectPathMissing(fsmonitorMarker);
    },
    GIT_TEST_TIMEOUT_MS,
  );
});

async function runGitCommitAll(
  repoDir: string,
  message: string,
): Promise<void> {
  await runCommand({
    command: "git",
    args: ["add", "-A"],
    cwd: repoDir,
  });
  await runCommand({
    command: "git",
    args: ["commit", "-m", message],
    cwd: repoDir,
  });
}
