import type { Json } from "./interface.js";

type Obj = { [key: string]: Json };
const obj = (v: unknown): Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {};

/** Cursor says "completed" for failures too, in the cloud and locally. The result body says more. */
export function outcomeFromBody(body: Json | undefined): {
  status: "completed" | "failed" | "unknown";
  exitCode?: number;
} {
  const b = obj(body),
    ok = "success" in b ? obj(b.success) : undefined;
  if (ok?.backgroundReason === "SHELL_BACKGROUND_REASON_TIMEOUT")
    return { status: "failed" };
  const failed = [
    "failure",
    "error",
    "timeout",
    "permissionDenied",
    "rejected",
  ].find((k) => k in b && b[k] !== null && b[k] !== false);
  const exit =
    ok?.exitCode ??
    (failed ? obj(b[failed]).exitCode : undefined) ??
    b.exitCode;
  const status =
    failed || ok?.isError === true || b.isError === true
      ? "failed"
      : ok || "exitCode" in b
        ? "completed"
        : "unknown";
  return { status, ...(typeof exit === "number" && { exitCode: exit }) };
}
