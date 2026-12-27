import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  Crash,
  IncompleteLogsError,
  MemoryStore,
  RunNotStartedError,
  cursorCloud,
  mapAcp,
  runnable,
  type Definition,
} from "../../src/runner/index.js";
import type { Net, Sse } from "../../src/runner/adapters.js";
import type { Json, RunRef } from "../../src/runner/interface.js";

const fixturePath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../fixtures/runner-fixture-acp-agent.mjs",
);

let skew = 0;
const realNow = Date.now.bind(Date);
Date.now = () => realNow() + skew;

const deps = {
  sleep: async (ms: number) => {
    skew += ms;
    await new Promise((r) => setImmediate(r));
  },
  warn: () => undefined,
};

const def = (
  vendor = "cursor",
  extra: Partial<Definition<{ pr: number }, { ok: boolean }>> = {},
): Definition<{ pr: number }, { ok: boolean }> => ({
  vendor,
  model: "m",
  cwd: process.cwd(),
  prompt: ({ pr }) => `Review ${pr}`,
  parse: (t) => z.object({ ok: z.boolean() }).parse(JSON.parse(t)),
  ...extra,
});

const agent = (d = def()) => runnable(d, deps);
const input = { pr: 42 };
const key = async () => "fake";
const healthyEvents: Sse[] = [
  {
    id: "1-0",
    event: "tool_call",
    data: { callId: "c1", name: "shell", status: "running", args: { x: 1 } },
  },
  {
    id: "1-1",
    event: "tool_call",
    data: {
      callId: "c1",
      name: "shell",
      status: "completed",
      result: { success: { exitCode: 0 } },
    },
  },
  { id: "9", event: "result", data: { status: "FINISHED" } },
  { id: "9", event: "done", data: {} },
];

function fakeCursor(o: {
  runs: { events: Sse[]; text: string }[];
  expired?: () => boolean;
  post?: () => number | undefined;
}) {
  const agents = new Map<string, number>();
  const log: { method: string; url: string; body?: unknown }[] = [];
  const net: Net = {
    async request(method, url, { body }) {
      log.push({ method, url, body });
      const b = body as { agentId?: string };
      const bodyOf = (value: Record<string, Json>) => ({
        status: 200 as number,
        body: value,
      });
      if (method === "POST" && !url.includes("/agents/")) {
        if (agents.has(b.agentId!)) {
          return { status: 409, body: {} as Record<string, Json> };
        }
        agents.set(b.agentId!, 1);
        return {
          status: 201,
          body: { run: { id: "run-1" } } as Record<string, Json>,
        };
      }
      const forced = method === "POST" ? o.post?.() : undefined;
      if (forced) {
        return {
          status: forced,
          body: {
            message: forced === 400 ? "concurrency limit reached" : "",
          } as Record<string, Json>,
        };
      }
      if (method === "POST") {
        return { status: 200, body: {} as Record<string, Json> };
      }
      return bodyOf({
        status: "FINISHED",
        result: '{"ok":true}',
      } as Record<string, Json>);
    },
    async sse(url) {
      log.push({ method: "SSE", url });
      if (o.expired?.()) {
        return { status: 410, headers: {}, events: (async function* () {})() };
      }
      return {
        status: 200,
        headers: {},
        events: (async function* () {
          yield { event: "status", data: { status: "RUNNING" } };
          yield* healthyEvents;
        })(),
      };
    },
  };
  const posts = () =>
    log.filter(
      (r) => r.method === "POST" && !/cancel|archive|events/.test(r.url),
    ).length;
  return {
    net,
    log,
    posts,
    runner: cursorCloud({ apiKey: key, network: "open", net }),
  };
}

function dieAt(
  store: MemoryStore,
  op: string,
  when: (detail: unknown) => boolean,
) {
  store.before = (o, d) => {
    if (o === op && when(d)) throw new Crash();
  };
}

