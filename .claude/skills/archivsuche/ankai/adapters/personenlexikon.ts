import { fetchText } from "../lib/http.ts";
import { tokenize } from "../lib/relevance.ts";
import { excerpt } from "../lib/text.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const LEXIKON_SITE = "https://frankfurter-personenlexikon.de";
const DETAIL_CONCURRENCY = 3;

const clean = (html: string) =>
  decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").replace(/ ([,.;:)])/g, "$1").replace(/\( /g, "(").trim();

export interface LexikonEntry {
  id: string;
  name: string;
}

export interface LexikonArticle {
  birth?: { date?: string; place?: string };
  death?: { date?: string; place?: string };
  /** What stands between the name and the life dates: titles, professions. */
  profession?: string;
  gnd?: string;
  text?: string;
  updated?: string;
  image?: string;
}

/** The search has one field, the surname, and does not fold umlauts ("Mueller" finds nothing). */
export function surnameQueries(name: string): string[] {
  const surname = name.includes(",") ? name.split(",")[0]!.trim() : (name.trim().split(/\s+/).at(-1) ?? "");
  if (!surname) return [];
  const umlauts = surname.replace(/ae/g, "ä").replace(/oe/g, "ö").replace(/ue/g, "ü").replace(/Ae/g, "Ä").replace(/Oe/g, "Ö").replace(/Ue/g, "Ü");
  return [...new Set([surname, umlauts])];
}

export function parseLexikonList(html: string): LexikonEntry[] {
  if (!/id="views-exposed-form-personensuche/.test(html)) {
    throw new Error("Frankfurter Personenlexikon: Seite ohne Personensuche (Aufbau geändert?)");
  }
  return [...html.matchAll(/views-field-title"><span class="field-content"><a href="\/node\/(\d+)"[^>]*>([^<]*)<\/a>/g)].map((m) => ({
    id: m[1]!,
    name: clean(m[2]!),
  }));
}

/** "* 3.3.1898 Ffm." -> date and place; a date with a doubt ("oder …") stays whole as the date. */
function lifeEvent(raw: string | undefined): { date?: string; place?: string } | undefined {
  const text = raw?.replace(/[,;.\s]+$/, "").trim();
  if (!text) return undefined;
  const m = /^((?:(?:um|vor|nach|ca\.)\s+)?(?:\d{1,2}\.\d{1,2}\.)?\d{3,4})(?:\s+(\p{Lu}[^()]*))?$/u.exec(text);
  return m ? { date: m[1], place: m[2]?.replace(/^Ffm$/, "Frankfurt am Main") } : { date: text };
}

export function parseLexikonArticle(html: string): LexikonArticle {
  const head = /<div class="kopfangaben">([\s\S]*?)<\/div>/.exec(html)?.[1];
  const line = head ? clean(head) : "";
  const birth = /\*\s*([^†]+)/.exec(line);
  const death = /†\s*(.+)$/.exec(line);
  const before = line.split(/[*†]/)[0]!.trim();
  const body = /<div class="artikeltext">([\s\S]*?)(?:<div class="reference-group|<br>\s*GND:|<\/article>)/.exec(html)?.[1];
  const gnd = /d-nb\.info\/gnd\/([\dX-]+)/.exec(html)?.[1];
  const image = /<img[^>]*src="([^"]+)"[^>]*class="portrait-style"/.exec(html)?.[1];
  return {
    birth: lifeEvent(birth?.[1]),
    death: lifeEvent(death?.[1]),
    profession: before || undefined,
    gnd,
    text: body ? clean(body.replace(/<div class="custom-tooltip"[\s\S]*?<\/div>/g, "")) || undefined : undefined,
    updated: /Stand des Artikels:\s*([\d.]+)/.exec(html)?.[1],
    image: image ? new URL(decodeEntities(image), LEXIKON_SITE).toString() : undefined,
  };
}

/**
 * Frankfurter Personenlexikon (Frankfurter Bürgerstiftung): edited biographies of Frankfurt
 * people, each with its sources down to the shelfmark. Its public search takes a surname only,
 * so the last word of the name is searched and the given names pick among the results. People who
 * are only mentioned inside somebody else's article are not found (there is no full-text search).
 */
