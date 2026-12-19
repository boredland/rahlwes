import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const SITE = "https://sammlung.juedischesmuseum.de";
const SEARCH = `${SITE}/suche-in-der-sammlung-des-jüdischen-museums-frankfurt/`;

/**
 * Jewish Museum Frankfurt — collection (objects: posters, documents, ritual objects, art…).
 * No JSON API; the search page server-renders result cards. We fetch the search HTML directly
 * (works from a datacenter IP) and parse the `/objekt/<slug>/` cards (title + creator).
 * Complements the Shoah *biography* database with the museum's *material* holdings.
 */
export const jmfCollectionAdapter: ArchiveAdapter = {
  id: "jmf-collection",
  label: "Jüdisches Museum Frankfurt (Sammlung)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };

    // The search shows twelve results a page. Until 2026-12-19 only the first page was read
    // and its card count reported as the total: "Frank" has 121 results, it showed 12.
    const page = q.cursor ? Math.max(1, Number(q.cursor)) : 1;
    const url = new URL(SEARCH);
    url.searchParams.set("search", term);
    if (page > 1) url.searchParams.set("page", String(page));
    const res = await fetch(url.toString(), {
      headers: { "user-agent": "Mozilla/5.0", accept: "text/html" },
      signal: ctx.signal,
    });
    if (!res.ok) throw new Error(`jmf-collection -> HTTP ${res.status}`);

    const html = await res.text();
    const total = resultCount(html);
    // With nothing found the page says "0 Resultate" and then shows the collection's highlights
    // as cards; read as hits, they were the same 12 objects for every unknown name (2026-12-19).
    if (total === 0) return { records: [], total: 0 };
    if (total === undefined) throw new Error("jmf-collection: result count not found on the search page");
    const records = parseCollectionResults(html);
    const hasNext = html.includes(`page=${page + 1}"`) || html.includes(`page=${page + 1}&`);
    return { records, total, cursor: hasNext ? String(page + 1) : undefined };
  },
};

/**
 * The page's own count ("121 Resultate"), over objects, biographies and stories alike, or
 * undefined when the page no longer shows one.
 */
export function resultCount(html: string): number | undefined {
  const m = /search-results__total-results[\s\S]{0,200}?(\d[\d.]*)\s*Resultate?/.exec(html);
  return m ? Number(m[1]!.replace(/\./g, "")) : undefined;
}

/** Parse the server-rendered object cards. Each is an `<a href=".../objekt/<slug>/">` block
 * containing `.object-card__title` and `.object-card__name` (creator). Deduped by slug. */
export function parseCollectionResults(html: string): ArchiveRecord[] {
  const records: ArchiveRecord[] = [];
  const seen = new Set<string>();
  const anchor = /<a\b[^>]*href="([^"]*\/objekt\/([^"/]+)\/?)"[^>]*>([\s\S]*?)<\/a>/g;

  for (const m of html.matchAll(anchor)) {
    const href = m[1]!;
    const slug = m[2]!;
    const inner = m[3]!;
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    const title = classText(inner, "object-card__title");
    const creator = classText(inner, "object-card__name");
    if (!title) continue;
    records.push({
      source: "jmf-collection",
      sourceId: slug,
      title,
      personName: creator || undefined,
      role: "unknown",
      documentType: "Sammlungsobjekt",
      holdingInstitution: "Jüdisches Museum Frankfurt",
      landingUrl: href.startsWith("http") ? href : `${SITE}/objekt/${slug}/`,
      preview: creator || undefined,
    });
  }
  // Biographies and stories are cards of their own (`/geschichten/<slug>/`), and for a
  // person they are often the better hit: "Die Franks - Eine Familie aus Frankfurt".
  const card = /<a class="card search-results__card" href="([^"]*\/geschichten\/([^"/]+)\/?)"[^>]*>([\s\S]*?)<\/a>/g;
  for (const m of html.matchAll(card)) {
    const slug = `geschichten/${m[2]!}`;
    if (seen.has(slug)) continue;
    seen.add(slug);
    const title = classText(m[3]!, "card__title");
    if (!title) continue;
    const kind = classText(m[3]!, "card__type") ?? "Geschichte";
    records.push({
      source: "jmf-collection",
      sourceId: slug,
      title,
      role: "unknown",
      documentType: kind,
      holdingInstitution: "Jüdisches Museum Frankfurt",
      landingUrl: m[1]!.startsWith("http") ? m[1]! : `${SITE}/${slug}/`,
    });
  }
  return records;
}

/** Text content following the first element carrying `class="…<cls>…"`, tags stripped. */
function classText(html: string, cls: string): string | undefined {
  const m = new RegExp(`class="[^"]*${cls}[^"]*"[^>]*>([\\s\\S]*?)<`, "i").exec(html);
  if (!m) return undefined;
  const text = decodeEntities(m[1]!.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  return text || undefined;
}
