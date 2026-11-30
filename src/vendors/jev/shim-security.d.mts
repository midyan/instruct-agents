export declare const DEFAULT_JEV_BASE_URL: "https://api.typesafe.ai";
export declare const JEV_ALLOW_OPENROUTER_ENV: "JEV_ALLOW_OPENROUTER";
export declare const UPSTREAM_HTTP_ERROR_BODY_MAX: number;

export function resolveJevBaseUrl(
  rawBaseUrl: string | undefined,
  defaultBaseUrl?: string,
): string;

export function readJevApiKey(env: NodeJS.ProcessEnv): string;

export function truncateHttpErrorBody(body: string, maxLen?: number): string;

export function formatTypeSafeHttpError(
  status: number,
  bodyText: string,
): string;
