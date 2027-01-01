import { setTimeout } from "node:timers/promises";
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DatabaseSync } from "node:sqlite";
import { allWords, closeTogether } from "./fts.ts";
import { USER_AGENT } from "./http.ts";
import { decodeEntities } from "./xml.ts";

/**
 * Finding aids of the Bundesarchiv, which it publishes as EAD-XML for free reuse (CC0, no
 * registration). Its own search, invenio, needs an account, and the Deutsche Digitale Bibliothek has only part
 * of the files: of 20 files of the Reichsvereinigung der Juden it had 4 (2027-01-01).
 *
 * All 5,760 finding aids are 5 GB; held here are those that name persecuted people, emigrants,
 * their property, or the offices that dealt with them.
 */
const SERVER = "https://open-data.bundesarchiv.de/ddb-bestand";
export const INVENIO = "https://invenio.bundesarchiv.de/invenio/direktlink";
export const BUNDESARCHIV_FILE = "bundesarchiv.sqlite";

export const HOLDINGS = [
  "R_8150", // Reichsvereinigung der Juden
  "R_1509", // Reichssippenamt
  "R_87", // enemy property
  "R_179", // "Euthanasie": patients' files
  "R_9361-V", // Reichskulturkammer, personal files
  "R_9361-I", // NSDAP, correspondence on persons
  "R_3001", // Reichsjustizministerium, with personal files of lawyers
  "R_3003", // Oberreichsanwalt beim Reichsgericht
  "R_3016", // Volksgerichtshof
  "R_3017", // Oberreichsanwalt beim Volksgerichtshof
  "R_3018", // Nationalsozialistische Justiz
  "B_162", // Zentrale Stelle Ludwigsburg
  "B_126", // Bundesfinanzministerium, with Wiedergutmachung
  "B_323", // Treuhandverwaltung von Kulturgut
  "R_2", // Reichsfinanzministerium
  "R_1501", // Reichsministerium des Innern
  "R_4901", // Reichserziehungsministerium
  "R_36", // Deutscher Gemeindetag
  "R_55", // Propagandaministerium
  "R_56-I",
  "R_56-V", // Reichskulturkammer, Reichsschrifttumskammer
  "R_57", // Deutsches Ausland-Institut
  "R_58", // Reichssicherheitshauptamt
  "R_59", // Volksdeutsche Mittelstelle
  "R_8119-F", // Deutsche Bank
  "R_8128", // IG Farben, Frankfurt
  "R_8135", // Deutsche Revisions- und Treuhand AG
  "NS_3", // SS-Wirtschafts-Verwaltungshauptamt
  "NS_19", // Persönlicher Stab Reichsführer-SS
  ...["AU", "BU", "DA", "FL", "GR", "HE", "HI", "LU", "MA", "NA", "NE", "RA", "SA", "ST"].map((camp) => `NS_4-${camp}`), // concentration camps
  ...["BELGIEN", "ELSASS", "FRANKREICH", "LOTHRINGEN", "LUXEMBURG", "NIEDERLANDE", "POLEN", "SLOWAKEI", "SOWJETUNION"].map((land) => `R_70-${land}`), // police in occupied countries
  "R_83-ELSASS",
  "R_83-NIEDERLANDE",
];

export interface BaPerson {
  name: string;
  /** "Bemerkung: ausgewandert: Juni 1941, USA", as the finding aid gives it. */
  details: string[];
}

export interface BaFile {
  id: string;
  signature: string;
  title?: string;
  date?: string;
  persons: BaPerson[];
  /** "Enthält", notes, origin. */
  text?: string;
  fileNumber?: string;
  formerSignature?: string;
  /** Headings above the file, from the outside in. */
  section: string[];
}

export interface BaHolding {
  signature: string;
  title: string;
  /** When the Bundesarchiv made the file, "14.04.2023". */
  asOf?: string;
  files: BaFile[];
}

const clean = (xml: string) =>
  decodeEntities(xml.replace(/<[^>]+>/g, " "))
    // A "‧" marks where the old typescript broke a word.
    .replace(/\u2027/g, "")
    .replace(/\s+/g, " ")
    .trim();
const lines = (xml: string) => xml.split(/<lb\s*\/>/).map(clean).filter(Boolean);
const inside = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}(?: [^>]*)?>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]!);
const given = (text: string | undefined) => (text && !/^(?:ohne Titel|o\. ?Dat\.)$/.test(text) ? text : undefined);

