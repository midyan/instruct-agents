import type { z } from "zod";

import type { AgentEvent } from "./agent-events.js";
import type { AgentMcpServer, AgentSessionInfo } from "./acp-session.js";
import type { JevDecision, JevResponseOptions } from "./jev-response-schema.js";
import type { PermissionPolicy } from "./permission-policy.js";
import type { InheritEnvOption } from "./spawn-env.js";
import type { TranscriptRun } from "./transcript.js";

export type { AgentEvent } from "./agent-events.js";
export type { AgentMcpServer, AgentSessionInfo } from "./acp-session.js";
export type { PermissionPolicy } from "./permission-policy.js";
export { DEFAULT_PERMISSION_POLICY } from "./permission-policy.js";

export type { TranscriptRun };
export type {
  JevDecision,
  JevResponse,
  JevResponseOptions,
  JevResponseSchema,
} from "./jev-response-schema.js";
/**
 * Vendor identifier. Built-ins: `"openai" | "anthropic" | "cursor" | "jev"`.
 * Custom vendors registered via `defineVendor` use their own id strings.
 */
export type VendorId = string;

export type ReasoningEffort = "low" | "medium" | "high" | "xhigh";

export type ClientInfo = {
  name: string;
  version: string;
};

export type TranscriptMode = "full" | "lifecycle";

export type AgentStartLogEvent = {
  type: "agent_start";
  name?: string;
  model: string;
  vendor: VendorId;
  startedAt: number;
};

export type AgentEndLogEvent = {
  type: "agent_end";
  name?: string;
  model: string;
  vendor: VendorId;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  outcome: "success" | "failure";
  error?: string;
};

export type AgentHeartbeatLogEvent = {
  type: "heartbeat";
  elapsedMs: number;
  stdoutBytes: number;
  lastStdoutAt: number | null;
  agentTimeRemainingMs: number | null;
  overallTimeRemainingMs: number | null;
};

export type AgentQuietTransportLogEvent = {
  type: "no_recent_transport_output";
  quietForMs: number;
  lastStdoutAt: number | null;
};

export type AgentTranscriptFailureLogEvent = {
  type: "transcript_failure";
  error: string;
};

export type AgentLogEvent =
  | AgentStartLogEvent
  | AgentEndLogEvent
  | AgentHeartbeatLogEvent
  | AgentQuietTransportLogEvent
  | AgentTranscriptFailureLogEvent;

/** Placeholder until ACP fixtures land in Phase 4. */
export type ProcessOverride = {
  command: string;
  args?: string[];
};

export type AgentProcessInfo = {
  pid: number;
  pgid: number;
};

export type RunStructuredAgentOptions = {
  deadline?: number;
  timeoutMs?: number;
  clientInfo?: ClientInfo;
  trace?: boolean | NodeJS.WritableStream;
  transcriptRun?: TranscriptRun;
  transcriptMode?: "full" | "lifecycle";
  onLog?: (event: AgentLogEvent) => void;
  /** Structured agent and permission events while the session runs. */
  onEvent?: (event: AgentEvent) => void;
  onStderr?: (chunk: Buffer) => void;
  process?: ProcessOverride;
  /** Stops the agent adapter and any process group it started. */
  signal?: AbortSignal;
  /** Called as soon as the agent adapter process has started. */
  onAgentStarted?: (info: AgentProcessInfo) => void;
  /** Called once the ACP session is created and includes the session id. */
  onSessionStarted?: (info: AgentSessionInfo) => void;
  /** MCP servers passed to `session/new` for this run. */
  mcpServers?: AgentMcpServer[];
  /** Merged into the adapter process environment for this call. */
  env?: Record<string, string>;
  /**
   * Host environment inheritance for the adapter subprocess. `true` merges the
   * full host `process.env`. `false` merges nothing from the host. A string
   * array merges only those names. When omitted, the host contributes `PATH`,
   * common locale paths, and the current vendor's credential variables only.
   */
  inheritEnv?: InheritEnvOption;
  /**
   * Controls which tool permission requests are approved. Defaults to approve all.
   * Codex runs throw `UnsupportedVendorOptionError` when a policy that can deny
   * would be skipped, for example with `trustProjectConfig`.
   */
  permissionPolicy?: PermissionPolicy;
};

type StructuredAgentDefinitionFields = {
  name?: string;
  /** Project directory. Its own agent configuration is untrusted by default. */
  cwd: string;
  /**
   * Loads agent configuration from `cwd`: settings, hooks, MCP servers and
   * instruction files. These can run commands, so set it only for repositories
   * you trust. Applies to Codex and Claude; custom vendors receive it in
   * `resolveProcess` and must apply it themselves.
   * @default false
   */
  trustProjectConfig?: boolean;
  model: string;
  modelContextWindow?: number;
  reasoningEffort?: ReasoningEffort;
  defaultTimeoutMs?: number;
};

