# Dependency security policy

Supply-chain controls for `@yannunes/instruct-agents` (runtime library + CI). Remediating known zod/ACP advisories is tracked separately (H11-128).

## Scope

| Surface      | What it covers                                               | Risk focus                                                                                  |
| ------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| **Runtime**  | `dependencies` published to npm and loaded by consumers      | Code execution / DoS in consumer apps; malicious or vulnerable transitive runtime deps      |
| **Dev / CI** | `devDependencies`, GitHub Actions, install lifecycle scripts | Compromised CI (token theft, poisoned artifacts), developer workstation risk, test-tool RCE |

Runtime findings are higher priority than CI-only findings. Dev advisories still gate PRs when they meet severity thresholds below, because CI holds repository and publish credentials.

## Severity thresholds

| Severity       | PR / `main` gate | Waiver                                                                  |
| -------------- | ---------------- | ----------------------------------------------------------------------- |
| **Critical**   | Fail             | Allowed only with advisory id, written reason, and **expiry ≤ 14 days** |
| **High**       | Fail             | Allowed with advisory id, reason, and **expiry ≤ 90 days**              |
| **Moderate**   | Fail             | Allowed with advisory id, reason, and **expiry ≤ 90 days**              |
| **Low / info** | Do not fail      | Track via Dependabot / periodic review; no waiver file required         |

Waivers live in:

- [`audit-ci.jsonc`](../audit-ci.jsonc) — primary gate used by `npm run security:audit` and CI
- [`osv-scanner.toml`](../osv-scanner.toml) — OSV-Scanner ignore list (same ids / reasons / expiry)

Expired waivers must be removed or renewed; CI fails once `expiry` / `effectiveUntil` passes.

## Update cadence

