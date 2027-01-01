import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { allWords, queryWords, spellings } from "./fts.ts";
import { USER_AGENT } from "./http.ts";

/**
 * People who fled to Switzerland, from two lists held as one local copy: the personal files of the federal police
 * (Swiss Federal Archives, E4264) and the register of those stopped at Geneva's border from 1939 to 1945. A live name search at the federal
 * archives reads five million titles and takes half a minute; following the archive plan instead gives all 100,000 files in seconds.
 */
export const LINDAS = "https://lindas.admin.ch/query";
export const GENEVA_PDF = "https://archives-etat-ge.ch/wp-content/uploads/2023/06/site_archives/files/imce/pdf/refugies_1939-1945/listes/complet_2009.pdf";
export const SCHWEIZ_FILE = "schweiz.sqlite";
export const MAX_AGE_DAYS = 90;
/** Later files are about other refugees, many of them still alive. */
const LAST_YEAR = 1950;
const MIN_FILES = 80_000;
const MIN_GENEVA = 20_000;

/** Series of E4264 by their number in the archive's own database. */
export const SERIES: Record<string, string> = {
  "3845984": "N: Flüchtlinge und Ausländer, Aufenthalt, Wegweisung, Internierung",
  "3845986": "P: Ausweisschriften für Ausländer, Nansenpässe, Flüchtlingsunterstützung",
  "3845979": "G: Nachforschungen",
  "3845998": "Z: Ausweisungen (NSDAP und andere)",
};

export interface SwissPerson {
  name: string;
  birth?: string;
  /** Spellings the Geneva list gives below the name. */
  variants?: string[];
}

export interface SwissEntry {
  /** The archive's number, or for Geneva name and birth date. */
  key: string;
  source: "bar" | "genf";
  people: SwissPerson[];
  title?: string;
  series?: string;
  reference?: string;
  fileNumber?: string;
  period?: string;
  access?: string;
  nationality?: string;
  /** Page of the Geneva PDF. */
  page?: number;
}

const SMALL: Record<string, true> = { GEB: true, ALIAS: true, VON: true, DE: true, NEE: true, UND: true, ODER: true };

/** "OPPENHEIMER-CAHN" reads better as "Oppenheimer-Cahn"; text in mixed case is left alone. */
export function readable(text: string): string {
  if (/\p{Ll}/u.test(text)) return text;
  return text.replace(/\p{L}+/gu, (w, at: number) => (SMALL[w] && at > 0 ? w.toLowerCase() : w[0]! + w.slice(1).toLowerCase()));
}

const BIRTH = /\d{1,2}\.\d{1,2}\.\d{4}|\b(?:1[6-9]\d\d|18xx|19xx)\b/;

/** "STRAUS, SIEGI, 06.05.1905; STRAUS-KEMPEL, CATHERINE, 06.04.1907", "Ekis, Léo (26.03.1889)", "Brazda, Dalibor, 9.9.1921; Valerie, 18.8.1922". */
export function peopleOf(title: string): SwissPerson[] {
  let surname: string | undefined;
  return title.split(";").flatMap((part) => {
    const birth = BIRTH.exec(part);
    let name = readable((birth ? part.slice(0, birth.index) : part).replace(/\[[^\]]*\]/g, "").replace(/[\s,.(*]+$/, "").trim());
    if (!name) return [];
    if (name.includes(",")) surname = name.split(",")[0];
    // Only a first name before the date: a child or spouse listed under the surname before.
    else if (birth && surname && !name.includes(" ")) name = `${surname}, ${name}`;
    return [{ name, ...(birth && !birth[0].includes("x") ? { birth: birth[0] } : {}) }];
  });
}

interface Cell {
  value: string;
}

async function loadSeries(id: string, signal?: AbortSignal): Promise<SwissEntry[]> {
  const query = `PREFIX r: <https://www.ica.org/standards/RiC/ontology#> PREFIX s: <https://schema.ld.admin.ch/>
SELECT ?x ?title ?code ?number ?period ?access FROM <https://lindas.admin.ch/sfa/ais> WHERE {
  ?x r:isOrWasIncludedIn+ <https://culture.ld.admin.ch/ais/${id}> ; r:title ?title ; r:isAssociatedWithDate ?date .
  ?date r:beginningDate ?begin FILTER(STR(?begin) < "${LAST_YEAR + 1}")
  OPTIONAL { ?date r:expressedDate ?period } OPTIONAL { ?x s:referenceCode ?code } OPTIONAL { ?x s:referenceNumber ?number }
  OPTIONAL { ?x r:isAssociatedWithRule/r:name ?access FILTER(LANG(?access) = "de") }
}`;
  const res = await fetch(LINDAS, {
    method: "POST",
    signal,
    headers: { "user-agent": USER_AGENT, accept: "application/sparql-results+json", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ query }),
  });
  if (!res.ok) throw new Error(`Schweizerisches Bundesarchiv: ${LINDAS} -> HTTP ${res.status}`);
  const answer = (await res.json()) as { results?: { bindings?: Record<string, Cell | undefined>[] } };
  if (!answer.results?.bindings) throw new Error("Schweizerisches Bundesarchiv: Antwort ohne Liste (Schnittstelle geändert?)");
  return answer.results.bindings.flatMap((b): SwissEntry[] => {
    // The levels above the files have codes such as "E4264#N22000"; a file's ends in an asterisk.
    if (!b.x || !b.title || !b.code?.value.endsWith("*")) return [];
    return [{
      key: b.x.value.split("/").at(-1)!,
      source: "bar",
      title: b.title.value.trim(),
      people: peopleOf(b.title.value),
      series: SERIES[id],
      reference: b.code.value,
      fileNumber: b.number?.value,
      period: b.period?.value,
      access: b.access?.value,
    }];
  });
}

