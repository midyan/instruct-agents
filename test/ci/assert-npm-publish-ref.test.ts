import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { runCommand } from "../../src/shared/command.js";
import { initGitRepo, writeTrackedFile } from "../helpers/git-repo.js";

const cases = [
  { ref: "main", ok: false },
  { ref: "refs/heads/main", ok: false },
  { ref: "deadbeef", ok: false },
  { ref: "v9.9.9", ok: false },
];

describe("assert-npm-publish-ref", () => {
  let repoDir = "";

  afterEach(async () => {
    repoDir = "";
  });

  it("rejects branch names, SHAs and version mismatches", async () => {
    repoDir = await mkdtemp(join(tmpdir(), "ia-publish-ref-"));
    await initGitRepo(repoDir);
    await writeTrackedFile(
      repoDir,
      "package.json",
      JSON.stringify({ name: "@yannunes/instruct-agents", version: "1.2.3" }),
    );
    await runCommand({
      command: "git",
      args: ["add", "package.json"],
      cwd: repoDir,
    });
    await runCommand({
      command: "git",
      args: ["commit", "-m", "pkg"],
      cwd: repoDir,
    });
    await runCommand({
      command: "git",
      args: ["tag", "v1.2.3"],
      cwd: repoDir,
    });
    await runCommand({
      command: "git",
      args: ["remote", "add", "origin", `file://${repoDir}`],
      cwd: repoDir,
    });
    await runCommand({
      command: "git",
      args: ["push", "-u", "origin", "main", "--tags"],
      cwd: repoDir,
    });

    const scriptPath = join(
      import.meta.dirname,
      "../../scripts/ci/assert-npm-publish-ref.mjs",
    );

    for (const { ref, ok } of cases) {
      const result = await runCommand({
        command: "node",
        args: [scriptPath, "--ref", ref],
        cwd: repoDir,
        allowFailure: true,
      });
      expect(result.exitCode === 0, ref).toBe(ok);
    }

    const good = await runCommand({
      command: "node",
      args: [scriptPath, "--ref", "v1.2.3"],
      cwd: repoDir,
    });
    expect(good.exitCode).toBe(0);
  });
});
