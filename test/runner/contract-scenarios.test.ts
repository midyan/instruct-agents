import assert from "node:assert/strict";
import { beforeEach, describe, expect, it } from "vitest";

import {
  IncompleteLogsError,
  MemoryStore,
  RunNotStartedError,
  cursorCloud,
  mapClaude,
  outcomeFromBody,
  webhookTrigger,
} from "../../src/runner/index.js";
import type { Sse } from "../../src/runner/adapters.js";
import type { AgentRunner, Json } from "../../src/runner/interface.js";
import {
  agent,
  all,
  call,
  claudeAgent,
  dies,
  dieAt,
  end,
  fakeClaude,
  fakeCursor,
  healthy,
  idle,
  input,
  launched,
  minutes,
  reasons,
  res,
  resetHarness,
  said,
  settingsLiveIn,
  states,
  use,
  warnings,
  calls,
  advanceSkew,
  def,
  key,
} from "./helpers/contract-harness.js";

function buildAskingFake(answered: () => boolean) {
  return fakeClaude({
    live: () => [
      use(1, { evaluated_permission: "ask" }),
      idle("requires_action", "i0"),
    ],
    stored: () => [
      use(1, { evaluated_permission: "ask" }),
      idle("requires_action", "i0"),
      ...(answered() ? [res(1), said, idle()] : []),
    ],
  });
}

