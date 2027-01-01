import { USER_AGENT } from "../lib/http.ts";
import { excerpt } from "../lib/text.ts";
import { iaPhrases } from "./internet-archive.ts";
import { SourceUnavailable } from "../lib/unavailable.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const API = "https://api.europeana.eu/record/v2/search.json";

export interface EuropeanaItem {
  id: string;
  title?: string[];
  type?: string;
  year?: string[];
  dataProvider?: string[];
  country?: string[];
  dcCreator?: string[];
  dcDescription?: string[];
  edmIsShownAt?: string[];
  edmPreview?: string[];
  edmTimespanLabel?: { def?: string }[];
  rights?: string[];
}

const TYPES: Record<string, string> = {
  IMAGE: "Bild",
  TEXT: "Text",
  SOUND: "Ton",
  VIDEO: "Film",
  "3D": "3D-Objekt",
};

/**
 * The name as one phrase, so "Anna Fleisch" does not match every Anna, in both spellings:
 * "Mueller" alone finds 10,282 items, "Müller" 153,815 (2026-12-31).
 */
export function europeanaQuery(name: string): string {
  const phrases = iaPhrases(name.replace(/\\/g, " ").trim());
  return phrases.length > 1 ? `(${phrases.join(" OR ")})` : phrases[0]!;
}

/**
 * Europeana, the European aggregator of museums, archives and libraries (the Leo Baeck
 * Institute's pictures come in through the Jewish Heritage Network, for instance). It needs
 * a free personal key, `EUROPEANA_KEY`; the public demo key is for trying the API, not for
 * use. Without a key the source is "not configured", never "no hits".
 */
export const europeanaAdapter: ArchiveAdapter = {
  id: "europeana",
  label: "Europeana (Museen, Archive, Bibliotheken in Europa)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const key = ctx.env.EUROPEANA_KEY;
    if (!key) throw new SourceUnavailable("not-configured", "Europeana: kein Schlüssel (EUROPEANA_KEY)");
    const offset = Number(q.cursor) || 0;
    const url = new URL(API);
    url.searchParams.set("query", europeanaQuery(term));
    url.searchParams.set("rows", String(Math.min(q.limit, 100)));
    url.searchParams.set("start", String(offset + 1));
    url.searchParams.set("profile", "standard");
    url.searchParams.set("wskey", key);
    const res = await fetch(url, { signal: ctx.signal, headers: { "user-agent": USER_AGENT, accept: "application/json" } });
    // The key travels in the query string, so no message here may contain the URL.
    if (res.status === 401 || res.status === 403)
      throw new SourceUnavailable("not-configured", `Europeana: Schlüssel abgelehnt (HTTP ${res.status})`);
    if (!res.ok) throw new Error(`api.europeana.eu -> HTTP ${res.status}`);
    const data = (await res.json()) as { success?: boolean; totalResults?: number; items?: EuropeanaItem[]; error?: string };
    if (data.success === false) throw new Error(`Europeana: ${data.error ?? "Fehler"}`);
    const records = parseEuropeana(data.items ?? []);
    const total = data.totalResults ?? records.length;
    const next = offset + records.length;
    // Europeana's basic pagination stops at 1,000 results.
    return { records, total, cursor: next < total && next < 1000 && records.length ? String(next) : undefined };
  },
};

export function parseEuropeana(items: EuropeanaItem[]): ArchiveRecord[] {
  return items.map((it) => {
    const facts: { label: string; value: string }[] = [];
    const shownAt = it.edmIsShownAt?.[0];
    if (it.dcCreator?.length) facts.push({ label: "Urheber", value: it.dcCreator.join("; ") });
    if (shownAt) facts.push({ label: "Beim Museum/Archiv", value: shownAt });
    if (it.country?.length) facts.push({ label: "Land", value: it.country.join(", ") });
    if (it.rights?.length) facts.push({ label: "Rechte", value: it.rights[0]! });
    const description = (it.dcDescription ?? []).join(" ").replace(/<[^>]+>/g, " ");
    return {
      source: "europeana",
      sourceId: it.id,
      title: it.title?.[0] ?? it.id,
      role: "unknown",
      date: it.year?.[0] ?? it.edmTimespanLabel?.[0]?.def,
      documentType: it.type ? (TYPES[it.type] ?? it.type) : undefined,
      holdingInstitution: it.dataProvider?.join(", "),
      reference: it.id,
      landingUrl: `https://www.europeana.eu/item${it.id}`,
      preview: description ? excerpt(description) : undefined,
      facts: facts.length ? facts : undefined,
      image: it.edmPreview?.[0] ? { url: it.edmPreview[0], rights: it.rights?.[0] } : undefined,
    };
  });
}
