# IA-11 — Report §8 runner defaults (H11-350 / PR #76)

## Scope

This acceptance pack records Yan’s **Dec 2026 §8** product defaults for remote runner calls: incomplete-log policy (`onIncompleteLogs`), optional `requireLogs` preflight, opt-in raw journal persistence, and `cursorCloud` refusal of localhost / stdio MCP. Implementation landed in [PR #76](https://github.com/midyan/instruct-agents/pull/76) on `midyan/instruct-agents`, merged into `development` at `4e637fc8868bb783a7f45bdff97d560a0f0b9719` (2026-12-27). Builds on **IA-4** (#67). Out of scope: changing local-only run defaults without explicit approval; live paid Cursor verification (IA-3).

**PR snapshot (2026-12-27, America/Bahia):** [#76](https://github.com/midyan/instruct-agents/pull/76) **merged** squash. User-facing defaults table: [`docs/runners.md`](../runners.md) §8. Design source: Project store [remote-agent-runners.md §8](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/docs/remote-agent-runners.md).

## Acceptance criteria

**AC-1:** Yan’s §8 decisions are documented: (a) incomplete logs → **warn** by default, **throw** opt-in; (b) raw journal on disk → **off** by default, `persistRawJournal` opt-in; (c) localhost / private MCP on `cursorCloud` → **refused** at preflight.
**Verification:** [PR #76](https://github.com/midyan/instruct-agents/pull/76) description; [`docs/runners.md`](../runners.md) §8; this pack QA-001.

**AC-2:** When `LogReport.overall !== "complete"`, default `onIncompleteLogs` is `"warn"` (run succeeds, warning emitted); `"throw"` raises `IncompleteLogsError` with outcome attached.
**Verification:** `test/runner/section8-defaults.test.ts` (`QA-002: incomplete logs warn by default`); contract **T2** in `test/runner/contract-scenarios.test.ts` and `test/runner/contract.test.ts` (`onIncompleteLogs: "throw"`).

**AC-3:** `requireLogs` is unset by default (no preflight); callers may set per channel when needed.
**Verification:** `section8-defaults.test.ts` QA-002 (no `requireLogs` on call); `src/runner/interface.ts` `RunOptions` docstrings; `docs/runners.md` §8 table.

**AC-4:** With `persistRawJournal: true` (optional `persistRawJournalDir`), redacted journal lines are written under `{dir}/{runId}/journal.jsonl`.
**Verification:** `test/runner/section8-defaults.test.ts` (`QA-004: persistRawJournal writes journal.jsonl`); `resolveRunStore()` in `src/runner/core.ts`.

**AC-5:** `cursorCloud` refuses launch when MCP URLs require localhost/private endpoints (`remoteMcpProblems` in check).
**Verification:** `test/runner/section8-defaults.test.ts` (`QA-005: cursorCloud refuses localhost MCP`).

**AC-6:** README links runner defaults; dedicated §8 tests exist.
**Verification:** `README.md` remote runners blurb → `docs/runners.md`; `test/runner/section8-defaults.test.ts` on CI.

**AC-7:** PR merged to `development`.
**Verification:** Merge commit `4e637fc` on `development` (QA-007).

## QA ledger

| ID     | Check                                                                | Type        | Result | Evidence                                                                                                                                                                                          | Run date (Bahia) | By    |
| ------ | -------------------------------------------------------------------- | ----------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----- |
| QA-001 | Yan §8 decision captured (warn, opt-in disk, refuse cloud localhost) | review      | pass   | [PR #76](https://github.com/midyan/instruct-agents/pull/76) body “Yan approved”; Project store `remote-agent-runners.md` §8; [`docs/runners.md`](../runners.md) §8                                | 2026-12-27 10:33 | agent |
| QA-002 | Incomplete logs warn by default                                      | unit        | pass   | `test/runner/section8-defaults.test.ts` — `QA-002: incomplete logs warn by default without requireLogs`                                                                                           | 2026-12-27 10:33 | agent |
| QA-003 | Incomplete logs throw opt-in keeps outcome                           | unit        | pass   | `test/runner/contract-scenarios.test.ts` — `T2: onIncompleteLogs warn default and throw keeps outcome`; `test/runner/contract.test.ts` — `T2: onIncompleteLogs throw keeps succeeded outcome`     | 2026-12-27 10:33 | agent |
| QA-004 | Journal persist opt-in                                               | integration | pass   | `test/runner/section8-defaults.test.ts` — `QA-004: persistRawJournal writes journal.jsonl under a temp dir`                                                                                       | 2026-12-27 10:33 | agent |
| QA-005 | Localhost refuse on `cursorCloud`                                    | unit        | pass   | `test/runner/section8-defaults.test.ts` — `QA-005: cursorCloud refuses localhost MCP before launch`                                                                                               | 2026-12-27 10:33 | agent |
| QA-006 | CI green on #76 PR head                                              | CI          | pass   | [workflow run 52109108208](https://github.com/midyan/instruct-agents/actions/runs/52109108208) @ `1526a646` (Typecheck, Lint, Dependency audit); PR body: **450** unit tests via `npm run verify` | 2026-12-27 10:33 | agent |
| QA-007 | Merge to `development`                                               | review      | pass   | `development` contains `4e637fc` (`H11-350: Report §8 runner defaults (#76)`)                                                                                                                     | 2026-12-27 10:33 | agent |
| QA-008 | Acceptance pack in repo                                              | review      | pass   | This file (`docs/acceptance/IA-11-section8-defaults.md`)                                                                                                                                          | 2026-12-27 13:12 | agent |

## Sign-off

- **Criteria met:** all AC pass — §8 defaults shipped in #76; ledger QA-001–QA-007 satisfied on merged code; QA-008 closes the dedicated pack gap (GAP-H11-350).
- **Open risks:**
- Default **warn** on incomplete logs may hide loss until operators read warnings; strict spend paths should set `onIncompleteLogs: "throw"` and `requireLogs` explicitly.
- **Yan sign-off:** pending human acceptance — [ ] accepted

## Cross-links

- Linear: [H11-350](https://linear.app/h11tech/issue/H11-350)
- Related: [IA-4-runner-interface.md](./IA-4-runner-interface.md) QA-4-010 (same `section8-defaults` tests)
