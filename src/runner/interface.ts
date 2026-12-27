// The whole public surface for phases 1 and 2. Types only.
// Two rules let later versions add to it without breaking anyone:
//   1. Callers must handle values they do not know in every union that comes OUT of the library.
//   2. New members of AgentRunner and LogReader are always optional.
import type {
  PermissionPolicy,
  RunStructuredAgentOptions,
  VendorId,
} from "../runtime/types.js";

export type Json =
  null | boolean | number | string | Json[] | { [key: string]: Json };

// ---------- What a caller uses ----------

/** Everything today's call accepts, plus where to run. Omit `runner` to run on this machine. */
export type RunOptions<TOut> = RunStructuredAgentOptions & {
  runner?: AgentRunner;
  commit?: string; // full SHA the remote agent starts from
  /** At least once. After `attach` it starts again from the first event. */
  onRunEvent?: (event: RunEvent) => void;
  /** Awaited once the provider has accepted the run and its id is saved. */
  onRunStarted?: (run: Run<TOut>) => void | Promise<void>;
  /**
   * Checked before launch. Default: nothing required.
   * Set `no_silent_loss` when you need proof the runner will flag hidden losses (e.g. before a paid Cursor run once the live test clears).
   */
  requireLogs?: Partial<Record<Channel, "available" | "no_silent_loss">>;
  /** "warn" (default) warns when something was lost. "throw" throws unless the logs are `complete`. */
  onIncompleteLogs?: "ignore" | "warn" | "throw";
  /**
   * When true, save the redacted raw journal on disk (default root `~/.instruct-agents/runs`, or `persistRawJournalDir`).
   * Default false: in-memory store only (fine for one-shot local runs). Use true or an explicit `store` for `launch` / `attach`.
   */
  persistRawJournal?: boolean;
  /** Override journal directory when `persistRawJournal` is true. Ignored when `store` is set. */
  persistRawJournalDir?: string;
  store?: RunStore; // default: in-memory unless `persistRawJournal` or a custom store
};

export interface Runnable<TIn, TOut> {
  /** Waits for the result. Aborting `signal` cancels the run, also remotely. */
  run(
    ...args: Args<TIn, [options?: RunOptions<TOut>]>
  ): Promise<RunOutcome<TOut>>;
  /** Returns once accepted. Repeating the call with the same key never starts a second run knowingly. */
  launch(
    ...args: Args<TIn, [options: RunOptions<TOut> & { launchKey: string }]>
  ): Promise<LaunchResult<TOut>>;
  /** Picks a run up again, from any process that shares the store. */
  attach(
    run: { runId: string } | { launchKey: string },
    options: Pick<
      RunOptions<TOut>,
      | "store"
      | "persistRawJournal"
      | "persistRawJournalDir"
      | "permissionPolicy"
      | "onRunEvent"
      | "onIncompleteLogs"
    > & { runner: AgentRunner },
  ): Promise<Run<TOut>>;
}
type IsAny<T> = 0 extends 1 & T ? true : false;
type Args<TIn, Rest extends unknown[]> =
  IsAny<TIn> extends true
    ? [input: TIn, ...Rest]
    : [TIn] extends [void]
      ? Rest
      : [input: TIn, ...Rest];

export type LaunchResult<TOut> =
  | { status: "launched" | "existing"; run: Run<TOut> }
  | { status: "rejected"; error: RunError } // nothing is running
  | { status: "launch_unknown"; ref: RunRef; why: string }; // something may be running; never retried for you

