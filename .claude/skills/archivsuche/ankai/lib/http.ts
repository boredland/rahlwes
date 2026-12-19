/** Identify ourselves politely to the upstreams that have an API. */
export const USER_AGENT = "rahlwes-archivsuche/1.0 (NS-victim research; +https://next.rahlwes.eu)";

/**
 * The query string is where credentials travel for upstreams that take their key as a
 * parameter, and these messages are printed in the skill's output. The host and path are
 * enough to tell which source failed.
 */
function withoutQuery(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return url.split("?")[0]!;
  }
}

export async function fetchJson<T>(url: string, init: RequestInit, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    ...init,
    signal,
    headers: { "user-agent": USER_AGENT, accept: "application/json", ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${withoutQuery(url)} -> HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function fetchText(url: string, signal: AbortSignal, headers?: HeadersInit): Promise<string> {
  const res = await fetch(url, { signal, headers: { "user-agent": USER_AGENT, ...headers } });
  if (!res.ok) throw new Error(`${withoutQuery(url)} -> HTTP ${res.status}`);
  return res.text();
}
