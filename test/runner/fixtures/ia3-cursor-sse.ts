import type { Sse } from "../../../src/runner/adapters.js";
import type { Json } from "../../../src/runner/interface.js";

/** IA-3 live shapes (sizes/main), trimmed for contract tests. */

export const ptOut3Omitted: Sse[] = [
  {
    id: "1-0",
    event: "tool_call",
    data: {
      callId: "c-out3",
      name: "run_terminal_cmd",
      status: "running",
      args: { command: "emit PT-out3 32768" },
    },
  },
  {
    id: "1-1",
    event: "tool_call",
    data: {
      callId: "c-out3",
      name: "run_terminal_cmd",
      status: "completed",
      truncated: { result: true },
    },
  },
];

export const ptMoutCutUnflagged = (
  result: Json = {
    success: {
      content: [
        {
          text: {
            outputLocation: {
              filePath: "/tmp/agent-tools/out.txt",
              sizeBytes: "67617",
            },
          },
        },
      ],
    },
  },
): Sse[] => [
  {
    id: "2-0",
    event: "tool_call",
    data: {
      callId: "c-mout",
      name: "mcp",
      status: "running",
      args: { toolName: "make_payload", args: { token: "PT-mout1" } },
    },
  },
  {
    id: "2-1",
    event: "tool_call",
    data: { callId: "c-mout", name: "mcp", status: "completed", result },
  },
];

export const ptHangShellTimeout: Sse[] = [
  {
    id: "3-0",
    event: "tool_call",
    data: {
      callId: "c-hang",
      name: "run_terminal_cmd",
      status: "completed",
      result: {
        success: {
          command: "python3 scripts/probe.py hang PT-hang 60",
          stdout: "HANG PT-hang started\n",
          backgroundReason: "SHELL_BACKGROUND_REASON_TIMEOUT",
        },
        isBackground: false,
      },
    },
  },
];

export const taskNestedSubagent = (subId = "bc-sub"): Sse[] => [
  {
    id: "4-0",
    event: "tool_call",
    data: {
      callId: "c-task",
      name: "task",
      status: "completed",
      result: { success: { agentId: subId } },
    },
  },
  {
    id: "4-1",
    event: "interaction_update",
    data: {
      type: "tool-call-delta",
      callId: "c-task",
      taskUpdate: {
        type: "tool-call-started",
        callId: "c-suba",
        toolCall: {
          type: "shell",
          args: { command: "python3 scripts/probe.py tick PT-suba 3" },
        },
      },
    },
  },
  {
    id: "4-2",
    event: "interaction_update",
    data: {
      type: "tool-call-delta",
      callId: "c-task",
      taskUpdate: {
        type: "tool-call-completed",
        callId: "c-suba",
        toolCall: {
          type: "shell",
          args: { command: "python3 scripts/probe.py tick PT-suba 3" },
          result: {
            status: "success",
            value: { exitCode: 0, stdout: "TICK PT-suba\n" },
          },
        },
      },
    },
  },
];
