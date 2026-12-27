# npm trusted publishing setup (maintainers)

Code changes for [H11-238](https://linear.app/h11-tech/issue/H11-238) land in the repository first. **Yan** must complete these org/registry steps before the next automated release can publish without `NPM_TOKEN`.

## GitHub

1. **Environment `npm-publish`** (Settings → Environments):
   - Deployment branches: `main` and tags matching `v*`.
   - No required reviewers (releases stay automated after merge to `main`).
   - Do **not** attach environment secrets — OIDC replaces the token.

2. **Delete** repository secret `NPM_TOKEN` after npm trusted publishing is active.

## npmjs.com

1. Package **@yannunes/instruct-agents** → **Publishing access** → **Trusted publishing**.
2. Link GitHub repo `midyan/instruct-agents`, workflow file(s):
   - `.github/workflows/version-and-release.yml` (job `publish`)
   - `.github/workflows/publish.yml` (job `publish`)
3. Environment name: `npm-publish` (must match the workflow `environment:` value).
4. Revoke the legacy granular publish token that backed `NPM_TOKEN`.

## Verify

After setup, trigger a release on `main` or re-run **Publish to npm** with an existing tag. The published version should show **provenance** on npm and must not require `NPM_TOKEN` in the workflow log.
