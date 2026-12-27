# IA-5: Cursor cloud runner + webhooks (Phase 2)

## Scope

Ship **`cursorCloud`** (own SSE stream reader, not official SDK), **`cursorAutomation`**, **`webhookTrigger`**, plus **`launch`** and **`attach`**, **cancel**, and **cleanup** wired to Cursor Cloud Agents v1 and Automations. Depends on **IA-4** (interface, journal, store, contract suite). Out of scope: Claude/OpenAI/E2B adapters, webhook signature verification helpers, paid Cursor live-test gates (separate approval), Enterprise OTel export. Design source: [remote-agent-runners.md](../remote-agent-runners.md) §4 (adapters table, webhook sketch), §2 Cursor rows, §5.2–5.4 Cursor losses, Phase 2 in §7. Parent task: **IA-5**.

## Acceptance criteria

**AC-1:** **`cursorCloud` constructor** requires `apiKey`, `repo`, and explicit **`network`** (`open` or `managedIn`; no default). Capabilities: accepts fields per §4 table (Cursor cloud column); `repeatLaunchSafeForMs` reflects safe retry with **our own agent id**; channels declare Cursor losses (`flagged` / `silent`).
**Verification:** Adapter unit tests; compile rejects missing `network` (store `types.test.ts` pattern).

**AC-2:** **Launch idempotency (Cursor cloud):** repeating launch with the same key after provider acceptance does not create a second agent knowingly; **409** on duplicate agent id handled.
**Verification:** Contract **OK2**, **L1**; live: crash-before-request → exactly one agent (exit test below).

**AC-3:** **`read.follow`:** SSE with `Last-Event-ID`; custom reader (not SDK that stops after six reconnects / schema drops). Two events sharing one SSE id: position saved only after id changes (**C5**).
**Verification:** Contract **C5**; code review stream reader.

**AC-4:** **No `read.history` on Cursor:** recovery only via live stream within retention window; **410** → gaps recorded; **first read after retention** → gap (**H2**).
**Verification:** Contract **OK1**, **H2**; live exit test (late attach).

**AC-5:** **Result mapping:** `isError` inside `success` → failed status; exit codes preserved; unknown shapes → `unknown` + gap (**H3**). Cursor cloud tool channel stays **`unverified`** until live test passes (never **`complete`** without removing silent losses).
**Verification:** Contract **OK0**, **H3**; paid test matrix §7.

**AC-6:** **`cursorAutomation`:** webhook launch returns agent id; reads logs with **second key** (`readWith` / shared Cursor reader); **`repeatLaunchSafeForMs: 0`** → retry after accept → **`launch_unknown`**, no second POST (**L2**). Multi-run automations: list runs, wait policy, **`provider_continued`** turns; log **`unverified`**, never **`complete`** (**H4**).
**Verification:** Contract **L2**, **H4**; adapter review vs [cur-auto] docs.

**AC-7:** **`webhookTrigger`:** can start work; without `readWith`, outcome **`unknown`**, `toolCalls` **null**, logs **`unavailable`**, `notApplied` includes `vendor` and `model` (**OK3**). With `readWith`, borrows reader from Cursor automation/cloud.
**Verification:** Contract **OK3**; §4 `webhookTrigger` sketch.

**AC-8:** **Repair turns on Cursor:** new run id per repair; both turns' tool calls present (**C1**); crash during repair does not send repair twice (**L4**); two attachers → one repair POST (**L5**).
**Verification:** Contract **C1**, **L4**, **L5**.

**AC-9:** **Subagent `Task`:** gap names subagent id (**H1b**); optional live read-by-id if paid test passes.
**Verification:** Contract **H1b**; optional live subagent test.

**AC-10:** **Cancel / cleanup:** `cancel` on running agent; `cleanup` refuses while log has gap; archives instead of deletes Cursor agent (**M1**). Stream end proof: `error` then `done` alone is not proof (**M4**).
**Verification:** Contract **M1**, **M4**, **L3**; live kill-caller test.

**AC-11:** **Phase 2 exit tests (verbatim):**

- Kill the caller during a live run, reattach, and get **every event once**.
- A run that needs a **repair prompt** keeps the tool calls of **both turns**.
- A crash **before the request** leads to **exactly one agent**. A **rejected** launch can be retried with the **same key**.
- An **expired stream**, a **late first read**, and a **subagent** each give a **named gap**.
- An **Automation** that continues in a **second run** has **both runs** in its log.
  **Verification:** Manual / capped live test on disposable repo + contract fakes for regressions.

**AC-12:** **Options on Cursor cloud:** public HTTP MCP **sent**; stdio/localhost/private MCP **refused**; `permissionPolicy` deny **refused**; `commit` required with `repo` (**P1** subset on `cursorCloud`).
**Verification:** Contract **P1** (Cursor paths); live MCP smoke optional.

## QA ledger

