import { fetchPage } from "../lib/fetch-page.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const JMBERLIN_SITE = "https://objekte.jmberlin.de";
export const JMBERLIN_PAGE = 20;

const clean = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").replace(/ ([,.;:)])/g, "$1").trim();
const listItems = (html: string) => [...html.matchAll(/<li class="attr--list-item">([\s\S]*?)<\/li>/g)].map((m) => clean(m[1]!).replace(/;$/, "")).filter(Boolean);

export function jmberlinTotal(html: string): number | undefined {
  const hits = /class="search-section--hits">\s*([\d.]+)\s*Treffer/.exec(html)?.[1];
  return hits === undefined ? undefined : Number(hits.replace(/\./g, ""));
}

export function parseJmberlin(html: string): ArchiveRecord[] {
  return html
    .split(/(?=<li class="searchresult--list--item")/)
    .slice(1)
    .flatMap((item): ArchiveRecord[] => {
      const path = /href="(\/g(object|person)\/([\w-]+))/.exec(/<a class="searchresult--title"[^>]*>/i.exec(item)?.[0] ?? "");
      const title = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(item)?.[1];
      if (!path || !title) return [];
      const [before, after = ""] = item.split(/<\/h2>/);
      const lists = [...after.matchAll(/<label class="attr--label">([^<]*)<\/label>\s*<ul[^>]*>([\s\S]*?)<\/ul>/g)];
      const makers = listItems(before!);
      const facts = [
        ...(makers.length ? [{ label: "Beteiligt", value: makers.join("; ") }] : []),
        ...lists.map(([, label, list]) => ({ label: clean(label!).replace(/:$/, ""), value: listItems(list!).join("; ") })),
      ].filter((f) => f.value);
      // Technique, place and date in one line without labels ("Papier, Tinte, Berlin 18. September 1941").
      const origin = clean(/<p class="attr[^"]*">([\s\S]*?)<\/p>/.exec(after)?.[1] ?? "");
      const date = /(?:(?:ca\.|um|vor|nach)\s)?(?:(?:\d{1,2}\.\s)?\p{Lu}\p{L}+\s(?=\d{4}))?\d{4}(?:\s*[-–]\s*\d{4})?$/u.exec(origin)?.[0];
      const when = date && /^\p{Lu}/u.test(date) && !/^(?:Jan|Feb|März|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez)/.test(date) ? date.replace(/^\S+\s/, "") : date;
      if (origin && origin !== when) facts.unshift({ label: "Technik, Ort, Datierung", value: origin });
      const inventory = /Inv\.-Nr\.:\s*([^<]+)/.exec(before!)?.[1];
      return [
        {
          source: "jmberlin",
          sourceId: path[3]!,
          title: clean(title),
          role: "unknown",
          date: when,
          documentType: path[2] === "person" ? "Person oder Organisation" : "Sammlungsobjekt",
          holdingInstitution: "Jüdisches Museum Berlin",
          reference: inventory ? `Inv. ${clean(inventory)}` : undefined,
          landingUrl: JMBERLIN_SITE + path[1],
          facts: facts.length ? facts : undefined,
        },
      ];
    });
}

/** One object page: every labelled field, and the free text below them. */
export function jmberlinText(html: string): { title?: string; text: string } {
  const title = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1];
  const start = html.indexOf('class="details--header"');
  if (!title || start < 0) throw new Error("Jüdisches Museum Berlin: kein Objekt auf dieser Seite (Aufbau geändert?)");
  const details = html.slice(start).split(/<hr class="comments--hr"|<footer/)[0]!;
  const lines = details
    .split(/(?=<div class="(?:attr attr-details|attr-details|details_attr)")/)
    .slice(1)
    .map((field) => {
      const label = /<label class="attr--label">([^<]*)<\/label>/.exec(field)?.[1];
      const value = listItems(field).join("; ") || clean(field.replace(/<label[\s\S]*?<\/label>/, ""));
      return value && (label ? `${clean(label)} ${value}` : value);
    });
  return { title: clean(title), text: lines.filter(Boolean).join("\n") };
}

/**
 * Jüdisches Museum Berlin, "Sammlung online": 87,500 objects, photographs and family papers. The
 * search is behind Anubis, so its result page is read through FlareSolverr's browser on the same
 * terms as Proveana: one request per search, no object pages except a chosen one (`seite`). Its
 * `robots.txt` does not bar `/Suche` (2027-01-01).
 */
export const jmberlinAdapter: ArchiveAdapter = {
  id: "jmberlin",
  label: "Jüdisches Museum Berlin, Sammlung online",
  role: "records",
  minTimeoutMs: 90_000,

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const offset = Number(q.cursor) || 0;
    const url = new URL(`${JMBERLIN_SITE}/Suche`);
    url.searchParams.set("q", term);
    const pageNumber = Math.floor(offset / JMBERLIN_PAGE) + 1;
    if (pageNumber > 1) url.searchParams.set("page", String(pageNumber));
    const page = await fetchPage(url.toString(), ctx, "Jüdisches Museum Berlin");
    const total = jmberlinTotal(page.text);
    const all = parseJmberlin(page.text);
    if (total === undefined || (total > offset && !all.length)) throw new Error("Jüdisches Museum Berlin: Ergebnisseite ohne Trefferzahl oder Treffer (Aufbau geändert?)");
    const start = offset % JMBERLIN_PAGE;
    const records = all.slice(start, start + q.limit);
    const next = offset + records.length;
    return { records, total, cursor: records.length && next < total ? String(next) : undefined, route: page.route };
  },
};
