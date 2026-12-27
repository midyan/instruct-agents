import assert from "node:assert/strict";
import { z } from "zod";

import {
  Crash,
  MemoryStore,
  runnable,
  type Definition,
} from "../../../src/runner/index.js";
import {
  claudeManaged,
  cursorAutomation,
  cursorCloud,
  type Net,
  type Sse,
} from "../../../src/runner/adapters.js";
import type {
  Json,
  RawEntry,
  Run,
  RunEvent,
  RunOutcome,
} from "../../../src/runner/interface.js";

export let skew = 0;
const realNow = Date.now.bind(Date);
Date.now = () => realNow() + skew;

export const warnings: string[] = [];

export const deps = {
  sleep: async (ms: number) => {
    skew += ms;
    await new Promise((r) => setImmediate(r));
  },
  warn: (m: string) => {
    warnings.push(m);
  },
};

export type Out = Record<string, unknown>;

export const def = (
  vendor = "cursor",
  extra: Partial<Definition<{ pr: number }, Out>> = {},
): Definition<{ pr: number }, Out> => ({
  vendor,
  model: "m",
  cwd: process.cwd(),
  prompt: ({ pr }) => `Review ${pr}`,
  parse: (t) => z.record(z.string(), z.unknown()).parse(JSON.parse(t)) as Out,
  ...extra,
});

export const agent = (d = def()) => runnable(d, deps);
export const input = { pr: 42 };
export const key = async () => "fake";
export const settingsLiveIn = "dashboard";
export const minutes = (n: number) => n * 60_000;

export const calls = (o: RunOutcome<Out>) =>
  (o.toolCalls ?? []).map((c) => `${c.callId}:${c.name}:${c.status}`);

export const states = (o: RunOutcome<Out>) => [
  o.logs.channels.tool_calls.state,
  o.logs.channels.tool_arguments.state,
  o.logs.channels.tool_output.state,
];

export const reasons = (o: RunOutcome<Out>) => [
  ...new Set(o.logs.lost.map((l) => l.reason)),
];

export const all = async (run: Run<Out>, after?: string) => {
  const out: RunEvent[] = [];
  for await (const e of run.events({ after })) out.push(e);
  return out;
};

export const launched = <T>(r: { status: string; run?: Run<T> }) => {
  assert.ok(r.run, r.status);
  return r.run;
};

export function resetHarness() {
  skew = 0;
  warnings.length = 0;
}

export function advanceSkew(ms: number) {
  skew += ms;
}

export const call = (
  id: string,
  callId: string,
  name = "shell",
  result: Json = { success: { exitCode: 0 } },
): Sse[] => [
  {
    id: `${id}-0`,
    event: "tool_call",
    data: { callId, name, status: "running", args: { x: 1 } },
  },
  {
    id: `${id}-1`,
    event: "tool_call",
    data: { callId, name, status: "completed", result },
  },
];

export const end = (id: string): Sse[] => [
  { id, event: "result", data: { status: "FINISHED" } },
  { id, event: "done", data: {} },
];

export type FakeRun = { events: Sse[]; text: string };

export const healthy: FakeRun = {
  events: [...call("1", "c1"), ...end("9")],
  text: "{}",
};

