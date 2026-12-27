/**
 * Cursor Cloud limitation mappers (H11-345 truncation, H11-346 shell timeout,
 * H11-347 subagent nested fallback). Placeholder until dedicated mapper PRs land.
 */
import type { Json, Slot } from "./interface.js";

/** When true, extended mappers from limitation PRs replace the placeholders below. */
export const CURSOR_LIMITATION_MAPPERS_INTEGRATED = false;

/** Maps tool argument/result slots using Cursor `truncated` flags (C6). */
export function cursorToolSlot(
  value: Json | undefined,
  truncatedFlag: Json | undefined,
): Slot {
  if (truncatedFlag) {
    return value === undefined
      ? { missing: "omitted_by_provider" }
      : { value, cutFrom: null };
  }
  return value === undefined ? { missing: "not_reported" } : { value };
}
