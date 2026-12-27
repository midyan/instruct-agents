import * as acp from "@agentclientprotocol/sdk";
import type { SessionNotification } from "@agentclientprotocol/sdk";
import { Readable, Writable } from "node:stream";

import {
  CURSOR_LOGIN_METHOD_ID,
  createStructuredAgentClientApp,
  type StructuredAgentClientOptions,
} from "./client.js";
import type {
  StructuredOutputTurn,
  SubmitStructuredOutputPrompt,
} from "./enforce.js";
import { AgentConnectionError } from "./errors.js";
import {
  spawnAgentProcess,
  type AgentProcess,
  type SpawnAgentProcessOptions,
} from "./spawn-agent.js";
import type { AgentMcpServer } from "./acp-session.js";
import { createSessionStartedEvent } from "./agent-events.js";
import type { PermissionPolicy } from "./permission-policy.js";
import { throwIfAborted } from "./process-timeout.js";
import { createStructuredAnswerTextTracker } from "./structured-answer-text.js";
import type { TurnCancellation } from "./turn-cancellation.js";
import type { AgentEvent, ClientInfo } from "./types.js";

type TurnSessionUpdateObserver = (notification: SessionNotification) => void;

export type AcpSessionOptions = {
  cwd: string;
  clientInfo: ClientInfo;
  trace?: boolean | NodeJS.WritableStream;
  onSessionUpdate?: StructuredAgentClientOptions["onSessionUpdate"];
  onStderr?: (chunk: Buffer) => void;
  mcpServers?: AgentMcpServer[];
  permissionPolicy?: PermissionPolicy;
  onAgentEvent?: (event: AgentEvent) => void;
  onSessionStarted?: (sessionId: string) => void;
  cancellation?: TurnCancellation;
  /** `_meta` sent with `session/new`. */
  sessionMeta?: Record<string, unknown>;
  /** Mode to switch to when the adapter reports a different starting mode. */
  sessionMode?: string;
};

export type RunAgentSessionOptions = AcpSessionOptions & {
  command: string;
  args?: string[];
};

function createAcpStream(agentProcess: AgentProcess): acp.Stream {
  const input = Writable.toWeb(agentProcess.stdin as Writable);
  const output = Readable.toWeb(agentProcess.stdout as Readable);
  return acp.ndJsonStream(input, output);
}

function advertisesCursorLogin(
  authMethods: acp.InitializeResponse["authMethods"],
): boolean {
  return (authMethods ?? []).some(
    (method) => method.id === CURSOR_LOGIN_METHOD_ID,
  );
}

async function authenticateCursorLogin(
  ctx: acp.ClientContext,
  initResult: acp.InitializeResponse,
): Promise<void> {
  if (!advertisesCursorLogin(initResult.authMethods)) {
    return;
  }

  await ctx.request(acp.methods.agent.authenticate, {
    methodId: CURSOR_LOGIN_METHOD_ID,
  });
}

/** ACP still marks `usage` as unstable, so the SDK's response type leaves it out. */
function readUsage(response: acp.PromptResponse): unknown {
  return (response as { usage?: unknown }).usage;
}

async function submitStructuredPrompt(
  session: acp.ActiveSession,
  prompt: string,
): Promise<StructuredOutputTurn> {
  const textPromise = session.readText();
  // It can fail while the prompt is still pending. The await below reports it.
  textPromise.catch(() => undefined);
  try {
    const response = await session.prompt(prompt);
    const rawText = await textPromise;
    return {
      rawText,
      stopReason: response.stopReason,
      usage: readUsage(response),
    };
  } catch (error) {
    await textPromise.catch(() => undefined);
    throw error;
  }
}

function createSessionBuilder(
  ctx: acp.ClientContext,
  options: Pick<AcpSessionOptions, "cwd" | "mcpServers" | "sessionMeta">,
) {
  return ctx.buildSession({
    cwd: options.cwd,
    mcpServers: options.mcpServers ?? [],
    ...(options.sessionMeta && { _meta: options.sessionMeta }),
  });
}

async function applySessionMode(
  ctx: acp.ClientContext,
  session: acp.ActiveSession,
  modeId: string | undefined,
): Promise<void> {
  const current = session.modes?.currentModeId;
  if (modeId === undefined || current === undefined || current === modeId) {
    return;
  }

  await ctx.request(acp.methods.agent.session.setMode, {
    sessionId: session.sessionId,
    modeId,
  });
}