| ID       | Check                                                                                          | Type        | Result | Evidence                                                                                                                                                                     | Run date (Bahia) | By    |
| -------- | ---------------------------------------------------------------------------------------------- | ----------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----- |
| QA-5-001 | Store reference: `cursorCloud` / `cursorAutomation` / `webhookTrigger` fakes in contract suite | integration | pass   | `…/11-interface/smoke.ts` scenarios OK0–OK3, C1, C5–C6, L1–L5, H1b–H4, M1, M4; `smoke-output.txt`                                                                            | 2026-12-26       | agent |
| QA-5-002 | Store reference: adapter sketches typecheck                                                    | static      | pass   | `…/11-interface/adapters.ts`, `types.test.ts`                                                                                                                                | 2026-12-26       | agent |
| QA-5-003 | **Planned contract suite** in repo (same scenarios as store `smoke.ts`)                        | integration | pass   | `test/runner/contract-scenarios.test.ts`, `test/runner/contract.test.ts` (~30 scenarios; store `smoke.ts` canonical)                                                         | 2026-12-27       | agent |
| QA-5-004 | `cursorCloud` production adapter + SSE reader                                                  | integration | pass   | `src/runner/cursor-cloud.ts`, `src/runner/cursor-http.ts`, `test/runner/cursor-cloud.adapter.test.ts`; [#80](https://github.com/midyan/instruct-agents/pull/80) @ `db481b81` | 2026-12-27       | agent |
| QA-5-005 | `cursorAutomation` + dual-key log read                                                         | integration | pass   | `contract-scenarios.test.ts` **L2**, **H4**; `helpers/contract-harness.ts` `cursorAutomation`                                                                                | 2026-12-27       | agent |
| QA-5-006 | `webhookTrigger` trigger-only vs `readWith`                                                    | integration | pass   | `contract-scenarios.test.ts` **OK3**                                                                                                                                         | 2026-12-27       | agent |
| QA-5-007 | Live: kill caller, reattach, events once                                                       | manual      | skip   | AC-11 exit test; out of scope for #80 — deferred until capped live disposable repo                                                                                           | —                | agent |
| QA-5-008 | Live: repair prompt both turns' tool calls                                                     | manual      | skip   | AC-11 exit test; deferred live (contract **C1** regressions in QA-5-003)                                                                                                     | —                | agent |
| QA-5-009 | Live: crash before request → one agent; rejected launch same key retry                         | manual      | skip   | AC-11 exit test; **OK2**/**L2b** fake-net cover launch safety in QA-5-003/013                                                                                                | —                | agent |
| QA-5-010 | Live: expired stream, late first read, subagent → named gaps                                   | manual      | skip   | AC-11 exit test; fake **OK1**/**H2**/**H1b** in contract suite                                                                                                               | —                | agent |
| QA-5-011 | Live: Automation second run in log                                                             | manual      | skip   | AC-11 exit test; fake **H4** in contract suite                                                                                                                               | —                | agent |
| QA-5-012 | Paid Cursor test gates (window, 64KB, failure discrimination, disconnects)                     | manual      | skip   | Tracked under [IA-3](./IA-3-cursor-log-limits.md); optional probe after merge — not #80 gate                                                                                 | —                | agent |
| QA-5-013 | Concurrency `400` / stream rate limits handled                                                 | integration | pass   | `contract-scenarios.test.ts` **L2b**, **L3**; `cursor-cloud.adapter.test.ts` `launchRefusal` capacity                                                                        | 2026-12-27       | agent |
| QA-5-014 | `requireLogs: { tool_calls: "no_silent_loss" }` refuses Cursor until live test clears          | unit        | pass   | `contract-scenarios.test.ts` **P1** `requireLogs` refusal                                                                                                                    | 2026-12-27       | agent |

### Contract scenario index (Phase 2 / Cursor)

| Scenario | Title (abbrev.)                                             |
| -------- | ----------------------------------------------------------- |
| OK0      | Healthy Cursor run; `unverified` tool_calls until live test |
| OK1      | Expired stream → gaps on reattach                           |
| OK2      | Crash after accept → retry finds same agent                 |
| OK3      | Trigger-only webhook → `unknown`, null toolCalls            |
| C1       | Repair turn = new run id; both turns read                   |
| C5       | Twin SSE id + crash between → both events read              |
| C6       | Truncated args/output → incomplete channels                 |
| L1       | Crash after save, before POST → one send                    |
| L2       | Automation crash after accept → `launch_unknown`            |
| L2b      | Rejected launch does not consume key                        |
| L3       | Failed status/cancel surfaces errors                        |
| L4       | Repair crash → no double send                               |
| L5       | Two waiters → one repair paid                               |
| H1b      | Task subagent → gap names `bc-sub`                          |
| H2       | First read after retention window → gap                     |
| H3       | `isError` / exit codes / unknown bodies                     |
| H4       | Automation later run; never `complete`                      |
| M1       | cleanup refuses gap; archive not delete                     |
| M4       | `error`+`done` not end proof                                |

Full titles and assertions: store `internal/remote-runners/11-interface/smoke.ts`.

## Sign-off

- **Criteria met:** all AC for **shipped** scope ([#80](https://github.com/midyan/instruct-agents/pull/80) @ `db481b81`): fake-net contract + production `cursorCloud` / `cursorAutomation` / `webhookTrigger` adapters prove AC-1–10 and AC-12. **AC-11** live exit tests deferred (QA-5-007–012 skip); store reference fakes (QA-5-001–002) unchanged.
- **Open risks:**
- Log window and payload limits undocumented; paid test may reorder phases (Claude first).
- Automations never reach `complete`; multi-run boundary fuzzy.
- Kill/reattach live story still needs capped disposable-repo run (QA-5-007 skip).
- **Yan sign-off:** pending until human accepts
