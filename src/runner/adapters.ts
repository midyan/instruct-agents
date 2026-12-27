// Adapter sketches: Cursor cloud, Cursor Automations, any webhook, Claude Managed Agents, and ACP over
// any host. Written from vendor documentation. None has been run against a live provider.
import {
  ALL_CHANNELS,
  TOOL_CHANNELS,
  problem,
  remoteMcpProblems,
} from "./core.js";
import type {
  AgentRunner,
  Channel,
  ChannelCapability,
  EventDraft,
  Json,
  LaunchReply,
  LogReader,
  NetworkPolicy,
  ProviderIds,
  RawBatch,
  RawEntry,
  RequestField,
  RunnerCapabilities,
  RunRequest,
  Slot,
  TurnStatus,
} from "./interface.js";

type Obj = { [key: string]: Json };
type Key = () => Promise<string>;
const obj = (v: unknown): Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {};
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const opt = (v: unknown): string | undefined =>
  typeof v === "string" && v !== "" ? v : undefined;

// ---------- HTTP. Every status other than the expected one is an error, never an empty answer ----------

export type Sse = { id?: string; event: string; data: Obj };
export type Net = {
  request(
    method: string,
    url: string,
    o: { headers: Record<string, string>; body?: Json },
  ): Promise<{ status: number; body: Obj }>;
  sse(
    url: string,
    o: { headers: Record<string, string>; signal: AbortSignal },
  ): Promise<{
    status: number;
    headers: Record<string, string>;
    events: AsyncIterable<Sse>;
  }>;
};
export const realNet: Net = {
  async request(method, url, { headers, body }) {
    const r = await fetch(url, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      redirect: "error",
      signal: AbortSignal.timeout(60_000),
    });
    const text = await r.text();
    let parsed: unknown = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      if (r.ok) throw new Error(`${url}: the answer is not JSON`);
    }
    return { status: r.status, body: obj(parsed) };
  },
  async sse(url, { headers, signal }) {
    const r = await fetch(url, {
      headers: { accept: "text/event-stream", ...headers },
      redirect: "error",
      signal,
    });
    return {
      status: r.status,
      headers: Object.fromEntries(r.headers),
      events: parseSse(r.body),
    };
  },
};
async function* parseSse(
  body: ReadableStream<Uint8Array> | null,
): AsyncIterable<Sse> {
  if (!body) return;
  let buffer = "";
  const decoder = new TextDecoder();
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true }).replaceAll("\r", "");
    for (
      let at;
      (at = buffer.indexOf("\n\n")) >= 0;
      buffer = buffer.slice(at + 2)
    ) {
      const field: Record<string, string> = {};
      for (const line of buffer.slice(0, at).split("\n")) {
        const [, k, v] = line.match(/^(\w+): ?(.*)$/) ?? [];
        if (k)
          field[k] =
            k === "data" && field.data !== undefined
              ? `${field.data}\n${v}`
              : v!;
      }
      if (field.data !== undefined)
        yield {
          id: field.id,
          event: field.event ?? "message",
          data: obj(JSON.parse(field.data)),
        };
    }
  }
}
async function get(
  net: Net,
  url: string,
  headers: Record<string, string>,
): Promise<Obj> {
  const r = await net.request("GET", url, { headers });
  if (r.status !== 200) throw new Error(`GET ${url} answered ${r.status}`);
  return r.body;
}
/** A refusal means nothing started. A timeout or a 5xx means we do not know. */
function refusal(status: number, body: Obj): LaunchReply {
  const message =
    str(obj(body.error).message) || str(body.message) || `HTTP ${status}`;
  if (status >= 500 || status === 408)
    return { status: "unknown", why: message };
  const code =
    status === 401 || status === 403
      ? "auth"
      : status === 429
        ? "rate_limit"
        : /concurren|limit/i.test(message)
          ? "capacity"
          : "invalid_request";
  return {
    status: "rejected",
    error: problem(code, message, code === "rate_limit" || code === "capacity"),
  };
}
async function requestCancel(
  net: Net,
  url: string,
  headers: Record<string, string>,
  body?: Json,
): ReturnType<NonNullable<AgentRunner["cancel"]>> {
  try {
    const r = await net.request("POST", url, { headers, body });
    return r.status < 300
      ? { state: "requested" }
      : r.status === 409
        ? { state: "already_ended", why: str(r.body.message) }
        : { state: "failed", why: `HTTP ${r.status}` };
  } catch (e) {
    return { state: "failed", why: String(e) };
  }
}

