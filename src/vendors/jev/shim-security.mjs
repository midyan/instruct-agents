/** Default TypeSafe System One API origin (https only). */
export const DEFAULT_JEV_BASE_URL = "https://api.typesafe.ai";

export const JEV_ALLOW_OPENROUTER_ENV = "JEV_ALLOW_OPENROUTER";

/** Max bytes of upstream error body embedded in thrown errors (SSRF / log safety). */
export const UPSTREAM_HTTP_ERROR_BODY_MAX = 256;

/**
 * Resolves `JEV_BASE_URL` to a normalized origin. Only `https:` URLs are allowed.
 *
 * @param {string | undefined} rawBaseUrl
 * @param {string} [defaultBaseUrl]
 * @returns {string}
 */
export function resolveJevBaseUrl(
  rawBaseUrl,
  defaultBaseUrl = DEFAULT_JEV_BASE_URL,
) {
  const trimmed = typeof rawBaseUrl === "string" ? rawBaseUrl.trim() : "";
  const candidate = trimmed === "" ? defaultBaseUrl : trimmed;

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(
      `JEV_BASE_URL must be a valid https URL (got ${candidate})`,
    );
  }

  if (parsed.protocol !== "https:") {
    throw new Error(
      `JEV_BASE_URL must use https (got ${parsed.protocol}//${parsed.host})`,
    );
  }

  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error("JEV_BASE_URL must not include credentials");
  }

  if (parsed.hostname === "") {
    throw new Error("JEV_BASE_URL must include a host");
  }

  return candidate.replace(/\/$/, "");
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @returns {string}
 */
export function readJevApiKey(env) {
  const fromJev = env.JEV_API_KEY?.trim();
  if (fromJev) {
    return fromJev;
  }

  const fromTypesafe = env.TYPESAFE_API_KEY?.trim();
  if (fromTypesafe) {
    return fromTypesafe;
  }

  if (env[JEV_ALLOW_OPENROUTER_ENV] === "1") {
    const fromOpenRouter = env.OPENROUTER_API_KEY?.trim();
    if (fromOpenRouter) {
      return fromOpenRouter;
    }
  }

  return "";
}

/**
 * @param {string} body
 * @param {number} [maxLen]
 * @returns {string}
 */
export function truncateHttpErrorBody(
  body,
  maxLen = UPSTREAM_HTTP_ERROR_BODY_MAX,
) {
  if (body.length <= maxLen) {
    return body;
  }
  return `${body.slice(0, maxLen)}…[truncated]`;
}

/**
 * @param {number} status
 * @param {string} bodyText
 * @returns {string}
 */
export function formatTypeSafeHttpError(status, bodyText) {
  const snippet = truncateHttpErrorBody(bodyText);
  return `TypeSafe System One request failed (${status}): ${snippet}`;
}
