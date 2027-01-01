import { queryWords, spellings } from "../lib/fts.ts";
import { USER_AGENT } from "../lib/http.ts";
import { excerpt } from "../lib/text.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const SPARQL = "https://sparql.ldmax.nl/wo2net";
const PERSON = "https://n2t.net/ark:/59857/p";

const PREFIXES = `PREFIX schema: <https://schema.org/>
PREFIX pnv: <https://personsincontext.org/model#>
PREFIX prov: <http://www.w3.org/ns/prov#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
`;

type Row = Record<string, string | undefined>;

async function select(query: string, signal: AbortSignal): Promise<Row[]> {
  const res = await fetch(SPARQL, {
    method: "POST",
    signal,
    headers: { "user-agent": USER_AGENT, accept: "application/sparql-results+json", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ query: PREFIXES + query }),
  });
  if (!res.ok) throw new Error(`${SPARQL} -> HTTP ${res.status}`);
  const answer = (await res.json()) as { results?: { bindings?: Record<string, { value: string }>[] } };
  if (!answer.results?.bindings) throw new Error("Oorlogsbronnen: Antwort ohne Trefferliste (Schnittstelle geändert?)");
  return answer.results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])));
}

/** Dutch sources often drop the umlaut altogether ("Muller"), besides the two German spellings. */
const forms = (word: string) => [...new Set(spellings(word).flatMap((s) => [s, s.normalize("NFD").replace(/\p{M}/gu, "")]))].join("|");

/** `word` comes from `queryWords`, so it holds letters and digits only and cannot leave the SPARQL string. */
const matches = (field: string, word: string, whole = word.length < 5) =>
  `REGEX(STR(${field}), "(^|[^\\\\p{L}])(${forms(word)})${whole ? "($|[^\\\\p{L}])" : ""}", "i")`;

/** What makes a person a hit. With `places` a word may also stand in the birthplace, but at least one must be in the name. */
function condition(words: string[], places: boolean): string {
  const person = "?p a pnv:PersonReconstruction ; schema:name ?n .";
  if (!places) return `${person} FILTER(${words.map((w) => matches("?n", w)).join(" && ")})`;
  return `${person} FILTER(${words.map((w) => matches("?n", w)).join(" || ")}) ?p schema:birthPlace ?b . FILTER(isLiteral(?b))
  ${words.map((w) => `FILTER(${matches("?n", w)} || ${matches("?b", w)})`).join(" ")}`;
}

/** The whole name first, then whole words, then beginnings ("Mayer" before "Mayerson"). */
function rank(words: string[]): string {
  const exact = `REGEX(STR(?n), "^${words.map((w) => `(${forms(w)})`).join("[^\\\\p{L}]+")}$", "i")`;
  return `IF(${exact}, 0, IF(${words.map((w) => matches("?n", w, true)).join(" && ")}, 1, 2))`;
}

/** Everything about the people of one page as (person, kind, value) rows; a source also brings its address. */
const details = (people: string[]) => `SELECT DISTINCT ?p ?k ?v ?u WHERE {
  VALUES ?p { ${people.map((p) => `<${p}>`).join(" ")} }
  { ?p schema:birthDate ?v BIND("birthDate" AS ?k) }
  UNION { ?p schema:birthPlace ?v FILTER(isLiteral(?v)) BIND("birthPlace" AS ?k) }
  UNION { ?p schema:deathDate ?v BIND("deathDate" AS ?k) }
  UNION { ?p schema:deathPlace ?v FILTER(isLiteral(?v)) BIND("deathPlace" AS ?k) }
  UNION { ?p schema:spouse/schema:name ?v BIND("spouse" AS ?k) }
  UNION { ?p schema:parent/schema:name ?v BIND("parent" AS ?k) }
  UNION { ?p schema:children/schema:name ?v BIND("child" AS ?k) }
  UNION { ?p schema:keywords/skos:prefLabel ?v FILTER(LANG(?v) = "nl") BIND("topic" AS ?k) }
  UNION { ?p prov:wasDerivedFrom/schema:hasOccupation ?v FILTER(isLiteral(?v)) BIND("occupation" AS ?k) }
  UNION { ?p prov:wasDerivedFrom/schema:address ?v FILTER(isLiteral(?v)) BIND("address" AS ?k) }
  UNION { ?p prov:wasDerivedFrom/schema:about ?v FILTER(isLiteral(?v)) BIND("about" AS ?k) }
  UNION { ?p prov:wasDerivedFrom/prov:hadPrimarySource ?s . ?s schema:isPartOf/schema:name ?v OPTIONAL { ?s schema:url ?url } BIND(STR(?url) AS ?u) BIND("source" AS ?k) }
}`;