// ---------- Shared mapping ----------

const nothing = (): Record<Channel, ChannelCapability> =>
  Object.fromEntries(
    ALL_CHANNELS.map((c) => [c, { available: false }]),
  ) as Record<Channel, ChannelCapability>;
const LOST = { all: ALL_CHANNELS, tools: TOOL_CHANNELS };

/** Cursor says "completed" for failures too, in the cloud and locally. The result body says more. */
export function outcomeFromBody(body: Json | undefined): {
  status: "completed" | "failed" | "unknown";
  exitCode?: number;
} {
  const b = obj(body),
    ok = "success" in b ? obj(b.success) : undefined;
  const failed = [
    "failure",
    "error",
    "timeout",
    "permissionDenied",
    "rejected",
  ].find((k) => k in b && b[k] !== null && b[k] !== false);
  const exit =
    ok?.exitCode ??
    (failed ? obj(b[failed]).exitCode : undefined) ??
    b.exitCode;
  const status =
    failed || ok?.isError === true || b.isError === true
      ? "failed"
      : ok || "exitCode" in b
        ? "completed"
        : "unknown";
  return { status, ...(typeof exit === "number" && { exitCode: exit }) }; // a non-zero exit code is reported, not judged
}
const mcpHeaders = (h: unknown) =>
  Object.fromEntries(arr(h).map((x) => [str(x.name), str(x.value)]));

// ---------- Cursor cloud ----------

const CURSOR = "https://api.cursor.com/v1/agents";
/** Large payloads and Task subagents leave a mark. The one silent risk goes away once a live test passes. */
const cursorChannels: Record<Channel, ChannelCapability> = {
  tool_calls: {
    available: true,
    flagged: ["retention_expired", "subagent_log_not_read"],
    silent: ["failure_may_look_like_success"],
  },
  tool_arguments: { available: true, flagged: ["omitted_by_provider"] },
  tool_output: { available: true, flagged: ["omitted_by_provider"] },
  messages: { available: true },
  permissions: { available: false },
  usage: { available: true },
};
const CURSOR_STATE: Record<string, TurnStatus["state"]> = {
  FINISHED: "succeeded",
  ERROR: "failed",
  EXPIRED: "failed",
  CANCELLED: "cancelled",
};

