import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  BUILTIN_VENDOR_CREDENTIAL_KEYS,
  mergeAgentSpawnEnv,
} from "../../src/runtime/spawn-env.js";
import { z } from "zod";

import { Composer, defineStructuredAgent } from "../../src/runtime/index.js";
import { fixturePath } from "../helpers/fixtures.js";

describe("mergeAgentSpawnEnv", () => {
  const previous = { ...process.env };

  beforeEach(() => {
    process.env.PATH = "/bin";
    process.env.ANTHROPIC_API_KEY = "ant-secret";
    process.env.CURSOR_API_KEY = "cursor-secret";
    process.env.JEV_API_KEY = "jev-secret";
    process.env.OPENAI_API_KEY = "openai-secret";
    process.env.CANARY_HOST_SECRET = "leak-me-not";
  });

  afterEach(() => {
    process.env = { ...previous };
  });

  it("passes only named host variables and call env when inheritEnv is a list", () => {
    const env = mergeAgentSpawnEnv({
      vendorId: "openai",
      vendorProcess: { env: { CODEX_CONFIG: "{}" } },
      callEnv: { CALL_ONLY: "yes" },
      inheritEnv: ["CANARY_HOST_SECRET"],
    });

    expect(env).toEqual({
      CANARY_HOST_SECRET: "leak-me-not",
      CODEX_CONFIG: "{}",
      CALL_ONLY: "yes",
    });
  });

  it("drops competitor credential keys for built-in vendors by default", () => {
    const env = mergeAgentSpawnEnv({
      vendorId: "openai",
      vendorProcess: {},
    });

    expect(env?.OPENAI_API_KEY).toBe("openai-secret");
    expect(env?.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env?.CURSOR_API_KEY).toBeUndefined();
    expect(env?.JEV_API_KEY).toBeUndefined();
    expect(env?.CANARY_HOST_SECRET).toBeUndefined();
    expect(env?.PATH).toBe("/bin");
  });

  it.each(Object.entries(BUILTIN_VENDOR_CREDENTIAL_KEYS))(
    "keeps its credential variables for vendor %s by default",
    (vendorId, keys) => {
      const env = mergeAgentSpawnEnv({
        vendorId,
        vendorProcess: {},
      });

      for (const key of keys) {
        expect(env?.[key]).toBe(process.env[key]);
      }
    },
  );

  it("uses envIsComplete as the adapter environment before call env", () => {
    const env = mergeAgentSpawnEnv({
      vendorId: "custom",
      vendorProcess: {
        env: { PATH: "/only/path" },
        envIsComplete: true,
      },
      callEnv: { EXTRA: "1" },
      inheritEnv: true,
    });

    expect(env).toEqual({ PATH: "/only/path", EXTRA: "1" });
    expect(env?.CANARY_HOST_SECRET).toBeUndefined();
  });

  it("merges the full host environment when inheritEnv is true", () => {
    const env = mergeAgentSpawnEnv({
      vendorId: "cursor",
      vendorProcess: {},
      inheritEnv: true,
    });

    expect(env?.CANARY_HOST_SECRET).toBe("leak-me-not");
    expect(env?.CURSOR_API_KEY).toBe("cursor-secret");
  });
});

describe("runStructuredAgent env isolation", () => {
  const previous = { ...process.env };

  afterEach(() => {
    process.env = { ...previous };
  });

  it("lists only inherited adapter variables in a child process", async () => {
    process.env.ANTHROPIC_API_KEY = "ant";
    process.env.CURSOR_API_KEY = "cursor";
    process.env.CANARY_HOST_SECRET = "secret";

    const KeysSchema = z.object({
      ok: z.boolean(),
      keys: z.array(z.string()),
    });
    const agent = defineStructuredAgent({
      cwd: process.cwd(),
      vendor: Composer.vendor,
      model: Composer.model.composer25,
      prompt: "Run",
      responseSchema: KeysSchema,
    });

    const result = await agent({
      process: {
        command: process.execPath,
        args: [fixturePath("env-key-list.mjs")],
      },
      trace: false,
    });

    expect(result.keys).toContain("PATH");
    expect(result.keys).toContain("CURSOR_API_KEY");
    expect(result.keys).not.toContain("ANTHROPIC_API_KEY");
    expect(result.keys).not.toContain("CANARY_HOST_SECRET");
  });
});
