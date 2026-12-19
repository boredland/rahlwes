import { fetchPage, jsonFromPage } from "../lib/fetch-page.ts";
import { guessHebrew, isHebrew } from "../lib/hebrew.ts";
import { availability, mapPnx, primoQuery, type PnxResponse } from "../lib/primo.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const API = "https://merhav.nli.org.il/primo_library/libweb/webservices/rest/primo-explore/v1/pnxs";

/**
 * National Library of Israel: catalogue, archives and digitized collections, all in one Primo
 * (`merhav.nli.org.il`, view `NLI`). The documented API (api.nli.org.il) wants a key; the
 * search page's own endpoint does not, but sits behind a browser check that only FlareSolverr
 * gets through (checked 2026-12-19), so a search takes 10 to 20 s.
 *
 * The name is searched in Latin letters OR in Hebrew: the spelling given with `--hebraeisch`,
 * else up to three guessed ones (`lib/hebrew.ts`). A hit found only by a guess says so.
 */
export const nliAdapter: ArchiveAdapter = {
  id: "nli",
  label: "National Library of Israel",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const hebrew = q.hebrewNames ?? guessHebrew(term);
    const offset = Number(q.cursor) || 0;
    const params = new URLSearchParams({
      inst: "NNL",
      vid: "NLI",
      scope: "Local",
      tab: "default_tab",
      lang: "iw_IL",
      mode: "advanced",
      q: primoQuery([term, ...hebrew]),
      limit: String(q.limit),
      offset: String(offset),
      sort: "rank",
      skipDelivery: "Y",
      pcAvailability: "true",
      getMore: "0",
    });
    const page = await fetchPage(`${API}?${params}`, ctx, "National Library of Israel");
    const data = jsonFromPage<PnxResponse>(page.text);
    const records = parseNli(data, term, q.hebrewGiven ? [] : hebrew);
    const total = data.info?.total ?? records.length;
    const next = offset + (data.docs?.length ?? 0);
    return {
      records,
      total,
      cursor: next < total && records.length ? String(next) : undefined,
      route: page.route,
    };
  },
};

const fold = (s: string) =>
  s.toLowerCase().replace(/ß/g, "ss").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** `guessed`: spellings that came from the guess; a hit that matches only those is marked. */
export function parseNli(data: PnxResponse, name: string, guessed: string[]): ArchiveRecord[] {
  const latin = fold(name).match(/[\p{L}\p{N}]+/gu)?.filter((t) => t.length > 1) ?? [];
  return (data.docs ?? [])
    .map((doc) => {
      const record = mapPnx(doc, {
        source: "nli",
        holdingInstitution: "National Library of Israel",
        reference: (d) => d.pnx.display?.lds17?.[0] ?? availability(d).shelfmark,
        landingUrl: (d, id) => {
          // `books` redirects to the record's own section (archives, images, …).
          const nliId = d.pnx.display?.lds100?.[0];
          return nliId
            ? `https://www.nli.org.il/en/books/${encodeURIComponent(nliId)}/NLI`
            : `https://merhav.nli.org.il/primo-explore/fulldisplay?docid=${encodeURIComponent(id)}&context=L&vid=NLI`;
        },
      });
      if (!record || !guessed.length) return record;
      const text = [record.title, record.personName, record.preview].filter(Boolean).join(" ");
      const latinHit = latin.length > 0 && latin.some((t) => fold(text).includes(t));
      const guess = guessed.find((g) => g.split(" ").some((w) => w.length > 1 && text.includes(w)));
      if (!latinHit && guess && isHebrew(text)) record.guessedFrom = guess;
      return record;
    })
    .filter((r): r is ArchiveRecord => r !== null);
}
