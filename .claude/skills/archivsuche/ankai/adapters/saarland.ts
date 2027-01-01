import { loadSaarland, searchSaarland, type SaarlandHit } from "../lib/saarland.ts";
import { excerpt } from "../lib/text.ts";
import { SourceUnavailable } from "../lib/unavailable.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

/** The archive's page on the finding aid; single files have no address of their own. */
const PAGE = "https://www.saarland.de/landesarchiv/DE/aktuelles/aktuelle-meldungen/_functions/2026_05_22_StKpolS-Findmittel";

function toRecord({ file, named }: SaarlandHit): ArchiveRecord {
  const single = file.persons.length === 1;
  const facts: [string, string | undefined][] = [
    ["Geboren", single ? undefined : file.births.join("; ")],
    ["Orte", file.places?.replace(/;$/, "")],
    ["Aktenzeichen", file.references.join("; ")],
    ["Abschnitt", file.section],
    ["Beruf/Sache", file.subjects],
    ["Enthält", file.contains],
    ["Bemerkung", file.remarks],
  ];
  return {
    source: "saarland",
    sourceId: file.signature,
    title: file.title,
    personName: named ? file.persons.join("; ") : undefined,
    role: "unknown",
    birth: single && file.births[0] ? { date: file.births[0] } : undefined,
    death: single && file.deaths[0] ? { date: file.deaths[0] } : undefined,
    date: file.period,
    documentType: "Entnazifizierungsakte (Epuration)",
    holdingInstitution: "Landesarchiv Saarland, Staatskommissar für die politische Säuberung",
    reference: file.signature,
    landingUrl: PAGE,
    preview: file.notes ? excerpt(file.notes, 400) : undefined,
    ...(named ? {} : { matchedIn: "details" as const }),
    facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
  };
}

/** Landesarchiv Saarland: the denazification files, searched in the imported finding aid. */
export const saarlandAdapter: ArchiveAdapter = {
  id: "saarland",
  label: "Landesarchiv Saarland, Entnazifizierung (Findbuch StKpolS)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    if (!ctx.env.dataDir) throw new SourceUnavailable("not-configured", "no data folder for the Saarland finding aid");
    const files = loadSaarland(ctx.env.dataDir);
    if (!files.length) throw new SourceUnavailable("empty", "the Saarland finding aid is not imported: run `search.mjs saarland-import <datei.xml>`");
    const hits = searchSaarland(files, term);
    const named = hits.filter((h) => h.named).length;
    const offset = Number(q.cursor) || 0;
    const records = hits.slice(offset, offset + q.limit).map(toRecord);
    const next = offset + records.length;
    return {
      records,
      total: hits.length,
      cursor: records.length && next < hits.length ? String(next) : undefined,
      note: hits.length > named ? `davon ${named} zur Person, die übrigen nennen den Namen` : undefined,
    };
  },
};
