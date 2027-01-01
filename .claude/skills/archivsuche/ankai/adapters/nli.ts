import { queryWords, wordings } from "../lib/fts.ts";
import { guessHebrew, isHebrew } from "../lib/hebrew.ts";
import { fetchText, USER_AGENT } from "../lib/http.ts";
import { excerpt } from "../lib/text.ts";
import { SourceUnavailable } from "../lib/unavailable.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const NLI_SITE = "https://www.nli.org.il";
const API = "https://api.nli.org.il/openlibrary/search";
const MARC = "https://iiif.nli.org.il/IIIFv21/marc/bib";
/** The most one answer holds, whatever is asked. */
const PAGE_SIZE = 50;
const DC = "http://purl.org/dc/elements/1.1/";

type NliItem = Record<string, unknown>;

const TYPES: Record<string, string> = {
  archive: "Archivalie", book: "Buch", journal: "Zeitschrift", manuscript: "Handschrift", photograph: "Fotografie", picture: "Bild", image: "Bild", map: "Karte", poster: "Plakat",
  newspaper: "Zeitung", article: "Aufsatz", music: "Noten", sheetmusic: "Noten", audio: "Ton", video: "Film", ephemera: "Kleinschrift",
};
const ACCESS: Record<string, string> = {
  online_and_api_access: "digitalisiert, online",
  online_resources: "digitalisiert, online",
  online_in_library_only: "digitalisiert, nur in der Bibliothek in Jerusalem zu sehen",
  no_online_access: "nicht online",
};

