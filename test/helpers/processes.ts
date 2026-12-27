import { isProcessAlive } from "../../src/runtime/process-group.js";

/** Resolves true once the process is gone, or false if it is still running after `timeoutMs`. */
export async function processExits(
  pid: number,
  timeoutMs = 2_000,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (isProcessAlive(pid)) {
    if (Date.now() > deadline) {
      return false;
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  }
  return true;
}

/** Collects unhandled rejections until disposed. */
export function trackUnhandledRejections(): {
  unhandled: unknown[];
  dispose: () => void;
} {
  const unhandled: unknown[] = [];
  const listener = (reason: unknown) => {
    unhandled.push(reason);
  };
  process.on("unhandledRejection", listener);
  return {
    unhandled,
    dispose() {
      process.off("unhandledRejection", listener);
    },
  };
}
