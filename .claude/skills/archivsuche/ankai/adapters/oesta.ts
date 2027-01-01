import { queryWords, spellings } from "../lib/fts.ts";
import { fetchText } from "../lib/http.ts";
import { tokenize } from "../lib/relevance.ts";
import { decodeEntities, firstText, rawBlocks } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const OESTA_SITE = "https://www.archivinformationssystem.at";
/** Node sends `accept-language: *` by itself, and the unit pages answer that with HTTP 500. */
export const OESTA_HEADERS = { "accept-language": "de" };
/** Fixed by the site. */
export const PAGE_SIZE = 25;

const clean = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
/** "1697.01.15-1706.01.19" as the archive's own pages print it: "15.01.1697-19.01.1706". */
const germanDates = (date: string) => date.replace(/(\d{4})\.(\d{2})(?:\.(\d{2}))?/g, (_, y, m, d) => [d, m, y].filter(Boolean).join("."));

/** What two large series of people are, which only their reference tells. */
const SERIES: [RegExp, string][] = [
  [/\/AdR Finanzen VVSt VA /, "Vermögensanmeldung (Vermögensverkehrsstelle)"],
  [/\/AdR Finanzen BMF 2Rep AHF /, "Akt des Alten Hilfsfonds"],
];

export interface Unit {
  id: string;
  title: string;
  level: string;
  reference?: string;
  date?: string;
  scanned: boolean;
}

export function parseFeed(xml: string): { total: number; units: Unit[] } {
  const total = firstText(xml, "totalResults");
  if (total === undefined) throw new Error("Österreichisches Staatsarchiv: Antwort ohne Trefferzahl (Schnittstelle geändert?)");
  const items = rawBlocks(xml, "item");
  // The failure comes as one hit called "Error", with a total of 1.
  if (items.some((i) => /Error executing open search query/i.test(i))) {
    throw new Error("Österreichisches Staatsarchiv: Suche abgebrochen, wohl zu viele Treffer. Einen Vornamen, Ort oder ein weiteres Wort ergänzen.");
  }
  const units = items.flatMap((item): Unit[] => {
    const id = /detail\.aspx\?id=(\d+)/i.exec(item)?.[1];
    const title = clean(firstText(item, "title") ?? "");
    if (!id || !title) return [];
    // "<reference>   <title>, <date> (<level>)", cut off at 300 characters. Only the three spaces tell where the title begins:
    // the reference may hold the same name.
    const [reference, ...described] = decodeEntities(firstText(item, "description") ?? "").split(/ {3}/);
    const description = clean(described.join(" "));
    const level = clean(firstText(item, "category") ?? "");
    const rest = description.startsWith(title) ? description.slice(title.length) : "";
    const end = rest.lastIndexOf(` (${level.slice(0, 5)}`);
    const date = end > 0 ? rest.slice(0, end).replace(/^,\s*/, "") : "";
    return [{ id, title, level, reference: described.length ? clean(reference!) : undefined, date: date ? germanDates(date) : undefined, scanned: /<enclosure\b/.test(item) }];
  });
  return { total: Number(total), units };
}

export function unitRecord(u: Unit, name: string): ArchiveRecord {
  // Only a date of birth makes a title surely a person: "Mainz, Frankfurt" has the same shape as "Muster, Ida".
  const person = /^([^,;]+, [^,;]+)(?:, \p{L}+\.)*, ((?:\d{2}\.\d{2}\.)?\d{4})$/u.exec(u.title);
  const words = tokenize(u.title);
  const inTitle = queryWords(name).every((w) => spellings(w).flatMap(tokenize).some((f) => words.some((x) => x === f || (f.length >= 5 && x.startsWith(f)))));
  const series = SERIES.find(([reference]) => reference.test(u.reference ?? ""))?.[1];
  return {
    source: "oesta",
    sourceId: u.id,
    title: u.title,
    ...(person ? { personName: person[1]!, birth: { date: person[2]! } } : {}),
    documentType: series ?? (u.level.replace(/ \(.*$/, "") || undefined),
    holdingInstitution: "Österreichisches Staatsarchiv, Wien",
    reference: u.reference,
    date: u.date,
    landingUrl: `${OESTA_SITE}/detail.aspx?ID=${u.id}`,
    facts: u.scanned ? [{ label: "Digitalisat", value: "Bild im Eintrag" }] : undefined,
    ...(inTitle ? {} : { matchedIn: "details" as const }),
  };
}

/** One unit's page: labelled values, contents and the terms of use. */
export function oestaText(html: string): { title?: string; text: string } {
  const values = [...html.matchAll(/class="veXDetailAttributLabel"[^>]*>([\s\S]*?)<\/td>\s*<td class="veXDetailAttributValue[^>]*>([\s\S]*?)<\/td>/g)]
    .map(([, label, value]) => [clean(label!).replace(/:$/, ""), clean(value!)] as const)
    .filter(([label, value]) => value && label !== "URL" && !(label === "Verwandte Verzeichnungseinheiten" && value === "keine"));
  if (!values.length) throw new Error("Österreichisches Staatsarchiv: unter dieser Adresse steht kein lesbarer Eintrag.");
  return { title: values.find(([label]) => label === "Titel")?.[1], text: values.map(([label, value]) => `${label}: ${value}`).join("\n") };
}

/**
 * Österreichisches Staatsarchiv through the OpenSearch feed its own site describes (`/OpenSearch/default.aspx`): the declarations of
 * property of 1938 by people persecuted as Jews, and the Reichshofrat with the Frankfurt Judengasse of the 16th to 18th century.
 * The feed treats ä/ae/a and ß/ss alike and joins words by AND. It has no `robots.txt`.
 */
export const oestaAdapter: ArchiveAdapter = {
  id: "oesta",
  label: "Österreichisches Staatsarchiv",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const name = (q.name ?? "").trim();
    // "Meyer-Oppenheimer" in one piece finds nothing, its two words do.
    const words = queryWords(name);
    if (!words.length) return { records: [] };
    const offset = Number(q.cursor) || 0;
    const params = new URLSearchParams({ q: words.join(" "), si: String(offset + 1), format: "rss" });
    const { total, units } = parseFeed(await fetchText(`${OESTA_SITE}/OpenSearch/?${params}`, ctx.signal, OESTA_HEADERS));
    if (total > offset && !units.length) throw new Error("Österreichisches Staatsarchiv: Trefferzahl ohne Einträge (Aufbau geändert?)");
    const shown = units.slice(0, q.limit);
    const next = offset + shown.length;
    return {
      records: shown.map((u) => unitRecord(u, name)),
      total,
      cursor: shown.length && next < total ? String(next) : undefined,
    };
  },
};
