import { queryWords, spellings } from "../lib/fts.ts";
import { fetchText } from "../lib/http.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const DES_SITE = "https://des.genealogy.net";
const SEARCH = `${DES_SITE}/eingabe-verlustlisten/search`;
/** Fixed by the site. */
const PAGE_SIZE = 50;
/** Requests per search for the ways a name may be written; each takes about 0.2 s. */
const MAX_FORMS = 12;

/**
 * Given names as the lists print them besides the full form. The site compares whole words, so "Friedrich" misses every "Friedr.",
 * and a wildcard brings Franz and Frieda along. It ignores the full stop.
 */
const GIVEN: Record<string, string[]> = {
  albert: ["Alb"],
  alexander: ["Alex"],
  alfred: ["Alfr"],
  andreas: ["Andr"],
  august: ["Aug"],
  bernhard: ["Bernh"],
  carl: ["Karl"],
  christian: ["Christ"],
  eduard: ["Ed"],
  ferdinand: ["Ferd"],
  friedrich: ["Friedr", "Fritz"],
  fritz: ["Friedrich", "Friedr"],
  georg: ["Gg"],
  gustav: ["Gust"],
  heinrich: ["Heinr"],
  hermann: ["Herm", "Herrmann"],
  jacob: ["Jakob", "Jak"],
  jakob: ["Jacob", "Jak"],
  johann: ["Joh"],
  johannes: ["Joh"],
  josef: ["Joseph", "Jos"],
  joseph: ["Josef", "Jos"],
  karl: ["Carl"],
  ludwig: ["Ludw"],
  max: ["Maximilian"],
  siegfried: ["Siegfr"],
  siegmund: ["Sigmund"],
  sigmund: ["Siegmund"],
  theodor: ["Theod"],
  wilhelm: ["Wilh"],
};

/** Towns printed with C before the spelling reform. */
const OLD_TOWNS: Record<string, string> = { köln: "Cöln", koeln: "Cöln", kassel: "Cassel", koblenz: "Coblenz", krefeld: "Crefeld", kottbus: "Cottbus" };

/** Entered behind the surname ("Bülow, von"), often left out. */
const PARTICLES: Record<string, true> = { von: true, van: true, de: true, der: true, zu: true, vom: true };

interface Asked {
  lastname: string;
  firstname: string;
  place: string;
}

const typed = (word: string, forms: string[]) => [word, ...forms.filter((f) => f.toLowerCase() !== word.toLowerCase()).map((f) => f[0]!.toUpperCase() + f.slice(1))];

/** Every combination of surname, given name and town spelling, the ones as typed first. "Müller" and "Mueller" are two names there. */
export function forms(surname: string, given: string[], place = ""): Asked[] {
  const first = given.filter((w) => !PARTICLES[w.toLowerCase()]);
  const surnames = typed(surname, spellings(surname));
  const givens = first.length ? typed(first.join(" "), first.length === 1 ? [...(GIVEN[first[0]!.toLowerCase()] ?? []), ...spellings(first[0]!)] : []) : [""];
  const old = OLD_TOWNS[place.toLowerCase()];
  const places = old ? [place, old] : [place];
  return givens.flatMap((firstname) => surnames.flatMap((lastname) => places.map((p) => ({ lastname, firstname, place: p }))));
}

/** Every field has to be sent, empty ones too: without them the site shows the bare form and no error. */
function searchUrl(a: Asked, page: number): string {
  const empty = ["value02", "value03", "value04", "value05", "value06", "value08", "value09", "pageValue01", "pageValue02", "pageName"];
  return `${SEARCH}?${new URLSearchParams([
    ["lastname", a.lastname],
    ["firstname", a.firstname],
    ["value01", a.place],
    ...empty.map((field) => [field, ""]),
    ["search", "Search"],
    ["page", String(page)],
    ["sort", "firstname"],
  ])}`;
}

const clean = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const germanDate = (iso: string) => iso.replace(/^(\d{4})-(\d\d)-(\d\d)$/, "$3.$2.$1");

