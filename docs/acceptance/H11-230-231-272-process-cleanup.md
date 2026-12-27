# H11-230, H11-231, H11-272 — Process cleanup and orphans

Closes security-audit lifecycle gaps on `development`. Builds on [#63](https://github.com/midyan/instruct-agents/pull/63) (failed-start shutdown) and [#61](https://github.com/midyan/instruct-agents/pull/61) (abort before start). This PR adds H11-272 (SIGHUP, `runCommand` timeouts) and hardens abort-during-`ready`.

## QA pointers (project store)

Checklists: `H11-230.md`, `H11-231.md`, `H11-272.md` — run id `qa-20261227-w13`.
