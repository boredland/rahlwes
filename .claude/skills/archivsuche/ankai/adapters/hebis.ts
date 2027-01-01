import { queryWords, spellings } from "../lib/fts.ts";
import { fetchText } from "../lib/http.ts";
import { decodeEntities } from "../lib/xml.ts";
import { yearRange } from "../lib/years.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const HEBIS_SITE = "https://hwk1.hebis.de";
/** The page sizes its form offers. */
const PAGE_SIZES = [10, 20, 30, 50, 100];
const MAX_YEARS = 50;
const MAX_WORDINGS = 24;
/** Pages with a hit listed per issue, besides the first. */
const MAX_PAGES = 5;

/** The first path segment names the library; an issue of `hebis-hesszeit` does not say whose it is. */
const LIBRARIES: Record<string, string> = {
  "hebis-ffm": "Universitätsbibliothek Frankfurt am Main",
  "hebis-darmstadt": "Universitäts- und Landesbibliothek Darmstadt",
  "hebis-marburg": "Universitätsbibliothek Marburg",
  "hebis-giessen": "Universitätsbibliothek Gießen",
  "hebis-fulda": "Hochschul- und Landesbibliothek Fulda",
  "hebis-kassel": "Universitätsbibliothek Kassel",
  "zeitungen-hlbrm": "Hochschul- und Landesbibliothek RheinMain",
};

const clean = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/**
 * Every way the name may stand in print, next to each other: "Franz Oppenheimer", "Oppenheimer Franz", each with its umlaut and
 * ß spellings. The server keeps "Müller", "Mueller" and "ß", "ss" apart and has no search for near words.
 */
export function wordings(name: string): string[] {
  const words = queryWords(name);
  if (!words.length) return [];
  const orders = [words, [...words.slice(-1), ...words.slice(0, -1)], [...words.slice(1), words[0]!]];
  const all = orders.flatMap((order) => order.reduce<string[]>((done, w) => (done.length ? done.flatMap((d) => spellings(w).map((s) => `${d} ${s}`)) : spellings(w)), []));
  return [...new Set(all)].slice(0, MAX_WORDINGS);
}

/** The town can only be looked for in the title of the paper. Years one by one: `dc.date>=1919` and `within` answer with wrong counts (2027-01-01), single years add up. */
export function hebisQuery(phrases: string[], years?: string, place?: string): string {
  const titles = queryWords(place ?? "").map((w) => ` and dc.title=${w}`).join("");
  const text = `(${phrases.map((p) => `vl.fulltext="${p}"`).join(" or ")})${titles}`;
  if (!years) return text;
  const [from, to] = yearRange(years, "Hessische Zeitungen");
  if (to - from >= MAX_YEARS) throw new Error(`Hessische Zeitungen: höchstens ${MAX_YEARS} Jahre auf einmal, bitte den Zeitraum teilen.`);
  return `${text} and (${Array.from({ length: to - from + 1 }, (_, i) => `dc.date=${from + i}`).join(" or ")})`;
}

