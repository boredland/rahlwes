import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fetchText } from "./http.ts";

/**
 * The French ministry's list of works recovered in Germany and Austria after 1945 and never claimed (Musées Nationaux Récupération), held as a
 * local copy. The site's own search builds its results in the browser; the whole list is one CSV, replaced weekly (Licence Ouverte 2.0).
 * The names that matter stand in running French text, in the history and its footnotes, so the search reads those.
 */
export const MNR_CSV = "https://ministere-culture.s3.sbg.io.cloud.ovh.net/POP/mnr_musees_nationaux_recuperation.csv";
export const ROSE_VALLAND_FILE = "rose-valland.json";
export const MAX_AGE_DAYS = 30;
/** 2,210 on 2027-01-01. */
const MIN_ENTRIES = 2_000;

/** One notice, by the column names of the CSV; empty columns are left out. */
export type Notice = Record<string, string>;

export interface RoseVallandCopy {
  fetchedAt: string;
  entries: Notice[];
}

/** The same warning, credit line or file list in every row, never a thing to search. */
const DROPPED: Record<string, true> = { avertissement: true, credits_photographiques: true, adresses_images: true, producteur_donnee: true };

/** Columns the adapter cannot do without. */
const REQUIRED = ["reference_notice", "titre", "historique", "notes", "categorie_mnr", "restitution"];

/** Semicolons between the cells, quoted cells may hold semicolons, line breaks and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  for (let i = text.startsWith("\uFEFF") ? 1 : 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[i++];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ";") endCell();
    else if (c === "\n") {
      endCell();
      rows.push(row);
      row = [];
    } else if (c !== "\r") cell += c;
  }
  if (quoted) throw new Error("MNR-Liste: mitten in einem Eintrag abgebrochen");
  if (cell || row.length) {
    endCell();
    rows.push(row);
  }
  return rows;
}

export function parseNotices(csv: string): Notice[] {
  const [head = [], ...rows] = parseCsv(csv);
  const missing = REQUIRED.filter((c) => !head.includes(c));
  if (missing.length) throw new Error(`MNR-Liste: Spalten fehlen (${missing.join(", ")}), Aufbau geändert?`);
  return rows.flatMap((row) => {
    const notice = Object.fromEntries(head.flatMap((column, i) => (DROPPED[column] || !row[i]?.trim() ? [] : [[column, row[i].trim()]])));
    return notice.reference_notice ? [notice] : [];
  });
}

/** Loads the list again. A cut-short answer never replaces an older copy. */
export async function refreshRoseValland(dataDir: string, signal: AbortSignal = AbortSignal.timeout(120_000), minEntries = MIN_ENTRIES): Promise<RoseVallandCopy> {
  const entries = parseNotices(await fetchText(MNR_CSV, signal));
  if (entries.length < minEntries) throw new Error(`MNR-Liste: nur ${entries.length} Einträge statt über ${minEntries}`);
  const copy = { fetchedAt: new Date().toISOString(), entries };
  mkdirSync(dataDir, { recursive: true });
  const target = join(dataDir, ROSE_VALLAND_FILE);
  writeFileSync(`${target}.tmp`, JSON.stringify(copy));
  renameSync(`${target}.tmp`, target);
  return copy;
}

export function loadRoseValland(dataDir: string): RoseVallandCopy | undefined {
  const path = join(dataDir, ROSE_VALLAND_FILE);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as RoseVallandCopy) : undefined;
}

/** One form for "Müller", "Mueller" and "Muller", and for the French "œuvre". */
export const fold = (word: string): string =>
  word
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ae/g, "a")
    .replace(/oe/g, "o")
    .replace(/(?<!q)ue/g, "u");

/** Towns the French text calls by another name. */
const FRENCH_TOWNS: Record<string, string> = {
  augsburg: "Augsbourg",
  basel: "Bâle",
  braunschweig: "Brunswick",
  bruessel: "Bruxelles",
  brüssel: "Bruxelles",
  dresden: "Dresde",
  frankfurt: "Francfort",
  freiburg: "Fribourg",
  genf: "Genève",
  hamburg: "Hambourg",
  hannover: "Hanovre",
  köln: "Cologne",
  koeln: "Cologne",
  mainz: "Mayence",
  muenchen: "Munich",
  münchen: "Munich",
  nürnberg: "Nuremberg",
  nuernberg: "Nuremberg",
  prag: "Prague",
  regensburg: "Ratisbonne",
  salzburg: "Salzbourg",
  strassburg: "Strasbourg",
  straßburg: "Strasbourg",
  trier: "Trèves",
  warschau: "Varsovie",
  wien: "Vienne",
  zürich: "Zurich",
};

