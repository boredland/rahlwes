import { queryWords } from "../lib/fts.ts";
import { fetchJson } from "../lib/http.ts";
import { decodeEntities } from "../lib/xml.ts";
import { yearRange } from "../lib/years.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const API = "https://anno.onb.ac.at/anno-suche/rest/search";
export const ANNO_HOSTS = ["data.onb.ac.at", "anno.onb.ac.at"];
/** Fixed by the server. */
const PAGE_SIZE = 10;
const MAX_PAGES = 5;

/** Words within this many places of each other when they do not stand together ("Oppenheimer, Kaufmann, Frankfurt"). */
const LOOSE = 8;

/**
 * The name in either order: a distance of two lets two words change places, and every further word needs as much again. The server
 * itself treats ü and ue, ß and ss alike. Only letters and digits are sent, the rest are commands there.
 */
export function annoQuery(name: string, loose = false): string {
  const words = queryWords(name);
  if (words.length < 2) return words.length ? `"${words[0]}"` : "";
  return `"${words.join(" ")}"~${loose ? LOOSE * (words.length - 1) : 2 * (words.length - 1)}`;
}

interface Document {
  docId: string;
  uid?: { annoDate?: { date?: string }; year?: number };
  openUrl: string;
  displayTitle?: string;
  totalHitsInDoc?: number;
  places?: string[];
  type?: string;
}
interface Answer {
  totalHits?: number;
  documents?: Document[];
}
interface SnippetAnswer {
  totalHits?: number;
  totalHitsInSnippets?: number;
  id?: { acronym?: string; annoDate?: { date?: string }; year?: number };
  snippetPages?: { pageLabel?: string; page?: number; openURL?: string; snippets?: { text?: string }[] }[];
}

const germanDate = (iso: string | undefined) => iso?.replace(/^(\d{4})-(\d\d)-(\d\d).*$/, "$3.$2.$1");

export function annoRecord(d: Document): ArchiveRecord {
  const day = germanDate(d.uid?.annoDate?.date);
  const title = (d.displayTitle ?? d.docId).replace(day ? / \d{1,2}\. \p{L}+ \d{4}$/u : /$^/, "");
  const places = d.places?.filter((p) => p !== "o.O.").join("; ");
  const facts: [string, string | undefined][] = [
    ["Erschienen in", places],
    ["Stellen in dieser Ausgabe", d.totalHitsInDoc ? String(d.totalHitsInDoc) : undefined],
  ];
  return {
    source: "anno",
    sourceId: d.docId,
    title,
    role: "unknown",
    date: day ?? (d.uid?.year ? String(d.uid.year) : undefined),
    documentType: d.type === "Zeitschrift" ? "Zeitschriftenheft" : "Zeitungsausgabe",
    holdingInstitution: "Österreichische Nationalbibliothek, ANNO",
    landingUrl: d.openUrl.replace(/^http:/, "https:"),
    facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    matchedIn: "details",
  };
}

