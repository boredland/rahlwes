import { SourceUnavailable } from "../lib/unavailable";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types";

interface RecordRow {
  source: string;
  source_id: string;
  person_name: string | null;
  role: string | null;
  birth_date: string | null;
  birth_place: string | null;
  death_date: string | null;
  death_place: string | null;
  document_type: string | null;
  holding: string | null;
  reference: string | null;
  title: string | null;
  landing_url: string;
  access_note: string | null;
}

/**
 * Adapter over locally ingested records in D1 (FTS5), filtered by `source`. Only the
 * Gedenkbuch uses it now; the 791 `arcinsys` rows still in the table are left from a
 * harvest before Arcinsys was queried live, and nothing reads them.
 * Querying D1 keeps request latency low and leaves the upstreams untouched at request time.
 */
export function createD1Adapter(source: string, label: string): ArchiveAdapter {
  return {
    id: source,
    label,
    role: "records",

    async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
      const terms = (q.name ?? "").trim();
      if (!terms) return { records: [] };

      const offset = q.cursor ? Number(q.cursor) : 0;
      const match = toFtsQuery(terms);

      // Batched so the total and the page cost one D1 round trip, not two in sequence.
      const [countRow, rs] = await ctx.env.ANKAI_DB.batch([
        ctx.env.ANKAI_DB.prepare(
          "SELECT COUNT(*) AS n FROM records_fts JOIN records ON records.rowid = records_fts.rowid " +
            "WHERE records.source = ? AND records_fts MATCH ?",
        ).bind(source, match),
        ctx.env.ANKAI_DB.prepare(
          "SELECT records.* FROM records_fts JOIN records ON records.rowid = records_fts.rowid " +
            "WHERE records.source = ? AND records_fts MATCH ? " +
            "ORDER BY rank LIMIT ? OFFSET ?",
        ).bind(source, match, q.limit, offset),
      ]);

      const records = (rs!.results as RecordRow[]).map((row) => toRecord(row));
      const total = (countRow!.results[0] as { n: number } | undefined)?.n ?? records.length;
      // No hit in an empty copy is not "no hit in the archive". The Gedenkbuch was empty
      // on 2026-12-18 because no CSV had ever been loaded, and looked like "0 results".
      if (total === 0) {
        const held = await ctx.env.ANKAI_DB.prepare("SELECT 1 FROM records WHERE source = ? LIMIT 1").bind(source).first();
        if (!held) throw new SourceUnavailable("empty", `the local copy of ${label} holds no entries (CSV import missing)`);
      }
      const next = offset + records.length;
      return { records, total, cursor: next < total ? String(next) : undefined };
    },
  };
}

/** Turn user terms into a safe FTS5 prefix query: quote each token, OR them, allow prefixes. */
function toFtsQuery(terms: string): string {
  const tokens = terms.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (tokens.length === 0) return '""';
  return tokens.map((t) => `"${t}"*`).join(" ");
}

function toRecord(row: RecordRow): ArchiveRecord {
  return {
    source: row.source,
    sourceId: row.source_id,
    personName: row.person_name ?? undefined,
    role: (row.role as ArchiveRecord["role"]) ?? undefined,
    birth: row.birth_date || row.birth_place ? { date: row.birth_date ?? undefined, place: row.birth_place ?? undefined } : undefined,
    death: row.death_date || row.death_place ? { date: row.death_date ?? undefined, place: row.death_place ?? undefined } : undefined,
    documentType: row.document_type ?? undefined,
    holdingInstitution: row.holding ?? undefined,
    reference: row.reference ?? undefined,
    title: row.title ?? undefined,
    landingUrl: row.landing_url,
    preview: row.access_note ?? undefined,
    accessNote: row.access_note ?? undefined,
  };
}
