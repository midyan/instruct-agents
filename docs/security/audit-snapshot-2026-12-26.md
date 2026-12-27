# npm audit / OSV snapshot — 2026-12-26

Recorded after removing `nanoid` and the four waivers whose advisories are already fixed.

## Summary

| Scope                                                              | Result                                       |
| ------------------------------------------------------------------ | -------------------------------------------- |
| Full lockfile (`npm audit`)                                        | **0** vulnerabilities, 190 lockfile packages |
| Production subgraph (`npm audit --omit=dev`)                       | **0** vulnerabilities, 40 lockfile packages  |
| Consumer install (packed tarball in an empty project, `npm audit`) | **0** vulnerabilities                        |
| Waivers                                                            | None                                         |

The consumer install is larger than the production subgraph because `.npmrc` sets `legacy-peer-deps=true` here; see [dependency-security.md](../dependency-security.md#baseline-inventory-direct-dependencies).

## Waivers removed

All four were dev-only, and the lockfile already resolves fixed versions.

| ID                                                                       | Package          | Fixed in | Resolved |
| ------------------------------------------------------------------------ | ---------------- | -------- | -------- |
| [GHSA-qxg6-89mg-rqv8](https://github.com/advisories/GHSA-qxg6-89mg-rqv8) | `@vitest/mocker` | 5.0.3    | 5.1.2    |
| [GHSA-xp26-3454-mjgp](https://github.com/advisories/GHSA-xp26-3454-mjgp) | `@vitest/mocker` | 5.0.3    | 5.1.2    |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | `minimatch`      | 11.0.1   | 11.0.26  |
| [GHSA-8g5g-mxqh-grgj](https://github.com/advisories/GHSA-8g5g-mxqh-grgj) | `vite`           | 6.4.5    | 8.4.4    |
