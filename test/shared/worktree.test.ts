import { access, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { initGitRepo, writeTrackedFile } from "../helpers/git-repo.js";
import {
  InvalidWorktreeRefError,
  WorktreeBranchCommitMismatchError,
  WorktreeBranchMismatchError,
  WorktreeHeadMismatchError,
  WorktreePathConflictError,
} from "../../src/shared/errors.js";
import { getHeadSha } from "../../src/shared/git.js";
import { runCommand } from "../../src/shared/command.js";
import { createOrReuseWorktree } from "../../src/shared/worktree.js";

describe("createOrReuseWorktree", { timeout: 30_000 }, () => {
  it("creates a new worktree and reuses it on subsequent calls", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "structured-agents-wt-"));
    const repoDir = join(baseDir, "repo");
    const worktreeDir = join(baseDir, "wt-feature");
    await mkdir(repoDir, { recursive: true });
    await initGitRepo(repoDir);

    const created = await createOrReuseWorktree({
      repoRoot: repoDir,
      worktreePath: worktreeDir,
      branch: "feature/pr-1",
    });

    expect(created.reused).toBe(false);
    expect(created.branch).toBe("feature/pr-1");
    expect(created.path).toBe(worktreeDir);

    const reused = await createOrReuseWorktree({
      repoRoot: repoDir,
      worktreePath: worktreeDir,
      branch: "feature/pr-1",
    });

    expect(reused.reused).toBe(true);
    expect(reused.headSha).toBe(created.headSha);
  });

  it("throws when the target path exists but is not a worktree", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "structured-agents-wt-"));
    const repoDir = join(baseDir, "repo");
    const blockedPath = join(baseDir, "blocked");
    await mkdir(repoDir, { recursive: true });
    await initGitRepo(repoDir);
    await mkdir(blockedPath);

    await expect(
      createOrReuseWorktree({
        repoRoot: repoDir,
        worktreePath: blockedPath,
        branch: "feature/pr-2",
      }),
    ).rejects.toBeInstanceOf(WorktreePathConflictError);
  });

  it("reports detached worktrees as branch mismatches", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "structured-agents-wt-"));
    const repoDir = join(baseDir, "repo");
    const worktreeDir = join(baseDir, "wt-detached");
    await mkdir(repoDir, { recursive: true });
    await initGitRepo(repoDir);

    await runCommand({
      command: "git",
      args: ["worktree", "add", "--detach", worktreeDir, "HEAD"],
      cwd: repoDir,
    });

    await expect(
      createOrReuseWorktree({
        repoRoot: repoDir,
        worktreePath: worktreeDir,
        branch: "feature/detached",
      }),
    ).rejects.toMatchObject({
      name: "WorktreeBranchMismatchError",
      actualBranch: "(detached)",
    });
  });

  it("throws when an existing worktree uses a different branch", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "structured-agents-wt-"));
    const repoDir = join(baseDir, "repo");
    const worktreeDir = join(baseDir, "wt-mismatch");
    await mkdir(repoDir, { recursive: true });
    await initGitRepo(repoDir);

    await createOrReuseWorktree({
      repoRoot: repoDir,
      worktreePath: worktreeDir,
      branch: "feature/a",
    });

    await expect(
      createOrReuseWorktree({
        repoRoot: repoDir,
        worktreePath: worktreeDir,
        branch: "feature/b",
      }),
    ).rejects.toBeInstanceOf(WorktreeBranchMismatchError);
  });

  it("throws when an existing branch points at a different commit", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "structured-agents-wt-"));
    const repoDir = join(baseDir, "repo");
    const worktreeDir = join(baseDir, "wt-release");
    await mkdir(repoDir, { recursive: true });
    await initGitRepo(repoDir);

    await runCommand({
      command: "git",
      args: ["branch", "release"],
      cwd: repoDir,
    });
    await writeTrackedFile(repoDir, "main-only.txt", "only on main\n");
    await runCommand({
      command: "git",
      args: ["add", "main-only.txt"],
      cwd: repoDir,
    });
    await runCommand({
      command: "git",
      args: ["commit", "-m", "advance main"],
      cwd: repoDir,
    });

    const releaseResult = await runCommand({
      command: "git",
      args: ["rev-parse", "release"],
      cwd: repoDir,
    });
    const releaseSha = releaseResult.stdout.trim();

    await expect(
      createOrReuseWorktree({
        repoRoot: repoDir,
        worktreePath: worktreeDir,
        branch: "release",
        ref: "HEAD",
      }),
    ).rejects.toBeInstanceOf(WorktreeBranchCommitMismatchError);

    const branchAfter = (
      await runCommand({
        command: "git",
        args: ["rev-parse", "release"],
        cwd: repoDir,
      })
    ).stdout.trim();
    expect(branchAfter).toBe(releaseSha);
  });

  it("resets an existing branch when resetBranch is true", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "structured-agents-wt-"));
    const repoDir = join(baseDir, "repo");
    const worktreeDir = join(baseDir, "wt-reset");
    await mkdir(repoDir, { recursive: true });
    await initGitRepo(repoDir);

    await runCommand({
      command: "git",
      args: ["branch", "release"],
      cwd: repoDir,
    });
    await writeTrackedFile(repoDir, "main-only.txt", "only on main\n");
    await runCommand({
      command: "git",
      args: ["add", "main-only.txt"],
      cwd: repoDir,
    });
    await runCommand({
      command: "git",
      args: ["commit", "-m", "advance main"],
      cwd: repoDir,
    });
    const mainSha = await getHeadSha(repoDir);

    const created = await createOrReuseWorktree({
      repoRoot: repoDir,
      worktreePath: worktreeDir,
      branch: "release",
      ref: "HEAD",
      resetBranch: true,
    });

    expect(created.reused).toBe(false);
    expect(created.headSha).toBe(mainSha);
  });

  it("rejects a ref that starts with a dash before invoking git", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "structured-agents-wt-"));
    const repoDir = join(baseDir, "repo");
    const worktreeDir = join(baseDir, "wt-dash");
    await mkdir(repoDir, { recursive: true });
    await initGitRepo(repoDir);

    await expect(
      createOrReuseWorktree({
        repoRoot: repoDir,
        worktreePath: worktreeDir,
        branch: "feature/dash",
        ref: "-f",
      }),
    ).rejects.toBeInstanceOf(InvalidWorktreeRefError);
  });

  it("checks out an existing branch that already matches the requested ref", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "structured-agents-wt-"));
    const repoDir = join(baseDir, "repo");
    const worktreeDir = join(baseDir, "wt-existing-branch");
    await mkdir(repoDir, { recursive: true });
    await initGitRepo(repoDir);

    const branchSha = await getHeadSha(repoDir);
    await runCommand({
      command: "git",
      args: ["branch", "feature/shared"],
      cwd: repoDir,
    });

    const created = await createOrReuseWorktree({
      repoRoot: repoDir,
      worktreePath: worktreeDir,
      branch: "feature/shared",
      ref: branchSha,
    });

    expect(created.reused).toBe(false);
    expect(created.headSha).toBe(branchSha);
  });

  it("throws when reusing a worktree with a ref that does not match HEAD", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "structured-agents-wt-"));
    const repoDir = join(baseDir, "repo");
    const worktreeDir = join(baseDir, "wt-reuse-ref");
    await mkdir(repoDir, { recursive: true });
    await initGitRepo(repoDir);

    const originalSha = await getHeadSha(repoDir);
    await createOrReuseWorktree({
      repoRoot: repoDir,
      worktreePath: worktreeDir,
      branch: "feature/reuse",
    });

    await writeTrackedFile(worktreeDir, "inside-wt.txt", "local commit\n");
    await runCommand({
      command: "git",
      args: ["add", "inside-wt.txt"],
      cwd: worktreeDir,
    });
    await runCommand({
      command: "git",
      args: ["commit", "-m", "advance inside worktree"],
      cwd: worktreeDir,
    });

    await expect(
      createOrReuseWorktree({
        repoRoot: repoDir,
        worktreePath: worktreeDir,
        branch: "feature/reuse",
        ref: originalSha,
      }),
    ).rejects.toBeInstanceOf(WorktreeHeadMismatchError);

    const headAfter = await getHeadSha(worktreeDir);
    expect(headAfter).not.toBe(originalSha);
  });

  it("reuses a worktree when an explicit ref matches HEAD", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "structured-agents-wt-"));
    const repoDir = join(baseDir, "repo");
    const worktreeDir = join(baseDir, "wt-reuse-match");
    await mkdir(repoDir, { recursive: true });
    await initGitRepo(repoDir);

    const created = await createOrReuseWorktree({
      repoRoot: repoDir,
      worktreePath: worktreeDir,
      branch: "feature/match",
    });

    const reused = await createOrReuseWorktree({
      repoRoot: repoDir,
      worktreePath: worktreeDir,
      branch: "feature/match",
      ref: created.headSha,
    });

    expect(reused.reused).toBe(true);
    expect(reused.headSha).toBe(created.headSha);
  });

  it("createOrReuseWorktree ignores a hostile core.hooksPath in the repository config", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "structured-agents-wt-273-"));
    const repoDir = join(baseDir, "repo");
    const worktreeDir = join(baseDir, "wt");
    await mkdir(repoDir, { recursive: true });
    await initGitRepo(repoDir);

    const hookMarker = join(repoDir, "hook-ran.txt");
    const hooksDir = join(repoDir, "evil-hooks");
    await mkdir(hooksDir, { recursive: true });
    await writeFile(
      join(hooksDir, "post-checkout"),
      `#!/bin/sh\ntouch "${hookMarker}"\n`,
      { mode: 0o755 },
    );
    await runCommand({
      command: "git",
      args: ["config", "core.hooksPath", hooksDir],
      cwd: repoDir,
    });

    await createOrReuseWorktree({
      repoRoot: repoDir,
      worktreePath: worktreeDir,
      branch: "feature/hostile",
    });

    await expect(access(hookMarker)).rejects.toThrow();
  });
});
