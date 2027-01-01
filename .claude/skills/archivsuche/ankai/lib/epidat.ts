import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { get } from "node:https";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createGunzip } from "node:zlib";
import { USER_AGENT } from "./http.ts";
import { decodeEntities } from "./xml.ts";

/**
 * Epidat, the Steinheim-Institut's database of Jewish gravestone inscriptions, held as a local
 * copy. Its site stands behind Anubis, but the institute publishes all entries as EpiDoc TEI
 * (CC BY 4.0) in a public repository, so one download of 25 MB replaces every request to the site.
 *
 * A few times a year the repository changes; the copy is renewed when it is older than
 * `MAX_AGE_DAYS`, otherwise a saved search could never find anything new in it.
 */
const PROJECT = "https://gitlab.rlp.net/api/v4/projects/epidat%2Fdata/repository";
export const EPIDAT_ARCHIVE = `${PROJECT}/archive.tar.gz?path=xml/tei`;
export const EPIDAT_FILE = "epidat.sqlite";
export const MAX_AGE_DAYS = 30;
/** Fewer readable entries than this means a changed format or a cut download, not a small database. */
const MIN_GRAVES = 40_000;

export interface EpidatPerson {
  name: string;
  /** ISO date, year or the source's own wording. */
  death?: string;
}

export interface EpidatGrave {
  id: string;
  place: string;
  region?: string;
  persons: EpidatPerson[];
  /** Date of the stone, from which the death date comes when no person has one. */
  date?: string;
  hebrew?: string;
  translation?: string;
  /** Notes by kind, in the order of the entry: "Prosopographie", "Zeilenkommentar" … */
  comments: { kind: string; text: string }[];
  condition?: string;
  image?: string;
}

