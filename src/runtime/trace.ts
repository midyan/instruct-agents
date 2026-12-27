import type { SessionNotification } from "@agentclientprotocol/sdk";

import { writeDiagnostic } from "./write-diagnostic.js";

export const TRACE_LINE_PREFIX = "trace: ";

/** Resolves the writable stream used for live ACP trace output. */
export function resolveTraceStream(
  trace: boolean | NodeJS.WritableStream | undefined,
): NodeJS.WritableStream | null {
  if (trace === false || trace === undefined) {
    return null;
  }

  if (trace === true) {
    return process.stderr;
  }

  return trace;
}

function isCsiFinal(byte: number): boolean {
  return (byte >= 0x40 && byte <= 0x5e) || (byte >= 0x60 && byte <= 0x7e);
}

/** Removes terminal control characters that could alter the host display. */
export function sanitizeTraceText(text: string): string {
  let sanitized = "";
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 0x1b) {
      const next = text.charCodeAt(index + 1);
      if (next === 0x5d) {
        let end = index + 2;
        while (end < text.length && text.charCodeAt(end) !== 0x07) {
          end += 1;
        }
        index = end < text.length ? end : text.length - 1;
        continue;
      }
      if (next === 0x5b) {
        let end = index + 2;
        while (end < text.length && !isCsiFinal(text.charCodeAt(end))) {
          end += 1;
        }
        index = end < text.length ? end : text.length - 1;
        continue;
      }
      continue;
    }
    if (code === 0x07) {
      continue;
    }
    if (
      code < 0x20 &&
      text[index] !== "\n" &&
      text[index] !== "\r" &&
      text[index] !== "\t"
    ) {
      continue;
    }
    sanitized += text[index] ?? "";
  }
  return sanitized;
}

/** Prefixes trace lines so agent text cannot masquerade as JSON lifecycle logs. */
export function formatTracePayload(text: string): string {
  const sanitized = sanitizeTraceText(text);
  if (sanitized.length === 0) {
    return "";
  }

  const lines = sanitized.split("\n");
  let output = "";
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const isTrailingEmpty =
      index === lines.length - 1 && line === "" && lines.length > 1;
    if (isTrailingEmpty) {
      continue;
    }
    output += `${TRACE_LINE_PREFIX}${line}\n`;
  }
  return output;
}

function readStringField(
  value: Record<string, unknown>,
  key: string,
): string | undefined {
  const field = value[key];
  return typeof field === "string" ? field : undefined;
}

function formatToolTrace(update: Record<string, unknown>): string | null {
  const title = readStringField(update, "title");
  if (title === undefined) {
    return null;
  }

  const kind = readStringField(update, "kind");
  const status = readStringField(update, "status");
  const parts = [`[tool] ${title}`];

  if (kind !== undefined) {
    parts.push(`(${kind})`);
  }

  if (status !== undefined) {
    parts.push(`- ${status}`);
  }

  return `${parts.join(" ")}\n`;
}

function readTextContent(update: Record<string, unknown>): string | null {
  const content = update.content;
  if (
    typeof content !== "object" ||
    content === null ||
    (content as { type?: string }).type !== "text" ||
    typeof (content as { text?: unknown }).text !== "string"
  ) {
    return null;
  }

  return (content as { text: string }).text;
}

function formatThoughtTrace(update: Record<string, unknown>): string | null {
  const text = readTextContent(update);
  if (text === null) {
    return null;
  }

  return `[thought] ${text}\n`;
}

function formatTerminalTrace(update: Record<string, unknown>): string | null {
  const delta = readStringField(update, "delta");
  if (delta !== undefined) {
    return delta;
  }

  const output = readStringField(update, "output");
  if (output !== undefined) {
    return `${output}\n`;
  }

  return null;
}

function formatTextChunk(update: Record<string, unknown>): string | null {
  return readTextContent(update);
}

const TRACE_FORMATTERS: Record<
  string,
  (update: Record<string, unknown>) => string | null
> = {
  agent_message_chunk: formatTextChunk,
  agent_message: formatTextChunk,
  agent_thought_chunk: formatThoughtTrace,
  agent_thought: formatThoughtTrace,
  tool_call: formatToolTrace,
  tool_call_update: formatToolTrace,
  tool_call_content_chunk: formatToolTrace,
  terminal_output_chunk: formatTerminalTrace,
  terminal_update: formatTerminalTrace,
};

/** Formats an ACP session update for live trace output. */
export function formatSessionUpdateForTrace(
  notification: SessionNotification,
): string | null {
  const update = notification.update as Record<string, unknown>;
  const sessionUpdate = readStringField(update, "sessionUpdate");
  if (sessionUpdate === undefined) {
    return null;
  }

  const formatter = TRACE_FORMATTERS[sessionUpdate];
  if (formatter === undefined) {
    return null;
  }

  return formatter(update);
}

/** Writes a formatted trace chunk when a trace stream is configured. */
export function writeTraceUpdate(
  traceStream: NodeJS.WritableStream | null,
  notification: SessionNotification,
): void {
  if (traceStream === null) {
    return;
  }

  const formatted = formatSessionUpdateForTrace(notification);
  if (formatted !== null) {
    const payload = formatTracePayload(formatted);
    if (payload.length > 0) {
      writeDiagnostic(traceStream, payload, "Agent trace");
    }
  }
}
