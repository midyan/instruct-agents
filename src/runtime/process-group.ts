import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

let ownProcessGroupId: number | undefined;

function readOwnProcessGroupId(): number | undefined {
  try {
    if (process.platform === "linux") {
      // The command name can contain spaces and parentheses, so read what follows it.
      const stat = readFileSync("/proc/self/stat", "utf8");
      const [, , pgid] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      return Number(pgid);
    }

    return Number(
      execFileSync("ps", ["-o", "pgid=", "-p", String(process.pid)], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 1_000,
      }),
    );
  } catch {
    return undefined;
  }
}

function isPositivePid(pid: number): boolean {
  return Number.isSafeInteger(pid) && pid > 0;
}

/**
 * `kill` treats 0 as the caller's own group and -1 as every process, so a bad
 * id must never reach it.
 */
function isSafeToKill(pgid: number): boolean {
  if (!isPositivePid(pgid) || pgid === 1 || pgid === process.pid) {
    return false;
  }

  ownProcessGroupId ??= readOwnProcessGroupId();
  return pgid !== ownProcessGroupId;
}

function killNegativeProcessGroup(
  pgid: number,
  signal: NodeJS.Signals,
): boolean {
  try {
    process.kill(-pgid, signal);
    return true;
  } catch {
    return false;
  }
}

function killDirectProcess(pgid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(pgid, signal);
  } catch {
    // Process already exited.
  }
}

export function killProcessGroup(pgid: number, signal: NodeJS.Signals): void {
  if (!isSafeToKill(pgid)) {
    return;
  }

  if (killNegativeProcessGroup(pgid, signal)) {
    return;
  }

  killDirectProcess(pgid, signal);
}

export function isProcessAlive(pid: number): boolean {
  if (!isPositivePid(pid)) {
    return false;
  }

  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
