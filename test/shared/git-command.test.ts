import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { GIT_SAFE_CONFIG_ARGS } from "../../src/shared/git-command.js";

const SHARED_DIR = join(import.meta.dirname, "../../src/shared");

describe("git command safety", () => {
  it("defines fsmonitor and hooksPath overrides", () => {
    expect(GIT_SAFE_CONFIG_ARGS).toEqual([
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=/dev/null",
    ]);
  });

  it.each(["git.ts", "worktree.ts"])(
    "%s delegates git subprocesses to runGitCommand",
    (fileName) => {
      const source = readFileSync(join(SHARED_DIR, fileName), "utf8");
      expect(source).toContain("runGitCommand");
      expect(source).not.toMatch(/command:\s*"git"/);
    },
  );
});
