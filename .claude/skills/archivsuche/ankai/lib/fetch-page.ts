import { setTimeout as sleep } from "node:timers/promises";
import { looksBlocked } from "./transport.ts";
import { SourceUnavailable } from "./unavailable.ts";
import type { Ctx } from "../types.ts";

/**
 * GET a page that a bot check may stand in front of: direct first, then through FlareSolverr's
 * own browser. Unlike `WebSession` (which only borrows FlareSolverr's cookies), the whole
 * request runs in its browser here, because the two sites that need this do not accept the
 * cookies from another client: the National Library of Israel answered its search API with
 * "Checking your browser..." even with fresh clearance cookies, and the Israel Museum's Radware
 * check binds its token to the browser. Only plain GETs, so no session flows.
 */
export interface PageResult {
  text: string;
  route: "direkt" | "FlareSolverr";
}

const BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Radware's interstitial ("rbzns") answers with status 247 and a tiny script page. */
export function looksChallenged(status: number, text: string, contentType: string): boolean {
  if (looksBlocked({ status, text, headers: new Headers({ "content-type": contentType }) })) return true;
  if (status < 200 || status >= 300 || status === 247) return true;
  return /html/i.test(contentType) && text.length < 20_000 && (/window\.rbzns|Checking your browser/i.test(text) || isAnubis(text) || isBrowserCheck(text));
}

/** The Visual Library's own check (UB Frankfurt) answers 200 with this page. */
export function isBrowserCheck(text: string): boolean {
  return /<title>Verifying your browser/i.test(text);
}

/**
 * Anubis, a proof-of-work wall (Proveana, Lost Art, Jüdisches Museum Berlin), answers 200 with this
 * page. Known by its script data, not its words: they come in the browser's language.
 */
export function isAnubis(text: string): boolean {
  return /id="anubis_(?:challenge|version)"|Making sure you(?:&#39;|')re not a bot/i.test(text);
}

interface Answer {
  status?: string;
  message?: string;
  solution?: { status?: number; response?: string };
}

const ANUBIS_WAITS_MS = [4_000, 6_000, 8_000];

/**
 * FlareSolverr does not know Anubis and hands back its page while the browser is still computing.
 * In a session the page stays open and finishes; the next request then has the cookie.
 */
async function sitOutAnubis(
  url: string,
  endpoint: string,
  ask: (command: Record<string, unknown>) => Promise<Answer | null>,
  signal: AbortSignal,
): Promise<Answer | null> {
  const session = `ankai-${crypto.randomUUID()}`;
  await ask({ cmd: "sessions.create", session });
  try {
    let answer = await ask({ cmd: "request.get", session, url, maxTimeout: 50_000 });
    for (const wait of ANUBIS_WAITS_MS) {
      if (!isAnubis(answer?.solution?.response ?? "")) break;
      await sleep(wait, undefined, { signal });
      answer = await ask({ cmd: "request.get", session, url, maxTimeout: 50_000 });
    }
    return answer;
  } finally {
    // Not through `ask`: the browser must close after a timeout too.
    await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: "sessions.destroy", session }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
  }
}

export async function fetchPage(url: string, ctx: Ctx, label: string): Promise<PageResult> {
  let note: string;
  try {
    const res = await fetch(url, { signal: ctx.signal, headers: { "user-agent": BROWSER_UA } });
    const text = await res.text();
    if (!looksChallenged(res.status, text, res.headers.get("content-type") ?? "")) return { text, route: "direkt" };
    note = `direkt: HTTP ${res.status}`;
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    note = `direkt: ${error instanceof Error ? error.message : String(error)}`;
  }

  const endpoint = ctx.env.FLARESOLVERR_URL;
  if (!endpoint) throw new SourceUnavailable("unreachable", `${label} blocks the request (${note}; FlareSolverr not configured)`);
  const ask = async (command: Record<string, unknown>): Promise<Answer | null> => {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(command),
        signal: ctx.signal,
      });
      return (await res.json().catch(() => null)) as Answer | null;
    } catch (error) {
      if (ctx.signal.aborted) throw error;
      throw new SourceUnavailable(
        "unreachable",
        `${label} blocks the request (${note}; FlareSolverr not reachable at ${endpoint}: docker compose up -d in .claude/skills/archivsuche)`,
      );
    }
  };

  let answer = await ask({ cmd: "request.get", url, maxTimeout: 50_000 });
  if (isAnubis(answer?.solution?.response ?? "")) answer = await sitOutAnubis(url, endpoint, ask, ctx.signal);
  const status = answer?.solution?.status ?? 0;
  const text = answer?.solution?.response ?? "";
  // A wall FlareSolverr's browser did not get past is a refusal, not an empty page.
  if (answer?.status !== "ok" || status < 200 || status >= 300 || isAnubis(text) || isBrowserCheck(text)) {
    const why = isAnubis(text) ? "the proof-of-work page did not give way" : answer?.message || `HTTP ${status}`;
    throw new SourceUnavailable("unreachable", `${label} blocks the request (${note}; FlareSolverr: ${why})`);
  }
  return { text, route: "FlareSolverr" };
}

/** A browser shows a JSON answer inside `<pre>`; FlareSolverr returns that page. */
export function jsonFromPage<T>(text: string): T {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return JSON.parse(trimmed) as T;
  const pre = /<pre[^>]*>([\s\S]*?)<\/pre>/i.exec(text);
  if (!pre) throw new Error("expected JSON, got a page without it");
  const raw = pre[1]!
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
  return JSON.parse(raw) as T;
}