export interface TextItem {
  x: number;
  y: number;
  text: string;
}

// Left edges of the four columns; spellings stand 6 points further in, in the same column.
const COLUMNS = [19.8, 217.8, 385.8, 463.8] as const;
const INDENT = 3;

/** The Geneva list, page by page. A person's further spellings can run on to the next page. */
export function parseGeneva(pages: TextItem[][]): SwissEntry[] {
  const found: { name: string; given: string; birth: string; nation: string; variants: string[]; page: number }[] = [];
  pages.forEach((items, index) => {
    const lines = new Map<number, TextItem[]>();
    for (const item of items) {
      if (!item.text.trim()) continue;
      const y = Math.round(item.y);
      lines.set(y, [...(lines.get(y) ?? []), item]);
    }
    for (const [, line] of [...lines].sort((a, b) => b[0] - a[0])) {
      line.sort((a, b) => a.x - b.x);
      const cells = COLUMNS.map((left, c) => {
        const own = line.filter((i) => i.x >= left - INDENT && i.x < (COLUMNS[c + 1] ?? Infinity) - INDENT);
        return { text: own.map((i) => i.text.trim()).join(" "), inset: own.length > 0 && own[0]!.x > left + INDENT };
      });
      const [name, given, birth, nation] = cells as [typeof cells[0], typeof cells[0], typeof cells[0], typeof cells[0]];
      // Heading, rule and the single letter above each section.
      if (/^(?:Archives d'Etat|Personnes enregistr|Nom\(s\)|-{5})/.test(line.map((i) => i.text.trim()).join(" ")) || (/^\p{L}$/u.test(name.text) && !given.text && !nation.text)) continue;
      const last = found.at(-1);
      if (name.text && !name.inset && (given.text || birth.text || nation.text)) {
        found.push({ name: name.text, given: given.text, birth: birth.text, nation: nation.text, variants: [], page: index + 1 });
        continue;
      }
      if (!last) continue;
      if (name.text) {
        if (name.inset) last.variants.push(name.text);
        else last.name += ` ${name.text}`;
      }
      if (given.text) {
        if (given.inset) last.variants.push(given.text);
        // "Marguerite-Charlotte-" runs on as "Louise".
        else last.given += last.given.endsWith("-") ? given.text : ` ${given.text}`;
      }
      if (nation.text) last.nation += ` ${nation.text}`;
    }
  });
  return found.map((f) => ({
    key: `genf:${[f.name, f.given, f.birth].join("|")}`,
    source: "genf",
    people: [{
      name: [readable(f.name), readable(f.given)].filter(Boolean).join(", "),
      ...(f.birth ? { birth: f.birth } : {}),
      ...(f.variants.length ? { variants: f.variants.map(readable) } : {}),
    }],
    nationality: f.nation || undefined,
    page: f.page,
  }));
}

async function loadGeneva(signal?: AbortSignal): Promise<SwissEntry[]> {
  const res = await fetch(GENEVA_PDF, { signal, headers: { "user-agent": USER_AGENT } });
  if (!res.ok) throw new Error(`Staatsarchiv Genf: PDF -> HTTP ${res.status}`);
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(await res.arrayBuffer()));
  const pages: TextItem[][] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    pages.push(items.flatMap((i) => ("str" in i ? [{ x: i.transform[4] as number, y: i.transform[5] as number, text: i.str }] : [])));
  }
  return parseGeneva(pages);
}

