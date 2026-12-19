import { fetchJson } from "../lib/http.ts";
import { excerpt } from "../lib/text.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const SITE = "https://archive.org";
export const MEDIA_TYPES = ["texts", "image", "audio", "movies"] as const;

/** The name as typed, plus its spelling without umlauts (Müller → Mueller), as a phrase. */
export function iaPhrases(name: string): string[] {
  const plain = name.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/Ä/g, "Ae")
    .replace(/Ö/g, "Oe").replace(/Ü/g, "Ue").replace(/ß/g, "ss");
  return [...new Set([name, plain])].map((n) => `"${n.replace(/"/g, "")}"`);
}

const list = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

interface AdvancedDoc {
  identifier: string;
  title?: string | string[];
  year?: string | number;
  date?: string;
  mediatype?: string;
  collection?: string | string[];
  creator?: string | string[];
  description?: string | string[];
}

/**
 * Internet Archive, catalogue data (title, creator, subject) of every item, via
 * the Advanced Search API. Free, no key. `--mediatyp` narrows it to texts, image, audio or
 * movies. The full text of scanned books is a second source, `ia-volltext`.
 */
export const internetArchiveAdapter: ArchiveAdapter = {
  id: "internetarchive",
  label: "Internet Archive (Katalog)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const page = Number(q.cursor) || 1;
    const url = new URL(`${SITE}/advancedsearch.php`);
    // Title, creator and subject only: with the description searched too, "Rothschild"
    // brought conspiracy videos that merely mention the name in their blurb to the top
    // (2026-12-19). Collections are lists of items, not items.
    const phrases = iaPhrases(term).join(" OR ");
    let query = `(title:(${phrases}) OR creator:(${phrases}) OR subject:(${phrases})) AND -mediatype:collection`;
    if (q.mediaType) query += ` AND mediatype:(${q.mediaType})`;
    url.searchParams.set("q", query);
    for (const f of ["identifier", "title", "year", "date", "mediatype", "collection", "creator", "description"]) {
      url.searchParams.append("fl[]", f);
    }
    url.searchParams.set("rows", String(q.limit));
    url.searchParams.set("page", String(page));
    url.searchParams.set("output", "json");
    const data = await fetchJson<{ response?: { numFound?: number; docs?: AdvancedDoc[] } }>(url.toString(), {}, ctx.signal);
    if (!data.response) throw new Error("internetarchive: answer without response");
    const records = parseAdvancedSearch(data.response.docs ?? []);
    const total = data.response.numFound ?? records.length;
    return { records, total, cursor: page * q.limit < total && records.length ? String(page + 1) : undefined };
  },
};

export function parseAdvancedSearch(docs: AdvancedDoc[]): ArchiveRecord[] {
  return docs.map((d) => {
    const description = list(d.description).join(" ").replace(/<[^>]+>/g, " ");
    const creator = list(d.creator).join("; ");
    return {
      source: "internetarchive",
      sourceId: d.identifier,
      title: list(d.title)[0] ?? d.identifier,
      personName: creator || undefined,
      role: "unknown",
      date: d.year !== undefined ? String(d.year) : d.date?.slice(0, 10),
      documentType: d.mediatype,
      holdingInstitution: list(d.collection).length ? `Internet Archive, Sammlung ${list(d.collection).join(", ")}` : "Internet Archive",
      reference: d.identifier,
      landingUrl: `${SITE}/details/${encodeURIComponent(d.identifier)}`,
      preview: description ? excerpt(description) : undefined,
    };
  });
}

interface FtsHit {
  fields: {
    identifier: string;
    title?: string;
    year?: number;
    date?: string;
    mediatype?: string;
    collection?: string[];
    creator?: string[];
    page_num?: number;
    __href__?: string;
  };
  highlight?: { text?: string[] };
}

/**
 * Internet Archive, full text of scanned texts (OCR), via the search page's own backend
 * (`service_backend=fts`). It finds a name inside a book, not only in its catalogue entry;
 * the excerpt is the OCR text around the hit, with its reading errors.
 */
export const internetArchiveFullTextAdapter: ArchiveAdapter = {
  id: "ia-volltext",
  label: "Internet Archive (Volltext in Texten)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const page = Number(q.cursor) || 1;
    const url = new URL(`${SITE}/services/search/beta/page_production/`);
    url.searchParams.set("user_query", iaPhrases(term).join(" OR "));
    url.searchParams.set("service_backend", "fts");
    url.searchParams.set("hits_per_page", String(q.limit));
    url.searchParams.set("page", String(page));
    const data = await fetchJson<{
      response?: { header?: { succeeded?: boolean }; body?: { hits?: { total?: number; hits?: FtsHit[] } } };
    }>(url.toString(), {}, ctx.signal);
    if (!data.response?.header?.succeeded || !data.response.body?.hits) {
      throw new Error("ia-volltext: the full-text search did not succeed");
    }
    const hits = data.response.body.hits;
    const records = parseFullText(hits.hits ?? []);
    const total = hits.total ?? records.length;
    return { records, total, cursor: page * q.limit < total && records.length ? String(page + 1) : undefined };
  },
};

export function parseFullText(hits: FtsHit[]): ArchiveRecord[] {
  return hits.map(({ fields: f, highlight }) => {
    const snippet = (highlight?.text ?? []).slice(0, 2).join(" … ").replace(/\{\{\{|\}\}\}/g, "");
    return {
      source: "ia-volltext",
      sourceId: f.identifier,
      title: f.title ?? f.identifier,
      personName: f.creator?.join("; ") || undefined,
      role: "unknown",
      date: f.year !== undefined ? String(f.year) : f.date?.slice(0, 10),
      documentType: f.mediatype ? `${f.mediatype}, Volltext-Treffer` : "Volltext-Treffer",
      holdingInstitution: f.collection?.length ? `Internet Archive, Sammlung ${f.collection.join(", ")}` : "Internet Archive",
      reference: f.identifier,
      landingUrl: f.__href__ ? new URL(f.__href__, SITE).toString() : `${SITE}/details/${encodeURIComponent(f.identifier)}`,
      preview: snippet ? excerpt(snippet) : undefined,
    };
  });
}
