import { spawn } from "node:child_process";

/**
 * @param {{ command: string; args?: string[]; cwd?: string; env?: NodeJS.ProcessEnv }} options
 * @returns {Promise<{ stdout: string; stderr: string; exitCode: number }>}
 */
export function runCommand({
  command,
  args = [],
  cwd,
  env = process.env,
  allowFailure = false,
}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (exitCode) => {
      if (exitCode === 0 || allowFailure) {
        resolve({ stdout, stderr, exitCode: exitCode ?? 0 });
      } else {
        const err = new Error(
          `${command} ${args.join(" ")} exited ${exitCode}\n${stderr}`,
        );
        err.exitCode = exitCode ?? 1;
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      }
    });
  });
}
