import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

describe("version-and-release ordering", () => {
  it("runs publish before github-release and after build", () => {
    const yaml = readFileSync(
      join(
        import.meta.dirname,
        "../../.github/workflows/version-and-release.yml",
      ),
      "utf8",
    );
    const publishIdx = yaml.indexOf("\n  publish:");
    const releaseIdx = yaml.indexOf("\n  github-release:");
    const buildIdx = yaml.indexOf("\n  build:");
    expect(publishIdx).toBeGreaterThan(buildIdx);
    expect(releaseIdx).toBeGreaterThan(publishIdx);
    expect(yaml).toMatch(/needs:\s*\[bump,\s*publish\]/);
  });
});
