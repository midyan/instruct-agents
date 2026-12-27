// Remote runner adapters: Claude Managed Agents and ACP over any host.
// Cursor cloud, Automations, and webhooks live in cursor-cloud.ts (IA-5).
import { ALL_CHANNELS, TOOL_CHANNELS, problem } from "./core.js";
import {
  httpGet,
  launchRefusal,
  realNet,
  requestCancel,
  type Net,
} from "./cursor-http.js";
import { outcomeFromBody } from "./outcome.js";
import type {
  AgentRunner,
  Channel,
  ChannelCapability,
  EventDraft,
  Json,
  LogReader,
  NetworkPolicy,
  ProviderIds,
  RawEntry,
  RequestField,
  RunRequest,
  RunnerCapabilities,
  Slot,
  TurnStatus,
} from "./interface.js";

export {
  cursorAutomation,
  cursorCloud,
  mapCursor,
  webhookTrigger,
  type CursorOptions,
  type WebhookOptions,
} from "./cursor-cloud.js";
export { outcomeFromBody } from "./outcome.js";
export { parseSse, realNet, type Net, type Sse } from "./cursor-http.js";

type Obj = { [key: string]: Json };
type Key = () => Promise<string>;
const obj = (v: unknown): Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {};
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const opt = (v: unknown): string | undefined =>
  typeof v === "string" && v !== "" ? v : undefined;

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
      const r = await httpGet(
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
        s = str((await httpGet(net, url, await headers())).status);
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
              affects: TOOL_CHANNELS,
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
        : launchRefusal(res.status, res.body);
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
        : launchRefusal(res.status, res.body);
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
