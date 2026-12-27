import { execFileSync } from "node:child_process";

import { describe, expect, it, vi } from "vitest";

import {
  isProcessAlive,
  killProcessGroup,
} from "../../src/runtime/process-group.js";

describe("process-group", () => {
  it("reports the current process as alive", () => {
    expect(isProcessAlive(process.pid)).toBe(true);
  });

  it("reports missing processes as not alive", () => {
    expect(isProcessAlive(9_999_999)).toBe(false);
  });

  it("ignores kill errors for missing process groups", () => {
    expect(() => killProcessGroup(9_999_999, "SIGKILL")).not.toThrow();
  });

  it("returns after a successful group kill", () => {
    const killSpy = vi.spyOn(process, "kill").mockReturnValue(true);

    killProcessGroup(500, "SIGTERM");

    expect(killSpy).toHaveBeenCalledOnce();
    expect(killSpy).toHaveBeenCalledWith(-500, "SIGTERM");
    killSpy.mockRestore();
  });

  it("ignores errors when both group and pid kills fail", () => {
    const killSpy = vi.spyOn(process, "kill").mockImplementation(() => {
      throw new Error("gone");
    });

    expect(() => killProcessGroup(502, "SIGTERM")).not.toThrow();
    killSpy.mockRestore();
  });

  it("falls back to direct pid kill when group kill fails", () => {
    const killSpy = vi.spyOn(process, "kill").mockImplementation((pid) => {
      if (pid === -500) {
        throw new Error("no such process group");
      }

      return true;
    });

    killProcessGroup(500, "SIGTERM");

    expect(killSpy).toHaveBeenCalledWith(-500, "SIGTERM");
    expect(killSpy).toHaveBeenCalledWith(500, "SIGTERM");
    killSpy.mockRestore();
  });

  const ownGroup = Number(
    execFileSync("ps", ["-o", "pgid=", "-p", String(process.pid)], {
      encoding: "utf8",
    }),
  );

  it.each([
    ["0", 0],
    ["1", 1],
    ["-1", -1],
    ["a negative pid", -500],
    ["a fraction", 1.5],
    ["NaN", Number.NaN],
    ["a missing pid", undefined as unknown as number],
    ["the host's pid", process.pid],
    ["the host's process group", ownGroup],
  ])("never signals %s", (_name, pgid) => {
    const killSpy = vi.spyOn(process, "kill").mockReturnValue(true);

    try {
      killProcessGroup(pgid, "SIGKILL");
      expect(killSpy).not.toHaveBeenCalled();
    } finally {
      killSpy.mockRestore();
    }
  });

  it("finds the host's process group on systems without /proc", async () => {
    const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
    const killSpy = vi.spyOn(process, "kill").mockReturnValue(true);
    Object.defineProperty(process, "platform", {
      ...platform,
      value: "darwin",
    });
    vi.resetModules();

    try {
      const fresh = await import("../../src/runtime/process-group.js");
      fresh.killProcessGroup(ownGroup, "SIGKILL");
      expect(killSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(process, "platform", platform);
      killSpy.mockRestore();
    }
  });

  it.each([0, -1, -500, Number.NaN])(
    "does not report %s as a live process",
    (pid) => {
      const killSpy = vi.spyOn(process, "kill").mockReturnValue(true);

      try {
        expect(isProcessAlive(pid)).toBe(false);
        expect(killSpy).not.toHaveBeenCalled();
      } finally {
        killSpy.mockRestore();
      }
    },
  );
});
