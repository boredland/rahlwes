import { queryWords } from "../lib/fts.ts";
import { fetchText } from "../lib/http.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const API = "https://api.deutsche-digitale-bibliothek.de/2/search/index/newspaper-issues/select";
const SITE = "https://www.deutsche-digitale-bibliothek.de";
const FIELDS = "id,paper_title,publication_date,pagenumber,place_of_distribution,provider";
const PATIENCE_MS = [12_000, 15_000, 25_000];
const MANY_DECADES = 6;
const BEFORE = 120;
const AFTER = 170;

export interface NewspaperPage {
  /** The issue's 32 characters, then the page's own file name. */
  id: string;
  paper_title?: string;
  publication_date?: string;
  /** Counted through the issue; the printed number can differ. */
  pagenumber?: number;
  place_of_distribution?: string[];
  provider?: string;
  plainpagefulltext?: string;
}

interface Answer {
  response?: { numFound: number; docs: NewspaperPage[] };
  highlighting?: Record<string, { plainpagefulltext?: string[] }>;
  facet_counts?: { facet_ranges?: { publication_date?: { counts?: (string | number)[] } } };
}

async function ask(params: [string, string][], signal: AbortSignal): Promise<Answer & Required<Pick<Answer, "response">>> {
  const url = `${API}?${new URLSearchParams([...params, ["wt", "json"]])}`;
  let body: string | undefined;
  // Now and then a request hangs for a minute while the same one, sent again, is answered at once (2027-01-01).
  for (const patience of PATIENCE_MS) {
    const attempt = AbortSignal.timeout(patience);
    try {
      body = await fetchText(url, AbortSignal.any([signal, attempt]));
      break;
    } catch (error) {
      if (!attempt.aborted || signal.aborted) throw error;
    }
  }
  if (body === undefined) throw new Error("Deutsches Zeitungsportal: keine Antwort, auch nicht beim dritten Versuch");
  const answer = JSON.parse(body) as Answer;
  if (typeof answer.response?.numFound !== "number" || !Array.isArray(answer.response.docs)) {
    throw new Error("Deutsches Zeitungsportal: Antwort ohne Trefferliste (Aufbau geändert?)");
  }
  return answer as Answer & Required<Pick<Answer, "response">>;
}

/**
 * The words next to each other in any order: on a page of a newspaper two words that merely both occur mean nothing (44,771
 * pages for "Franz" and "Oppenheimer", 2,407 with the two together). Only letters and digits get through.
 */
export function newspaperQuery(name: string): string | undefined {
  const words = queryWords(name);
  if (!words.length) return undefined;
  return `plainpagefulltext:"${words.join(" ")}"${words.length > 1 ? `~${2 * words.length - 1}` : ""}`;
}

/** "1933-1945" or "1938". */
function yearsFilter(years: string): string {
  const found = /^\s*(\d{4})(?:\s*[-–]\s*(\d{4}))?\s*$/.exec(years);
  if (!found) throw new Error(`Deutsches Zeitungsportal: Jahre bitte als 1933-1945 oder 1938 angeben, nicht „${years}“.`);
  return `publication_date:[${found[1]} TO ${found[2] ?? found[1]}]`;
}

/** The index compares the place letter by letter: "frankfurt" finds nothing, "Frankfurt" begins "Frankfurt am Main". */
const placeFilter = (place: string) => `place_of_distribution:${queryWords(place).map((w, i) => (i ? w : w[0]!.toUpperCase() + w.slice(1))).join("\\ ")}*`;

const flat = (text: string) => decodeEntities(text).replace(/ſ/g, "s").replace(/\s+/g, " ").trim();

/** The text around the first mark; the server's own pieces can begin hundreds of letters before it. */
export function aroundMark(piece: string): string {
  const at = piece.indexOf("<em>");
  const plain = (s: string) => flat(s.replace(/<\/?em>/g, ""));
  const before = plain(piece.slice(0, Math.max(0, at)));
  const after = plain(piece.slice(Math.max(0, at)));
  const head = before.length > BEFORE ? `…${before.slice(before.indexOf(" ", before.length - BEFORE) + 1)}` : before;
  const tail = after.length > AFTER ? `${after.slice(0, after.lastIndexOf(" ", AFTER))}…` : after;
  return `${head} ${tail}`.trim();
}

