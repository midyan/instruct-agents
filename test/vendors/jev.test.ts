import { unlinkSync, writeFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { JevAcpShimUnavailableError } from "../../src/runtime/errors.js";
import { Jev } from "../../src/runtime/vendors.js";
import * as resolvePackageBin from "../../src/vendors/resolve-package-bin.js";
import {
  JEV_MODEL_ENV,
  JEV_SESSION_CONFIG_ENV,
  buildJevSessionConfig,
  resolveJevProcess,
} from "../../src/vendors/index.js";

const RESPONSE_OPTIONS = ["implement", "review_only", "escalate"] as const;

describe("buildJevSessionConfig", () => {
  it("includes model and responseOptions", () => {
    expect(
      buildJevSessionConfig({
        model: Jev.model.v1,
        responseOptions: RESPONSE_OPTIONS,
      }),
    ).toEqual({
      model: Jev.model.v1,
      responseOptions: ["implement", "review_only", "escalate"],
    });
  });

  it("throws when responseOptions are missing", () => {
    expect(() =>
      buildJevSessionConfig({
        model: Jev.model.fast,
      }),
    ).toThrow(/responseOptions/);
  });

  it("rejects duplicate responseOptions", () => {
    expect(() =>
      buildJevSessionConfig({
        model: Jev.model.fast,
        responseOptions: ["a", "a"],
      }),
    ).toThrow(/duplicate/);
  });
});

describe("resolveJevProcess", () => {
  it("throws JevAcpShimUnavailableError when the shim asset is missing", () => {
    const pathSpy = vi
      .spyOn(resolvePackageBin, "resolveModuleRelativePath")
      .mockReturnValue("/tmp/missing-jev-acp-shim.mjs");

    expect(() =>
      resolveJevProcess({
        model: Jev.model.v1,
        responseOptions: RESPONSE_OPTIONS,
      }),
    ).toThrow(JevAcpShimUnavailableError);

    pathSpy.mockRestore();
  });

  it("wires model and session config when the shim path exists", () => {
    const shim = "/tmp/jev-acp-shim.mjs";
    writeFileSync(shim, "// fixture");
    const pathSpy = vi
      .spyOn(resolvePackageBin, "resolveModuleRelativePath")
      .mockReturnValue(shim);

    const resolved = resolveJevProcess({
      model: Jev.model.v1,
      responseOptions: RESPONSE_OPTIONS,
    });

    expect(resolved.command).toBe(process.execPath);
    expect(resolved.args).toEqual([shim]);
    expect(resolved.env?.[JEV_MODEL_ENV]).toBe(Jev.model.v1);
    expect(JSON.parse(resolved.env?.[JEV_SESSION_CONFIG_ENV] ?? "{}")).toEqual({
      model: Jev.model.v1,
      responseOptions: ["implement", "review_only", "escalate"],
    });

    pathSpy.mockRestore();
    unlinkSync(shim);
  });
});
