import { decodeCsv, gedenkbuchRows } from "../lib/gedenkbuch.ts";
import type { RecordRow } from "../lib/store.ts";
import { toRecord } from "../lib/store.ts";
import { WebSession } from "../lib/transport.ts";
import { SourceUnavailable } from "../lib/unavailable.ts";
import type { AdapterResult, ArchiveAdapter, Ctx, PersonQuery } from "../types.ts";

const BASE = "https://apps.bundesarchiv.de/gedenkbuch/";

/**
 * Above this many hits the CSV is not requested. The export is built on the server row by
 * row: 229 rows took 3 s, 44,430 took 8.5 min and one birth year (3,920) did not finish in
 * 10 min on 2026-12-19. A name that common needs a first name or another word.
 */
export const EXPORT_LIMIT = 2000;

/** What the Gedenkbuch's own name search answers for one set of terms. */
export interface GedenkbuchAnswer {
  total: number;
  rows: RecordRow[];
  route: string;
}

const viewState = (html: string) => html.match(/name="javax\.faces\.ViewState"[^>]*value="([^"]+)"/)?.[1];

/**
 * The simple name search, then its CSV export: three requests, the same a visitor makes.
 * The search ANDs its words over first names, surnames and names at birth and accepts `*`;
 * the export returns every hit with the entry's own link, which a results page shows only
 * ten at a time.
 *
 * Field names are read from the page, not hard-coded: JSF numbers them (`j_idt130`) and
 * renumbers them whenever the form changes.
 */
export async function queryGedenkbuch(terms: string, ctx: Ctx): Promise<GedenkbuchAnswer> {
  const web = new WebSession(ctx, "Gedenkbuch", { proxyUsable: false });
  const start = await web.fetch(BASE, { headers: { "accept-language": "de" } });
  const field = start.text.match(/name="(mainForm:[^"]*:searchTerm)"/)?.[1];
  const button = field?.replace(/searchTerm_field:searchTerm$/, "searchBtn");
  const state = viewState(start.text);
  if (start.status !== 200 || !field || !button || !state) {
    throw new SourceUnavailable("unreachable", `Gedenkbuch: search form not found (HTTP ${start.status})`);
  }

  const form = { "content-type": "application/x-www-form-urlencoded", "accept-language": "de" };
  const results = await web.fetch(BASE, {
    method: "POST",
    headers: form,
    body: new URLSearchParams({ mainForm: "mainForm", [field]: terms, [button]: "", "javax.faces.ViewState": state }).toString(),
  });
  const hits = results.text.match(/class="hits">\s*<strong>([\d.]+)<\/strong>/);
  if (!hits) {
    // No result list at all. The form with no `hits` block is what a search without
    // a match returns; anything else is a page we do not know.
    if (results.status === 200 && results.text.includes(field)) return { total: 0, rows: [], route: web.route };
    throw new SourceUnavailable("unreachable", `Gedenkbuch: unexpected answer to the search (HTTP ${results.status})`);
  }
  const total = Number(hits[1]!.replace(/\./g, ""));
  if (total > EXPORT_LIMIT) return { total, rows: [], route: web.route };

  const exported = await web.fetch(BASE, {
    method: "POST",
    headers: form,
    body: new URLSearchParams({
      mainForm: "mainForm",
      "mainForm:doExport": "als CSV exportieren",
      "javax.faces.ViewState": viewState(results.text) ?? state,
    }).toString(),
  });
  if (!/text\/csv/i.test(exported.headers.get("content-type") ?? "")) {
    throw new SourceUnavailable("unreachable", `Gedenkbuch: the CSV export answered ${exported.headers.get("content-type") ?? `HTTP ${exported.status}`}`);
  }
  return { total, rows: gedenkbuchRows(decodeCsv(exported.bytes)), route: web.route };
}

/**
 * The Bundesarchiv Gedenkbuch, asked live and kept.
 *
 * Until 2026-12-19 this read only a local copy filled by hand from CSV exports, which had
 * never been filled. A full copy cannot be fetched politely (see `EXPORT_LIMIT`, and
 * apps.bundesarchiv.de's robots.txt disallows crawling), so each search asks the
 * Gedenkbuch itself and adds what it returns to the copy. When the Gedenkbuch does not
 * answer, the copy answers instead and the output says so.
 */
export const gedenkbuchAdapter: ArchiveAdapter = {
  id: "gedenkbuch",
  label: "Bundesarchiv Gedenkbuch",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const terms = (q.name ?? "").trim();
    if (!terms) return { records: [] };
    const offset = q.cursor ? Number(q.cursor) : 0;

    let answer: GedenkbuchAnswer;
    try {
      answer = await queryGedenkbuch(terms, ctx);
    } catch (error) {
      const store = ctx.env.store;
      if (store.count("gedenkbuch") === 0) throw error;
      const { records, total } = store.search("gedenkbuch", terms, q.limit, offset);
      const next = offset + records.length;
      const why = error instanceof Error ? error.message : String(error);
      return { records, total, cursor: next < total ? String(next) : undefined, route: `lokale Kopie, live: ${why}` };
    }

    if (answer.total > answer.rows.length) {
      throw new SourceUnavailable(
        "unreachable",
        `Gedenkbuch: ${answer.total} entries match "${terms}", too many to export (limit ${EXPORT_LIMIT}); add a first name`,
      );
    }
    ctx.env.store.upsert?.(answer.rows, new Date().toISOString());
    const page = answer.rows.slice(offset, offset + q.limit);
    const next = offset + page.length;
    return {
      records: page.map(toRecord),
      total: answer.rows.length,
      cursor: next < answer.rows.length ? String(next) : undefined,
      route: answer.route === "direkt" ? undefined : answer.route,
    };
  },
};
