#!/usr/bin/env node

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  checkVersionReleaseForkGuards,
  checkWorkflowSecretsPolicy,
} from "./workflow-secrets-policy.mjs";

const workflowDir = join(
  fileURLToPath(new URL("../..", import.meta.url)),
  ".github",
  "workflows",
);

const files = readdirSync(workflowDir).filter((f) => f.endsWith(".yml"));
let failed = false;

for (const file of files) {
  const yaml = readFileSync(join(workflowDir, file), "utf8");
  const policy = checkWorkflowSecretsPolicy(yaml);
  if (!policy.ok) {
    failed = true;
    console.error(`\n${file}: workflow secrets policy violations:`);
    for (const v of policy.violations) {
      console.error(`  - ${v}`);
    }
  }
  const fork = checkVersionReleaseForkGuards(yaml);
  if (!fork.ok) {
    failed = true;
    console.error(`\n${file}: fork / release guard violations:`);
    for (const v of fork.violations) {
      console.error(`  - ${v}`);
    }
  }
}

if (failed) {
  process.exit(1);
}
console.log(`Workflow policy OK (${files.length} files)`);
