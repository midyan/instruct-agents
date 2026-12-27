# Acceptance criteria and QA ledger (schema)

Each ticket or merged PR has one file in this folder: `IA-<n>-<slug>.md` or `PR-<number>.md` when the PR is the primary deliverable.

## Sections (required)

### Scope

One paragraph: what ships, what is out of scope, link to PR or parent task.

### Acceptance criteria

Numbered list. Each item must be **testable** (pass/fail, not vague). Use MUST/SHOULD only when normative; prefer plain "Done when …".

- **AC-n:** statement  
  **Verification:** how we know (automated test name, CI job, manual step, doc review)

### QA ledger

Table of every check run or planned. Retroactive entries cite evidence (test file:line, CI run URL, commit SHA, Project store path when evidence is not in this repo).

| ID     | Check | Type                                                    | Result                          | Evidence     | Run date (Bahia) | By             |
| ------ | ----- | ------------------------------------------------------- | ------------------------------- | ------------ | ---------------- | -------------- |
| QA-001 | …     | unit \| integration \| manual \| CI \| review \| static | pass \| fail \| skip \| planned | link or path | …                | agent \| human |

**Result legend:** `planned` = not run yet (queued/future work). Never mark pass without evidence.

### Sign-off

- **Criteria met:** all AC pass / partial (list open AC) / n/a (research-only)
- **Open risks:** bullet list
- **Yan sign-off:** pending until human accepts (optional checkbox in doc)

## Index

Master list: [project-qa-index.md](./project-qa-index.md)
