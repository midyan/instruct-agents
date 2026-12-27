import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolvePackageBin } from "../../src/vendors/resolve-package-bin.js";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "../..");
const launcherPath = join(rootDir, "dist/vendors/claude/claude-launcher.mjs");
const adapterPath = resolvePackageBin(
  "@agentclientprotocol/claude-agent-acp",
  "claude-agent-acp",
);

const INITIALIZE_REQUEST = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: 1, clientCapabilities: {} },
};

const CAN_REQUEST_PROBE = `
import { writeSync } from "node:fs";
import { pathToFileURL } from "node:url";

const [, launcher, adapter] = process.argv;
await import(pathToFileURL(launcher).href);
const { SessionTitles } = await import(
  new URL("./session-titles.js", pathToFileURL(adapter)).href
);
writeSync(1, String(SessionTitles.prototype.canRequest()) + "\\n");
`;

describe("built claude-launcher", () => {
  let homeDir: string;

  beforeAll(() => {
    execFileSync("npm", ["run", "build"], { cwd: rootDir, stdio: "pipe" });
    homeDir = mkdtempSync(join(tmpdir(), "claude-launcher-"));
  }, 60_000);

  afterAll(() => {
    rmSync(homeDir, { recursive: true, force: true });
  });

  /** Runs node without credentials and resolves with its first stdout line. */
  function readFirstLine(args: string[], input?: string): Promise<string> {
    const child = spawn(process.execPath, args, {
      env: { PATH: process.env.PATH, HOME: homeDir, USERPROFILE: homeDir },
      stdio: "pipe",
    });

    return new Promise<string>((resolve, reject) => {
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => {
        reject(new Error(`launcher did not respond: ${stderr}`));
      }, 20_000);

      child.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString();
        const newline = stdout.indexOf("\n");
        if (newline !== -1) {
          clearTimeout(timer);
          resolve(stdout.slice(0, newline));
        }
      });
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      child.stdin.on("error", () => {});
      child.on("error", reject);
      child.on("close", (code) => {
        clearTimeout(timer);
        reject(new Error(`launcher exited with code ${code}: ${stderr}`));
      });

      if (input !== undefined) {
        child.stdin.write(input);
      }
    }).finally(() => {
      child.kill("SIGKILL");
    });
  }

  it("answers initialize without credentials", async () => {
    const line = await readFirstLine(
      [launcherPath, adapterPath],
      `${JSON.stringify(INITIALIZE_REQUEST)}\n`,
    );

    expect(JSON.parse(line)).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: { protocolVersion: 1 },
    });
  }, 30_000);

  it("disables session title requests in the adapter", async () => {
    const line = await readFirstLine([
      "--input-type=module",
      "-e",
      CAN_REQUEST_PROBE,
      launcherPath,
      adapterPath,
    ]);

    expect(line).toBe("false");
  }, 30_000);
});
