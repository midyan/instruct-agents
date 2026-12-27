import { describe, expect, it } from "vitest";
import { z } from "zod";

import { Jev } from "../../src/runtime/vendors.js";
import { JEV_BASE_URL_ENV } from "../../src/vendors/index.js";
import { resolveAgentProcess } from "../../src/runtime/resolve-agent-process.js";

describe("resolveAgentProcess env forwarding", () => {
  it("validates vendor env from run options before spawn", () => {
    expect(() =>
      resolveAgentProcess(
        {
          vendor: Jev.vendor,
          model: Jev.model.fast,
          cwd: process.cwd(),
          responseSchema: z.object({ next: z.string() }),
          responseOptions: ["implement"],
        },
        {
          env: { [JEV_BASE_URL_ENV]: "https://user:secret@bad host:99999" },
        },
      ),
    ).toThrow(/JEV_BASE_URL must be a valid https URL/);
  });
});