async function runStructuredPromptLoop<T>(
  ctx: acp.ClientContext,
  options: Pick<
    AcpSessionOptions,
    | "cwd"
    | "mcpServers"
    | "onAgentEvent"
    | "onSessionStarted"
    | "sessionMeta"
    | "sessionMode"
    | "cancellation"
  >,
  run: (submitPrompt: SubmitStructuredOutputPrompt) => Promise<T>,
  turnSessionUpdate: { current?: TurnSessionUpdateObserver },
): Promise<T> {
  const builder = createSessionBuilder(ctx, options);
  return builder.withSession(async (session) => {
    const sessionStarted = createSessionStartedEvent(session.sessionId);
    options.onAgentEvent?.(sessionStarted);
    options.onSessionStarted?.(session.sessionId);
    await applySessionMode(ctx, session, options.sessionMode);

    const { cancellation } = options;
    const submitPrompt: SubmitStructuredOutputPrompt = async (prompt) => {
      throwIfAborted(cancellation?.signal);
      const tracker = createStructuredAnswerTextTracker();
      const previousObserver = turnSessionUpdate.current;
      turnSessionUpdate.current = (notification) => {
        tracker.observe(notification);
      };

      try {
        const turnPromise = (async (): Promise<StructuredOutputTurn> => {
          const turn = await submitStructuredPrompt(session, prompt);
          return {
            ...turn,
            rawText: tracker.resolveAnswerText(turn.rawText),
          };
        })();
        return cancellation === undefined
          ? await turnPromise
          : await cancellation.trackTurn(turnPromise, () =>
              ctx.notify(acp.methods.agent.session.cancel, {
                sessionId: session.sessionId,
              }),
            );
      } finally {
        turnSessionUpdate.current = previousObserver;
      }
    };

    return run(submitPrompt);
  });
}

function toConnectionError(reason: unknown): AgentConnectionError {
  const connectionError = new AgentConnectionError(
    reason instanceof Error ? reason.message : String(reason),
  );
  connectionError.cause = reason;
  return connectionError;
}

/** Runs ACP initialization and session work on an already-spawned adapter process. */
export async function runAcpSession<T>(
  agentProcess: AgentProcess,
  options: AcpSessionOptions,
  run: (submitPrompt: SubmitStructuredOutputPrompt) => Promise<T>,
): Promise<T> {
  const turnSessionUpdate: { current?: TurnSessionUpdateObserver } = {};
  const clientApp = createStructuredAgentClientApp({
    clientInfo: options.clientInfo,
    trace: options.trace,
    onSessionUpdate: (notification) => {
      options.onSessionUpdate?.(notification);
      turnSessionUpdate.current?.(notification);
    },
    permissionPolicy: options.permissionPolicy,
    onAgentEvent: options.onAgentEvent,
    cancelSignal: options.cancellation?.signal,
  });
  const stream = createAcpStream(agentProcess);

  let connectionSignal: AbortSignal | undefined;
  clientApp.onConnect((connection) => {
    connectionSignal = connection.signal;
  });

  const session = clientApp.connectWith(stream, async (ctx) => {
    const initResult = await ctx.request(acp.methods.agent.initialize, {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: {},
      clientInfo: {
        name: options.clientInfo.name,
        version: options.clientInfo.version,
      },
    });

    await authenticateCursorLogin(ctx, initResult);
    return runStructuredPromptLoop(ctx, options, run, turnSessionUpdate);
  });

  try {
    return await session;
  } catch (error) {
    // The SDK rejects with the close reason itself, so identity tells a lost
    // connection apart from an error thrown by the run or a callback.
    if (connectionSignal?.aborted && connectionSignal.reason === error) {
      throw toConnectionError(error);
    }
    throw error;
  }
}

function toSpawnOptions(
  options: RunAgentSessionOptions,
): SpawnAgentProcessOptions {
  return {
    command: options.command,
    args: options.args,
    cwd: options.cwd,
    captureStderr: options.onStderr !== undefined,
    onStderr: options.onStderr,
  };
}

/** Spawns an ACP adapter, initializes a session, and runs structured-output work. */
export async function runAgentSession<T>(
  options: RunAgentSessionOptions,
  run: (submitPrompt: SubmitStructuredOutputPrompt) => Promise<T>,
): Promise<{ value: T; agentProcess: AgentProcess }> {
  const agentProcess = spawnAgentProcess(toSpawnOptions(options));
  await agentProcess.ready;
  const value = await runAcpSession(agentProcess, options, run);
  return { value, agentProcess };
}
