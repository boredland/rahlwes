import { fold } from "../lib/french-search.ts";
import { queryWords, wordings } from "../lib/fts.ts";
import { fetchText, USER_AGENT } from "../lib/http.ts";
import { passagesOf } from "../lib/passages.ts";
import { yearRange } from "../lib/years.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const AJR_SITE = "https://ajr.org.uk";

const MONTHS: Record<string, string> = {
  January: "01", February: "02", March: "03", April: "04", May: "05", June: "06",
  July: "07", August: "08", September: "09", October: "10", November: "11", December: "12",
};

export interface Issue {
  url: string;
  /** "November 1995", as the site prints it. */
  label: string;
  /** "1995-11"; empty when the label has no month and year. */
  month: string;
  pdf?: string;
  pages: number[];
}

/** The issues of a result page; the site puts all of them on one. */
export function parseIssues(html: string): Issue[] {
  const main = html.slice(Math.max(0, html.indexOf("<main")));
  const cards = main.split(/(?=<a href="https:\/\/ajr\.org\.uk\/journal\/[^"]+">)/).slice(1);
  const issues = cards.flatMap((card): Issue[] => {
    const url = /^<a href="([^"]+)"/.exec(card)![1]!;
    const found = /Found on pages? ([\d, ]+)/.exec(card)?.[1];
    if (!found) return [];
    const label = (/<p\b[^>]*>([^<]*)<\/p>\s*<\/a>/.exec(card)?.[1] ?? "").trim();
    const [, name, year] = /(\p{L}+) (\d{4})/u.exec(label) ?? [];
    return [{
      url,
      label,
      month: name && MONTHS[name] ? `${year}-${MONTHS[name]}` : "",
      pdf: /href="(https:\/\/ajr\.org\.uk\/[^"]+\.pdf)"/.exec(card)?.[1],
      pages: found.split(",").map(Number),
    }];
  });
  if (!issues.length && !html.includes("No results found")) throw new Error("AJR Journal: weder Hefte noch „No results found“ in der Antwort (Aufbau geändert?)");
  return issues;
}

/** The text of an issue, page by page, with the words broken at a line's end joined again. */
async function pagesOf(pdf: string, signal: AbortSignal): Promise<string[]> {
  const res = await fetch(pdf, { signal, headers: { "user-agent": USER_AGENT } });
  if (!res.ok) throw new Error(`AJR Journal: HTTP ${res.status} für das PDF`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (new TextDecoder("latin1").decode(bytes.subarray(0, 5)) !== "%PDF-") throw new Error("AJR Journal: statt des PDFs kam etwas anderes.");
  const { extractText, getDocumentProxy } = await import("unpdf");
  const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: false });
  return text.map((page) => page.replace(/(\p{L})-\s*\n\s*(?=\p{Ll})/gu, "$1"));
}

const passagesIn = (pages: string[], wanted: string[]) => pages.flatMap((page, i) => passagesOf(page, wanted).map((p) => `Seite ${i + 1}: ${p}`));

/** An issue by its page or its PDF, or one page of it with "#page=7". With a name, the places where it stands. */
export async function ajrText(url: URL, name: string | undefined, signal: AbortSignal): Promise<{ title?: string; text: string; passages?: string[] }> {
  let pdf = /^\/wp-content\/uploads\/.+\.pdf$/.test(url.pathname) ? `${AJR_SITE}${url.pathname}` : undefined;
  let title = `AJR Journal, ${url.pathname.split("/").at(-1)}`;
  if (!pdf) {
    const slug = /^\/journal\/([\w-]+)\/?$/.exec(url.pathname)?.[1];
    if (!slug) throw new Error("AJR Journal: die Adresse zeigt auf kein Heft (ajr.org.uk/journal/november-1995/).");
    pdf = /href="(https:\/\/ajr\.org\.uk\/wp-content\/uploads\/[^"]+\.pdf)"/.exec(await fetchText(`${AJR_SITE}/journal/${slug}/`, signal))?.[1];
    if (!pdf) throw new Error("AJR Journal: auf der Seite des Hefts ist kein PDF verlinkt.");
    title = `AJR Journal, ${slug}`;
  }
  const pages = await pagesOf(pdf, signal);
  if (!pages.some((p) => p.trim())) throw new Error("AJR Journal: dieses PDF hat keinen lesbaren Text, nur Bilder.");
  const only = Number(/^#page=(\d+)$/.exec(url.hash)?.[1]) || undefined;
  if (only && only > pages.length) throw new Error(`AJR Journal: das Heft hat nur ${pages.length} Seiten.`);
  return {
    title: only ? `${title}, Seite ${only}` : title,
    text: pages.flatMap((p, i) => (only && only !== i + 1 ? [] : [`[Seite ${i + 1}]\n${p.trim()}`])).join("\n\n"),
    passages: name ? passagesIn(only ? pages.map((p, i) => (only === i + 1 ? p : "")) : pages, queryWords(name).map(fold)) : undefined,
  };
}

