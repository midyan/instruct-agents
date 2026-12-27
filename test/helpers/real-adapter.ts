import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";

import {
  Claude,
  Codex,
  defineStructuredAgent,
  type AgentEvent,
  type PermissionPolicy,
} from "../../src/index.js";
import { startMockModel, type MockToolCall } from "./mock-model.js";

/** A throwaway repository and home directory. */
export type Sandbox = {
  root: string;
  repo: string;
  home: string;
  /** Command that records that it ran, for use in config files. */
  mark: (name: string) => string;
  marks: () => string[];
  write: (base: "repo" | "home", path: string, content: string) => void;
  remove: () => void;
};

export function createSandbox(): Sandbox {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "instruct-agents-")));
  const repo = join(root, "repo");
  const home = join(root, "home");
  const marksDir = join(root, "marks");
  for (const dir of [repo, join(home, ".codex"), marksDir]) {
    mkdirSync(dir, { recursive: true });
  }
  execFileSync("git", ["init", "-q", repo]);

  return {
    root,
    repo,
    home,
    mark: (name) => `touch ${join(marksDir, name)}`,
    marks: () => readdirSync(marksDir).sort(),
    write: (base, path, content) => {
      const file = join(base === "repo" ? repo : home, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    },
    remove: () => rmSync(root, { recursive: true, force: true, maxRetries: 5 }),
  };
}

export type RealRunOptions = {
  cwd?: string;
  trustProjectConfig?: boolean;
  permissionPolicy?: PermissionPolicy;
  toolCalls?: MockToolCall[];
  /** Extra keys for the caller's `CODEX_CONFIG`. */
  codexConfig?: Record<string, unknown>;
  env?: Record<string, string>;
};

export type RealRunResult = {
  error?: unknown;
  events: AgentEvent[];
  outcomes: string[];
  /** Everything sent to the model, as one string. */
  modelInput: string;
  ranInRepo: (file: string) => boolean;
};

/** Runs the installed adapter and vendor CLI against a mock model. */
export async function runRealAdapter(
  vendor: "codex" | "claude",
  sandbox: Sandbox,
  options: RealRunOptions = {},
): Promise<RealRunResult> {
  const model = await startMockModel(
    options.toolCalls ?? [],
    JSON.stringify({ ok: true }),
  );
  const cwd = options.cwd ?? sandbox.repo;
  const agent = defineStructuredAgent({
    cwd,
    trustProjectConfig: options.trustProjectConfig,
    vendor: vendor === "codex" ? Codex.vendor : Claude.vendor,
    model: vendor === "codex" ? "gpt-5.4" : Claude.model.sonnet,
    prompt: "Run",
    responseSchema: z.object({ ok: z.boolean() }),
  });
  const vendorEnv: Record<string, string> =
    vendor === "codex"
      ? {
          CODEX_HOME: join(sandbox.home, ".codex"),
          INITIAL_AGENT_MODE: "",
          MOCK_MODEL_KEY: "test",
          NO_BROWSER: "1",
          CODEX_CONFIG: JSON.stringify({
            model: "gpt-5.4",
            model_provider: "mock",
            model_providers: {
              mock: {
                name: "mock",
                base_url: `${model.url}/v1`,
                wire_api: "responses",
                env_key: "MOCK_MODEL_KEY",
              },
            },
            ...options.codexConfig,
          }),
        }
      : {
          CLAUDE_CONFIG_DIR: join(sandbox.home, ".claude"),
          ANTHROPIC_API_KEY: "sk-ant-test",
          ANTHROPIC_BASE_URL: model.url,
          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        };

  const events: AgentEvent[] = [];
  let error: unknown;
  try {
    await agent({
      timeoutMs: 45_000,
      trace: false,
      onLog: () => {},
      onStderr: () => {},
      onEvent: (event) => events.push(event),
      permissionPolicy: options.permissionPolicy,
      env: { HOME: sandbox.home, ...vendorEnv, ...options.env },
    });
  } catch (caught) {
    error = caught;
  } finally {
    await model.close();
  }

  return {
    error,
    events,
    outcomes: events.flatMap((event) =>
      event.type === "permission_outcome" ? [event.outcome] : [],
    ),
    modelInput: model.requests.join("\n"),
    ranInRepo: (file) => existsSync(join(cwd, file)),
  };
}