export function fakeCursor(o: {
  runs: FakeRun[];
  expired?: () => boolean;
  retention?: number;
  post?: () => number | undefined;
  get?: () => number | undefined;
  visible?: () => number;
  cut?: () => number | undefined;
}) {
  const agents = new Map<string, number>();
  const log: { method: string; url: string; body?: unknown }[] = [];
  const net: Net = {
    async request(method, url, { body }) {
      log.push({ method, url, body });
      const b = body as { agentId?: string };
      if (url.includes("/automations/")) {
        agents.set("bc-auto", 1);
        return {
          status: 200,
          body: { backgroundComposerId: "bc-auto" } as Record<string, Json>,
        };
      }
      const match = url.match(/\/v1\/agents(?:\/([^/?]+))?([^?]*)/);
      const id = match?.[1] ?? "";
      const tail = match?.[2] ?? "";
      const forced = method === "POST" ? o.post?.() : o.get?.();
      if (forced) {
        return {
          status: forced,
          body: {
            message: forced === 400 ? "concurrency limit reached" : "",
          } as Record<string, Json>,
        };
      }
      if (method === "POST" && !id) {
        if (agents.has(b.agentId!)) {
          return { status: 409, body: {} as Record<string, Json> };
        }
        agents.set(b.agentId!, 1);
        return {
          status: 201,
          body: { run: { id: "run-1" } } as Record<string, Json>,
        };
      }
      if (!agents.has(id)) {
        return { status: 404, body: {} as Record<string, Json> };
      }
      if (method === "POST" && tail === "/runs") {
        const n = agents.get(id)! + 1;
        agents.set(id, n);
        return {
          status: 201,
          body: { run: { id: `run-${n}` } } as Record<string, Json>,
        };
      }
      if (method === "POST") {
        return { status: 200, body: {} as Record<string, Json> };
      }
      if (tail === "/runs") {
        return {
          status: 200,
          body: {
            items: o.runs
              .slice(0, o.visible?.() ?? agents.get(id)!)
              .map((_, i) => ({ id: `run-${i + 1}` }))
              .reverse(),
          } as Record<string, Json>,
        };
      }
      const run = tail.match(/run-(\d+)/)?.[1];
      if (run) {
        return {
          status: 200,
          body: {
            status: "FINISHED",
            result: o.runs[+run - 1]!.text,
          } as Record<string, Json>,
        };
      }
      return {
        status: 200,
        body: {
          latestRunId: `run-${agents.get(id)}`,
        } as Record<string, Json>,
      };
    },
    async sse(url, { headers }) {
      log.push({ method: "SSE", url });
      const reply = (status: number, events: Sse[] = []) => ({
        status,
        headers: o.retention
          ? {
              "x-cursor-stream-retention-seconds": String(o.retention),
            }
          : ({} as Record<string, string>),
        events: (async function* () {
          yield* events;
        })(),
      });
      if (o.expired?.()) return reply(410);
      const run = url.match(/run-(\d+)/)?.[1];
      if (!run) return reply(404);
      const events = o.runs[+run - 1]!.events;
      const last = headers["last-event-id"];
      const at = last ? events.findLastIndex((e) => e.id === last) : -1;
      if (last && at < 0) return reply(400);
      return reply(200, [
        { event: "status", data: { status: "RUNNING" } },
        ...events.slice(at + 1, o.cut?.()),
      ]);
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
    automation: cursorAutomation({
      id: "x",
      webhookKey: key,
      apiKey: key,
      settingsLiveIn,
      net,
    }),
  };
}

export function dieAt(
  store: MemoryStore,
  op: string,
  when: (detail: unknown) => boolean,
) {
  store.before = (o, d) => {
    if (o === op && when(d)) throw new Crash();
  };
}

export const dies = (p: Promise<unknown>) => assert.rejects(p, Crash);

export const use = (i: number, extra: object = {}) => ({
  id: `e${i}`,
  type: "agent.tool_use",
  name: "bash",
  input: {},
  processed_at: "2026-12-26T10:00:00Z",
  ...extra,
});

export const res = (i: number, extra: object = {}) => ({
  id: `r${i}`,
  type: "agent.tool_result",
  tool_use_id: `e${i}`,
  content: [],
  processed_at: "2026-12-26T10:00:01Z",
  ...extra,
});

export const idle = (why = "end_turn", id = "i1") => ({
  id,
  type: "session.status_idle",
  stop_reason: { type: why },
});

export const said = {
  id: "m1",
  type: "agent.message",
  content: [{ type: "text", text: "{}" }],
};

export function fakeClaude(o: {
  live?: () => object[];
  stored: () => object[];
  threads?: Record<string, object[]>;
  status?: () => string;
  fail?: (url: string) => number | undefined;
}) {
  const sent: unknown[] = [];
  const net: Net = {
    async request(method, url, { body }) {
      if (method === "POST") {
        sent.push(body);
        return {
          status: 200,
          body: (url.endsWith("/events")
            ? { data: [{ id: `sent-${sent.length}` }] }
            : { id: "s1" }) as Record<string, Json>,
        };
      }
      const bad = o.fail?.(url);
      if (bad) return { status: bad, body: {} as Record<string, Json> };
      const page = (data: object[]) => ({
        status: 200,
        body: { data: data as Json } as Record<string, Json>,
      });
      const t = url.match(/threads\/([^/?]+)\/events/)?.[1];
      if (t) return page(o.threads![t]!);
      if (url.includes("/threads?")) {
        return page([
          { id: "main", parent_thread_id: null },
          ...Object.keys(o.threads ?? {}).map((id) => ({
            id,
            parent_thread_id: "main",
          })),
        ]);
      }
      if (url.includes("/events?")) {
        return page(
          url.includes("order=desc") ? [...o.stored()].reverse() : o.stored(),
        );
      }
      return {
        status: 200,
        body: { status: o.status?.() ?? "idle" } as Record<string, Json>,
      };
    },
    async sse() {
      return {
        status: 200,
        headers: {},
        events: (async function* () {
          for (const data of o.live?.() ?? []) {
            yield { event: "m", data: data as Record<string, Json> };
          }
        })(),
      };
    },
  };
  return {
    sent,
    runner: claudeManaged({
      apiKey: key,
      agent: "a",
      environment: "e",
      network: { managedIn: "environment e" },
      net,
    }),
  };
}

export const claudeAgent = agent(def("anthropic"));

export type RawEntryInput = RawEntry;
