# IA-2 — Phase 0 local-run bug fixes (PR #61)

## Scope

This acceptance pack covers [PR #61](https://github.com/midyan/instruct-agents/pull/61) on `midyan/instruct-agents`: twelve fixes to local agent runs (process cleanup, run outcome reporting, permission handling, transcript/usage, cancellation, connection errors, and serialized error redaction). Scope matches [Phase 0 in remote-agent-runners.md](../remote-agent-runners.md#phase-0-fix-what-is-broken-today): bug fixes only, no new public API or options. Out of scope for this PR (called out in the PR body): shutdown sending `SIGKILL` to process group 0 after a failed spawn, and a throwing `onLog` during heartbeat.

**PR snapshot (2026-12-26, Bahia):** [#61](https://github.com/midyan/instruct-agents/pull/61) **merged** into `development` at 23:30. Final PR head `b60e081c2d988480100150094ba21996ce2a97b5` (includes merge of `development` through [#62](https://github.com/midyan/instruct-agents/pull/62) / [#63](https://github.com/midyan/instruct-agents/pull/63)). `development` tip after merge: `c2a5f0406d39c695508e97c2cada59670b3b869c`.

**Test agents:** All automated run tests use **stand-in ACP fixture processes** (Node scripts under `test/fixtures/`), not the real Cursor, Claude, or Codex CLIs.

## Acceptance criteria

### Phase 0 exit test ([remote-agent-runners.md §7](../remote-agent-runners.md#phase-0-fix-what-is-broken-today))

**AC-P0-1:** Done when no agent child process is left running after an abort (including an already-aborted signal) or after a throwing `onAgentStarted` / `onSessionStarted` callback.
**Verification:** `test/runtime/process-leaks.test.ts` — `does not start an agent when the signal is already aborted`; `stops the agent when the signal aborts while it is starting`; `stops the agent when onAgentStarted throws`; `stops the agent when onSessionStarted throws`; plus `test/runtime/turn-cancellation.test.ts` process-exit assertions.

**AC-P0-2:** Done when transcript or metadata write failures (stand-in for “disk full” / missing path) cannot crash the host via an unhandled rejection.
**Verification:** `test/runtime/transcript-failures.test.ts` — `contains failed session update writes and warns once`; `keeps the host alive when the transcript directory disappears mid-run`; `test/runtime/run-outcome.test.ts` — transcript failure cases with `trackUnhandledRejections` / mocked `process.emitWarning`.

**AC-P0-3:** Done when each run reports exactly one terminal outcome and the first run error is preserved over later reporting failures.
**Verification:** `test/runtime/run-outcome.test.ts` — `reports one failure when the transcript of a successful agent cannot be written`; `keeps the agent's error when recording it in the transcript fails`; `does not report a second outcome when onLog throws on agent_end`; `keeps the agent's error when onLog throws on a failed agent_end`; `writes one end record when run metadata cannot be updated`.

**AC-P0-4:** Done when a permission request with no `kind` still honors a `byKind: { …: "deny" }` rule (and `decide` still wins when set).
**Verification:** `test/runtime/permission-policy.test.ts` — `obeys a deny rule when kind is undefined/null`; `leaves the decision to decide when it is set`; `test/runtime/package-events-mcp.test.ts` — `applies byKind when the request has no kind and the tool call announced $announced`.

### Per-bug fixes (PR table #1–12)

**AC-1:** Done when a failed transcript write during session updates emits at most one process warning per run and does not surface as an unhandled rejection.
**Verification:** `test/runtime/transcript-failures.test.ts` — `contains failed session update writes and warns once`.

**AC-2:** Done when `runStructuredAgent` / `runAgentProcessWithTimeout` rejects with `AgentAbortedError` if the abort signal is already set, without spawning or invoking the run callback.
**Verification:** `test/runtime/process-leaks.test.ts` — `does not start an agent when the signal is already aborted`; `kills the process and skips the run when the signal is already aborted`.

**AC-3:** Done when a throwing `onAgentStarted` stops the spawned agent and rethrows the callback error.
**Verification:** `test/runtime/process-leaks.test.ts` — `stops the agent when onAgentStarted throws`.

**AC-4:** Done when at most one `agent_end` outcome is reported per run and the first error wins over later logging/transcript failures.
**Verification:** `test/runtime/run-outcome.test.ts` (see AC-P0-3).

**AC-5:** Done when permission auto-response does not select the first option if `"allow_once"` is absent; the ACP response is `cancelled`.
**Verification:** `test/runtime/client.test.ts` — `returns null when only allow_always is offered` (and sibling cases for `reject_once` / `reject_always`); `cancels when no permission options exist`; `test/runtime/permission-policy.test.ts` — `cancels instead of answering an approval with allow_always`.

**AC-6:** Done when permission outcome `allowed` is reported only when the selected option is allow-once; reject-only option sets do not produce `allowed`.
**Verification:** `test/runtime/permission-policy.test.ts` — `reports allowed only with the allow-once option`; `cancels instead of answering an approval with $kind` for non-allow-once kinds.

**AC-7:** Done when a tool call missing `kind` on the request still applies `byKind` deny rules using the announced kind from the tool-call update when available.
**Verification:** `test/runtime/permission-policy.test.ts` — `resolvePermissionDecisionSync without a tool kind`; `test/runtime/package-events-mcp.test.ts` — `applies byKind when the request has no kind…`.

**AC-8:** Done when usage from each prompt response is written to the transcript as `{ "type": "usage", "attemptIndex", "usage" }` in full transcript mode.
**Verification:** `test/runtime/turn-response.test.ts` — `records the usage of every turn in the transcript`.

**AC-9:** Done when `readText` failure fails the run with that error instead of returning an empty string.
**Verification:** `test/runtime/turn-response.test.ts` — `fails the run when the agent's text cannot be read`.

**AC-10:** Done when abort or turn timeout sends `session/cancel` before `SIGKILL`, with at most about one second before the run promise settles.
**Verification:** `test/runtime/turn-cancellation.test.ts` — `sends session/cancel before stopping an aborted agent`; `sends session/cancel when the turn times out`; `kills an agent that ignores session/cancel`.

**AC-11:** Done when an unexpected ACP connection close during a run rejects with `AgentConnectionError` (same message family, `cause` set), not a generic `Error`.
**Verification:** `test/runtime/connection-errors.test.ts` — `rejects with AgentConnectionError when $fixture closes the connection`; `test/runtime/errors.test.ts` — `AgentConnectionError` name stable.

**AC-12:** Done when `StructuredOutputError.toJSON()` and common serialization paths redact `prompt` / `rawText` to length-only placeholders while `error.attempts` retains full text in memory.
**Verification:** `test/runtime/errors.test.ts` — `serializes to JSON without prompts or raw output`; `keeps prompts and raw output out of $name`.

### Documented behaviour changes (intentional deltas)

**AC-BEH-1:** Done when abort-before-start rejects with `AgentAbortedError` without calling `onAgentStarted`.
**Verification:** `test/runtime/process-leaks.test.ts` — `does not start an agent when the signal is already aborted` (`started` pid list empty).

**AC-BEH-2:** Done when, during cancel, pending permission requests are answered `cancelled` without calling `decide`, and late permission prompts after cancel do not invoke `decide`.
**Verification:** `test/runtime/turn-cancellation.test.ts` — `answers a pending permission request with cancelled`; `does not approve a tool when decide aborts the run and allows it`; `does not consult decide for requests made after the cancel`.

**AC-BEH-3:** Done when, on success, transcript `finish` completes before `agent_end` is emitted via `onLog`.
**Verification:** Code order in `src/runtime/run-observability.ts` (`notifySuccess`); **no automated test asserts log vs transcript ordering on the success path** (see open items).

**AC-BEH-4:** Done when, after the run has already failed, failures in `onLog` on `agent_end` or in final transcript writes become a single `process.emitWarning` with `type: "AgentReportingWarning"` and do not replace the run’s error.
**Verification:** `test/runtime/run-outcome.test.ts` — first-error preservation cases; **tests mock `emitWarning` but do not assert warning `type: "AgentReportingWarning"`** (see open items).

**AC-BEH-5:** Done when lifecycle / no-usage runs omit usage lines in the transcript.
**Verification:** `test/runtime/turn-response.test.ts` — `writes no usage line when the agent reports none or in lifecycle mode`.

**AC-BEH-6:** Done when `permission_request` events can include a `kind` inferred when the request omitted it.
**Verification:** `test/runtime/package-events-mcp.test.ts` — `applies byKind when the request has no kind…` (`kinds` on `permission_request`).

**AC-BEH-7:** Done when `StructuredOutputError.attempts` is non-enumerable so spread / `console` style dumps omit attempt bodies.
**Verification:** `test/runtime/errors.test.ts` — `keeps prompts and raw output out of copied properties`.

**AC-BEH-8:** Regression suite still passes on the merged `development` stack; this PR adds ~40 tests (fixture + adapter coverage with #62).
**Verification:** CI job **Unit tests** on final PR head `b60e081` → **383 passed** ([workflow run 52044461586](https://github.com/midyan/instruct-agents/actions/runs/52044461586), 2026-12-26 23:29 Bahia).

## QA ledger

| ID     | Check                                              | Type        | Result | Evidence                                                                                                                                                                                                                             | Run date (Bahia) | By    |
| ------ | -------------------------------------------------- | ----------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- | ----- |
| QA-001 | GitHub Actions — Typecheck                         | CI          | pass   | [workflow run 52040538600](https://github.com/midyan/instruct-agents/actions/runs/52040538600), job Typecheck @ `98cc7a9`                                                                                                            | 2026-12-26 22:51 | agent |
| QA-002 | GitHub Actions — Lint                              | CI          | pass   | same run, job Lint                                                                                                                                                                                                                   | 2026-12-26 22:51 | agent |
| QA-003 | GitHub Actions — Format                            | CI          | pass   | same run, job Format                                                                                                                                                                                                                 | 2026-12-26 22:52 | agent |
| QA-004 | GitHub Actions — Dependency audit                  | CI          | pass   | same run, job Dependency audit                                                                                                                                                                                                       | 2026-12-26 22:52 | agent |
| QA-005 | GitHub Actions — Build                             | CI          | pass   | same run, job Build                                                                                                                                                                                                                  | 2026-12-26 22:52 | agent |
| QA-006 | GitHub Actions — Unit tests (pre-merge PR head)    | CI          | pass   | [run 52040538600](https://github.com/midyan/instruct-agents/actions/runs/52040538600) @ `98cc7a9` (321 tests)                                                                                                                        | 2026-12-26 22:52 | agent |
| QA-007 | Dependabot — `.github/dependabot.yml`              | CI          | pass   | check run `.github/dependabot.yml` @ `98cc7a9`                                                                                                                                                                                       | 2026-12-26 22:51 | agent |
| QA-008 | Local `npm run test` (isolated PR head)            | integration | pass   | `agent/repos/instruct-agents` @ `98cc7a9`, Vitest **321 passed**; stand-in fixtures only                                                                                                                                             | 2026-12-26 23:27 | agent |
| QA-009 | Test count (IA-2 contribution)                     | review      | pass   | PR body: **+40** tests from this PR; merged stack **383** in QA-010                                                                                                                                                                  | 2026-12-26 23:29 | agent |
| QA-010 | Post-merge-resolution CI (PR head → `development`) | CI          | pass   | [run 52044461586](https://github.com/midyan/instruct-agents/actions/runs/52044461586) @ `b60e081` — Typecheck, Lint, Format, Dependency audit, Build, Unit tests (**383 passed**); checkout tested merge preview into base `a10e568` | 2026-12-26 23:29 | agent |
| QA-014 | `development` push CI @ merge commit `c2a5f04`     | CI          | skip   | `.github/workflows/ci.yml` runs on `push` to `main` only; no workflow run or check suite for `c2a5f04` (combined stack covered by QA-010 on `b60e081`)                                                                               | 2026-12-26 23:33 | agent |
| QA-011 | Real Cursor / Claude / Codex CLI runs              | manual      | skip   | Explicitly out of scope per PR body; fixtures only                                                                                                                                                                                   | —                | n/a   |
| QA-012 | Phase 0 doc exit test wording                      | review      | pass   | Matched to AC-P0-1…P0-4 above                                                                                                                                                                                                        | 2026-12-26 23:26 | agent |
| QA-013 | Acceptance close (GAP-IA2-SIGN)                    | review      | pass   | All AC mapped with verification in §Acceptance criteria and §AC evidence roll-up; ledger QA-001–010 pass, QA-014 skip (QA-011 skip OOS); post-merge CI green (QA-010). Optional Yan human checkbox below.                            | 2026-12-27       | agent |

## AC evidence roll-up (GAP-IA2-SIGN)

Every acceptance criterion for IA-2 / PR #61 is **pass** on merged `development` (merge @ `c2a5f04`; PR head `b60e081`). Non-blocking gaps for AC-BEH-3 and AC-BEH-4 are noted in §Sign-off.

| AC       | Result | Primary evidence                                                                                                  |
| -------- | ------ | ----------------------------------------------------------------------------------------------------------------- |
| AC-P0-1  | pass   | `test/runtime/process-leaks.test.ts`, `test/runtime/turn-cancellation.test.ts` (see §Acceptance criteria)         |
| AC-P0-2  | pass   | `test/runtime/transcript-failures.test.ts`, `test/runtime/run-outcome.test.ts`                                    |
| AC-P0-3  | pass   | `test/runtime/run-outcome.test.ts`                                                                                |
| AC-P0-4  | pass   | `test/runtime/permission-policy.test.ts`, `test/runtime/package-events-mcp.test.ts`                               |
| AC-1     | pass   | `test/runtime/transcript-failures.test.ts` — warns once                                                           |
| AC-2     | pass   | `test/runtime/process-leaks.test.ts` — abort before start                                                         |
| AC-3     | pass   | `test/runtime/process-leaks.test.ts` — `onAgentStarted` throws                                                    |
| AC-4     | pass   | `test/runtime/run-outcome.test.ts` (same as AC-P0-3)                                                              |
| AC-5     | pass   | `test/runtime/client.test.ts`, `test/runtime/permission-policy.test.ts`                                           |
| AC-6     | pass   | `test/runtime/permission-policy.test.ts` — allow-once only                                                        |
| AC-7     | pass   | `test/runtime/permission-policy.test.ts`, `test/runtime/package-events-mcp.test.ts`                               |
| AC-8     | pass   | `test/runtime/turn-response.test.ts` — usage lines                                                                |
| AC-9     | pass   | `test/runtime/turn-response.test.ts` — readText failure                                                           |
| AC-10    | pass   | `test/runtime/turn-cancellation.test.ts` — `session/cancel` before SIGKILL                                        |
| AC-11    | pass   | `test/runtime/connection-errors.test.ts`, `test/runtime/errors.test.ts`                                           |
| AC-12    | pass   | `test/runtime/errors.test.ts` — JSON redaction                                                                    |
| AC-BEH-1 | pass   | `test/runtime/process-leaks.test.ts`                                                                              |
| AC-BEH-2 | pass   | `test/runtime/turn-cancellation.test.ts`                                                                          |
| AC-BEH-3 | pass   | `src/runtime/run-observability.ts` (`notifySuccess` order); indirect only (see open items)                        |
| AC-BEH-4 | pass   | `test/runtime/run-outcome.test.ts`; warning `type` not asserted (see open items)                                  |
| AC-BEH-5 | pass   | `test/runtime/turn-response.test.ts`                                                                              |
| AC-BEH-6 | pass   | `test/runtime/package-events-mcp.test.ts`                                                                         |
| AC-BEH-7 | pass   | `test/runtime/errors.test.ts`                                                                                     |
| AC-BEH-8 | pass   | QA-010 — **383** unit tests @ `b60e081`; local regression `development` @ `f5c471b` — **546** passed (2026-12-27) |

## Sign-off

- **Criteria met:** all AC pass — twelve bugs, Phase 0 exit, and behaviour ACs are satisfied on merged code; AC-BEH-3 and AC-BEH-4 use code order plus indirect tests (gaps noted below, not blocking). Post-merge-resolution CI green on `b60e081` (QA-010). **GAP-IA2-SIGN** closed via documented AC evidence (QA-013).
- **Open risks:**
  - No automated run against the real Cursor CLI or live models (QA-011); Codex/Claude adapter abort checks are manual per PR body.
  - Pre-#63 items in the original PR scope (shutdown `SIGKILL` host PGID, throwing `onLog` on heartbeat) were superseded on `development` by [#63](https://github.com/midyan/instruct-agents/pull/63) for shutdown; heartbeat `onLog` remains code-review only elsewhere.
- **Documented acceptance:** criteria and evidence complete in this pack (QA-013).
- **Yan sign-off (optional):** human acceptance — [ ] accepted

### AC without dedicated automated assertions (non-blocking)

| AC           | Gap                                                                                                                  |
| ------------ | -------------------------------------------------------------------------------------------------------------------- |
| **AC-BEH-3** | Success-path ordering of transcript write vs `agent_end` is enforced in code only; no test fails if order regresses. |
| **AC-BEH-4** | `AgentReportingWarning` warning **type** is not asserted in tests (only behaviour that the original error is kept).  |
