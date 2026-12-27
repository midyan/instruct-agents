import type { ResolvedVendorProcess } from "../vendors/types.js";

/** How much of the host environment is merged into an adapter subprocess. */
export type InheritEnvOption = boolean | readonly string[];

export const BUILTIN_VENDOR_CREDENTIAL_KEYS: Record<string, readonly string[]> =
  {
    openai: ["OPENAI_API_KEY"],
    anthropic: ["ANTHROPIC_API_KEY"],
    cursor: ["CURSOR_API_KEY"],
    jev: ["JEV_API_KEY", "TYPESAFE_API_KEY", "OPENROUTER_API_KEY"],
  };

const HOST_INFRA_KEYS = [
  "PATH",
  "HOME",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TZ",
  "USER",
  "TMPDIR",
  "TEMP",
  "TMP",
] as const;

function competitorCredentialKeys(vendorId: string): readonly string[] {
  return Object.entries(BUILTIN_VENDOR_CREDENTIAL_KEYS)
    .filter(([id]) => id !== vendorId)
    .flatMap(([, keys]) => keys);
}

function pickHostEnv(
  inheritEnv: InheritEnvOption | undefined,
  vendorId: string,
): NodeJS.ProcessEnv {
  if (inheritEnv === false) {
    return {};
  }
  if (inheritEnv === true) {
    return { ...process.env };
  }
  if (Array.isArray(inheritEnv)) {
    const picked: NodeJS.ProcessEnv = {};
    for (const name of inheritEnv) {
      const value = process.env[name];
      if (value !== undefined) {
        picked[name] = value;
      }
    }
    return picked;
  }

  const ownKeys = BUILTIN_VENDOR_CREDENTIAL_KEYS[vendorId] ?? [];
  const allowed = new Set<string>([...HOST_INFRA_KEYS, ...ownKeys]);
  const picked: NodeJS.ProcessEnv = {};
  for (const name of allowed) {
    const value = process.env[name];
    if (value !== undefined) {
      picked[name] = value;
    }
  }
  for (const name of competitorCredentialKeys(vendorId)) {
    delete picked[name];
  }
  return picked;
}

export type MergeAgentSpawnEnvInput = {
  vendorId: string;
  vendorProcess: Pick<ResolvedVendorProcess, "env" | "envIsComplete">;
  callEnv?: Record<string, string>;
  inheritEnv?: InheritEnvOption;
};

/** Merges host, vendor, and per-call env for adapter spawn. */
export function mergeAgentSpawnEnv(
  input: MergeAgentSpawnEnvInput,
): NodeJS.ProcessEnv | undefined {
  const { vendorProcess, callEnv, inheritEnv, vendorId } = input;
  if (
    vendorProcess.env === undefined &&
    callEnv === undefined &&
    inheritEnv === false
  ) {
    return undefined;
  }

  if (vendorProcess.envIsComplete === true) {
    return {
      ...vendorProcess.env,
      ...callEnv,
    };
  }

  const hostEnv = pickHostEnv(inheritEnv, vendorId);
  return {
    ...hostEnv,
    ...vendorProcess.env,
    ...callEnv,
  };
}
