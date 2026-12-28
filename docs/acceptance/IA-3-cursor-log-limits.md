# IA-3: Cursor tool log limits test harness

## Scope

Ships the **paid Cursor live test harness** under [`internal/remote-runners/14-cursor-live-test/` (your Project store): disposable probe repository, Node harness (`run.mjs`, `analyze.mjs`, spend guard), local **fake server dry-run**, and cost estimate. The harness measures Cursor Cloud Agent tool-log behavior against the agreed pass marks in [remote-agent-runners.md §7 paid test table](../remote-agent-runners.md#the-paid-cursor-test-before-phase-1-fixes-the-types). **Live run:** batch `2026-12-27T04-29-26`, ledger ~**$1.90** counted; gate verdict in [IA-3-section7-verdict.md](./IA-3-section7-verdict.md). **Out of scope for this ticket:** wiring results into `cursorCloud` adapters or Phase 1 interface fixes. Parent task: IA-3.

## Acceptance criteria

### A — Harness ready (no API spend)

**AC-A1:** Done when the harness folder documents prerequisites (key, private repo, spend limits), commands (`preflight`, `run`, `late-probe`, `cleanup`, `analyze`), and expected artifacts under `evidence/BATCH/`.
**Verification:** Review [`internal/remote-runners/14-cursor-live-test/README.md` (your Project store).

**AC-A2:** Done when `make-repo.sh` materializes the disposable repo (including `.cursor/hooks.json` and probe MCP/scripts) without committing secrets.
**Verification:** README repo steps; script at `internal/remote-runners/14-cursor-live-test/make-repo.sh`.

**AC-A3:** Done when `harness/config.mjs` encodes section 7 pass marks: log window probe at **3 hours** (`passAge`), **64 KB** wholes in **10 of 10** calls per side (`passBytes`, `passCalls`), **20** forced disconnects, four failure kinds in `main`, `Task` subagent steps, and harmless-secret probes in `sizes` + `main`.
**Verification:** Compare `config.mjs` and `scenarios.mjs` to [§7 table](../remote-agent-runners.md#the-paid-cursor-test-before-phase-1-fixes-the-types); `analyze.mjs` renders the same pass marks in `report.md`.

**AC-A4:** Done when `node dry-run/dry-run.mjs` completes **54/54** checks against the fake server (no network, no real key, $0).
**Verification:** Last line of [`dry-run/output.txt` (your Project store): `54 of 54 checks passed`.

**AC-A5:** Done when fake-server scenarios cover: all measures PASS (“everything works”), all measures FAIL (“everything is broken”), log expiry mid-run with no usage API, run cancelled when counted cost exceeds guard threshold, and batch blocked when ledger + ceiling would exceed **$25** cap.
**Verification:** Profiles in `dry-run/dry-run.mjs`; assertions in dry-run output for each `===` block.

**AC-A6:** Done when spend guard reserves **$7** ceiling per run before launch, refuses start if `spent + ceiling > capUsd` (**$25**), settles usage at max(API cost, list price), uses Fast list rates when API reports tokens only, and live run path cancels at **`cancelAtUsd` ($5.50)** (exercised in dry-run “a run gets too expensive”).
**Verification:** `harness/guard.mjs`, `harness/config.mjs`; dry-run scenarios `the cap is nearly used` and `a run gets too expensive` in `dry-run/output.txt`.

**AC-A7:** Done when `node harness/analyze.mjs` (or `run.mjs analyze --batch`) rebuilds section 7 report tables from saved evidence only, without calling Cursor.
**Verification:** `analyze.mjs` header comment and `render()` output shape; dry-run invokes `analyze` implicitly via `runBatch`.

**AC-A8:** Done when live mode reads **only** `CURSOR_LIVE_TEST_KEY` (other env keys ignored on purpose) and requires explicit `--live`.
**Verification:** `harness/run.mjs` preflight/live gate.

### B — Live test measures each gate (when key + repo provided)

**AC-B0:** Done when human approval and a dashboard spend limit are recorded before the first `--live` call (per §7).
**Verification:** Manual sign-off; README “Spending” and “What is needed first”.

**AC-B1:** Done when `node harness/run.mjs preflight --live` accepts the key and confirms **Composer 2.5** with **Fast disabled**; otherwise aborts with **$0** spend.
**Verification:** Live run log from `preflight`; dry-run preflight lines in `dry-run/output.txt`.

**AC-B2:** Done when `node harness/run.mjs run --live --repo URL --ref SHA` produces `evidence/<BATCH>/report.md` with a row per §7 measure and PASS/FAIL/INCONCLUSIVE from streamed evidence (not the web UI alone).
**Verification:** `report.md` + `report.json` in evidence batch; schema matches `analyze.mjs` `render()`.

**AC-B3 — Log window:** Done when report states whether whole logs are still attachable **≥ 3 hours after run start** (2 h run + 1 h recovery intent), including header read, attaches during a run longer than the window, and after end; origin of expiry (start vs per-event) is recorded.
**Verification:** `report.md` “Log window” row; `windowResult()` in `analyze.mjs`; optional free `late-probe` if run schedules it.

**AC-B4 — Size:** Done when **≥10** tool calls per side (arguments and output) deliver **≥ 64 KB** whole in the stream, with `confirm` run only if `sizes` did not already reach 10/10.
**Verification:** `report.md` “Arguments and output” row; `sizeVerdict()` in `analyze.mjs`.

**AC-B5 — Failures:** Done when failed command, failed MCP (`isError`), timeout, and refused calls are each distinguishable from successes in the stream (PASS only if all four provoked kinds pass).
**Verification:** `report.md` “Failures” row; tokens `PT-fail`, `PT-mfail`, `PT-hang`, `PT-mhang`, `PT-refuse` in `scenarios.mjs`.

**AC-B6 — Forced disconnects:** Done when **20** forced SSE cuts leave **0** missing calls versus repo hook record and chaos/control comparison (0 events only on uncut reader).
**Verification:** `report.md` “Forced disconnects” row; `disconnectResult()`; manual `web-transcript-checklist.md` for UI cross-check.

**AC-B7 — Task subagent:** Done when subagent tool calls are readable by **subagent agent id** (listed tokens present); nested-only visibility recorded as FAIL.
**Verification:** `report.md` “Task subagent” row; `subagentResult()`.

**AC-B8 — Harmless secret:** Done when secret either **arrives** in the stream or API **explicitly refuses** (`envVars`); silent ignore is FAIL.
**Verification:** `report.md` “Harmless secret” row; `sizes` uses Cursor-chosen id + `envVars`, `main` uses own id.

**AC-B9:** Done when run ends with agents **cancelled/archived** (not deleted), evidence hashed/copied, and ledger total ≤ **$25** counted.
**Verification:** `evidence/<BATCH>/ledger.json`, README cleanup/archive steps.

## QA ledger

| ID     | Check                                                                                                                  | Type        | Result | Evidence                                                                                                                                                                                                                                                                    | Run date (Bahia) | By    |
| ------ | ---------------------------------------------------------------------------------------------------------------------- | ----------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----- |
| QA-001 | SSE parser: chunking-stable events, ids, byte ranges                                                                   | unit        | pass   | `internal/remote-runners/14-cursor-live-test/dry-run/dry-run.mjs` (parser check); `dry-run/output.txt` L1                                                                                                                                                                   | 2026-12-26       | agent |
| QA-002 | Dry-run aggregate: **54/54** checks                                                                                    | integration | pass   | `internal/remote-runners/14-cursor-live-test/dry-run/output.txt` L213                                                                                                                                                                                                       | 2026-12-26       | agent |
| QA-003 | Fake server scenario: **everything works** (6 measures PASS, hook/stream parity, envVars conflict handled)             | integration | pass   | `dry-run/output.txt` L150–211; `dry-run/dry-run.mjs` profile                                                                                                                                                                                                                | 2026-12-26       | agent |
| QA-004 | Fake server scenario: **everything is broken** (6 measures FAIL, loss naming)                                          | integration | pass   | `dry-run/output.txt` L96–148                                                                                                                                                                                                                                                | 2026-12-26       | agent |
| QA-005 | Fake server scenario: **log expires while run active, no usage API** (window FAIL from start, secret PASS, 410 probes) | integration | pass   | `dry-run/output.txt` L50–94                                                                                                                                                                                                                                                 | 2026-12-26       | agent |
| QA-006 | Fake server scenario: **a run gets too expensive** (guard cancels run over threshold)                                  | integration | pass   | `dry-run/output.txt` L23–48; `guard.mjs` + `config.mjs` `cancelAtUsd`                                                                                                                                                                                                       | 2026-12-26       | agent |
| QA-007 | Fake server scenario: **the cap is nearly used** (ledger $20 blocks new run: $20+$7>$25)                               | integration | pass   | `dry-run/output.txt` L3–21; `guard.mjs` `reserve()`                                                                                                                                                                                                                         | 2026-12-26       | agent |
| QA-008 | Spend guard: pessimistic ceiling reserve, Fast-rate fallback, ledger persists across batches                           | static      | pass   | `harness/guard.mjs`; `harness/config.mjs` (`capUsd`, `ceilingUsd`, `cancelAtUsd`); QA-006–007                                                                                                                                                                               | 2026-12-26       | agent |
| QA-009 | Section 7 pass marks wired in analyzer output                                                                          | static      | pass   | `harness/analyze.mjs` `render()`; `harness/config.mjs`                                                                                                                                                                                                                      | 2026-12-26       | agent |
| QA-010 | Cost estimate script (expected ~$1.27 list) for approval                                                               | manual      | pass   | `harness/estimate.mjs`; README cost table                                                                                                                                                                                                                                   | 2026-12-26       | agent |
| QA-011 | Live `preflight --live` (key, Composer 2.5, Fast off)                                                                  | integration | pass   | Batch `2026-12-27T04-29-26` full `run --live` (implies preflight); [IA-3-section7-verdict.md](./IA-3-section7-verdict.md); store `ia3-batch-2026-12-27-blocked.md`                                                                                                          | 2026-12-27       | human |
| QA-012 | Live `run --live`: **log window** gate vs **≥3 h**                                                                     | integration | pass   | [IA-3-section7-verdict.md](./IA-3-section7-verdict.md); store `evidence/2026-12-27T04-29-26/report.md` Log window **PASS** (4.1 h; attaches 0 missing)                                                                                                                      | 2026-12-27       | agent |
| QA-013 | Live `run --live`: **64 KB × 10/10** arguments and output                                                              | integration | fail   | [IA-3-section7-verdict.md](./IA-3-section7-verdict.md); store `report.md` Arguments and output **FAIL** (0 wholes ≥ 64 KB; args losses)                                                                                                                                     | 2026-12-27       | agent |
| QA-014 | Live `run --live`: **four failure types** vs success                                                                   | integration | fail   | [IA-3-section7-verdict.md](./IA-3-section7-verdict.md); store `report.md` Failures **FAIL** — `PT-hang` success (background); other three pass                                                                                                                              | 2026-12-27       | agent |
| QA-015 | Live `run --live`: **20 disconnects, 0 missing**                                                                       | integration | pass   | [IA-3-section7-verdict.md](./IA-3-section7-verdict.md); store `report.md` Forced disconnects **PASS** (20 cuts, 0 missing)                                                                                                                                                  | 2026-12-27       | agent |
| QA-016 | Live `run --live`: **Task subagent** readable by own id                                                                | integration | fail   | [IA-3-section7-verdict.md](./IA-3-section7-verdict.md); store `report.md` Task subagent **FAIL** — subagent id stream empty; steps on parent only                                                                                                                           | 2026-12-27       | agent |
| QA-017 | Live `run --live`: **harmless secret** arrived or API refused                                                          | integration | pass   | [IA-3-section7-verdict.md](./IA-3-section7-verdict.md); store `report.md` Harmless secret **PASS** (sizes + main arrived)                                                                                                                                                   | 2026-12-27       | agent |
| QA-018 | Live `late-probe --live` (if scheduled): window boundary after 6 h without new agent cost                              | integration | pass   | **2026-12-28** `late-probe` batch `04-29-26`: `window-from-start` HTTP **200** (24.1 h, 0 missing); `window-from-end` HTTP **410** (26.3 h, 1127 missing); ledger **$1.8973** unchanged; store `gap-ia3-late-probe-2026-12-28-complete.md`; `report.md` Log window **PASS** | 2026-12-28       | agent |
| QA-019 | Manual web transcript vs hook checklist                                                                                | manual      | skip   | Store `evidence/2026-12-27T04-29-26/web-transcript-checklist.md` unchecked; **skip:** optional UI cross-check — §7 disconnect gate closed on stream+hook (QA-015)                                                                                                           | 2026-12-27       | agent |
| QA-020 | Post-run: ledger ≤ $25, agents archived, evidence retained                                                             | manual      | pass   | Store `evidence/ledger.json` **1.8973** ≤ 25; `agents.json` batch `04-29-26` archived 3× HTTP 200; store `ia3-batch-2026-12-27-blocked.md`                                                                                                                                  | 2026-12-27       | human |

## Sign-off

- **Criteria met:** **partial** — all **AC-A** pass; **AC-B** live batch complete with mixed gates (**3 PASS / 3 FAIL** on §7 measures; see [IA-3-section7-verdict.md](./IA-3-section7-verdict.md)).
- **Open risks:**
- Large tool arguments and outputs may be truncated or omitted without reliable “whole at 64 KB” delivery (live **FAIL**).
- Shell tool timeouts may surface as **success** with background metadata, not a distinct failure (live **FAIL** on failure gate).
- `Task` subagent calls are not readable on the subagent id today (live **FAIL**); parent stream only.
- Late-probe **complete** (QA-018); web transcript checklist skipped (QA-019).
- Usage API 403 forces Fast-token pessimism; HTTP MCP redaction not covered (stdio only).
- **Yan sign-off:** pending acceptance of live evidence and §7 ordering verdict (QA-018 **pass** — both scheduled late-probes executed).
