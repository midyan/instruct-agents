export { runComposablePipeline } from "./composable-pipeline.js";
export type {
  ComposableAgents,
  ComposablePipelineResult,
  ComposableProject,
  ComposableReview,
  ComposableServer,
} from "./composable-pipeline.js";
export { defineStructuredAgent } from "./structured-agent.js";
export {
  AgentAbortedError,
  AgentConnectionError,
  AgentRuntimeNotImplementedError,
  AgentSpawnError,
  DuplicateVendorError,
  InvalidAgentDefinitionError,
  OverallRuntimeBudgetExhaustedError,
  StructuredOutputError,
  TurnTimeoutError,
  UnknownVendorError,
  UnsupportedVendorOptionError,
} from "./errors.js";
export type {
  StructuredOutputAttempt,
  StructuredOutputErrorJson,
  StructuredOutputErrorReason,
} from "./errors.js";
export { Codex, Claude, Composer, Cursor, Jev } from "./vendors.js";
export type {
  CodexVendor,
  ClaudeVendor,
  ComposerVendor,
  JevVendor,
} from "./vendors.js";
export { buildJevResponseSchema } from "./jev-response-schema.js";
export { defineVendor } from "../vendors/define-vendor.js";
export type {
  DefineVendorOptions,
  VendorCapabilities,
  VendorCatalog,
  VendorDefinition,
} from "../vendors/define-vendor.js";
export type { ResolvedVendorProcess } from "../vendors/types.js";
export { assertVendorDefinition } from "./resolve-vendor.js";
export {
  getProcessRegistryStateForTests,
  installProcessSignalHandlers,
  isVitestEnvironment,
  killAllTrackedProcessGroups,
  registerCleanupCallback,
  registerProcessGroup,
  resetProcessRegistryForTests,
  runRegisteredCleanups,
  shutdownAllProcessGroups,
} from "./agent-children.js";
export type { CleanupCallback } from "./agent-children.js";
export { createNdjsonTransport } from "./ndjson-transport.js";
export type { NdjsonTransport } from "./ndjson-transport.js";
export { isProcessAlive, killProcessGroup } from "./process-group.js";
export { runAgentProcessWithTimeout } from "./process-timeout.js";
export { GRACEFUL_TERMINATION_MS, spawnAgentProcess } from "./spawn-agent.js";
export type {
  AgentProcess,
  SpawnAgentProcessOptions,
  SpawnableChild,
  SpawnFn,
} from "./spawn-agent.js";
export {
  DEFAULT_CLIENT_INFO,
  runStructuredAgent,
} from "./run-structured-agent.js";
export {
  buildAcceptedCreatePlanResponse,
  buildPermissionResponse,
  buildSkippedAskQuestionResponse,
  createStructuredAgentClientApp,
  CURSOR_ASK_QUESTION_METHOD,
  CURSOR_CREATE_PLAN_METHOD,
  CURSOR_LOGIN_METHOD_ID,
  resolvePermissionResponse,
  selectPermissionOptionId,
} from "./client.js";
export type {
  PermissionOption,
  StructuredAgentClientOptions,
} from "./client.js";
export {
  createSessionStartedEvent,
  mapSessionNotificationToAgentEvent,
} from "./agent-events.js";
export type {
  AgentEvent,
  AgentMessageEvent,
  AgentPermissionOutcomeEvent,
  AgentPermissionRequestEvent,
  AgentSessionStartedEvent,
  AgentTerminalEvent,
  AgentThoughtEvent,
  AgentToolCallEvent,
  AgentUnknownUpdateEvent,
  ToolKind,
} from "./agent-events.js";
export type { AgentMcpServer, AgentSessionInfo } from "./acp-session.js";
export {
  DEFAULT_PERMISSION_POLICY,
  buildPermissionResponseForDecision,
  resolvePermissionDecision,
  resolvePermissionDecisionSync,
} from "./permission-policy.js";
export type {
  PermissionDecision,
  PermissionOutcomeKind,
  PermissionPolicy,
  PermissionPolicyContext,
} from "./permission-policy.js";
export {
  BUILTIN_VENDOR_CREDENTIAL_KEYS,
  mergeAgentSpawnEnv,
} from "./spawn-env.js";
export type { InheritEnvOption, MergeAgentSpawnEnvInput } from "./spawn-env.js";
export {
  CLEANUP_MARGIN_MS,
  computeEffectiveTimeoutMs,
} from "./effective-timeout.js";
export type { EffectiveTimeoutInput } from "./effective-timeout.js";
export { resolveAgentProcess } from "./resolve-agent-process.js";
export type { ResolvedAgentProcess } from "./resolve-agent-process.js";
export { runAgentSession, runAcpSession } from "./runner.js";
export type { AcpSessionOptions, RunAgentSessionOptions } from "./runner.js";
export {
  DEFAULT_MAX_STRUCTURED_OUTPUT_ATTEMPTS,
  NORMAL_COMPLETION_STOP_REASON,
  enforceStructuredOutput,
} from "./enforce.js";
export type {
  StructuredOutputTurn,
  SubmitStructuredOutputPrompt,
} from "./enforce.js";
export {
  buildCorrectionPrompt,
  buildInitialStructuredPrompt,
  formatJevResponseOptionsHint,
  getResponseJsonSchema,
} from "./enforce-prompts.js";
export {
  DEFAULT_MAX_STRUCTURED_RESPONSE_LENGTH,
  collectJsonCandidates,
  extractFirstFenceCandidate,
  parseJsonFromCandidates,
  parseJsonFromResponse,
  scanBareJsonSubstrings,
  scanFenceContents,
  sliceJsonArray,
  sliceJsonObject,
  tryParseJson,
} from "./extract-json.js";
export { parseStructuredResponse } from "./parse-structured-response.js";
export type { StructuredParseResult } from "./parse-structured-response.js";
export {
  buildInputTaskPrompt,
  buildNoInputTaskPrompt,
} from "./build-prompt.js";
export {
  HEARTBEAT_INTERVAL_MS,
  QUIET_TRANSPORT_THRESHOLD_MS,
  createHeartbeatScheduler,
  createStdoutActivityTracker,
  emitAgentLog,
} from "./agent-log.js";
export {
  createTranscriptRun,
  openTranscriptAgent,
  sanitizeTranscriptName,
} from "./transcript.js";
export type {
  AgentTranscriptRecorder,
  CreateTranscriptRunOptions,
  OpenTranscriptAgentOptions,
  TranscriptAgentSummary,
  TranscriptRunMetadata,
} from "./transcript.js";
export {
  formatSessionUpdateForTrace,
  resolveTraceStream,
  writeTraceUpdate,
} from "./trace.js";
export {
  DEFAULT_TIMEOUT_MS,
  type AgentEndLogEvent,
  type AgentHeartbeatLogEvent,
  type AgentLogEvent,
  type AgentQuietTransportLogEvent,
  type AgentStartLogEvent,
  type ClientInfo,
  type TranscriptMode,
  type InputJevAgentDefinition,
  type InputJevStructuredAgent,
  type InputStructuredAgent,
  type InputStructuredAgentDefinition,
  type JevAgentDefinition,
  type JevDecision,
  type JevResponse,
  type JevResponseOptions,
  type NoInputJevAgentDefinition,
  type NoInputJevStructuredAgent,
  type NoInputStructuredAgent,
  type NoInputStructuredAgentDefinition,
  type ProcessOverride,
  type ReasoningEffort,
  type RunStructuredAgentOptions,
  type StructuredAgentDefinition,
  type StructuredAgentDefinitionBase,
  type TranscriptRun,
  type VendorId,
} from "./types.js";
