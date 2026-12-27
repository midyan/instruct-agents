# Git and worktree helpers

The package exports `captureGitSnapshot`, `assertGitSnapshotUnchanged`, `getHeadSha`, `listDirtyPaths`, and `createOrReuseWorktree` for hosts that need to detect repository changes around an agent run.

## Snapshot coverage

`captureGitSnapshot` records HEAD and the working-tree content of every dirty path git reports with `git status --porcelain=v1 -z -uall`, including renames (both old and new paths) and untracked files. Comparison uses a `git hash-object` fingerprint per path so a second edit to an already-dirty file is detected even when the path list is unchanged.

The check does **not** cover paths git ignores (per `.gitignore`) or changes confined to `.git/` (for example edits to `.git/config`). Hosts that need those guarantees must enforce them separately.

Optional `paths` limits detection to paths inside the given prefixes; changes outside those prefixes are not reported.

## Untrusted repositories

Every git subprocess from these helpers passes `-c core.fsmonitor=false` and `-c core.hooksPath=/dev/null` so a repository's local git config cannot spawn fsmonitor programs or hook scripts during snapshot or worktree operations.

That does **not** disable git filter drivers configured in a writable `.git/config`. An agent that can edit `.git/config` can still cause filter programs to run on checkout or status; treat repository config as untrusted unless the workspace is constrained another way.