/** The name as a phrase, both ways round, in Latin spellings and in Hebrew. Loose words find a Richard and a Merton on the same record. */
export function nliQuery(name: string, hebrew: string[]): string {
  const [before, after] = name.split(",");
  const surname = queryWords(before ?? "");
  const given = queryWords(after ?? "");
  if (!given.length) given.push(...surname.splice(0, surname.length - 1));
  const latin = [[...given, ...surname], [...surname, ...given]].flatMap((w) => wordings(w.join(" ")));
  const other = hebrew.flatMap((h) => {
    const words = h.replace(/["“”]/g, "״").replace(/[,;]/g, " ").split(/\s+/).filter(Boolean);
    return [words.join(" "), [...words.slice(-1), ...words.slice(0, -1)].join(" ")];
  });
  return [...new Set([...latin, ...other])].filter(Boolean).map((w, i, all) => `any,contains,"${w}"${i < all.length - 1 ? ",OR" : ""}`).join(";");
}

const values = (item: NliItem, field: string): string[] => {
  const list = item[DC + field];
  return Array.isArray(list) ? list.flatMap((v: { "@value"?: string; "@id"?: string }) => decodeEntities(v["@value"] ?? v["@id"] ?? "").trim() || []) : [];
};
/** "Max Rothschild ,(1886-1942)$$QRothschild, Max": what stands before the sort form. */
const names = (item: NliItem, field: string) => values(item, field).map((v) => v.replace(/\$\$Q[\s\S]*$/, "").replace(/ ,\(/g, " (").trim());
/** "19490101" stands for the year alone. */
const dated = (raw: string | undefined) => raw?.replace(/^(\d{4})0101$/, "$1").replace(/^(\d{4})(\d\d)(\d\d)$/, "$3.$2.$1");

const fold = (s: string) =>
  s.toLowerCase().replace(/ß/g, "ss").replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** `guessed`: spellings that came from the guess; a hit that matches only those is marked. */
export function parseNli(items: NliItem[], name: string, hebrew: string[], guessed: string[]): ArchiveRecord[] {
  const latin = queryWords(fold(name)).filter((w) => w.length > 1);
  return items.flatMap((item): ArchiveRecord[] => {
    const id = values(item, "recordid")[0];
    const title = values(item, "title")[0];
    if (!id || !title) return [];
    const landing = typeof item["@id"] === "string" ? item["@id"] : `${NLI_SITE}/en/books/NNL_ALEPH${id}`;
    const people = [...new Set([...names(item, "creator"), ...names(item, "contributor")])];
    const subjects = values(item, "subject").join("; ");
    const access = values(item, "accessRights")[0];
    const text = [title, ...people, subjects].join(" ");
    const latinHit = latin.some((w) => fold(text).includes(w));
    const inHebrew = (list: string[]) => list.find((h) => h.split(" ").some((w) => w.length > 1 && text.includes(w)));
    const guess = latinHit ? undefined : inHebrew(guessed);
    const named = (list: string[]) => list.length > 0 && list.every((w) => fold(text).includes(w));
    const details = !named(latin) && !hebrew.some((h) => named(queryWords(h)));
    const facts: [string, string | undefined][] = [
      ["Personen", people.slice(0, 5).join("; ")],
      ["Themen", excerpt(subjects, 220)],
      ["Umfang", values(item, "format")[0]],
      // The index also holds other names of a person, a pseudonym for instance.
      ["Fundstelle", details ? "nicht in Titel, Personen oder Themen, sondern in der Inhaltsangabe oder einer Namensvariante" : undefined],
      ["Zugang", access && (ACCESS[access] ?? access)],
    ];
    const type = values(item, "type")[0];
    return [{
      source: "nli",
      sourceId: id,
      title,
      date: values(item, "non_standard_date")[0] ?? dated(values(item, "date")[0]),
      documentType: type && (TYPES[type] ?? type),
      holdingInstitution: landing.includes("NNL_CAHJP") ? "Central Archives for the History of the Jewish People, Jerusalem" : "National Library of Israel",
      landingUrl: landing,
      facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
      original: isHebrew(title) ? { lang: "he", title } : undefined,
      guessedFrom: guess,
      matchedIn: details ? "details" : undefined,
    }];
  });
}

const MARC_LABELS: [string, string, string][] = [
  ["Signatur", "093|091", "c"], ["Bestand", "093", "d"], ["Datierung", "260|264", "abc"], ["Umfang", "300", "af"], ["Personen", "100|700", "ade"], ["Körperschaften", "110|710", "ab"],
  ["Weiterer Titel", "246", "a"], ["Inhalt", "520", "a"], ["Anmerkungen", "500|530|561|541", "a"], ["Zur Person oder Herkunft", "545", "a"],
  ["Personen im Inhalt", "600", "ad"], ["Themen", "610|650", "axz"], ["Orte", "651", "ax"], ["Teil von", "773", "t"], ["Zugang", "506|540|542", "a"],
];

/** One record with shelfmark, collection and contents, which the search leaves out. */
export function marcText(xml: string): { title?: string; text: string } {
  const fields = [...xml.matchAll(/<datafield\b[^>]*\btag="(\d{3})"[^>]*>([\s\S]*?)<\/datafield>/g)].map((m) => ({
    tag: m[1]!,
    parts: [...m[2]!.matchAll(/<subfield code="(\w)">([\s\S]*?)<\/subfield>/g)].map((s) => [s[1]!, decodeEntities(s[2]!).replace(/\s+/g, " ").trim()] as const),
  }));
  if (!fields.length) throw new Error("National Library of Israel: diesen Eintrag gibt es nicht (oder Aufbau geändert?)");
  const read = (tags: string, codes: string) =>
    [...new Set(fields.filter((f) => tags.split("|").includes(f.tag)).map((f) => f.parts.filter(([c]) => codes.includes(c)).map(([, v]) => v.replace(/[,\s]+$/, "")).join(", ")).filter(Boolean))];
  const title = read("245", "abn").join(" / ");
  // 091 holds the number before the archive was catalogued anew; only where 093 is missing it is the shelfmark.
  const lines = MARC_LABELS.map(([label, tags, codes]) => [label, label === "Signatur" ? (read("093", "c").length ? read("093", "c") : read("091", "a")) : read(tags, codes)] as const);
  return { title: title || undefined, text: lines.flatMap(([label, v]) => (v.length ? [`${label}: ${v.join("; ")}`] : [])).join("\n") };
}

export async function nliText(url: URL, signal: AbortSignal): Promise<{ title?: string; text: string }> {
  const id = /\/NNL[A-Za-z_-]*?(\d{12,})(?:\/|$)/.exec(url.pathname)?.[1];
  if (!id) throw new Error("National Library of Israel: die Adresse zeigt auf keinen Eintrag (…/en/archives/NNL_CAHJP990041954340205171).");
  return marcText(await fetchText(`${MARC}/${id}`, signal));
}

/**
 * National Library of Israel: catalogue, archives and digitized collections, with the Central Archives for the History of the Jewish
 * People, through its documented API (free personal key, `NLI_API_KEY`). The catalogue's own search page was read through FlareSolverr
 * until Cloudflare closed it to programs on 2027-01-01.
 *
 * The name is searched in Latin letters OR in Hebrew: the spelling given with `--hebraeisch`,
 * else up to three guessed ones (`lib/hebrew.ts`). A hit found only by a guess says so.
 */
export const nliAdapter: ArchiveAdapter = {
  id: "nli",
  label: "National Library of Israel (mit Central Archives for the History of the Jewish People)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const key = ctx.env.NLI_API_KEY;
    if (!key) throw new SourceUnavailable("not-configured", "National Library of Israel: kein Schlüssel (NLI_API_KEY)");
    const hebrew = q.hebrewNames ?? guessHebrew(term);
    const offset = Number(q.cursor) || 0;
    const page = Math.floor(offset / PAGE_SIZE) + 1;
    const params = new URLSearchParams({ api_key: key, query: nliQuery(term, hebrew), output_format: "json", items_per_page: String(PAGE_SIZE), result_page: String(page) });
    const res = await fetch(`${API}?${params}`, { headers: { "user-agent": USER_AGENT, accept: "application/json" }, signal: ctx.signal });
    if (res.status === 429) throw new Error("National Library of Israel: Kontingent des Schlüssels aufgebraucht, später wiederholen");
    if (!res.ok) throw new Error(`National Library of Israel: HTTP ${res.status}${res.status === 403 ? " (Schlüssel ungültig?)" : ""}`);
    // A query it cannot read, or a failure behind it, comes back as a line of text with status 200.
    const text = await res.text();
    let items: NliItem[];
    try {
      items = JSON.parse(text) as NliItem[];
    } catch {
      throw new Error(`National Library of Israel: keine Trefferliste („${text.slice(0, 80)}“)`);
    }
    if (!Array.isArray(items)) throw new Error("National Library of Israel: unerwartete Antwort (Aufbau geändert?)");
    const count = res.headers.get("totalarticles");
    if (items.length && !count) throw new Error("National Library of Israel: Antwort ohne Trefferzahl (Aufbau geändert?)");
    const total = Number(count ?? 0);
    if (total > offset && !items.length) throw new Error("National Library of Israel: Trefferzahl ohne Einträge");
    const start = offset % PAGE_SIZE;
    const shown = items.slice(start, start + q.limit);
    const next = offset + shown.length;
    return {
      records: parseNli(shown, term, hebrew, q.hebrewGiven ? [] : hebrew),
      total,
      cursor: shown.length && next < total ? String(next) : undefined,
      note: q.years ? "--jahre wirkt hier nicht" : undefined,
    };
  },
};