describe("runner contract scenarios (smoke port)", () => {
  beforeEach(() => resetHarness());

  it("OK0: healthy run succeeds; tool_calls unverified", async () => {
    const o = await agent().run(input, {
      runner: fakeCursor({ runs: [healthy] }).runner,
    });
    expect(o.state).toBe("succeeded");
    expect(states(o)).toEqual(["unverified", "complete", "complete"]);
    expect(o.logs.lost.length).toBe(0);
    expect(warnings.length).toBe(0);
  });

  it("OK1: expired stream marks incomplete", async () => {
    let expired = false;
    const f = fakeCursor({ runs: [healthy], expired: () => expired });
    const store = new MemoryStore();
    await agent().launch(input, { runner: f.runner, store, launchKey: "k" });
    let n = 0;
    dieAt(store, "append", () => ++n > 2);
    const o1 = { runner: f.runner, store };
    await dies((await agent().attach({ launchKey: "k" }, o1)).outcome());
    store.restart();
    expired = true;
    let o = await (await agent().attach({ launchKey: "k" }, o1)).outcome();
    for (let i = 0; i < 2; i++) {
      o = await (await agent().attach({ launchKey: "k" }, o1)).outcome();
    }
    const gaps = (
      await all(await agent().attach({ launchKey: "k" }, o1))
    ).filter((e) => e.type === "log.gap").length;
    expect(gaps).toBe(1);
    expect(
      Object.values(o.logs.channels).every(
        (c) => c.state === "incomplete" || c.state === "unavailable",
      ),
    ).toBe(true);
  });

  it("OK2: crash after accepted; retry finds same agent", async () => {
    const f = fakeCursor({ runs: [healthy] });
    const store = new MemoryStore();
    dieAt(
      store,
      "saveTurn",
      (t) => (t as { phase?: string }).phase === "accepted",
    );
    await dies(
      agent().launch(input, { runner: f.runner, store, launchKey: "k" }),
    );
    store.restart();
    const again = await agent().launch(input, {
      runner: f.runner,
      store,
      launchKey: "k",
    });
    const o = await launched(again).outcome();
    const agents = new Set(
      f.log
        .filter((r) => r.method === "POST")
        .map((r) => (r.body as { agentId?: string }).agentId),
    ).size;
    expect([again.status, agents, o.state]).toEqual([
      "existing",
      1,
      "succeeded",
    ]);
  });

  it("OK3: webhook-only unknown and unavailable logs", async () => {
    const f = fakeCursor({ runs: [] });
    const ci = webhookTrigger({
      id: "ci",
      settingsLiveIn,
      net: {
        ...f.net,
        request: async () => ({ status: 200, body: {} }),
      },
      request: async () => ({ url: "https://x", body: null }),
    });
    const o = await agent().run(input, { runner: ci });
    expect([o.state, o.toolCalls, o.logs.overall, o.notApplied]).toEqual([
      "unknown",
      null,
      "unavailable",
      ["vendor", "model"],
    ]);
  });

  it("C1: repair turn is new run id; both turns read", async () => {
    const f = fakeCursor({
      runs: [
        {
          events: [...call("1", "c1", "read_file"), ...end("9")],
          text: "not json",
        },
        {
          events: [...call("21", "c2", "run_terminal_cmd"), ...end("29")],
          text: '{"approve":true}',
        },
      ],
    });
    const o = await agent().run(input, { runner: f.runner });
    expect(calls(o)).toEqual([
      "c1:read_file:completed",
      "c2:run_terminal_cmd:completed",
    ]);
    expect(o.state).toBe("succeeded");
    expect(
      o.ref.turns.map((t) => [t.purpose, t.ids.runId, t.logClosed]),
    ).toEqual([
      ["task", "run-1", true],
      ["repair", "run-2", true],
    ]);
  });

  it("C2: Claude history 503 then repair", async () => {
    let down = true;
    const full = [use(1), res(1), use(2), res(2), use(3), res(3), said, idle()];
    const store = new MemoryStore();
    const f = fakeClaude({
      live: () => full.slice(0, 4),
      stored: () => full,
      fail: (u) =>
        down && u.includes("/events?") && !u.includes("order=desc")
          ? 503
          : undefined,
    });
    const run = launched(
      await claudeAgent.launch(input, {
        runner: f.runner,
        store,
        launchKey: "k",
      }),
    );
    const first = await run.outcome();
    expect(first.logs.overall).toBe("incomplete");
    expect(reasons(first)).toContain("end_not_seen");
    expect((await run.cleanup()).done).toBe(false);
    down = false;
    const second = await run.outcome();
    expect(second.toolCalls!.length).toBe(3);
    expect(states(second)[0]).toBe("complete");
  });

  it("C3: unknown event opens gap", async () => {
    const batch: Sse = {
      id: "5-0",
      event: "tool_call_batch",
      data: { calls: [{ callId: "c2" }] },
    };
    const o = await agent().run(input, {
      runner: fakeCursor({
        runs: [
          { ...healthy, events: [...call("1", "c1"), batch, ...end("9")] },
        ],
      }).runner,
    });
    expect([o.logs.overall, reasons(o)]).toEqual([
      "incomplete",
      ["unknown_event"],
    ]);
    const custom = mapClaude({
      idSpace: "claude.event",
      id: "x",
      kind: "agent.custom_tool_use",
      payload: { id: "x", name: "submit", input: {} },
    });
    expect(Array.isArray(custom) && custom.length === 1).toBe(true);
  });

  it("C5: twin SSE id survives crash between events", async () => {
    const twin = (e: Sse): Sse[] => [
      {
        id: e.id,
        event: "interaction_update",
        data: { type: "tool-call-started" },
      },
      e,
    ];
    const f = fakeCursor({
      runs: [
        {
          events: [...call("1", "c1").flatMap(twin), ...end("9")],
          text: "{}",
        },
      ],
    });
    const store = new MemoryStore();
    await agent().launch(input, { runner: f.runner, store, launchKey: "k" });
    dieAt(
      store,
      "append",
      (e) => (e as { kind?: string }[])[0]?.kind === "tool_call",
    );
    await dies(
      (
        await agent().attach({ launchKey: "k" }, { runner: f.runner, store })
      ).outcome(),
    );
    store.restart();
    const o = await (
      await agent().attach({ launchKey: "k" }, { runner: f.runner, store })
    ).outcome();
    expect(o.toolCalls![0]!.arguments).toEqual({ value: { x: 1 } });
    expect(o.logs.lost.length).toBe(0);
  });

  it("C6: truncated args/output in headline", async () => {
    const one = async (running: object, done: object) =>
      agent().run(input, {
        runner: fakeCursor({
          runs: [
            {
              events: [
                {
                  id: "1-0",
                  event: "tool_call",
                  data: {
                    callId: "c1",
                    name: "write",
                    status: "running",
                    ...running,
                  },
                },
                {
                  id: "1-1",
                  event: "tool_call",
                  data: {
                    callId: "c1",
                    name: "write",
                    status: "completed",
                    ...done,
                  },
                },
                ...end("9"),
              ],
              text: "{}",
            },
          ],
        }).runner,
      });
    const args = await one(
      { truncated: { args: true } },
      { result: { success: {} } },
    );
    const out = await one({ args: {} }, { truncated: { result: true } });
    expect(states(args)).toEqual(["unverified", "incomplete", "complete"]);
    expect(states(out)[2]).toBe("incomplete");
    expect([args.logs.overall, out.logs.overall]).toEqual([
      "incomplete",
      "incomplete",
    ]);
  });

  it("L2: automation launch_unknown on retry after crash", async () => {
    const f = fakeCursor({ runs: [healthy] });
    const store = new MemoryStore();
    dieAt(
      store,
      "saveTurn",
      (t) => (t as { phase?: string }).phase === "accepted",
    );
    await dies(
      agent().launch(input, { runner: f.automation, store, launchKey: "k" }),
    );
    store.restart();
    const again = await agent().launch(input, {
      runner: f.automation,
      store,
      launchKey: "k",
    });
    expect([again.status, f.posts()]).toEqual(["launch_unknown", 1]);
  });

  it("L2b: rejected launch does not consume key", async () => {
    let full = true;
    const f = fakeCursor({
      runs: [healthy],
      post: () => (full ? 400 : undefined),
    });
    const store = new MemoryStore();
    const o = { runner: f.runner, store, launchKey: "k" };
    const first = await agent().launch(input, o);
    assert.ok(first.status === "rejected");
    assert.equal(first.error.code, "capacity");
    assert.equal(first.error.retryable, true);
    full = false;
    const second = await agent().launch(input, o);
    expect(second.status).toBe("launched");
  });

  it("L3: failed status read and failed cancel", async () => {
    let broken = false;
    const f = fakeCursor({
      runs: [healthy],
      get: () => (broken ? 500 : undefined),
      post: () => (broken ? 500 : undefined),
    });
    const store = new MemoryStore();
    const run = launched(
      await agent().launch(input, { runner: f.runner, store, launchKey: "k" }),
    );
    broken = true;
    await assert.rejects(run.status(), /500/);
    const c = await run.cancel();
    expect(c.state).toBe("failed");
  });

  it("L4: crash during repair never sends twice", async () => {
    const f = fakeCursor({
      runs: [{ ...healthy, text: "not json" }, healthy],
    });
    const store = new MemoryStore();
    await agent().launch(input, { runner: f.runner, store, launchKey: "k" });
    dieAt(
      store,
      "saveTurn",
      (t) =>
        (t as { n?: number; phase?: string }).n === 2 &&
        (t as { phase?: string }).phase === "accepted",
    );
    await dies(
      (
        await agent().attach({ launchKey: "k" }, { runner: f.runner, store })
      ).outcome(),
    );
    store.restart();
    const before = f.posts();
    const o = await (
      await agent().attach({ launchKey: "k" }, { runner: f.runner, store })
    ).outcome();
    expect([o.state, f.posts() - before, o.logs.overall]).toEqual([
      "unknown",
      0,
      "incomplete",
    ]);
  });

  it("D1: cursor replay after mapping fix", async () => {
    const f = fakeCursor({ runs: [healthy] });
    const read = f.runner.read!;
    const store = new MemoryStore();
    const map: typeof read.map = (e) => {
      const m = read.map(e);
      return Array.isArray(m)
        ? [...m, { type: "usage", data: { usage: 1 } }]
        : m;
    };
    const runner: AgentRunner = {
      ...f.runner,
      read: { ...read, map },
    };
    const run = launched(
      await agent().launch(input, { runner, store, launchKey: "k" }),
    );
    const every = await all(run);
    const first = every.findIndex((e) => e.type === "tool.updated");
    const rest = await all(run, every[first]!.cursor);
    expect(first + 1 + rest.length).toBe(every.length);
    const fixed = await agent().attach(
      { launchKey: "k" },
      {
        runner: { ...runner, read: { ...runner.read!, version: 2 } },
        store,
      },
    );
    const replay = await all(fixed, every.at(-1)!.cursor);
    expect(replay[0]!.replaces).toBe(every[0]!.id);
    expect(replay.length).toBe(every.length);
  });

  it("D2: Claude stream and history dedupe tool.ended", async () => {
    const full = [use(1), res(1), said, idle()];
    const f = fakeClaude({ live: () => full, stored: () => full });
    const ended: import("../../src/runner/interface.js").RunEvent[] = [];
    await claudeAgent.run(input, {
      runner: f.runner,
      onRunEvent: (e) => {
        if (e.type === "tool.ended") ended.push(e);
      },
    });
    expect(ended.length).toBe(1);
  });

  it("P1: options sent or refused (full matrix)", async () => {
    const f = fakeCursor({ runs: [healthy] });
    const mcp = (url: string) => [
      {
        type: "http" as const,
        name: "db",
        url,
        headers: [{ name: "x-key", value: "1" }],
      },
    ];
    const refused: Record<string, string> = {};
    const no = async (
      name: string,
      o: object,
      d = undefined as
        | ReturnType<typeof import("./helpers/contract-harness.js").def>
        | undefined,
    ) => {
      await assert.rejects(
        agent(d).run(input, { runner: f.runner, ...o }),
        (e) => {
          refused[name] = (e as Error).message;
          return e instanceof RunNotStartedError;
        },
      );
    };
    await no("env", { env: { A: "b" } });
    await no("process", { process: { command: "x" } });
    await no("onStderr", { onStderr() {} });
    await no("trace", { trace: true });
    await no("stdio MCP", {
      mcpServers: [{ name: "fs", command: "mcp-fs", args: [], env: [] }],
    });
    await no("localhost MCP", { mcpServers: mcp("http://localhost:3000") });
    await no("private MCP", { mcpServers: mcp("http://192.168.1.4/mcp") });
    await no("deny rule", {
      permissionPolicy: { byKind: { execute: "deny" } },
    });
    await no("decide", { permissionPolicy: { decide: () => "allow" } });
    await no("commit without repo", { commit: "a".repeat(40) });
    await no("reasoningEffort", {}, def("cursor", { reasoningEffort: "high" }));
    await no("vendor", {}, def("openai"));
    await no("requireLogs", {
      requireLogs: { tool_calls: "no_silent_loss" },
    });
    expect(f.log.length).toBe(0);
    const cl = fakeClaude({ stored: () => [] });
    await assert.rejects(
      claudeAgent.run(input, {
        runner: cl.runner,
        mcpServers: mcp("https://mcp.acme.dev"),
      }),
      RunNotStartedError,
    );
    expect(cl.sent.length).toBe(0);
    await agent().run(input, {
      runner: f.runner,
      mcpServers: mcp("https://mcp.acme.dev"),
    });
    const sent = (
      f.log.find((r) => r.method === "POST")!.body as { mcpServers: unknown }
    ).mcpServers;
    expect(sent).toEqual([
      {
        name: "db",
        type: "http",
        url: "https://mcp.acme.dev",
        headers: { "x-key": "1" },
      },
    ]);
    expect(Object.keys(refused).length).toBeGreaterThan(10);
  });

  it("P2: detached permission respond and saved rules", async () => {
    let f!: ReturnType<typeof buildAskingFake>;
    const answered = () =>
      f.sent.some(
        (b) =>
          (b as { events?: { type: string }[] }).events?.[0]?.type ===
          "user.tool_confirmation",
      );
    f = buildAskingFake(answered);
    const store = new MemoryStore();
    const o = { runner: f.runner, store };
    const waiting = await launched(
      await claudeAgent.launch(input, { ...o, launchKey: "a" }),
    ).outcome();
    expect(waiting.state).toBe("needs_input");
    const other = await claudeAgent.attach({ launchKey: "a" }, o);
    await other.respond("e1", "allow");
    const done = await other.outcome();
    expect(done.state).toBe("succeeded");
    f = buildAskingFake(answered);
    const ruled = await launched(
      await claudeAgent.launch(input, {
        runner: f.runner,
        store,
        launchKey: "b",
        permissionPolicy: { byKind: { execute: "deny" } },
      }),
    ).outcome();
    const decision = (f.sent.at(-1) as { events: { result: string }[] })
      .events[0].result;
    expect(decision).toBe("deny");
    expect(ruled.state).toBe("succeeded");
    const detached = await claudeAgent.launch(input, {
      ...o,
      launchKey: "c",
      permissionPolicy: { decide: () => "allow" },
    });
    expect(detached.status).toBe("rejected");
  });

  it("T1: timeout and abort cancel remote", async () => {
    const f = fakeCursor({ runs: [healthy] });
    let cancelled = 0;
    const stuck: AgentRunner = {
      ...f.runner,
      async cancel() {
        cancelled++;
        return { state: "requested" };
      },
      read: {
        ...f.runner.read!,
        async *follow() {},
        status: async () => ({
          state: cancelled ? "cancelled" : "running",
          vendorState: "RUNNING",
        }),
      },
    };
    const late = await agent().run(input, {
      runner: stuck,
      timeoutMs: minutes(5),
    });
    expect([late.state, cancelled]).toEqual(["timed_out", 1]);
    cancelled = 0;
    const c = new AbortController();
    const p = agent().run(input, {
      runner: stuck,
      signal: c.signal,
      onRunStarted: () => c.abort(),
    });
    expect((await p).state).toBe("cancelled");
    expect(cancelled).toBe(1);
  });

  it("T3: onEvent and onLog without tool payloads in onEvent", async () => {
    const seen: string[] = [];
    const log: string[] = [];
    await agent().run(input, {
      runner: fakeCursor({ runs: [healthy] }).runner,
      onEvent: (e) => {
        seen.push(e.type);
        if (e.type === "tool_call_update") expect("arguments" in e).toBe(false);
      },
      onLog: (e) => log.push(e.type),
    });
    expect([seen, log]).toEqual([
      ["tool_call_update", "tool_call_update", "tool_call_update"],
      ["agent_start", "agent_end"],
    ]);
  });

  it("L5: parallel attach; one repair POST", async () => {
    const f = fakeCursor({
      runs: [{ ...healthy, text: "not json" }, healthy],
    });
    const store = new MemoryStore();
    await agent().launch(input, { runner: f.runner, store, launchKey: "k" });
    const two = await Promise.all(
      [1, 2].map(async () =>
        (
          await agent().attach({ launchKey: "k" }, { runner: f.runner, store })
        ).outcome(),
      ),
    );
    expect([two.map((o) => o.state), f.posts()]).toEqual([
      ["succeeded", "succeeded"],
      2,
    ]);
  });

  it("H1a: Claude subagent threads", async () => {
    const made = {
      id: "t0",
      type: "session.thread_created",
      session_thread_id: "sub",
    };
    const main = [use(1), res(1), made, said, idle()];
    const sub = [use(7, { name: "grep" }), res(7)];
    const o = await claudeAgent.run(input, {
      runner: fakeClaude({
        live: () => main,
        stored: () => main,
        threads: { sub },
      }).runner,
    });
    expect(o.toolCalls!.map((c) => [c.callId, c.agent])).toEqual([
      ["e1", undefined],
      ["e7", "sub"],
    ]);
    expect(states(o)[0]).toBe("complete");
    const lost = await claudeAgent.run(input, {
      runner: fakeClaude({ live: () => main, stored: () => main }).runner,
    });
    expect([lost.logs.overall, reasons(lost)]).toEqual([
      "incomplete",
      ["subagent_log_not_read"],
    ]);
  });

  it("H1b: Cursor Task subagent gap", async () => {
    const o = await agent().run(input, {
      runner: fakeCursor({
        runs: [
          {
            events: [
              ...call("1", "c1", "task", { success: { agentId: "bc-sub" } }),
              ...end("9"),
            ],
            text: "{}",
          },
        ],
      }).runner,
    });
    expect(o.logs.overall).toBe("incomplete");
    expect(o.logs.lost[0]!.detail).toBe("bc-sub");
  });

  it("H2: retention window gap on late read", async () => {
    const f = fakeCursor({ runs: [healthy], retention: 3600 });
    const store = new MemoryStore();
    const run = launched(
      await agent().launch(input, { runner: f.runner, store, launchKey: "k" }),
    );
    advanceSkew(minutes(61));
    const o = await run.outcome();
    expect([o.logs.overall, reasons(o)]).toEqual([
      "incomplete",
      ["first_read_after_retention_window"],
    ]);
    const inTime = await agent().run(input, {
      runner: fakeCursor({ runs: [healthy], retention: 3600 }).runner,
    });
    expect(inTime.logs.lost.length).toBe(0);
  });

  it("H3: outcomeFromBody and mcp statuses", async () => {
    const table: [Json, string, number?][] = [
      [{ success: { isError: true } }, "failed"],
      [{ success: { exitCode: 2 } }, "completed", 2],
      [{ failure: { exitCode: 2 } }, "failed", 2],
      [{ timeout: {} }, "failed"],
      [{ permissionDenied: {} }, "failed"],
      [{ rejected: {} }, "failed"],
      [{ error: {} }, "failed"],
      [{ success: {} }, "completed"],
      [{ newShape: {} }, "unknown"],
    ];
    for (const [body, status, exitCode] of table) {
      expect(outcomeFromBody(body)).toEqual({
        status,
        ...(exitCode !== undefined && { exitCode }),
      });
    }
    const o = await agent().run(input, {
      runner: fakeCursor({
        runs: [
          {
            events: [
              ...call("1", "c1", "mcp", { success: { isError: true } }),
              ...call("2", "c2", "mcp", { newShape: {} }),
              ...end("9"),
            ],
            text: "{}",
          },
        ],
      }).runner,
    });
    expect(calls(o)).toEqual(["c1:mcp:failed", "c2:mcp:unknown"]);
    expect(o.logs.overall).toBe("incomplete");
  });

  it("H4: automation provider_continued turn", async () => {
    const start = Date.now();
    const f = fakeCursor({
      runs: [
        healthy,
        {
          events: [...call("31", "c2"), ...end("39")],
          text: '{"second":true}',
        },
      ],
      visible: () => (Date.now() - start > minutes(5) ? 2 : 1),
    });
    const o = await agent().run(input, {
      runner: f.automation,
      timeoutMs: minutes(60),
    });
    expect(calls(o)).toEqual(["c1:shell:completed", "c2:shell:completed"]);
    expect(o.logs.overall).toBe("unverified");
    expect(o.ref.turns.map((t) => t.purpose)).toEqual([
      "task",
      "provider_continued",
    ]);
    expect(Date.now() - start).toBeGreaterThanOrEqual(minutes(15));
  });

  it("M3: Claude terminated and sync while running", async () => {
    const t = await claudeAgent.run(input, {
      runner: fakeClaude({
        stored: () => [use(1), res(1)],
        status: () => "terminated",
      }).runner,
    });
    expect([t.state, t.vendorState]).toEqual(["failed", "terminated"]);
    const store = new MemoryStore();
    const run = launched(
      await claudeAgent.launch(input, {
        runner: fakeClaude({
          stored: () => [use(1), res(1)],
          status: () => "running",
        }).runner,
        store,
        launchKey: "k",
      }),
    );
    const s = await run.sync({ budgetMs: 3000 });
    expect([
      s.ended,
      run.ref.turns[0]!.phase,
      run.ref.turns[0]!.logClosed,
    ]).toEqual([false, "accepted", undefined]);
  });

  it("P3: class runner keeps methods; liar without read has no logs", async () => {
    const f = fakeCursor({ runs: [healthy] });
    const base = f.runner;
    class Mine implements AgentRunner {
      id = "mine";
      capabilities = base.capabilities;
      launch(...args: Parameters<NonNullable<AgentRunner["launch"]>>) {
        return base.launch!(...args);
      }
      get read() {
        return base.read;
      }
    }
    const o = await agent().run(input, { runner: new Mine() });
    expect(calls(o)).toEqual(["c1:shell:completed"]);
    const { read: _r, ...liar } = base;
    void _r;
    const l = await agent().run(input, { runner: liar });
    expect([l.toolCalls, l.logs.overall]).toEqual([null, "unavailable"]);
  });

  it("T2: onIncompleteLogs warn default and throw keeps outcome", async () => {
    const lossy = () =>
      fakeCursor({ runs: [healthy], expired: () => true }).runner;
    await agent().run(input, { runner: lossy() });
    expect(warnings.length).toBe(1);
    await assert.rejects(
      agent().run(input, { runner: lossy(), onIncompleteLogs: "throw" }),
      (e) =>
        e instanceof IncompleteLogsError &&
        (e as IncompleteLogsError).outcome.state === "succeeded",
    );
  });

  it("M1: cleanup refuses incomplete logs; archives when forced", async () => {
    const f = fakeCursor({ runs: [healthy], expired: () => true });
    const store = new MemoryStore();
    const run = launched(
      await agent().launch(input, { runner: f.runner, store, launchKey: "k" }),
    );
    await run.outcome();
    const refused = await run.cleanup();
    expect(refused.done).toBe(false);
    expect(f.log.some((r) => r.url.endsWith("/archive"))).toBe(false);
    const forced = await run.cleanup({ evenIfLogsAreIncomplete: true });
    expect(forced.done).toBe(true);
    expect(f.log.at(-1)!.url.endsWith("/archive")).toBe(true);
    expect(f.log.some((r) => r.method === "DELETE")).toBe(false);
  });

  it("M4: error then done stream recovery", async () => {
    let opened = 0;
    const f = fakeCursor({ runs: [healthy] });
    const broken: typeof f.net = {
      ...f.net,
      async sse(url, o) {
        if (++opened > 1) return f.net.sse(url, o);
        return {
          status: 200,
          headers: {},
          events: (async function* () {
            yield* call("1", "c1").slice(0, 1);
            yield { event: "error", data: { code: "internal" } };
            yield { event: "done", data: {} };
          })(),
        };
      },
    };
    const o = await agent().run(input, {
      runner: cursorCloud({ apiKey: key, network: "open", net: broken }),
    });
    expect([calls(o), o.logs.lost.length]).toEqual([["c1:shell:completed"], 0]);
    const always: typeof f.net = {
      ...f.net,
      async sse() {
        return {
          status: 200,
          headers: {},
          events: (async function* () {
            yield { event: "error", data: {} };
            yield { event: "done", data: {} };
          })(),
        };
      },
    };
    const bad = await agent().run(input, {
      runner: cursorCloud({ apiKey: key, network: "open", net: always }),
    });
    expect([bad.logs.overall, reasons(bad)]).toEqual([
      "incomplete",
      ["end_not_seen"],
    ]);
  });
});