export interface Run<TOut> {
  readonly ref: RunRef;
  /** Rejects if the provider cannot be read. It never guesses a state. */
  status(): Promise<TurnStatus>;
  /** At least once, from the saved log. `after` is the `cursor` of the last event you handled. */
  events(o?: { after?: string; signal?: AbortSignal }): AsyncIterable<RunEvent>;
  /** Aborting `signal` here only stops waiting. */
  outcome(o?: { signal?: AbortSignal }): Promise<RunOutcome<TOut>>;
  /** One bounded read, for cron jobs and webhook routes. */
  sync(o: { budgetMs: number }): Promise<{ ended: boolean }>;
  respond(callId: string, decision: "allow" | "deny"): Promise<void>;
  cancel(): Promise<{
    state: "requested" | "already_ended" | "unsupported" | "failed";
    why?: string;
  }>;
  /** Archives or deletes the run at the provider. Refuses while anything is missing from our log. */
  cleanup(o?: {
    evenIfLogsAreIncomplete?: boolean;
  }): Promise<{ done: boolean; why?: string }>;
}

export type RunOutcome<TOut> = {
  ref: RunRef;
  logs: LogReport;
  toolCalls: ToolRecord[] | null; // null when this runner cannot show them, never []
  usage: Json; // null is "not known", never 0
  changes: { branch?: string; prUrl?: string }[]; // data only; nothing is applied to your checkout
  vendorState: string; // the provider's own words
  notApplied: RequestField[]; // settings that live elsewhere, e.g. in a dashboard
} & (
  | { state: "succeeded"; output: TOut }
  | {
      state: "failed" | "cancelled" | "timed_out" | "needs_input" | "unknown";
      error?: RunError;
    }
);

export type RunError = {
  code:
    | "unsupported"
    | "invalid_request"
    | "auth"
    | "rate_limit"
    | "capacity"
    | "agent"
    | "invalid_output"
    | "lost_contact"
    | "unknown";
  message: string;
  retryable: boolean;
  attempts?: string[]; // for "invalid_output": the raw text of each try
};

// ---------- Logs ----------

export type Channel =
  | "tool_calls"
  | "tool_arguments"
  | "tool_output"
  | "messages"
  | "permissions"
  | "usage";

/** Declared before launch. */
export type ChannelCapability = {
  available: boolean;
  flagged?: string[]; // losses the provider marks. They show up in `lost` if they happen
  silent?: string[]; // ways this log can be wrong with no sign. Any entry rules out "complete"
};

/** Measured after the run. */
export type LogReport = {
  overall: LogState; // worst of the three tool channels, plus any the caller required
  channels: Record<Channel, { state: LogState; because: string[] }>;
  lost: Loss[]; // what is known to be missing from THIS run
};
export type LogState =
  | "complete" // all the provider exposes arrived, with proof of the end
  | "unverified" // nothing is known to be missing, but this runner could hide a loss
  | "incomplete" // something is missing, or the log was not read to its end: see `lost`
  | "unavailable"; // this runner cannot show it
export type Loss = {
  turn: number;
  reason: string;
  affects: Channel[];
  callId?: string;
  detail?: string;
};

/** A value, a file holding it, or the reason it is missing. */
export type Slot =
  | { value: Json; cutFrom?: number | null } // set when shortened; null if the original size is unknown
  | { file: string; bytes: number; sha256: string }
  | {
      missing:
        "not_reported" | "omitted_by_provider" | "redacted" | "not_captured";
    };

export type ToolRecord = {
  callId: string;
  turn: number;
  agent?: string; // set for a subagent's call
  name?: string;
  title?: string;
  kind?: string;
  arguments: Slot;
  result: Slot;
  status: "completed" | "failed" | "cancelled" | "unknown"; // "unknown": it started and we never saw the end
  exitCode?: number; // separate from status: a command can complete with exit code 2
  startedAt: string | null;
  endedAt: string | null; // provider time if sent, else when we received it
};

