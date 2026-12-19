import { fetchPage } from "../lib/fetch-page.ts";
import { isHebrew } from "../lib/hebrew.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const SITE = "https://www.imj.org.il";
const PAGE_SIZE = 20;

/**
 * The Israel Museum, Jerusalem: its online collection. The old collections.imj.org.il no
 * longer answers; the collection lives on www.imj.org.il, whose site search narrowed to
 * "Collections" (`/en/searchnew?key=…&type=1`) lists 20 objects a page with title and link,
 * nothing more (no date, no accession number, no total). A Radware check stands in front of
 * every page, so it goes through FlareSolverr.
 */
export const imjAdapter: ArchiveAdapter = {
  id: "imj",
  label: "Israel Museum, Jerusalem (Sammlung)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const page = Number(q.cursor) || 0;
    const url = new URL(`${SITE}/en/searchnew`);
    url.searchParams.set("key", term);
    url.searchParams.set("type", "1");
    if (page) url.searchParams.set("page", String(page));
    const res = await fetchPage(url.toString(), ctx, "Israel Museum");
    const all = parseImjResults(res.text);
    return {
      records: all.slice(0, q.limit),
      cursor: all.length >= PAGE_SIZE ? String(page + 1) : undefined,
      route: res.route,
    };
  },
};

/** Each hit is a `views-row` with an image and an `<h3><a href="/en/collections/<id>">`. */
export function parseImjResults(html: string): ArchiveRecord[] {
  const records: ArchiveRecord[] = [];
  const seen = new Set<string>();
  for (const row of html.split(/<div class="views-row\b/).slice(1)) {
    const link = /<h3>\s*<a href="(\/(?:en|he)\/collections\/([^"?#]+))"[^>]*>([\s\S]*?)<\/a>/.exec(row);
    if (!link) continue;
    const id = link[2]!;
    const title = decodeEntities(link[3]!.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    if (!title || seen.has(id)) continue;
    seen.add(id);
    const record: ArchiveRecord = {
      source: "imj",
      sourceId: id,
      title,
      role: "unknown",
      documentType: "Sammlungsobjekt",
      holdingInstitution: "Israel Museum, Jerusalem",
      landingUrl: `${SITE}${link[1]}`,
    };
    if (isHebrew(title)) record.original = { lang: "he", title };
    records.push(record);
  }
  return records;
}