function cursorReader(
  net: Net,
  headers: () => Promise<Record<string, string>>,
): LogReader {
  const run = (ids: ProviderIds) => {
    if (!ids.agentId || !ids.runId)
      throw new Error("Cursor has not told us the run id yet");
    return `${CURSOR}/${ids.agentId}/runs/${ids.runId}`;
  };
  return {
    version: 1,
    async status({ ids }) {
      const r = await get(net, run(ids), await headers()),
        s = str(r.status);
      return {
        state: CURSOR_STATE[s] ?? "running",
        vendorState: s,
        text: opt(r.result),
        changes: arr(obj(r.git).branches).map((b) => ({
          branch: opt(b.branch),
          prUrl: opt(b.prUrl),
        })),
      };
    },
    async *follow(turn, { cursor, signal }): AsyncIterable<RawBatch> {
      const url = `${run(turn.ids)}/stream`,
        auth = await headers();
      let r = await net.sse(url, {
        headers: { ...auth, ...(cursor && { "last-event-id": cursor }) },
        signal,
      });
      if (r.status === 400 && cursor) {
        cursor = undefined;
        r = await net.sse(url, { headers: auth, signal });
      } // known entries are skipped by id
      if (r.status === 410) {
        yield {
          entries: [],
          gap: { reason: "retention_expired", affects: LOST.all },
          ended: "gone",
        };
        return;
      }
      if (r.status !== 200)
        throw new Error(`Cursor stream answered ${r.status}`);
      // Cursor's SDK docs count the window from the start of the run, so a late first read may miss the beginning.
      const windowMs =
        Number(r.headers["x-cursor-stream-retention-seconds"] ?? NaN) * 1000;
      if (
        !cursor &&
        turn.sentAt &&
        Date.now() - Date.parse(turn.sentAt) > windowMs
      )
        yield {
          entries: [],
          gap: {
            reason: "first_read_after_retention_window",
            affects: LOST.all,
          },
        };
      let current: string | undefined,
        sameId = 0,
        broken = false;
      for await (const e of r.events) {
        if (e.event === "heartbeat") continue;
        if (e.event === "done") {
          if (!broken)
            yield { entries: [], cursor: current, ended: "end_marker" };
          return;
        }
        const done =
          e.id !== undefined && e.id !== current ? current : undefined; // two events can share an id, so save it only once it changes
        if (e.id !== undefined && e.id !== current) {
          current = e.id;
          sameId = 0;
        }
        broken ||= e.event === "error";
        const id =
          e.id === undefined
            ? `${turn.ids.runId}/-/${e.event}/${JSON.stringify(e.data)}`
            : `${turn.ids.runId}/${e.id}/${sameId++}/${e.event}`;
        yield {
          entries: [
            { idSpace: "cursor.stream", id, kind: e.event, payload: e.data },
          ],
          ...(done && !broken && { cursor: done }),
        };
      }
    },
    map: mapCursor,
  };
}
export function mapCursor(
  e: RawEntry,
): EventDraft[] | { skip: string } | "unknown" {
  const d = obj(e.payload);
  switch (e.kind) {
    case "assistant":
      return [
        { type: "message", data: { role: "assistant", text: str(d.text) } },
      ];
    case "thinking":
      return [
        { type: "message", data: { role: "reasoning", text: str(d.text) } },
      ];
    case "tool_call": {
      const callId = str(d.callId),
        cut = obj(d.truncated),
        name = opt(d.name);
      if (!callId) return "unknown";
      const slot = (v: Json | undefined, flag: Json | undefined): Slot =>
        flag
          ? v === undefined
            ? { missing: "omitted_by_provider" }
            : { value: v, cutFrom: null }
          : v === undefined
            ? { missing: "not_reported" }
            : { value: v };
      const out: EventDraft[] = [
        {
          type: "tool.updated",
          data: {
            callId,
            name,
            ...(d.args !== undefined || cut.args
              ? { arguments: slot(d.args, cut.args) }
              : {}),
          },
        },
      ];
      if (d.status === "running") return out;
      if (d.status !== "completed" && d.status !== "error") return "unknown";
      const seen = outcomeFromBody(d.result);
      out.push({
        type: "tool.ended",
        derived: true,
        data: {
          callId,
          ...seen,
          ...(d.status === "error" && { status: "failed" }),
          result: slot(d.result, cut.result),
        },
      });
      // A Task subagent is a cloud agent of its own, with its own id and log.
      if (name && /^task$/i.test(name))
        out.push({
          type: "log.gap",
          data: {
            reason: "subagent_log_not_read",
            affects: LOST.tools,
            callId,
            detail: opt(obj(obj(d.result).success).agentId),
          },
        });
      return out;
    }
    case "interaction_update": {
      const type = str(d.type);
      if (type === "turn-ended" && d.usage !== undefined)
        return [{ type: "usage", data: { usage: d.usage } }];
      if (type === "shell-tool-call-delta" && str(d.callId))
        return [
          {
            type: "tool.output",
            data: { callId: str(d.callId), text: str(d.content) },
          },
        ];
      return { skip: "documented as a richer copy of the simple events" };
    }
    case "status":
    case "result":
      return { skip: "read through status()" };
    case "error":
      return { skip: "the stream is opened again" };
    default:
      return "unknown";
  }
}

