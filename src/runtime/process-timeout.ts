import { AgentAbortedError, TurnTimeoutError } from "./errors.js";
import type { AgentProcess } from "./spawn-agent.js";

export type RunAgentProcessOptions = {
  signal?: AbortSignal;
};

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new AgentAbortedError();
  }
}

export async function runAgentProcessWithTimeout<T>(
  agentProcess: AgentProcess,
  timeoutMs: number,
  run: () => Promise<T>,
  options?: RunAgentProcessOptions,
): Promise<T> {
  if (options?.signal?.aborted) {
    agentProcess.killImmediately();
    throw new AgentAbortedError();
  }

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      agentProcess.killImmediately();
      reject(new TurnTimeoutError());
    }, timeoutMs);
  });

  const abortPromise =
    options?.signal === undefined
      ? undefined
      : new Promise<never>((_, reject) => {
          if (options.signal!.aborted) {
            reject(new AgentAbortedError());
            return;
          }

          onAbort = () => {
            agentProcess.killImmediately();
            reject(new AgentAbortedError());
          };
          options.signal!.addEventListener("abort", onAbort, { once: true });
        });

  const racers: Promise<T>[] = [run(), timeoutPromise];
  if (abortPromise !== undefined) {
    racers.push(abortPromise);
  }

  try {
    return await Promise.race(racers);
  } finally {
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
    if (onAbort !== undefined && options?.signal !== undefined) {
      options.signal.removeEventListener("abort", onAbort);
    }
    await agentProcess.dispose();
  }
}
