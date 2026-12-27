import { problem } from "./core.js";
import type { AgentRunner, Json, LaunchReply } from "./interface.js";

type Obj = { [key: string]: Json };
const obj = (v: unknown): Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {};
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export type Sse = { id?: string; event: string; data: Obj };
export type Net = {
  request(
    method: string,
    url: string,
    o: { headers: Record<string, string>; body?: Json },
  ): Promise<{ status: number; body: Obj }>;
  sse(
    url: string,
    o: { headers: Record<string, string>; signal: AbortSignal },
  ): Promise<{
    status: number;
    headers: Record<string, string>;
    events: AsyncIterable<Sse>;
  }>;
};

export const realNet: Net = {
  async request(method, url, { headers, body }) {
    const r = await fetch(url, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      redirect: "error",
      signal: AbortSignal.timeout(60_000),
    });
    const text = await r.text();
    let parsed: unknown = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      if (r.ok) throw new Error(`${url}: the answer is not JSON`);
    }
    return { status: r.status, body: obj(parsed) };
  },
  async sse(url, { headers, signal }) {
    const r = await fetch(url, {
      headers: { accept: "text/event-stream", ...headers },
      redirect: "error",
      signal,
    });
    return {
      status: r.status,
      headers: Object.fromEntries(r.headers),
      events: parseSse(r.body),
    };
  },
};

export async function* parseSse(
  body: ReadableStream<Uint8Array> | null,
): AsyncIterable<Sse> {
  if (!body) return;
  let buffer = "";
  const decoder = new TextDecoder();
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true }).replaceAll("\r", "");
    for (
      let at;
      (at = buffer.indexOf("\n\n")) >= 0;
      buffer = buffer.slice(at + 2)
    ) {
      const field: Record<string, string> = {};
      for (const line of buffer.slice(0, at).split("\n")) {
        const [, k, v] = line.match(/^(\w+): ?(.*)$/) ?? [];
        if (k)
          field[k] =
            k === "data" && field.data !== undefined
              ? `${field.data}\n${v}`
              : v!;
      }
      if (field.data !== undefined)
        yield {
          id: field.id,
          event: field.event ?? "message",
          data: obj(JSON.parse(field.data)),
        };
    }
  }
}

export async function httpGet(
  net: Net,
  url: string,
  headers: Record<string, string>,
): Promise<Obj> {
  const r = await net.request("GET", url, { headers });
  if (r.status !== 200) throw new Error(`GET ${url} answered ${r.status}`);
  return r.body;
}

/** A refusal means nothing started. A timeout or a 5xx means we do not know. */
export function launchRefusal(status: number, body: Obj): LaunchReply {
  const message =
    str(obj(body.error).message) || str(body.message) || `HTTP ${status}`;
  if (status >= 500 || status === 408)
    return { status: "unknown", why: message };
  const code =
    status === 401 || status === 403
      ? "auth"
      : status === 429
        ? "rate_limit"
        : /concurren|limit/i.test(message)
          ? "capacity"
          : "invalid_request";
  return {
    status: "rejected",
    error: problem(code, message, code === "rate_limit" || code === "capacity"),
  };
}

export async function requestCancel(
  net: Net,
  url: string,
  headers: Record<string, string>,
  body?: Json,
): ReturnType<NonNullable<AgentRunner["cancel"]>> {
  try {
    const r = await net.request("POST", url, { headers, body });
    return r.status < 300
      ? { state: "requested" }
      : r.status === 409
        ? { state: "already_ended", why: str(r.body.message) }
        : { state: "failed", why: `HTTP ${r.status}` };
  } catch (e) {
    return { state: "failed", why: String(e) };
  }
}
