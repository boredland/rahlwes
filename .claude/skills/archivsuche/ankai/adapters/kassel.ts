import { fetchText, USER_AGENT } from "../lib/http.ts";
import { tokenize } from "../lib/relevance.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const KASSEL_SITE = "https://datenbank.museum-kassel.de";
/** Fixed by the site. */
export const PAGE_SIZE = 24;
/** The list as "basic data with picture", sorted by relevance; the two numbers before the file name are page and order. */
const results = (page: number) => `${KASSEL_SITE}/0/0/0/0/0/${page}/100/suchergebnis.html`;

const clean = (html: string) =>
  decodeEntities(html.replace(/<br\s*\/?>/g, "; ").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .replace(/\s+([,;:.)])/g, "$1")
    .replace(/^[;\s]+|[;\s]+$/g, "");

export interface KasselHit {
  id: string;
  title: string;
  fields: Record<string, string>;
  image?: string;
}

export function parseKasselList(html: string): { total: number; hits: KasselHit[] } {
  const hits: KasselHit[] = [];
  for (const row of html.split("<td rowspan = '2'").slice(1)) {
    const link = /<a href = '\/(\d+)\/[^']*objekt\.html'[^>]*font-size: 1\.0em[^>]*>([\s\S]*?)<\/a>/.exec(row);
    if (!link) continue;
    const fields: Record<string, string> = {};
    for (const m of row.matchAll(/listendatenbezeichner'>([\s\S]*?)<\/span><\/td><td>([\s\S]*?)<\/td>/g)) {
      const value = clean(m[2]!);
      if (value) fields[clean(m[1]!).replace(/:$/, "")] = value;
    }
    const image = /<img src = '(\/standardbilderobjekte\/[^']+)'/.exec(row)?.[1];
    hits.push({ id: link[1]!, title: clean(link[2]!), fields, image: image && KASSEL_SITE + image });
  }
  const count = /insg(?:esamt|es\.)\s+([\d.]+)\s+Eintr/.exec(html)?.[1];
  if (count && hits.length) return { total: Number(count.replace(/\./g, "")), hits };
  if (!hits.length && html.includes("Suche blieb ohne Ergebnis")) return { total: 0, hits };
  throw new Error("Hessen Kassel Heritage: Ergebnisseite ohne Trefferliste (Seite geändert?)");
}

export function kasselRecord(h: KasselHit, name: string): ArchiveRecord {
  const { Sammlung: collection, "Inv. Nr.": reference, ...people } = h.fields;
  const shown = tokenize([h.title, ...Object.values(people)].join(" "));
  const visible = tokenize(name).every((w) => shown.some((s) => s.includes(w)));
  const facts = Object.entries(people).map(([label, value]) => ({ label, value }));
  if (!visible) facts.push({ label: "Fundstelle", value: "im Text der Objektseite (Provenienz, Katalogtext, Literatur …)" });
  return {
    source: "kassel",
    sourceId: h.id,
    title: h.title || `Objekt ${h.id}`,
    role: "unknown",
    holdingInstitution: ["Hessen Kassel Heritage", collection].filter(Boolean).join(", "),
    reference,
    landingUrl: `${KASSEL_SITE}/${h.id}/`,
    facts: facts.length ? facts : undefined,
    image: h.image ? { url: h.image } : undefined,
    matchedIn: visible ? undefined : "details",
  };
}

/** The object page: its table, then provenance, catalogue text, old inventories and literature. */
export function kasselText(html: string): { title?: string; text: string } {
  const start = html.indexOf('class = "datentabelle"');
  // An unknown number answers 200 with the frame alone.
  if (start < 0) throw new Error("Hessen Kassel Heritage: zu dieser Adresse gibt es kein Objekt.");
  const end = html.indexOf("Direkter Link", start);
  const body = html.slice(html.indexOf(">", start) + 1, end < 0 ? undefined : end);
  const title = /<h2>([\s\S]*?)<\/h2>/.exec(body)?.[1];
  const lines = body
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, " ")
    .replace(/<h2>[\s\S]*?<\/h2>/, "")
    // The source breaks lines anywhere; only its tags say where one ends.
    .replace(/\s+/g, " ")
    .replace(/<(?:br|\/tr|\/p|\/div)\b[^>]*>/g, "\n")
    .split("\n")
    .map(clean)
    .filter((l) => l && !/^[^:]+:$/.test(l));
  return { title: title ? clean(title) : undefined, text: lines.join("\n") };
}

/**
 * Hessen Kassel Heritage (until 2023 Museumslandschaft Hessen Kassel): the object database behind
 * all of its online catalogues; the separate ones (portraits, 19th-century painting …) show parts of it under
 * the same numbers. No API; this is the keyword search of its own page. It covers the whole object
 * page, provenance included. `robots.txt` bars only a honeypot.
 */
export const kasselAdapter: ArchiveAdapter = {
  id: "kassel",
  label: "Hessen Kassel Heritage, Objektdatenbank",
  role: "records",
  // A search takes 7 to 14 s alone and longer when the server is busy (2027-01-01).
  minTimeoutMs: 60_000,

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const offset = Number(q.cursor) || 0;
    const page = Math.floor(offset / PAGE_SIZE) + 1;
    const first = await fetch(`${results(0)}?${new URLSearchParams({ ssw: term, sswf: "alle", aktion: "stichwortsuche" })}`, {
      signal: ctx.signal,
      headers: { "user-agent": USER_AGENT },
    });
    if (!first.ok) throw new Error(`datenbank.museum-kassel.de -> HTTP ${first.status}`);
    let html = await first.text();
    let { total, hits } = parseKasselList(html);
    if (page > 1 && total > PAGE_SIZE) {
      // Later pages know the search only from the session; without the cookie they answer "no hits".
      const session = /PHPSESSID=[^;]+/.exec(first.headers.get("set-cookie") ?? "")?.[0];
      if (!session) throw new Error("Hessen Kassel Heritage: keine Sitzung zum Blättern erhalten.");
      html = await fetchText(results(page), ctx.signal, { cookie: session });
      if (!new RegExp(`Seite ${page} von`).test(html)) throw new Error(`Hessen Kassel Heritage: Seite ${page} der Treffer nicht erhalten.`);
      ({ total, hits } = parseKasselList(html));
    }
    const start = offset - (page - 1) * PAGE_SIZE;
    const shown = offset < total ? hits.slice(start, start + q.limit) : [];
    const next = offset + shown.length;
    return {
      records: shown.map((h) => kasselRecord(h, term)),
      total,
      cursor: shown.length && next < total ? String(next) : undefined,
    };
  },
};
