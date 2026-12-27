export type StructuredOutputErrorReason = "max_attempts" | "stop_reason";

export type StructuredOutputAttempt = {
  prompt: string;
  rawText: string;
  stopReason?: string;
  failure?: string;
};

export type StructuredOutputErrorJson = {
  name: string;
  reason: StructuredOutputErrorReason;
  message: string;
  attempts: StructuredOutputAttempt[];
};

function redactText(text: string): string {
  return `[redacted: ${text.length} characters]`;
}

/** Thrown when structured output validation fails after all retry attempts. */
export class StructuredOutputError extends Error {
  readonly reason: StructuredOutputErrorReason;
  /**
   * Full prompts and raw output, for callers that need them. They can hold
   * private data, so the property is not enumerable and loggers skip it.
   */
  declare readonly attempts: StructuredOutputAttempt[];

  constructor(
    reason: StructuredOutputErrorReason,
    message: string,
    attempts: StructuredOutputAttempt[],
  ) {
    super(message);
    this.name = "StructuredOutputError";
    this.reason = reason;
    Object.defineProperty(this, "attempts", {
      value: attempts,
      enumerable: false,
    });
  }

  /** Safe to log: `prompt` and `rawText` are replaced by their length. */
  toJSON(): StructuredOutputErrorJson {
    return {
      name: this.name,
      reason: this.reason,
      message: this.message,
      attempts: this.attempts.map((attempt) => ({
        ...attempt,
        prompt: redactText(attempt.prompt),
        rawText: redactText(attempt.rawText),
      })),
    };
  }
}

/** Thrown when a definition references a vendor the runtime cannot resolve. */
export class UnknownVendorError extends Error {
  constructor(vendor: string) {
    super(`Unknown vendor "${vendor}"`);
    this.name = "UnknownVendorError";
  }
}

/** Thrown when `defineVendor` registers an id that is already in the registry. */
export class DuplicateVendorError extends Error {
  constructor(vendor: string) {
    super(`Vendor "${vendor}" is already registered`);
    this.name = "DuplicateVendorError";
  }
}

/** Thrown when a definition uses vendor options the runtime does not support. */
export class UnsupportedVendorOptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedVendorOptionError";
  }
}

/** Thrown when a definition mixes JEV `responseOptions` with `responseSchema` incorrectly. */
export class InvalidAgentDefinitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidAgentDefinitionError";
  }
}

/** Thrown when the packaged JEV ACP shim asset is missing on disk. */
export class JevAcpShimUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JevAcpShimUnavailableError";
  }
}

/** Thrown when invocation reaches the runtime before ACP integration exists. */
export class AgentRuntimeNotImplementedError extends Error {
  constructor() {
    super("ACP runtime is not implemented yet");
    this.name = "AgentRuntimeNotImplementedError";
  }
}

/** Thrown when an agent turn exceeds its allotted time budget. */
export class TurnTimeoutError extends Error {
  constructor() {
    super("turn_timeout");
    this.name = "TurnTimeoutError";
  }
}

/** Thrown when the shared workflow deadline has no time left for another turn. */
export class OverallRuntimeBudgetExhaustedError extends Error {
  constructor() {
    super("overall_runtime_budget_exhausted");
    this.name = "OverallRuntimeBudgetExhaustedError";
  }
}

/** Thrown when a vendor's optional npm adapter package is not installed. */
export class MissingVendorAdapterError extends Error {
  readonly packageName: string;

  constructor(packageName: string) {
    super(
      `Missing optional dependency "${packageName}". Install it to use this vendor.`,
    );
    this.name = "MissingVendorAdapterError";
    this.packageName = packageName;
  }
}

/** Thrown when a transcript run directory already exists at the chosen path. */
export class TranscriptRunConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TranscriptRunConflictError";
  }
}

/** Thrown when the local agent adapter process cannot be started. */
export class AgentSpawnError extends Error {
  readonly cause: NodeJS.ErrnoException | Error;

  constructor(message: string, cause: NodeJS.ErrnoException | Error) {
    super(message);
    this.name = "AgentSpawnError";
    this.cause = cause;
  }
}

/** Thrown when a run is cancelled through an `AbortSignal`. */
export class AgentAbortedError extends Error {
  constructor() {
    super("agent_aborted");
    this.name = "AgentAbortedError";
  }
}

/** Thrown when the agent adapter exits or closes before the turn completes. */
export class AgentConnectionError extends Error {
  constructor(message = "agent_connection_closed") {
    super(message);
    this.name = "AgentConnectionError";
  }
}
