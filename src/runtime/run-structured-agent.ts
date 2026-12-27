import { assertExclusiveSchemaFields } from "./agent-definition-guards.js";
import { enforceStructuredOutput } from "./enforce.js";
import {
  AgentAbortedError,
  OverallRuntimeBudgetExhaustedError,
} from "./errors.js";
import { computeEffectiveTimeoutMs } from "./effective-timeout.js";
import { guardCallbacks } from "./guard-callbacks.js";
import { resolveAgentProcess } from "./resolve-agent-process.js";
import { createAgentRunObservability } from "./run-observability.js";
import { runAcpSession, type AcpSessionOptions } from "./runner.js";
import {
  runAgentProcessWithTimeout,
  throwIfAborted,
} from "./process-timeout.js";
import { spawnAgentProcess } from "./spawn-agent.js";
import { mergeAgentSpawnEnv } from "./spawn-env.js";
import {
  createTurnCancellation,
  type TurnCancellation,
} from "./turn-cancellation.js";
import { resolveLaunchGuards } from "../vendors/launch-guards.js";
import type { z } from "zod";

import type {
  ClientInfo,
  RunStructuredAgentOptions,
  StructuredAgentDefinition,
} from "./types.js";

export const DEFAULT_CLIENT_INFO: ClientInfo = {
  name: "structured-agents",
  version: "0.0.0",
};

function resolveClientInfo(options?: RunStructuredAgentOptions): ClientInfo {
  return options?.clientInfo ?? DEFAULT_CLIENT_INFO;
}

function buildSessionOptions<TIn, TOut>(
  definition: StructuredAgentDefinition<TIn, TOut>,
  clientInfo: ClientInfo,
  cancellation: TurnCancellation,
  options?: RunStructuredAgentOptions,
  onSessionUpdate?: AcpSessionOptions["onSessionUpdate"],
): AcpSessionOptions {
  return {
    cwd: definition.cwd,
    clientInfo,
    trace: options?.trace,
    onStderr: options?.onStderr,
    onSessionUpdate,
    mcpServers: options?.mcpServers,
    permissionPolicy: options?.permissionPolicy,
    onAgentEvent: options?.onEvent,
    cancellation,
    onSessionStarted: (sessionId) => {
      options?.onSessionStarted?.({ sessionId });
    },
  };
}

/** Executes a validated structured-agent turn through a local ACP session. */
export async function runStructuredAgent<TIn, TOut>(
  definition: StructuredAgentDefinition<TIn, TOut>,
  taskPrompt: string,
  runOptions?: RunStructuredAgentOptions,
): Promise<TOut> {
  const options = guardCallbacks(runOptions);
  assertExclusiveSchemaFields(definition, "runtime");

  const startedAt = Date.now();
  const timeoutMs = computeEffectiveTimeoutMs({
    timeoutMs: options?.timeoutMs,
    defaultTimeoutMs: definition.defaultTimeoutMs,
    deadline: options?.deadline,
  });

  if (timeoutMs === null) {
    throw new OverallRuntimeBudgetExhaustedError();
  }

  const observability = await createAgentRunObservability({
    definition,
    runOptions: options,
    timeoutMs,
    startedAt,
  });

  try {
    await observability.notifyStart();
    throwIfAborted(options?.signal);

    const cancellation = createTurnCancellation();
    const sessionOptions = buildSessionOptions(
      definition,
      resolveClientInfo(options),
      cancellation,
      options,
      observability.handleSessionUpdate,
    );
    const vendorProcess = resolveAgentProcess(definition, options);
    const env = mergeAgentSpawnEnv({
      vendorId: definition.vendor,
      vendorProcess,
      callEnv: options?.env,
      inheritEnv: options?.inheritEnv,
    });
    const guards =
      options?.process === undefined
        ? resolveLaunchGuards({
            definition,
            permissionPolicy: options?.permissionPolicy,
            env: env ?? {},
          })
        : {};
    const agentProcess = spawnAgentProcess({
      command: vendorProcess.command,
      args: [...(guards.argsPrefix ?? []), ...vendorProcess.args],
      cwd: sessionOptions.cwd,
      env: guards.env ? { ...env, ...guards.env } : env,
      captureStderr: sessionOptions.onStderr !== undefined,
      onStderr: sessionOptions.onStderr,
    });

    const signal = options?.signal;
    let enteredRun = false;
    const onAbortWhileStarting = (): void => {
      void agentProcess.killImmediately();
    };
    signal?.addEventListener("abort", onAbortWhileStarting);

    try {
      await agentProcess.ready;
      throwIfAborted(signal);

      try {
        options?.onAgentStarted?.({
          pid: agentProcess.pid,
          pgid: agentProcess.pgid,
        });
        observability.attachToProcess(agentProcess.stdout);
      } catch (error) {
        await agentProcess.dispose();
        throw error;
      }

      enteredRun = true;
      signal?.removeEventListener("abort", onAbortWhileStarting);
      const result = await runAgentProcessWithTimeout(
        agentProcess,
        timeoutMs,
        () =>
          runAcpSession(
            agentProcess,
            {
              ...sessionOptions,
              sessionMeta: guards.sessionMeta,
              sessionMode: guards.sessionMode,
            },
            (submitPrompt) =>
              enforceStructuredOutput({
                originalTask: taskPrompt,
                responseSchema: definition.responseSchema as z.ZodType<TOut>,
                responseOptions:
                  "responseOptions" in definition
                    ? definition.responseOptions
                    : undefined,
                submitPrompt: observability.wrapSubmitPrompt(submitPrompt),
              }),
          ),
        { signal, cancelTurn: cancellation.cancel },
      );

      await observability.notifySuccess(result);
      return result as TOut;
    } catch (error) {
      if (!enteredRun) {
        await agentProcess.dispose();
        if (signal?.aborted) {
          throw new AgentAbortedError();
        }
      }
      throw error;
    } finally {
      signal?.removeEventListener("abort", onAbortWhileStarting);
    }
  } catch (error) {
    await observability.notifyFailure(error);
    throw error;
  } finally {
    observability.dispose();
  }
}
