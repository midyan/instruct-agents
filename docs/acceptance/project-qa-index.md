# Project QA index (IA-1 … IA-8)

Master list of acceptance packs for the **Instruct Agents** remote-runner epic. Schema: [_schema.md](./_schema.md).

**Index last updated:** 2026-12-27 13:12 (America/Bahia)

| Task            | Title                                 | Acceptance doc                                                       | PR                                                                           | Criteria met                         | QA pass | QA fail | QA planned | Doc updated (Bahia) |
| --------------- | ------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------ | ------- | ------- | ---------- | ------------------- |
| [IA-1](#ia-1)   | Remote runners research (parent epic) | [IA-1-remote-runners-research.md](./IA-1-remote-runners-research.md) | —                                                                            | all AC pass (research)               | 11      | 0       | 1          | 2026-12-26 23:27    |
| [IA-2](#ia-2)   | Local run bug fixes                   | [IA-2-local-run-bugs.md](./IA-2-local-run-bugs.md)                   | [#61](https://github.com/midyan/instruct-agents/pull/61) merged @ `c2a5f04`  | all AC pass (BEH-3/4 indirect)       | 11      | 0       | 1          | 2026-12-26 23:33    |
| [IA-3](#ia-3)   | Cursor tool log limits                | [IA-3-cursor-log-limits.md](./IA-3-cursor-log-limits.md)             | [#69](https://github.com/midyan/instruct-agents/pull/69) merged @ `5631f127` | partial (AC-A pass; AC-B mixed live) | 16      | 3       | 2          | 2026-12-27 09:35    |
| [IA-4](#ia-4)   | Common runner interface               | [IA-4-runner-interface.md](./IA-4-runner-interface.md)               | —                                                                            | partial (design ref only)            | 2       | 0       | 11         | 2026-12-26 23:27    |
| [IA-5](#ia-5)   | Cursor cloud runner + webhooks        | [IA-5-cursor-cloud-runner.md](./IA-5-cursor-cloud-runner.md)         | —                                                                            | partial (fake adapter ref only)      | 2       | 0       | 12         | 2026-12-26 23:27    |
| [IA-6](#ia-6)   | Host shutdown and heartbeat fixes     | [PR-63.md](./PR-63.md)                                               | [#63](https://github.com/midyan/instruct-agents/pull/63) merged @ `a10e568`  | all AC pass                          | 26      | 0       | 0          | 2026-12-26 23:33    |
| [IA-7](#ia-7)   | Callback and missing-command crashes  | [IA-7-callback-crashes.md](./IA-7-callback-crashes.md)               | [#65](https://github.com/midyan/instruct-agents/pull/65) open, CI green      | all AC pass                          | 14      | 0       | 0          | 2026-12-26 23:36    |
| [IA-8](#ia-8)   | Acceptance criteria and QA ledgers    | [project-qa-index.md](./project-qa-index.md)                         | —                                                                            | partial (ledgers drafted)            | 7       | 0       | 0          | 2026-12-26 23:29    |
| [IA-11](#ia-11) | Report §8 runner defaults (H11-350)   | [IA-11-section8-defaults.md](./IA-11-section8-defaults.md)           | [#76](https://github.com/midyan/instruct-agents/pull/76) merged @ `4e637fc`  | all AC pass (#76 + pack)             | 8       | 0       | 0          | 2026-12-27 13:12    |

**Roll-up (child ledgers IA-1–IA-7, IA-11 + PR-63):** 89 pass · 3 fail · 27 planned · 6 skip (not shown per column).

## Quick links

- Main research deliverable: `docs/remote-agent-runners.md` (Project store; not vendored in this repo). Live §7 verdict: [IA-3-section7-verdict.md](./IA-3-section7-verdict.md).
- Merged shutdown PR acceptance: [PR-63.md](./PR-63.md)

## Notes

- **IA-6** uses [PR-63.md](./PR-63.md) as the primary acceptance pack (task IA-6).
- **IA-8** QA pass count = seven per-ticket/PR ledger files present; this index is the IA-8 deliverable.
- Human **Yan sign-off** remains pending on every pack until accepted in each doc.
