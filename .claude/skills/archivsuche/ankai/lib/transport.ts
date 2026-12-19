import { SourceUnavailable } from "./unavailable.ts";
import type { Ctx } from "../types.ts";

/**
 * A browser-like client for the archives whose search is a stateful web flow (Arcinsys,
 * Yad Vashem, Arolsen): it keeps cookies across calls and across redirects, which Node's
 * own redirect handling drops, and it gets past a block in three steps.
 *
 * 1. Direct. From this machine, which is not a datacenter, all three answered directly on
 *    2026-12-19; the fetch-proxy existed only because the Worker's IPs were blocked.
 * 2. FlareSolverr (`FLARESOLVERR_URL`, the container in this skill's folder). It solves a
 *    challenge on the site's start page and hands back the clearance cookies and its user
 *    agent, with which the direct request is repeated. It cannot send the JSON bodies these
 *    APIs take, so it only ever opens the door.
 * 3. The fetch-proxy, plain mode: it forwards method, body and cookies from another IP.
 *    Its `render=1` mode answered 504 after 90 s even for example.org on 2026-12-19, so
 *    nothing here relies on it.
 *
 * `route` records which step got through, so the output can say so.
 */
export type Route = "direkt" | "FlareSolverr" | "fetch-proxy";

const BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export interface WebResponse {
  status: number;
  url: string;
  text: string;
  /** The body as sent, for exports in another charset than UTF-8 (the Gedenkbuch CSV). */
  bytes: Uint8Array;
  headers: Headers;
}

export interface WebInit {
  method?: string;
  body?: string;
  headers?: Record<string, string>;
}

/** A challenge or a refusal, as opposed to an archive that is simply down. */
export function looksBlocked(res: { status: number; text: string; headers: Headers }): boolean {
  if (res.status === 403 || res.status === 429) return true;
  // Only a page can be a challenge; a JSON answer that happens to contain a word is not.
  if (!/html/i.test(res.headers.get("content-type") ?? "")) return false;
  const challenge = /cf-chl|challenge-platform|Just a moment\.\.\.|cf_chl_opt|captcha|Access denied/i;
  return (res.status === 503 || res.text.length < 20_000) && challenge.test(res.text.slice(0, 20_000));
}

export class WebSession {
  route: Route = "direkt";
  private readonly jar = new Map<string, string>();
  private userAgent = BROWSER_UA;
  private readonly ctx: Ctx;
  private readonly label: string;
  private cleared = false;
  private readonly proxyUsable: boolean;

  /**
   * `proxyUsable: false` for a flow that needs the session cookies of one answer on the
   * next. The proxy follows redirects itself and does not hand back Set-Cookie, so on
   * 2026-12-19 Arcinsys lost its executionId through it and Arolsen its session, which
   * came back as an empty list: "no hits" that were really a lost session.
   */
  constructor(ctx: Ctx, label: string, options: { proxyUsable?: boolean } = {}) {
    this.ctx = ctx;
    this.label = label;
    this.proxyUsable = options.proxyUsable ?? true;
  }

  async fetch(url: string, init: WebInit = {}): Promise<WebResponse> {
    // To debug one step on its own, `forceRoute` skips the ones before it.
    const forced = this.ctx.env.forceRoute;
    if (forced === "fetch-proxy") {
      const proxied = await this.viaProxy(url, init);
      if (typeof proxied === "string") throw new SourceUnavailable("unreachable", `${this.label}: fetch-proxy ${proxied}`);
      this.route = "fetch-proxy";
      return proxied;
    }
    if (forced === "FlareSolverr" && !this.cleared) {
      this.cleared = true;
      const note = await this.clearWithFlareSolverr(new URL(url).origin);
      if (note) throw new SourceUnavailable("unreachable", `${this.label}: FlareSolverr ${note}`);
      this.route = "FlareSolverr";
    }

    const direct = await this.send(url, init);
    if (!looksBlocked(direct)) return direct;
    const tried = [`direkt: HTTP ${direct.status}`];

    if (!this.cleared) {
      this.cleared = true;
      const note = await this.clearWithFlareSolverr(new URL(url).origin);
      if (note) tried.push(`FlareSolverr: ${note}`);
      else {
        const again = await this.send(url, init);
        if (!looksBlocked(again)) {
          this.route = "FlareSolverr";
          return again;
        }
        tried.push(`FlareSolverr: still HTTP ${again.status}`);
      }
    }

    const proxied = await this.viaProxy(url, init);
    if (typeof proxied === "string") tried.push(`fetch-proxy: ${proxied}`);
    else if (!looksBlocked(proxied)) {
      this.route = "fetch-proxy";
      return proxied;
    } else tried.push(`fetch-proxy: HTTP ${proxied.status}`);

    throw new SourceUnavailable("unreachable", `${this.label} blocks the request (${tried.join("; ")})`);
  }

