export function formatErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

/** Reports a logging, trace or callback failure that must not affect the run. */
export function warnReportingFailure(action: string, error: unknown): void {
  process.emitWarning(`${action}: ${formatErrorMessage(error)}`, {
    type: "AgentReportingWarning",
  });
}
