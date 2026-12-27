import { createRequire } from "node:module";

import { installProcessSignalHandlers } from "./runtime/agent-children.js";

installProcessSignalHandlers();

export { defineStructuredAgent } from "./runtime/structured-agent.js";

export type {
  AgentRunner,
  Channel,
  ChannelCapability,
  EventDraft,
  Json,
  LaunchContext,
  LaunchReply,
  LaunchResult,
  LogReader,
  LogReport,
  LogState,
  Loss,
  NetworkPolicy,
  ProviderIds,
  RawBatch,
  RawEntry,
  RequestField,
  Run,
  RunError,
  RunEvent,
  RunOptions,
  RunOutcome,
  RunRef,
  RunRequest,
  RunStore,
  Runnable,
  RunnableAgentMethods,
  RunnerCapabilities,
  Slot,
  ToolRecord,
  Turn,
  TurnStatus,
} from "./runner/index.js";
export {
  Crash as RunnerCrash,
  FileRunStore,
  IncompleteLogsError,
  MemoryStore,
  RunNotStartedError,
  acpRunner,
  bindRunnableAgent,
  claudeManaged,
  cursorAutomation,
  cursorCloud,
  currentCommit,
  defaultFileRunStore,
  localAgentRunner,
  mapAcp,
  mapClaude,
  mapCursor,
  outcomeFromBody,
  problem as runnerProblem,
  runnable,
  webhookTrigger,
} from "./runner/index.js";

export {
  AgentAbortedError,
  AgentConnectionError,
  AgentSpawnError,
  DuplicateVendorError,
  InvalidAgentDefinitionError,
  MissingVendorAdapterError,
  OverallRuntimeBudgetExhaustedError,
  StructuredOutputError,
  TranscriptRunConflictError,
  TurnTimeoutError,
  UnsupportedVendorOptionError,
} from "./runtime/errors.js";

export {
  installProcessSignalHandlers,
  shutdownAllProcessGroups,
} from "./runtime/agent-children.js";

export type {
  StructuredOutputAttempt,
  StructuredOutputErrorJson,
  StructuredOutputErrorReason,
} from "./runtime/errors.js";

export { Codex, Claude, Composer, Cursor, Jev } from "./runtime/vendors.js";
export type { JevVendor } from "./runtime/vendors.js";
export { buildJevResponseSchema } from "./runtime/jev-response-schema.js";

export { defineVendor } from "./vendors/define-vendor.js";
export {
  CLAUDE_ADAPTER_PACKAGE,
  CODEX_ADAPTER_PACKAGE,
  requiredVendorAdapterPackage,
} from "./vendors/vendor-adapters.js";
export type {
  DefineVendorOptions,
  VendorCapabilities,
  VendorCatalog,
  VendorDefinition,
} from "./vendors/define-vendor.js";
export type { ResolvedVendorProcess } from "./vendors/types.js";

export {
  BUILTIN_VENDOR_CREDENTIAL_KEYS,
  type InheritEnvOption,
  mergeAgentSpawnEnv,
} from "./runtime/spawn-env.js";
export { DEFAULT_TIMEOUT_MS } from "./runtime/types.js";

export { DEFAULT_PERMISSION_POLICY } from "./runtime/permission-policy.js";

export type {
  AgentEvent,
  AgentMcpServer,
  AgentSessionInfo,
  PermissionPolicy,
} from "./runtime/types.js";

export type {
  AgentMessageEvent,
  AgentPermissionOutcomeEvent,
  AgentPermissionRequestEvent,
  AgentSessionStartedEvent,
  AgentThoughtEvent,
  AgentToolCallEvent,
  ToolKind,
} from "./runtime/agent-events.js";

export type { PermissionDecision } from "./runtime/permission-policy.js";

export {
  assertGitSnapshotUnchanged,
  captureGitSnapshot,
  compareGitSnapshots,
  createOrReuseWorktree,
  filterDirtyPaths,
  getHeadSha,
  getPullRequestDiff,
  listDirtyPaths,
  runCommand,
  viewPullRequest,
} from "./shared/index.js";

export {
  CommandError,
  CommandOutputLimitError,
  CommandTimeoutError,
  GitSnapshotMismatchError,
  InvalidWorktreeRefError,
  WorktreeBranchCommitMismatchError,
  WorktreeBranchMismatchError,
  WorktreeHeadMismatchError,
  WorktreePathConflictError,
} from "./shared/index.js";

export type {
  CommandDeps,
  CommandErrorResult,
  CommandResult,
  CreateOrReuseWorktreeOptions,
  GitSnapshot,
  GitSnapshotMismatchKind,
  ListDirtyPathsOptions,
  PullRequestIdentity,
  RunCommandOptions,
  ViewPullRequestOptions,
  WorktreeInfo,
} from "./shared/index.js";

export {
  createTranscriptRun,
  sanitizeTranscriptName,
} from "./runtime/transcript.js";

export type {
  CreateTranscriptRunOptions,
  TranscriptAgentSummary,
  TranscriptRunMetadata,
} from "./runtime/transcript.js";

export type {
  AgentEndLogEvent,
  AgentHeartbeatLogEvent,
  AgentLogEvent,
  AgentQuietTransportLogEvent,
  AgentStartLogEvent,
  AgentTranscriptFailureLogEvent,
  ClientInfo,
  InputJevAgentDefinition,
  InputJevStructuredAgent,
  InputStructuredAgent,
  InputStructuredAgentDefinition,
  JevAgentDefinition,
  JevDecision,
  JevResponse,
  JevResponseOptions,
  NoInputJevAgentDefinition,
  NoInputJevStructuredAgent,
  NoInputStructuredAgent,
  NoInputStructuredAgentDefinition,
  ProcessOverride,
  ReasoningEffort,
  AgentProcessInfo,
  RunStructuredAgentOptions,
  StructuredAgentDefinition,
  StructuredAgentDefinitionBase,
  TranscriptMode,
  TranscriptRun,
  VendorId,
} from "./runtime/types.js";

const { name: packageName, version: packageVersion } = createRequire(
  import.meta.url,
)("../package.json") as {
  name: string;
  version: string;
};

/** Published package name from package.json. */
export const PACKAGE_NAME = packageName;

/** Package semver from package.json. */
export const PACKAGE_VERSION = packageVersion;

export type PackageInfo = {
  name: string;
  version: string;
};

/** Returns stable package metadata for tooling and smoke tests. */
export function getPackageInfo(): PackageInfo {
  return {
    name: PACKAGE_NAME,
    version: PACKAGE_VERSION,
  };
}