export function parseHebis(html: string, phrases: string[], surname: string): { total: number; records: ArchiveRecord[] } {
  const count = /<span class="titlecount">([\d.]+)<\/span>/.exec(html)?.[1];
  if (!count) {
    if (/Ihre Suchanfrage lieferte keine Treffer/.test(html)) return { total: 0, records: [] };
    throw new Error("Hessische Zeitungen: Ergebnisseite ohne Trefferzahl (Aufbau geändert?)");
  }
  const records = html.split('<li class="tableContainer').slice(1).flatMap((li): ArchiveRecord[] => {
    const link = /<a class="title" href="([^"?]+)[^"]*">([\s\S]*?)<\/a>/.exec(li);
    const [, library, id] = /^\/([^/]+)\/.*\/(\d+)$/.exec(link?.[1] ?? "") ?? [];
    if (!link || !id) return [];
    // "Kleine Presse (26.2.1916). 1916 = 31./32. Jahrgang 26.02.1916 = Nr. 48"
    const heading = clean(link[2]!);
    const [, title = heading, date, rest] = /^(.*?) \(((?:\d{1,2}\.\d{1,2}\.)?\d{4})\)[. =]*(.*)$/.exec(heading) ?? [];
    const pages = [...li.matchAll(/<a id="\d+" class="fthtext[^"]*" href="([^"]+)"/g)].map((m) => HEBIS_SITE + decodeEntities(m[1]!));
    // The list links pages only for the first wording. For another one, the search inside the issue finds the page.
    const inside = phrases.length === 2 ? phrases[1]! : surname;
    const origin = clean(/<div class="origin">([\s\S]*?)<\/div>/.exec(li)?.[1] ?? "");
    const facts: [string, string | undefined][] = [
      ["Ausgabe", rest || undefined],
      ["Erschienen in", /^(\D+?)(?: : |,? (?=\[?\d)|, (?=N[or]))/.exec(origin)?.[1]?.replace(/,$/, "")],
      ["Weitere Seiten mit Treffer", pages.length > 1 ? pages.slice(1, 1 + MAX_PAGES).map((p) => p.split("?")[0]).join(" ") + (pages.length > 1 + MAX_PAGES ? ` (und ${pages.length - 1 - MAX_PAGES} weitere)` : "") : undefined],
    ];
    return [{
      source: "hebis",
      sourceId: id,
      title,
      role: "unknown",
      date,
      documentType: "Zeitungsausgabe",
      holdingInstitution: LIBRARIES[library!] ?? "Hessischer Zeitungsserver (hebis)",
      landingUrl: pages[0] ?? `${HEBIS_SITE}/${library}/periodical/search/${id}?query=${encodeURIComponent(`"${inside}"`)}`,
      facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
      matchedIn: "details",
    }];
  });
  return { total: Number(count.replace(/\./g, "")), records };
}

/** The machine-read text of a page; for a link into an issue, of its first page with a hit. */
export async function hebisText(url: URL, signal: AbortSignal): Promise<{ title?: string; text: string }> {
  let id = /\/pageview\/(\d+)/.exec(url.pathname)?.[1];
  let others: string[] = [];
  if (!id && /\/periodical\/search\/\d+$/.test(url.pathname)) {
    const issue = await fetchText(url.toString(), signal);
    const pages = [...new Set([...issue.matchAll(/href="(\/[^"?]+\/pageview\/\d+)/g)].map((m) => m[1]!))];
    if (!pages.length) throw new Error("Hessische Zeitungen: in dieser Ausgabe keine Seite mit dem Suchwort gefunden.");
    id = /(\d+)$/.exec(pages[0]!)![1];
    others = pages;
  }
  if (!id) throw new Error("Hessische Zeitungen: die Adresse zeigt auf keine Seite (…/periodical/pageview/<nummer>).");
  const text = (await fetchText(`${HEBIS_SITE}/download/fulltext/plain/${id}`, signal)).trim();
  if (!text) throw new Error("Hessische Zeitungen: diese Seite hat keinen Volltext.");
  return { title: others.length ? `Seite ${HEBIS_SITE}${others[0]}${others.length > 1 ? `, weitere: ${others.slice(1, 1 + MAX_PAGES).map((p) => HEBIS_SITE + p).join(" ")}` : ""}` : undefined, text };
}

/**
 * The digitised newspapers of the Hessian libraries (Visual Library): Frankfurter Zeitung, Intelligenzblatt, Kleine Presse,
 * Wiesbadener Tagblatt, 18th century to 1943. `robots.txt` bars the search; the owner allowed one result page per search
 * (2027-01-01). The quick search covers the years 1914-1918 alone, so this goes through the search form's own address, which covers
 * everything. `savedSearch: false` for the reason given in `zeitungen.ts`.
 */
export const hebisAdapter: ArchiveAdapter = {
  id: "hebis",
  label: "Hessische Zeitungen (hebis, Volltext)",
  role: "records",
  savedSearch: false,

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const name = (q.name ?? "").trim();
    const phrases = wordings(name);
    if (!phrases.length) return { records: [] };
    const surname = (name.includes(",") ? queryWords(name.split(",")[0]!) : queryWords(name)).at(-1)!;
    const offset = Number(q.cursor) || 0;
    const params = new URLSearchParams({
      operation: "searchRetrieve",
      query: hebisQuery(phrases, q.years, q.place),
      maximumRecords: String(PAGE_SIZES.find((n) => n >= q.limit) ?? PAGE_SIZES.at(-1)),
      startRecord: String(offset + 1),
    });
    const { total, records } = parseHebis(await fetchText(`${HEBIS_SITE}/search?${params}`, ctx.signal), phrases, surname);
    if (total > offset && !records.length) throw new Error("Hessische Zeitungen: Trefferzahl ohne Einträge (Aufbau geändert?)");
    const shown = records.slice(0, q.limit);
    const next = offset + shown.length;
    return {
      records: shown,
      total,
      cursor: shown.length && next < total ? String(next) : undefined,
      note: [total ? "gezählt sind Ausgaben" : "", q.place ? `nur Zeitungen mit „${q.place}“ im Titel` : ""].filter(Boolean).join("; ") || undefined,
    };
  },
};