const SCHEMA = `
CREATE TABLE entries (id INTEGER PRIMARY KEY, source TEXT NOT NULL, key TEXT UNIQUE NOT NULL, data TEXT NOT NULL);
CREATE TABLE people (id INTEGER PRIMARY KEY, entry INTEGER NOT NULL, name TEXT NOT NULL);
CREATE VIRTUAL TABLE words USING fts5(name, content='', tokenize="unicode61 remove_diacritics 2");
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export interface SwissCopy {
  files: number;
  geneva: number;
  fetchedAt: string;
}

/** Writes a new copy that replaces the old one only when it is complete. */
export function buildSchweiz(dataDir: string, entries: SwissEntry[], { minFiles = MIN_FILES, minGeneva = MIN_GENEVA } = {}): SwissCopy {
  const files = entries.filter((e) => e.source === "bar").length;
  if (files < minFiles || entries.length - files < minGeneva) {
    throw new Error(`Schweiz: nur ${files} Dossiers und ${entries.length - files} Namen aus Genf gelesen (Aufbau geändert?); eine alte Kopie bleibt.`);
  }
  mkdirSync(dataDir, { recursive: true });
  const target = join(dataDir, SCHWEIZ_FILE);
  const draft = `${target}.${process.pid}.tmp`;
  rmSync(draft, { force: true });
  const db = new DatabaseSync(draft);
  try {
    db.exec(`PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; ${SCHEMA} BEGIN`);
    const addEntry = db.prepare("INSERT OR IGNORE INTO entries (source, key, data) VALUES (?,?,?)");
    const addPerson = db.prepare("INSERT INTO people VALUES (?,?,?)");
    const addWords = db.prepare("INSERT INTO words (rowid, name) VALUES (?,?)");
    let person = 0;
    const kept = { bar: 0, genf: 0 };
    for (const e of entries) {
      const { changes, lastInsertRowid } = addEntry.run(e.source, e.key, JSON.stringify(e));
      // The same file can hang in two places of the archive plan, and Geneva lists some people twice.
      if (!changes) continue;
      kept[e.source]++;
      for (const p of e.people) {
        addPerson.run(++person, lastInsertRowid, p.name.toLowerCase());
        addWords.run(person, [p.name, ...(p.variants ?? [])].join(" "));
      }
    }
    const copy = { files: kept.bar, geneva: kept.genf, fetchedAt: new Date().toISOString() };
    const meta = db.prepare("INSERT INTO meta VALUES (?,?)");
    for (const [key, value] of Object.entries(copy)) meta.run(key, String(value));
    db.exec("COMMIT");
    db.close();
    renameSync(draft, target);
    return copy;
  } catch (error) {
    if (db.isOpen) db.close();
    rmSync(draft, { force: true });
    throw error;
  }
}

export async function refreshSchweiz(dataDir: string, signal?: AbortSignal): Promise<SwissCopy> {
  const geneva = loadGeneva(signal);
  // Handled below; without this an early failure would end the process.
  geneva.catch(() => undefined);
  const entries: SwissEntry[] = [];
  // One after the other: each answer is some megabytes from a public service.
  for (const id of Object.keys(SERIES)) entries.push(...(await loadSeries(id, signal)));
  return buildSchweiz(dataDir, [...entries, ...(await geneva)]);
}

export class SchweizStore {
  private readonly db: DatabaseSync;

  constructor(dataDir: string) {
    this.db = new DatabaseSync(join(dataDir, SCHWEIZ_FILE), { readOnly: true });
  }

  static exists(dataDir: string): boolean {
    return existsSync(join(dataDir, SCHWEIZ_FILE));
  }

  info(): SwissCopy {
    const meta = Object.fromEntries((this.db.prepare("SELECT key, value FROM meta").all() as { key: string; value: string }[]).map((r) => [r.key, r.value]));
    return { files: Number(meta.files), geneva: Number(meta.geneva), fetchedAt: meta.fetchedAt! };
  }

  /** All words in one person's name. Whole words come before beginnings, and "Oppenheimer, Bruno" before "Baer-Oppenheimer, Anna". */
  search(terms: string, limit: number, offset: number): { entries: SwissEntry[]; bar: number; geneva: number } {
    const query = allWords(terms);
    if (!query) return { entries: [], bar: 0, geneva: 0 };
    const hits = "SELECT p.entry FROM words JOIN people p ON p.id = words.rowid WHERE words MATCH ?";
    const surnames = queryWords(terms).flatMap(spellings);
    const rows = this.db
      .prepare(
        `SELECT e.data FROM words JOIN people p ON p.id = words.rowid JOIN entries e ON e.id = p.entry WHERE words MATCH ?
         GROUP BY e.id ORDER BY e.id NOT IN (${hits}), MIN(CASE WHEN ${surnames.map(() => "p.name GLOB ?").join(" OR ")} THEN 0 ELSE 1 END), MIN(p.name), e.id LIMIT ? OFFSET ?`,
      )
      .all(query, query.replaceAll("*", ""), ...surnames.map((s) => `${s}[, -]*`), limit, offset) as { data: string }[];
    const counts = Object.fromEntries((this.db.prepare(`SELECT source, COUNT(*) AS n FROM entries WHERE id IN (${hits}) GROUP BY source`).all(query) as { source: string; n: number }[]).map((r) => [r.source, r.n]));
    return { entries: rows.map((r) => JSON.parse(r.data) as SwissEntry), bar: counts.bar ?? 0, geneva: counts.genf ?? 0 };
  }

  close(): void {
    this.db.close();
  }
}
