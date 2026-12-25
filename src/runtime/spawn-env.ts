/** Merges host, vendor, and per-call env for adapter spawn. */
export function mergeAgentSpawnEnv(
  vendorEnv: NodeJS.ProcessEnv | undefined,
  callEnv: Record<string, string> | undefined,
): NodeJS.ProcessEnv | undefined {
  if (vendorEnv === undefined && callEnv === undefined) {
    return undefined;
  }

  return {
    ...process.env,
    ...vendorEnv,
    ...callEnv,
  };
}