export function parseHolding(xml: string): BaHolding {
  const head = xml.slice(0, 20_000);
  const signature = clean(inside(head, "unitid")[0] ?? "").replace(/^BArch /, "");
  const title = clean(inside(head, "titleproper")[0] ?? "");
  // A cut download must not pass for a short finding aid.
  if (!signature || !title || !/<\/ead>\s*$/.test(xml.slice(-200))) throw new Error("Bundesarchiv: kein vollständiges Findbuch (Aufbau geändert oder Abbruch beim Laden?)");
  const files: BaFile[] = [];
  const above: { level: string; title?: string }[] = [];
  const tags = /<c level="(\w+)"[^>]*>|<\/c>/g;
  let tag = tags.exec(xml);
  while (tag) {
    const next = tags.exec(xml);
    if (!tag[1]) {
      above.pop();
      tag = next;
      continue;
    }
    // What stands before the next tag belongs to this entry itself, not to one below it.
    const own = xml.slice(tag.index + tag[0].length, next?.index);
    const entryTitle = given(clean(inside(own, "unittitle")[0] ?? ""));
    if (tag[1] === "file") {
      const numbers = [...own.matchAll(/<unitid( type="([^"]*)")?[^>]*>([\s\S]*?)<\/unitid>/g)].map((m) => ({ type: m[2], value: clean(m[3]!) }));
      const number = (type?: string) => numbers.find((n) => n.type === type)?.value || undefined;
      const persons = inside(own, "odd").flatMap((odd) =>
        inside(odd, "p").flatMap((p) => {
          const [name, ...details] = lines(p);
          // "$$$unbekannt" is the archive's mark for a name it could not read.
          return name && !name.startsWith("$") ? [{ name, details }] : [];
        }),
      );
      const text = ["abstract", "note", "origination"].flatMap((t) => inside(own, t).flatMap(lines)).join("\n") || undefined;
      const section = above.filter((a) => a.level !== "collection").flatMap((a) => (a.title ? [a.title] : []));
      const id = /id="DE-1958_([0-9a-f-]{36})"/.exec(tag[0])?.[1];
      const fileSignature = number();
      // Thousands of entries are a number without a word; nobody can find those by searching.
      if (id && fileSignature && (entryTitle || persons.length || text)) {
        files.push({
          id,
          signature: fileSignature,
          title: entryTitle,
          date: given(clean(inside(own, "unitdate")[0] ?? "")) || undefined,
          persons,
          text,
          fileNumber: number("Aktenzeichen"),
          formerSignature: number("Altsignatur"),
          section,
        });
      }
    }
    above.push({ level: tag[1], title: entryTitle });
    tag = next;
  }
  return { signature, title, asOf: clean(/<creation>([\s\S]*?)<\/creation>/.exec(head)?.[1] ?? "") || undefined, files };
}

const SCHEMA = `
CREATE TABLE holdings (id INTEGER PRIMARY KEY, signature TEXT UNIQUE NOT NULL, title TEXT NOT NULL, asOf TEXT, files INTEGER NOT NULL);
CREATE TABLE files (id INTEGER PRIMARY KEY, holding INTEGER NOT NULL, uuid TEXT UNIQUE NOT NULL, data TEXT NOT NULL);
CREATE VIRTUAL TABLE words USING fts5(names, title, text, section, content='', tokenize="unicode61 remove_diacritics 2");
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export interface BaCopy {
  holdings: number;
  files: number;
  fetchedAt: string;
}

/** Builds a new copy that replaces the old one only when every finding aid is in it. */
export async function buildBundesarchiv(dataDir: string, sources: AsyncIterable<string>): Promise<BaCopy> {
  mkdirSync(dataDir, { recursive: true });
  const target = join(dataDir, BUNDESARCHIV_FILE);
  const draft = `${target}.${process.pid}.tmp`;
  rmSync(draft, { force: true });
  const db = new DatabaseSync(draft);
  try {
    db.exec(`PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; ${SCHEMA} BEGIN`);
    const addHolding = db.prepare("INSERT INTO holdings VALUES (?,?,?,?,?)");
    const addFile = db.prepare("INSERT INTO files VALUES (?,?,?,?)");
    const addWords = db.prepare("INSERT INTO words (rowid, names, title, text, section) VALUES (?,?,?,?,?)");
    let holdings = 0;
    let files = 0;
    for await (const xml of sources) {
      const h = parseHolding(xml);
      addHolding.run(++holdings, h.signature, h.title, h.asOf ?? null, h.files.length);
      for (const f of h.files) {
        addFile.run(++files, holdings, f.id, JSON.stringify(f));
        // The x keep two people of a list further apart than `closeTogether` reaches; FTS5 counts words only, not commas.
        addWords.run(files, f.persons.map((p) => p.name).join(" x x x "), f.title ?? "", [f.signature, f.fileNumber, f.text, ...f.persons.flatMap((p) => p.details)].filter(Boolean).join(" \n "), f.section.join(" "));
      }
    }
    if (!files) throw new Error("Bundesarchiv: kein einziger Eintrag in den Findbüchern (Aufbau geändert?); die alte Kopie bleibt.");
    const copy = { holdings, files, fetchedAt: new Date().toISOString() };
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

/** Downloads the finding aids (about 800 MB) two at a time into a temporary folder and indexes them. */
export async function refreshBundesarchiv(dataDir: string, { holdings = HOLDINGS, signal, progress }: { holdings?: string[]; signal?: AbortSignal; progress?: (line: string) => void } = {}): Promise<BaCopy> {
  mkdirSync(dataDir, { recursive: true });
  const folder = mkdtempSync(join(dataDir, "bundesarchiv-laden-"));
  const load = async (name: string) => {
    const url = `${SERVER}/DE-1958_${encodeURIComponent(name)}.xml`;
    const path = join(folder, `${name}.xml`);
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(url, { signal, headers: { "user-agent": USER_AGENT } });
        if (!res.ok || !res.body) throw new Error(`Bundesarchiv: ${url} -> HTTP ${res.status}`);
        await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(path));
        return path;
      } catch (error) {
        // The server closes connections now and then in the middle of the 60 files; an HTTP error is its real answer.
        const broken = !(error instanceof Error && /-> HTTP \d/.test(error.message));
        if (!broken || signal?.aborted) throw error;
        if (attempt === 4) throw new Error(`Bundesarchiv: ${url} bricht beim Laden ab`, { cause: error });
        await setTimeout(attempt * 3000, undefined, { signal });
      }
    }
  };
  async function* sources() {
    const ahead: Promise<string>[] = [];
    for (let i = 0; i < holdings.length || ahead.length; ) {
      while (ahead.length < 2 && i < holdings.length) {
        const started = load(holdings[i++]!);
        // Handled when its turn comes; without this an early failure would end the process.
        started.catch(() => undefined);
        ahead.push(started);
      }
      const path = await ahead.shift()!;
      progress?.(path.split("/").at(-1)!.replace(".xml", "").replace("_", " "));
      yield readFileSync(path, "utf8");
      rmSync(path);
    }
  }
  try {
    return await buildBundesarchiv(dataDir, sources());
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export type BaHit = BaFile & { holding: string; holdingTitle: string; asOf?: string };

const SELECT = "SELECT f.data, h.signature AS holding, h.title AS holdingTitle, h.asOf FROM files f JOIN holdings h ON h.id = f.holding";
type Row = { data: string; holding: string; holdingTitle: string; asOf: string | null };
const toHit = (r: Row): BaHit => ({ ...(JSON.parse(r.data) as BaFile), holding: r.holding, holdingTitle: r.holdingTitle, asOf: r.asOf ?? undefined });

export class BundesarchivStore {
  private readonly db: DatabaseSync;

  constructor(dataDir: string) {
    this.db = new DatabaseSync(join(dataDir, BUNDESARCHIV_FILE), { readOnly: true });
  }

  static exists(dataDir: string): boolean {
    return existsSync(join(dataDir, BUNDESARCHIV_FILE));
  }

  info(): BaCopy {
    const meta = Object.fromEntries((this.db.prepare("SELECT key, value FROM meta").all() as { key: string; value: string }[]).map((r) => [r.key, r.value]));
    return { holdings: Number(meta.holdings), files: Number(meta.files), fetchedAt: meta.fetchedAt! };
  }

  /** Files on a person of that name first, then those with the words side by side, then the words scattered. */
  search(terms: string, limit: number, offset: number): { hits: BaHit[]; total: number; named: number; close: number; perHolding: { holding: string; title: string; n: number }[] } {
    const all = allWords(terms);
    const near = closeTogether(terms);
    if (!all || !near) return { hits: [], total: 0, named: 0, close: 0, perHolding: [] };
    const named = `{names title} : (${near})`;
    const count = (match: string) => (this.db.prepare("SELECT COUNT(*) AS n FROM words WHERE words MATCH ?").get(match) as { n: number }).n;
    const rows = this.db
      .prepare(
        `WITH hit AS (SELECT rowid AS id, bm25(words, 10, 5, 1, 0.5) AS score FROM words WHERE words MATCH ?),
              person AS (SELECT rowid AS id FROM words WHERE words MATCH ?),
              beside AS (SELECT rowid AS id FROM words WHERE words MATCH ?)
         SELECT f.data, h.signature AS holding, h.title AS holdingTitle, h.asOf FROM hit JOIN files f ON f.id = hit.id JOIN holdings h ON h.id = f.holding
         ORDER BY hit.id NOT IN person, hit.id NOT IN beside, hit.score, hit.id LIMIT ? OFFSET ?`,
      )
      .all(all, named, near, limit, offset) as unknown as Row[];
    const perHolding = this.db
      .prepare("SELECT h.signature AS holding, h.title, COUNT(*) AS n FROM words JOIN files f ON f.id = words.rowid JOIN holdings h ON h.id = f.holding WHERE words MATCH ? GROUP BY h.id ORDER BY n DESC")
      .all(all) as { holding: string; title: string; n: number }[];
    return { hits: rows.map(toHit), total: count(all), named: count(named), close: count(near), perHolding };
  }

  get(uuid: string): BaHit | undefined {
    const row = this.db.prepare(`${SELECT} WHERE f.uuid = ?`).get(uuid) as unknown as Row | undefined;
    return row && toHit(row);
  }

  close(): void {
    this.db.close();
  }
}
