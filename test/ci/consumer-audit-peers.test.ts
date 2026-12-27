import { describe, expect, it } from "vitest";

import { runCommand } from "../../src/shared/command.js";

const repoRoot = new URL("../..", import.meta.url).pathname;

describe("consumer audit peer coverage", () => {
  it("fails when Claude peer packages are absent from the consumer lockfile", async () => {
    const result = await runCommand({
      command: "node",
      args: [
        "-e",
        `import { listLockfilePackageNames, missingConsumerPeers } from './scripts/ci/consumer-audit-peers.mjs';
const names = listLockfilePackageNames({ packages: { '': { name: 'demo' }, 'node_modules/zod': { name: 'zod' } } });
console.log(JSON.stringify(missingConsumerPeers(names)));`,
      ],
      cwd: repoRoot,
    });
    expect(JSON.parse(result.stdout)).toEqual([
      "@anthropic-ai/sdk",
      "@modelcontextprotocol/sdk",
    ]);
  });

  it("passes when the consumer lockfile includes required peers", async () => {
    const result = await runCommand({
      command: "node",
      args: [
        "-e",
        `import { listLockfilePackageNames, missingConsumerPeers } from './scripts/ci/consumer-audit-peers.mjs';
const names = listLockfilePackageNames({
  packages: {
    'node_modules/@anthropic-ai/sdk': { name: '@anthropic-ai/sdk' },
    'node_modules/@modelcontextprotocol/sdk': { name: '@modelcontextprotocol/sdk' },
  },
});
console.log(JSON.stringify(missingConsumerPeers(names)));`,
      ],
      cwd: repoRoot,
    });
    expect(JSON.parse(result.stdout)).toEqual([]);
  });
});