const day = (date: string | undefined) => date?.replace(/^(\d{4})-(\d\d)-(\d\d)T.*$/, (_, y, m, d) => `${Number(d)}.${Number(m)}.${y}`);

export function newspaperRecord(page: NewspaperPage, pieces: string[] = []): ArchiveRecord {
  const places = pieces.map(aroundMark);
  const facts: [string, string | undefined][] = [
    ["Seite der Ausgabe", page.pagenumber === undefined ? undefined : String(page.pagenumber)],
    ["Erschienen in", page.place_of_distribution?.join("; ")],
    ["Weitere Stelle", places[1]],
  ];
  return {
    source: "zeitungen",
    sourceId: page.id,
    title: page.paper_title ?? "Zeitung ohne Titel",
    role: "unknown",
    date: day(page.publication_date),
    documentType: "Zeitungsseite",
    holdingInstitution: page.provider,
    landingUrl: `${SITE}/newspaper/item/${page.id.slice(0, 32)}${page.pagenumber === undefined ? "" : `?issuepage=${page.pagenumber}`}`,
    preview: places[0],
    facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    matchedIn: "details",
  };
}

/** One page's whole text, for reading a hit. */
export async function newspaperText(issue: string, pagenumber: string, signal: AbortSignal): Promise<{ title: string; text: string }> {
  const { response } = await ask([["q", `id:${issue}*`], ["fq", `pagenumber:${pagenumber}`], ["fl", `${FIELDS},plainpagefulltext`], ["rows", "1"]], signal);
  const page = response.docs[0];
  if (!page?.plainpagefulltext) throw new Error("Deutsches Zeitungsportal: zu dieser Seite gibt es keinen Volltext.");
  return { title: [page.paper_title, day(page.publication_date), `Seite ${pagenumber}`].filter(Boolean).join(", "), text: flat(page.plainpagefulltext) };
}

/**
 * Deutsches Zeitungsportal, the newspapers of the Deutsche Digitale Bibliothek: machine-read text of whole pages. Allowed
 * with the DDB's interface (owner, 2027-01-01). `savedSearch: false`, because the stock grows daily and its
 * ranking shifts, so a saved search would report chance namesakes every week.
 */
export const zeitungenAdapter: ArchiveAdapter = {
  id: "zeitungen",
  label: "Deutsches Zeitungsportal (Volltext)",
  role: "records",
  savedSearch: false,

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const query = newspaperQuery(q.name ?? "");
    if (!query) return { records: [] };
    const offset = Number(q.cursor) || 0;
    const { response, highlighting, facet_counts } = await ask(
      [
        ["q", query],
        ...(q.years ? [["fq", yearsFilter(q.years)] as [string, string]] : []),
        ...(q.place ? [["fq", placeFilter(q.place)] as [string, string]] : []),
        ["fl", FIELDS],
        ["start", String(offset)],
        ["rows", String(q.limit)],
        ["hl", "true"],
        ["hl.fl", "plainpagefulltext"],
        ["hl.method", "unified"],
        ["hl.snippets", "2"],
        ["hl.fragsize", "250"],
        ["facet", "true"],
        ["facet.range", "publication_date"],
        ["facet.range.start", "1600-01-01T00:00:00Z"],
        ["facet.range.end", "2030-01-01T00:00:00Z"],
        ["facet.range.gap", "+10YEARS"],
        ["facet.mincount", "1"],
      ],
      ctx.signal,
    );
    const next = offset + response.docs.length;
    const counts = facet_counts?.facet_ranges?.publication_date?.counts ?? [];
    const decades = counts.flatMap((from, i) => (i % 2 ? [] : [{ from: String(from).slice(0, 4), n: Number(counts[i + 1]) }]));
    const most = [...decades].sort((a, b) => b.n - a.n).slice(0, MANY_DECADES).sort((a, b) => a.from.localeCompare(b.from));
    return {
      records: response.docs.map((page) => newspaperRecord(page, highlighting?.[page.id]?.plainpagefulltext)),
      total: response.numFound,
      cursor: response.docs.length && next < response.numFound ? String(next) : undefined,
      note: most.length ? `${decades.length > most.length ? "die meisten Seiten" : "Seiten"} je Jahrzehnt: ${most.map((d) => `${d.from}er ${d.n}`).join(", ")}` : undefined,
    };
  },
};
