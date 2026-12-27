export type ResolvedVendorProcess = {
  command: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
  /** When true, `env` is the adapter environment before per-call `env` is merged. */
  envIsComplete?: boolean;
};