type Data = {
  "tool.updated": { callId: string } & Partial<
    Pick<ToolRecord, "name" | "title" | "kind" | "arguments">
  >;
  "tool.output": { callId: string; text: string };
  "tool.ended": {
    callId: string;
    status: ToolRecord["status"];
    result: Slot;
    exitCode?: number;
  };
  message: { role: "assistant" | "reasoning"; text: string };
  "permission.requested": {
    callId: string;
    kind?: string;
    title?: string;
    arguments?: Slot;
  };
  "permission.resolved": {
    callId: string;
    decision: "allow" | "deny";
    by: "policy" | "caller";
  };
  usage: { usage: Json };
  "cancel.requested": { by: "caller" | "deadline" };
  "log.gap": Omit<Loss, "turn">;
  "turn.state": TurnStatus;
};
export type EventDraft = {
  [K in keyof Data]: { type: K; data: Data[K]; derived?: true };
}[keyof Data];
export type RunEvent = EventDraft & {
  id: string; // stable; repeats if the event is delivered twice
  cursor: string; // opaque. Pass it back as `after`
  replaces?: string; // id of an earlier event this one corrects
  runId: string;
  turn: number;
  agent?: string;
  observedAt: string;
  occurredAt: string | null; // our clock; the provider's clock
};

// ---------- What identifies a run (saved, no secrets) ----------

export type ProviderIds = Record<string, string>;
/** A run is a list of prompts. A repair prompt is a new turn, often with a new provider id. */
export type Turn = {
  n: number; // from 1
  purpose: "task" | "repair" | "provider_continued";
  phase: "saved" | "sending" | "accepted" | "rejected" | "unknown" | "ended";
  ids: ProviderIds;
  sentAt?: string; // when we sent it, or when the provider says it started
  logClosed?: boolean; // the log was read to a proven end, or its loss is recorded
};
export type RunRef = {
  v: 1;
  runner: string;
  runId: string;
  launchKey: string;
  deadline?: string;
  rules?: PermissionPolicy["byKind"]; // so a later process applies the same rules
  notApplied: RequestField[];
  turns: Turn[];
};
export type TurnStatus = {
  state: "running" | "needs_input" | "succeeded" | "failed" | "cancelled";
  vendorState: string;
  text?: string;
  usage?: Json;
  changes?: { branch?: string; prUrl?: string }[];
};

// ---------- What a runner implements ----------

/** The definition and options, resolved. */
export type RunRequest = {
  prompt: string;
  vendor: VendorId;
  model: string;
  cwd: string;
  reasoningEffort?: string;
  modelContextWindow?: number;
  commit?: string;
  mcpServers?: RunStructuredAgentOptions["mcpServers"];
  permissionPolicy?: PermissionPolicy;
  /** Only meaningful for a process on this machine. Set only if the caller used one of them. */
  local?: Pick<
    RunStructuredAgentOptions,
    | "process"
    | "env"
    | "inheritEnv"
    | "clientInfo"
    | "onStderr"
    | "onAgentStarted"
    | "onSessionStarted"
    | "trace"
    | "transcriptRun"
    | "transcriptMode"
  >;
};
export type RequestField = keyof RunRequest;

export type RunnerCapabilities = {
  /** Fields this runner sends or obeys. Any other field that is set is refused before launch,
   *  except `cwd`: remote runners start from `commit` instead. */
  accepts: readonly RequestField[];
  /** Fields fixed elsewhere. Accepted, and reported in `outcome.notApplied`. */
  notApplied?: readonly RequestField[];
  network: NetworkPolicy; // recorded with the run
  channels: Record<Channel, ChannelCapability>;
  repeatLaunchSafeForMs: number; // how long the provider rejects a repeated launch. 0: it does not
  settleMs?: number; // the provider may start further turns by itself for this long
};
/** Required by every remote runner's constructor. There is no default. */
export type NetworkPolicy =
  "open" | { allow: string[] } | { managedIn: string };

