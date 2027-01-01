import { fetchPage } from "../lib/fetch-page.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const UBFFM_SITE = "https://sammlungen.ub.uni-frankfurt.de";
/** The result page shows 20 hits; `offset` is the position of the first, counted from 1. */
export const UBFFM_PAGE = 20;
/** Pages with a hit listed per title; the rest are on the title's own page. */
const MAX_PAGES = 5;

/** The first path segment names the collection; the labels are the UB's own. */
const COLLECTIONS: Record<string, string> = {
  cm: "Compact Memory",
  judaicaffm: "Judaica Frankfurt",
  judaica: "Judaica",
  freimann: "Sammlung Freimann",
  jd: "Jiddische Drucke",
  rothschild: "Rothschild-Sammlung",
  manskopf: "Porträtsammlung Manskopf",
  periodika: "Frankfurter Zeitungen, Zeitschriften und Adressbücher",
  frankfurt: "Frankfurt und Seltene Drucke",
  stoltze: "Friedrich Stoltze",
  ubarchiv: "Archiv der Universitätsbibliothek",
  nachlass: "Nachlässe",
  horkheimer: "Max Horkheimer",
  marcuse: "Herbert Marcuse",
  schopenhauer: "Arthur Schopenhauer",
  senckenberg: "Johann Christian Senckenberg",
  kolonial: "Koloniale Sammlungen",
  kolonialbibliothek: "Kolonialbibliothek",
  msneuz: "Neuzeitliche Handschriften",
  mshebr: "Hebräische Handschriften",
  riesser: "Sammlung Riesser",
  freytag: "Einblattdrucke Gustav Freytag",
  sdd: "SDD 1801-1870",
  libretti: "Libretti",
  musikhs: "Musikhandschriften",
  kinderbuch: "Kinderbuchsammlungen",
};

const clean = (html: string) =>
  decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").replace(/ ([,;:]|\.(?!\.))/g, "$1").trim();

export function ubffmTotal(html: string): number | undefined {
  const count = /<span class="titlecount">([\d.]+)<\/span>/.exec(html)?.[1];
  if (count) return Number(count.replace(/\./g, ""));
  if (/Ihre Suchanfrage lieferte keine Treffer/.test(html)) return 0;
  return undefined;
}

export function parseUbffm(html: string): ArchiveRecord[] {
  return html
    .split(/<li class="tableContainer/)
    .slice(1)
    .flatMap((li) => {
      const link = /<a class="title" href="([^"]+)">([\s\S]*?)<\/a>/.exec(li);
      if (!link) return [];
      const href = decodeEntities(link[1]!);
      const path = href.split("?")[0]!;
      const id = /\/(\d+)$/.exec(path)?.[1];
      if (!id) return [];
      const collection = path.split("/")[1] ?? "";
      const author = /<div class="author">([\s\S]*?)<\/div>/.exec(li)?.[1];
      const origin = /<div class="origin">([\s\S]*?)<\/div>/.exec(li)?.[1];
      const hits = /<span class="hits">(\d+) Treffer<\/span>/.exec(li)?.[1];
      const pages = [...li.matchAll(/<a id="(\d+)" class="fthtext[^"]*" href="([^"?]+)/g)];
      const facts: { label: string; value: string }[] = [];
      facts.push({ label: "Sammlung", value: COLLECTIONS[collection] ?? collection });
      if (author) facts.push({ label: "Beteiligte", value: clean(author).replace(/ ; /g, "; ") });
      const originText = origin ? clean(origin) : undefined;
      if (originText) facts.push({ label: "Erschienen", value: originText });
      if (hits) facts.push({ label: "Stellen im Volltext", value: hits });
      if (pages.length) {
        const shown = pages.slice(0, MAX_PAGES).map((p) => UBFFM_SITE + p[2]!);
        const more = pages.length > MAX_PAGES ? ` (und ${pages.length - MAX_PAGES} weitere auf der Titelseite)` : "";
        facts.push({ label: "Seiten mit Treffer", value: shown.join(" ") + more });
      }
      const year = originText ? /(\d{4})\D*$/.exec(originText)?.[1] : undefined;
      return [
        {
          source: "ubffm",
          sourceId: id,
          title: clean(link[2]!),
          role: "unknown",
          date: year,
          documentType: collection === "cm" ? "Periodikum" : undefined,
          holdingInstitution: "Universitätsbibliothek Frankfurt am Main",
          landingUrl: UBFFM_SITE + href,
          facts,
        } satisfies ArchiveRecord,
      ];
    });
}

/**
 * Universitätsbibliothek Frankfurt, Digitale Sammlungen (Visual Library): Compact Memory
 * (Jewish periodicals 1806-1938), Judaica Frankfurt, Sammlung Freimann, the Manskopf portraits,
 * Frankfurt newspapers and address books and the rest, in one full-text search. A bot check sits
 * in front and `robots.txt` bars `?query=` URLs; the owner decided on 2027-01-01 to read the one
 * result page a researcher would see, through FlareSolverr, as for Proveana. The OCR text of a
 * page with a hit is fetched only on request (`search.mjs seite`).
 */
export const ubffmAdapter: ArchiveAdapter = {
  id: "ubffm",
  label: "UB Frankfurt, Digitale Sammlungen (mit Compact Memory)",
  role: "records",
  minTimeoutMs: 60_000,

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const offset = Number(q.cursor) || 0;
    const url = new URL(`${UBFFM_SITE}/search/quick`);
    url.searchParams.set("query", term);
    if (offset) url.searchParams.set("offset", String(offset + 1));
    const page = await fetchPage(url.toString(), ctx, "UB Frankfurt");
    const total = ubffmTotal(page.text);
    const all = parseUbffm(page.text);
    if (total === undefined) throw new Error("UB Frankfurt: Ergebnisseite ohne Trefferzahl (Aufbau geändert?)");
    const records = all.slice(0, Math.min(q.limit, UBFFM_PAGE));
    const next = offset + records.length;
    return { records, total, cursor: next < total && records.length ? String(next) : undefined, route: page.route };
  },
};
