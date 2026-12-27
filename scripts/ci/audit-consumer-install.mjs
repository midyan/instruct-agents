#!/usr/bin/env node
/**
 * Installs the packed tarball the way consumers do (default npm, peers resolved)
 * and runs audit-ci against that lockfile.
 */

import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  listLockfilePackageNames,
  missingConsumerPeers,
} from "./consumer-audit-peers.mjs";
import { runCommand } from "./run-command.mjs";

const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));

async function main() {
  const packDir = await mkdtemp(join(tmpdir(), "ia-pack-"));
  const installRoot = await mkdtemp(join(tmpdir(), "ia-consumer-"));

  try {
    await runCommand({
      command: "npm",
      args: ["run", "build"],
      cwd: repoRoot,
    });

    const packResult = await runCommand({
      command: "npm",
      args: ["pack", "--pack-destination", packDir, "--ignore-scripts"],
      cwd: repoRoot,
    });
    const tgzName = packResult.stdout.trim().split("\n").filter(Boolean).at(-1);
    if (!tgzName) {
      throw new Error("npm pack did not print tarball name");
    }
    const tgzPath = join(packDir, tgzName);
    const tarballBytes = await readFile(tgzPath);
    const digest = createHash("sha512").update(tarballBytes).digest("hex");
    console.log(`Consumer audit tarball: ${tgzName} sha512=${digest}`);

    await mkdir(installRoot, { recursive: true });
    await runCommand({
      command: "npm",
      args: ["init", "-y"],
      cwd: installRoot,
    });

    // Default npm (no legacy-peer-deps): typical Claude consumers also install
    // @anthropic-ai/claude-agent-sdk, which pulls @anthropic-ai/sdk peers.
    const consumerEnv = {
      ...process.env,
      npm_config_legacy_peer_deps: "false",
      NPM_CONFIG_LEGACY_PEER_DEPS: "false",
    };
    await runCommand({
      command: "npm",
      args: [
        "install",
        tgzPath,
        "@anthropic-ai/claude-agent-sdk",
        "@anthropic-ai/sdk",
        "@modelcontextprotocol/sdk",
      ],
      cwd: installRoot,
      env: consumerEnv,
    });

    const lockPath = join(installRoot, "package-lock.json");
    const lock = JSON.parse(await readFile(lockPath, "utf8"));
    const packageNames = listLockfilePackageNames(lock);
    const missing = missingConsumerPeers(packageNames);
    if (missing.length > 0) {
      throw new Error(
        `Consumer install did not resolve: ${missing.join(", ")}; peer audit gap remains`,
      );
    }

    await runCommand({
      command: join(repoRoot, "node_modules", ".bin", "audit-ci"),
      args: ["--config", join(repoRoot, "audit-ci.jsonc")],
      cwd: installRoot,
      env: consumerEnv,
    });

    console.log(
      `Consumer install audit passed (${packageNames.size} packages in lockfile)`,
    );
  } finally {
    await rm(packDir, { recursive: true, force: true });
    await rm(installRoot, { recursive: true, force: true });
  }
}

await main();