export function parseResults(html: string): { total: number; records: ArchiveRecord[] } {
  const count = /Es wurden\s*<span>([\d.,]+)<\/span>/.exec(html)?.[1];
  if (!count) {
    if (/No matching entries found|Keine passenden Einträge gefunden/.test(html)) return { total: 0, records: [] };
    throw new Error("Verlustlisten: Ergebnisseite ohne Trefferzahl (Aufbau geändert?)");
  }
  const table = html.slice(html.indexOf("Es wurden"));
  const headings = [...table.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map((m) => clean(m[1]!));
  const column = (name: string) => {
    const i = headings.indexOf(name);
    if (i < 0) throw new Error(`Verlustlisten: Spalte „${name}“ fehlt (Aufbau geändert?)`);
    return i;
  };
  const at = { last: column("Last name"), first: column("First name"), place: column("Ort"), list: column("Liste"), unit: column("Reg. o.ä."), status: column("Status"), rank: column("Dienstgrad"), remark: column("Bemerkung"), born: column("Geburtsdatum"), issue: column("Ausgabe"), date: column("Datum"), page: column("Page") };
  const records = table.split(/<tr\b[^>]*>/).flatMap((row): ArchiveRecord[] => {
    const id = /\/search\/show\/(\d+)/.exec(row)?.[1];
    if (!id) return [];
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((m) => clean(m[1]!));
    const cell = (i: number) => cells[i] || undefined;
    const name = [cell(at.last), cell(at.first)].filter(Boolean).join(", ");
    const facts: [string, string | undefined][] = [
      ["Meldung", cell(at.status)],
      ["Ort laut Liste", cell(at.place)],
      ["Einheit", cell(at.unit)],
      ["Dienstgrad", cell(at.rank)],
      ["Bemerkung", cell(at.remark)],
      // Not the day of the wound or death; those are not in the lists.
      ["Liste erschienen", cell(at.date) && germanDate(cell(at.date)!)],
    ];
    return [{
      source: "verlustlisten",
      sourceId: id,
      title: name,
      personName: name,
      role: "unknown",
      birth: cell(at.born) ? { date: cell(at.born) } : undefined,
      documentType: "Verlustliste, Erster Weltkrieg",
      holdingInstitution: "Verein für Computergenealogie (CompGen), Datenerfassung",
      reference: [cell(at.list), cell(at.issue) && `Ausgabe ${cell(at.issue)}`, cell(at.page) && `Seite ${cell(at.page)}`].filter(Boolean).join(", "),
      landingUrl: `${DES_SITE}/search/show/${id}`,
      facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    }];
  });
  return { total: Number(count.replace(/[.,]/g, "")), records };
}

const LABELS: Record<string, string> = { "Page Number": "Seite", "Last name": "Nachname", "First name": "Vorname", Ort: "Ort laut Liste", "Reg. o.ä.": "Einheit", Status: "Meldung", Datum: "Liste erschienen" };

/** One entry with the address of its scan. */
export function entryText(html: string): { title?: string; text: string } {
  const rows = [...html.matchAll(/<tr\b[^>]*>\s*<td\b[^>]*>([\s\S]*?)<\/td>\s*<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((m) => [clean(m[1]!), clean(m[2]!)] as const);
  if (!rows.some(([label]) => label === "Last name")) throw new Error("Verlustlisten: Eintrag ohne lesbare Angaben (Aufbau geändert?)");
  const heading = clean(/<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "");
  const uuid = /id="entry-uuid">([0-9a-f-]{36})</.exec(html)?.[1];
  // Scripts write the slashes as "\/".
  const scan = /'0': "([^"]+)"/.exec(html)?.[1]?.replace(/\\\//g, "/");
  const lines = [
    ...rows.filter(([, value]) => value).map(([label, value]) => `${LABELS[label] ?? label}: ${germanDate(value)}`),
    ...(scan ? [`Scan der Seite: ${scan}`] : []),
    // The site asks to cite this, since its entries are still being corrected.
    ...(uuid ? [`Kennung (UUID), zum Zitieren: ${uuid}`] : []),
  ];
  return { title: heading.replace(/, page (\d+)/, ", Seite $1") || undefined, text: lines.join("\n") };
}

/**
 * The casualty lists of the German army and navy, 1914 to 1919: 8.5 million reports of the dead, wounded, missing and captured, typed in by
 * the volunteers of CompGen. `robots.txt` allows the search.
 */
export const verlustlistenAdapter: ArchiveAdapter = {
  id: "verlustlisten",
  label: "Verlustlisten Erster Weltkrieg (CompGen)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const name = (q.name ?? "").trim();
    const words = queryWords(name);
    if (!words.length) return { records: [] };
    const place = (q.place ?? "").trim();
    const comma = name.includes(",") ? queryWords(name.split(",")[0]!).filter((w) => !PARTICLES[w.toLowerCase()]) : [];
    const surname = comma.length ? comma.join(" ") : words.at(-1)!;
    const given = comma.length ? queryWords(name.slice(name.indexOf(",") + 1)) : words.slice(0, -1);

    const pages = new Map<string, { total: number; records: ArchiveRecord[] }>();
    const load = async (asked: Asked, page: number) => {
      const url = searchUrl(asked, page);
      const known = pages.get(url);
      if (known) return known;
      const answer = parseResults(await fetchText(url, ctx.signal));
      if (answer.total > page * PAGE_SIZE && !answer.records.length) throw new Error("Verlustlisten: Trefferzahl ohne Einträge (Aufbau geändert?)");
      pages.set(url, answer);
      return answer;
    };
    /** One after the other: the site belongs to volunteers. */
    const count = async (all: Asked[]) => {
      const asked: { form: Asked; total: number }[] = [];
      for (const form of all.slice(0, MAX_FORMS)) asked.push({ form, total: (await load(form, 0)).total });
      return { asked, total: asked.reduce((n, a) => n + a.total, 0), left: Math.max(0, all.length - MAX_FORMS) };
    };

    let found = await count(forms(surname, given, place));
    let reading: string | undefined;
    if (!found.total && !comma.length && words.length > 1) {
      const rest = words.slice(1);
      found = await count(forms(words[0]!, rest, place));
      if (found.total) reading = `„${words[0]}“ als Nachname gelesen`;
      else if (!place) {
        found = await count(forms(words[0]!, [], rest.join(" ")));
        if (found.total) reading = `„${words[0]}“ als Nachname, „${rest.join(" ")}“ als Ort gelesen`;
      }
    }

    const offset = Number(q.cursor) || 0;
    const records: ArchiveRecord[] = [];
    let before = 0;
    for (const { form, total } of found.asked) {
      for (let i = Math.max(0, offset + records.length - before); i < total && records.length < q.limit; ) {
        const page = (await load(form, Math.floor(i / PAGE_SIZE))).records.slice(i % PAGE_SIZE, (i % PAGE_SIZE) + q.limit - records.length);
        if (!page.length) throw new Error("Verlustlisten: eine Seite der Trefferliste ist kürzer als angekündigt");
        records.push(...page);
        i += page.length;
      }
      before += total;
    }
    const next = offset + records.length;
    const written = found.asked.filter((a) => a.total).map((a) => `${[a.form.firstname, a.form.lastname, a.form.place && `(${a.form.place})`].filter(Boolean).join(" ")}: ${a.total}`);
    return {
      records,
      total: found.total,
      cursor: records.length && next < found.total ? String(next) : undefined,
      note: [
        reading,
        written.length > 1 ? written.join(", ") : "",
        found.left ? `${found.left} weitere Schreibweisen nicht gefragt` : "",
        q.years ? "--jahre wirkt hier nicht" : "",
      ].filter(Boolean).join("; ") || undefined,
    };
  },
};