export type CursorOptions = {
  apiKey: Key;
  repo?: string; // URL. Then every run needs `commit`
  /** Cursor's API cannot set this. It is your statement of what the dashboard says. */
  network: "open" | { managedIn: string };
  secrets?: Record<string, Key>; // sent as environment variables, readable by the agent
  createPullRequest?: boolean;
  net?: Net;
};
export function cursorCloud(o: CursorOptions): AgentRunner {
  const net = o.net ?? realNet,
    headers = async () => ({
      authorization: `Basic ${Buffer.from(`${await o.apiKey()}:`).toString("base64")}`,
    });
  return {
    id: "cursor-cloud",
    capabilities: () => ({
      accepts: ["prompt", "vendor", "model", "commit", "mcpServers"],
      network: o.network,
      channels: cursorChannels,
      repeatLaunchSafeForMs: Infinity,
    }),
    async check(r) {
      return [
        ...(r.vendor === "cursor"
          ? []
          : [
              problem(
                "unsupported",
                `Cursor cloud cannot run vendor "${r.vendor}"`,
              ),
            ]),
        ...(o.repo && !r.commit
          ? [
              problem(
                "invalid_request",
                "Pass `commit`, the full SHA to start from",
              ),
            ]
          : []),
        ...(!o.repo && r.commit
          ? [
              problem(
                "invalid_request",
                "`commit` needs a `repo` on the runner",
              ),
            ]
          : []),
        ...(r.commit && !/^[0-9a-f]{40}$/i.test(r.commit)
          ? [problem("invalid_request", "`commit` must be a full SHA")]
          : []),
        ...remoteMcpProblems(r.mcpServers),
      ];
    },
    async launch(r, ctx) {
      const agentId = `bc-${ctx.runId}`;
      await ctx.save({ agentId }); // our id, saved first: a repeat cannot create a second agent
      const envVars: Obj = {};
      for (const [k, v] of Object.entries(o.secrets ?? {}))
        envVars[k] = await v();
      const res = await net.request("POST", CURSOR, {
        headers: await headers(),
        body: {
          agentId,
          prompt: { text: r.prompt },
          model: { id: r.model },
          autoCreatePR: o.createPullRequest ?? false,
          ...(o.repo && { repos: [{ url: o.repo, startingRef: r.commit! }] }),
          ...(o.secrets && { envVars }),
          ...(r.mcpServers && {
            mcpServers: r.mcpServers.flatMap((s): Obj[] =>
              "url" in s
                ? [
                    {
                      name: s.name,
                      type: s.type,
                      url: s.url,
                      headers: mcpHeaders(s.headers),
                    },
                  ]
                : [],
            ),
          }),
        },
      });
      if (res.status === 409)
        return {
          status: "accepted",
          ids: {
            agentId,
            runId: str(
              (await get(net, `${CURSOR}/${agentId}`, await headers()))
                .latestRunId,
            ),
          },
        };
      return res.status < 300
        ? {
            status: "accepted",
            ids: { agentId, runId: str(obj(res.body.run).id) },
          }
        : refusal(res.status, res.body);
    },
    read: cursorReader(net, headers),
    async followUp(ref, text) {
      const { agentId } = ref.turns.findLast((t) => t.ids.agentId)!.ids;
      const res = await net.request("POST", `${CURSOR}/${agentId}/runs`, {
        headers: await headers(),
        body: { prompt: { text } },
      });
      return res.status < 300
        ? {
            status: "accepted",
            ids: { agentId: agentId!, runId: str(obj(res.body.run).id) },
          }
        : refusal(res.status, res.body);
    },
    cancel: async ({ ids }) =>
      requestCancel(
        net,
        `${CURSOR}/${ids.agentId}/runs/${ids.runId}/cancel`,
        await headers(),
      ),
    async remove(ref) {
      // archive, not delete: deleting destroys the last copy of the transcript
      const r = await net.request(
        "POST",
        `${CURSOR}/${ref.turns[0]!.ids.agentId}/archive`,
        { headers: await headers() },
      );
      if (r.status >= 300) throw new Error(`Archive answered ${r.status}`);
    },
  };
}

// ---------- Webhooks ----------

