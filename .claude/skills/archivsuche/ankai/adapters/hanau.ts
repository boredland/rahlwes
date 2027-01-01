import { fetchText } from "../lib/http.ts";
import { tokenize } from "../lib/relevance.ts";
import { excerpt } from "../lib/text.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const HANAU_SITE = "https://www.museen-hanau.de";
/** Fixed by the site. */
export const PAGE_SIZE = 20;

const clean = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

const KINDS: [RegExp, string][] = [
  [/^\/sammlung\/objekt-der-woche\//, "Objekt der Woche"],
  [/^\/sammlung\//, "Text zur Sammlung"],
  [/^\/ausstellungen\//, "Ausstellung"],
];

export interface HanauHit {
  path: string;
  /** For an object of the week only its number, "#183". */
  heading: string;
  text: string;
}

export function parseHanauList(html: string): { total: number; hits: HanauHit[] } {
  const hits: HanauHit[] = [];
  for (const [, item] of html.matchAll(/<li class="result__item">([\s\S]*?)<\/li>/g)) {
    const path = /href="(\/[^"?]+)/.exec(item!)?.[1];
    if (!path) continue;
    hits.push({
      path,
      heading: clean(/class="result__title-text">([\s\S]*?)<\/span>/.exec(item!)?.[1] ?? ""),
      text: clean(/class="result__description">([\s\S]*?)<\/p>/.exec(item!)?.[1] ?? ""),
    });
  }
  const count = /Ergebnisse\s+<strong>\d+<\/strong>\s+–\s+<strong>\d+<\/strong>\s+von\s+<strong>(\d+)<\/strong>/.exec(html)?.[1];
  if (count && hits.length) return { total: Number(count), hits };
  if (!hits.length && html.includes('id="search-result-empty"')) return { total: 0, hits };
  throw new Error("Museen Hanau: Ergebnisseite ohne Trefferliste (Seite geändert?)");
}

const slug = (text: string) =>
  text.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "");

/**
 * The list gives an object of the week only its number. Its title is in the address ("183-oppenheimer-und-hanau")
 * and, when the excerpt begins at the start of the text, spelled properly in the first words.
 */
export function hanauTitle(h: HanauHit): { title: string; text: string } {
  const number = /^#\d+$/.exec(h.heading)?.[0];
  if (!number) return { title: h.heading || h.path, text: h.text };
  const fromPath = h.path.split("/").at(-1)!.replace(/^\d+-/, "");
  const words = h.text.split(" ");
  let start = "";
  for (let i = 0; i < words.length && start.length < slug(fromPath).length; i++) {
    start += slug(words[i]!);
    if (start === slug(fromPath)) {
      return { title: `${words.slice(0, i + 1).join(" ")} (${number})`, text: words.slice(i + 1).join(" ") };
    }
  }
  return { title: `${fromPath[0]!.toUpperCase()}${fromPath.slice(1).replace(/-/g, " ")} (${number})`, text: h.text };
}

export function hanauRecord(h: HanauHit, name: string): ArchiveRecord {
  const { title, text } = hanauTitle(h);
  const inTitle = tokenize(title);
  return {
    source: "hanau",
    sourceId: h.path,
    title,
    role: "unknown",
    documentType: KINDS.find(([path]) => path.test(h.path))?.[1] ?? "Seite des Museums",
    holdingInstitution: "Städtische Museen Hanau",
    landingUrl: HANAU_SITE + h.path,
    preview: text ? excerpt(text) : undefined,
    matchedIn: tokenize(name).every((w) => inTitle.includes(w)) ? undefined : "details",
  };
}

/** The article's own text, without the menus the page repeats several times. */
export function hanauArticle(html: string): string {
  const start = html.indexOf('itemprop="articleBody"');
  if (start < 0) throw new Error("Museen Hanau: unter dieser Adresse steht kein Artikel.");
  const end = html.indexOf('class="pagenavigation"', start);
  const main = html.indexOf("</main>", start);
  return html.slice(html.indexOf(">", start) + 1, end > 0 ? html.lastIndexOf("<", end) : main > 0 ? main : undefined);
}

/**
 * Städtische Museen Hanau. There is no object database online (the brochure of 2026 announces a "Digitale
 * Sammlung", no address found on 2027-01-01), so this is the site's own full-text search: some 350 articles
 * "Objekt der Woche" about objects and Hanau families, exhibitions, texts on the collection.
 */
export const hanauAdapter: ArchiveAdapter = {
  id: "hanau",
  label: "Museen Hanau (Objekt der Woche, Ausstellungen)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const offset = Number(q.cursor) || 0;
    const pageStart = Math.floor(offset / PAGE_SIZE) * PAGE_SIZE;
    const params = new URLSearchParams({ q: term, ...(pageStart ? { start: String(pageStart) } : {}) });
    const { total, hits } = parseHanauList(await fetchText(`${HANAU_SITE}/suche?${params}`, ctx.signal));
    // Past the end the site shows the last page again.
    const shown = offset < total ? hits.slice(offset - pageStart, offset - pageStart + q.limit) : [];
    const next = offset + shown.length;
    return {
      records: shown.map((h) => hanauRecord(h, term)),
      total,
      cursor: shown.length && next < total ? String(next) : undefined,
    };
  },
};
