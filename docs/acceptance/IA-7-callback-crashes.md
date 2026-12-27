# IA-7 — Callback and missing-command crash fixes

## Scope

Closes the three host-crash paths called out as deferred in [PR #63](https://github.com/midyan/instruct-agents/pull/63): an `onLog` callback that returns a rejecting promise, an `onStderr` callback that throws, and `runCommand` when the executable does not exist (must reject the returned promise instead of crashing). The change set must sweep every other user callback and child-process edge for the same failure mode (uncaught throw, unhandled rejection, or synchronous crash on spawn) and align handling with [PR #61](https://github.com/midyan/instruct-agents/pull/61) / #63 (`AgentReportingWarning` via `process.emitWarning`, once per run where reporting must not replace the run outcome; spawn/ready paths reject with typed errors). Worker [bc-58bac5ff-7ab7-57c9-90ae-0972ce066c83](https://cursor.com/agents/bc-58bac5ff-7ab7-57c9-90ae-0972ce066c83) owns implementation; **no IA-7 PR is open yet** (only related open PR: #61). Out of scope: the twelve local-run fixes in #61 unless merging requires conflict resolution on shared reporting helpers.

Parent task: **IA-1** (instruct-agents hardening). Repository: [midyan/instruct-agents](https://github.com/midyan/instruct-agents), base branch `development` (includes merged #63 at `a10e568`).

## Acceptance criteria

- **AC-1:** Done when an `async` `onLog` whose returned promise rejects during a heartbeat (timer-driven path) does not produce an unhandled rejection or exit the host; the run keeps going and reporting failure is surfaced once as `AgentReportingWarning`, matching the sync-throw behaviour added in #63.  
  **Verification:** New regression test in `test/runtime/agent-log.test.ts` (or shared helper test); child-process or integration test if used elsewhere.

- **AC-2:** Done when a throwing `onLog` on non-timer paths (`agent_start`, `agent_end`, lifecycle emissions via `run-observability`) follows the same reporting rules as #61: if the run has not failed, behaviour is defined and tested; if the run already failed, failure becomes `AgentReportingWarning` without replacing the run error.  
  **Verification:** Tests in `test/runtime/run-observability.test.ts` and/or `agent-log.test.ts`; cross-check with #61 behaviour table when #61 merges.

- **AC-3:** Done when `onStderr` throws on a captured stderr `data` event does not crash the host; the agent run continues and the host emits at most one `AgentReportingWarning` per run for stderr callback failures.  
  **Verification:** Regression test in `test/runtime/spawn-agent.test.ts` (extends existing `onStderr` forward test).

- **AC-4:** Done when `runCommand({ command: <nonexistent> })` rejects with a catchable error (typed `CommandError` or dedicated spawn error with `cause` carrying `ENOENT`), never an uncaught `error` event on the child.  
  **Verification:** Regression test in `test/shared/command.test.ts` (or equivalent); optional real child-process harness consistent with #63.

- **AC-5:** Done when a documented sweep finds no remaining direct user-callback invocations without guard: at minimum `onEvent` (`run-observability`, `client`, `runner`), `onSessionStarted`, `onAgentStarted` (rethrow after cleanup per #61), `permissionPolicy.decide` (sync contract unchanged), and stderr/`onLog` paths above. Any gap is fixed or recorded with the same warning/reject pattern.  
  **Verification:** PR description lists touched call sites; static review row in QA ledger; tests where behaviour changed.

- **AC-6:** Done when `npm run verify` passes on the PR branch and required CI is green.  
  **Verification:** CI run URL on the IA-7 PR; local verify in QA ledger.

## QA ledger

| ID     | Check                                                                                                    | Type        | Result  | Evidence                                                                                                                   | Run date (Bahia) | By    |
| ------ | -------------------------------------------------------------------------------------------------------- | ----------- | ------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----- |
| QA-001 | Baseline: sync `onLog` throw on heartbeat warns once (regression guard for #63, in scope for IA-7 stack) | unit        | pass    | `midyan/instruct-agents` @ `a10e568` — `test/runtime/agent-log.test.ts` (`warns once and keeps running when onLog throws`) | Sat 26 Dec 2026  | agent |
| QA-002 | Rejecting `async` `onLog` during heartbeat does not crash host                                           | unit        | planned | —                                                                                                                          | —                | agent |
| QA-003 | Rejecting/async `onLog` on `agent_start` / `agent_end` / observability path                              | unit        | planned | —                                                                                                                          | —                | agent |
| QA-004 | Throwing `onStderr` on stderr `data` does not crash host                                                 | unit        | planned | —                                                                                                                          | —                | agent |
| QA-005 | `runCommand` with missing executable rejects promise                                                     | unit        | planned | —                                                                                                                          | —                | agent |
| QA-006 | Callback sweep: no unguarded throw/reject surfaces (`onEvent`, lifecycle, reporting)                     | review      | planned | PR file list + `src/runtime/**`, `src/shared/command.ts`                                                                   | —                | agent |
| QA-007 | Agent spawn `ENOENT` still rejects `ready` with `AgentSpawnError` (no regression)                        | unit        | planned | `test/runtime/spawn-agent.test.ts` existing ENOENT case @ `development`                                                    | —                | agent |
| QA-008 | `npm run verify` on IA-7 PR head                                                                         | CI          | planned | GitHub Actions run link                                                                                                    | —                | agent |
| QA-009 | Real child-process repro removed or gated (if added for IA-7)                                            | integration | planned | test file path from PR                                                                                                     | —                | agent |

## Sign-off

- **Criteria met:** partial — AC-1 partially satisfied on `development` for **sync** throws only (#63); IA-7 AC-1–AC-6 open until PR lands and QA-002–QA-008 pass.
- **Open risks:**
  - #61 still open and may add overlapping `onLog` / reporting helpers; IA-7 should rebase and re-run QA-002–QA-003 after #61 merges.
  - Timer-driven paths need explicit handling for microtask rejections, not only `try/catch` around sync throws.
  - `runCommand` may need `child.on("error")` wired like `spawnAgentProcess` `ready` rejection.
- **Yan sign-off:** pending