/** Where a name was found, in the order it counts. */
const PLACES: { label: string; columns: string[] }[] = [
  { label: "Titel, Künstler", columns: ["titre", "auteur_executant_collecteur"] },
  { label: "Provenienz", columns: ["historique", "historique_partie2", "historique_partie3", "resume", "provenance"] },
  { label: "Stempel, Etiketten, Aufschriften", columns: ["marques", "inscriptions"] },
  { label: "Fußnoten", columns: ["notes"] },
  { label: "Literatur, Ausstellungen", columns: ["bibliographie", "exposition"] },
];
const PLACED = new Set(PLACES.flatMap((p) => p.columns));
const ELSEWHERE = "weitere Angaben";

export interface Hit {
  notice: Notice;
  /** Label of the place where the words stand together; absent when they are scattered over the entry. */
  place?: string;
  /** The text around them. */
  passage?: string;
}

interface Word {
  text: string;
  at: number;
  end: number;
}
const wordsOf = (text: string): Word[] => [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ text: fold(m[0]), at: m.index, end: m.index + m[0].length }));

/** 2 for the whole word, 1 for its beginning (longer words only), else 0. */
const match = (word: string, forms: string[]) => (forms.includes(word) ? 2 : forms.some((f) => f.length >= 5 && word.startsWith(f)) ? 1 : 0);

const GAP = 2;
const AROUND = 170;

/** The best run of neighbouring words holding every wanted one, in any order. */
function together(words: Word[], wanted: string[][]): { whole: boolean; from: number; to: number } | undefined {
  let best: { whole: boolean; from: number; to: number } | undefined;
  for (const [i, first] of words.entries()) {
    if (!wanted.some((forms) => match(first.text, forms))) continue;
    const window = words.slice(i, i + wanted.length + GAP);
    const used = new Set<number>();
    let whole = true;
    for (const forms of wanted) {
      let found = -1;
      for (const [n, w] of window.entries()) {
        if (used.has(n)) continue;
        const score = match(w.text, forms);
        if (score === 2 || (score === 1 && found < 0)) found = n;
        if (score === 2) break;
      }
      if (found < 0) break;
      used.add(found);
      whole &&= match(window[found]!.text, forms) === 2;
    }
    if (used.size < wanted.length) continue;
    if (!best || (whole && !best.whole)) best = { whole, from: first.at, to: window[Math.max(...used)]!.end };
    if (best.whole) break;
  }
  return best;
}

function passage(text: string, from: number, to: number): string {
  const start = from <= AROUND ? 0 : text.indexOf(" ", from - AROUND) + 1;
  const end = to + AROUND >= text.length ? text.length : text.lastIndexOf(" ", to + AROUND);
  return `${start ? "…" : ""}${text.slice(Math.min(start, from), Math.max(end, to)).replace(/\s*#\s*/g, " ").replace(/\s+/g, " ").trim()}${end < text.length ? "…" : ""}`;
}

/** Every entry holding all words: a name in the title first, then in the history, down to words merely scattered over the entry. */
export function searchNotices(entries: Notice[], query: string): Hit[] {
  const wanted = (query.match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => {
    const town = FRENCH_TOWNS[w.toLowerCase()];
    return [fold(w), ...(town ? [fold(town)] : [])];
  });
  if (!wanted.length) return [];
  const ranked = entries.flatMap((notice): { hit: Hit; rank: number }[] => {
    const text = Object.values(notice).join("\n");
    // Splitting all entries into words takes a second; most of them lack the name altogether.
    const folded = fold(text);
    if (!wanted.every((forms) => forms.some((f) => folded.includes(f)))) return [];
    const all = wordsOf(text);
    if (!wanted.every((forms) => all.some((w) => match(w.text, forms)))) return [];
    let best: { hit: Hit; rank: number } | undefined;
    const others = { label: ELSEWHERE, columns: Object.keys(notice).filter((c) => !PLACED.has(c)) };
    for (const [i, { label, columns }] of [...PLACES, others].entries()) {
      for (const column of columns) {
        const text = notice[column];
        const run = text && together(wordsOf(text), wanted);
        if (!run) continue;
        const rank = i + (run.whole ? 0 : PLACES.length + 1);
        if (!best || rank < best.rank) best = { rank, hit: { notice, place: label, passage: passage(text, run.from, run.to) } };
      }
    }
    return [best ?? { hit: { notice }, rank: 2 * (PLACES.length + 1) }];
  });
  return ranked.sort((a, b) => a.rank - b.rank).map((r) => r.hit);
}