const plain = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

export function oorlogsRecord(person: { p?: string; name?: string }, rows: Row[]): ArchiveRecord {
  const id = (person.p ?? "").replace(PERSON, "");
  const all = (kind: string) => {
    const seen = new Map<string, string>();
    for (const r of rows) {
      const value = r.k === kind && r.v ? plain(r.v) : "";
      // "amsterdam" beside "Amsterdam": each source writes its own.
      if (value && !/^onbekend$/i.test(value) && !seen.has(value.toLowerCase())) seen.set(value.toLowerCase(), value);
    }
    return [...seen.values()];
  };
  const moment = (date: string, place: string) => {
    const [d, p] = [all(date)[0], all(place).join(" / ") || undefined];
    return d || p ? { ...(d ? { date: d } : {}), ...(p ? { place: p } : {}) } : undefined;
  };
  const sources = [...new Set(rows.filter((r) => r.k === "source" && r.v).map((r) => (r.u ? `${r.v}: ${r.u}` : r.v!)))];
  const facts: [string, string[]][] = [
    ["Beruf", all("occupation")],
    ["Adresse", all("address")],
    ["Ehe", all("spouse")],
    ["Eltern", all("parent")],
    ["Kinder", all("child")],
    ["Themen", all("topic")],
    ["Quellen", sources],
  ];
  const about = all("about")[0];
  return {
    source: "oorlogsbronnen",
    sourceId: id,
    title: person.name,
    personName: person.name,
    // Resistance, forced labour, merchant seamen and collaborators stand beside the persecuted.
    role: "unknown",
    birth: moment("birthDate", "birthPlace"),
    death: moment("deathDate", "deathPlace"),
    documentType: "Person (aus mehreren Quellen zusammengeführt)",
    holdingInstitution: "Oorlogsbronnen (Stichting WO2Net)",
    landingUrl: `https://www.oorlogsbronnen.nl/tijdlijn/${id}`,
    preview: about ? excerpt(about) : undefined,
    facts: facts.flatMap(([label, values]) => (values.length ? [{ label, value: values.join(label === "Quellen" ? " | " : ", ") }] : [])),
  };
}

/**
 * Oorlogsbronnen: 820,000 people who died, from some 130 Dutch datasets (Joods Monument, Westerbork, the card index of the
 * Joodse Raad, war graves, forced labour). The site has a bot check; its `llms.txt` points programs to this SPARQL endpoint.
 */
export const oorlogsbronnenAdapter: ArchiveAdapter = {
  id: "oorlogsbronnen",
  label: "Oorlogsbronnen (Niederlande)",
  role: "records",
  minTimeoutMs: 30_000,

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const words = queryWords((q.name ?? "").normalize("NFC"));
    if (!words.length) return { records: [] };
    const [mode, from] = (q.cursor ?? "").split(":");
    const offset = Number(from) || 0;
    const page = (places: boolean) =>
      Promise.all([
        select(`SELECT (COUNT(DISTINCT ?p) AS ?total) WHERE { ${condition(words, places)} }`, ctx.signal),
        select(
          `SELECT ?p (MIN(STR(?n)) AS ?name) (MIN(${rank(words)}) AS ?rank) WHERE { ${condition(words, places)} } GROUP BY ?p ORDER BY ?rank ?name ?p LIMIT ${q.limit} OFFSET ${offset}`,
          ctx.signal,
        ),
      ]);
    let places = mode === "ort";
    let [[count], people] = await page(places);
    if (!places && words.length > 1 && count?.total === "0") {
      places = true;
      [[count], people] = await page(true);
    }
    if (!/^\d+$/.test(count?.total ?? "")) throw new Error("Oorlogsbronnen: Antwort ohne Trefferzahl");
    const total = Number(count!.total);
    const rows = people.length ? await select(details(people.map((p) => p.p!)), ctx.signal) : [];
    const next = offset + people.length;
    return {
      records: people.map((person) => oorlogsRecord(person, rows.filter((r) => r.p === person.p))),
      total,
      cursor: people.length && next < total ? `${places ? "ort" : "name"}:${next}` : undefined,
      note: places && total ? "kein Name mit allen Wörtern; gezeigt sind Personen, bei denen ein Teil der Geburtsort ist" : undefined,
    };
  },
};
