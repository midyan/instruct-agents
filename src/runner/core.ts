// Reference behaviour of the library around an adapter. It exists to test the types with failures
// injected. It is not the implementation: the store is in memory and local runs need an explicit runner.
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import type { AgentEvent } from "../runtime/types.js";
import { defaultFileRunStore } from "./file-store.js";
import type {
  AgentRunner,
  Channel,
  ChannelCapability,
  EventDraft,
  Json,
  LaunchReply,
  LogReport,
  LogState,
  Loss,
  ProviderIds,
  RawBatch,
  RawEntry,
  RequestField,
  Run,
  Runnable,
  RunError,
  RunEvent,
  RunnerCapabilities,
  RunOptions,
  RunOutcome,
  RunRef,
  RunRequest,
  RunStore,
  Slot,
  ToolRecord,
  Turn,
  TurnStatus,
} from "./interface.js";

export const TOOL_CHANNELS: Channel[] = [
  "tool_calls",
  "tool_arguments",
  "tool_output",
];
export const ALL_CHANNELS: Channel[] = [
  ...TOOL_CHANNELS,
  "messages",
  "permissions",
  "usage",
];
const LIB = "library"; // id space of entries written by us
const DEFAULT_TIMEOUT_MS = 15 * 60_000; // as today
const MAX_PROMPTS = 3; // as today: one task and two repairs
const hash = (v: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(v) ?? "")
    .digest("hex")
    .slice(0, 16);

export class Crash extends Error {} // thrown by tests to end "the process" at an exact point
export class RunNotStartedError extends Error {
  errors: RunError[];
  constructor(errors: RunError[]) {
    super(errors.map((e) => e.message).join("; "));
    this.errors = errors;
  }
}
export class IncompleteLogsError extends Error {
  outcome: RunOutcome<unknown>;
  constructor(outcome: RunOutcome<unknown>) {
    super(`Logs are ${outcome.logs.overall}`);
    this.outcome = outcome;
  }
}
export const problem = (
  code: RunError["code"],
  message: string,
  retryable = false,
): RunError => ({ code, message, retryable });

/** Fails on a dirty or unpushed checkout, because the remote agent would not see those changes. */
export function currentCommit(cwd: string): string {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  if (git("status", "--porcelain") !== "")
    throw new Error(
      "There are uncommitted changes. Commit and push them first.",
    );
  if (git("branch", "-r", "--contains", "HEAD") === "")
    throw new Error("The current commit is not pushed.");
  return git("rev-parse", "HEAD");
}

// ---------- Store ----------

type Row = RawEntry & { pos: number; turn: number; receivedAt: string };
export class MemoryStore implements RunStore {
  runs = new Map<
    string,
    {
      ref: RunRef;
      hash: string;
      rows: Row[];
      keys: Map<string, string>;
      cursors: Map<number, string>;
      fence: number;
      held: boolean;
    }
  >();
  /** Test hook. Runs before each write and may throw `Crash`. */
  before: (op: "create" | "saveTurn" | "append", detail: unknown) => void =
    () => {};
  now: () => number = () => Date.now();
  #run(id: string) {
    const r = this.runs.get(id);
    if (!r) throw new Error(`No run ${id}`);
    return r;
  }
  #fenced(id: string, fence: number) {
    const r = this.#run(id);
    if (fence !== r.fence || !r.held) throw new Error("Stale lease");
    return r;
  }
  /** What a restart looks like to the next process: the old lease has expired. */
  restart() {
    this.before = () => {};
    for (const r of this.runs.values()) r.held = false;
  }

  async create(ref: RunRef, requestHash: string) {
    for (const r of this.runs.values())
      if (r.ref.launchKey === ref.launchKey) {
        if (r.hash !== requestHash)
          throw new Error(
            `Launch key "${ref.launchKey}" was used for a different request`,
          );
        return { created: false, ref: structuredClone(r.ref) };
      }
    this.before("create", ref);
    this.runs.set(ref.runId, {
      ref: structuredClone(ref),
      hash: requestHash,
      rows: [],
      keys: new Map(),
      cursors: new Map(),
      fence: 0,
      held: false,
    });
    return { created: true, ref };
  }
  async load(key: { runId: string } | { launchKey: string }) {
    for (const r of this.runs.values())
      if (
        "runId" in key
          ? r.ref.runId === key.runId
          : r.ref.launchKey === key.launchKey
      )
        return structuredClone(r.ref);
    return null;
  }
  async lease(runId: string) {
    const r = this.#run(runId);
    if (r.held) return null;
    r.held = true;
    const fence = ++r.fence;
    return {
      fence,
      renew: async () => {
        this.#fenced(runId, fence);
      },
      release: async () => {
        if (r.fence === fence) r.held = false;
      },
    };
  }
  async saveTurn(runId: string, turn: Turn, fence: number) {
    this.before("saveTurn", turn);
    this.#fenced(runId, fence).ref.turns[turn.n - 1] = structuredClone(turn);
  }
  async append(
    runId: string,
    turn: number,
    entries: RawEntry[],
    o: { fence: number; cursor?: string },
  ) {
    this.before("append", entries);
    const r = this.#fenced(runId, o.fence);
    const conflicts: string[] = [];
    for (const e of entries) {
      const key = `${e.idSpace}\n${e.id}`,
        h = hash([e.kind, e.payload]),
        known = r.keys.get(key);
      if (known !== undefined) {
        if (known !== h) conflicts.push(e.id);
        continue;
      }
      r.keys.set(key, h);
      r.rows.push({
        ...e,
        pos: r.rows.length + 1,
        turn,
        receivedAt: new Date(this.now()).toISOString(),
      });
    }
    if (o.cursor !== undefined) r.cursors.set(turn, o.cursor);
    return { conflicts };
  }
  async *read(runId: string, afterPos = 0) {
    yield* this.#run(runId).rows.slice(afterPos);
  }
  async cursor(runId: string, turn: number) {
    return this.#run(runId).cursors.get(turn);
  }
  async *unfinished() {
    for (const r of this.runs.values())
      if (r.ref.turns.some((t) => t.phase !== "ended" || !t.logClosed))
        yield structuredClone(r.ref);
  }
}