export type WebhookOptions = {
  id: string;
  /** Where the prompt template, repository, model and permissions are saved. We cannot check any of it. */
  settingsLiveIn: string;
  request(
    r: RunRequest,
    runId: string,
  ): Promise<{ url: string; headers?: Record<string, string>; body: Json }>;
  ids?(response: Obj): ProviderIds;
  /** Another runner's reader, if the answer contains an id it can read. */
  readWith?: Pick<AgentRunner, "read" | "followUp" | "cancel"> & {
    channels: Record<Channel, ChannelCapability>;
    settleMs?: number;
  };
  net?: Net;
};
/** Can start work. Reports nothing back unless `readWith` is set, and the outcome says so. */
export function webhookTrigger(o: WebhookOptions): AgentRunner {
  const { channels = nothing(), settleMs, ...reading } = o.readWith ?? {};
  return {
    id: o.id,
    capabilities: () => ({
      accepts: ["prompt"],
      notApplied: ["vendor", "model"],
      network: { managedIn: o.settingsLiveIn },
      channels,
      repeatLaunchSafeForMs: 0,
      settleMs,
    }),
    async launch(r, ctx) {
      const { url, headers = {}, body } = await o.request(r, ctx.runId),
        res = await (o.net ?? realNet).request("POST", url, { headers, body });
      return res.status < 300
        ? { status: "accepted", ids: o.ids?.(res.body) ?? {} }
        : refusal(res.status, res.body);
    },
    ...reading,
  };
}
export function cursorAutomation(o: {
  id: string;
  webhookKey: Key;
  apiKey: Key;
  settingsLiveIn: string;
  net?: Net;
}): AgentRunner {
  const net = o.net ?? realNet,
    cursor = cursorCloud({
      apiKey: o.apiKey,
      network: { managedIn: o.settingsLiveIn },
      net,
    });
  const headers = async () => ({
    authorization: `Basic ${Buffer.from(`${await o.apiKey()}:`).toString("base64")}`,
  });
  return webhookTrigger({
    id: "cursor-automation",
    settingsLiveIn: o.settingsLiveIn,
    net,
    request: async (r, runId) => ({
      url: `https://api2.cursor.sh/automations/webhook/${o.id}`,
      headers: { authorization: `Bearer ${await o.webhookKey()}` },
      body: { context: r.prompt, runId },
    }),
    ids: (b) => ({ agentId: str(b.backgroundComposerId) }),
    readWith: {
      followUp: cursor.followUp,
      cancel: cursor.cancel,
      settleMs: 10 * 60_000, // Cursor's own advice. Even then a later run can start, so the end is never certain
      channels: {
        ...cursorChannels,
        tool_calls: {
          ...cursorChannels.tool_calls,
          silent: ["failure_may_look_like_success", "a_later_run_may_start"],
        },
      },
      read: {
        ...cursorReader(net, headers),
        async turns(ref) {
          const agentId = ref.turns[0]!.ids.agentId!,
            all: { ids: ProviderIds; startedAt?: string }[] = [];
          for (let page = ""; ;) {
            const r = await get(
              net,
              `${CURSOR}/${agentId}/runs?limit=100${page && `&cursor=${encodeURIComponent(page)}`}`,
              await headers(),
            );
            all.push(
              ...arr(r.items).map((x) => ({
                ids: { agentId, runId: str(x.id) },
                startedAt: opt(x.createdAt),
              })),
            );
            if (!(page = str(r.nextCursor))) return all.reverse(); // the API lists newest first
          }
        },
      },
    },
  });
}

// ---------- Claude Managed Agents ----------

