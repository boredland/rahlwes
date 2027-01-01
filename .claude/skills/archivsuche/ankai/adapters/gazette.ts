import { setTimeout as sleep } from "node:timers/promises";
import { queryWords, spellings } from "../lib/fts.ts";
import { USER_AGENT } from "../lib/http.ts";
import { decodeEntities } from "../lib/xml.ts";
import { yearRange } from "../lib/years.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const GAZETTE_SITE = "https://www.thegazette.co.uk";
/** The years in which refugees were naturalised; before and after, a surname brings thousands of company notices. */
const DEFAULT_YEARS: [number, number] = [1930, 1955];
/** `Crawl-delay` in its robots.txt. */
const PAUSE_MS = 10_000;

let queue: Promise<unknown> = Promise.resolve();
let last = -Infinity;

/** One request at a time, ten seconds apart. It answers 503 now and then (2 of 13 on 2027-01-01) and is well again at the next request. */
function politely(url: string, signal: AbortSignal, pauseMs: number): Promise<Response> {
  const turn = queue.then(async () => {
    for (let attempt = 1; ; attempt++) {
      const wait = last + pauseMs - Date.now();
      if (wait > 0) await sleep(wait, undefined, { signal });
      try {
        const res = await fetch(url, { signal, headers: { "user-agent": USER_AGENT } });
        if (res.ok) return res;
        if (res.status !== 503 || attempt === 2) throw new Error(`The Gazette: HTTP ${res.status}`);
      } finally {
        last = Date.now();
      }
    }
  });
  queue = turn.catch(() => undefined);
  return turn;
}

/** The machine-read text has no umlauts: "müller" finds nothing, "muller" and "mueller" different pages. */
const plain = (text: string) => text.replace(/ß/g, "ss").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Requests per search; each costs ten seconds. */
const MAX_WORDINGS = 4;

/**
 * The name as printed: surname first as in the lists of naturalisations ("Goldschmidt, Hans" counts as "goldschmidt hans"), then given
 * names first. Each is asked on its own: joined with OR, the answer shows the top of the page instead of the line with the name, and
 * NEAR is only an AND.
 */
export function gazetteQueries(name: string): string[] {
  const words = queryWords(name);
  if (!words.length) return [];
  const comma = name.includes(",") ? queryWords(name.split(",")[0]!).length : 0;
  const surname = comma ? words.slice(0, comma) : words.slice(-1);
  const given = comma ? words.slice(comma) : words.slice(0, -1);
  const printed = (order: string[]) =>
    order.reduce<string[]>((done, w) => done.flatMap((d) => [...new Set(spellings(w).map(plain))].map((s) => `${d} ${s}`.trim())), [""]);
  return [...new Set([...printed([...surname, ...given]), ...printed([...given, ...surname])])].map((w) => `"${w}"`);
}

interface Entry {
  id: string;
  title: string;
  published?: string;
  content?: string;
}
interface Feed {
  "f:total"?: string;
  entry?: Entry | Entry[];
}

/** Only its own tags go: the scanned text has stray "<", as in "<249) Dame". A lost space before a marked name comes back. */
const clean = (html: string) =>
  decodeEntities(html.replace(/(?<=[\p{L},.])<em\b[^>]*>/gu, " ").replace(/<\/?(?:em|p|div)\b[^>]*>/g, "").replace(/&bsol;/g, "")).replace(/\s+/g, " ").trim();

export function gazetteRecord(e: Entry): ArchiveRecord {
  const [, paper, issue, kind, page] = /^(.*?), Issue (\w+), (Page|Supplement) (\w+)/i.exec(e.title) ?? [];
  const [, year, month, day] = /^(\d{4})-(\d\d)-(\d\d)/.exec(e.published ?? "") ?? [];
  return {
    source: "gazette",
    sourceId: e.id.replace(/^https?:\/\/[^/]+\//, ""),
    title: paper ?? e.title,
    role: "unknown",
    date: year && `${day}.${month}.${year}`,
    documentType: "Seite des britischen Amtsblatts",
    holdingInstitution: "The Gazette (The National Archives, London)",
    reference: issue && `Issue ${issue}, ${kind!.toLowerCase() === "page" ? "Seite" : "Beilage, Seite"} ${page}`,
    landingUrl: e.id.replace(/^http:/, "https:"),
    // Without a marked word the text is only the top of the page, which reads as if it were the hit.
    preview: e.content?.includes("highlight") ? clean(e.content) : undefined,
    facts: e.content?.includes("highlight") ? undefined : [{ label: "Stelle", value: "nicht angezeigt; `seite` mit --name zeigt sie" }],
    matchedIn: "details",
  };
}

/** The machine-read text inside the PDF of one page; the web page shows only the picture. */
export async function gazetteText(url: URL, signal: AbortSignal, pauseMs = PAUSE_MS): Promise<{ title: string; text: string }> {
  const [, paper, issue, kind, page] = /^\/(London|Edinburgh|Belfast)\/issue\/(\w+)\/(page|supplement)\/(\w+)/.exec(url.pathname) ?? [];
  if (!paper) throw new Error("The Gazette: die Adresse zeigt auf keine Seite (…/London/issue/34826/page/2064).");
  const res = await politely(`${GAZETTE_SITE}/${paper}/issue/${issue}/${kind}/${page}/data.pdf`, signal, pauseMs);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (new TextDecoder("latin1").decode(bytes.subarray(0, 5)) !== "%PDF-") throw new Error("The Gazette: statt des PDFs der Seite kam etwas anderes.");
  const { extractText, getDocumentProxy } = await import("unpdf");
  const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: true });
  if (!text.trim()) throw new Error("The Gazette: diese Seite hat keinen lesbaren Text, nur das Bild.");
  return { title: `The ${paper} Gazette, Issue ${issue}, Seite ${page}`, text: text.trim() };
}