// ---------- Projection: saved entries in, events and records out ----------

export function project(
  row: Row,
  runId: string,
  reader: AgentRunner["read"],
  version = reader?.version ?? 0,
): RunEvent[] {
  const mapped =
    row.idSpace === LIB
      ? [row.payload as unknown as EventDraft]
      : reader!.map(row);
  const drafts: EventDraft[] =
    mapped === "unknown"
      ? [
          {
            type: "log.gap",
            data: {
              reason: "unknown_event",
              affects: ALL_CHANNELS,
              detail: row.kind,
            },
          },
        ]
      : "skip" in mapped
        ? []
        : mapped;
  return drafts.map((d, i) => ({
    ...d,
    id: `${row.pos}.${i}.v${version}`,
    cursor: Buffer.from(`${version}.${row.pos}.${i}`).toString("base64url"),
    runId,
    turn: row.turn,
    agent: row.agent,
    observedAt: row.receivedAt,
    occurredAt: row.occurredAt ?? null,
  }));
}
const readCursor = (c?: string) => {
  const [version = -1, pos = 0, index = -1] = c
    ? Buffer.from(c, "base64url").toString().split(".").map(Number)
    : [];
  return { version, pos, index };
};

async function* eventsAfter(
  store: RunStore,
  runId: string,
  reader: AgentRunner["read"],
  after?: string,
): AsyncIterable<RunEvent> {
  const version = reader?.version ?? 0,
    from = readCursor(after),
    remapped = after !== undefined && from.version !== version;
  for await (const row of store.read(
    runId,
    remapped ? 0 : Math.max(0, from.pos - 1),
  ))
    for (const [i, e] of project(row, runId, reader).entries()) {
      const seen =
        row.pos < from.pos || (row.pos === from.pos && i <= from.index);
      if (seen && !remapped) continue;
      yield seen ? { ...e, replaces: `${row.pos}.${i}.v${from.version}` } : e;
    }
}

const isMissing = (s: Slot) => "missing" in s;
export function toolRecords(
  events: RunEvent[],
  runEnded: boolean,
): ToolRecord[] {
  const all: ToolRecord[] = [];
  const ended = new Set<ToolRecord>();
  const find = (e: RunEvent, callId: string) => {
    let r =
      all.findLast((x) => x.callId === callId && x.turn === e.turn) ??
      all.findLast((x) => x.callId === callId);
    if (!r) {
      all.push(
        (r = {
          callId,
          turn: e.turn,
          agent: e.agent,
          arguments: { missing: "not_captured" },
          result: { missing: "not_captured" },
          status: "unknown",
          startedAt: null,
          endedAt: null,
        }),
      );
    }
    return r;
  };
  for (const e of events) {
    if (e.type === "tool.updated") {
      const r = find(e, e.data.callId);
      r.startedAt ??= e.occurredAt ?? e.observedAt;
      for (const k of ["name", "title", "kind"] as const)
        if (e.data[k]) r[k] = e.data[k];
      if (
        e.data.arguments &&
        (!isMissing(e.data.arguments) || isMissing(r.arguments))
      )
        r.arguments = e.data.arguments; // unknown never overwrites known
    } else if (e.type === "tool.ended") {
      const r = find(e, e.data.callId);
      r.status = e.data.status;
      r.endedAt = e.occurredAt ?? e.observedAt;
      ended.add(r);
      if (!isMissing(e.data.result) || isMissing(r.result))
        r.result = e.data.result;
      if (e.data.exitCode !== undefined) r.exitCode = e.data.exitCode;
    }
  }
  return runEnded ? all : all.filter((r) => ended.has(r));
}

