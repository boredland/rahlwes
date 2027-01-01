import { USER_AGENT } from "../lib/http.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const SPARQL = "https://query.wikidata.org/sparql";
const PROVEANA = "https://www.proveana.de/de/link/";
const LOST_ART = "https://www.lostart.de/de/Verlust/";

/** Each word as typed and in its ae/oe/ue spelling, lower case: Wikidata labels use either. */
export function wordForms(name: string): string[][] {
  return name
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/["\\]/g, ""))
    .filter(Boolean)
    .map((w) => [...new Set([w, w.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")])]);
}

/**
 * Every word must occur in one label or alias; a word matches in either spelling. All matches
 * come at once (only about 1,300 entities carry either identifier), so the count is exact and
 * paging happens here.
 */
export const MAX_MATCHES = 200;

export function provenanceQuery(name: string): string {
  const filters = wordForms(name)
    .map((forms) => `FILTER(${forms.map((f) => `CONTAINS(LCASE(STR(?l)), "${f}")`).join(" || ")})`)
    .join("\n  ");
  return `SELECT ?s ?sLabel ?sDescription ?typeLabel ?pv ?la ?born ?died WHERE {
  { SELECT DISTINCT ?s WHERE {
    { ?s wdt:P9434 [] } UNION { ?s wdt:P1428 [] }
    ?s rdfs:label|skos:altLabel ?l .
  ${filters}
  } ORDER BY ?s LIMIT ${MAX_MATCHES} }
  OPTIONAL { ?s wdt:P9434 ?pv }
  OPTIONAL { ?s wdt:P1428 ?la }
  OPTIONAL { ?s wdt:P31 ?type }
  OPTIONAL { ?s wdt:P569 ?born }
  OPTIONAL { ?s wdt:P570 ?died }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "de,en". }
}`;
}

interface Binding {
  [k: string]: { value: string } | undefined;
}

/**
 * Proveana and Lost Art, the two databases of the German Lost Art Foundation, refuse
 * programs: both sit behind a proof-of-work bot wall (Anubis) and their `robots.txt` disallows
 * the search. Wikidata links 835 of their entries to Proveana and 492 to Lost Art
 * (2026-12-31): collectors, dealers, collections and single lost works. This finds those
 * through Wikidata's public SPARQL endpoint and links straight into the two databases. It
 * is a small part of them; the full search is the link under "Selbst weitersuchen".
 */
export const provenanceWikidataAdapter: ArchiveAdapter = {
  id: "provenienz-wikidata",
  label: "Proveana und Lost Art (über Wikidata, nur verknüpfte Einträge)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!wordForms(term).length) return { records: [] };
    const offset = Number(q.cursor) || 0;
    const res = await fetch(`${SPARQL}?query=${encodeURIComponent(provenanceQuery(term))}`, {
      signal: ctx.signal,
      headers: { "user-agent": USER_AGENT, accept: "application/sparql-results+json" },
    });
    if (!res.ok) throw new Error(`query.wikidata.org -> HTTP ${res.status}`);
    const data = (await res.json()) as { results?: { bindings?: Binding[] } };
    const all = parseProvenance(data.results?.bindings ?? []);
    const records = all.slice(offset, offset + q.limit);
    const next = offset + records.length;
    return {
      records,
      total: all.length,
      cursor: next < all.length ? String(next) : undefined,
      note: all.length >= MAX_MATCHES ? `Nur die ersten ${MAX_MATCHES} Einträge; die Suche enger fassen.` : undefined,
    };
  },
};

const year = (iso: string | undefined) => iso?.match(/^-?\d{1,4}/)?.[0];

export function parseProvenance(bindings: Binding[]): ArchiveRecord[] {
  const byEntity = new Map<string, { b: Binding; pv: Set<string>; la: Set<string>; types: Set<string> }>();
  for (const b of bindings) {
    const s = b.s?.value;
    if (!s) continue;
    let e = byEntity.get(s);
    if (!e) byEntity.set(s, (e = { b, pv: new Set(), la: new Set(), types: new Set() }));
    if (b.pv?.value) e.pv.add(b.pv.value);
    if (b.la?.value) e.la.add(b.la.value);
    if (b.typeLabel?.value) e.types.add(b.typeLabel.value);
  }
  return [...byEntity.entries()].map(([s, { b, pv, la, types }]) => {
    const qid = s.split("/").pop()!;
    const facts: { label: string; value: string }[] = [];
    for (const id of pv) facts.push({ label: "Proveana", value: PROVEANA + id });
    for (const id of la) facts.push({ label: "Lost Art", value: LOST_ART + id });
    const born = year(b.born?.value);
    const died = year(b.died?.value);
    if (born || died) facts.unshift({ label: "Lebensdaten", value: `${born ?? "?"}–${died ?? "?"}` });
    facts.push({ label: "Wikidata", value: s });
    return {
      source: "provenienz-wikidata",
      sourceId: qid,
      title: b.sLabel?.value ?? qid,
      role: "unknown",
      documentType: types.size ? [...types].join(", ") : undefined,
      holdingInstitution: [pv.size ? "Proveana" : "", la.size ? "Lost Art" : ""].filter(Boolean).join(", "),
      reference: [...[...pv].map((id) => `Proveana ${id}`), ...[...la].map((id) => `Lost Art ${id}`)].join(", "),
      landingUrl: pv.size ? PROVEANA + [...pv][0] : la.size ? LOST_ART + [...la][0] : s,
      preview: b.sDescription?.value,
      facts,
    };
  });
}
