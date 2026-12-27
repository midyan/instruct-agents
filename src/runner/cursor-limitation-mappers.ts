/**
 * Cursor Cloud limitation mappers (H11-345 truncation, H11-346 shell timeout,
 * H11-347 subagent nested fallback).
 */
import type { EventDraft, Json, Slot } from "./interface.js";
import { TOOL_CHANNELS } from "./core.js";

type Obj = { [key: string]: Json };
const obj = (v: unknown): Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {};
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export const CURSOR_LIMITATION_MAPPERS_INTEGRATED = true;

const LOST_TOOLS = TOOL_CHANNELS;

function cursorResultLooksCut(body: Json): boolean {
  const ok = obj(obj(body).success);
  for (const item of arr(ok.content)) {
    const text = obj(item.text);
    if (text.outputLocation && !str(text.text)) return true;
  }
  return Boolean(ok.outputLocation);
}

/** Maps tool argument/result slots using Cursor `truncated` flags and cut shapes (IA-3). */
export function cursorPayloadSlot(
  value: Json | undefined,
  cut: Obj,
  side: "args" | "result",
): Slot {
  const flag = cut[side];
  if (value === undefined) {
    if (flag) return { missing: "omitted_by_provider" };
    return { missing: "not_reported" };
  }
  if (flag || (side === "result" && cursorResultLooksCut(value)))
    return { value, cutFrom: null };
  return { value };
}

/** @deprecated Use `cursorPayloadSlot` with a `truncated` object. */
export function cursorToolSlot(
  value: Json | undefined,
  truncatedFlag: Json | undefined,
  side: "args" | "result" = "args",
): Slot {
  return cursorPayloadSlot(value, truncatedFlag ? { [side]: true } : {}, side);
}

export type CursorMapState = {
  tasks: Map<string, string>;
  childUnreadable: Set<string>;
  awaitNested: Set<string>;
  nestedToolsSeen: Set<string>;
};

export function newCursorMapState(): CursorMapState {
  return {
    tasks: new Map(),
    childUnreadable: new Set(),
    awaitNested: new Set(),
    nestedToolsSeen: new Set(),
  };
}

export function cursorNestedResultBody(
  result: Json | undefined,
): Json | undefined {
  const r = obj(result);
  const st = str(r.status);
  if (st === "error") return { error: r.value ?? r };
  if (st === "success") return { success: r.value ?? {} };
  return result;
}

export function cursorNestedName(toolCall: Obj): string | undefined {
  const type = str(toolCall.type);
  if (type === "shell") return "run_terminal_cmd";
  if (type === "mcp") return "mcp";
  if (type === "task") return "task";
  return type || undefined;
}

export function cursorNestedGap(
  subId: string,
  taskCallId: string | undefined,
  out: EventDraft[],
) {
  out.push({
    type: "log.gap",
    data: {
      reason: "subagent_nested_only",
      affects: LOST_TOOLS,
      detail: subId,
      ...(taskCallId && { callId: taskCallId }),
    },
  });
}
