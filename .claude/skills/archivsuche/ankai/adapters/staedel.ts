import { fetchText, USER_AGENT } from "../lib/http.ts";
import { excerpt } from "../lib/text.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const SITE = "https://sammlung.staedelmuseum.de";
/** The search answers in pages of 120 (`pageStep`, fixed); it sends a few more, which the site cuts off. */
export const PAGE_STEP = 120;
const DETAIL_CONCURRENCY = 3;

export interface StaedelDoc {
  id: number;
  title?: string;
  creator?: string;
  production?: string;
  number?: string;
  dimensions?: string;
  location?: string;
  copyright?: string;
  url?: string;
  image?: { srcset?: string };
}

const LOCATIONS: Record<string, string> = {
  displayed: "ausgestellt",
  depot: "im Depot",
  requestable: "auf Anfrage im Studiensaal",
  conferred: "ausgeliehen",
};

const clean = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** What a work page adds to the search hit: acquisition, provenance chain, object type, text. */
export interface StaedelDetails {
  /** The search shortens long titles with "…"; the work page has them whole. */
  title?: string;
  acquisition?: string;
  provenance?: string[];
  objectType?: string;
  text?: string;
}

export function parseStaedelWork(html: string): StaedelDetails {
  const property = (caption: string) =>
    new RegExp(`<dt class="dsProperty__caption">${caption}</dt>\\s*<dd class="dsProperty__(?:text|value)">([\\s\\S]*?)</dd>`).exec(html)?.[1];
  const history = /<div class="dsObjectHistory">([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? "";
  // "..." marks a gap: before the first known owner it says nothing, inside the chain it is
  // an unknown stretch of the object's history and stays.
  const provenance = [...history.matchAll(/<div class="dsObjectHistory__item">([\s\S]*?)<\/div>/g)]
    .map((m) => clean(m[1]!).replace(/^(\.{3}|…)$/, "…"))
    .filter(Boolean);
  while (provenance[0] === "…") provenance.shift();
  const objectType = property("Objektart");
  const text = /<div class="dsUiExpandable__content">[\s\S]*?<p>([\s\S]*?)<\/p>/.exec(html)?.[1];
  const acquisition = property("Erwerbung");
  const title = property("Titel");
  return {
    title: title ? clean(title) : undefined,
    acquisition: acquisition ? clean(acquisition) : undefined,
    provenance: provenance.length ? provenance : undefined,
    objectType: objectType ? clean(objectType) : undefined,
    text: text ? clean(text) : undefined,
  };
}

/**
 * Städel Museum, Frankfurt: the Digital Collection (paintings, prints, drawings, photographs,
 * sculpture). It has no published API; this is the JSON search its own page calls
 * (`/api/search?q=…&lang=de&p=…`). The full-text search covers linked people as well as
 * titles: "Rothschild" finds a Manet print because J. Rothschild published it, "Goldschmidt"
 * a Courbet given by Benedikt Goldschmidt's heirs. It folds umlauts itself ("Mueller" and
 * "Müller" both 31 works, 2026-12-31). Each hit's work page is read for the acquisition and the
 * provenance chain, which the Städel has researched for everything acquired 1933 to 1945.
 */
export const staedelAdapter: ArchiveAdapter = {
  id: "staedel",
  label: "Städel Museum, Digitale Sammlung",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const offset = Number(q.cursor) || 0;
    const page = Math.floor(offset / PAGE_STEP) + 1;
    const url = new URL(`${SITE}/api/search`);
    url.searchParams.set("q", term);
    url.searchParams.set("lang", "de");
    if (page > 1) url.searchParams.set("p", String(page));
    const res = await fetch(url, { signal: ctx.signal, headers: { "user-agent": USER_AGENT, accept: "application/json" } });
    if (!res.ok) throw new Error(`sammlung.staedelmuseum.de/api/search -> HTTP ${res.status}`);
    const data = (await res.json()) as { numDocuments?: number; documents?: StaedelDoc[] };
    if (!Array.isArray(data.documents)) throw new Error("staedel: answer without documents");
    const total = data.numDocuments ?? 0;
    const start = offset % PAGE_STEP;
    const docs = data.documents.slice(0, PAGE_STEP).slice(start, start + q.limit);

    const details = new Map<number, StaedelDetails>();
    let failed = 0;
    for (let i = 0; i < docs.length; i += DETAIL_CONCURRENCY) {
      await Promise.all(
        docs.slice(i, i + DETAIL_CONCURRENCY).map(async (d) => {
          if (!d.url) return;
          try {
            details.set(d.id, parseStaedelWork(await fetchText(d.url, ctx.signal)));
          } catch {
            failed++;
          }
        }),
      );
    }
    const records = docs.map((d) => staedelRecord(d, details.get(d.id)));
    const next = offset + docs.length;
    return {
      records,
      total,
      cursor: next < total && docs.length ? String(next) : undefined,
      note: failed ? `${failed} Werkseite(n) nicht geladen; diese Treffer ohne Erwerbung und Provenienz.` : undefined,
    };
  },
};

export function staedelRecord(d: StaedelDoc, det?: StaedelDetails): ArchiveRecord {
  const facts: { label: string; value: string }[] = [];
  if (d.creator) facts.push({ label: "Künstler", value: d.creator });
  if (d.dimensions) facts.push({ label: "Maße", value: d.dimensions });
  if (det?.acquisition) facts.push({ label: "Erwerbung", value: det.acquisition });
  if (det?.provenance) facts.push({ label: "Provenienz", value: det.provenance.join(" → ") });
  if (d.location) facts.push({ label: "Standort", value: LOCATIONS[d.location] ?? d.location });
  const thumb = d.image?.srcset
    ?.split(",")
    .map((s) => s.trim().split(/\s+/)[0]!)
    .find((u) => /thumb-md\./.test(u));
  return {
    source: "staedel",
    sourceId: String(d.id),
    title: det?.title ?? (d.title ? decodeEntities(d.title) : `Werk ${d.id}`),
    role: "unknown",
    date: d.production || undefined,
    documentType: det?.objectType,
    holdingInstitution: "Städel Museum, Frankfurt am Main",
    reference: d.number,
    landingUrl: d.url ?? `${SITE}/de/suche?q=${d.id}`,
    preview: det?.text ? excerpt(det.text) : undefined,
    facts: facts.length ? facts : undefined,
    image: thumb ? { url: thumb, rights: d.copyright || undefined } : undefined,
  };
}