const plain = (html: string) => decodeEntities(html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

/**
 * The lines with the name in one issue, as the search site's own preview shows them. The issue itself opens behind a check for
 * browsers, which is left alone.
 */
export async function annoText(url: URL, name: string | undefined, signal: AbortSignal): Promise<{ title: string; text: string; passages: string[] }> {
  const [, owner, item] = /^\/(ANNOP?)\/([a-z0-9]+)$/i.exec(url.pathname) ?? [];
  const aid = url.searchParams.get("aid");
  const day = url.searchParams.get("datum");
  const id = owner ? `${owner.toUpperCase()}_${item}` : aid && /^\d{8}$/.test(day ?? "") ? `ANNO_${aid}${day}` : undefined;
  if (!id) throw new Error("ANNO: die Adresse zeigt auf keine Ausgabe (…/ANNO/clf19100624?query=…).");
  const queries = name ? [annoQuery(name), annoQuery(name, true)] : [url.searchParams.get("query") ?? ""];
  if (!queries[0]) throw new Error("ANNO: ohne --name und ohne Suchwort in der Adresse ist nichts zu lesen; nur Textstellen sind abrufbar, keine ganzen Seiten.");
  for (const query of new Set(queries)) {
    const answer = await fetchJson<SnippetAnswer>(`${API}/snippet?${new URLSearchParams({ documentId: id, query })}`, {}, signal);
    const passages = (answer.snippetPages ?? []).flatMap((p) => {
      const texts = [...new Set((p.snippets ?? []).map((s) => plain(s.text ?? "")).filter(Boolean))];
      return texts.length ? [`Seite ${p.pageLabel ?? p.page}: ${texts.join(" ")} (${(p.openURL ?? "").replace(/^http:/, "https:")})`] : [];
    });
    if (!passages.length) continue;
    const when = germanDate(answer.id?.annoDate?.date) ?? answer.id?.year;
    const partly = (answer.totalHitsInSnippets ?? 0) < (answer.totalHits ?? 0) ? `, ${answer.totalHitsInSnippets} von ${answer.totalHits} Stellen` : "";
    return { title: `ANNO, ${id}${when ? ` (${when})` : ""}${partly}`, text: passages.join("\n"), passages };
  }
  throw new Error(`ANNO: in dieser Ausgabe keine Textstelle mit „${name ?? queries[0]}“ gefunden.`);
}

/**
 * The Austrian National Library's historical newspapers in full text. This is the interface behind its own search page, which
 * `robots.txt` does not bar. `savedSearch: false` for the reason given in `zeitungen.ts`.
 */
export const annoAdapter: ArchiveAdapter = {
  id: "anno",
  label: "ANNO, österreichische Zeitungen (Volltext)",
  role: "records",
  savedSearch: false,

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const name = (q.name ?? "").trim();
    if (!annoQuery(name)) return { records: [] };
    const range = q.years ? yearRange(q.years, "ANNO") : undefined;
    const ask = async (text: string, from: number) => {
      const params = new URLSearchParams({ text, from: String(from) });
      if (range) {
        params.set("dateFrom", String(range[0]));
        params.set("dateTo", String(range[1]));
      }
      if (q.place) params.set("place", q.place);
      const answer = await fetchJson<Answer>(`${API}/complex?${params}`, {}, ctx.signal);
      if (typeof answer.totalHits !== "number") throw new Error("ANNO: Antwort ohne Trefferzahl (Schnittstelle geändert?)");
      const documents = answer.documents ?? [];
      if (answer.totalHits >= from && !documents.length) throw new Error("ANNO: Trefferzahl ohne Einträge (Schnittstelle geändert?)");
      return { total: answer.totalHits, documents };
    };

    // "l20" goes on with the loose query.
    const offset = Number(q.cursor?.replace(/^l/, "")) || 0;
    let loose = q.cursor?.startsWith("l") ?? false;
    let first = await ask(annoQuery(name, loose), offset + 1);
    if (!first.total && !loose && queryWords(name).length > 1) {
      first = await ask(annoQuery(name, true), 1);
      loose = first.total > 0;
    }
    const documents = [...first.documents];
    for (let page = 1; page < MAX_PAGES && documents.length < q.limit && offset + documents.length < first.total; page++) {
      documents.push(...(await ask(annoQuery(name, loose), offset + documents.length + 1)).documents);
    }
    const shown = documents.slice(0, q.limit);
    const next = offset + shown.length;
    return {
      records: shown.map(annoRecord),
      total: first.total,
      cursor: shown.length && next < first.total ? `${loose ? "l" : ""}${next}` : undefined,
      note: [
        first.total ? "gezählt sind Ausgaben; die Textstelle liest `seite`" : "",
        loose ? "die Wörter stehen nicht nebeneinander, nur nah beieinander" : "",
      ].filter(Boolean).join("; ") || undefined,
    };
  },
};
