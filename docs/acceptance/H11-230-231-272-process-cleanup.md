# H11-230, H11-231, H11-272 — Process cleanup and orphans

**PR:** [#74](https://github.com/midyan/instruct-agents/pull/74) — merged @ `28ca889332c6107f5789a15fde7d56792855fc9f`  
**Canonical acceptance pack:** [PR-74.md](./PR-74.md)  
**Merged:** 2026-12-27 09:34:51 (America/Bahia)

## Scope

Closes security-audit lifecycle gaps on `development` for failed starts, abort races, `SIGHUP`, and `runCommand` timeouts. **H11-230** extends failed-start and dispose-before-spawn cleanup beyond [#63](./PR-63.md). **H11-231** stops agents when abort wins during `ready`/start without breaking in-flight runs. **H11-272** aligns signal handling and command timeouts with process-group teardown. Full scope and out-of-scope notes: [PR-74.md § Scope](./PR-74.md#scope).

Project store QA: checklists `H11-230.md`, `H11-231.md`, `H11-272.md` — run id `qa-20261227-w13`.

## Acceptance criteria

See [PR-74.md § Acceptance criteria](./PR-74.md#acceptance-criteria) (AC-1 … AC-8 map to H11-230 / H11-231 / H11-272).

## QA ledger

| ID     | Check                            | Type        | Result | Evidence                                                           | Run date (Bahia) | By    |
| ------ | -------------------------------- | ----------- | ------ | ------------------------------------------------------------------ | ---------------- | ----- |
| QA-001 | CI: full gate on PR #74 head     | CI          | pass   | https://github.com/midyan/instruct-agents/actions/runs/52109089399 | 2026-12-27 09:34 | agent |
| QA-002 | H11-230 — failed start / dispose | unit        | pass   | `test/runtime/spawn-agent.test.ts` (see PR-74 QA-008–009)          | 2026-12-27 09:34 | agent |
| QA-003 | H11-231 — abort leak tests       | unit        | pass   | `test/runtime/process-leaks.test.ts` (see PR-74 QA-010–011)        | 2026-12-27 09:34 | agent |
| QA-004 | H11-272 — SIGHUP host fixture    | integration | pass   | `test/runtime/host-sighup.test.ts`                                 | 2026-12-27 09:34 | agent |
| QA-005 | H11-272 — runCommand timeout PG  | unit        | pass   | `test/shared/command.test.ts`                                      | 2026-12-27 09:34 | agent |
| QA-006 | Ledger detail (all PR-74 rows)   | review      | pass   | [PR-74.md § QA ledger](./PR-74.md#qa-ledger)                       | 2026-12-27 09:34 | agent |

## Sign-off

- **Criteria met:** all AC pass (via PR-74)
- **Open risks:** Detached-session processes untracked (README).
- **Yan sign-off:** pending until human accepts
