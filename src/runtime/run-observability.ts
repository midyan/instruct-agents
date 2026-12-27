import type { SessionNotification } from "@agentclientprotocol/sdk";

import { mapSessionNotificationToAgentEvent } from "./agent-events.js";
import {
  createHeartbeatScheduler,
  createStdoutActivityTracker,
  emitAgentLog,
} from "./agent-log.js";
import type { SubmitStructuredOutputPrompt } from "./enforce.js";
import {
  openTranscriptAgent,
  type AgentTranscriptRecorder,
} from "./transcript.js";
import type {
  AgentLogEvent,
  RunStructuredAgentOptions,
  StructuredAgentDefinitionBase,
  TranscriptMode,
} from "./types.js";

export type AgentRunObservabilityOptions = {
  definition: Pick<
    StructuredAgentDefinitionBase<unknown>,
    "name" | "model" | "vendor"
  >;
  runOptions?: RunStructuredAgentOptions;
  timeoutMs: number;
  startedAt: number;
};

export type AgentRunObservability = {
  handleSessionUpdate: (notification: SessionNotification) => void;
  wrapSubmitPrompt: (
    submitPrompt: SubmitStructuredOutputPrompt,
  ) => SubmitStructuredOutputPrompt;
  attachToProcess: (stdout: NodeJS.ReadableStream) => void;
  notifyStart: () => Promise<void>;
  notifySuccess: (result: unknown) => Promise<void>;
  notifyFailure: (error: unknown) => Promise<void>;
  dispose: () => void;
};

function resolveTranscriptMode(
  runOptions?: RunStructuredAgentOptions,
): TranscriptMode {
  return runOptions?.transcriptMode ?? "full";
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

function warnReportingFailure(action: string, error: unknown): void {
  process.emitWarning(`${action}: ${formatErrorMessage(error)}`, {
    type: "AgentReportingWarning",
  });
}

/** Creates lifecycle logging, heartbeats, and transcript hooks for one agent run. */
export async function createAgentRunObservability(
  options: AgentRunObservabilityOptions,
): Promise<AgentRunObservability> {
  const onLog = options.runOptions?.onLog;
  const transcriptRun = options.runOptions?.transcriptRun;
  const tracker = createStdoutActivityTracker();
  let detachStdout: (() => void) | undefined;
  let transcript: AgentTranscriptRecorder | undefined;

  let outcomeReported = false;
  let transcriptWarningEmitted = false;
  const warnTranscriptFailure = (error: unknown): void => {
    if (transcriptWarningEmitted) {
      return;
    }
    transcriptWarningEmitted = true;
    warnReportingFailure("Agent transcript is incomplete", error);
  };

  if (transcriptRun !== undefined) {
    transcript = await openTranscriptAgent(transcriptRun, {
      name: options.definition.name,
      model: options.definition.model,
      vendor: options.definition.vendor,
      mode: resolveTranscriptMode(options.runOptions),
    });
  }

  const heartbeat = createHeartbeatScheduler({
    startedAt: options.startedAt,
    timeoutMs: options.timeoutMs,
    deadline: options.runOptions?.deadline,
    onLog,
    tracker,
  });

  const emitStart = (): AgentLogEvent => ({
    type: "agent_start",
    name: options.definition.name,
    model: options.definition.model,
    vendor: options.definition.vendor,
    startedAt: options.startedAt,
  });

  const emitEnd = (
    outcome: "success" | "failure",
    endedAt: number,
    error?: unknown,
  ): AgentLogEvent => ({
    type: "agent_end",
    name: options.definition.name,
    model: options.definition.model,
    vendor: options.definition.vendor,
    startedAt: options.startedAt,
    endedAt,
    durationMs: endedAt - options.startedAt,
    outcome,
    ...(error === undefined ? {} : { error: formatErrorMessage(error) }),
  });

  return {
    handleSessionUpdate(notification) {
      transcript
        ?.recordSessionUpdate(notification)
        .catch(warnTranscriptFailure);
      const event = mapSessionNotificationToAgentEvent(notification);
      if (event !== null) {
        options.runOptions?.onEvent?.(event);
      }
    },
    wrapSubmitPrompt(submitPrompt) {
      return async (prompt, attemptIndex) => {
        await transcript?.recordPrompt(prompt, attemptIndex);
        const turn = await submitPrompt(prompt, attemptIndex);
        if (turn.usage !== undefined && turn.usage !== null) {
          await transcript
            ?.recordUsage(turn.usage, attemptIndex)
            .catch(warnTranscriptFailure);
        }
        return turn;
      };
    },
    attachToProcess(stdout) {
      detachStdout?.();
      detachStdout = tracker.attach(stdout);
    },
    async notifyStart() {
      emitAgentLog(emitStart(), onLog);
      heartbeat.start();
    },
    async notifySuccess(result) {
      const endedAt = Date.now();
      // A failed write still fails the run, so it has to happen before success is reported.
      await transcript?.recordResult(result);
      await transcript?.finish("success", endedAt);
      outcomeReported = true;
      emitAgentLog(emitEnd("success", endedAt), onLog);
    },
    async notifyFailure(error) {
      if (outcomeReported) {
        return;
      }

      outcomeReported = true;
      const endedAt = Date.now();
      // The caller needs `error`, so problems while reporting it only warn.
      try {
        emitAgentLog(emitEnd("failure", endedAt, error), onLog);
      } catch (logError) {
        warnReportingFailure("onLog failed on agent_end", logError);
      }
      await transcript?.recordError(error).catch(warnTranscriptFailure);
      await transcript?.finish("failure", endedAt).catch(warnTranscriptFailure);
    },
    dispose() {
      heartbeat.stop();
      detachStdout?.();
      detachStdout = undefined;
    },
  };
}
