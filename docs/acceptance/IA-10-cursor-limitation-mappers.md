# IA-10: Cursor limitation mappers (H11-345–347)

## Scope

Ships **honest Cursor Cloud journal mapping** for three IA-3 live-test gaps: truncated or omitted tool **arguments/output** ([H11-345](https://linear.app/h11-tech/issue/H11-345)), **shell background timeout** masquerading as success ([H11-346](https://linear.app/h11-tech/issue/H11-346)), and **Task subagent** tools recoverable only from the **parent** SSE when the child agent id is unreadable ([H11-347](https://linear.app/h11-tech/issue/H11-347)). Implementation lives in `src/runner/cursor-limitation-mappers.ts` and `mapCursor` / attach paths in `src/runner/cursor-cloud.ts`; shared timeout normalization in `src/runner/outcome.ts`. **Out of scope:** recovering bytes Cursor never sent; Cursor adding child-level attach; changing live §7 gates (IA-3 measures may still FAIL while mappers record loss correctly). Parent epic: **IA-3** / Phase 2 Cursor adapter. Delivered in [#83](https://github.com/midyan/instruct-agents/pull/83) merged @ `fbcc928`.

## Acceptance criteria

### H11-345 — Truncation and omission

**AC-345-1:** Done when `cursorPayloadSlot` maps `truncated.{args|result}` and `undefined` value to `omitted_by_provider`, and flagged or cut-shaped bodies to `{ value, cutFrom: null }` (cut loss without claiming a whole payload).  
**Verification:** `test/runner/contract-ia3-mapper.test.ts` (PT-out3, PT-mout1 unit); `test/runner/cursor-cloud.adapter.test.ts` (`cursorToolSlot marks provider truncation`).

**AC-345-2:** Done when a fake Cursor run with flagged terminal output yields `logs.overall` **incomplete** and `lost[].reason` includes `omitted_by_provider` on tool argument/output channels.  
**Verification:** `contract-ia3-mapper.test.ts` PT-out3 integration; `test/runner/contract-scenarios.test.ts` C6 (truncated args/output in headline).

**AC-345-3:** Done when cut MCP-style output **without** a `truncated` flag still marks `tool_output` **incomplete** with reason `cut`.  
**Verification:** `contract-ia3-mapper.test.ts` PT-mout1 run outcome.

**AC-345-4:** Done when `RunnerCapabilities.channels` for `tool_arguments` and `tool_output` flag `omitted_by_provider` and `cut` (consumers know &lt;64 KB whole is not guaranteed).  
**Verification:** `src/runner/cursor-cloud.ts` `cursorChannels`; static review.

### H11-346 — Shell background timeout

**AC-346-1:** Done when `outcomeFromBody` treats `success.backgroundReason === SHELL_BACKGROUND_REASON_TIMEOUT` as **failed**, not completed.  
**Verification:** `contract-ia3-mapper.test.ts` PT-hang unit (`outcomeFromBody`).

**AC-346-2:** Done when end-to-end fake Cursor PT-hang SSE yields `ToolRecord.status` **failed** for call `c-hang`.  
**Verification:** `contract-ia3-mapper.test.ts` PT-hang mapper integration.

**AC-346-3:** Done when raw journal entries are unchanged before map (normalization only at event emission).  
**Verification:** Journal-first design in `cursor-cloud.ts` `mapCursor`; outcome applied at `tool.ended` mapping (code review; no mutation of stored `result` in mapper).

**AC-346-4:** Done when `tool_calls` capability documents `failure_may_look_like_success` as a **silent** risk where provider shape changes (timeout path closed for documented PT-hang shape).  
**Verification:** `cursorChannels.tool_calls.silent` in `cursor-cloud.ts`.

### H11-347 — Task subagent nested fallback

**AC-347-1:** Done when child cloud id is unreadable, nested `tool_call_*` events on the parent stream still produce child-attributed `ToolRecord`s (probe tokens PT-suba…).  
**Verification:** `contract-ia3-mapper.test.ts` Task subagent scenario; fixtures in `test/runner/fixtures/ia3-cursor-sse.ts`.

**AC-347-2:** Done when fallback is used, `log.gap` records `subagent_nested_only` (not silent success) and `logs.overall` is **incomplete** with `tool_calls.because` containing `subagent_nested_only`.  
**Verification:** same contract test (`reasons(o)`, `o.logs.channels.tool_calls.because`).

**AC-347-3:** Done when child id read fails, `subagent_log_not_read` gap may still apply for unreadable child stream, but nested extraction prevents treating the child as having no tools when parent nested events exist.  
**Verification:** contract test expects `subagent_nested_only` and **not** `subagent_log_not_read` for the fixture path; `contract-scenarios.test.ts` H1b for gap baseline.

**AC-347-4:** Done when `tool_calls.flagged` includes `subagent_nested_only` and `subagent_log_not_read`.  
**Verification:** `cursorChannels.tool_calls` in `cursor-cloud.ts`.

**AC-347-5:** Done when mapper helpers (`cursorNestedResultBody`, `cursorNestedName`, `cursorNestedGap`, `CursorMapState`) are exported for adapter use and covered by contract tests.  
**Verification:** `src/runner/index.ts` exports; `CURSOR_LIMITATION_MAPPERS_INTEGRATED` constant.

### Cross-cutting

**AC-10-1:** Done when `npm run verify` and required CI are green on the merged mapper PR.  
**Verification:** Local `format:check` + `test`; CI on merge commit `fbcc928`.

**AC-10-2:** Done when this acceptance pack and [project-qa-index.md](./project-qa-index.md) IA-10 row document evidence for all three Linear tickets.  
**Verification:** Doc review.

## QA ledger

| ID     | Check                                                              | Type        | Result | Evidence                                                                                                        | Run date (Bahia) | By    |
| ------ | ------------------------------------------------------------------ | ----------- | ------ | --------------------------------------------------------------------------------------------------------------- | ---------------- | ----- |
| QA-001 | PT-out3: flagged omission → incomplete + `omitted_by_provider`     | integration | pass   | `test/runner/contract-ia3-mapper.test.ts` L23–31                                                                | 2026-12-27       | agent |
| QA-002 | PT-mout1: cut output without flag → `cutFrom` slot                 | unit        | pass   | `test/runner/contract-ia3-mapper.test.ts` L34–44                                                                | 2026-12-27       | agent |
| QA-003 | PT-mout1: run → `tool_output` incomplete + `cut`                   | integration | pass   | `test/runner/contract-ia3-mapper.test.ts` L47–54                                                                | 2026-12-27       | agent |
| QA-004 | `cursorToolSlot` / provider truncation slots                       | unit        | pass   | `test/runner/cursor-cloud.adapter.test.ts` L184–188                                                             | 2026-12-27       | agent |
| QA-005 | Contract C6: truncated args/output in headline                     | integration | pass   | `test/runner/contract-scenarios.test.ts` C6 scenario                                                            | 2026-12-27       | agent |
| QA-006 | PT-hang: `outcomeFromBody` → failed on background timeout          | unit        | pass   | `test/runner/contract-ia3-mapper.test.ts` L57–64; `src/runner/outcome.ts` L14–15                                | 2026-12-27       | agent |
| QA-007 | PT-hang: fake run → tool `c-hang` failed                           | integration | pass   | `test/runner/contract-ia3-mapper.test.ts` L67–76                                                                | 2026-12-27       | agent |
| QA-008 | Task subagent: nested parent stream → child tool + gap             | integration | pass   | `test/runner/contract-ia3-mapper.test.ts` L79–97; `test/runner/fixtures/ia3-cursor-sse.ts` `taskNestedSubagent` | 2026-12-27       | agent |
| QA-009 | Contract H1b: Cursor Task subagent gap semantics (baseline)        | integration | pass   | `test/runner/contract-scenarios.test.ts` H1b                                                                    | 2026-12-27       | agent |
| QA-010 | Mapper module integrated (`CURSOR_LIMITATION_MAPPERS_INTEGRATED`)  | static      | pass   | `src/runner/cursor-limitation-mappers.ts`; `src/runner/cursor-cloud.ts` imports                                 | 2026-12-27       | agent |
| QA-011 | `format:check` on acceptance branch                                | CI          | pass   | `npm run format:check` (this PR)                                                                                | 2026-12-27       | agent |
| QA-012 | Full unit suite including contract IA-3 mapper file                | unit        | pass   | `npm run test` (this PR)                                                                                        | 2026-12-27       | agent |
| QA-013 | PR [#83](https://github.com/midyan/instruct-agents/pull/83) merged | review      | pass   | merge SHA `fbcc928` on `development`                                                                            | 2026-12-27       | human |
| QA-014 | IA-3 live sizes gate still FAIL (expected; mapper honest)          | integration | pass   | [IA-3-cursor-log-limits.md](./IA-3-cursor-log-limits.md) QA-013; live `report.md`                               | 2026-12-27       | agent |

## Sign-off

- **Criteria met:** all AC pass (mapper + contract coverage; live IA-3 §7 gates unchanged where provider still truncates or hides child streams).
- **Open risks:**
  - Cursor may introduce new truncation encodings not covered by `cursorResultLooksCut`.
  - Long-running shell jobs with legitimate background success must not be confused with timeout if Cursor changes `backgroundReason` semantics.
  - Nested subagent SSE shape may drift; duplicate parent/child events possible on future API versions.
  - Child-id attach may succeed in future Cursor builds — fallback must remain correct when attach is empty.
- **Yan sign-off:** pending until human accepts acceptance pack and Linear H11-345/346/347 ledger closure.
