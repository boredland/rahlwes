import { loadHmfDetails, type HmfDetails, type HmfPerson, type HmfSource } from "../lib/hmf-details.ts";
import { type HmfObject, loadHmfIndex, searchHmf } from "../lib/hmf.ts";
import { excerpt } from "../lib/text.ts";
import { SourceUnavailable } from "../lib/unavailable.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const person = (p: HmfPerson) => (p.role ? `${p.name} (${p.role})` : p.name);

const source = (s: HmfSource) => {
  const notes = [s.byTitle && "Zuordnung über den gleichen Titel", s.license].filter(Boolean).join("; ");
  return `${s.name}${notes && ` (${notes})`}, ${s.url}`;
};

/** The museum's own site is gone; `/web/2025/` leads to the archived picture nearest that year. */
const archived = (address: string) => `https://web.archive.org/web/2025/${address}`;

function toRecord(o: HmfObject, d: HmfDetails | undefined, inTitle: boolean, listDate: string): ArchiveRecord {
  const record: ArchiveRecord = {
    source: "hmf",
    sourceId: o.id,
    title: o.title,
    role: "unknown",
    documentType: d?.type ?? "Sammlungsobjekt (ehemalige Online-Sammlung)",
    holdingInstitution: "Historisches Museum Frankfurt",
    reference: `${d?.inventory ? `Inv. ${d.inventory}, ` : ""}Online-Sammlung Nr. ${o.id}`,
    landingUrl: o.url,
    accessNote: `Objektliste des Museums, Stand des Abrufs ${listDate}; Link zur Kopie im Internet Archive`,
  };
  if (!inTitle) record.matchedIn = "details";
  if (!d) return record;
  if (d.date) record.date = d.date;
  const text = [d.teaser, d.text].filter(Boolean).join(" ");
  const entry = d.manuscript?.find((m) => m.text)?.text;
  if (text) record.preview = excerpt(text);
  else if (entry) record.preview = `Reiffensteins Manuskript zum Ort: ${excerpt(entry)}`;
  const facts: [string, string | undefined][] = [
    // "Beteiligt", not "Urheber": the page does not say what part an unlabelled name played.
    ["Beteiligt", d.people?.map(person).join("; ")],
    ["Ort", d.place],
    ["Material", d.material],
    ["Maße", d.size],
    ["Thema", d.subject],
    ["Schlagworte", d.keywords?.filter((k) => k !== d.type).join("; ")],
    ["Bereich", d.collection],
    ["Eigentum laut Seite", d.owner],
    ["Reiffensteins Manuskript", d.manuscript?.map((m) => [m.where, m.heading].filter(Boolean).join(": ")).join("; ")],
    ["Manuskript zum Ort", text && entry ? excerpt(entry) : undefined],
    ["Nicht zugeordnet", d.unclear?.join("; ")],
    ["Angaben aus", d.sources?.map(source).join("; ")],
  ];
  record.facts = facts.flatMap(([label, value]) => (value ? [{ label, value }] : []));
  if (d.image) record.image = { url: archived(d.image), rights: d.rights };
  return record;
}

/**
 * Historisches Museum Frankfurt: the published list of its former online collection, searched
 * locally (`lib/hmf.ts`), with the details read off the archived object pages where they have
 * been loaded (`lib/hmf-details.ts`). Most coins have none and are found by their short title.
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

    const details = loadHmfDetails(ctx.env.dataDir);
    const hits = searchHmf(index.objects, term, details.objects);
    const offset = Number(q.cursor) || 0;
    const records = hits
      .slice(offset, offset + q.limit)
      .map(({ object, inTitle }) => toRecord(object, details.objects[object.id], inTitle, index.fetchedAt.slice(0, 10)));
    const next = offset + records.length;
    return {
      records,
      total: hits.length,
      cursor: next < hits.length ? String(next) : undefined,
      basis: `details:${Object.keys(details.objects).length}`,
    };
  },
};
