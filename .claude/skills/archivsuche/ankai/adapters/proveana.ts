import { fetchPage } from "../lib/fetch-page.ts";
import { excerpt } from "../lib/text.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const SITE = "https://www.proveana.de";
/** The search page shows 20 hits; `start` is the offset of the first. */
export const PROVEANA_PAGE = 20;

export const cleanHtml = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").replace(/ ([,.;:])/g, "$1").trim();

/** Total from "2978 Ergebnisse" (with or without a thousands dot). */
export function resultTotal(html: string): number | undefined {
  const m = /([\d.]+)\s+Ergebnis(?:se)?\b/.exec(html);
  return m ? Number(m[1]!.replace(/\./g, "")) : undefined;
}

/** Labelled inline fields of a hit ("Tätigkeit", "Schlagworte", "Beziehungen" …), in order. */
export function inlineFields(html: string): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  const re = /<div class="field__label">([\s\S]*?)<\/div>([\s\S]*?)(?=<div class="field__label">|<\/article>|$)/g;
  for (const m of html.matchAll(re)) {
    const items = [...m[2]!.matchAll(/<(?:li|div) class="(?:field__item[^"]*|search-highlighting__fragment)"[^>]*>([\s\S]*?)<\/(?:li|div)>/g)]
      .map((i) => cleanHtml(i[1]!))
      .filter(Boolean);
    const value = [...new Set(items.length ? items : [cleanHtml(m[2]!)])].join("; ");
    const label = cleanHtml(m[1]!);
    if (label && value && label !== "Forschungskontext") out.push({ label, value });
  }
  return out;
}

export function parseProveana(html: string): ArchiveRecord[] {
  const articles = [...html.matchAll(/<article[^>]*class="search-result[^"]*"[^>]*>([\s\S]*?)<\/article>/g)].map((m) => m[1]!);
  return articles.flatMap((a) => {
    const link = /<a class="search-result__link" href="([^"?]+)[^"]*">([\s\S]*?)<\/a>/.exec(a);
    if (!link) return [];
    const path = decodeEntities(link[1]!);
    const context = /<div class="color-label-bar__label visually-hidden">Forschungskontext<\/div>([\s\S]*?)<\/div><\/div>/.exec(a);
    const type = /<div class="inline"><div class="field field--label-hidden">([\s\S]*?)<\/div>/.exec(a);
    // The line after the type is the life span of a person or the date of an event.
    const dated = /<div class="inline">[\s\S]*?<\/div><\/div>\s*<div class="field field--label-hidden">([\s\S]*?)<\/div>/.exec(a);
    const date = dated ? cleanHtml(dated[1]!) : undefined;
    const fields = inlineFields(a.slice(link.index));
    const bio = fields.find((f) => /Biografische Angaben|Beschreibung/.test(f.label));
    const facts = fields.filter((f) => f !== bio);
    const kind = type ? cleanHtml(type[1]!) : undefined;
    const hasDate = !!date && /\d/.test(date);
    // A person's line is a life span, not a dating of the entry.
    if (hasDate && kind === "Person") facts.unshift({ label: "Lebensdaten", value: date! });
    if (context) facts.unshift({ label: "Forschungskontext", value: cleanHtml(context[1]!) });
    return [
      {
        source: "proveana",
        sourceId: path.split("/").pop()!,
        title: cleanHtml(link[2]!),
        role: "unknown",
        date: hasDate && kind !== "Person" ? date : undefined,
        documentType: kind,
        holdingInstitution: "Proveana (Deutsches Zentrum Kulturgutverluste)",
        landingUrl: SITE + path,
        preview: bio ? excerpt(bio.value) : undefined,
        facts: facts.length ? facts : undefined,
      },
    ];
  });
}

/**
 * Proveana, the provenance research database of the German Lost Art Foundation: people,
 * corporate bodies, collections, events, archival records and objects. No API; the search page
 * stands behind Anubis, a proof-of-work wall that any browser passes, so it is read through
 * FlareSolverr's browser (`fetchPage`). One request per search, the result page only, no entry
 * pages: it is the search Ann-Kathrin would do herself. Its `robots.txt` bars `/search`, not the
 * German `/de/suche` this uses (owner's decision, 2026-12-31). A wall that does not give way is
 * a refusal (`unreachable`), never "no hits".
 */
export const proveanaAdapter: ArchiveAdapter = {
  id: "proveana",
  label: "Proveana (Provenienzforschung: Personen, Sammlungen, Ereignisse, Objekte)",
  role: "records",
  minTimeoutMs: 60_000,

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const offset = Number(q.cursor) || 0;
    const url = new URL(`${SITE}/de/suche`);
    url.searchParams.set("term", term);
    if (offset) url.searchParams.set("start", String(offset));
    const page = await fetchPage(url.toString(), ctx, "Proveana");
    const total = resultTotal(page.text);
    const all = parseProveana(page.text);
    if (total === undefined && !all.length && !/Keine Ergebnisse|keine Treffer/i.test(page.text))
      throw new Error("Proveana: Ergebnisseite ohne Trefferzahl (Aufbau geändert?)");
    const records = all.slice(0, Math.min(q.limit, PROVEANA_PAGE));
    const next = offset + records.length;
    return { records, total: total ?? 0, cursor: total && next < total && records.length ? String(next) : undefined, route: page.route };
  },
};