  private cookieHeader(): string {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  private keep(headers: Headers): void {
    for (const line of headers.getSetCookie()) {
      const pair = line.split(";")[0]!;
      const eq = pair.indexOf("=");
      if (eq > 0) this.jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  private async send(url: string, init: WebInit): Promise<WebResponse> {
    let target = url;
    let method = init.method ?? "GET";
    let body = init.body;
    for (let hop = 0; hop < 6; hop++) {
      const res = await fetch(target, {
        method,
        body,
        redirect: "manual",
        signal: this.ctx.signal,
        headers: { "user-agent": this.userAgent, cookie: this.cookieHeader(), ...init.headers },
      });
      this.keep(res.headers);
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        const next = new URL(location, target);
        // The Gedenkbuch redirects its HTTPS form posts to plain http, which answers 404.
        if (next.protocol === "http:" && new URL(target).protocol === "https:" && next.host === new URL(target).host) {
          next.protocol = "https:";
        }
        target = next.toString();
        // A redirect after a POST is followed with a GET, as browsers do.
        method = "GET";
        body = undefined;
        continue;
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      return { status: res.status, url: target, text: new TextDecoder().decode(bytes), bytes, headers: res.headers };
    }
    throw new SourceUnavailable("unreachable", `${this.label}: too many redirects`);
  }

  /** Returns why it did not help, or nothing when the cookies are in the jar. */
  private async clearWithFlareSolverr(origin: string): Promise<string | undefined> {
    const endpoint = this.ctx.env.FLARESOLVERR_URL;
    if (!endpoint) return "not configured";
    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd: "request.get", url: `${origin}/`, maxTimeout: 45_000 }),
        signal: this.ctx.signal,
      });
    } catch {
      return `not reachable at ${endpoint} (docker compose up -d in .claude/skills/archivsuche)`;
    }
    const answer = (await res.json().catch(() => null)) as {
      status?: string;
      message?: string;
      solution?: { status?: number; userAgent?: string; cookies?: { name: string; value: string }[] };
    } | null;
    if (answer?.status !== "ok" || !answer.solution) return answer?.message ?? `HTTP ${res.status}`;
    for (const c of answer.solution.cookies ?? []) this.jar.set(c.name, c.value);
    if (answer.solution.userAgent) this.userAgent = answer.solution.userAgent;
    return undefined;
  }

  private async viaProxy(url: string, init: WebInit): Promise<WebResponse | string> {
    const proxy = this.ctx.env.fetchProxy;
    if (!this.proxyUsable) return "not usable for this source (it loses the session cookies)";
    if (!proxy) return "not configured";
    const token = await proxy.token();
    if (!token) return "no token (FETCH_PROXY_TOKEN unset and `gh variable get` failed)";
    const endpoint = new URL(proxy.url);
    endpoint.searchParams.set("url", url);
    try {
      const res = await fetch(endpoint, {
        method: init.method ?? "GET",
        body: init.body,
        signal: this.ctx.signal,
        headers: { ...init.headers, cookie: this.cookieHeader(), authorization: `Bearer ${token}` },
      });
      this.keep(res.headers);
      const bytes = new Uint8Array(await res.arrayBuffer());
      return { status: res.status, url, text: new TextDecoder().decode(bytes), bytes, headers: res.headers };
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }
}
