# Remote runners (Phase 1)

Structured agents can run on this machine (default) or on a hosted runner via `run`, `launch`, and `attach`. The API lives in `@yannunes/instruct-agents` under `src/runner/`. Design background: [Remote runners research](acceptance/IA-1-remote-runners-research.md) and the Project store copy of [remote-agent-runners.md](/cursor/stores/bc-01a2b4e4-2f9f-77ec-9918-98c2f98fcfa4/docs/remote-agent-runners.md) (§8 decisions).

## §8 defaults (Yan, Dec 2026)

| Topic                           | Default                                                                          | Strict / disk opt-in                                                                                                                                                                                                                                                                              |
| ------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Incomplete logs                 | **`onIncompleteLogs: "warn"`** — run still returns; emitted warning lists losses | **`"throw"`** — `IncompleteLogsError` carries the `RunOutcome` so paid work is not thrown away silently                                                                                                                                                                                           |
| Log requirements                | **`requireLogs` unset** — no preflight check                                     | Set per channel, e.g. `requireLogs: { tool_calls: "no_silent_loss" }` before launch when you need the runner to promise flagged losses (Cursor may still refuse until the paid live test clears silent-failure gaps)                                                                              |
| Raw journal on disk             | **Off** — in-memory `MemoryStore`                                                | **`persistRawJournal: true`** (optional `persistRawJournalDir`) or pass a custom `FileRunStore` as `store`. Journal lines are written **after redaction** (secrets stripped before save; see design doc §5–6). Required for `launch` / `attach` across processes unless you pass a shared `store` |
| Local-only MCP / tools on cloud | **`cursorCloud` refuses** at preflight — stdio MCP, `localhost`, and private IPs | Use a public HTTPS MCP URL, or run locally without `runner`                                                                                                                                                                                                                                       |

## Quick examples

Warn by default (no extra options):

```ts
const outcome = await agent.run(input, { runner: cursor, commit });
if (outcome.logs.overall !== "complete") {
  console.warn(outcome.logs.lost);
}
```

Strict logs before spend:

```ts
await agent.run(input, {
  runner: cursor,
  commit,
  requireLogs: { tool_calls: "available" },
  onIncompleteLogs: "throw",
});
```

Persist journal for recovery or attach:

```ts
await agent.run(input, {
  runner: cursor,
  commit,
  persistRawJournal: true,
});
```

## Exports

- **Runners:** `cursorCloud`, `cursorAutomation`, `webhookTrigger`, `claudeManaged`, `acpRunner`, `localAgentRunner`
- **Core:** `runnable`, `MemoryStore`, `FileRunStore`, `defaultFileRunStore`, `remoteMcpProblems`, `IncompleteLogsError`
- **Agents:** `defineStructuredAgent` agents also expose `run` / `launch` / `attach` (in-memory store unless you pass options on each call)

Contract tests: `test/runner/contract-scenarios.test.ts`, `test/runner/contract.test.ts`, `test/runner/section8-defaults.test.ts`. Acceptance pack: [IA-11-section8-defaults.md](acceptance/IA-11-section8-defaults.md).