const CLAUDE = "https://api.anthropic.com/v1/sessions";
const CLAUDE_KIND: Record<string, string> = {
  bash: "execute",
  read: "read",
  write: "edit",
  edit: "edit",
  glob: "search",
  grep: "search",
  web_fetch: "fetch",
  web_search: "fetch",
};
/** The agent (model, tools, system prompt) and environment (network) are saved objects at Anthropic. */
export function claudeManaged(o: {
  apiKey: Key;
  agent: string;
  environment: string;
  network: NetworkPolicy;
  repo?: { url: string; token: Key };
  net?: Net;
}): AgentRunner {
  const net = o.net ?? realNet,
    headers = async () => ({
      "x-api-key": await o.apiKey(),
      "anthropic-version": "2023-06-01",
      "anthropic-beta": "managed-agents-2026-04-01",
    });
  async function* list(url: string): AsyncIterable<Obj> {
    for (let page = ""; ;) {
      const r = await get(
        net,
        `${url}${url.includes("?") ? "&" : "?"}limit=100${page && `&page=${encodeURIComponent(page)}`}`,
        await headers(),
      );
      if (!Array.isArray(r.data))
        throw new Error(`${url}: no data in the answer`);
      yield* arr(r.data);
      if (!(page = str(r.next_page))) return;
    }
  }
  const entry = (e: Obj, thread?: string): RawEntry => {
    const from = thread ?? opt(e.session_thread_id); // a request copied from a subagent's thread
    return {
      idSpace: !thread && from ? "claude.copy" : "claude.event",
      id: str(e.id),
      kind: str(e.type),
      payload: e,
      occurredAt: opt(e.processed_at),
      agent: from,
    };
  };
  const send = async (sessionId: string, event: Obj) =>
    net.request("POST", `${CLAUDE}/${sessionId}/events`, {
      headers: await headers(),
      body: { events: [event] },
    });
  const read: LogReader = {
    version: 1,
    async status({ ids }) {
      const url = `${CLAUDE}/${ids.sessionId}`,
        s = str((await get(net, url, await headers())).status);
      if (s === "terminated") return { state: "failed", vendorState: s };
      if (s !== "idle") return { state: "running", vendorState: s };
      let idle: Obj | undefined, text: string | undefined; // newest first, and only what came after our own message
      for await (const e of list(`${url}/events?order=desc`)) {
        if (e.id === ids.messageId) break;
        if (e.type === "session.status_idle") idle ??= obj(e.stop_reason);
        if (e.type === "agent.message" && !e.session_thread_id) {
          text = arr(e.content)
            .map((c) => str(c.text))
            .join("");
          break;
        }
      }
      const why = str(idle?.type);
      if (!idle)
        return { state: "running", vendorState: "idle, before our message" };
      return {
        state:
          why === "end_turn"
            ? "succeeded"
            : why === "requires_action"
              ? "needs_input"
              : "failed",
        vendorState: `idle/${why}`,
        text,
      };
    },
    async *follow({ ids }, { signal }) {
      const url = `${CLAUDE}/${ids.sessionId}/events`,
        r = await net.sse(`${url}/stream`, {
          headers: await headers(),
          signal,
        });
      if (r.status !== 200)
        throw new Error(`Claude stream answered ${r.status}`);
      for await (const e of list(url)) yield { entries: [entry(e)] }; // open first, then list, so nothing falls between
      for await (const { data } of r.events) {
        yield { entries: [entry(data)] };
        if (
          data.type === "session.status_idle" ||
          data.type === "session.status_terminated"
        )
          return; // not proof: history() is
      }
    },
    async *history({ ids }) {
      const url = `${CLAUDE}/${ids.sessionId}`,
        started = new Set<string>(),
        read = new Set<string>();
      for await (const e of list(`${url}/events`)) {
        if (e.type === "session.thread_created")
          started.add(str(e.session_thread_id));
        yield { entries: [entry(e)] };
      }
      for await (const t of list(`${url}/threads`)) {
        read.add(str(t.id));
        if (t.parent_thread_id === null) continue; // the main thread, already read
        for await (const e of list(`${url}/threads/${str(t.id)}/events`))
          yield { entries: [entry(e, str(t.id))] };
      }
      for (const id of started)
        if (!read.has(id))
          yield {
            entries: [],
            gap: {
              reason: "subagent_log_not_read",
              affects: LOST.tools,
              detail: id,
            },
          };
    },
    map: mapClaude,
  };
  return {
    id: "claude-managed",
    capabilities: () => ({
      accepts: ["prompt", "vendor", "commit", "permissionPolicy"],
      notApplied: ["model"],
      network: o.network,
      repeatLaunchSafeForMs: 0,
      channels: {
        tool_calls: { available: true },
        tool_arguments: { available: true },
        tool_output: {
          available: true,
          silent: ["over_100000_characters_may_be_a_preview"],
        }, // until a live test settles it
        messages: { available: true, silent: ["reasoning_text_not_sent"] },
        permissions: { available: true },
        usage: { available: true },
      },
    }),
    check: async (r) => [
      ...(r.vendor === "anthropic"
        ? []
        : [
            problem(
              "unsupported",
              `Claude Managed Agents cannot run vendor "${r.vendor}"`,
            ),
          ]),
      ...(!!o.repo === !!r.commit
        ? []
        : [
            problem(
              "invalid_request",
              "Set `repo` on the runner and `commit` on the call, or neither",
            ),
          ]),
    ],
    async launch(r, ctx) {
      const res = await net.request("POST", CLAUDE, {
        headers: await headers(),
        body: {
          agent: o.agent,
          environment_id: o.environment,
          metadata: { run_id: ctx.runId },
          initial_events: [
            {
              type: "user.message",
              content: [{ type: "text", text: r.prompt }],
            },
          ],
          ...(o.repo && {
            resources: [
              {
                type: "github_repository",
                url: o.repo.url,
                authorization_token: await o.repo.token(),
                checkout: { type: "commit", sha: r.commit! },
              },
            ],
          }),
        },
      });
      return res.status < 300
        ? { status: "accepted", ids: { sessionId: str(res.body.id) } }
        : refusal(res.status, res.body);
    },
    read,
    async find(ref, turn) {
      if (turn.purpose !== "task") return "unclear";
      const sent = Date.parse(turn.sentAt!);
      for await (const s of list(
        `${CLAUDE}?created_at[gte]=${encodeURIComponent(new Date(sent - 60_000).toISOString())}`,
      ))
        if (obj(s.metadata).run_id === ref.runId)
          return { sessionId: str(s.id) };
      return Date.now() - sent > 10 * 60_000 ? "not_found" : "unclear"; // the list may lag behind
    },
    async followUp(ref, text) {
      const { sessionId } = ref.turns[0]!.ids,
        res = await send(sessionId!, {
          type: "user.message",
          content: [{ type: "text", text }],
        });
      return res.status < 300
        ? {
            status: "accepted",
            ids: {
              sessionId: sessionId!,
              messageId: str(arr(res.body.data)[0]?.id),
            },
          }
        : refusal(res.status, res.body);
    },
    async respond({ ids }, callId, decision) {
      const r = await send(ids.sessionId!, {
        type: "user.tool_confirmation",
        tool_use_id: callId,
        result: decision,
      });
      if (r.status >= 300) throw new Error(`Claude answered ${r.status}`);
    },
    cancel: async ({ ids }) =>
      requestCancel(net, `${CLAUDE}/${ids.sessionId}/events`, await headers(), {
        events: [{ type: "user.interrupt" }],
      }), // without a thread id it stops every thread
    async remove(ref) {
      const r = await net.request(
        "POST",
        `${CLAUDE}/${ref.turns[0]!.ids.sessionId}/archive`,
        { headers: await headers() },
      );
      if (r.status >= 300) throw new Error(`Archive answered ${r.status}`);
    },
  };
}
export function mapClaude(
  e: RawEntry,
): EventDraft[] | { skip: string } | "unknown" {
  const d = obj(e.payload),
    callId = str(d.id),
    copy = e.idSpace === "claude.copy";
  switch (e.kind) {
    case "agent.tool_use":
    case "agent.mcp_tool_use":
    case "agent.custom_tool_use": {
      const name = str(d.name),
        kind = CLAUDE_KIND[name],
        args: Slot = { value: d.input ?? null };
      const asks: EventDraft[] =
        d.evaluated_permission === "ask"
          ? [
              {
                type: "permission.requested",
                data: { callId, kind, title: name, arguments: args },
              },
            ]
          : [];
      return copy
        ? asks
        : [
            {
              type: "tool.updated",
              data: { callId, name, kind, arguments: args },
            },
            ...asks,
          ];
    }
    case "agent.tool_result":
    case "agent.mcp_tool_result":
    case "user.custom_tool_result":
    case "user.tool_result":
      if (copy) return { skip: "read from the subagent's own thread" };
      return [
        {
          type: "tool.ended",
          data: {
            callId: str(
              d.tool_use_id ?? d.mcp_tool_use_id ?? d.custom_tool_use_id,
            ),
            status: d.is_error === true ? "failed" : "completed",
            result: { value: d.content ?? null },
          },
        },
      ];
    case "agent.message":
      return copy
        ? { skip: "copy" }
        : [
            {
              type: "message",
              data: {
                role: "assistant",
                text: arr(d.content)
                  .map((c) => str(c.text))
                  .join(""),
              },
            },
          ];
    case "session.usage":
    case "span.model_request_end":
      return [
        { type: "usage", data: { usage: d.usage ?? d.model_usage ?? d } },
      ];
    case "session.error":
      return { skip: "read through status()" };
  }
  if (
    /^(session\.(status_|thread_|updated|deleted)|span\.|user\.|system\.message|agent\.(thinking|thread_)|workflow_run\.)/.test(
      e.kind,
    )
  )
    return { skip: "no tool data" };
  return "unknown";
}

