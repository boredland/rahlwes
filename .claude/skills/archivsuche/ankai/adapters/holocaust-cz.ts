import { queryWords } from "../lib/fts.ts";
import { fetchText } from "../lib/http.ts";
import { tokenize } from "../lib/relevance.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const HOLOCAUST_CZ_SITE = "https://www.holocaust.cz";
const DATABASE = `${HOLOCAUST_CZ_SITE}/de/opferdatenbank/`;
/** Fixed by the site. */
export const PAGE_SIZE = 20;

const clean = (html: string) =>
  decodeEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .replace(/(\d{1,2}\.) (\d{1,2}\.) (\d{4})/g, "$1$2$3")
    .replace(/ ([.,)])/g, "$1")
    .trim();

export interface Victim {
  path: string;
  name: string;
  lines: string[];
  photo?: string;
}

export function parseVictims(html: string): { total: number; victims: Victim[] } {
  // Without this line the page shows chance victims: the form was not understood.
  const count = /Gefunden:\s*(\d+)/.exec(html)?.[1];
  if (!count) throw new Error("holocaust.cz: Seite ohne Trefferzahl (Formular oder Aufbau geändert?)");
  const victims = html.split('<div class="victims-wrapper">').slice(1).flatMap((block): Victim[] => {
    const entry = /<p>\s*<a href="([^"]+)">([^<]*)<\/a>([\s\S]*?)<\/p>/.exec(block);
    if (!entry) return [];
    const photo = /<img src="([^"]+)"/.exec(block)?.[1];
    return [{
      path: new URL(entry[1]!, HOLOCAUST_CZ_SITE).pathname,
      name: clean(entry[2]!),
      lines: entry[3]!.split(/<br\s*\/?>/).map(clean).filter(Boolean),
      photo: photo && !photo.includes("no-image") ? photo : undefined,
    }];
  });
  return { total: Number(count), victims };
}

/** "Ermordet 14.02.1943 Theresienstadt.", sometimes with the year alone. */
const moment = (line: string | undefined) => {
  const found = /^\p{L}+\s*((?:\d{1,2}\.\d{1,2}\.)?\d{4})?\.?\s*(.*?)\.?$/u.exec(line ?? "");
  return found && (found[1] || found[2]) ? { ...(found[1] ? { date: found[1] } : {}), ...(found[2] ? { place: found[2] } : {}) } : undefined;
};

export function victimRecord(v: Victim, name: string): ArchiveRecord {
  const born = v.lines.find((l) => l.startsWith("Geboren"));
  const murdered = v.lines.find((l) => l.startsWith("Ermordet"));
  const rest = v.lines.filter((l) => l !== born && l !== murdered);
  const words = tokenize(v.name);
  // The surname is searched as part of a word, so "May" also brings "Allmayer".
  const whole = queryWords(name).every((w) => umlautForms(w).flatMap(tokenize).some((f) => words.some((x) => x === f || (f.length >= 5 && x.startsWith(f)))));
  const facts: [string, string | undefined][] = [
    ["Orte", rest.join(" ") || undefined],
    ["Schicksal", murdered ? "ermordet" : undefined],
  ];
  return {
    source: "holocaust-cz",
    sourceId: /\/(\d+)-/.exec(v.path)?.[1] ?? v.path,
    title: v.name,
    personName: v.name,
    role: "victim",
    birth: moment(born),
    death: moment(murdered),
    documentType: "Eintrag in der Opferdatenbank",
    holdingInstitution: "Institut Theresienstädter Initiative, Prag",
    landingUrl: HOLOCAUST_CZ_SITE + v.path,
    facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    image: v.photo ? { url: v.photo } : undefined,
    ...(whole ? {} : { matchedIn: "details" as const }),
  };
}

/** One person's page: birth name, transports with the person's number, scanned documents. */
export function victimText(html: string): { title?: string; text: string } {
  const start = html.indexOf("<h1");
  const end = html.indexOf("<!-- /content -->", start);
  if (start < 0 || end < 0) throw new Error("holocaust.cz: unter dieser Adresse steht kein Eintrag.");
  const content = html.slice(start, end);
  const title = clean(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(content)?.[1] ?? "");
  const lines = (/<p>([\s\S]*?)<\/p>/.exec(content)?.[1] ?? "").split(/<br\s*\/?>/).map(clean).filter(Boolean);
  const documents = [...content.matchAll(/<a href="([^"]+)">\s*<div class="victim-documents-picture">[\s\S]*?<span>([\s\S]*?)<\/span>/g)].map(([, url, label]) => `- ${clean(label!)}: ${url}`);
  if (!lines.length) throw new Error("holocaust.cz: Eintrag ohne lesbare Angaben (Aufbau geändert?)");
  return { title: title || undefined, text: [...lines, ...(documents.length ? ["Dokumente:", ...documents] : [])].join("\n") };
}

/** The site ignores accents ("Muller" finds "Müller") but takes "Mueller" for another name. */
function umlautForms(text: string): string[] {
  return [...new Set([text.replace(/ae/gi, "ä").replace(/oe/gi, "ö").replace(/(?<!q)ue/gi, "ü"), text.replace(/ä/gi, "ae").replace(/ö/gi, "oe").replace(/ü/gi, "ue")])];
}

/** "Amalie Oppenheimer" or "Oppenheimer, Amalie": surname and first names go into fields of their own. */
export function nameForms(name: string): { surname: string; firstname: string }[] {
  const [beforeComma, afterComma] = name.split(",");
  const words = queryWords(beforeComma!);
  const given = afterComma === undefined ? words.slice(0, -1) : queryWords(afterComma);
  const surname = afterComma === undefined ? words.slice(-1) : words;
  if (!surname.length) return [];
  return umlautForms(surname.join(" ")).flatMap((s) => umlautForms(given.join(" ")).map((f) => ({ surname: s, firstname: f })));
}

/**
 * holocaust.cz, the database of victims of the Theresienstadt Initiative Institute: people deported to Theresienstadt or from
 * the Czech lands. For Frankfurt these are the transports to Theresienstadt. Search form by GET, allowed by `robots.txt`.
 */
export const holocaustCzAdapter: ArchiveAdapter = {
  id: "holocaust-cz",
  label: "holocaust.cz, Opferdatenbank Theresienstadt",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const name = (q.name ?? "").trim();
    const forms = nameForms(name);
    if (!forms.length) return { records: [] };
    const offset = Number(q.cursor) || 0;
    let before = 0;
    let shown: Victim[] = [];
    // One spelling after the other; the next one begins where the one before ends.
    for (const form of forms) {
      const within = Math.max(0, offset - before);
      const page = Math.floor(within / PAGE_SIZE) + 1;
      const params = new URLSearchParams({ searchSurname: form.surname, ...(form.firstname ? { searchFirstname: form.firstname } : {}) });
      const { total, victims } = parseVictims(await fetchText(`${DATABASE}${page > 1 ? `seite/${page}/` : ""}?${params}`, ctx.signal));
      if (total > within && !victims.length) throw new Error("holocaust.cz: Trefferzahl ohne Einträge (Aufbau geändert?)");
      if (!shown.length && total > within) shown = victims.slice(within % PAGE_SIZE, (within % PAGE_SIZE) + q.limit);
      before += total;
    }
    const next = offset + shown.length;
    return {
      records: shown.map((v) => victimRecord(v, name)),
      total: before,
      cursor: shown.length && next < before ? String(next) : undefined,
      note: before ? "Nachname auch als Teil eines längeren Namens" : undefined,
    };
  },
};
