import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  CLAUDE_ADAPTER_PACKAGE,
  CODEX_ADAPTER_PACKAGE,
  requiredVendorAdapterPackage,
} from "../../src/vendors/vendor-adapters.js";
import { Claude, Codex, Composer, Jev } from "../../src/runtime/vendors.js";

const packageJsonPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../package.json",
);

describe("optional vendor adapter packaging", () => {
  it("lists Claude and Codex adapters only as optional peers, not runtime dependencies", async () => {
    const manifest = JSON.parse(await readFile(packageJsonPath, "utf8")) as {
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
      peerDependenciesMeta?: Record<string, { optional?: boolean }>;
    };

    expect(manifest.dependencies?.[CLAUDE_ADAPTER_PACKAGE]).toBeUndefined();
    expect(manifest.dependencies?.[CODEX_ADAPTER_PACKAGE]).toBeUndefined();
    expect(manifest.peerDependencies?.[CLAUDE_ADAPTER_PACKAGE]).toBeDefined();
    expect(manifest.peerDependencies?.[CODEX_ADAPTER_PACKAGE]).toBeDefined();
    expect(
      manifest.peerDependenciesMeta?.[CLAUDE_ADAPTER_PACKAGE]?.optional,
    ).toBe(true);
    expect(
      manifest.peerDependenciesMeta?.[CODEX_ADAPTER_PACKAGE]?.optional,
    ).toBe(true);
  });

  it("maps built-in vendors to adapter package names for preflight checks", () => {
    expect(requiredVendorAdapterPackage(Composer.vendor)).toBeUndefined();
    expect(requiredVendorAdapterPackage(Jev.vendor)).toBeUndefined();
    expect(requiredVendorAdapterPackage(Claude.vendor)).toBe(
      CLAUDE_ADAPTER_PACKAGE,
    );
    expect(requiredVendorAdapterPackage(Codex.vendor)).toBe(
      CODEX_ADAPTER_PACKAGE,
    );
  });
});