describe("runner contract (Phase 1)", () => {
  it("OK0: healthy Cursor fake succeeds with unverified tool_calls", async () => {
    const o = await agent().run(input, {
      runner: fakeCursor({
        runs: [{ events: healthyEvents, text: '{"ok":true}' }],
      }).runner,
    });
    expect(o.state).toBe("succeeded");
    expect(o.logs.channels.tool_calls.state).toBe("unverified");
    expect(o.logs.lost.length).toBe(0);
  });

  it("P1: refuses unsupported options before any HTTP request", async () => {
    const f = fakeCursor({ runs: [{ events: healthyEvents, text: "{}" }] });
    await expect(
      agent().run(input, { runner: f.runner, env: { A: "b" } }),
    ).rejects.toBeInstanceOf(RunNotStartedError);
    expect(f.log.length).toBe(0);
  });

  it("P3: runner without read cannot claim tool logs", async () => {
    const f = fakeCursor({
      runs: [{ events: healthyEvents, text: '{"ok":true}' }],
    });
    const { read: _unusedRead, ...liar } = f.runner;
    void _unusedRead;
    const o = await agent().run(input, { runner: liar });
    expect(o.toolCalls).toBeNull();
    expect(o.logs.overall).toBe("unavailable");
  });

  it("L1: crash after saving sending retries with one POST", async () => {
    const f = fakeCursor({
      runs: [{ events: healthyEvents, text: '{"ok":true}' }],
    });
    const store = new MemoryStore();
    dieAt(
      store,
      "saveTurn",
      (t) => (t as { phase?: string }).phase === "sending",
    );
    await expect(
      agent().launch(input, { runner: f.runner, store, launchKey: "k" }),
    ).rejects.toBeInstanceOf(Crash);
    expect(f.posts()).toBe(0);
    store.restart();
    const again = await agent().launch(input, {
      runner: f.runner,
      store,
      launchKey: "k",
    });
    expect(again.status).toBe("launched");
    expect(f.posts()).toBe(1);
  });

  it("T2: onIncompleteLogs throw keeps succeeded outcome", async () => {
    const lossy = () =>
      fakeCursor({
        runs: [{ events: healthyEvents, text: '{"ok":true}' }],
        expired: () => true,
      }).runner;
    await expect(
      agent().run(input, { runner: lossy(), onIncompleteLogs: "throw" }),
    ).rejects.toMatchObject({
      outcome: { state: "succeeded" },
    });
    try {
      await agent().run(input, { runner: lossy(), onIncompleteLogs: "throw" });
    } catch (e) {
      expect(e).toBeInstanceOf(IncompleteLogsError);
    }
  });

  it("M1: cleanup refuses while log is incomplete", async () => {
    const f = fakeCursor({
      runs: [{ events: healthyEvents, text: '{"ok":true}' }],
      expired: () => true,
    });
    const store = new MemoryStore();
    const launched = await agent().launch(input, {
      runner: f.runner,
      store,
      launchKey: "k",
    });
    assert.ok(launched.status === "launched" || launched.status === "existing");
    assert.ok("run" in launched && launched.run);
    await launched.run.outcome();
    const refused = await launched.run.cleanup();
    expect(refused.done).toBe(false);
  });

  it("C4: local journal keeps MCP failure honest (fixture)", async () => {
    const d = def("cursor");
    const runAgent = runnable(d, deps);
    const { acpRunner } = await import("../../src/runner/adapters.js");
    const { spawnAgentProcess } =
      await import("../../src/runtime/spawn-agent.js");
    const { runAcpSession } = await import("../../src/runtime/runner.js");
    const { PassThrough } = await import("node:stream");

    const lines: { seq: number; at: string; line: string }[] = [];
    const host = {
      async start(r: { cwd: string }) {
        const proc = spawnAgentProcess({
          command: process.execPath,
          args: [fixturePath],
          cwd: r.cwd,
        });
        await proc.ready;
        const copy = new PassThrough();
        let rest = "";
        proc.stdout.on("data", (b: Buffer) => {
          rest += b.toString();
          const parts = rest.split("\n");
          rest = parts.pop() ?? "";
          for (const line of parts) {
            lines.push({
              seq: lines.length + 1,
              at: new Date().toISOString(),
              line,
            });
          }
          copy.write(b);
        });
        let submit!: (
          p: string,
          i: number,
        ) => Promise<{ rawText: string; stopReason: string }>;
        await new Promise<void>((resolve, reject) => {
          runAcpSession(
            { ...proc, stdout: copy },
            {
              cwd: r.cwd,
              clientInfo: { name: "t", version: "0" },
            },
            (s) => {
              submit = async (p: string) => {
                const t = await s(p, 0);
                return {
                  rawText: t.rawText,
                  stopReason: t.stopReason ?? "end_turn",
                };
              };
              resolve();
              return new Promise<never>(() => {});
            },
          ).catch(reject);
        });
        (host as { _submit?: typeof submit; _proc?: typeof proc })._submit =
          submit;
        (host as { _proc?: typeof proc })._proc = proc;
        return { pid: "1" };
      },
      async prompt(text: string) {
        const h = host as {
          _submit?: (p: string, i: number) => Promise<{ rawText: string }>;
        };
        void h._submit?.(text, 0);
        return { promptId: "1" };
      },
      async *lines(_id: string, after: number) {
        await new Promise((r) => setTimeout(r, 100));
        yield* lines.slice(after);
        const h = host as { _proc?: { dispose: () => Promise<void> } };
        await h._proc?.dispose();
      },
      async status() {
        return {
          state: "succeeded" as const,
          vendorState: "end_turn",
          text: '{"ok":true}',
        };
      },
      async answer() {},
      async stop() {},
    };

    const runner = acpRunner("local-fixture", host, "open");
    const o = await runAgent.run(input, { runner });
    const c = o.toolCalls![0]!;
    expect(o.state).toBe("succeeded");
    expect(c.result).toEqual({ missing: "not_reported" });
    expect(o.logs.overall).toBe("incomplete");
  });

  it("M5: mapAcp reads failures from rawOutput", () => {
    const status = (rawOutput: Json) => {
      const m = mapAcp({
        idSpace: "acp.line",
        id: "1",
        kind: "tool_call_update",
        payload: {
          params: {
            update: { toolCallId: "c", status: "completed", rawOutput },
          },
        },
      });
      const e = Array.isArray(m) ? m.at(-1) : undefined;
      return e?.type === "tool.ended" ? [e.data.status, e.data.exitCode] : [];
    };
    expect(status({ error: "x" })).toEqual(["failed", undefined]);
    expect(status({ exitCode: 1 })).toEqual(["completed", 1]);
  });
});

