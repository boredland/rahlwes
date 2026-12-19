import { loadHmfIndex, searchHmf } from "../lib/hmf.ts";
import { SourceUnavailable } from "../lib/unavailable.ts";
import type { AdapterResult, ArchiveAdapter, Ctx, PersonQuery } from "../types.ts";

/**
 * Historisches Museum Frankfurt: the published list of its former online collection, searched
 * locally (`lib/hmf.ts`). The list holds only short titles, so a hit has no date, object type or
 * inventory number; the number shown is the old online-collection id.
 */
export const hmfAdapter: ArchiveAdapter = {
  id: "hmf",
  label: "Historisches Museum Frankfurt (Objektliste)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    if (!ctx.env.dataDir) throw new SourceUnavailable("not-configured", "no data folder for the HMF object list");
    let index;
    try {
      index = await loadHmfIndex(ctx.env.dataDir, ctx.signal);
    } catch (error) {
      if (ctx.signal.aborted) throw error;
      throw new SourceUnavailable(
        "unreachable",
        `HMF object list not loaded (${error instanceof Error ? error.message : String(error)})`,
      );
    }
    if (!index.objects.length) throw new SourceUnavailable("empty", "the HMF object list is empty: run `search.mjs hmf-aktualisieren`");

    const hits = searchHmf(index.objects, term);
    const offset = Number(q.cursor) || 0;
    const records = hits.slice(offset, offset + q.limit).map((o) => ({
      source: "hmf",
      sourceId: o.id,
      title: o.title,
      role: "unknown" as const,
      documentType: "Sammlungsobjekt (ehemalige Online-Sammlung)",
      holdingInstitution: "Historisches Museum Frankfurt",
      reference: `Online-Sammlung Nr. ${o.id}`,
      landingUrl: o.url,
      accessNote: `Objektliste des Museums, Stand des Abrufs ${index.fetchedAt.slice(0, 10)}; Link zur Kopie im Internet Archive`,
    }));
    const next = offset + records.length;
    return { records, total: hits.length, cursor: next < hits.length ? String(next) : undefined };
  },
};
