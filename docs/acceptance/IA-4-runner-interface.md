# IA-4: Common runner interface (Phase 1)

## Scope

Ship the remote-runner **interface**, **journal**, **file-based `RunStore`**, **log report**, **`onRunEvent`**, a **fake runner**, and the **contract suite** in `instruct-agents`, with **local runs first** (journal copies each ACP stdout line before the SDK parses it; local runner keeps reading briefly after the final reply). Out of scope: Cursor cloud, Automations, webhooks, Claude, E2B, OpenAI adapters (later phases), webhook signature helpers, OTel export, and Phase 0 bug fixes unless explicitly bundled. Design source: [Remote runners for instruct-agents](../remote-agent-runners.md) §4, §3 (options), §5.3–5.5, and Phase 1 in §7. Parent task: **IA-4**.

## Acceptance criteria

**AC-1:** The exported API matches the caller-facing types in [remote-agent-runners.md §4](../remote-agent-runners.md#4-the-interface): `RunOptions`, `Runnable` (`run` / `launch` / `attach`), `LaunchResult`, `Run`, `RunOutcome`, `RunError`, plus runner types `RunRequest`, `RunnerCapabilities`, `NetworkPolicy`, `AgentRunner`, `LaunchContext`, `LaunchReply`, `LogReader`, journal/event types (`Channel`, `ChannelCapability`, `LogReport`, `LogState`, `Loss`, `Slot`, `ToolRecord`, `RunEvent`, …), and `RunRef` / `Turn` / `TurnStatus` persistence shapes.  
**Verification:** Typecheck; compile-time suite aligned with store [`types.test.ts`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/11-interface/types.test.ts).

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
**Verification:** CI unit suite (279); contract suite in repo mirroring store [`smoke.ts`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/11-interface/smoke.ts).

**AC-11:** **File-based `RunStore`** with leases across processes (not in-memory only).  
**Verification:** Integration test: two processes, one run, lease + attach; §8 known hole closed.

**AC-12:** **`launch` / `attach` / `store`:** default file store; `onRunStarted` + `outcome.ref`; `sync({ budgetMs })` for serverless passes.  
**Verification:** Contract **L5**, **D1**; manual attach test.

## QA ledger

| ID       | Check                                                                | Type        | Result  | Evidence                                                                                                                             | Run date (Bahia) | By    |
| -------- | -------------------------------------------------------------------- | ----------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------- | ----- |
| QA-4-001 | Store reference: `types.test.ts` strict compile regressions (T1–T6)  | static      | pass    | `/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/11-interface/types.test.ts`                          | 2026-12-26       | agent |
| QA-4-002 | Store reference: contract suite **34** scenarios (`smoke.ts`)        | integration | pass    | `/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/11-interface/smoke.ts`, output: `…/smoke-output.txt` | 2026-12-26       | agent |
| QA-4-003 | **Planned contract suite** in `instruct-agents` (port of `smoke.ts`) | integration | planned | Target: `smoke.ts` as canonical scenario list (store path above)                                                                     | —                | —     |
| QA-4-004 | Repo **279** tests unchanged after interface land                    | unit        | planned | `instruct-agents` CI                                                                                                                 | —                | —     |
| QA-4-005 | Export §4 types from package public API                              | static      | planned | package `exports` + doc review                                                                                                       | —                | —     |
| QA-4-006 | File-based `RunStore` + cross-process lease                          | integration | planned | new integration test                                                                                                                 | —                | —     |
| QA-4-007 | Local runner: stdout journal before ACP SDK                          | integration | planned | AC-8 / **C4**, **M2** in repo suite                                                                                                  | —                | —     |
| QA-4-008 | Tool input, output, usage, `_meta` in saved log                      | integration | planned | Phase 1 exit test                                                                                                                    | —                | —     |
| QA-4-009 | §3 option matrix: sent / obeyed / refused                            | integration | planned | **P1**, **T3** in repo suite                                                                                                         | —                | —     |
| QA-4-010 | `requireLogs` + `onIncompleteLogs` default warn / throw              | unit        | planned | **T2**                                                                                                                               | —                | —     |
| QA-4-011 | `cleanup` refuses incomplete log; archive not delete                 | integration | planned | **M1**                                                                                                                               | —                | —     |
| QA-4-012 | Fake runner for adapter contract (no network)                        | integration | planned | fake Cursor/Claude in suite                                                                                                          | —                | —     |
| QA-4-013 | Design doc §4 library steps 1–7 implemented                          | review      | planned | code walkthrough vs report                                                                                                           | —                | —     |

### Contract scenario map (store `smoke.ts` → Phase 1)

Scenarios exercised in reference implementation (all **planned** for repo suite except where marked pass in QA-4-002): **OK0–OK3**, **C1–C6**, **L1–L5**, **D1–D2**, **P1–P3**, **T1–T3**, **H1a**, **H2–H3**, **M1–M5**, **H1b** (gap semantics; Cursor adapter ships Phase 2 but contract logic is shared).

## Sign-off

- **Criteria met:** partial (open AC) — store reference proves design; **instruct-agents** implementation and file store pending.
- **Open risks:**
  - File-based store and leases not proven in reference code (in-memory only).
  - Phase 1 depends on Phase 0 stability for trustworthy local base.
  - Contract suite uses **fake** providers; does not replace live Cursor test.
- **Yan sign-off:** pending until human accepts
