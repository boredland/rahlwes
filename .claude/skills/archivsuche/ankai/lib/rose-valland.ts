import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { searchFrench, type Hit, type Notice, type Place } from "./french-search.ts";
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

export interface RoseVallandCopy {
  fetchedAt: string;
  /** By the column names of the CSV; empty columns are left out. */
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

/** Where a name was found, in the order it counts. */
const PLACES: Place[] = [
  { label: "Titel, Künstler", columns: ["titre", "auteur_executant_collecteur"] },
  { label: "Provenienz", columns: ["historique", "historique_partie2", "historique_partie3", "resume", "provenance"] },
  { label: "Stempel, Etiketten, Aufschriften", columns: ["marques", "inscriptions"] },
  { label: "Fußnoten", columns: ["notes"] },
  { label: "Literatur, Ausstellungen", columns: ["bibliographie", "exposition"] },
];

export const searchNotices = (entries: Notice[], query: string): Hit[] => searchFrench(entries, query, PLACES);
