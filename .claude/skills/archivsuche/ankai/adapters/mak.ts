import { fetchText, USER_AGENT } from "../lib/http.ts";
import { excerpt } from "../lib/text.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const SITE = "https://sammlung-digital.museumangewandtekunst.de";
/** Pages are asked for at a fixed size so that any offset falls inside one of them. */
export const PAGE_SIZE = 50;
const DETAIL_CONCURRENCY = 3;

const clean = (html: string) => decodeEntities(html.replace(/<br\s*\/?>/g, "; ").replace(/<[^>]+>/g, " "))
  .replace(/\s+/g, " ")
  .replace(/\s*;\s*(;\s*)*/g, "; ")
  .replace(/^[;\s]+|[;\s]+$/g, "")
  .trim();

export interface MakHit {
  id: string;
  title: string;
  people?: string;
  date?: string;
  image?: string;
}

export interface MakList {
  total: number;
  hits: MakHit[];
}

export function parseMakList(html: string): MakList {
  const hits: MakHit[] = [];
  for (const block of html.split(/<div class="col-md-12 list-view-item">/).slice(1)) {
    const id = /href="\/detail\/collection\/([0-9a-f-]{36})"/.exec(block)?.[1];
    if (!id) continue;
    const title = /<span class="list-main-title">([\s\S]*?)<\/span>/.exec(block)?.[1];
    const people = /<span class="list-subjects">([\s\S]*?)<\/span>/.exec(block)?.[1];
    const date = /<p class="list-date">([\s\S]*?)<\/p>/.exec(block)?.[1];
    const image = /<img src="(\/collection\/[^"]+)"/.exec(block)?.[1];
    hits.push({
      id,
      title: title ? clean(title) : "",
      people: people ? clean(people) || undefined : undefined,
      date: date ? clean(date) || undefined : undefined,
      image: image ? SITE + image : undefined,
    });
  }
  const count = /<h1[^>]*>\s*([\d.]+)\s+Ergebnis/.exec(html)?.[1];
  let total: number;
  if (count) total = Number(count.replace(/\./g, ""));
  else if (/Keine Ergebnisse/.test(html) && !hits.length) total = 0;
  else throw new Error("museumangewandtekunst: Ergebnisseite ohne Trefferzahl (Seite geändert?)");
  return { total, hits };
}

/** The object page's data block; every field holds plain text, several values joined by "; ". */
export interface MakDetails {
  fields: Record<string, string>;
  /** The photo's alt text, which describes the object in a sentence. */
  description?: string;
  credit?: string;
}

export function parseMakDetail(html: string): MakDetails {
  // The data block is printed twice (screen and print version); the first copy has the roles.
  const start = html.indexOf('id="collapseDetails"');
  const body = start >= 0 ? html.slice(start) : "";
  const fields: Record<string, string> = {};
  for (const m of body.matchAll(/<h5 class="label[^"]*">([\s\S]*?)<\/h5>\s*<p class="meta[^"]*">([\s\S]*?)<\/p>/g)) {
    const label = clean(m[1]!);
    if (label in fields) break;
    const value = clean(m[2]!.replace(/<sup>[\s\S]*?<\/sup>/g, ""));
    if (value) fields[label] = value;
  }
  const img = /class="iiif-image"[^>]*alt="([^"]*)"[^>]*data-credit="([^"]*)"/.exec(html);
  const description = img ? clean(img[1]!.replace(/^Objektabbildung zoomen\s*/, "")) : "";
  return { fields, description: description || undefined, credit: img?.[2] ? clean(img[2]) : undefined };
}

/**
 * Museum Angewandte Kunst, Frankfurt: "Sammlung digital" (design, crafts, graphics, East Asian
 * and Islamic art). No API; this is the search form of its own site, read as HTML, and the object
 * page of each hit. The full text covers the "Zugang" field (kind of acquisition, date, from whom),
 * so a dealer or donor is found by name: "Goldschmidt" finds three pieces bought from or given by
 * Frankfurt dealers of that name between 1895 and 1927. It folds umlauts ("Müller", "Mueller" and "Muller" all 74,
 * 2027-01-01).
 */
export const makAdapter: ArchiveAdapter = {
  id: "mak",
  label: "Museum Angewandte Kunst, Sammlung digital",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const offset = Number(q.cursor) || 0;
    const url = new URL(`${SITE}/suche/collection/ergebnisse`);
    url.searchParams.set("query", term);
    url.searchParams.set("flang", "de");
    url.searchParams.set("pageSize", String(PAGE_SIZE));
    url.searchParams.set("page", String(Math.floor(offset / PAGE_SIZE)));
    const res = await fetch(url, { signal: ctx.signal, headers: { "user-agent": USER_AGENT } });
    if (!res.ok) throw new Error(`sammlung-digital.museumangewandtekunst.de -> HTTP ${res.status}`);
    const { total, hits: page } = parseMakList(await res.text());
    const start = offset % PAGE_SIZE;
    const hits = page.slice(start, start + q.limit);

    const details = new Map<string, MakDetails>();
    let failed = 0;
    for (let i = 0; i < hits.length; i += DETAIL_CONCURRENCY) {
      await Promise.all(
        hits.slice(i, i + DETAIL_CONCURRENCY).map(async (h) => {
          try {
            details.set(h.id, parseMakDetail(await fetchText(`${SITE}/detail/collection/${h.id}`, ctx.signal)));
          } catch {
            failed++;
          }
        }),
      );
    }
    const next = offset + hits.length;
    return {
      records: hits.map((h) => makRecord(h, details.get(h.id))),
      total,
      cursor: next < total && hits.length ? String(next) : undefined,
      note: failed ? `${failed} Objektseite(n) nicht geladen; diese Treffer ohne Zugang und Inventarnummer.` : undefined,
    };
  },
};

export function makRecord(h: MakHit, det?: MakDetails): ArchiveRecord {
  const f = det?.fields ?? {};
  const facts: { label: string; value: string }[] = [];
  const people = f["Beteiligte"] ?? h.people;
  if (people) facts.push({ label: "Beteiligte", value: people });
  for (const label of ["Material / Technik", "Geografischer Bezug", "Sammlungsbereich", "Zugang"]) {
    if (f[label]) facts.push({ label, value: f[label]! });
  }
  return {
    source: "mak",
    sourceId: h.id,
    title: f["Titel"] || h.title || `Objekt ${h.id}`,
    role: "unknown",
    date: f["Datierung"] ?? h.date,
    documentType: f["Objektbezeichnung"],
    holdingInstitution: "Museum Angewandte Kunst, Frankfurt am Main",
    reference: f["Inventarnummer"],
    landingUrl: `${SITE}/detail/collection/${h.id}`,
    preview: det?.description ? excerpt(det.description) : undefined,
    facts: facts.length ? facts : undefined,
    image: h.image ? { url: h.image, rights: det?.credit } : undefined,
  };
}
