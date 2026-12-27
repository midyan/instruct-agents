import { PassThrough } from "node:stream";
import type { Readable as ReadableType } from "node:stream";

import { resolveAgentProcess } from "../runtime/resolve-agent-process.js";
import type { SubmitStructuredOutputPrompt } from "../runtime/enforce.js";
import { runAcpSession } from "../runtime/runner.js";
import { spawnAgentProcess } from "../runtime/spawn-agent.js";
import { mergeAgentSpawnEnv } from "../runtime/spawn-env.js";
import { resolveLaunchGuards } from "../vendors/launch-guards.js";
import type { StructuredAgentDefinition } from "../runtime/types.js";
import { acpRunner, type AcpHost } from "./adapters.js";
import type {
  AgentRunner,
  ProviderIds,
  RunRequest,
  TurnStatus,
} from "./interface.js";

type PromptState = {
  submit: (prompt: string) => Promise<{
    rawText: string;
    stopReason: string;
    usage?: unknown;
  }>;
  lines: { seq: number; at: string; line: string }[];
  replies: Map<
    string,
    { rawText: string; stopReason: string; usage?: unknown }
  >;
  nextPromptId: number;
  agentProcess: Awaited<ReturnType<typeof spawnAgentProcess>>;
};

function teeStdoutLines(
  stdout: NodeJS.ReadableStream,
  onLine: (line: string) => void,
): ReadableType {
  const copy = new PassThrough();
  let rest = "";
  stdout.on("data", (chunk: Buffer) => {
    rest += chunk.toString();
    const parts = rest.split("\n");
    rest = parts.pop() ?? "";
    for (const line of parts) {
      onLine(line);
    }
    copy.write(chunk);
  });
  stdout.on("end", () => {
    if (rest) {
      onLine(rest);
    }
    copy.end();
  });
  stdout.on("error", (error) => copy.destroy(error));
  return copy;
}

function hostForDefinition<TIn, TOut>(
  definition: StructuredAgentDefinition<TIn, TOut>,
  runnerOptions?: { fixtureScriptPath?: string; fixtureArgs?: string[] },
): AcpHost {
  let state: PromptState | undefined;

  const startHost = async (request: RunRequest): Promise<ProviderIds> => {
    const vendorProcess = resolveAgentProcess(definition, {
      ...(request.local as object),
    });
    const env = mergeAgentSpawnEnv({
      vendorId: definition.vendor,
      vendorProcess,
      callEnv: request.local?.env,
      inheritEnv: request.local?.inheritEnv,
    });
    const guards = resolveLaunchGuards({
      definition,
      permissionPolicy: request.permissionPolicy,
      env: env ?? {},
    });
    const lines: PromptState["lines"] = [];
    const replies = new Map<
      string,
      { rawText: string; stopReason: string; usage?: unknown }
    >();
    const command =
      runnerOptions?.fixtureScriptPath !== undefined
        ? process.execPath
        : vendorProcess.command;
    const args =
      runnerOptions?.fixtureScriptPath !== undefined
        ? [
            runnerOptions.fixtureScriptPath,
            ...(runnerOptions.fixtureArgs ?? []),
          ]
        : vendorProcess.args;

    const agentProcess = spawnAgentProcess({
      command,
      args,
      cwd: request.cwd,
      env: guards.env ? { ...(env ?? process.env), ...guards.env } : env,
    });
    await agentProcess.ready;

    const journaledStdout = teeStdoutLines(agentProcess.stdout, (line) => {
      lines.push({
        seq: lines.length + 1,
        at: new Date().toISOString(),
        line,
      });
    });

    let submit!: PromptState["submit"];
    await new Promise<void>((resolve, reject) => {
      runAcpSession(
        { ...agentProcess, stdout: journaledStdout },
        {
          cwd: request.cwd,
          clientInfo: request.local?.clientInfo ?? {
            name: "instruct-agents",
            version: "0.0.0",
          },
          trace: request.local?.trace,
          onStderr: request.local?.onStderr,
          mcpServers: request.mcpServers,
          permissionPolicy: request.permissionPolicy,
          onAgentEvent: undefined,
          sessionMeta: guards.sessionMeta,
          sessionMode: guards.sessionMode,
        },
        (s: SubmitStructuredOutputPrompt) => {
          submit = async (prompt: string) => {
            const turn = await s(prompt, 0);
            return {
              rawText: turn.rawText,
              stopReason: turn.stopReason ?? "end_turn",
              usage: turn.usage,
            };
          };
          resolve();
          return new Promise<never>(() => {
            /* session stays open until stop */
          });
        },
      ).catch(reject);
    });

    state = {
      submit,
      lines,
      replies,
      nextPromptId: 0,
      agentProcess,
    };
    return { pid: String(agentProcess.pid), sessionId: "local" };
  };

  return {
    start: startHost,
    async prompt(text: string) {
      if (!state) {
        throw new Error("Local runner not started");
      }
      const promptId = String(++state.nextPromptId);
      void state.submit(text).then((t) => state!.replies.set(promptId, t));
      return { promptId };
    },
    async *lines(promptId: string, after: number, signal: AbortSignal) {
      if (!state) {
        return;
      }
      while (!state.replies.has(promptId) && !signal.aborted) {
        await new Promise((r) => setTimeout(r, 5));
      }
      await new Promise((r) => setTimeout(r, 80));
      yield* state.lines.slice(after);
      await state.agentProcess.dispose();
      state = undefined;
    },
    async status(promptId: string): Promise<TurnStatus> {
      const t = state?.replies.get(promptId);
      return t
        ? {
            state: "succeeded",
            vendorState: t.stopReason,
            text: t.rawText,
            usage: t.usage as never,
          }
        : { state: "running", vendorState: "" };
    },
    async answer() {
      return;
    },
    async stop() {
      if (state) {
        await state.agentProcess.dispose();
        state = undefined;
      }
    },
  };
}

/** In-process local ACP runner (journal captured before the ACP SDK parses stdout). */
export function localAgentRunner<TIn, TOut>(
  definition: StructuredAgentDefinition<TIn, TOut>,
  options?: { fixtureScriptPath?: string; fixtureArgs?: string[] },
): AgentRunner {
  return acpRunner("local", hostForDefinition(definition, options), "open");
}
