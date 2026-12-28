# Project QA index (IA-1 … IA-11)

Master list of acceptance packs for the **Instruct Agents** remote-runner epic. Schema: [_schema.md](./_schema.md).

**Index last updated:** 2026-12-28 01:45 (America/Bahia)

| Task            | Title                                 | Acceptance doc                                                             | PR                                                                           | Criteria met                         | QA pass | QA fail | QA planned | Doc updated (Bahia) |
| --------------- | ------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------ | ------- | ------- | ---------- | ------------------- |
| [IA-1](#ia-1)   | Remote runners research (parent epic) | [IA-1-remote-runners-research.md](./IA-1-remote-runners-research.md)       | —                                                                            | all AC pass (research)               | 11      | 0       | 0          | 2026-12-27 14:55    |
| [IA-2](#ia-2)   | Local run bug fixes                   | [IA-2-local-run-bugs.md](./IA-2-local-run-bugs.md)                         | [#61](https://github.com/midyan/instruct-agents/pull/61) merged @ `c2a5f04`  | all AC pass (BEH-3/4 indirect)       | 11      | 0       | 2          | 2026-12-26 23:33    |
| [IA-3](#ia-3)   | Cursor tool log limits                | [IA-3-cursor-log-limits.md](./IA-3-cursor-log-limits.md)                   | [#69](https://github.com/midyan/instruct-agents/pull/69) merged @ `5631f127` | partial (AC-A pass; AC-B mixed live) | 16      | 3       | 0          | 2026-12-28 01:45    |
| [IA-4](#ia-4)   | Common runner interface               | [IA-4-runner-interface.md](./IA-4-runner-interface.md)                     | [#67](https://github.com/midyan/instruct-agents/pull/67) merged @ `c57c492`  | all AC pass (automated)              | 13      | 0       | 0          | 2026-12-27 13:23    |
| [IA-5](#ia-5)   | Cursor cloud runner + webhooks        | [IA-5-cursor-cloud-runner.md](./IA-5-cursor-cloud-runner.md)               | [#80](https://github.com/midyan/instruct-agents/pull/80) merged @ `db481b81` | all AC pass (shipped); live deferred | 8       | 0       | 0          | 2026-12-27 10:18    |
| [IA-6](#ia-6)   | Host shutdown and heartbeat fixes     | [PR-63.md](./PR-63.md)                                                     | [#63](https://github.com/midyan/instruct-agents/pull/63) merged @ `a10e568`  | all AC pass                          | 26      | 0       | 0          | 2026-12-26 23:33    |
| [IA-7](#ia-7)   | Callback and missing-command crashes  | [IA-7-callback-crashes.md](./IA-7-callback-crashes.md)                     | [#65](https://github.com/midyan/instruct-agents/pull/65) merged @ `ee0d017`  | all AC pass                          | 14      | 0       | 0          | 2026-12-26 23:36    |
| [IA-8](#ia-8)   | Acceptance criteria and QA ledgers    | [project-qa-index.md](./project-qa-index.md)                               | —                                                                            | partial (ledgers drafted)            | 7       | 0       | 0          | 2026-12-27 10:15    |
| [IA-10](#ia-10) | Cursor limitation mappers (345–347)   | [IA-10-cursor-limitation-mappers.md](./IA-10-cursor-limitation-mappers.md) | [#83](https://github.com/midyan/instruct-agents/pull/83) merged @ `fbcc928`  | all AC pass (mappers + contracts)    | 13      | 0       | 0          | 2026-12-27 13:22    |
| [IA-11](#ia-11) | Report §8 runner defaults (H11-350)   | [IA-11-section8-defaults.md](./IA-11-section8-defaults.md)                 | [#76](https://github.com/midyan/instruct-agents/pull/76) merged @ `4e637fc`  | all AC pass (#76 + pack)             | 8       | 0       | 0          | 2026-12-27 13:12    |

**Roll-up (child ledgers IA-1–IA-7, IA-10, IA-11 + PR-63):** 127 pass · 3 fail · 3 planned · 5 skip (not shown per column).

## Merged PRs (index hygiene)

| PR                                                       | Title / pack                                  | Merge commit |
| -------------------------------------------------------- | --------------------------------------------- | ------------ |
| [#65](https://github.com/midyan/instruct-agents/pull/65) | IA-7 callback / command host faults           | `ee0d017`    |
| [#67](https://github.com/midyan/instruct-agents/pull/67) | IA-4 common runner interface Phase 1          | `c57c492`    |
| [#69](https://github.com/midyan/instruct-agents/pull/69) | IA-3 live §7 gates + verdict docs             | `5631f127`   |
| [#80](https://github.com/midyan/instruct-agents/pull/80) | IA-5 Cursor cloud runner Phase 2              | `db481b81`   |
| [#83](https://github.com/midyan/instruct-agents/pull/83) | IA-10 cursor limitation mappers (H11-345–347) | `fbcc928`    |

## Security audit PR packs (W13–W19)

Merged implementation PRs from the H11 security swarm. Schema: [_schema.md](./_schema.md).

| PR  | Title (short)                       | Acceptance doc                                                                   | Merge @   | Criteria met                | QA pass | QA fail | QA skip | Doc updated (Bahia) |
| --- | ----------------------------------- | -------------------------------------------------------------------------------- | --------- | --------------------------- | ------- | ------- | ------- | ------------------- |
| 68  | Cursor project config / policy      | [PR-68.md](./PR-68.md)                                                           | `79219ce` | all AC pass (1 manual skip) | 9       | 0       | 1       | 2026-12-27 13:18    |
| 70  | Permission policy deny-by-default   | [PR-70.md](./PR-70.md)                                                           | `0b40d92` | all AC pass                 | 9       | 0       | 1       | 2026-12-27 13:18    |
| 73  | JSON parse + trace defaults         | [PR-73.md](./PR-73.md)                                                           | `6ddabc9` | all AC pass                 | 12      | 0       | 1       | 2026-12-27 13:18    |
| 74  | Process cleanup / orphans           | [PR-74.md](./PR-74.md) · [H11-230-231-272](./H11-230-231-272-process-cleanup.md) | `28ca889` | all AC pass                 | 14      | 0       | 1       | 2026-12-27 13:18    |
| 75  | runCommand + git output bounds      | [PR-75.md](./PR-75.md)                                                           | `a39203f` | all AC pass                 | 11      | 0       | 1       | 2026-12-27 13:18    |
| 77  | Transcript / JEV / optional peers   | [PR-77.md](./PR-77.md)                                                           | `17dd2ab` | all AC pass                 | 12      | 0       | 1       | 2026-12-27 13:18    |
| 78  | Adapter env allowlist               | [PR-78.md](./PR-78.md)                                                           | `b5a56cb` | all AC pass (CI lint note)  | 6       | 1       | 2       | 2026-12-27 13:18    |
| 79  | Publish pipeline OIDC / fork guards | [PR-79.md](./PR-79.md)                                                           | `f5c471b` | all AC pass                 | 13      | 0       | 1       | 2026-12-27 13:18    |
| 82  | Worktree branch / HEAD safety       | [PR-82.md](./PR-82.md)                                                           | `491c294` | all AC pass                 | 8       | 0       | 1       | 2026-12-27 13:18    |
| 84  | Git snapshot + subprocess hardening | [PR-84.md](./PR-84.md)                                                           | `5a41b36` | all AC pass (CI fmt note)   | 8       | 2       | 1       | 2026-12-27 13:18    |

**Roll-up (security PR packs #68–#84 above):** 102 pass · 3 fail · 11 skip.

## H11-215 release & untrusted cwd (gap closure)

| PR  | Title (short)                         | Acceptance doc                  | Merge @   | Criteria met                | QA pass | QA fail | QA skip | Doc updated (Bahia) |
| --- | ------------------------------------- | ------------------------------- | --------- | --------------------------- | ------- | ------- | ------- | ------------------- |
| 62  | Untrusted cwd config (Codex / Claude) | [PR-62.md](./PR-62.md)          | `e15e65b` | all AC pass (1 manual skip) | 11      | 0       | 2       | 2026-12-27 15:00    |
| 66  | Release 0.3.0 → `main`                | [PR-66.md](./PR-66.md) (rollup) | `79bb5f4` | all AC pass (publish skip)  | 11      | 0       | 1       | 2026-12-27 15:00    |

**Roll-up (#62 + #66 above):** 22 pass · 0 fail · 3 skip.

## Quick links

- Main research deliverable: `docs/remote-agent-runners.md` (Project store; not vendored in this repo). Live §7 verdict: [IA-3-section7-verdict.md](./IA-3-section7-verdict.md).
- Merged shutdown PR acceptance: [PR-63.md](./PR-63.md)

## Notes

- **IA-6** uses [PR-63.md](./PR-63.md) as the primary acceptance pack (task IA-6).
- **IA-8** QA pass count = seven per-ticket/PR ledger files present; this index is the IA-8 deliverable.
- **IA-10** closes H11-345–347 mapper gaps from IA-3 live FAIL rows; code in #83, acceptance pack in [#91](https://github.com/midyan/instruct-agents/pull/91).
- **Security PR packs** (#68, #70, #73–#75, #77–#79, #82, #84): batch added 2026-12-27; #74 also cross-links [H11-230-231-272-process-cleanup.md](./H11-230-231-272-process-cleanup.md).
- **PR-62 / PR-66** (GAP-PR62, GAP-PR66): added 2026-12-27 Phase 2; #66 rollup delegates feature AC to child packs (#62, IA-2, PR-63).
- Human **Yan sign-off** remains pending on every pack until accepted in each doc.
