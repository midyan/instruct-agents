// Cursor Cloud Agents v1, Automations webhook, and generic webhook trigger (IA-5).
import {
  ALL_CHANNELS,
  TOOL_CHANNELS,
  problem,
  remoteMcpProblems,
} from "./core.js";
import {
  httpGet,
  launchRefusal,
  realNet,
  requestCancel,
  type Net,
} from "./cursor-http.js";
import {
  cursorNestedGap,
  cursorNestedName,
  cursorNestedResultBody,
  cursorPayloadSlot,
  newCursorMapState,
  type CursorMapState,
} from "./cursor-limitation-mappers.js";
import { outcomeFromBody } from "./outcome.js";
import type {
  AgentRunner,
  Channel,
  ChannelCapability,
  EventDraft,
  Json,
  LogReader,
  ProviderIds,
  RawBatch,
  RawEntry,
  RunRequest,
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

const nothing = (): Record<Channel, ChannelCapability> =>
  Object.fromEntries(
    ALL_CHANNELS.map((c) => [c, { available: false }]),
  ) as Record<Channel, ChannelCapability>;
const LOST = { all: ALL_CHANNELS, tools: TOOL_CHANNELS };

const CURSOR = "https://api.cursor.com/v1/agents";
/** Large payloads and Task subagents leave a mark. The one silent risk goes away once a live test passes. */
const cursorChannels: Record<Channel, ChannelCapability> = {
  tool_calls: {
    available: true,
    flagged: [
      "retention_expired",
      "subagent_log_not_read",
      "subagent_nested_only",
    ],
    silent: ["failure_may_look_like_success", "subagent_nested_only"],
  },
  tool_arguments: {
    available: true,
    flagged: ["omitted_by_provider", "cut"],
  },
  tool_output: { available: true, flagged: ["omitted_by_provider", "cut"] },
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

const mcpHeaders = (h: unknown) =>
  Object.fromEntries(arr(h).map((x) => [str(x.name), str(x.value)]));

async function cursorSubagentStreamReadable(
  net: Net,
  headers: () => Promise<Record<string, string>>,
  agentId: string,
): Promise<boolean> {
  const r = await net.request("GET", `${CURSOR}/${agentId}`, {
    headers: await headers(),
  });
  return r.status === 200 && Boolean(str(r.body.latestRunId));
}

function cursorReader(
  net: Net,
  headers: () => Promise<Record<string, string>>,
): LogReader {
  let mapState = newCursorMapState();
  const run = (ids: ProviderIds) => {
    if (!ids.agentId || !ids.runId)
      throw new Error("Cursor has not told us the run id yet");
    return `${CURSOR}/${ids.agentId}/runs/${ids.runId}`;
  };
  return {
    version: 3,
    async status({ ids }) {
      const r = await httpGet(net, run(ids), await headers()),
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
      mapState = newCursorMapState();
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
          for (const subId of mapState.awaitNested) {
            if (!mapState.nestedToolsSeen.has(subId)) {
              yield {
                entries: [
                  {
                    idSpace: "cursor.stream",
                    id: `${turn.ids.runId}/-/gap/subagent/${subId}`,
                    kind: "cursor.subagent.pending",
                    payload: Object.fromEntries(
                      [
                        ["subId", subId],
                        [
                          "taskCallId",
                          [...mapState.tasks].find(
                            ([, v]) => v === subId,
                          )?.[0] ?? "",
                        ],
                      ].filter(([, v]) => v !== ""),
                    ) as Json,
                  },
                ],
              };
            }
          }
          if (!broken)
            yield { entries: [], cursor: current, ended: "end_marker" };
          return;
        }
        if (e.event === "tool_call") {
          const td = obj(e.data);
          if (td.status === "completed" && /^task$/i.test(str(td.name))) {
            const taskCall = str(td.callId);
            const subId = opt(obj(obj(td.result).success).agentId);
            if (taskCall && subId) {
              mapState.tasks.set(taskCall, subId);
              if (!(await cursorSubagentStreamReadable(net, headers, subId)))
                mapState.childUnreadable.add(subId);
            }
          }
        }
        const done =
          e.id !== undefined && e.id !== current ? current : undefined;
        if (e.id !== undefined && e.id !== current) {
          current = e.id;
          sameId = 0;
        }
        broken ||= e.event === "error";
        const id =
          e.id === undefined
            ? `${turn.ids.runId}/-/${e.event}/${JSON.stringify(e.data)}`
            : `${turn.ids.runId}/${e.id}/${sameId++}/${e.event}`;
        const agent =
          e.event === "interaction_update" &&
          str(obj(e.data).type) === "tool-call-delta"
            ? mapState.tasks.get(str(obj(e.data).callId))
            : undefined;
        yield {
          entries: [
            {
              idSpace: "cursor.stream",
              id,
              kind: e.event,
              payload: e.data,
              ...(agent && { agent }),
            },
          ],
          ...(done && !broken && { cursor: done }),
        };
      }
    },
    map: (e) => mapCursor(e, mapState),
  };
}