const RANK: LogState[] = [
  "complete",
  "unverified",
  "incomplete",
  "unavailable",
];
export function logReport(
  events: RunEvent[],
  ref: RunRef,
  channels: Record<Channel, ChannelCapability>,
  required: Channel[] = [],
): LogReport {
  const lost: Loss[] = events.flatMap((e) =>
    e.type === "log.gap" ? [{ turn: e.turn, ...e.data }] : [],
  );
  for (const t of ref.turns) {
    if (t.phase === "unknown" || t.phase === "sending")
      lost.push({
        turn: t.n,
        reason: "not_known_if_started",
        affects: ALL_CHANNELS,
      });
    else if (!t.logClosed && t.phase !== "rejected" && t.phase !== "saved")
      lost.push({ turn: t.n, reason: "end_not_seen", affects: ALL_CHANNELS });
  }
  for (const c of toolRecords(events, true)) {
    const add = (reason: string, ...affects: Channel[]) =>
      lost.push({ turn: c.turn, callId: c.callId, reason, affects });
    if (c.startedAt === null) add("start_not_seen", "tool_calls");
    if ("missing" in c.arguments && c.arguments.missing !== "redacted")
      add(c.arguments.missing, "tool_arguments");
    if ("cutFrom" in c.arguments) add("cut", "tool_arguments");
    if ("missing" in c.result && c.result.missing !== "redacted")
      add(c.result.missing, "tool_output");
    if ("cutFrom" in c.result) add("cut", "tool_output");
    if (c.status === "unknown") add("outcome_not_known", "tool_calls");
  }
  const out = Object.fromEntries(
    ALL_CHANNELS.map((ch) => {
      const cap = channels[ch],
        losses = lost
          .filter((l) => l.affects.includes(ch))
          .map((l) => l.reason),
        silent = cap.silent ?? [];
      const state: LogState = !cap.available
        ? "unavailable"
        : losses.length
          ? "incomplete"
          : silent.length
            ? "unverified"
            : "complete";
      return [
        ch,
        {
          state,
          because: !cap.available
            ? ["this runner cannot show it"]
            : [...new Set([...losses, ...silent])],
        },
      ];
    }),
  ) as LogReport["channels"];
  const overall = [...TOOL_CHANNELS, ...required]
    .map((c) => out[c].state)
    .reduce((a, b) => (RANK.indexOf(b) > RANK.indexOf(a) ? b : a));
  return { overall, channels: out, lost };
}

/** Today's `onEvent`, fed from the saved log. It stays free of arguments and output, as now. */
export function toAgentEvent(e: RunEvent): AgentEvent | undefined {
  const base = {
    sessionId: e.runId,
    at: Date.parse(e.occurredAt ?? e.observedAt),
  };
  switch (e.type) {
    case "message":
      return {
        ...base,
        type:
          e.data.role === "assistant"
            ? "agent_message_chunk"
            : "agent_thought_chunk",
        text: e.data.text,
      };
    case "tool.updated":
      return {
        ...base,
        type: "tool_call_update",
        toolCallId: e.data.callId,
        name: e.data.name,
        title: e.data.title,
        kind: e.data.kind as never,
      };
    case "tool.ended":
      return {
        ...base,
        type: "tool_call_update",
        toolCallId: e.data.callId,
        status: e.data.status,
      };
    case "tool.output":
      return { ...base, type: "terminal_output_chunk", text: e.data.text };
    case "permission.requested":
      return {
        ...base,
        type: "permission_request",
        toolCallId: e.data.callId,
        title: e.data.title,
        kind: e.data.kind as never,
      };
    case "permission.resolved":
      return {
        ...base,
        type: "permission_outcome",
        toolCallId: e.data.callId,
        outcome: e.data.decision === "allow" ? "allowed" : "denied",
      };
    case "log.gap":
      return {
        ...base,
        type: "unknown_update",
        sessionUpdate: `log.gap:${e.data.reason}`,
      };
  }
}

// ---------- Checks before launch ----------

const PRIVATE_HOST =
  /^(localhost|.*\.(localhost|local|internal)|127\..*|0\.0\.0\.0|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|\[(::1?|f[cd].*|fe80.*|::ffff:.*)\])$/i;
/** For runners on another machine. A tunnel to the caller's machine is later work. */
export function remoteMcpProblems(
  servers: RunRequest["mcpServers"],
): RunError[] {
  return (servers ?? []).flatMap((s) => {
    if (!("url" in s))
      return [
        problem(
          "unsupported",
          `MCP server "${s.name}" is a command on this machine. A remote agent needs an HTTPS URL.`,
        ),
      ];
    const u = new URL(s.url);
    return PRIVATE_HOST.test(u.hostname)
      ? [
          problem(
            "unsupported",
            `MCP server "${s.name}" is at ${u.hostname}, which the remote agent cannot reach.`,
          ),
        ]
      : [];
  });
}
/** A runner that cannot read has no channels, whatever it declares. */
const capabilitiesOf = (
  runner: AgentRunner,
  r: RunRequest,
): RunnerCapabilities => {
  const c = runner.capabilities(r);
  return runner.read
    ? c
    : {
        ...c,
        channels: Object.fromEntries(
          ALL_CHANNELS.map((k) => [k, { available: false }]),
        ) as RunnerCapabilities["channels"],
      };
};
const isSet = (r: RunRequest, k: RequestField) =>
  r[k] !== undefined && k !== "cwd";
async function preflight<TOut>(
  runner: AgentRunner,
  r: RunRequest,
  caps: RunnerCapabilities,
  o: RunOptions<TOut>,
  detached: boolean,
) {
  const errors: RunError[] = [];
  for (const k of Object.keys(r) as RequestField[]) {
    if (
      !isSet(r, k) ||
      caps.accepts.includes(k) ||
      caps.notApplied?.includes(k)
    )
      continue;
    const names = k === "local" ? Object.keys(r.local!).join(", ") : k;
    errors.push(
      problem(
        "unsupported",
        `Runner "${runner.id}" does not support: ${names}`,
      ),
    );
  }
  for (const [ch, need] of Object.entries(o.requireLogs ?? {}) as [
    Channel,
    string,
  ][]) {
    const c = caps.channels[ch];
    if (!c.available)
      errors.push(
        problem("unsupported", `Runner "${runner.id}" cannot show ${ch}`),
      );
    else if (need === "no_silent_loss" && c.silent?.length)
      errors.push(
        problem(
          "unsupported",
          `Runner "${runner.id}" can lose ${ch} with no sign: ${c.silent.join(", ")}`,
        ),
      );
  }
  if (detached && r.permissionPolicy?.decide)
    errors.push(
      problem(
        "unsupported",
        "launch() cannot keep a decide() callback. Pass it to attach(), or use byKind rules.",
      ),
    );
  return [...errors, ...((await runner.check?.(r)) ?? [])];
}

