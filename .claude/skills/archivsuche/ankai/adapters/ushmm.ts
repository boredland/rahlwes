import { queryWords, spellings } from "../lib/fts.ts";
import { fetchJson } from "../lib/http.ts";
import { tokenize } from "../lib/relevance.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const USHMM_SITE = "https://collections.ushmm.org";
const MAX_PER_PAGE = 100;
const MAX_SUBJECTS = 6;

const TYPES: Record<string, string> = {
  Document: "Dokumente",
  "Oral History": "Interview",
  Photograph: "Fotografie",
  Object: "Objekt",
  Film: "Film",
  Publication: "Veröffentlichung",
  Artwork: "Kunstwerk",
};

type Value = string | number | string[] | undefined;
/** Fields of the catalogue's index; which ones an entry has depends on its kind. */
export type UshmmEntry = { id: string } & Record<string, Value>;

interface Answer {
  response?: { docs?: UshmmEntry[]; pages?: { total_count?: number; total_pages?: number } };
}

const flat = (text: string) => decodeEntities(text.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const list = (v: Value): string[] => [...new Set((Array.isArray(v) ? v : v === undefined ? [] : [String(v)]).map(flat).filter(Boolean))];
const joined = (v: Value) => list(v).join("; ") || undefined;

/** True when the text has every word of the name, whole: the museum's stemming also brings "Oppenheim" for "Oppenheimer". */
function names(text: string, name: string): boolean {
  const words = tokenize(text);
  return queryWords(name).every((w) => spellings(w).flatMap(tokenize).some((f) => words.includes(f)));
}

export function ushmmRecord(e: UshmmEntry, name: string): ArchiveRecord {
  const title = flat(String(e.title_display ?? joined(e.title) ?? "Ohne Titel"));
  const type = list(e.record_type)[0];
  const subjects = list([...list(e.subject_topic_facet), ...list(e.subject_geo_facet)]).map((s) => s.replace(/\.$/, ""));
  const wanted = queryWords(name).flatMap((w) => spellings(w).flatMap(tokenize));
  const fits = (s: string) => tokenize(s).some((t) => wanted.includes(t));
  const shown = [...subjects.filter(fits), ...subjects.filter((s) => !fits(s))].slice(0, MAX_SUBJECTS);
  const transcript = [...list(e.fnd_type), ...list(e.ttxplain_type)].some((t) => /transcript|ttxplain/i.test(t));
  const facts: [string, string | undefined][] = [
    ["Schlagworte", shown.join("; ") || undefined],
    ["Sprache", joined(e.language_facet)],
    ["Abschrift", transcript ? "ja, `seite` liest sie mit" : undefined],
    ["Erschienen", list(e.published_display)[0]],
    ["Findmittel", list(e.fnd_type).some((t) => /finding aid/i.test(t)) ? "PDF im Eintrag" : undefined],
    ["Nachweis", joined(e.acq_credit)],
  ];
  return {
    source: "ushmm",
    sourceId: e.id,
    title,
    role: "unknown",
    date: list(e.display_date).join(", ") || undefined,
    documentType: type ? (TYPES[type] ?? type) : undefined,
    holdingInstitution: "United States Holocaust Memorial Museum, Washington",
    reference: joined(e.rg_number_display) ?? joined(e.accession_number_display),
    landingUrl: `${USHMM_SITE}/search/catalog/${encodeURIComponent(e.id)}`,
    facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    ...(names(title, name) ? {} : { matchedIn: "details" as const }),
  };
}

const TEXT_FIELDS: [label: string, field: string][] = [
  ["Datierung", "display_date"],
  ["Urheber", "document_creator"],
  ["Befragt", "interviewee"],
  ["Bildbeschreibung", "caption"],
  ["Kurzbeschreibung", "brief_desc"],
  ["Inhalt", "scope_content"],
  ["Zusammenfassung", "interview_summary"],
  ["Filmbeschreibung", "film_description"],
  ["Erschienen", "published_display"],
  ["Enthält", "formatted_contents"],
  ["Biografisches", "creator_bio"],
  ["Biografisches", "biography_history"],
  ["Gehört zu", "assoc_parent_title"],
  ["Über den Bestand", "assoc_parent_description"],
  ["Personen", "subject_person"],
  ["Orte", "subject_geography"],
  ["Orte", "subject_geo_facet"],
  ["Schlagworte", "subject_topic_facet"],
  ["Herkunft", "provenance"],
  ["Herkunft", "object_provenance"],
  ["Herkunft", "historical_provenance"],
  ["Nachweis", "acq_credit"],
  ["Bildnachweis", "photo_credit"],
  ["Original bei", "original_holder"],
  ["Zugang", "rights_condition_access"],
  ["Zugang", "conditions_access"],
  ["Nutzung", "rights_condition_use"],
  ["Nutzung", "conditions_use"],
  ["Zugangsnummer", "accession_number_display"],
];

/** One entry with its story, and the transcript of an interview or the finding aid where the museum has put its text in. */
export async function ushmmText(id: string, signal: AbortSignal): Promise<{ title?: string; text: string }> {
  const answer = await fetchJson<{ response?: { document?: UshmmEntry } }>(`${USHMM_SITE}/search/catalog/${encodeURIComponent(id)}.json`, {}, signal);
  const entry = answer.response?.document;
  if (!entry) throw new Error("US Holocaust Memorial Museum: unter dieser Adresse steht kein Eintrag.");
  const said = new Set<string>();
  const lines = TEXT_FIELDS.flatMap(([label, field]) => {
    const value = joined(entry[field]);
    if (!value || said.has(value)) return [];
    said.add(value);
    return [`${label}: ${value}`];
  });
  // The machine-made transcript repeats the written one.
  const attached = joined(entry.fnd_content_web) ?? joined(entry.ttxplain_content_web);
  return { title: joined(entry.title_display), text: [...lines, ...(attached ? ["Abschrift oder Findmittel:", attached] : [])].join("\n") };
}

/**
 * The collections catalogue of the United States Holocaust Memorial Museum (Blacklight, JSON): family papers, letters, photographs,
 * interviews with their transcripts. `robots.txt` bars the search and allows the entry pages; the owner allowed one result page per
 * search (2027-01-01).
 */
export const ushmmAdapter: ArchiveAdapter = {
  id: "ushmm",
  label: "US Holocaust Memorial Museum",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const name = (q.name ?? "").trim();
    const words = queryWords(name);
    if (!words.length) return { records: [] };
    const perPage = Math.min(q.limit, MAX_PER_PAGE);
    const offset = Number(q.cursor) || 0;
    const params = new URLSearchParams({ q: words.join(" "), per_page: String(perPage), page: String(Math.floor(offset / perPage) + 1) });
    const { response } = await fetchJson<Answer>(`${USHMM_SITE}/search/catalog.json?${params}`, {}, ctx.signal);
    const total = response?.pages?.total_count;
    if (typeof total !== "number" || !Array.isArray(response?.docs)) throw new Error("US Holocaust Memorial Museum: Antwort ohne Trefferliste (Aufbau geändert?)");
    if (total > offset && !response.docs.length) throw new Error("US Holocaust Memorial Museum: Trefferzahl ohne Einträge (Aufbau geändert?)");
    // The catalogue counts in pages; a cursor from a search with another limit may begin within one.
    const shown = response.docs.slice(offset % perPage);
    const next = offset + shown.length;
    return {
      records: shown.map((e) => ushmmRecord(e, name)),
      total,
      cursor: shown.length && next < total ? String(next) : undefined,
      note: total ? "auch ähnliche Wortformen und Treffer im Text" : undefined,
    };
  },
};