export interface AgentRunner {
  readonly id: string;
  /** Per request, because one runner can serve several vendors with different logs. */
  capabilities(request: RunRequest): RunnerCapabilities;
  /** Finer checks than `accepts`. No spend, no side effects. */
  check?(request: RunRequest): Promise<RunError[]>;
  /** Resolves when accepted. Must not retry by itself. */
  launch(request: RunRequest, ctx: LaunchContext): Promise<LaunchReply>;
  // Everything below is optional. A missing member means "unsupported".
  read?: LogReader;
  followUp?(
    ref: RunRef,
    text: string,
    ctx: LaunchContext,
  ): Promise<LaunchReply>;
  find?(
    ref: RunRef,
    turn: Turn,
  ): Promise<ProviderIds | "not_found" | "unclear">;
  respond?(
    turn: Turn,
    callId: string,
    decision: "allow" | "deny",
  ): Promise<void>;
  cancel?(
    turn: Turn,
  ): Promise<{ state: "requested" | "already_ended" | "failed"; why?: string }>;
  remove?(ref: RunRef): Promise<void>;
}
export type LaunchContext = {
  runId: string;
  save(ids: ProviderIds): Promise<void>; // await it before the request when the id is ours to choose
  signal: AbortSignal;
};
export type LaunchReply =
  | { status: "accepted"; ids: ProviderIds }
  | { status: "rejected"; error: RunError }
  | { status: "unknown"; why: string }; // timeout, reset or 5xx after sending

/** Every method throws when a read fails. An empty answer means "nothing there". */
export interface LogReader {
  status(turn: Turn): Promise<TurnStatus>;
  follow(
    turn: Turn,
    o: { cursor?: string; signal: AbortSignal },
  ): AsyncIterable<RawBatch>;
  /** The full stored log. Read after the turn has ended; finishing without an error is the proof. */
  history?(turn: Turn, o: { signal: AbortSignal }): AsyncIterable<RawBatch>;
  /** All turns the provider knows, oldest first, if it can start turns by itself. */
  turns?(ref: RunRef): Promise<{ ids: ProviderIds; startedAt?: string }[]>;
  /** Raise it when `map` changes. Callers then get the corrected events, with `replaces` set. */
  readonly version: number;
  /** Pure. "unknown" opens a gap; `skip` says why an entry needs no event. */
  map(entry: RawEntry): EventDraft[] | { skip: string } | "unknown";
}
export type RawEntry = {
  idSpace: string; // stream and history share one if the provider uses the same ids
  id: string; // unique in its space for this run
  kind: string; // the provider's own type
  payload: Json; // exactly what arrived, after redaction
  agent?: string; // subagent or thread
  occurredAt?: string;
};
export type RawBatch = {
  entries: RawEntry[];
  cursor?: string; // safe to resume from: nothing at or before it is still unsaved
  gap?: Omit<Loss, "turn">; // something is missing for good
  /** This turn's log is finished: the provider said so, or ("gone") the rest can never be read. */
  ended?: "end_marker" | "gone";
};

// ---------- What the library saves ----------

export interface RunStore {
  /** Unique on launchKey. Throws if the key exists with another request. */
  create(
    ref: RunRef,
    requestHash: string,
  ): Promise<{ created: boolean; ref: RunRef }>;
  load(key: { runId: string } | { launchKey: string }): Promise<RunRef | null>;
  /** One holder at a time. Writes with an older fence are refused. */
  lease(
    runId: string,
    ttlMs: number,
  ): Promise<{
    fence: number;
    renew(): Promise<void>;
    release(): Promise<void>;
  } | null>;
  saveTurn(runId: string, turn: Turn, fence: number): Promise<void>;
  /** Entries and cursor commit together. Known ids are skipped; `conflicts` had different content. */
  append(
    runId: string,
    turn: number,
    entries: RawEntry[],
    o: { fence: number; cursor?: string },
  ): Promise<{ conflicts: string[] }>;
  read(
    runId: string,
    afterPos?: number,
  ): AsyncIterable<
    RawEntry & { pos: number; turn: number; receivedAt: string }
  >;
  cursor(runId: string, turn: number): Promise<string | undefined>;
  unfinished(): AsyncIterable<RunRef>;
}