export const personenlexikonAdapter: ArchiveAdapter = {
  id: "personenlexikon",
  label: "Frankfurter Personenlexikon",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const name = (q.name ?? "").trim();
    const queries = surnameQueries(name);
    if (!queries.length) return { records: [] };
    const lists = await Promise.all(
      queries.map(async (surname) => {
        const url = new URL(`${LEXIKON_SITE}/personensucheoeffentlich`);
        url.searchParams.set("field_nachname_value_op", "contains");
        url.searchParams.set("field_nachname_value", surname);
        return parseLexikonList(await fetchText(url.toString(), ctx.signal));
      }),
    );
    const found = [...new Map(lists.flat().map((e) => [e.id, e])).values()];

    // "contains" finds Mayer for May: entries with the surname as a whole word come first.
    const surnames = new Set(queries.flatMap((s) => tokenize(s)));
    const whole = (e: LexikonEntry) => tokenize(e.name).some((t) => surnames.has(t));
    found.sort((a, b) => Number(whole(b)) - Number(whole(a)));
    const given = tokenize(name).filter((t) => !surnames.has(t));
    const exact = given.length ? found.filter((e) => whole(e) && given.every((t) => tokenize(e.name).includes(t))) : found;
    const entries = exact.length ? exact : found;

    const offset = Number(q.cursor) || 0;
    const page = entries.slice(offset, offset + q.limit);
    const articles = new Map<string, LexikonArticle>();
    let failed = 0;
    for (let i = 0; i < page.length; i += DETAIL_CONCURRENCY) {
      await Promise.all(
        page.slice(i, i + DETAIL_CONCURRENCY).map(async (e) => {
          try {
            articles.set(e.id, parseLexikonArticle(await fetchText(`${LEXIKON_SITE}/node/${e.id}`, ctx.signal)));
          } catch {
            failed++;
          }
        }),
      );
    }
    const notes = [
      given.length && !exact.length && found.length ? `Kein Artikel zu „${name}“; gezeigt sind die Artikel zum Nachnamen.` : "",
      failed ? `${failed} Artikel nicht geladen; diese Treffer nur mit Namen.` : "",
    ].filter(Boolean);
    const next = offset + page.length;
    return {
      records: page.map((e) => lexikonRecord(e, articles.get(e.id))),
      total: entries.length,
      cursor: page.length && next < entries.length ? String(next) : undefined,
      note: notes.join(" ") || undefined,
    };
  },
};

/**
 * The whole article for reading. The sources stand after the text and are cut separately: a long
 * biography would otherwise push the shelfmarks, which a researcher needs most, past the limit.
 */
export function lexikonText(html: string, max: number): { title?: string; text: string; truncated?: boolean } {
  const plain = html.replace(/<div class="custom-tooltip"[\s\S]*?<\/div>/g, "");
  const title = /<h2 class="block__title">\s*<span>([^<]*)<\/span>\s*<\/h2>\s*<div class="block__content">\s*<article>/.exec(plain)?.[1];
  const article = parseLexikonArticle(plain);
  const head = /<div class="kopfangaben">([\s\S]*?)<\/div>/.exec(plain)?.[1];
  if (!head && !article.text) throw new Error("Frankfurter Personenlexikon: kein Artikel auf dieser Seite.");
  const after = plain.slice(plain.indexOf('class="artikeltext"'));
  const from = after.search(/<div class="reference-group/);
  const to = after.search(/GND:|©/);
  const sources = from >= 0 ? clean(after.slice(from, to > from ? to : undefined).replace(/<\/b>/g, "</b> ")) : "";
  const cut = (text: string) => (text.length > max ? `${text.slice(0, max)} …` : text);
  const parts = [head ? clean(head) : "", cut(article.text ?? ""), sources ? `Nachweise: ${cut(sources)}` : "", article.updated ? `Stand: ${article.updated}` : ""];
  return {
    title: title ? clean(title) : undefined,
    text: parts.filter(Boolean).join("\n\n"),
    truncated: (article.text?.length ?? 0) > max || sources.length > max || undefined,
  };
}

function lexikonRecord(e: LexikonEntry, a: LexikonArticle = {}): ArchiveRecord {
  const facts: { label: string; value: string }[] = [];
  if (a.profession) facts.push({ label: "Kopfzeile", value: a.profession });
  if (a.gnd) facts.push({ label: "GND", value: a.gnd });
  if (a.updated) facts.push({ label: "Stand", value: a.updated });
  return {
    source: "personenlexikon",
    sourceId: e.id,
    title: e.name,
    personName: e.name,
    role: "unknown",
    birth: a.birth,
    death: a.death,
    documentType: "Lexikonartikel",
    holdingInstitution: "Frankfurter Bürgerstiftung",
    landingUrl: `${LEXIKON_SITE}/node/${e.id}`,
    preview: a.text ? excerpt(a.text) : undefined,
    facts: facts.length ? facts : undefined,
    image: a.image ? { url: a.image } : undefined,
  };
}
