import { describe, expect, it } from "vitest";

import {
  cursorCloud,
  mapCursor,
  type CursorOptions,
} from "../../src/runner/cursor-cloud.js";
import {
  launchRefusal,
  parseSse,
  type Net,
  type Sse,
} from "../../src/runner/cursor-http.js";
import { cursorToolSlot } from "../../src/runner/cursor-limitation-mappers.js";
import type { Json, RawEntry } from "../../src/runner/interface.js";

const key = async () => "test-key";

const req = {
  prompt: "hi",
  vendor: "cursor" as const,
  model: "x",
  cwd: process.cwd(),
};

const turn = (extra: { sentAt?: string } = {}) => ({
  n: 1,
  purpose: "task" as const,
  phase: "accepted" as const,
  ids: { agentId: "bc-x", runId: "run-1" },
  ...extra,
});

function stubNet(o: {
  onRequest?: (
    method: string,
    url: string,
    body?: Json,
  ) => { status: number; body: Record<string, Json> };
  events?: Sse[];
  sseStatus?: number;
  sseHeaders?: Record<string, string>;
}): {
  net: Net;
  log: { method: string; url: string; headers?: Record<string, string> }[];
} {
  const log: {
    method: string;
    url: string;
    headers?: Record<string, string>;
  }[] = [];
  const net: Net = {
    async request(method, url, { body }) {
      log.push({ method, url });
      return (
        o.onRequest?.(method, url, body) ?? {
          status: 404,
          body: {},
        }
      );
    },
    async sse(url, { headers }) {
      log.push({ method: "SSE", url, headers });
      return {
        status: o.sseStatus ?? 200,
        headers: o.sseHeaders ?? {},
        events: (async function* () {
          yield* o.events ?? [];
        })(),
      };
    },
  };
  return { net, log };
}

describe("cursor-cloud adapter (fake net)", () => {
  it("requires explicit network policy", () => {
    const opts = {
      apiKey: key,
      network: "open" as const,
    } satisfies CursorOptions;
    expect(cursorCloud(opts).capabilities(req).network).toBe("open");
  });

  it("launchRefusal maps §3 HTTP outcomes", () => {
    expect(launchRefusal(401, {}).status).toBe("rejected");
    const auth = launchRefusal(401, {});
    if (auth.status === "rejected") expect(auth.error.code).toBe("auth");
    const rate = launchRefusal(429, {});
    if (rate.status === "rejected") expect(rate.error.code).toBe("rate_limit");
    expect(launchRefusal(503, { message: "down" }).status).toBe("unknown");
    const cap = launchRefusal(400, { message: "concurrency limit" });
    if (cap.status === "rejected") expect(cap.error.code).toBe("capacity");
  });

  it("launch saves agent id before POST and handles 409", async () => {
    const order: string[] = [];
    const { net } = stubNet({
      onRequest(method, url) {
        order.push(method);
        if (method === "POST" && url.endsWith("/agents")) {
          return { status: 409, body: {} as Record<string, Json> };
        }
        if (method === "GET" && url.endsWith("/agents/bc-run-abc")) {
          return {
            status: 200,
            body: { latestRunId: "run-existing" } as Record<string, Json>,
          };
        }
        return { status: 200, body: {} as Record<string, Json> };
      },
    });
    const runner = cursorCloud({ apiKey: key, network: "open", net });
    const saved: unknown[] = [];
    const reply = await runner.launch!(req, {
      runId: "run-abc",
      signal: AbortSignal.timeout(5_000),
      save: async (ids) => {
        saved.push(ids);
      },
    });
    expect(saved[0]).toEqual({ agentId: "bc-run-abc" });
    expect(order[0]).toBe("POST");
    expect(reply.status).toBe("accepted");
    if (reply.status === "accepted") {
      expect(reply.ids.runId).toBe("run-existing");
    }
  });

  it("SSE follow sends Last-Event-ID and saves cursor only when id changes (C5)", async () => {
    const events: Sse[] = [
      { id: "A", event: "assistant", data: { text: "1" } },
      { id: "A", event: "assistant", data: { text: "2" } },
      { id: "B", event: "assistant", data: { text: "3" } },
      { id: "B", event: "done", data: {} },
    ];
    const { net, log } = stubNet({ events });
    const runner = cursorCloud({ apiKey: key, network: "open", net });
    const batches = [];
    for await (const b of runner.read!.follow(
      turn({ sentAt: new Date().toISOString() }),
      {
        cursor: "A",
        signal: AbortSignal.timeout(5_000),
      },
    )) {
      batches.push(b);
    }
    expect(log[0]?.headers?.["last-event-id"]).toBe("A");
    const entryBatches = batches.filter((b) => b.entries.length);
    expect(entryBatches.slice(0, 2).every((b) => !b.cursor)).toBe(true);
    expect(batches.map((b) => b.cursor).filter(Boolean)[0]).toBe("A");
  });

  it("410 stream yields retention_expired gap", async () => {
    const { net } = stubNet({ sseStatus: 410 });
    const runner = cursorCloud({ apiKey: key, network: "open", net });
    const batches = [];
    for await (const b of runner.read!.follow(turn(), {
      signal: AbortSignal.timeout(5_000),
    })) {
      batches.push(b);
    }
    expect(batches[0]?.gap?.reason).toBe("retention_expired");
  });

  it("check refuses non-cursor vendor and stdio MCP", async () => {
    const runner = cursorCloud({
      apiKey: key,
      network: "open",
      net: stubNet({}).net,
    });
    const errors = await runner.check!({
      ...req,
      vendor: "openai",
      mcpServers: [{ name: "fs", command: "mcp", args: [], env: [] }],
    });
    expect(errors.some((e) => e.message.includes("openai"))).toBe(true);
    expect(
      errors.some((e) => e.message.includes("command on this machine")),
    ).toBe(true);
  });

  it("cursorToolSlot marks provider truncation", () => {
    expect(cursorToolSlot(undefined, true)).toEqual({
      missing: "omitted_by_provider",
    });
    expect(cursorToolSlot("x", true)).toEqual({ value: "x", cutFrom: null });
  });

  it("mapCursor maps isError inside success to failed", () => {
    const e: RawEntry = {
      idSpace: "cursor.stream",
      id: "1",
      kind: "tool_call",
      payload: {
        callId: "c1",
        name: "shell",
        status: "completed",
        result: { success: { isError: true, exitCode: 2 } },
      },
    };
    const mapped = mapCursor(e);
    expect(Array.isArray(mapped) && mapped[1]?.type).toBe("tool.ended");
    if (Array.isArray(mapped) && mapped[1]?.type === "tool.ended") {
      expect(mapped[1].data.status).toBe("failed");
      expect(mapped[1].data.exitCode).toBe(2);
    }
  });

  it("parseSse decodes multi-line data fields", async () => {
    const body = new ReadableStream({
      start(c) {
        c.enqueue(
          new TextEncoder().encode(
            'id: 1\nevent: assistant\ndata: {"text":"a"}\n\ndata: {"text":"b"}\n\n',
          ),
        );
        c.close();
      },
    });
    const parsed = [];
    for await (const e of parseSse(body)) parsed.push(e);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.id).toBe("1");
  });
});
