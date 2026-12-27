import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { AgentProcess } from "../../../src/runtime/spawn-agent.js";
import type { AcpHost } from "../../../src/runner/adapters.js";

const defaultFixture = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../fixtures/runner-fixture-acp-agent.mjs",
);

export async function quiet<T>(work: () => Promise<T>): Promise<T> {
  const { error } = console;
  console.error = () => undefined;
  try {
    return await work();
  } finally {
    console.error = error;
  }
}

/** Real spawn + ACP client; each stdout line is copied before the SDK parses it. */
export function createAcpLocalHost(
  extraArgs: string[] = [],
  fixturePath = defaultFixture,
): AcpHost {
  const lines: { seq: number; at: string; line: string }[] = [];
  const replies = new Map<string, { rawText: string; stopReason: string }>();
  let n = 0;
  let proc!: AgentProcess;
  let submit!: (
    p: string,
    i: number,
  ) => Promise<{ rawText: string; stopReason: string }>;

  return {
    async start(r: { cwd: string }) {
      const { spawnAgentProcess } =
        await import("../../../src/runtime/spawn-agent.js");
      const { runAcpSession } = await import("../../../src/runtime/runner.js");
      const { PassThrough } = await import("node:stream");

      proc = spawnAgentProcess({
        command: process.execPath,
        args: [fixturePath, ...extraArgs],
        cwd: r.cwd,
      });
      await proc.ready;
      const copy = new PassThrough();
      let rest = "";
      proc.stdout.on("data", (b: Buffer) => {
        rest += b.toString();
        const parts = rest.split("\n");
        rest = parts.pop() ?? "";
        for (const line of parts) {
          if (!line.trim()) continue;
          lines.push({
            seq: lines.length + 1,
            at: new Date().toISOString(),
            line,
          });
        }
        copy.write(b);
      });
      proc.stdout.on("end", () => copy.end());
      await new Promise<void>((resolve, reject) => {
        runAcpSession(
          { ...proc, stdout: copy },
          {
            cwd: r.cwd,
            clientInfo: { name: "t", version: "0" },
            trace: false,
          },
          (s) => {
            submit = async (p: string, turnIndex: number) => {
              const t = await s(p, turnIndex);
              return {
                rawText: t.rawText,
                stopReason: t.stopReason ?? "end_turn",
              };
            };
            resolve();
            return new Promise<never>(() => {});
          },
        ).catch(reject);
      });
      return { pid: "1" };
    },
    async prompt(text: string) {
      const promptId = String(++n);
      void submit(text, 0).then((t) => replies.set(promptId, t));
      return { promptId };
    },
    async *lines(id: string, after: number, signal: AbortSignal) {
      while (!replies.has(id) && !signal.aborted) {
        await new Promise((r) => setTimeout(r, 5));
      }
      if (signal.aborted) return;
      await new Promise((r) => setTimeout(r, 60));
      yield* lines.slice(after);
      proc.killImmediately();
      await proc.dispose();
    },
    async status(id: string) {
      const t = replies.get(id);
      return t
        ? {
            state: "succeeded" as const,
            vendorState: t.stopReason,
            text: t.rawText,
          }
        : { state: "running" as const, vendorState: "" };
    },
    async answer() {},
    async stop() {
      proc.killImmediately();
    },
  };
}
