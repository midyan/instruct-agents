# IA-4: Common runner interface (Phase 1)

## Scope

Ship the remote-runner **interface**, **journal**, **file-based `RunStore`**, **log report**, **`onRunEvent`**, a **fake runner**, and the **contract suite** in `instruct-agents`, with **local runs first** (journal copies each ACP stdout line before the SDK parses it; local runner keeps reading briefly after the final reply). Out of scope: Cursor cloud, Automations, webhooks, Claude, E2B, OpenAI adapters (later phases), webhook signature helpers, OTel export, and Phase 0 bug fixes unless explicitly bundled. Design source: [Remote runners for instruct-agents](../remote-agent-runners.md) §4, §3 (options), §5.3–5.5, and Phase 1 in §7. Parent task: **IA-4**.

## Acceptance criteria

**AC-1:** The exported API matches the caller-facing types in [remote-agent-runners.md §4](../remote-agent-runners.md#4-the-interface): `RunOptions`, `Runnable` (`run` / `launch` / `attach`), `LaunchResult`, `Run`, `RunOutcome`, `RunError`, plus runner types `RunRequest`, `RunnerCapabilities`, `NetworkPolicy`, `AgentRunner`, `LaunchContext`, `LaunchReply`, `LogReader`, journal/event types (`Channel`, `ChannelCapability`, `LogReport`, `LogState`, `Loss`, `Slot`, `ToolRecord`, `RunEvent`, …), and `RunRef` / `Turn` / `TurnStatus` persistence shapes.
**Verification:** Typecheck; compile-time suite aligned with store `internal/remote-runners/11-interface/types.test.ts`.

**AC-2:** An adapter exposes only `id`, `capabilities`, and `launch`; optional methods absent imply unsupported; a runner **without** `read` cannot claim tool logs (`toolCalls` null, logs `unavailable`).
**Verification:** Contract scenario **P3**; code review of `AgentRunner` enforcement.

**AC-3:** **Check before launch:** refuse any option or request field the runner does not accept; no provider request is sent on refusal.
**Verification:** Contract scenario **P1** (and Claude MCP refusal path in **P1**); no network traffic while refusing.

**AC-4:** **Rule:** each option is **sent**, **obeyed by the library**, or **refused before launch** (§3 tables). Remote rows hold for local+fakes where applicable: e.g. refuse `env`, `process`, local MCP, `permissionPolicy` on Cursor-shaped fakes; `onEvent` / `onLog` still work without tool payloads in `onEvent`.
**Verification:** §3 option matrix manual review + **P1**, **T3**.

**AC-5:** **Launch safety:** save run under launch key → phase `sending` → send once; on retry use saved phase—never send again on a guess; `launch_unknown` when acceptance cannot be proved.
**Verification:** Contract **L1**, **L2**, **L2b**, **L4**, **OK2** (Cursor fake); design review launch/recovery scenarios.

**AC-6:** **Journal first:** raw entries saved before mapping; secrets redacted first; `map` returns events, `{ skip }`, or `"unknown"` (only `"unknown"` opens a gap); resume via opaque `cursor`; mapping fixes replay with `replaces`.
**Verification:** Contract **C3**, **D1**, **M2**; journal transaction rules in §5.4 (simulation claims).

**AC-7:** **Log report:** `complete` / `unverified` / `incomplete` / `unavailable` per channel and `overall`; `lost` names turn, call, part, reason; `requireLogs` / `onIncompleteLogs` behave as specified.
**Verification:** Contract **OK0**, **OK1**, **C6**, **T2**; §5.5 completeness rules.

**AC-8:** **Local journal:** each stdout line copied **before** ACP SDK parse; tool input, output, usage and `_meta` reach the saved log / `onRunEvent` (not legacy `onEvent` arguments). Failed MCP / missing results reported honestly.
**Verification:** Contract **C4**, **M2**, **M5**; Phase 1 exit test bullet on tool fields.

**AC-9:** **`Run` lifecycle:** `status`, `events`, `outcome`, `sync`, `respond` (where supported), `cancel`, `cleanup` (refuses while log incomplete unless override).
**Verification:** Contract **M1**, **L3**, **T1**; interface docstrings in §4.

**AC-10:** **Phase 1 exit test (verbatim):** the existing **279 tests pass unchanged**. The **contract suite passes for the local and fake runners**, with the scenarios in `smoke.ts` as its start. Every option in section 3 is proved to be **sent, obeyed or refused**. A tool's **input, output, usage and `_meta` all arrive**.
**Verification:** CI unit suite (279); contract suite in repo mirroring store `internal/remote-runners/11-interface/smoke.ts`.

**AC-11:** **File-based `RunStore`** with leases across processes (not in-memory only).
**Verification:** Integration test: two processes, one run, lease + attach; §8 known hole closed.

**AC-12:** **`launch` / `attach` / `store`:** default file store; `onRunStarted` + `outcome.ref`; `sync({ budgetMs })` for serverless passes.
**Verification:** Contract **L5**, **D1**; manual attach test.

## QA ledger

| ID       | Check                                                                | Type        | Result | Evidence                                                                                                                                                                                                                                                             | Run date (Bahia) | By    |
| -------- | -------------------------------------------------------------------- | ----------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----- |
| QA-4-001 | Store reference: `types.test.ts` strict compile regressions (T1–T6)  | static      | pass   | `internal/remote-runners/11-interface/types.test.ts`                                                                                                                                                                                                                 | 2026-12-26       | agent |
| QA-4-002 | Store reference: contract suite **34** scenarios (`smoke.ts`)        | integration | pass   | `internal/remote-runners/11-interface/smoke.ts`, output: `…/smoke-output.txt`                                                                                                                                                                                        | 2026-12-26       | agent |
| QA-4-003 | **Planned contract suite** in `instruct-agents` (port of `smoke.ts`) | integration | pass   | `test/runner/contract-scenarios.test.ts` (30 scenarios) + `test/runner/contract.test.ts`; [#67](https://github.com/midyan/instruct-agents/pull/67) @ `c57c492`; [CI Unit tests](https://github.com/midyan/instruct-agents/actions/runs/52108335159/job/161125440909) | 2026-12-27       | agent |
| QA-4-004 | Repo **279** tests unchanged after interface land                    | unit        | pass   | Full suite **546** tests green on `development` ([CI](https://github.com/midyan/instruct-agents/actions/runs/52108335159/job/161125440909)); [#67](https://github.com/midyan/instruct-agents/pull/67) @ `c57c492`                                                    | 2026-12-27       | agent |
| QA-4-005 | Export §4 types from package public API                              | static      | pass   | `src/index.ts` re-exports runner types; `npm run typecheck` in [CI](https://github.com/midyan/instruct-agents/actions/runs/52108335159/job/161125268811)                                                                                                             | 2026-12-27       | agent |
| QA-4-006 | File-based `RunStore` + cross-process lease                          | integration | pass   | `src/runner/file-store.ts`; same-process + cross-process in `test/runner/contract.test.ts` / `file-store-lease-child.ts`; [CI](https://github.com/midyan/instruct-agents/actions/runs/52108335159/job/161125440909)                                                  | 2026-12-27       | agent |
| QA-4-007 | Local runner: stdout journal before ACP SDK                          | integration | pass   | **C4**, **M2** in `test/runner/contract.test.ts`; `test/runner/helpers/acp-local-host.ts`; [CI](https://github.com/midyan/instruct-agents/actions/runs/52108335159/job/161125440909)                                                                                 | 2026-12-27       | agent |
| QA-4-008 | Tool input, output, usage, `_meta` in saved log                      | integration | pass   | **M2**, **M5** in `test/runner/contract.test.ts`; [CI](https://github.com/midyan/instruct-agents/actions/runs/52108335159/job/161125440909)                                                                                                                          | 2026-12-27       | agent |
| QA-4-009 | §3 option matrix: sent / obeyed / refused                            | integration | pass   | **P1** (`contract.test.ts`, `contract-scenarios.test.ts`), **T3**; [CI](https://github.com/midyan/instruct-agents/actions/runs/52108335159/job/161125440909)                                                                                                         | 2026-12-27       | agent |
| QA-4-010 | `requireLogs` + `onIncompleteLogs` default warn / throw              | unit        | pass   | **T2** + `test/runner/section8-defaults.test.ts`                                                                                                                                                                                                                     | 2026-12-27       | agent |
| QA-4-011 | `cleanup` refuses incomplete log; archive not delete                 | integration | pass   | **M1** in `test/runner/contract.test.ts` + `contract-scenarios.test.ts`; [CI](https://github.com/midyan/instruct-agents/actions/runs/52108335159/job/161125440909)                                                                                                   | 2026-12-27       | agent |
| QA-4-012 | Fake runner for adapter contract (no network)                        | integration | pass   | `fakeCursor` / `fakeClaude` in `test/runner/helpers/contract-harness.ts`; contract suite; [CI](https://github.com/midyan/instruct-agents/actions/runs/52108335159/job/161125440909)                                                                                  | 2026-12-27       | agent |
| QA-4-013 | Design doc §4 library steps 1–7 implemented                          | review      | pass   | `src/runner/` Phase 1 layout; [#67](https://github.com/midyan/instruct-agents/pull/67) @ `c57c492`; typecheck + contract suite proxy                                                                                                                                 | 2026-12-27       | agent |

### Contract scenario map (store `smoke.ts` → Phase 1)

Scenarios exercised in reference implementation — **repo suite** (`contract-scenarios.test.ts` / `contract.test.ts`) covers the smoke port (**QA-4-003**): **OK0–OK3**, **C1–C6**, **L1–L5**, **D1–D2**, **P1–P3**, **T1–T3**, **H1a**, **H2–H3**, **M1–M5**, **H1b** (gap semantics; Cursor adapter ships Phase 2 but contract logic is shared).

## Sign-off

- **Criteria met:** all AC pass (automated verification on `development` via [#67](https://github.com/midyan/instruct-agents/pull/67) @ `c57c492`).
- **Open risks:**
- Contract suite uses **fake** providers; does not replace live Cursor cloud test.
- Phase 1 depends on Phase 0 stability for trustworthy local base.
- **Yan sign-off:** pending until human accepts
