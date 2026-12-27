import { AgentAbortedError, TurnTimeoutError } from "./errors.js";
import type { AgentProcess } from "./spawn-agent.js";
import { cancelWithinGrace } from "./turn-cancellation.js";

export type RunAgentProcessOptions = {
  signal?: AbortSignal;
  /** Asks the agent to stop its turn; it is killed once this settles or takes too long. */
  cancelTurn?: () => Promise<void>;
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
  let stopping = false;
  let rejectStopped: (error: Error) => void = () => {};
  const stopped = new Promise<never>((_, reject) => {
    rejectStopped = reject;
  });

  const stop = (error: Error): void => {
    if (stopping) {
      return;
    }
    stopping = true;

    const kill = (): void => {
      agentProcess.killImmediately();
      rejectStopped(error);
    };
    if (options?.cancelTurn === undefined) {
      kill();
      return;
    }
    void cancelWithinGrace(options.cancelTurn).then(kill);
  };

  // A cancelled turn also settles the run, but the reason for stopping has to win.
  const runUnlessStopped = async (): Promise<T> => {
    try {
      const result = await run();
      return stopping ? await stopped : result;
    } catch (error) {
      if (stopping) {
        return stopped;
      }
      throw error;
    }
  };

  try {
    timeoutHandle = setTimeout(() => {
      stop(new TurnTimeoutError());
    }, timeoutMs);

    if (options?.signal !== undefined) {
      onAbort = () => {
        stop(new AgentAbortedError());
      };
      options.signal.addEventListener("abort", onAbort, { once: true });
    }

    return await Promise.race([runUnlessStopped(), stopped]);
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