- **PR gate:** every pull request and every push to `main` runs the full-lockfile audit job.
- **Routine bumps:** weekly Dependabot for npm (see [Dependabot](#dependabot) below); merge promptly for high/critical.
- **Baseline refresh:** re-record an audit snapshot under `docs/security/` at least when cutting a release, or when waivers change.
- **Publish path:** optional production-subgraph check (`npm run security:audit:prod`) runs in CI before we treat the tree as releasable.

## Dependabot

[`.github/dependabot.yml`](../.github/dependabot.yml) configures **version updates** (scheduled bumps). **Security updates** are separate: when a new advisory affects the lockfile, GitHub can open remediation PRs outside the weekly schedule.

**Org / repo prerequisites** (Settings → **Code security and analysis**; org defaults may apply to all repos):

| Setting                         | Purpose                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------- |
| **Dependency graph**            | Required baseline for alerts and update PRs                                   |
| **Dependabot alerts**           | Vulnerability alerts on dependencies (vulnerability alerts)                   |
| **Dependabot security updates** | Automated security fix PRs when a fix is available (automated security fixes) |

Without alerts + security updates enabled at the org level, this repo still gets weekly version-update PRs from `dependabot.yml`, but you will not get automatic security-only PRs when new CVEs land between schedules. Maintainers should confirm all three are on before relying on Dependabot for advisory triage.

### Version updates (`dependabot.yml`)

|                  |                                                                                                                                                                                                          |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Schedule**     | Weekly, Monday **09:00** `America/Sao_Paulo`                                                                                                                                                             |
| **Ecosystem**    | `npm` at repo root (`directory: "/"`)                                                                                                                                                                    |
| **Dev group**    | One PR (`dev-dependencies`) for **patch + minor** bumps to eslint, `@eslint/*`, typescript-eslint, prettier, vitest, typescript, `@types/*`                                                              |
| **Runtime**      | `zod` and `@agentclientprotocol/*` are **not** in the dev group — Dependabot opens **one PR per package**                                                                                                |
| **Majors (dev)** | Ungrouped (separate PRs) so toolchain breaks get focused review                                                                                                                                          |
| **TypeScript 7** | **Ignored** in `dependabot.yml` (`7.*`) until `typescript-eslint` supports TS 7 — track re-upgrade in [issue #30](https://github.com/midyan/instruct-agents/issues/30) (after closing Dependabot PR #22) |
| **Actions**      | Not managed by Dependabot here — workflows use SHA pins (see version-pinning rules)                                                                                                                      |

### Review rules

1. **Runtime PRs:** read release notes (ACP often pulls large transitive changes); run `npm ci && npm run verify` before merge. Never merge `claude-agent-acp` / nested `zod` bumps without verify.
2. **Dev group PRs:** confirm CI (including the security audit job) is green; spot-check the package list so no runtime dep slipped in.
3. If a Dependabot PR fails the audit gate, fix the advisory or add a dated waiver per the severity thresholds above — do not auto-merge.
4. **Security-update PRs:** treat like any other dependency PR — same review rules and CI gates; merge promptly for high/critical when CI is green.
5. Activity: GitHub → **Insights → Dependency graph → Dependabot** (first version-update job may take up to ~24h after `dependabot.yml` merges; security-update PRs appear when GitHub matches a new advisory).

## Version-pinning rules

| Target                  | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **npm direct deps**     | Prefer caret ranges in `package.json` as today; **always** commit `package-lock.json`. Installs in CI and release jobs use the lockfile only.                                                                                                                                                                                                                                                                                                                                                    |
| **Nested / transitive** | Do not hand-edit the lockfile except via `npm install` / `npm update` / `npm audit fix` locally; review lockfile diffs in PRs. After regenerating `package-lock.json` (e.g. release merge conflicts), run `npm run security:audit` before pushing — a fresh resolve can pull **critical** `cross-spawn` 7.0.x ([GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)), which failed [CI run 46890944674](https://github.com/midyan/instruct-agents/actions/runs/46890944674). |
| **npm overrides**       | `cross-spawn` is pinned to `^7.1.0` in `package.json` `overrides` so transitive eslint/vitest paths cannot resolve vulnerable 7.0.x again.                                                                                                                                                                                                                                                                                                                                                       |
| **GitHub Actions**      | Pin third-party actions to an **immutable full commit SHA**, with a trailing comment naming the tag (e.g. `# v4.4.0`).                                                                                                                                                                                                                                                                                                                                                                           |
| **audit-ci CLI**        | Pin the exact version invoked by `security:audit` scripts (currently `7.1.0`).                                                                                                                                                                                                                                                                                                                                                                                                                   |

## CI install rules

1. **Workflows must use `npm ci` only** — never `npm install` (avoids lockfile drift and surprising resolution).
2. Prefer **`npm ci --ignore-scripts`** on CI jobs so compromised `postinstall` scripts cannot run while `GITHUB_TOKEN` is present.
3. Lifecycle scripts currently required by the lockfile: **`esbuild`** (binary fetch) and **`fsevents`** (optional, macOS). On GitHub-hosted Ubuntu runners, platform optional packages (`@esbuild/linux-*`) install without running those scripts, so lint / typecheck / test / build jobs use `--ignore-scripts`.
4. **Release is two jobs:** `build` installs, runs `verify`, lockfile audits, consumer install audit, and `npm pack`, then uploads the tarball. `publish` (GitHub Environment `npm-publish`, OIDC / trusted publishing) downloads that artifact and runs **only** `npm publish <tarball> --provenance --ignore-scripts`. No repo scripts, `npx`, or dev dependencies run while `id-token: write` is granted.
5. If a future dependency **requires** install scripts on Linux CI:
   - Document the package and script here.
   - Use full `npm ci` only in jobs with **minimal `permissions:`** and **no publish OIDC / registry auth**, **or** justify an exception in this file.

## Vulnerability gate (CI)

After `npm ci --ignore-scripts` on PRs and `main`:

1. **`npm run security:audit`** — `audit-ci` against the **full** lockfile (includes `devDependencies`). Fails on **moderate+** unless allowlisted with expiry.
2. **`npm run security:audit:prod`** — same tool with `--skip-dev` (production subgraph; useful before publish).
3. **OSV-Scanner** — scans `package-lock.json` with `osv-scanner.toml` waivers; fails on non-ignored findings.

`npm audit` output is supplemental for humans; the merge gate is audit-ci + OSV-Scanner.

Locally:

```bash
npm run security:audit
npm run security:audit:prod   # optional
```

## Secrets reachable from CI (threat model)

| Secret / token                    | Where                                                        | Capabilities if stolen                                                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`GITHUB_TOKEN`** (default)      | All workflows (job token)                                    | Scoped by job `permissions:`. PR CI is **`contents: read` only**. `version-and-release.yml` uses **`contents: write`** only on `bump` and `github-release` jobs (no npm OIDC there).                  |
| **npm OIDC (trusted publishing)** | `publish` job in `publish.yml` and `version-and-release.yml` | Publishes `@yannunes/instruct-agents` via the `npm-publish` environment. **Not** available to fork PR workflows. Legacy `NPM_TOKEN` must be removed after [setup](./npm-trusted-publishing-setup.md). |
| **No other repo secrets**         | —                                                            | No cloud keys, signing keys, or extra PATs are referenced by workflows today.                                                                                                                         |

Hardening: split build/publish jobs, `audit-ci` from the lockfile (not `npx`), `npm run security:workflows` in CI, SHA-pinned actions, `persist-credentials: false` on build checkouts, fork guards on `workflow_run`, tag/GitHub Release only after npm publish succeeds.

## Baseline inventory (direct dependencies)

Snapshot date: **2026-12-26**. Resolved versions come from the committed lockfile.

### `dependencies` (runtime)

| Package                                 | Purpose                                                 | Resolved (lockfile) |
| --------------------------------------- | ------------------------------------------------------- | ------------------- |
| `@agentclientprotocol/sdk`              | ACP protocol types/client shared by vendor adapters     | `2.15.0`            |
| `@agentclientprotocol/claude-agent-acp` | Claude vendor ACP adapter (optional peer; dev in repo)  | `0.119.2`           |
| `@agentclientprotocol/codex-acp`        | Codex vendor ACP adapter (optional peer; dev in repo)   | `2.16.1`            |
| `zod`                                   | Public structured-output schemas and runtime validation | `4.6.7`             |

**ACP / zod overlap:** the library depends on `zod` directly (public API) and also gets it through `@agentclientprotocol/*`. The lockfile dedupes to a single `zod@4.6.7` (≥ 4.6.6, clears [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)) and a single `@agentclientprotocol/sdk@2.15.0`, the exact version `claude-agent-acp@0.118.1` pins.

**Consumer tree:** `.npmrc` sets `legacy-peer-deps=true` for contributor installs. CI runs **`npm run security:audit:consumer`**, which packs the built package, installs it in a clean directory with default npm peer resolution (no `legacy-peer-deps`), asserts `@anthropic-ai/sdk` and `@modelcontextprotocol/sdk` are present, and gates on `audit-ci` against that lockfile.

### `devDependencies` (CI / contributors)

| Package                                     | Purpose                    |
| ------------------------------------------- | -------------------------- |
| `typescript`                                | Typecheck and `dist/` emit |
| `@types/node`                               | Node.js typings            |
| `eslint`, `@eslint/js`, `typescript-eslint` | Lint                       |
| `prettier`                                  | Format check / write       |
| `vitest`                                    | Unit tests                 |
| `vite`                                      | Required peer of `vitest`  |

## Related artifacts

- Audit snapshots: [`docs/security/audit-snapshot-2026-12-26.md`](./security/audit-snapshot-2026-12-26.md) (current), [`docs/security/audit-snapshot-2026-11-19.md`](./security/audit-snapshot-2026-11-19.md), [`docs/security/audit-snapshot-2026-11-18.md`](./security/audit-snapshot-2026-11-18.md) (H11-124 baseline)
- Allowlist: [`audit-ci.jsonc`](../audit-ci.jsonc), [`osv-scanner.toml`](../osv-scanner.toml)
- Dependabot: [`.github/dependabot.yml`](../.github/dependabot.yml)