/**
 * Runtime definition shape after schema resolution (includes `responseSchema`).
 * `responseOptions` is set on normalized JEV definitions for prompts / session config.
 */
export type StructuredAgentDefinitionBase<TOut> =
  StructuredAgentDefinitionFields & {
    vendor: VendorId;
    responseSchema: z.ZodType<TOut>;
    responseOptions?: JevResponseOptions;
  };

/** Non-JEV caller definition: `responseSchema` required; no `responseOptions`. */
export type NoInputStructuredAgentDefinition<TOut> = Omit<
  StructuredAgentDefinitionBase<TOut>,
  "responseOptions"
> & {
  prompt: string | (() => string);
  inputSchema?: undefined;
};

/** Non-JEV caller definition with typed input. */
export type InputStructuredAgentDefinition<TIn, TOut> = Omit<
  StructuredAgentDefinitionBase<TOut>,
  "responseOptions"
> & {
  prompt: string | ((input: TIn) => string);
  inputSchema: z.ZodType<TIn>;
};

/** Caller-facing JEV definition: `responseOptions` required, `responseSchema` forbidden. */
export type JevAgentDefinitionFields<TOptions extends JevResponseOptions> =
  StructuredAgentDefinitionFields & {
    vendor: "jev";
    responseOptions: TOptions;
    responseSchema?: never;
  };

export type NoInputJevAgentDefinition<TOptions extends JevResponseOptions> =
  JevAgentDefinitionFields<TOptions> & {
    prompt: string | (() => string);
    inputSchema?: undefined;
  };

export type InputJevAgentDefinition<
  TIn,
  TOptions extends JevResponseOptions,
> = JevAgentDefinitionFields<TOptions> & {
  prompt: string | ((input: TIn) => string);
  inputSchema: z.ZodType<TIn>;
};

export type JevAgentDefinition<
  TIn = unknown,
  TOptions extends JevResponseOptions = JevResponseOptions,
> =
  NoInputJevAgentDefinition<TOptions> | InputJevAgentDefinition<TIn, TOptions>;

/** Normalized JEV definition stored on the agent after schema derivation. */
export type NormalizedJevAgentDefinitionBase<
  TOptions extends JevResponseOptions,
> = StructuredAgentDefinitionBase<JevDecision<TOptions>> & {
  vendor: "jev";
  responseOptions: TOptions;
};

export type NoInputNormalizedJevAgentDefinition<
  TOptions extends JevResponseOptions,
> = NormalizedJevAgentDefinitionBase<TOptions> & {
  prompt: string | (() => string);
  inputSchema?: undefined;
};

export type InputNormalizedJevAgentDefinition<
  TIn,
  TOptions extends JevResponseOptions,
> = NormalizedJevAgentDefinitionBase<TOptions> & {
  prompt: string | ((input: TIn) => string);
  inputSchema: z.ZodType<TIn>;
};

export type StructuredAgentDefinition<TIn = unknown, TOut = unknown> =
  | NoInputStructuredAgentDefinition<TOut>
  | InputStructuredAgentDefinition<TIn, TOut>
  | NoInputNormalizedJevAgentDefinition<JevResponseOptions>
  | InputNormalizedJevAgentDefinition<TIn, JevResponseOptions>;

export type NoInputStructuredAgent<TOut> = ((
  options?: RunStructuredAgentOptions,
) => Promise<TOut>) & {
  definition:
    | NoInputStructuredAgentDefinition<TOut>
    | NoInputNormalizedJevAgentDefinition<JevResponseOptions>;
};

export type InputStructuredAgent<TIn, TOut> = ((
  input: TIn,
  options?: RunStructuredAgentOptions,
) => Promise<TOut>) & {
  definition:
    | InputStructuredAgentDefinition<TIn, TOut>
    | InputNormalizedJevAgentDefinition<TIn, JevResponseOptions>;
};

export type NoInputJevStructuredAgent<TOptions extends JevResponseOptions> = ((
  options?: RunStructuredAgentOptions,
) => Promise<JevDecision<TOptions>>) & {
  definition: NoInputNormalizedJevAgentDefinition<TOptions>;
};

export type InputJevStructuredAgent<
  TIn,
  TOptions extends JevResponseOptions,
> = ((
  input: TIn,
  options?: RunStructuredAgentOptions,
) => Promise<JevDecision<TOptions>>) & {
  definition: InputNormalizedJevAgentDefinition<TIn, TOptions>;
};

export const DEFAULT_TIMEOUT_MS = 15 * 60_000;