/** So few hits are read at once; for more, `seite` reads the chosen one (3 to 5 MB an issue). */
const READ = 3;

function issueRecord(issue: Issue, passages: string[] | undefined): ArchiveRecord {
  const [year, month] = issue.month.split("-");
  const facts: [string, string | undefined][] = [
    ["Fundstelle", passages?.slice(0, 3).join(" · ") || undefined],
    ["Fundstelle", passages && !passages.length ? "im Text des PDFs nicht wiedergefunden, bitte dort auf der Seite nachsehen" : undefined],
    ["PDF", issue.pdf && `${issue.pdf}#page=${issue.pages[0]}`],
  ];
  return {
    source: "ajr",
    sourceId: new URL(issue.url).pathname.split("/").filter(Boolean).at(-1)!,
    title: `AJR Journal, ${issue.label}`,
    date: month ? `${month}.${year}` : undefined,
    documentType: "Zeitschriftenheft",
    holdingInstitution: "Association of Jewish Refugees, London",
    reference: `Seite ${issue.pages.join(", ")}`,
    landingUrl: issue.url,
    facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    matchedIn: "details",
  };
}

/**
 * The monthly of the Jewish refugees from Germany and Austria in Britain, since 1946: births, marriages, deaths, and the notices of people
 * looking for each other. Full-text search of the site; it takes about ten seconds and names issue and page only.
 * `savedSearch: false`: old issues do not change, and the new ones name descendants.
 */
export const ajrAdapter: ArchiveAdapter = {
  id: "ajr",
  label: "AJR Journal (jüdische Flüchtlinge in Großbritannien, ab 1946)",
  role: "records",
  savedSearch: false,
  minTimeoutMs: 75_000,

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    // It looks for the words as typed, so a name goes in as a notice prints it: given name first.
    const [surname, given] = (q.name ?? "").split(",");
    const name = queryWords(given ? `${given} ${surname}` : (surname ?? "")).join(" ");
    if (!name) return { records: [] };
    const range = q.years ? yearRange(q.years, "AJR Journal") : undefined;
    const issues = new Map<string, Issue>();
    for (const text of wordings(name)) {
      // One year at most is a filter of the site; longer ranges are cut here.
      const params = new URLSearchParams({ journal_search: text, journal_month: "", journal_year: range && range[0] === range[1] ? String(range[0]) : "", search_type: "journal_search" });
      for (const issue of parseIssues(await fetchText(`${AJR_SITE}/journal/?${params}`, ctx.signal))) {
        const known = issues.get(issue.url);
        issues.set(issue.url, known ? { ...known, pages: [...new Set([...known.pages, ...issue.pages])].sort((a, b) => a - b) } : issue);
      }
    }
    const all = [...issues.values()]
      .filter((i) => !range || (Number(i.month.slice(0, 4)) >= range[0] && Number(i.month.slice(0, 4)) <= range[1]))
      .sort((a, b) => a.month.localeCompare(b.month));
    const offset = Number(q.cursor) || 0;
    const page = all.slice(offset, offset + q.limit);
    const next = offset + page.length;
    const wanted = queryWords(name).map(fold);
    const read = all.length <= READ;
    const records: ArchiveRecord[] = [];
    for (const issue of page) {
      let passages: string[] | undefined;
      if (read && issue.pdf) {
        try {
          const pages = await pagesOf(issue.pdf, ctx.signal);
          passages = passagesIn(pages, wanted);
        } catch (error) {
          if (ctx.signal.aborted) throw error;
        }
      }
      records.push(issueRecord(issue, passages));
    }
    return {
      records,
      total: all.length,
      cursor: page.length && next < all.length ? String(next) : undefined,
      note: all.length ? ["gezählt sind Hefte, die ältesten zuerst", read ? "" : "die Textstelle zeigt `seite <adresse> --name`"].filter(Boolean).join("; ") : undefined,
    };
  },
};