describe("FileRunStore same-process lease", () => {
  it("blocks a second lease until release", async () => {
    const { FileRunStore } = await import("../../src/runner/file-store.js");
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const root = await mkdtemp(join(tmpdir(), "ia-store-"));
    const store = new FileRunStore(root);
    const ref: RunRef = {
      v: 1,
      runner: "t",
      runId: "r1",
      launchKey: "k1",
      notApplied: [],
      turns: [{ n: 1, purpose: "task", phase: "saved", ids: {} }],
    };
    await store.create(ref, "h");
    const first = await store.lease(ref.runId, 30_000);
    const second = await store.lease(ref.runId, 30_000);
    expect(first).not.toBeNull();
    expect(second).toBeNull();
    await first!.release();
    const third = await store.lease(ref.runId, 30_000);
    expect(third).not.toBeNull();
    await rm(root, { recursive: true, force: true });
  });
});

describe("file-store cross-process lease", () => {
  it("child blocked while parent holds lease", async () => {
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const root = await mkdtemp(join(tmpdir(), "ia-store-x-"));
    const { FileRunStore } = await import("../../src/runner/file-store.js");
    const store = new FileRunStore(root);
    const ref: RunRef = {
      v: 1,
      runner: "t",
      runId: "rx",
      launchKey: "kx",
      notApplied: [],
      turns: [{ n: 1, purpose: "task", phase: "saved", ids: {} }],
    };
    await store.create(ref, "h");
    const lease = await store.lease(ref.runId, 30_000);
    const childPath = join(
      dirname(fileURLToPath(import.meta.url)),
      "file-store-lease-child.ts",
    );
    const out = await new Promise<string>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ["--experimental-strip-types", childPath, root, ref.runId],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      let text = "";
      child.stdout?.on("data", (c) => {
        text += c.toString();
      });
      child.stderr?.on("data", (c) => {
        text += c.toString();
      });
      child.on("exit", (code) =>
        code === 0
          ? resolve(text.trim())
          : reject(new Error(text || `exit ${code}`)),
      );
    });
    expect(out).toBe("blocked");
    await lease!.release();
    await rm(root, { recursive: true, force: true });
  });
});
