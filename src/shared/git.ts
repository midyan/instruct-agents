import {
  GitSnapshotMismatchError,
  type GitDirtyPathState,
  type GitSnapshot,
  type GitSnapshotMismatchKind,
} from "./errors.js";
import { type CommandDeps } from "./command.js";
import { runGitCommand } from "./git-command.js";

export type { GitDirtyPathState, GitSnapshot };

export type ListDirtyPathsOptions = {
  paths?: readonly string[];
};

const DELETED_CONTENT_HASH =
  "0000000000000000000000000000000000000000" as const;

function isRenameOrCopyStatus(status: string): boolean {
  return (
    status[0] === "R" ||
    status[0] === "C" ||
    status[1] === "R" ||
    status[1] === "C"
  );
}

function parsePorcelainV1Z(output: string): string[] {
  const paths: string[] = [];
  let index = 0;

  while (index < output.length) {
    if (output.length - index < 3 || output[index + 2] !== " ") {
      break;
    }

    const status = output.slice(index, index + 2);
    index += 3;

    const readSegment = (): string => {
      const end = output.indexOf("\0", index);
      if (end === -1) {
        const segment = output.slice(index);
        index = output.length;
        return segment;
      }
      const segment = output.slice(index, end);
      index = end + 1;
      return segment;
    };

    const first = readSegment();
    if (isRenameOrCopyStatus(status)) {
      paths.push(first, readSegment());
    } else {
      paths.push(first);
    }
  }

  return [...new Set(paths)].sort();
}

export function filterDirtyPaths(
  dirtyPaths: readonly string[],
  paths?: readonly string[],
): string[] {
  if (!paths?.length) {
    return [...dirtyPaths];
  }

  return dirtyPaths.filter((dirtyPath) =>
    paths.some(
      (scopePath) =>
        dirtyPath === scopePath || dirtyPath.startsWith(`${scopePath}/`),
    ),
  );
}

function serializeDirtyPathStates(
  states: readonly GitDirtyPathState[],
): string {
  return [...states]
    .sort((left, right) => left.path.localeCompare(right.path))
    .map((state) => `${state.path}\t${state.contentHash}`)
    .join("\n");
}

async function hashDirtyPath(
  cwd: string,
  relativePath: string,
  deps: CommandDeps,
): Promise<string> {
  try {
    const result = await runGitCommand(
      ["hash-object", relativePath],
      cwd,
      deps,
    );
    return result.stdout.trim();
  } catch {
    return DELETED_CONTENT_HASH;
  }
}

async function listDirtyPathStates(
  cwd: string,
  options: ListDirtyPathsOptions = {},
  deps: CommandDeps = {},
): Promise<GitDirtyPathState[]> {
  const result = await runGitCommand(
    ["status", "--porcelain=v1", "-z", "-uall"],
    cwd,
    deps,
  );

  const scopedPaths = filterDirtyPaths(
    parsePorcelainV1Z(result.stdout),
    options.paths,
  );

  const states = await Promise.all(
    scopedPaths.map(async (path) => ({
      path,
      contentHash: await hashDirtyPath(cwd, path, deps),
    })),
  );

  return states.sort((left, right) => left.path.localeCompare(right.path));
}

/** Returns the current HEAD commit SHA for a repository. */
export async function getHeadSha(
  cwd: string,
  deps: CommandDeps = {},
): Promise<string> {
  const result = await runGitCommand(["rev-parse", "HEAD"], cwd, deps);
  return result.stdout.trim();
}

/** Lists dirty paths reported by git status --porcelain. */
export async function listDirtyPaths(
  cwd: string,
  options: ListDirtyPathsOptions = {},
  deps: CommandDeps = {},
): Promise<string[]> {
  const states = await listDirtyPathStates(cwd, options, deps);
  return states.map((state) => state.path);
}

/** Captures HEAD and dirty paths for later comparison. */
export async function captureGitSnapshot(
  cwd: string,
  options: ListDirtyPathsOptions = {},
  deps: CommandDeps = {},
): Promise<GitSnapshot> {
  const [headSha, dirtyPathStates] = await Promise.all([
    getHeadSha(cwd, deps),
    listDirtyPathStates(cwd, options, deps),
  ]);

  return {
    headSha,
    dirtyPaths: dirtyPathStates.map((state) => state.path),
    dirtyPathStates,
  };
}

function buildSnapshotMismatchError(
  before: GitSnapshot,
  after: GitSnapshot,
  kind: GitSnapshotMismatchKind,
): GitSnapshotMismatchError {
  if (kind === "head") {
    return new GitSnapshotMismatchError(
      `HEAD changed from ${before.headSha} to ${after.headSha}`,
      before,
      after,
      kind,
    );
  }

  return new GitSnapshotMismatchError(
    `Dirty paths changed from [${before.dirtyPaths.join(", ")}] to [${after.dirtyPaths.join(", ")}]`,
    before,
    after,
    kind,
  );
}

/** Compares two snapshots and returns a mismatch error when they differ. */
export function compareGitSnapshots(
  before: GitSnapshot,
  after: GitSnapshot,
): GitSnapshotMismatchError | null {
  if (before.headSha !== after.headSha) {
    return buildSnapshotMismatchError(before, after, "head");
  }

  if (
    serializeDirtyPathStates(before.dirtyPathStates) !==
    serializeDirtyPathStates(after.dirtyPathStates)
  ) {
    return buildSnapshotMismatchError(before, after, "dirty_paths");
  }

  return null;
}

/** Throws when HEAD or dirty paths changed between snapshots. */
export function assertGitSnapshotUnchanged(
  before: GitSnapshot,
  after: GitSnapshot,
): void {
  const mismatch = compareGitSnapshots(before, after);
  if (mismatch) {
    throw mismatch;
  }
}