/**
 * The official gazette of the United Kingdom, for the naturalisations of refugees (name, former nationality, trade, address) and the
 * calls to creditors of the dead. An open interface under the Open Government Licence, which leaves out personal data.
 * `savedSearch: false`: the pages of those years do not grow, and each saved search would cost ten seconds.
 */
export const makeGazetteAdapter = (pauseMs = PAUSE_MS): ArchiveAdapter => ({
  id: "gazette",
  label: "The Gazette (britisches Amtsblatt, Einbürgerungen)",
  role: "records",
  savedSearch: false,
  minTimeoutMs: 120_000,

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const name = (q.name ?? "").trim();
    const words = queryWords(name);
    if (!words.length) return { records: [] };
    const [from, to] = q.years ? yearRange(q.years, "The Gazette") : DEFAULT_YEARS;
    const queries = gazetteQueries(name);
    const asked = queries.slice(0, MAX_WORDINGS);
    const anywhere = words.map(plain).join(" ");
    // "10x2x0-1x57": ten per query, page 2, the queries that have one, and the total counted on page 1; "w" stands for the words anywhere on a page.
    const [, sizeOf, pageOf, openOf, totalOf] = /^(\d+)x(\d+)x([\dw-]+)x(\d+)$/.exec(q.cursor ?? "") ?? [];
    const size = Number(sizeOf) || Math.max(1, Math.floor(q.limit / asked.length));
    const page = Number(pageOf) || 1;

    const ask = async (text: string, results: number) => {
      const params = new URLSearchParams({
        text,
        "start-publish-date": `${from}-01-01`,
        "end-publish-date": `${to}-12-31`,
        "results-page-size": String(results),
        "results-page": String(page),
      });
      const feed = (await (await politely(`${GAZETTE_SITE}/all-notices/notice/data.json?${params}`, ctx.signal, pauseMs)).json()) as Feed;
      const total = Number(feed["f:total"] ?? NaN);
      if (Number.isNaN(total)) throw new Error("The Gazette: Antwort ohne Trefferzahl (Aufbau geändert?)");
      const entries = feed.entry ? [feed.entry].flat() : [];
      if (total > (page - 1) * results && !entries.length) throw new Error("The Gazette: Trefferzahl ohne Einträge (Aufbau geändert?)");
      return { total, entries, more: page * results < total };
    };

    const answers: { key: string; text: string; total: number; entries: Entry[]; more: boolean }[] = [];
    const open = openOf?.split("-") ?? asked.map((_, i) => String(i));
    for (const key of open) {
      const text = key === "w" ? anywhere : asked[Number(key)];
      if (text) answers.push({ key, text, ...(await ask(text, size)) });
    }
    if (words.length > 1 && !q.cursor && answers.every((a) => !a.total)) {
      answers.splice(0, Infinity, { key: "w", text: anywhere, ...(await ask(anywhere, q.limit)) });
    }

    const pages = new Map<string, Entry>();
    for (const e of answers.flatMap((a) => a.entries)) if (!pages.has(e.id)) pages.set(e.id, e);
    const total = totalOf ? Number(totalOf) : answers.reduce((n, a) => n + a.total, 0);
    const more = answers.filter((a) => a.more).map((a) => a.key);
    const scattered = answers.some((a) => a.key === "w" && a.total);
    return {
      records: [...pages.values()].map(gazetteRecord),
      total,
      cursor: more.length ? `${answers[0]!.key === "w" && !q.cursor ? q.limit : size}x${page + 1}x${more.join("-")}x${total}` : undefined,
      note: [
        `${from === to ? from : `${from} bis ${to}`}${q.years ? "" : ", andere Jahre mit --jahre"}`,
        total ? "gezählt sind Seiten" : "",
        answers.length > 1 && total ? answers.map((a) => `${a.text.replace(/"/g, "")}: ${a.total}`).join(", ") : "",
        queries.length > asked.length ? `${queries.length - asked.length} weitere Schreibweisen nicht gefragt` : "",
        // A town beside the name only has to be somewhere on the page, in another person's address, and hides the line with the name.
        q.place ? "--ort wirkt hier nicht" : "",
        scattered ? "die Wörter stehen nirgends nebeneinander, nur irgendwo auf derselben Seite" : "",
      ].filter(Boolean).join("; "),
    };
  },
});

export const gazetteAdapter = makeGazetteAdapter();
