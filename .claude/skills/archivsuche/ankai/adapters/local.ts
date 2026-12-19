import { SourceUnavailable } from "../lib/unavailable.ts";
import type { AdapterResult, ArchiveAdapter, Ctx, PersonQuery } from "../types.ts";

/** A source held on this machine (`lib/store.ts`) rather than queried live. */
export function createLocalAdapter(source: string, label: string, emptyHint: string): ArchiveAdapter {
  return {
    id: source,
    label,
    role: "records",

    async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
      const terms = (q.name ?? "").trim();
      if (!terms) return { records: [] };
      // No hit in an empty copy is not "no hit in the archive". The Gedenkbuch was empty
      // on 2026-12-18 because no CSV had ever been loaded, and looked like "0 results".
      if (ctx.env.store.count(source) === 0) throw new SourceUnavailable("empty", emptyHint);

      const offset = q.cursor ? Number(q.cursor) : 0;
      const { records, total } = ctx.env.store.search(source, terms, q.limit, offset);
      const next = offset + records.length;
      return { records, total, cursor: next < total ? String(next) : undefined };
    },
  };
}
