# IA-1 — Remote runners research (acceptance and QA)

## Scope

**IA-1** delivers a research-only design report for optional remote execution in `instruct-agents`, not product code in the repository. The user-facing artifact is `docs/remote-agent-runners.md` in the Project store (not vendored in this repo). Supporting evidence lives under [`/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/). Implementation acceptance criteria belong on follow-on engineering tasks (phases 0–6 in the report), not on this ticket.

## Acceptance criteria

**AC-1:** The report proposes a **common runner interface** so callers can run locally or on a chosen remote runner with one optional `runner` (and related) argument, without rewriting agent definitions.

**Verification:** Doc review of §§3–4 and the interface types in [`/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/docs/remote-agent-runners.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/docs/remote-agent-runners.md); sketch at [`/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/11-interface/interface.ts`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/11-interface/interface.ts); prior art in [`/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/06-interface-prior-art.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/06-interface-prior-art.md).

**AC-2:** The report documents a **Cursor cloud and webhook path** (Cloud Agents v1, Automations, generic webhook trigger-only), including how logs are read and how duplicate launches are avoided where the API allows.

**Verification:** Doc review of §2 provider table, §3 webhook examples, §4 adapter table, and [`/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/02-cursor.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/02-cursor.md); live-test plan at [`/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/14-cursor-live-test/README.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/14-cursor-live-test/README.md) (harness only; no live Cursor run on IA-1).

**AC-3:** The report defines **deep observability and tool logs**: journal-first capture, channel capabilities, `complete` / `unverified` / `incomplete` / `unavailable`, gaps, and what cannot be recovered.

**Verification:** Doc review of §5 in the main report; matrix in [`/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/07-tool-log-fidelity.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/07-tool-log-fidelity.md); standards in [`/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/08-observability-standards.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/08-observability-standards.md); delivery notes in [`/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/09-event-delivery.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/09-event-delivery.md).

**AC-4:** The report includes a **hosted-provider comparison** (launch, follow-up, cancel, webhooks, tool-log fidelity, verdict per provider).

**Verification:** Doc review of §2 table and per-provider internal reports [`01`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/01-current-architecture.md)–[`04`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/04-other-hosted-agents.md), [`03`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/03-anthropic-openai.md), [`05`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/05-remote-sandboxes.md).

**AC-5:** The report specifies a **phased rollout** (phase 0 through phase 6, paid Cursor test gates, exit criteria per phase).

**Verification:** Doc review of §7 in [`remote-agent-runners.md`](../remote-agent-runners.md).

**AC-6:** The report has an explicit **decisions section** for Yan (build-order and policy choices that change scope).

**Verification:** Doc review of §8 “Decisions for Yan” in [`remote-agent-runners.md`](../remote-agent-runners.md).

**AC-7:** Ten numbered **internal research reports** exist and the main document cross-links them; the deliverable states limits (no live providers on IA-1).

**Verification:** Presence of [`/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/01-current-architecture.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/01-current-architecture.md) through [`10-security-operations.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/10-security-operations.md); opening disclaimer in main report (repo `14807c7`, no live provider).

**AC-8:** **Adversarial reviews** were run against the deliverable; findings were incorporated and cited from the main report.

**Verification:** [`/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/12-review-facts.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/12-review-facts.md), [`/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/13-review-design.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/13-review-design.md); main report preamble links both reviews.

## QA ledger

| ID | Check | Type | Result | Evidence | Run date (Bahia) | By |
|---|---|---|---|---|---|---|
| QA-001 | Ten internal research reports (01–10) present | review | pass | [`internal/remote-runners/01-current-architecture.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/01-current-architecture.md) … [`10-security-operations.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/10-security-operations.md) | Dec 26, 2026 | agent |
| QA-002 | Main deliverable `remote-agent-runners.md` complete (§§1–8, appendix) | review | pass | [`docs/remote-agent-runners.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/docs/remote-agent-runners.md) | Dec 26, 2026 | agent |
| QA-003 | Fact adversarial review (`12-review-facts`) | review | pass | [`internal/remote-runners/12-review-facts.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/12-review-facts.md); cited in deliverable header | Dec 26, 2026 | agent |
| QA-004 | Design adversarial review (`13-review-design`) | review | pass | [`internal/remote-runners/13-review-design.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/13-review-design.md), [`13-review-design/run-output.txt`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/13-review-design/run-output.txt) | Dec 26, 2026 | agent |
| QA-005 | Interface smoke: 34 scenarios, all pass | integration | pass | [`11-interface/smoke.ts`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/11-interface/smoke.ts), [`11-interface/smoke-output.txt`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/11-interface/smoke-output.txt) (“34 passed, 0 failed”) | Dec 26, 2026 | agent |
| QA-006 | Interface sketch typecheck (strict TS 6.0.3) | static | pass | [`11-interface/smoke-output.txt`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/11-interface/smoke-output.txt) line 1; [`11-interface/types.test.ts`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/11-interface/types.test.ts) | Dec 26, 2026 | agent |
| QA-007 | Design-review scenario harness (pre-fix regressions documented) | integration | pass | [`13-review-design/scenarios.ts`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/13-review-design/scenarios.ts), [`13-review-design/run-output.txt`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/13-review-design/run-output.txt) | Dec 26, 2026 | agent |
| QA-008 | E2B / sandbox daemon journal proof (cuts + client kill) | integration | pass | [`05-proof/run-output.txt`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/05-proof/run-output.txt); summary in deliverable §5.4 | Dec 26, 2026 | agent |
| QA-009 | Reconciliation simulation (2000 seeds / case) | integration | pass | [`09-simulation/results.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/09-simulation/results.md), [`09-simulation/results.json`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/09-simulation/results.json) | Dec 26, 2026 | agent |
| QA-010 | Link and source checks (vendor docs, repo footnotes, internal cross-links) | review | pass | Fact review scope: live vendor docs and npm/source at `14807c7` ([`12-review-facts.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/12-review-facts.md)); per-cell sources in [`07-tool-log-fidelity.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/07-tool-log-fidelity.md); footnotes in deliverable appendix | Dec 26, 2026 | agent |
| QA-011 | Cursor paid live test harness dry-run (fake API, spend guard) | integration | pass | [`14-cursor-live-test/dry-run/output.txt`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/14-cursor-live-test/dry-run/output.txt) (INCONCLUSIVE measures; no network to Cursor) | Dec 26–27, 2026 | agent |
| QA-012 | **Live hosted providers** (Cursor, Claude, OpenAI, E2B, etc.) | integration | skip | Explicitly out of scope for IA-1: deliverable header; [`12-review-facts.md`](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/internal/remote-runners/12-review-facts.md) “No provider was called”; §8 “None has been run” for small paid tests | n/a | n/a |
| QA-013 | Repository CI / instruct-agents product tests for implementation | CI | planned | Deferred to phase 0+ child tasks (report §7 exit tests, e.g. existing 279 tests unchanged in phase 1) | n/a | n/a |

## Sign-off

- **Criteria met:** **all AC pass** for the IA-1 research deliverable (AC-1 through AC-8). Implementation acceptance lives on child engineering tasks aligned to report phases 0–6.
- **Open risks:**
  - Provider behaviour is documented and simulated, not measured live until approved paid tests (§7–8).
  - Cursor log window and payload limits are unknown until the gated Cursor live test runs.
  - Silent provider omission cannot be detected without a second source (report §5.5, simulation case J).
  - Yan decisions in §8 (paid test approval, incomplete-log policy, local tools on remote runs, sandbox ownership) remain product choices.
- **Yan sign-off:** pending until human accepts the research report.