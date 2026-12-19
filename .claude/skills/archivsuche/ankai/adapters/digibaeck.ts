import { USER_AGENT } from "../lib/http.ts";
import { availability, mapPnx, primoQuery, type PnxResponse } from "../lib/primo.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const BASE = "https://search.cjh.org/primo_library/libweb/webservices/rest";

/**
 * DigiBaeck, the digitized collections of the Leo Baeck Institute (memoirs, family papers,
 * photographs, periodicals). There is no DigiBaeck site of its own any more: lbi.org links
 * each DigiBaeck group into the Center for Jewish History's Primo, scope `LBI`, narrowed to
 * `online_resources`. That narrowing is what makes a hit DigiBaeck rather than the whole LBI
 * catalogue. The guest token is free and anonymous; the search page fetches it the same way.
 */
export const digibaeckAdapter: ArchiveAdapter = {
  id: "digibaeck",
  label: "DigiBaeck (Leo Baeck Institute, digitalisiert)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const headers = { "user-agent": USER_AGENT, accept: "application/json" };

    const jwtRes = await fetch(`${BASE}/v1/guestJwt/CJH?isGuest=true&lang=en_US&targetUrl=x&viewId=lbi`, {
      headers,
      signal: ctx.signal,
    });
    if (!jwtRes.ok) throw new Error(`digibaeck guest token -> HTTP ${jwtRes.status}`);
    const token = (await jwtRes.text()).replace(/"/g, "").trim();

    const offset = Number(q.cursor) || 0;
    const params = new URLSearchParams({
      inst: "CJH",
      vid: "lbi",
      scope: "LBI",
      tab: "default_tab",
      lang: "en_US",
      q: primoQuery([term]),
      qInclude: "facet_tlevel,exact,online_resources",
      limit: String(q.limit),
      offset: String(offset),
      sort: "rank",
      skipDelivery: "Y",
      pcAvailability: "true",
      getMore: "0",
    });
    const res = await fetch(`${BASE}/primo-explore/v1/pnxs?${params}`, {
      headers: { ...headers, authorization: `Bearer ${token}` },
      signal: ctx.signal,
    });
    if (!res.ok) throw new Error(`digibaeck -> HTTP ${res.status}`);
    const data = (await res.json()) as PnxResponse;
    const records = parseDigibaeck(data);
    const total = data.info?.total ?? records.length;
    const next = offset + (data.docs?.length ?? 0);
    return { records, total, cursor: next < total && records.length ? String(next) : undefined };
  },
};

export function parseDigibaeck(data: PnxResponse): ArchiveRecord[] {
  return (data.docs ?? [])
    .map((doc) =>
      mapPnx(doc, {
        source: "digibaeck",
        holdingInstitution: availability(doc).collection
          ? `Leo Baeck Institute, ${availability(doc).collection}`
          : "Leo Baeck Institute",
        reference: (d) => d.pnx.display?.lds03?.join(", ") || availability(d).shelfmark,
        landingUrl: (_d, id) => `https://links.cjh.org/primo/lbi/${id}`,
      }),
    )
    .filter((r): r is ArchiveRecord => r !== null);
}
