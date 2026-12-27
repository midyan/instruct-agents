import { describe, expect, it } from "vitest";

import {
  DEFAULT_JEV_BASE_URL,
  formatTypeSafeHttpError,
  readJevApiKey,
  resolveJevBaseUrl,
  truncateHttpErrorBody,
  UPSTREAM_HTTP_ERROR_BODY_MAX,
} from "../../src/vendors/jev/shim-security.mjs";

describe("resolveJevBaseUrl", () => {
  it("defaults to the TypeSafe production host", () => {
    expect(resolveJevBaseUrl(undefined)).toBe(DEFAULT_JEV_BASE_URL);
    expect(resolveJevBaseUrl("")).toBe(DEFAULT_JEV_BASE_URL);
  });

  it("accepts https URLs and strips trailing slashes", () => {
    expect(resolveJevBaseUrl("https://example.test/")).toBe(
      "https://example.test",
    );
  });

  it("rejects non-https schemes", () => {
    expect(() => resolveJevBaseUrl("http://api.typesafe.ai")).toThrow(
      /must use https/,
    );
    expect(() => resolveJevBaseUrl("file:///etc/passwd")).toThrow(
      /must use https/,
    );
  });

  it("rejects URLs with embedded credentials", () => {
    expect(() =>
      resolveJevBaseUrl("https://user:pass@api.typesafe.ai"),
    ).toThrow(/credentials/);
  });

  it("rejects malformed URLs without echoing the supplied value", () => {
    const malformed = "https://user:secret@bad host:99999";
    expect(() => resolveJevBaseUrl(malformed)).toThrow(
      /must be a valid https URL/,
    );
    try {
      resolveJevBaseUrl(malformed);
    } catch (error) {
      const text = String(error);
      expect(text).not.toContain("user");
      expect(text).not.toContain("secret");
    }
  });
});

describe("readJevApiKey", () => {
  it("prefers JEV_API_KEY then TYPESAFE_API_KEY", () => {
    expect(readJevApiKey({ JEV_API_KEY: "jev" })).toBe("jev");
    expect(readJevApiKey({ TYPESAFE_API_KEY: "ts" })).toBe("ts");
    expect(readJevApiKey({ JEV_API_KEY: "jev", TYPESAFE_API_KEY: "ts" })).toBe(
      "jev",
    );
  });

  it("ignores OPENROUTER_API_KEY unless JEV_ALLOW_OPENROUTER=1", () => {
    expect(readJevApiKey({ OPENROUTER_API_KEY: "or" })).toBe("");
    expect(
      readJevApiKey({
        OPENROUTER_API_KEY: "or",
        JEV_ALLOW_OPENROUTER: "1",
      }),
    ).toBe("or");
    expect(
      readJevApiKey({
        OPENROUTER_API_KEY: "or",
        JEV_ALLOW_OPENROUTER: "true",
      }),
    ).toBe("");
  });
});

describe("truncateHttpErrorBody", () => {
  it("passes through short bodies", () => {
    expect(truncateHttpErrorBody("ok")).toBe("ok");
  });

  it("truncates long upstream error payloads", () => {
    const body = "x".repeat(UPSTREAM_HTTP_ERROR_BODY_MAX + 40);
    const truncated = truncateHttpErrorBody(body);
    expect(truncated.length).toBeLessThan(body.length);
    expect(truncated.endsWith("…[truncated]")).toBe(true);
  });
});

describe("formatTypeSafeHttpError", () => {
  it("includes status and truncated body snippet", () => {
    const body = "e".repeat(400);
    const message = formatTypeSafeHttpError(502, body);
    expect(message).toMatch(/^TypeSafe System One request failed \(502\):/);
    expect(message).toContain("…[truncated]");
    expect(message.length).toBeLessThan(body.length);
  });
});
