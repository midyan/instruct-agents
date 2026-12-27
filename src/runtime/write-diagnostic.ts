import { warnReportingFailure } from "./reporting-warning.js";

/**
 * Writes log or trace output. A failed write, such as to a closed pipe, makes
 * the stream emit "error", which would crash a host that doesn't listen for it.
 */
export function writeDiagnostic(
  stream: NodeJS.WritableStream,
  text: string,
  label: string,
): void {
  // Runs before the stream emits "error".
  stream.write(text, (error) => {
    if (!error || stream.listenerCount("error") > 0) {
      return;
    }

    // Stays attached, because every later write to a closed stderr fails too,
    // including the one with which Node prints this warning.
    stream.on("error", () => {});
    warnReportingFailure(`${label} is incomplete`, error);
  });
}
