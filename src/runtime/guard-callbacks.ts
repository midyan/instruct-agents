import { warnReportingFailure } from "./reporting-warning.js";
import type { RunStructuredAgentOptions } from "./types.js";

type Callback<T> = (value: T) => unknown;

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof (value as PromiseLike<unknown> | null)?.then === "function";
}

function describeEvent(value: unknown): string {
  const type = (value as { type?: unknown } | null)?.type;
  return typeof type === "string" ? ` on ${type}` : "";
}

/**
 * Callbacks are typed as returning nothing, but TypeScript accepts `async`
 * functions too. The run doesn't wait for them, so without a handler their
 * rejection would crash the host.
 */
function guardCallback<T>(
  owner: RunStructuredAgentOptions,
  name: string,
  callback: Callback<T> | undefined,
  { containThrow = false } = {},
): ((value: T) => void) | undefined {
  if (callback === undefined) {
    return undefined;
  }

  let failureReported = false;
  const warn = (value: T, error: unknown): void => {
    if (failureReported) {
      return;
    }
    failureReported = true;
    warnReportingFailure(`${name} failed${describeEvent(value)}`, error);
  };

  return (value) => {
    try {
      const returned = callback.call(owner, value);
      if (isThenable(returned)) {
        returned.then(undefined, (error: unknown) => {
          warn(value, error);
        });
      }
    } catch (error) {
      if (!containThrow) {
        throw error;
      }
      warn(value, error);
    }
  };
}

/** Keeps a failing user callback from becoming an unhandled error in the host. */
export function guardCallbacks(
  options: RunStructuredAgentOptions | undefined,
): RunStructuredAgentOptions | undefined {
  if (options === undefined) {
    return undefined;
  }

  return {
    ...options,
    onLog: guardCallback(options, "onLog", options.onLog),
    onEvent: guardCallback(options, "onEvent", options.onEvent),
    onAgentStarted: guardCallback(
      options,
      "onAgentStarted",
      options.onAgentStarted,
    ),
    onSessionStarted: guardCallback(
      options,
      "onSessionStarted",
      options.onSessionStarted,
    ),
    // Called from a stream listener, where a throw has no caller to catch it.
    onStderr: guardCallback(options, "onStderr", options.onStderr, {
      containThrow: true,
    }),
  };
}