function resolveRunStore<TOut>(
  o: Pick<
    RunOptions<TOut>,
    "store" | "persistRawJournal" | "persistRawJournalDir"
  >,
  fallback: RunStore,
): RunStore {
  if (o.store !== undefined) {
    return o.store;
  }
  if (o.persistRawJournal) {
    return defaultFileRunStore(o.persistRawJournalDir);
  }
  return fallback;
}

// ---------- The run ----------

export type Definition<TIn, TOut> = {
  vendor: string;
  model: string;
  cwd: string;
  reasoningEffort?: "low" | "medium" | "high" | "xhigh";
  modelContextWindow?: number;
  defaultTimeoutMs?: number;
  prompt: (input: TIn) => string;
  parse: (text: string) => TOut;
};
export type Deps = {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  warn: (message: string) => void;
};
const realDeps: Deps = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  warn: (m) => process.emitWarning(m),
};
type Opts<TOut> = Pick<
  RunOptions<TOut>,
  | "permissionPolicy"
  | "onRunEvent"
  | "onEvent"
  | "onIncompleteLogs"
  | "requireLogs"
>;
const ENDED = ["succeeded", "failed", "cancelled"];

class Handle<TIn, TOut> implements Run<TOut> {
  ref: RunRef;
  #runner: AgentRunner;
  #store: RunStore;
  #def: Definition<TIn, TOut>;
  #o: Opts<TOut>;
  #d: Deps;
  #caps: RunnerCapabilities;
  #delivered = 0;
  #failures = 0;
  #lastError = "";
  constructor(
    ref: RunRef,
    runner: AgentRunner,
    store: RunStore,
    def: Definition<TIn, TOut>,
    o: Opts<TOut>,
    d: Deps,
  ) {
    this.ref = ref;
    this.#runner = runner;
    this.#store = store;
    this.#def = def;
    this.#o = o;
    this.#d = d;
    this.#caps = capabilitiesOf(runner, {
      prompt: "",
      vendor: def.vendor,
      model: def.model,
      cwd: def.cwd,
    });
  }
  async #locked<T>(work: (fence: number) => Promise<T>): Promise<T> {
    for (let i = 0; ; i++) {
      const lease = await this.#store.lease(this.ref.runId, 30_000);
      if (lease) {
        const beat = setInterval(
          () => void lease.renew().catch(() => {}),
          10_000,
        );
        try {
          this.ref = (await this.#store.load({ runId: this.ref.runId }))!;
          return await work(lease.fence);
        } finally {
          clearInterval(beat);
          await lease.release();
        }
      }
      if (i > 400) throw new Error("Another process is working on this run");
      await this.#d.sleep(250);
    }
  }
  async #save(turn: Turn, fence: number, change: Partial<Turn>) {
    Object.assign(turn, change);
    await this.#store.saveTurn(this.ref.runId, turn, fence);
  }
  async #events() {
    const out: RunEvent[] = [];
    for await (const e of eventsAfter(
      this.#store,
      this.ref.runId,
      this.#runner.read,
    ))
      out.push(e);
    return out;
  }
  async #note(turn: number, fence: number, id: string, draft: EventDraft) {
    await this.#append(turn, fence, {
      entries: [
        {
          idSpace: LIB,
          id,
          kind: draft.type,
          payload: draft as unknown as Json,
        },
      ],
    });
  }

  // ----- launch and repair: the only code that starts paid work -----

  /** Decides from the saved phase whether sending is safe. */
  async #send(
    turn: Turn,
    fence: number,
    safeForMs: number,
    send: (c: {
      runId: string;
      save(ids: ProviderIds): Promise<void>;
      signal: AbortSignal;
    }) => Promise<LaunchReply>,
  ): Promise<LaunchReply> {
    if (turn.phase === "sending" || turn.phase === "unknown") {
      // we may have sent it before
      const found = await this.#runner
        .find?.(this.ref, turn)
        .catch(() => "unclear" as const);
      if (found && typeof found === "object") {
        await this.#save(turn, fence, {
          phase: "accepted",
          ids: { ...turn.ids, ...found },
        });
        return { status: "accepted", ids: turn.ids };
      }
      const protectedByProvider =
        this.#d.now() - Date.parse(turn.sentAt!) < safeForMs;
      if (found !== "not_found" && !protectedByProvider) {
        await this.#save(turn, fence, { phase: "unknown" });
        return {
          status: "unknown",
          why: "It was sent before, and the provider cannot tell us if it started",
        };
      }
    }
    await this.#save(turn, fence, {
      phase: "sending",
      sentAt: new Date(this.#d.now()).toISOString(),
    });
    let reply: LaunchReply;
    try {
      reply = await send({
        runId: this.ref.runId,
        save: (ids) =>
          this.#save(turn, fence, { ids: { ...turn.ids, ...ids } }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (e) {
      if (e instanceof Crash) throw e;
      reply = { status: "unknown", why: String(e) };
    }
    await this.#save(
      turn,
      fence,
      reply.status === "accepted"
        ? { phase: "accepted", ids: { ...turn.ids, ...reply.ids } }
        : { phase: reply.status },
    );
    return reply;
  }
  start(request: RunRequest): Promise<LaunchReply & { existing?: boolean }> {
    return this.#locked(async (fence) => {
      const turn = this.ref.turns[0]!;
      if (turn.phase === "accepted" || turn.phase === "ended")
        return { status: "accepted", ids: turn.ids, existing: true };
      const before = turn.phase,
        reply = await this.#send(
          turn,
          fence,
          this.#caps.repeatLaunchSafeForMs,
          (c) => this.#runner.launch(request, c),
        );
      return {
        ...reply,
        existing: before === "sending" || before === "unknown",
      };
    });
  }

  // ----- reading -----

  async #append(turn: number, fence: number, batch: RawBatch) {
    const entries = [...batch.entries];
    if (batch.gap)
      entries.push({
        idSpace: LIB,
        id: `gap/${turn}/${batch.gap.reason}/${batch.gap.callId ?? ""}`,
        kind: "log.gap",
        payload: { type: "log.gap", data: batch.gap } as unknown as Json,
      });
    const { conflicts } = await this.#store.append(
      this.ref.runId,
      turn,
      entries,
      { fence, cursor: batch.cursor },
    );
    for (const id of conflicts) {
      const e = entries.find((x) => x.id === id)!,
        m = e.idSpace === LIB ? [] : this.#runner.read!.map(e);
      if (m === "unknown" || (!("skip" in m) && m.length > 0))
        await this.#note(turn, fence, `gap/conflict/${id}`, {
          type: "log.gap",
          data: {
            reason: "same_id_different_content",
            affects: ALL_CHANNELS,
            detail: id,
          },
        });
    }
    await this.#deliver(fence);
  }
  async #deliver(fence: number) {
    let asked = false;
    for await (const row of this.#store.read(this.ref.runId, this.#delivered)) {
      this.#delivered = row.pos;
      for (const e of project(row, this.ref.runId, this.#runner.read)) {
        asked ||= e.type === "permission.requested";
        try {
          this.#o.onRunEvent?.(e);
          const old = this.#o.onEvent && toAgentEvent(e);
          if (old) this.#o.onEvent!(old);
        } catch (err) {
          this.#d.warn(`An event callback threw: ${err}`);
        }
      }
    }
    if (asked) await this.#answerOpen(fence);
  }
  async #openRequests() {
    const all = await this.#events(),
      done = new Set(
        all.flatMap((e) =>
          e.type === "permission.resolved" || e.type === "tool.ended"
            ? [e.data.callId]
            : [],
        ),
      );
    return all.flatMap((e) =>
      e.type === "permission.requested" && !done.has(e.data.callId)
        ? [{ turn: e.turn, ...e.data }]
        : [],
    );
  }
  async #answerOpen(fence: number) {
    const { decide } = this.#o.permissionPolicy ?? {},
      rules = this.#o.permissionPolicy?.byKind ?? this.ref.rules;
    if (!decide && !rules) return; // waits for respond()
    for (const q of await this.#openRequests()) {
      const strictest = Object.values(rules ?? {}).includes("deny")
        ? "deny"
        : "allow";
      const decision = decide
        ? await decide({
            sessionId: this.ref.runId,
            toolCall: {
              toolCallId: q.callId,
              title: q.title,
              kind: q.kind as never,
            },
          })
        : q.kind
          ? (rules![q.kind as keyof typeof rules] ?? "allow")
          : strictest;
      await this.#answer(q.turn, fence, q.callId, decision, "policy");
    }
  }
  async #answer(
    turn: number,
    fence: number,
    callId: string,
    decision: "allow" | "deny",
    by: "policy" | "caller",
  ) {
    await this.#runner.respond!(this.ref.turns[turn - 1]!, callId, decision);
    await this.#note(turn, fence, `permission/${turn}/${callId}`, {
      type: "permission.resolved",
      data: { callId, decision, by },
    });
  }

  async #readTurn(
    turn: Turn,
    fence: number,
    until: number,
    signal?: AbortSignal,
  ): Promise<TurnStatus | null> {
    const read = this.#runner.read!;
    for (let tries = 1; ; tries++) {
      const stop = AbortSignal.any([
        AbortSignal.timeout(
          Math.max(1, Math.min(until - this.#d.now(), 2 ** 31 - 1)),
        ),
        ...(signal ? [signal] : []),
      ]);
      let closed = false,
        status: TurnStatus | undefined;
      try {
        for await (const b of read.follow(turn, {
          cursor: await this.#store.cursor(this.ref.runId, turn.n),
          signal: stop,
        })) {
          await this.#append(turn.n, fence, b);
          closed ||= !!b.ended;
        }
        this.#failures = 0;
      } catch (e) {
        if (e instanceof Crash) throw e;
        this.#failures++;
        this.#lastError = String(e);
      }
      try {
        status = await read.status(turn);
        if (ENDED.includes(status.state) && read.history) {
          // started after the end was seen, so finishing it is proof
          closed = false;
          for await (const b of read.history(turn, { signal: stop }))
            await this.#append(turn.n, fence, b);
          closed = true;
        }
      } catch (e) {
        if (e instanceof Crash) throw e;
        this.#failures++;
        this.#lastError = String(e);
      }
      if (status)
        await this.#note(turn.n, fence, `state/${turn.n}/${hash(status)}`, {
          type: "turn.state",
          data: status,
        });
      if (status && ENDED.includes(status.state) && (closed || tries >= 3)) {
        await this.#save(turn, fence, { phase: "ended", logClosed: closed });
        return status;
      }
      if (
        status?.state === "needs_input" &&
        (await this.#openRequests()).length > 0
      )
        return status;
      if (this.#failures >= 10 || this.#d.now() >= until || signal?.aborted)
        return status ?? null;
      await this.#d.sleep(Math.min(1000 * tries, 15_000));
    }
  }
  async #adoptProviderTurns(fence: number) {
    for (const { ids, startedAt } of (await this.#runner.read?.turns?.(
      this.ref,
    )) ?? []) {
      const agrees = (t: Turn) =>
        Object.entries(ids).every(
          ([k, v]) => t.ids[k] === undefined || t.ids[k] === v,
        );
      const known = this.ref.turns.find(
        (t) => t.phase !== "rejected" && agrees(t),
      );
      if (known) {
        if (Object.keys(ids).some((k) => !known.ids[k]))
          await this.#save(known, fence, { ids: { ...known.ids, ...ids } });
        continue;
      }
      const turn: Turn = {
        n: this.ref.turns.length + 1,
        purpose: "provider_continued",
        phase: "accepted",
        ids,
        sentAt: startedAt,
      };
      this.ref.turns.push(turn);
      await this.#save(turn, fence, {});
    }
  }
  async #lastState() {
    return (await this.#events()).findLast((e) => e.type === "turn.state") as
      Extract<RunEvent, { type: "turn.state" }> | undefined;
  }
  async #cancelledBy() {
    return (await this.#events()).flatMap((e) =>
      e.type === "cancel.requested" ? [e.data.by] : [],
    )[0];
  }

  /** One pass under the lease: read, answer approvals, repair. True once nothing is left to do. */
  #pass(until: number, signal?: AbortSignal): Promise<boolean> {
    return this.#locked(async (fence) => {
      if (!this.#runner.read) return true;
      await this.#deliver(fence);
      await this.#answerOpen(fence);
      for (let first = true; ; first = false) {
        try {
          await this.#adoptProviderTurns(fence);
        } catch (e) {
          if (e instanceof Crash) throw e;
          this.#failures++;
          this.#lastError = String(e);
        }
        for (const t of this.ref.turns)
          if (
            t.phase === "accepted" ||
            (first && t.phase === "ended" && !t.logClosed)
          )
            await this.#readTurn(t, fence, until, signal);
        const last = await this.#lastState(),
          quiet = last ? this.#d.now() - Date.parse(last.observedAt) : 0;
        const allEnded = this.ref.turns.every(
          (t) => t.phase === "ended" || t.phase === "rejected",
        );
        if (allEnded && quiet >= (this.#caps.settleMs ?? 0)) {
          if (!(await this.#repair(last, fence))) return true;
        } else if (
          this.ref.turns.some(
            (t) => t.phase === "unknown" || t.phase === "sending",
          )
        )
          return true;
        if (
          last?.data.state === "needs_input" ||
          this.#failures >= 10 ||
          this.#d.now() >= until ||
          signal?.aborted
        )
          return false;
        if (allEnded) await this.#d.sleep(15_000);
      }
    });
  }
  #valid(
    text: string | undefined,
  ): { ok: true; output: TOut } | { ok: false; why: string } {
    try {
      return { ok: true, output: this.#def.parse(text ?? "") };
    } catch (e) {
      return { ok: false, why: String(e) };
    }
  }
  /** Runs under the lease and saves the turn first, so two callers or a crash cannot pay twice. */
  async #repair(
    last: { data: TurnStatus } | undefined,
    fence: number,
  ): Promise<boolean> {
    const mine = this.ref.turns.filter(
      (t) => t.purpose !== "provider_continued",
    );
    if (
      last?.data.state !== "succeeded" ||
      this.#valid(last.data.text).ok ||
      !this.#runner.followUp ||
      (await this.#cancelledBy())
    )
      return false;
    if (mine.length >= MAX_PROMPTS || mine.some((t) => t.phase === "rejected"))
      return false;
    const turn: Turn = {
      n: this.ref.turns.length + 1,
      purpose: "repair",
      phase: "saved",
      ids: {},
    };
    this.ref.turns.push(turn);
    await this.#save(turn, fence, {});
    const reply = await this.#send(turn, fence, 0, (c) =>
      this.#runner.followUp!(
        this.ref,
        "Return only the JSON. Do not redo the work.",
        c,
      ),
    );
    return reply.status === "accepted";
  }

  // ----- what the caller sees -----

  async status() {
    const t = this.ref.turns.findLast(
      (x) => x.phase === "accepted" || x.phase === "ended",
    );
    if (!this.#runner.read || !t) throw new Error("This run cannot be read");
    return this.#runner.read.status(t);
  }
  async *events(o: { after?: string; signal?: AbortSignal } = {}) {
    let after = o.after;
    for (let ended = false; ;) {
      let any = false;
      for await (const e of eventsAfter(
        this.#store,
        this.ref.runId,
        this.#runner.read,
        after,
      )) {
        any = true;
        after = e.cursor;
        yield e;
      }
      if (o.signal?.aborted || (ended && !any)) return;
      if (!ended) ended = await this.#pass(this.#d.now() + 1000, o.signal);
      if (this.#failures >= 10)
        throw new Error(`Lost contact: ${this.#lastError}`);
    }
  }
  async sync(o: { budgetMs: number }) {
    return { ended: await this.#pass(this.#d.now() + o.budgetMs) };
  }
  respond(callId: string, decision: "allow" | "deny") {
    return this.#locked(async (fence) => {
      const q = (await this.#openRequests()).find((x) => x.callId === callId);
      if (!q || !this.#runner.respond)
        throw new Error(`No open request for ${callId}`);
      await this.#answer(q.turn, fence, callId, decision, "caller");
    });
  }
  cancel(by: "caller" | "deadline" = "caller") {
    return this.#locked(async (fence): ReturnType<Run<TOut>["cancel"]> => {
      const turn = this.ref.turns.findLast((t) => t.phase === "accepted");
      if (!this.#runner.cancel) return { state: "unsupported" };
      if (!turn)
        return {
          state:
            this.ref.turns.at(-1)!.phase === "ended"
              ? "already_ended"
              : "failed",
          why: "No turn is known to be running",
        };
      const r = await this.#runner.cancel(turn);
      if (r.state === "requested")
        await this.#note(turn.n, fence, "cancel", {
          type: "cancel.requested",
          data: { by },
        });
      return r;
    });
  }
  async cleanup(o: { evenIfLogsAreIncomplete?: boolean } = {}) {
    this.ref = (await this.#store.load({ runId: this.ref.runId }))!;
    const { lost } = logReport(
      await this.#events(),
      this.ref,
      this.#caps.channels,
    );
    if (!this.#runner.remove)
      return { done: false, why: "This runner cannot remove runs" };
    if (this.ref.turns.some((t) => t.phase !== "ended"))
      return { done: false, why: "The run has not ended" };
    if (lost.length && !o.evenIfLogsAreIncomplete)
      return {
        done: false,
        why: `Our log is missing ${lost.map((l) => l.reason).join(", ")}. The provider may hold the only copy.`,
      };
    await this.#runner.remove(this.ref);
    return { done: true };
  }
  async outcome(
    o: { signal?: AbortSignal; cancelOnAbort?: boolean } = {},
  ): Promise<RunOutcome<TOut>> {
    const deadline = this.ref.deadline
      ? Date.parse(this.ref.deadline)
      : Infinity;
    let ended = false,
      stopping = 0;
    while (!ended) {
      ended = await this.#pass(
        stopping
          ? this.#d.now() + 5000
          : Math.min(deadline, this.#d.now() + 60_000),
        o.signal && !stopping ? o.signal : undefined,
      );
      if (ended || this.#failures >= 10 || stopping > 3) break;
      if (stopping) {
        stopping++;
        continue;
      }
      if (o.signal?.aborted && !o.cancelOnAbort) throw o.signal.reason; // stop waiting, leave the run alone
      if (o.signal?.aborted || this.#d.now() >= deadline) {
        await this.cancel(o.signal?.aborted ? "caller" : "deadline").catch(
          () => {},
        );
        stopping = 1;
        continue;
      }
      if ((await this.#openRequests()).length) break;
    }
    return this.#build(
      o.signal?.aborted
        ? "caller"
        : this.#d.now() >= deadline && !ended
          ? "deadline"
          : undefined,
    );
  }
  async #build(stopped?: "caller" | "deadline"): Promise<RunOutcome<TOut>> {
    const events = await this.#events(),
      last = await this.#lastState(),
      readable = !!this.#runner.read;
    const logs = logReport(
      events,
      this.ref,
      this.#caps.channels,
      Object.keys(this.#o.requireLogs ?? {}) as Channel[],
    );
    const base = {
      ref: this.ref,
      logs,
      toolCalls: this.#caps.channels.tool_calls.available
        ? toolRecords(events, true)
        : null,
      usage:
        last?.data.usage ??
        events.findLast((e) => e.type === "usage")?.data.usage ??
        null,
      changes: last?.data.changes ?? [],
      vendorState: last?.data.vendorState ?? "",
      notApplied: this.ref.notApplied,
    };
    const by = (await this.#cancelledBy()) ?? stopped,
      st = last?.data.state,
      uncertain = this.ref.turns.some(
        (t) => t.phase === "unknown" || t.phase === "sending",
      );
    const end = (():
      | { state: "succeeded"; output: TOut }
      | {
          state:
            "failed" | "cancelled" | "timed_out" | "needs_input" | "unknown";
          error?: RunError;
        } => {
      if (by) return { state: by === "deadline" ? "timed_out" : "cancelled" };
      if (uncertain)
        return {
          state: "unknown",
          error: problem(
            "lost_contact",
            "A prompt was sent and we do not know if it started",
          ),
        };
      if (!readable) return { state: "unknown" };
      if (!st || st === "running")
        return {
          state: "unknown",
          error: problem("lost_contact", this.#lastError, true),
        };
      if (st !== "succeeded")
        return {
          state: st,
          ...(st === "failed" && { error: problem("agent", base.vendorState) }),
        };
      const v = this.#valid(last!.data.text);
      if (v.ok) return { state: "succeeded", output: v.output };
      const texts = new Map(
        events.flatMap((e) =>
          e.type === "turn.state" && e.data.text !== undefined
            ? [[e.turn, e.data.text] as const]
            : [],
        ),
      );
      return {
        state: "failed",
        error: {
          ...problem("invalid_output", v.why),
          attempts: [...texts.values()],
        },
      };
    })();
    const outcome = { ...base, ...end } as RunOutcome<TOut>,
      mode = this.#o.onIncompleteLogs ?? "warn";
    if (mode === "throw" && logs.overall !== "complete")
      throw new IncompleteLogsError(outcome);
    if (
      mode === "warn" &&
      (logs.overall === "incomplete" || logs.overall === "unavailable")
    )
      this.#d.warn(
        `Logs are ${logs.overall}: ${logs.lost.map((l) => l.reason).join(", ") || "this runner has none"}`,
      );
    return outcome;
  }
}

/** What `defineStructuredAgent` would add to the agent it returns today. */
export function runnable<TIn, TOut>(
  def: Definition<TIn, TOut>,
  deps: Partial<Deps> = {},
  fallbackStore: RunStore = new MemoryStore(),
  defaultRunner?: AgentRunner,
): Runnable<TIn, TOut> {
  const d = { ...realDeps, ...deps };
  const split = (args: unknown[]) =>
    (args.length > 1
      ? { input: args[0] as TIn, o: args[1] }
      : def.prompt.length === 0
        ? { input: undefined as TIn, o: args[0] }
        : { input: args[0] as TIn, o: undefined }) as {
      input: TIn;
      o: (RunOptions<TOut> & { launchKey?: string }) | undefined;
    };
  async function begin(
    input: TIn,
    o: RunOptions<TOut>,
    launchKey: string,
    detached: boolean,
  ) {
    const runner = o.runner ?? defaultRunner;
    if (!runner) {
      throw new Error(
        "Pass `runner` or bind a default local runner on the agent",
      );
    }
    const local = Object.fromEntries(
      (
        [
          "process",
          "env",
          "clientInfo",
          "onStderr",
          "onAgentStarted",
          "onSessionStarted",
          "trace",
          "transcriptRun",
          "transcriptMode",
        ] as const
      )
        .filter((k) => o[k] !== undefined && o[k] !== false)
        .map((k) => [k, o[k]]),
    );
    const p = o.permissionPolicy,
      restricts =
        !!p?.decide || Object.values(p?.byKind ?? {}).includes("deny");
    const request: RunRequest = Object.fromEntries(
      Object.entries({
        prompt: def.prompt(input),
        vendor: def.vendor,
        model: def.model,
        cwd: def.cwd,
        reasoningEffort: def.reasoningEffort,
        modelContextWindow: def.modelContextWindow,
        commit: o.commit,
        mcpServers: o.mcpServers?.length ? o.mcpServers : undefined,
        permissionPolicy: restricts ? p : undefined,
        local: Object.keys(local).length ? local : undefined,
      }).filter(([, v]) => v !== undefined),
    ) as RunRequest;
    const caps = capabilitiesOf(runner, request),
      errors = await preflight(runner, request, caps, o, detached);
    if (errors.length) return { errors };
    const limits = [o.timeoutMs, def.defaultTimeoutMs].filter(
      (x) => x !== undefined,
    ); // the shortest wins, with a default, as today
    const limit = Math.min(
        o.deadline ?? Infinity,
        d.now() + (limits.length ? Math.min(...limits) : DEFAULT_TIMEOUT_MS),
      ),
      store = resolveRunStore(o, fallbackStore);
    const ref: RunRef = {
      v: 1,
      runner: runner.id,
      runId: randomUUID(),
      launchKey,
      deadline: new Date(limit).toISOString(),
      // run() keeps today's default, which is to allow. A detached run with no rules waits for respond().
      ...((p || !detached) && { rules: p?.byKind ?? {} }),
      notApplied: (caps.notApplied ?? []).filter((k) => isSet(request, k)),
      turns: [{ n: 1, purpose: "task", phase: "saved", ids: {} }],
    };
    const { created, ref: saved } = await store.create(
      ref,
      hash([runner.id, { ...request, local: undefined }]),
    );
    const run = new Handle<TIn, TOut>(saved, runner, store, def, o, d);
    return { run, reply: await run.start(request), created };
  }
  return {
    async run(...args) {
      const { input, o = {} } = split(args),
        b = await begin(input, o, randomUUID(), false);
      if (b.errors) throw new RunNotStartedError(b.errors);
      if (b.reply.status === "rejected")
        throw new RunNotStartedError([b.reply.error]);
      const about = {
        name: undefined,
        model: def.model,
        vendor: def.vendor,
        startedAt: d.now(),
      };
      o.onLog?.({ type: "agent_start", ...about });
      await o.onRunStarted?.(b.run);
      const end = (outcome: "success" | "failure", error?: string) => {
        const endedAt = d.now();
        o.onLog?.({
          type: "agent_end",
          ...about,
          endedAt,
          durationMs: endedAt - about.startedAt,
          outcome,
          ...(error && { error }),
        });
      };
      try {
        const r = await b.run.outcome({
          signal: o.signal,
          cancelOnAbort: true,
        });
        end(
          r.state === "succeeded" ? "success" : "failure",
          "error" in r ? r.error?.message : undefined,
        );
        return r;
      } catch (e) {
        end("failure", String(e));
        throw e;
      }
    },
    async launch(...args) {
      const { input, o } = split(args),
        b = await begin(input, o!, o!.launchKey!, true);
      if (b.errors)
        return {
          status: "rejected",
          error: {
            ...b.errors[0]!,
            message: b.errors.map((e) => e.message).join("; "),
          },
        };
      if (b.reply.status === "rejected") return b.reply;
      if (b.reply.status === "unknown")
        return { status: "launch_unknown", ref: b.run.ref, why: b.reply.why };
      return { status: b.reply.existing ? "existing" : "launched", run: b.run };
    },
    async attach(key, o) {
      const store = resolveRunStore(o, fallbackStore),
        ref = await store.load(key);
      if (!ref) throw new Error("No such run in this store");
      if (ref.runner !== o.runner.id)
        throw new Error(`This run belongs to runner "${ref.runner}"`);
      return new Handle<TIn, TOut>(ref, o.runner, store, def, o, d);
    },
  };
}