/** Spaces, bidi marks and epidat's own marks for quotations (`#.:` … `#.;`). */
function clean(xml: string): string {
  return decodeEntities(
    xml
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<head>[^<]*<\/head>/g, "")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/#\.:/g, "›")
    .replace(/#\.;/g, "‹")
    .replace(/#\.'/g, "'")
    .replace(/\s+/g, " ")
    .replace(/› /g, "›")
    .replace(/ (?=[‹,.;:)])/g, "")
    .trim();
}

/** An inscription as running text: the line breaks go, and a word broken over two lines is joined. */
function inscription(xml: string | undefined): string | undefined {
  if (!xml) return undefined;
  const lines = xml
    .replace(/<!--[\s\S]*?-->/g, "")
    .split(/<lb\b[^>]*>/)
    .map(clean)
    .filter(Boolean);
  return lines.join("\n").replace(/(\p{L})-\n(?=\p{Ll})/gu, "$1").replace(/\n/g, " / ") || undefined;
}

const attribute = (tag: string, name: string) => new RegExp(`\\b${name}=["']([^"']*)["']`).exec(tag)?.[1]?.trim() || undefined;
/** "--" stands for an unknown date, "1942--" for a year without a day. */
const dated = (value: string | undefined) => (value && /\d/.test(value) ? value.replace(/-+$/, "") : undefined);

/** One TEI file. Null for the entries the institute's own export failed on ("ERROR: XML not valid"). */
export function parseGrave(xml: string): EpidatGrave | null {
  const id = /<idno type="url">\?id=([^<\s]+)<\/idno>/.exec(xml)?.[1];
  const settlement = /<settlement\b[^>]*>([\s\S]*?)<geogName/.exec(xml)?.[1];
  if (!id || settlement === undefined) return null;
  const persons = [...xml.matchAll(/<person xml:id[^>]*>([\s\S]*?)<\/person>/g)].flatMap(([, body]) => {
    const name = clean(/<persName[^>]*>([\s\S]*?)<\/persName>/.exec(body!)?.[1] ?? "");
    const death = dated(attribute(/<death\b[^>]*>/.exec(body!)?.[0] ?? "", "when"));
    return name ? [{ name, ...(death ? { death } : {}) }] : [];
  });
  const block = (type: string) => new RegExp(`<div type=["']${type}["'][^>]*>([\\s\\S]*?)</ab>\\s*</div>\\s*</div>`).exec(xml)?.[1];
  const comments = [...xml.matchAll(/<div type=["'](?:commentary|bibliography)["'](?: subtype=["']([^"']*)["'])?[^>]*>([\s\S]*?)<\/div>/g)].flatMap(
    ([, kind, body]) => {
      const text = clean(body!);
      return text ? [{ kind: kind ?? "Literatur", text }] : [];
    },
  );
  const condition = /<condition>([\s\S]*?)<\/condition>/.exec(xml)?.[1];
  const graphic = /<graphic url=["']([^"']+\.jpe?g)["']/i.exec(xml)?.[1];
  return {
    id,
    place: clean(settlement),
    region: clean(/<region>([^<]*)<\/region>/.exec(xml)?.[1] ?? "") || undefined,
    persons,
    date: dated(clean(/<origDate>([\s\S]*?)<\/origDate>/.exec(xml)?.[1] ?? "")),
    hebrew: inscription(block("edition")),
    translation: inscription(block("translation")),
    comments,
    condition: condition ? clean(condition) || undefined : undefined,
    image: graphic ? encodeURI(decodeEntities(graphic)).replace(/#/g, "%23") : undefined,
  };
}

/** The regular files of a tar stream, one after the other; enough of the format for `git archive`. */
export async function* tarFiles(source: AsyncIterable<Uint8Array>): AsyncGenerator<{ name: string; body: Buffer }> {
  let held: Buffer = Buffer.alloc(0);
  let entry: { name: string; size: number; file: boolean } | undefined;
  for await (const chunk of source) {
    held = held.length ? Buffer.concat([held, chunk]) : Buffer.from(chunk);
    let at = 0;
    for (;;) {
      if (!entry) {
        if (held.length - at < 512) break;
        const field = (from: number, length: number) => held.toString("utf8", at + from, at + from + length).replace(/\0[\s\S]*$/, "");
        const name = field(0, 100);
        // Two empty blocks end the archive.
        if (name) entry = { name: [field(345, 155), name].filter(Boolean).join("/"), size: parseInt(field(124, 12).trim(), 8) || 0, file: /^0?$/.test(field(156, 1)) };
        at += 512;
        continue;
      }
      const padded = Math.ceil(entry.size / 512) * 512;
      if (held.length - at < padded) break;
      if (entry.file) yield { name: entry.name, body: held.subarray(at, at + entry.size) };
      at += padded;
      entry = undefined;
    }
    held = held.subarray(at);
  }
  if (entry) throw new Error("Epidat: das Archiv bricht mitten in einer Datei ab.");
}

const SCHEMA = `
CREATE TABLE graves (id INTEGER PRIMARY KEY, grave TEXT UNIQUE NOT NULL, data TEXT NOT NULL);
CREATE VIRTUAL TABLE words USING fts5(names, place, inscription, comments, content='', tokenize="unicode61 remove_diacritics 2");
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export interface EpidatCopy {
  graves: number;
  /** Entries the institute's export left broken: they exist on the site, not in the copy. */
  broken: number;
  fetchedAt: string;
}

/** Reads the archive into a new file that replaces the old one only when it is complete. */
export async function buildEpidat(dataDir: string, archive: AsyncIterable<Uint8Array>, minGraves = MIN_GRAVES): Promise<EpidatCopy> {
  mkdirSync(dataDir, { recursive: true });
  const target = join(dataDir, EPIDAT_FILE);
  const draft = `${target}.${process.pid}.tmp`;
  rmSync(draft, { force: true });
  const db = new DatabaseSync(draft);
  try {
    db.exec(`PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; ${SCHEMA} BEGIN`);
    const grave = db.prepare("INSERT INTO graves (id, grave, data) VALUES (?,?,?)");
    const words = db.prepare("INSERT INTO words (rowid, names, place, inscription, comments) VALUES (?,?,?,?,?)");
    let graves = 0;
    let broken = 0;
    for await (const { name, body } of tarFiles(archive)) {
      if (!name.endsWith(".xml")) continue;
      const g = parseGrave(body.toString("utf8"));
      if (!g) {
        broken++;
        continue;
      }
      graves++;
      grave.run(graves, g.id, JSON.stringify(g));
      words.run(graves, g.persons.map((p) => p.name).join("; "), g.place, [g.translation, g.hebrew].filter(Boolean).join(" "), g.comments.map((c) => c.text).join(" "));
    }
    if (graves < minGraves) throw new Error(`Epidat: nur ${graves} lesbare Einträge im Archiv (Aufbau geändert?); die alte Kopie bleibt.`);
    const copy = { graves, broken, fetchedAt: new Date().toISOString() };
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

/**
 * Not `fetch`: Node's sends `Sec-Fetch-Mode: cors`, which GitLab takes for an archive embedded in
 * somebody else's web page and answers with 406.
 */
function download(url: string, signal?: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const request = get(url, { signal, headers: { "user-agent": USER_AGENT } }, (res) => {
      if (res.statusCode === 200) return resolve(res);
      res.resume();
      reject(new Error(`Epidat: das Datenarchiv antwortet mit HTTP ${res.statusCode}`));
    });
    request.on("error", reject);
  });
}

export async function refreshEpidat(dataDir: string, signal?: AbortSignal): Promise<EpidatCopy> {
  const packed = await download(EPIDAT_ARCHIVE, signal);
  const unpacked = createGunzip();
  // `pipe` does not pass on errors; without this a broken download would end in silence.
  packed.on("error", (error) => unpacked.destroy(error));
  return buildEpidat(dataDir, packed.pipe(unpacked));
}

/**
 * All words must occur, anywhere in the entry. Longer words also match their beginnings
 * ("Oppenheimer" finds "Oppenheimers"); short ones only whole, or "May" would find every "Mayer".
 * Spellings with ae/oe/ue are also asked as umlauts, and the other way round.
 */
export function epidatQuery(terms: string): string | undefined {
  const words = terms.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!words.length) return undefined;
  return words
    .map((w) => {
      const lower = w.toLowerCase();
      const spellings = new Set([
        lower,
        lower.replace(/ae/g, "ä").replace(/oe/g, "ö").replace(/(?<!q)ue/g, "ü"),
        lower.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss"),
      ]);
      return `(${[...spellings].map((s) => `"${s}"${s.length >= 5 ? "*" : ""}`).join(" OR ")})`;
    })
    .join(" AND ");
}

export class EpidatStore {
  private readonly db: DatabaseSync;

  constructor(dataDir: string) {
    this.db = new DatabaseSync(join(dataDir, EPIDAT_FILE), { readOnly: true });
  }

  static exists(dataDir: string): boolean {
    return existsSync(join(dataDir, EPIDAT_FILE));
  }

  info(): EpidatCopy {
    const meta = Object.fromEntries((this.db.prepare("SELECT key, value FROM meta").all() as { key: string; value: string }[]).map((r) => [r.key, r.value]));
    return { graves: Number(meta.graves), broken: Number(meta.broken), fetchedAt: meta.fetchedAt! };
  }

  /** People of that name first, then stones and notes that mention it. */
  search(terms: string, limit: number, offset: number): { graves: EpidatGrave[]; total: number; byName: number } {
    const query = epidatQuery(terms);
    if (!query) return { graves: [], total: 0, byName: 0 };
    const inNames = `names : (${query})`;
    const count = (match: string) => (this.db.prepare("SELECT COUNT(*) AS n FROM words WHERE words MATCH ?").get(match) as { n: number }).n;
    const rows = this.db
      .prepare(
        `SELECT g.data FROM words JOIN graves g ON g.id = words.rowid WHERE words MATCH ?
         ORDER BY words.rowid NOT IN (SELECT rowid FROM words WHERE words MATCH ?), bm25(words, 10, 3, 1, 1), words.rowid LIMIT ? OFFSET ?`,
      )
      .all(query, inNames, limit, offset) as { data: string }[];
    return { graves: rows.map((r) => JSON.parse(r.data) as EpidatGrave), total: count(query), byName: count(inNames) };
  }

  get(id: string): EpidatGrave | undefined {
    const row = this.db.prepare("SELECT data FROM graves WHERE grave = ?").get(id) as { data: string } | undefined;
    return row && (JSON.parse(row.data) as EpidatGrave);
  }

  close(): void {
    this.db.close();
  }
}
