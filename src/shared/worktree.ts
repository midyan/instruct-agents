import { access, realpath } from "node:fs/promises";
import { resolve } from "node:path";

import { runCommand, type CommandDeps } from "./command.js";
import {
  InvalidWorktreeRefError,
  WorktreeBranchCommitMismatchError,
  WorktreeBranchMismatchError,
  WorktreeHeadMismatchError,
  WorktreePathConflictError,
} from "./errors.js";
import { getHeadSha } from "./git.js";

export type WorktreeInfo = {
  path: string;
  branch: string;
  headSha: string;
  reused: boolean;
};

export type CreateOrReuseWorktreeOptions = {
  repoRoot: string;
  worktreePath: string;
  branch: string;
  ref?: string;
  resetBranch?: boolean;
};

type ParsedWorktree = {
  path: string;
  branch: string | null;
};

function normalizeBranch(branch: string): string {
  return branch.startsWith("refs/heads/")
    ? branch.slice("refs/heads/".length)
    : branch;
}

function assertValidRef(ref: string): void {
  if (ref.startsWith("-")) {
    throw new InvalidWorktreeRefError(ref);
  }
}

function parseWorktreeList(output: string): ParsedWorktree[] {
  const entries: ParsedWorktree[] = [];
  let currentPath: string | null = null;
  let currentBranch: string | null = null;

  for (const line of output.split("\n")) {
    if (line.startsWith("worktree ")) {
      if (currentPath) {
        entries.push({ path: currentPath, branch: currentBranch });
      }
      currentPath = line.slice("worktree ".length).trim();
      currentBranch = null;
      continue;
    }

    if (line.startsWith("branch ") && currentPath) {
      currentBranch = normalizeBranch(line.slice("branch ".length).trim());
    }
  }

  if (currentPath) {
    entries.push({ path: currentPath, branch: currentBranch });
  }

  return entries;
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function revParse(
  repoRoot: string,
  revision: string,
  deps: CommandDeps,
): Promise<string> {
  assertValidRef(revision);
  const result = await runCommand(
    {
      command: "git",
      args: ["rev-parse", revision],
      cwd: repoRoot,
    },
    deps,
  );
  return result.stdout.trim();
}

async function branchExists(
  repoRoot: string,
  branch: string,
  deps: CommandDeps,
): Promise<boolean> {
  try {
    await runCommand(
      {
        command: "git",
        args: ["rev-parse", "--verify", `refs/heads/${branch}`],
        cwd: repoRoot,
      },
      deps,
    );
    return true;
  } catch {
    return false;
  }
}

async function listWorktrees(
  repoRoot: string,
  deps: CommandDeps,
): Promise<ParsedWorktree[]> {
  const result = await runCommand(
    {
      command: "git",
      args: ["worktree", "list", "--porcelain"],
      cwd: repoRoot,
    },
    deps,
  );

  return parseWorktreeList(result.stdout);
}

async function normalizeComparablePath(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    return resolve(path);
  }
}

async function findWorktree(
  worktrees: ParsedWorktree[],
  worktreePath: string,
): Promise<ParsedWorktree | undefined> {
  const normalizedPath = await normalizeComparablePath(worktreePath);
  for (const entry of worktrees) {
    if ((await normalizeComparablePath(entry.path)) === normalizedPath) {
      return entry;
    }
  }
  return undefined;
}

/** Creates a git worktree or reuses an existing matching checkout. */
export async function createOrReuseWorktree(
  options: CreateOrReuseWorktreeOptions,
  deps: CommandDeps = {},
): Promise<WorktreeInfo> {
  const worktreePath = resolve(options.worktreePath);
  const branch = normalizeBranch(options.branch);
  const createRef = options.ref ?? "HEAD";
  const existing = await findWorktree(
    await listWorktrees(options.repoRoot, deps),
    worktreePath,
  );

  if (existing) {
    if (existing.branch !== branch) {
      throw new WorktreeBranchMismatchError(
        worktreePath,
        branch,
        existing.branch ?? "(detached)",
      );
    }

    const worktreeSha = await getHeadSha(worktreePath, deps);
    if (options.ref !== undefined) {
      const requestedSha = await revParse(options.repoRoot, options.ref, deps);
      if (worktreeSha !== requestedSha) {
        throw new WorktreeHeadMismatchError(
          worktreePath,
          worktreeSha,
          requestedSha,
        );
      }
    }

    return {
      path: worktreePath,
      branch,
      headSha: worktreeSha,
      reused: true,
    };
  }

  if (await pathExists(worktreePath)) {
    throw new WorktreePathConflictError(worktreePath);
  }

  assertValidRef(createRef);

  const requestedSha = await revParse(options.repoRoot, createRef, deps);
  const exists = await branchExists(options.repoRoot, branch, deps);

  let worktreeAddArgs: string[];
  if (exists) {
    const branchSha = await revParse(options.repoRoot, branch, deps);
    if (branchSha !== requestedSha) {
      if (options.resetBranch) {
        worktreeAddArgs = [
          "worktree",
          "add",
          "-B",
          branch,
          worktreePath,
          createRef,
        ];
      } else {
        throw new WorktreeBranchCommitMismatchError(
          branch,
          branchSha,
          requestedSha,
        );
      }
    } else {
      worktreeAddArgs = ["worktree", "add", worktreePath, branch];
    }
  } else {
    worktreeAddArgs = [
      "worktree",
      "add",
      "-b",
      branch,
      worktreePath,
      createRef,
    ];
  }

  await runCommand(
    {
      command: "git",
      args: worktreeAddArgs,
      cwd: options.repoRoot,
    },
    deps,
  );

  return {
    path: worktreePath,
    branch,
    headSha: await getHeadSha(worktreePath, deps),
    reused: false,
  };
}
