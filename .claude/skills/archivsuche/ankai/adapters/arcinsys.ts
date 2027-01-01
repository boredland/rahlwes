import { parseArcinsysDetail, roleHintFromContext } from "../lib/arcinsys-parse.ts";
import { decodeEntities } from "../lib/xml.ts";
import { WebSession } from "../lib/transport.ts";
import { SourceUnavailable } from "../lib/unavailable.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

/**
 * Arcinsys, queried the way its own result page does (captured 2026-12-19):
 *
 * 1. GET simpleSearch_search.action?filter.searchTerm=… redirects to
 *    search_showSearchResult.action?executionId=… and sets JSESSIONID. Without hits it
 *    redirects back to simpleSearch.action with an `actionMessage` instead.
 * 2. GET search_getFacetTreeJson.action?executionId=… gives the root node of the result
 *    tree, `r0_0_<total>` ("Alle Treffer (876)").
 * 3. POST search_doSearch.action?executionId=…&nodeId=<root> with the DataTables state
 *    (`start`, `length`) and the page's `_csrf` token returns JSON rows and
 *    `recordsTotal`, so paging is real rather than the first ten rendered rows.
 *
 * Until then this went through the fetch-proxy's headless browser and parsed the rendered
 * table, which only ever showed the first page.
 *
 * Hessen, Niedersachsen (with Bremen) and Schleswig-Holstein run the same software on separate servers with
 * separate holdings, so each is a source of its own.
 */
interface ArcinsysSite {
  id: string;
  label: string;
  origin: string;
}
const COLUMNS = [
  "columnKeyItemType",
  "columnKeySignatur",
  "columnKeyBezeichnung",
  "columnKeyLaufzeit",
  "columnKeyInfoIcons",
  "columnKeyPreviewImage",
  "columnKeyActions",
];

interface ArcinsysRow {
  DT_RowId?: string;
  columnKeySignatur?: string;
  columnKeyBezeichnung?: string;
  columnKeyLaufzeit?: string;
  columnKeyItemType?: { imgAlt?: string };
}

const createArcinsysAdapter = ({ id: source, label, origin }: ArcinsysSite): ArchiveAdapter => ({
  id: source,
  label,
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const web = new WebSession(ctx, "Arcinsys", { proxyUsable: false });

    const start = new URL(`${origin}/arcinsys/simpleSearch_search.action`);
    start.searchParams.set("filter.searchTerm", term);
    start.searchParams.set("filter.selectedSearchArea", "ALL_ARCHIVES");
    const page = await web.fetch(start.toString());
    if (page.status !== 200) throw new SourceUnavailable("unreachable", `Arcinsys search: HTTP ${page.status}`);

    const executionId = /executionId=([A-Za-z0-9]+)/.exec(page.url)?.[1];
    if (!page.url.includes("search_showSearchResult") || !executionId) {
      if (page.text.includes('class="actionMessage"')) return { records: [], total: 0 };
      throw new SourceUnavailable("unreachable", "Arcinsys returned neither results nor a message (layout changed?)");
    }
    const csrf = /name="_csrf" content="([^"]+)"/.exec(page.text)?.[1];
    if (!csrf) throw new SourceUnavailable("unreachable", "Arcinsys result page has no _csrf token (layout changed?)");

    const tree = await web.fetch(`${origin}/arcinsys/search_getFacetTreeJson.action?executionId=${executionId}&id=`);
    const root = parseJson<{ id?: string }[]>(tree.text)?.[0]?.id;
    if (!root) throw new SourceUnavailable("unreachable", "Arcinsys result tree has no root node");

    const offset = q.cursor ? Number(q.cursor) : 0;
    const state = {
      draw: 1,
      columns: COLUMNS.map((c) => ({ data: c, name: c, searchable: true, orderable: false, search: { value: "", regex: false } })),
      order: [],
      start: offset,
      length: q.limit,
      search: { value: "", regex: false },
      selectedRowIdsPerPage: [],
    };
    const rows = await web.fetch(`${origin}/arcinsys/search_doSearch.action?executionId=${executionId}&nodeId=${root}`, {
      method: "POST",
      body: new URLSearchParams({ tableStateJson: JSON.stringify(state), _csrf: csrf }).toString(),
      headers: { "content-type": "application/x-www-form-urlencoded; charset=UTF-8", "x-requested-with": "XMLHttpRequest" },
    });
    const data = parseJson<{ data?: ArcinsysRow[]; recordsTotal?: number }>(rows.text);
    if (!data || !Array.isArray(data.data)) {
      throw new SourceUnavailable("unreachable", `Arcinsys result rows: HTTP ${rows.status}, no JSON list`);
    }

    const records = data.data.filter((r) => r.DT_RowId).map((row) => toRecord(row, source, origin));
    const total = data.recordsTotal ?? records.length;
    const next = offset + records.length;
    return { records, total, cursor: records.length && next < total ? String(next) : undefined, route: web.route };
  },

  async getRecord(id: string, ctx: Ctx): Promise<ArchiveRecord | null> {
    const detailId = /^[a-z]/.test(id) ? id : `v${id}`;
    const url = `${origin}/arcinsys/detailAction?detailid=${detailId}`;
    const page = await new WebSession(ctx, "Arcinsys", { proxyUsable: false }).fetch(url);
    if (page.status !== 200) return null;
    const record = parseArcinsysDetail(page.text, url, id);
    return record && { ...record, source };
  },
});

export const arcinsysAdapter = createArcinsysAdapter({
  id: "arcinsys",
  label: "Arcinsys (HE)",
  origin: "https://arcinsys.hessen.de",
});

export const arcinsysNiAdapter = createArcinsysAdapter({
  id: "arcinsys-ni",
  label: "Arcinsys (NI, HB)",
  origin: "https://www.arcinsys.niedersachsen.de",
});

function parseJson<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

const clean = (value: string | undefined) => (value ? decodeEntities(value).replace(/\s+/g, " ").trim() : "");

/** Arcinsys renders person entries as "Surname, Given": a comma with letters on both sides. */
function looksLikePersonName(text: string): boolean {
  return /^[^,]+,\s+\S/.test(text) && !/\d{4}/.test(text);
}

function toRecord(row: ArcinsysRow, source: string, origin: string): ArchiveRecord {
  const id = row.DT_RowId!;
  const signature = clean(row.columnKeySignatur);
  const title = clean(row.columnKeyBezeichnung);
  const laufzeit = clean(row.columnKeyLaufzeit);
  return {
    source,
    sourceId: id,
    title: title || signature || undefined,
    personName: looksLikePersonName(title) ? title : undefined,
    role: roleHintFromContext(`${signature} ${title}`),
    documentType: clean(row.columnKeyItemType?.imgAlt) || "Verzeichnungseinheit",
    reference: signature || undefined,
    // A signature starts with the holding archive's short name ("HHStAW, 518, 1234").
    holdingInstitution: signature.split(",")[0]?.trim() || undefined,
    // `detailAction?detailid=` is the permalink for every kind of row (v, g, b …).
    landingUrl: `${origin}/arcinsys/detailAction?detailid=${id}`,
    preview: [signature, laufzeit].filter(Boolean).join(" · ") || undefined,
    accessNote: laufzeit ? `Laufzeit: ${laufzeit}` : undefined,
  };
}

export const arcinsysShAdapter = createArcinsysAdapter({
  id: "arcinsys-sh",
  label: "Arcinsys (SH, MV)",
  origin: "https://arcinsys.schleswig-holstein.de",
});
