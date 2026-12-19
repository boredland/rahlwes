import { linkOutProviders, recordProviders } from "../providers.ts";
import type { Ctx, AnkaiEnv, PersonQuery, SearchResponse } from "../types.ts";
import { fanOut } from "./gateway.ts";
import { expandNameVariants } from "./gnd.ts";

export interface SearchParams {
  name?: string;
  keywords?: string;
  birthYear?: number;
  deathYear?: number;
  limit?: number;
  cursor?: string;
  sources?: string;
  expandNames?: boolean;
  /**
   * Per source. 60 s by default: locally there is no Worker limit, and a source that has
   * to go through FlareSolverr first needs 20 to 40 s for the challenge alone. The Worker
   * used 15 s, which cut off every proxied search.
   */
  timeoutMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 60_000;

/** Optional GND name expansion, source selection, then the concurrent fan-out. */
export async function runSearch(params: SearchParams, env: AnkaiEnv): Promise<SearchResponse> {
  const timeoutMs = params.timeoutMs && params.timeoutMs > 0 ? params.timeoutMs : DEFAULT_TIMEOUT_MS;
  const query: PersonQuery = {
    name: params.name,
    keywords: params.keywords,
    birthYear: year(params.birthYear),
    deathYear: year(params.deathYear),
    limit: boundedLimit(params.limit),
    cursor: params.cursor,
  };

  if (params.expandNames && query.name) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const ctx: Ctx = { env, signal: controller.signal };
    try {
      query.nameVariants = await expandNameVariants(query.name, ctx);
    } catch {
      query.nameVariants = [query.name];
    } finally {
      clearTimeout(timer);
    }
  }

  // Only record sources are filtered by the toggle set; link-outs are always offered,
  // since a researcher narrowing the indexed sources still benefits from external links.
  const selected = params.sources ? new Set(params.sources.split(",").map((s) => s.trim())) : null;
  const active = selected ? recordProviders.filter((a) => selected.has(a.id)) : recordProviders;

  return fanOut(query, env, { adapters: active, linkOutBuilders: linkOutProviders, timeoutMs });
}

/** Clamp to the range the Zod schema used to enforce; anything unusable falls back to 20. */
function boundedLimit(value: number | undefined): number {
  if (!Number.isFinite(value)) return 20;
  return Math.min(100, Math.max(1, Math.trunc(value as number)));
}

/** A year is only useful to adapters as a whole number; anything else is dropped. */
function year(value: number | undefined): number | undefined {
  return Number.isFinite(value) ? Math.trunc(value as number) : undefined;
}
