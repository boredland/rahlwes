import { queryWords } from "../lib/fts.ts";
import { fetchText } from "../lib/http.ts";
import { decodeEntities } from "../lib/xml.ts";
import { yearRange } from "../lib/years.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const DIRECTORY_SITE = "https://adressbuecher.genealogy.net";
/** Fixed by the site. */
const PAGE_SIZE = 50;
/** Printed behind the surname ("Bethmann von") or left out. */
const PARTICLES: Record<string, true> = { von: true, van: true, de: true, der: true, zu: true, vom: true };

/**
 * "Hermann" as "Herm*": directories print "Herm.", "Bernh.", "Friedr.", cut before the second vowel, and the site compares whole words.
 * The stem also brings other names (Sal* for Salomon finds Salli), so the note says what was asked.
 */
export function givenStem(name: string): string {
  const syllable = "[aeiouyäöü]+[^aeiouyäöü]+";
  const stems = [1, 2].map((n) => new RegExp(`^[^aeiouyäöü]*(?:${syllable}){${n}}(?=[aeiouyäöü])`, "i").exec(name)?.[0]);
  const stem = stems.find((s) => s && s.length >= 3);
  return stem ? `${stem}*` : name;
}

/** The other way to write an umlaut, but not in Israel, Bauer or Feuer; the site keeps "Müller" (166,000 entries) and "Mueller" (700) apart. */
const otherSpelling = (word: string) =>
  /[äöü]/i.test(word)
    ? word.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue")
    : word.replace(/ae(?!l)/g, "ä").replace(/oe/g, "ö").replace(/(?<![qae])ue/g, "ü");

const clean = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

export function parseDirectory(html: string): { total: number; records: ArchiveRecord[] } {
  const count = /Es wurden\s*<span>([\d.,]+)<\/span>/.exec(html)?.[1];
  if (!count) {
    if (/No matching entries found|Keine passenden Einträge gefunden/.test(html)) return { total: 0, records: [] };
    throw new Error("Adressbücher: Ergebnisseite ohne Trefferzahl (Aufbau geändert?)");
  }
  const table = html.slice(html.indexOf("Es wurden"));
  const headings = [...table.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map((m) => clean(m[1]!));
  const column = (name: string) => {
    const i = headings.indexOf(name);
    if (i < 0) throw new Error(`Adressbücher: Spalte „${name}“ fehlt (Aufbau geändert?)`);
    return i;
  };
  const at = { last: column("Family name"), first: column("Given name"), job: column("Occupation"), place: column("Place"), address: column("Address"), year: column("Year") };
  const records = table.split(/<tr\b/).flatMap((row): ArchiveRecord[] => {
    const id = /data-id="([0-9a-f-]{36})"/.exec(row)?.[1];
    if (!id) return [];
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((m) => clean(m[1]!));
    const name = [cells[at.last], cells[at.first]].filter(Boolean).join(", ");
    const facts: [string, string | undefined][] = [["Beruf laut Buch", cells[at.job]], ["Ort", cells[at.place]], ["Adresse laut Buch", cells[at.address]]];
    return [{
      source: "adressbuecher",
      sourceId: id,
      title: name,
      personName: name,
      role: "unknown",
      date: cells[at.year] || undefined,
      documentType: "Adressbucheintrag",
      holdingInstitution: "Verein für Computergenealogie (CompGen), Datenerfassung",
      landingUrl: `${DIRECTORY_SITE}/entry/${id}`,
      facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    }];
  });
  return { total: Number(count.replace(/[.,]/g, "")), records };
}

const LABELS: Record<string, string> = {
  "Given name": "Vorname", "Family name": "Nachname", Title: "Titel", Occupation: "Beruf", Address: "Adresse", Place: "Ort", "GOV identifier": "GOV-Kennung", Book: "Buch", page: "Seite", Year: "Jahr", Notes: "Bemerkung",
  "Company name": "Firma",
};

/** One entry with title, page and remark of the book, which the result list leaves out. */
export function directoryEntry(html: string): { title?: string; text: string } {
  const rows = [...html.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>\s*<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((m) => [clean(m[1]!), clean(m[2]!)] as const);
  if (!rows.some(([label]) => label === "Book")) throw new Error("Adressbücher: Eintrag ohne lesbare Angaben (Aufbau geändert?)");
  const wiki = /href="(https:\/\/(?:gen)?wiki\.genealogy\.net\/[^"]*)"[^>]*>\s*https?:/.exec(html)?.[1];
  return {
    title: clean(/<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "") || undefined,
    text: [
      ...rows.filter(([, value]) => value).map(([label, value]) => `${LABELS[label] ?? label}: ${value}`),
      ...(wiki ? [`Über das Buch, oft mit Link zum Digitalisat: ${decodeEntities(wiki).replace(/ /g, "_")}`] : []),
    ].join("\n"),
  };
}

/**
 * CompGen's database of historical directories: 15.5 million entries typed in by volunteers from 875 books. `robots.txt` bars it; the
 * owner allowed one result page per search on 2027-01-01, so a second spelling is named in the note and not asked.
 */
export const adressbuecherAdapter: ArchiveAdapter = {
  id: "adressbuecher",
  label: "Historische Adressbücher (CompGen)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const name = (q.name ?? "").trim();
    const isName = (w: string) => !PARTICLES[w.toLowerCase()];
    const [before, after] = name.includes(",") ? [name.slice(0, name.indexOf(",")), name.slice(name.indexOf(",") + 1)] : [name, undefined];
    const words = queryWords(before).filter(isName);
    const given = after === undefined ? words.splice(0, words.length - 1) : queryWords(after).filter(isName);
    const surname = words.join(" ");
    if (!surname) return { records: [] };
    const years = q.years ? yearRange(q.years, "Adressbücher") : undefined;
    const place = (q.place ?? "").trim();
    // Only the first: most entries have one given name.
    const stem = given.length ? givenStem(given[0]!) : "";

    const offset = Number(q.cursor) || 0;
    const params = new URLSearchParams({ name: surname, givenName: stem, placeName: place, page: String(Math.floor(offset / PAGE_SIZE)) });
    const answer = parseDirectory(await fetchText(`${DIRECTORY_SITE}/search?${params}`, ctx.signal));
    if (answer.total > offset && !answer.records.length) throw new Error("Adressbücher: Trefferzahl ohne Einträge (Aufbau geändert?)");

    // The site cannot filter by year, so that is honest only when its one page holds every hit.
    const filtered = years !== undefined && answer.total > 0 && answer.total <= PAGE_SIZE;
    const all = filtered ? answer.records.filter((r) => Number(r.date?.slice(0, 4)) >= years[0] && Number(r.date?.slice(0, 4)) <= years[1]) : answer.records;
    const total = filtered ? all.length : answer.total;
    const start = offset % PAGE_SIZE;
    const records = all.slice(start, start + q.limit);
    const next = offset + records.length;
    const other = otherSpelling(surname);
    return {
      records,
      total,
      cursor: records.length && next < total ? String(next) : undefined,
      note: [
        stem ? `gesucht: Nachname „${surname}“, Vorname „${stem}“${given.length > 1 ? ` (ohne „${given.slice(1).join(" ")}“)` : ""}` : "",
        other !== surname ? `„${other}“ ist dort ein eigener Name und wurde nicht gesucht` : "",
        filtered && total < answer.total ? `${answer.total - total} aus anderen Jahren weggelassen` : "",
        years && !filtered && answer.total ? "--jahre wirkt erst ab höchstens 50 Treffern; mit --ort eingrenzen" : "",
      ].filter(Boolean).join("; ") || undefined,
    };
  },
};