export function mapCursor(
  e: RawEntry,
  state: CursorMapState = newCursorMapState(),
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
    case "cursor.subagent.pending": {
      const subId = str(d.subId);
      if (!subId) return "unknown";
      const taskCall = str(d.taskCallId);
      return [
        {
          type: "log.gap",
          data: {
            reason: "subagent_log_not_read",
            affects: LOST.tools,
            ...(taskCall && { callId: taskCall }),
            detail: subId,
          },
        },
      ];
    }
    case "tool_call": {
      const callId = str(d.callId),
        cut = obj(d.truncated),
        name = opt(d.name);
      if (!callId) return "unknown";
      const out: EventDraft[] = [
        {
          type: "tool.updated",
          data: {
            callId,
            name,
            ...(d.args !== undefined || cut.args
              ? { arguments: cursorPayloadSlot(d.args, cut, "args") }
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
          result: cursorPayloadSlot(d.result, cut, "result"),
        },
      });
      if (name && /^task$/i.test(name)) {
        const subId = opt(obj(obj(d.result).success).agentId);
        if (subId && state.childUnreadable.has(subId))
          state.awaitNested.add(subId);
        else if (subId)
          out.push({
            type: "log.gap",
            data: {
              reason: "subagent_log_not_read",
              affects: LOST.tools,
              callId,
              detail: subId,
            },
          });
      }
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
      if (type === "tool-call-delta") {
        const subId = e.agent;
        const upd = obj(d.taskUpdate);
        const updType = str(upd.type);
        const nestedCall = str(upd.callId);
        const tc = obj(upd.toolCall);
        if (updType === "tool-call-started" && nestedCall && subId) {
          state.nestedToolsSeen.add(subId);
          return [
            {
              type: "tool.updated",
              data: {
                callId: nestedCall,
                name: cursorNestedName(tc),
                arguments: { value: (tc.args as Json | undefined) ?? {} },
              },
            },
          ];
        }
        if (updType === "tool-call-completed" && nestedCall && subId) {
          state.nestedToolsSeen.add(subId);
          const body = cursorNestedResultBody(tc.result);
          const seen = outcomeFromBody(body);
          const taskCallId = str(d.callId);
          const out: EventDraft[] = [
            {
              type: "tool.ended",
              derived: true,
              data: {
                callId: nestedCall,
                ...seen,
                result: cursorPayloadSlot(body, {}, "result"),
              },
            },
          ];
          cursorNestedGap(subId, taskCallId || undefined, out);
          return out;
        }
        return { skip: "task progress in the parent stream" };
      }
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
  repo?: string;
  network: "open" | { managedIn: string };
  secrets?: Record<string, Key>;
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
      await ctx.save({ agentId });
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
              (await httpGet(net, `${CURSOR}/${agentId}`, await headers()))
                .latestRunId,
            ),
          },
        };
      return res.status < 300
        ? {
            status: "accepted",
            ids: { agentId, runId: str(obj(res.body.run).id) },
          }
        : launchRefusal(res.status, res.body);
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
        : launchRefusal(res.status, res.body);
    },
    cancel: async ({ ids }) =>
      requestCancel(
        net,
        `${CURSOR}/${ids.agentId}/runs/${ids.runId}/cancel`,
        await headers(),
      ),
    async remove(ref) {
      const r = await net.request(
        "POST",
        `${CURSOR}/${ref.turns[0]!.ids.agentId}/archive`,
        { headers: await headers() },
      );
      if (r.status >= 300) throw new Error(`Archive answered ${r.status}`);
    },
  };
}

export type WebhookOptions = {
  id: string;
  settingsLiveIn: string;
  request(
    r: RunRequest,
    runId: string,
  ): Promise<{ url: string; headers?: Record<string, string>; body: Json }>;
  ids?(response: Obj): ProviderIds;
  readWith?: Pick<AgentRunner, "read" | "followUp" | "cancel"> & {
    channels: Record<Channel, ChannelCapability>;
    settleMs?: number;
  };
  net?: Net;
};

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
        : launchRefusal(res.status, res.body);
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
      settleMs: 10 * 60_000,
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
            const r = await httpGet(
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
            if (!(page = str(r.nextCursor))) return all.reverse();
          }
        },
      },
    },
  });
}

export { type Net } from "./cursor-http.js";
