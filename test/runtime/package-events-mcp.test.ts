import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  Composer,
  defineStructuredAgent,
  type PermissionPolicy,
} from "../../src/runtime/index.js";
import { fixturePath } from "../helpers/fixtures.js";

const ResponseSchema = z.object({
  ok: z.boolean(),
  mcpServerNames: z.array(z.string()).optional(),
  marker: z.string().optional(),
  permission: z.string().optional(),
});

describe("package events, MCP, permissions, and env", () => {
  const agent = defineStructuredAgent({
    cwd: process.cwd(),
    vendor: Composer.vendor,
    model: Composer.model.composer25,
    prompt: "Run",
    responseSchema: ResponseSchema,
  });

  it("streams typed events and exposes the session id", async () => {
    const events: string[] = [];
    let sessionId: string | undefined;

    await agent({
      process: {
        command: process.execPath,
        args: [fixturePath("tool-then-text.mjs")],
      },
      trace: false,
      onEvent: (event) => {
        events.push(event.type);
        if (event.type === "session_started") {
          sessionId = event.sessionId;
        }
      },
      onSessionStarted: ({ sessionId: id }) => {
        sessionId ??= id;
      },
    });

    expect(sessionId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(events).toContain("session_started");
    expect(events).toContain("tool_call");
    expect(events).toContain("agent_message_chunk");
  });

  it("passes MCP servers to session/new", async () => {
    const result = await agent({
      process: {
        command: process.execPath,
        args: [fixturePath("mcp-session.mjs")],
      },
      mcpServers: [
        {
          name: "tools-a",
          command: process.execPath,
          args: ["-e", "console.log('noop')"],
          env: [],
        },
      ],
    });

    expect(result.mcpServerNames).toEqual(["tools-a"]);
  });

  it("merges per-call env into the adapter process", async () => {
    const result = await agent({
      process: {
        command: process.execPath,
        args: [fixturePath("env-probe.mjs")],
      },
      env: {
        INSTRUCT_AGENTS_CALL_ENV: "probe-value",
      },
    });

    expect(result.marker).toBe("probe-value");
  });

  it("emits permission events and can deny by kind", async () => {
    const events: string[] = [];

    const result = await agent({
      process: {
        command: process.execPath,
        args: [fixturePath("permission-agent.mjs")],
      },
      permissionPolicy: {
        decide: () => "deny",
      },
      onEvent: (event) => {
        events.push(event.type);
      },
    });

    expect(result).toEqual({ ok: true, permission: "reject" });
    expect(events).toContain("permission_request");
    expect(events).toContain("permission_outcome");
  });

  it.each([
    { announced: undefined, permission: "reject" },
    { announced: "execute", permission: "reject" },
    {
      announced: "read",
      permission: "allow-once",
      byKind: { execute: "deny", read: "allow" } as const,
    },
  ] satisfies ReadonlyArray<{
    announced: string | undefined;
    permission: string;
    byKind?: PermissionPolicy["byKind"];
  }>)(
    "applies byKind when the request has no kind and the tool call announced $announced",
    async ({
      announced,
      permission,
      byKind,
    }: {
      announced: string | undefined;
      permission: string;
      byKind?: PermissionPolicy["byKind"];
    }) => {
      const kinds: unknown[] = [];

      const result = await agent({
        process: {
          command: process.execPath,
          args: [fixturePath("permission-agent.mjs")],
        },
        ...(announced === undefined
          ? {}
          : { env: { FIXTURE_ANNOUNCED_KIND: announced } }),
        permissionPolicy: {
          byKind: byKind ?? { execute: "deny" },
        },
        trace: false,
        onEvent: (event) => {
          if (event.type === "permission_request") {
            kinds.push(event.kind);
          }
        },
      });

      expect(result).toEqual({ ok: true, permission });
      expect(kinds).toEqual([announced]);
    },
  );
});
