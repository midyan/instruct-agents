export {
  DEFAULT_COMMAND_MAX_OUTPUT_BYTES,
  DEFAULT_GIT_COMMAND_TIMEOUT_MS,
  runCommand,
} from "./command.js";
export type {
  CommandDeps,
  CommandResult,
  RunCommandOptions,
  SpawnCommandChild,
  SpawnCommandFn,
} from "./command.js";

export {
  CommandError,
  CommandOutputLimitError,
  CommandTimeoutError,
  GitSnapshotMismatchError,
  InvalidWorktreeRefError,
  WorktreeBranchCommitMismatchError,
  WorktreeBranchMismatchError,
  WorktreeHeadMismatchError,
  WorktreePathConflictError,
} from "./errors.js";
export type { CommandErrorResult, GitSnapshotMismatchKind } from "./errors.js";

export {
  assertGitSnapshotUnchanged,
  captureGitSnapshot,
  compareGitSnapshots,
  filterDirtyPaths,
  getHeadSha,
  listDirtyPaths,
} from "./git.js";
export type { GitSnapshot } from "./errors.js";
export type { ListDirtyPathsOptions } from "./git.js";

export { createOrReuseWorktree } from "./worktree.js";
export type { CreateOrReuseWorktreeOptions, WorktreeInfo } from "./worktree.js";

export { getPullRequestDiff, viewPullRequest } from "./github.js";
export type { PullRequestIdentity, ViewPullRequestOptions } from "./github.js";
