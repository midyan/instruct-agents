# IA-3 addendum: §7 paid Cursor test verdict

**Live batch:** `2026-12-27T04-29-26` (America/Bahia run night **2026-12-27 ~01:29**).  
**Evidence (Project store):** `internal/remote-runners/14-cursor-live-test/evidence/2026-12-27T04-29-26/report.md`  
**Counted spend (ledger):** ~**$1.90** (`evidence/ledger.json` `countedUsd` 1.8973 across batches including this run).

Canonical research doc `docs/remote-agent-runners.md` §7 (Project store, not vendored in this repo) defines pass marks; this addendum records the **measured** outcome for phase ordering.

## Gate summary

| §7 measure             | Pass mark                      | Live result                                                                                                      |
| ---------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Log window             | ≥ 3 h from run start           | **PASS** — whole log to 24.1 h after start; `attach-after-window-from-start` 0 missing (late-probe 2026-12-28)   |
| Arguments and output   | 64 KB whole, 10 of 10 per side | **FAIL** — 0 wholes at ≥ 64 KB on output; arguments 0 wholes, losses on large MCP/shell args                     |
| Failure discrimination | All 4 kinds vs success         | **FAIL** — failed command, failed MCP, refused: **PASS**; shell **timeout** reported as **success** (background) |
| Forced disconnects     | 20 cuts, 0 missing vs hook     | **PASS** — 20 cuts, no missing calls                                                                             |
| `Task` subagent        | Readable by subagent agent id  | **FAIL** — subagent stream empty by id; steps visible only on parent                                             |
| Harmless secret        | Arrives or API refuses         | **PASS** — arrived (sizes + main probes)                                                                         |

## Verdict: **Cursor-first with limitations**

Keep **Cursor first** in the §7 rollout order (named provider, duplicate-launch id, reconnect exercise, no caller sandbox). Treat log fidelity as **provisional**, not “Claude first”:

- **Do not** reorder to Claude solely on size or disconnect results (window and chaos reconnect **passed**).
- **Do** ship Phase 1+ with explicit gaps: large tool **arguments/outputs** may be truncated or omitted; **shell timeouts** may not surface as failures in the stream; **`Task` subagent** tool calls need parent-stream fallback until read-by-id works.
- Failure-kind gate did not fully pass — failure typing stays **`unverified`** for timeout vs success until Yan accepts continuing (per §7 table).

**Late-probe** both scheduled probes ran **2026-12-28** (QA-018 **pass**, $0 ledger delta): `window-from-start` HTTP 200 at 24.1 h after start; `window-from-end` HTTP 410 at 26.3 h after start. Web transcript checklist QA-019 **skipped** (stream+hook authoritative; checklist file unchecked in store).

See full QA ledger in [IA-3-cursor-log-limits.md](./IA-3-cursor-log-limits.md).
