# IA-7 — Callback and missing-command crash fixes

## Scope

Closes the three host-crash paths called out as deferred in [PR #63](https://github.com/midyan/instruct-agents/pull/63): an `onLog` callback that returns a rejecting promise, an `onStderr` callback that throws, and `runCommand` when the executable does not exist (must reject the returned promise instead of crashing). The change set must sweep every other user callback and child-process edge for the same failure mode (uncaught throw, unhandled rejection, or synchronous crash on spawn) and align handling with [PR #61](https://github.com/midyan/instruct-agents/pull/61) / #63 (`AgentReportingWarning` via `process.emitWarning`, once per run where reporting must not replace the run outcome; spawn/ready paths reject with typed errors). PR: [#65](https://github.com/midyan/instruct-agents/pull/65), on `development` after #61 and #63 merged. Out of scope: the twelve local-run fixes in #61 unless merging requires conflict resolution on shared reporting helpers.

Parent task: **IA-1** (instruct-agents hardening). Repository: [midyan/instruct-agents](https://github.com/midyan/instruct-agents), base branch `development` (includes merged #63 at `a10e568` and #61 at `c2a5f04`).

## Acceptance criteria

- **AC-1:** Done when an `async` `onLog` whose returned promise rejects during a heartbeat (timer-driven path) does not produce an unhandled rejection or exit the host; the run keeps going and reporting failure is surfaced once as `AgentReportingWarning`, matching the sync-throw behaviour added in #63. 
 **Verification:** `test/runtime/host-faults.test.ts`: `finishes the run with one warning when onLog rejects on heartbeat`. 
 **Result:** pass

- **AC-2:** Done when a throwing `onLog` on non-timer paths (`agent_start`, `agent_end`, lifecycle emissions via `run-observability`) follows the same reporting rules as #61: if the run has not failed, behaviour is defined and tested; if the run already failed, failure becomes `AgentReportingWarning` without replacing the run error. 
 **Verification:** `test/runtime/host-faults.test.ts`: `rejects and survives: onLog throws on agent_start`, `finishes the run with one warning when onLog rejects on agent_start` and `… agent_end`, `keeps the agent's error when onLog rejects on a failed agent_end`; `test/runtime/run-outcome.test.ts` (from #61): `does not report a second outcome when onLog throws on agent_end`, `keeps the agent's error when onLog throws on a failed agent_end`. Behaviour: a sync throw before the run has failed rejects the run; an async rejection only warns. 
 **Result:** pass

- **AC-3:** Done when `onStderr` throws on a captured stderr `data` event does not crash the host; the agent run continues and the host emits at most one `AgentReportingWarning` per run for stderr callback failures. 
 **Verification:** `test/runtime/host-faults.test.ts`: `finishes the run with one warning when onStderr throws` and `… onStderr rejects`. The guard wraps the callback at the start of the run, so the test is there, not in `spawn-agent.test.ts`. 
 **Result:** pass

- **AC-4:** Done when `runCommand({ command: <nonexistent> })` rejects with a catchable error (typed `CommandError` or dedicated spawn error with `cause` carrying `ENOENT`), never an uncaught `error` event on the child. 
 **Verification:** `test/shared/command.test.ts`: `rejects with a CommandError when the command cannot start` (with and without `allowFailure`), `names the working directory, which may be what is missing`; `test/runtime/host-faults.test.ts`: `rejects and survives: command does not exist`. 
 **Result:** pass

- **AC-5:** Done when a documented sweep finds no remaining direct user-callback invocations without guard: at minimum `onEvent` (`run-observability`, `client`, `runner`), `onSessionStarted`, `onAgentStarted` (rethrow after cleanup per #61), `permissionPolicy.decide` (sync contract unchanged), and stderr/`onLog` paths above. Any gap is fixed or recorded with the same warning/reject pattern. 
 **Verification:** 49 scenarios run through the public API, one host process each, no crash; findings and unchanged behaviour are in the PR #65 description. All five `on...` callbacks are wrapped once in `src/runtime/guard-callbacks.ts`, so the call sites did not change. `decide` is unchanged: a throw or rejection ends the run with a generic error and the host survives. 
 **Result:** pass

- **AC-6:** Done when `npm run verify` passes on the PR branch and required CI is green. 
 **Verification:** [CI run 52045051745](https://github.com/midyan/instruct-agents/actions/runs/52045051745) on `52e8169`; `npm run verify` locally. 
 **Result:** pass

## QA ledger

| ID | Check | Type | Result | Evidence | Run date (Bahia) | By |
| ------ | -------------------------------------------------------------------------------------------------------- | ----------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----- |
| QA-001 | Baseline: sync `onLog` throw on heartbeat warns once (regression guard for #63, in scope for IA-7 stack) | unit | pass | `midyan/instruct-agents` @ `a10e568` — `test/runtime/agent-log.test.ts` (`warns once and keeps running when onLog throws`) | Sat 26 Dec 2026 | agent |
| QA-002 | Rejecting `async` `onLog` during heartbeat does not crash host | integration | pass | `test/runtime/host-faults.test.ts` — `… onLog rejects on heartbeat`; fails without the fix | Sat 26 Dec 2026 | agent |
| QA-003 | Rejecting `onLog` on `agent_start` / `agent_end`, and sync throw on `agent_start` | integration | pass | `test/runtime/host-faults.test.ts` — `… onLog rejects on agent_start`, `… agent_end`, `… a failed agent_end`, `onLog throws on agent_start` | Sat 26 Dec 2026 | agent |
| QA-004 | Throwing or rejecting `onStderr` does not crash host | integration | pass | `test/runtime/host-faults.test.ts` — `… onStderr throws`, `… onStderr rejects`; both fail without the fix | Sat 26 Dec 2026 | agent |
| QA-005 | `runCommand` with missing executable rejects promise | unit | pass | `test/shared/command.test.ts` — `rejects with a CommandError when the command cannot start`; fails without the fix | Sat 26 Dec 2026 | agent |
| QA-006 | Sweep: no scenario crashes the host (callbacks, children, streams, timers) | manual | pass | 49 of 49 scenarios survive on the PR #65 branch; code from #61, #62 and #63 read as well. Listed in the PR description | Sat 26 Dec 2026 | agent |
| QA-007 | Agent spawn `ENOENT` still rejects with `AgentSpawnError` (no regression) | unit | pass | `test/runtime/spawn-agent.test.ts` ENOENT case; `test/runtime/host-survival.test.ts` — `survives a missing CLI without unhandled rejections` | Sat 26 Dec 2026 | agent |
| QA-008 | All CI jobs on the IA-7 code commit `52e8169` | CI | pass | [Run 52045051745](https://github.com/midyan/instruct-agents/actions/runs/52045051745): [unit tests](https://github.com/midyan/instruct-agents/actions/runs/52045051745/job/160922728827), [typecheck](https://github.com/midyan/instruct-agents/actions/runs/52045051745/job/160922559028), [lint](https://github.com/midyan/instruct-agents/actions/runs/52045051745/job/160922559119), [format](https://github.com/midyan/instruct-agents/actions/runs/52045051745/job/160922558713), [build](https://github.com/midyan/instruct-agents/actions/runs/52045051745/job/160922728884), [dependency audit](https://github.com/midyan/instruct-agents/actions/runs/52045051745/job/160922558907) | Sat 26 Dec 2026 | agent |
| QA-009 | Host-process tests are part of the normal test run, not a leftover repro | integration | pass | `test/runtime/host-faults.test.ts` (17 tests) with `test/fixtures/fault-host.mjs`; no processes left over afterwards | Sat 26 Dec 2026 | agent |
| QA-010 | Other callbacks: rejecting `onEvent`, `onAgentStarted`, `onSessionStarted` | integration | pass | `test/runtime/host-faults.test.ts` — `… onEvent rejects`, `… on permission events`, `… onAgentStarted rejects`, `… onSessionStarted rejects` | Sat 26 Dec 2026 | agent |
| QA-011 | Failed trace writes and a closed stderr do not crash host | integration | pass | `test/runtime/host-faults.test.ts` — `… trace stream fails`, `… stderr is closed` | Sat 26 Dec 2026 | agent |
| QA-012 | No free file descriptors: agent start and `runCommand` reject | integration | pass | `test/runtime/host-faults.test.ts` — `no file descriptors for an agent`, `… for a command` | Sat 26 Dec 2026 | agent |
| QA-013 | `runCommand` with input the command does not read returns its result | integration | pass | `test/runtime/host-faults.test.ts` — `survives a command that does not read its input` | Sat 26 Dec 2026 | agent |
| QA-014 | Local `npm run verify` | integration | pass | Exit 0, 405 tests, before one last test-only case was added; that file then passed 17 of 17 | Sat 26 Dec 2026 | agent |

## Sign-off

- **Criteria met:** all AC pass. [PR #65](https://github.com/midyan/instruct-agents/pull/65) is not merged yet.
- **Open risks:**
 - An `async` `onAgentStarted` or `onSessionStarted` that rejects only warns, while a sync throw stops the run. Making it stop the run would mean waiting for the returned promise.
 - A sync throw from `onEvent` on a message is still swallowed without a warning. It does not crash the host.
- **Yan sign-off:** pending
