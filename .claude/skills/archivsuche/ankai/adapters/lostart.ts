import { fetchPage } from "../lib/fetch-page.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";
import { cleanHtml, resultTotal } from "./proveana.ts";

const SITE = "https://www.lostart.de";
export const LOSTART_PAGE = 20;

export function parseLostArt(html: string): ArchiveRecord[] {
  const items = html.split(/<li class="search-result-list__item/).slice(1);
  return items.flatMap((item) => {
    const url = /data-result-url="([^"?]+)/.exec(item);
    const title = /<h3[^>]*>\s*<a [^>]*>([\s\S]*?)<\/a>/.exec(item);
    if (!url || !title) return [];
    const path = decodeEntities(url[1]!);
    const kind = /field--name-field-report-type[^>]*>([\s\S]*?)<\/div>/.exec(item);
    const facts: { label: string; value: string }[] = [];
    for (const m of item.matchAll(/<div class="field__label">([\s\S]*?)<\/div>\s*<div class="field__item">([\s\S]*?)<\/div>/g)) {
      const label = cleanHtml(m[1]!);
      const value = cleanHtml(m[2]!);
      if (label && value) facts.push({ label, value });
    }
    const id = facts.find((f) => f.label === "Lost Art-ID")?.value ?? path.split("/").pop()!;
    const img = /<img[^>]*src="([^"]+)"/.exec(item);
    const objectType = facts.find((f) => f.label === "Objektart")?.value;
    return [
      {
        source: "lostart",
        sourceId: id,
        title: cleanHtml(title[1]!),
        role: "unknown",
        // "Suchmeldung" (someone looks for it) or "Fundmeldung" (someone holds it): the first
        // thing a provenance researcher needs to know about an entry.
        documentType: [kind ? cleanHtml(kind[1]!) : "", objectType ?? ""].filter(Boolean).join(", ") || undefined,
        holdingInstitution: "Lost Art-Datenbank (Deutsches Zentrum Kulturgutverluste)",
        reference: `Lost Art-ID ${id}`,
        landingUrl: SITE + path,
        facts: facts.filter((f) => f.label !== "Lost Art-ID" && f.label !== "Objektart"),
        image: img ? { url: new URL(decodeEntities(img[1]!), SITE).toString() } : undefined,
      },
    ];
  });
}

/**
 * Lost Art, the German Lost Art Foundation's register of search and found reports for cultural
 * property seized in the Nazi era or moved by the war. Same setup as Proveana (see there): no
 * API, Anubis in front, read through FlareSolverr's browser, one result page per search, no
 * entry pages. `robots.txt` bars `/search` and the CSV export, not `/de/suche`.
 */
export const lostArtAdapter: ArchiveAdapter = {
  id: "lostart",
  label: "Lost Art-Datenbank (Such- und Fundmeldungen)",
  role: "records",
  minTimeoutMs: 60_000,

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const offset = Number(q.cursor) || 0;
    const url = new URL(`${SITE}/de/suche`);
    url.searchParams.set("term", term);
    if (offset) url.searchParams.set("start", String(offset));
    const page = await fetchPage(url.toString(), ctx, "Lost Art");
    const total = resultTotal(page.text);
    const all = parseLostArt(page.text);
    if (total === undefined && !all.length && !/Keine Ergebnisse|keine Treffer/i.test(page.text))
      throw new Error("Lost Art: Ergebnisseite ohne Trefferzahl (Aufbau geändert?)");
    const records = all.slice(0, Math.min(q.limit, LOSTART_PAGE));
    const next = offset + records.length;
    return { records, total: total ?? 0, cursor: total && next < total && records.length ? String(next) : undefined, route: page.route };
  },
};
