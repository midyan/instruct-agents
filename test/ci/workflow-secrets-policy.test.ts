import { readFileSync, writeFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { runCommand } from "../../src/shared/command.js";

const fixtureDir = join(import.meta.dirname, "../fixtures/release-workflows");
const workflowDir = join(import.meta.dirname, "../../.github/workflows");
const repoRoot = join(import.meta.dirname, "../..");

async function policyCheck(yaml: string) {
  const dir = mkdtempSync(join(tmpdir(), "ia-policy-"));
  const path = join(dir, "workflow.yml");
  writeFileSync(path, yaml, "utf8");
  return runCommand({
    command: "node",
    args: [
      "-e",
      `import { readFileSync } from 'node:fs';
import { checkWorkflowSecretsPolicy, checkVersionReleaseForkGuards } from './scripts/ci/workflow-secrets-policy.mjs';
const yaml = readFileSync(process.argv[1], 'utf8');
const policy = checkWorkflowSecretsPolicy(yaml);
const fork = checkVersionReleaseForkGuards(yaml);
process.stdout.write(JSON.stringify({ policy, fork }));`,
      path,
    ],
    cwd: repoRoot,
  });
}

describe("workflow secrets policy", () => {
  it("rejects pre-fix release workflows that mixed publish credentials with verify", async () => {
    const beforeVersion = readFileSync(
      join(fixtureDir, "version-and-release-before.yml"),
      "utf8",
    );
    const beforePublish = readFileSync(
      join(fixtureDir, "publish-before.yml"),
      "utf8",
    );
    const v = JSON.parse((await policyCheck(beforeVersion)).stdout);
    const p = JSON.parse((await policyCheck(beforePublish)).stdout);
    expect(v.policy.ok).toBe(false);
    expect(p.policy.ok).toBe(false);
  });

  it("accepts current workflow files", async () => {
    for (const file of [
      "ci.yml",
      "publish.yml",
      "version-and-release.yml",
    ] as const) {
      const yaml = readFileSync(join(workflowDir, file), "utf8");
      const { policy, fork } = JSON.parse((await policyCheck(yaml)).stdout);
      expect(policy.ok, file).toBe(true);
      if (file === "version-and-release.yml") {
        expect(fork.ok, file).toBe(true);
      }
    }
  });

  it("rejects version-and-release without fork guards (regression)", async () => {
    const before = readFileSync(
      join(fixtureDir, "version-and-release-before.yml"),
      "utf8",
    );
    const { fork } = JSON.parse((await policyCheck(before)).stdout);
    expect(fork.ok).toBe(false);
  });
});