// ---------- ACP: a process on this machine today, a daemon in a sandbox later ----------

/** `lines` must record each stdout line BEFORE the ACP SDK parses it, because the SDK drops unknown fields. */
export interface AcpHost {
  start(r: RunRequest): Promise<ProviderIds>;
  prompt(text: string): Promise<{ promptId: string }>;
  /** Ends only after the reply to this prompt and a short quiet period. Throws if the process dies first. */
  lines(
    promptId: string,
    after: number,
    signal: AbortSignal,
  ): AsyncIterable<{ seq: number; at: string; line: string }>;
  status(promptId: string): Promise<TurnStatus>;
  answer(callId: string, decision: "allow" | "deny"): Promise<void>;
  stop(): Promise<void>;
}
/** What each vendor's ACP agent is known to get wrong. See report 07. */
const ACP_SILENT: Record<string, Partial<Record<Channel, string[]>>> = {
  cursor: {
    tool_calls: ["mcp_failure_shown_as_completed"],
    tool_output: ["mcp_results_missing"],
  },
  openai: { tool_arguments: ["read_and_search_commands_missing"] },
};
export function acpRunner(
  id: string,
  host: AcpHost,
  network: NetworkPolicy,
): AgentRunner {
  const accepts: RequestField[] = [
    "prompt",
    "vendor",
    "model",
    "cwd",
    "reasoningEffort",
    "modelContextWindow",
    "mcpServers",
    "permissionPolicy",
    "local",
  ];
  return {
    id,
    capabilities: (r): RunnerCapabilities => ({
      accepts,
      network,
      repeatLaunchSafeForMs: 0,
      channels: Object.fromEntries(
        ALL_CHANNELS.map((c) => [
          c,
          { available: true, silent: ACP_SILENT[r.vendor]?.[c] },
        ]),
      ) as Record<Channel, ChannelCapability>,
    }),
    async launch(r) {
      const ids = await host.start(r);
      return {
        status: "accepted",
        ids: { ...ids, ...(await host.prompt(r.prompt)) },
      };
    },
    read: {
      version: 1,
      status: (t) => host.status(t.ids.promptId!),
      async *follow(t, { cursor, signal }) {
        for await (const l of host.lines(
          t.ids.promptId!,
          Number(cursor ?? 0),
          signal,
        )) {
          let payload: Json;
          try {
            payload = JSON.parse(l.line);
          } catch {
            payload = l.line;
          }
          const m = obj(payload),
            update = str(obj(obj(m.params).update).sessionUpdate);
          yield {
            entries: [
              {
                idSpace: "acp.line",
                id: String(l.seq),
                occurredAt: l.at,
                payload,
                kind:
                  typeof payload === "string"
                    ? "not_json"
                    : update || str(m.method) || "response",
              },
            ],
            cursor: String(l.seq),
          };
        }
        if (!signal.aborted) yield { entries: [], ended: "end_marker" };
      },
      map: mapAcp,
    },
    followUp: async (ref, text) => ({
      status: "accepted",
      ids: { ...ref.turns[0]!.ids, ...(await host.prompt(text)) },
    }),
    respond: (_turn, callId, decision) => host.answer(callId, decision),
    async cancel() {
      await host.stop();
      return { state: "requested" };
    },
  };
}
const HARMLESS_ACP = new Set([
  "response",
  "plan",
  "plan_update",
  "plan_removed",
  "available_commands_update",
  "current_mode_update",
  "config_option_update",
  "session_info_update",
  "user_message_chunk",
]);
export function mapAcp(
  e: RawEntry,
): EventDraft[] | { skip: string } | "unknown" {
  const p = obj(obj(e.payload).params),
    u =
      e.kind === "session/request_permission" ? obj(p.toolCall) : obj(p.update);
  const callId = str(u.toolCallId),
    text = str(obj(u.content).text);
  const known = {
    callId,
    title: opt(u.title),
    kind: opt(u.kind),
    name: opt(obj(obj(u._meta).claudeCode).toolName),
    ...(u.rawInput !== undefined &&
      u.rawInput !== null && { arguments: { value: u.rawInput } }),
  };
  switch (e.kind) {
    case "agent_message_chunk":
      return [{ type: "message", data: { role: "assistant", text } }];
    case "agent_thought_chunk":
      return [{ type: "message", data: { role: "reasoning", text } }];
    case "usage_update":
      return [{ type: "usage", data: { usage: u } }];
    case "session/request_permission":
      return [
        { type: "tool.updated", data: known },
        {
          type: "permission.requested",
          data: { callId, kind: known.kind, title: known.title },
        },
      ];
    case "tool_call":
    case "tool_call_update": {
      const live = str(obj(obj(u._meta).terminal_output_delta).data),
        out: EventDraft[] = [{ type: "tool.updated", data: known }];
      if (live) out.push({ type: "tool.output", data: { callId, text: live } });
      if (u.status === "completed" || u.status === "failed") {
        const body =
            u.rawOutput ??
            (Array.isArray(u.content) && u.content.length
              ? u.content
              : undefined),
          seen = outcomeFromBody(u.rawOutput);
        out.push({
          type: "tool.ended",
          derived: true,
          data: {
            callId,
            status:
              u.status === "failed" || seen.status === "failed"
                ? "failed"
                : "completed",
            ...(seen.exitCode !== undefined && { exitCode: seen.exitCode }),
            result:
              body === undefined
                ? { missing: "not_reported" }
                : { value: body },
          },
        });
      }
      return out;
    }
    default: {
      const result = obj(obj(e.payload).result);
      if (e.kind === "response" && result.usage)
        return [{ type: "usage", data: { usage: result.usage } }];
      return HARMLESS_ACP.has(e.kind) || e.kind.startsWith("cursor/")
        ? { skip: "no tool data" }
        : "unknown";
    }
  }
}
