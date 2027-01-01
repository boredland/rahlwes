import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tokenize } from "./relevance.ts";
import { decodeEntities } from "./xml.ts";

/**
 * The finding aid of the Saarland's denazification files (StKpolS / B17-003), published by the
 * Landesarchiv as one XML file on 2026-05-22. Its server answers a script with a browser check, so
 * the file is saved from a browser once and imported. It is kept in the data folder only: it names
 * thousands of people, and nothing says it may be passed on, so it belongs neither in git nor on
 * the site.
 */
export const SAARLAND_FILE = "saarland-stkpols.json";

export interface SaarlandFile {
  signature: string;
  /** The heading: name, occupation, place, birth. */
  title: string;
  /** What the archivist noted below it: membership, offices, accusations. */
  notes?: string;
  persons: string[];
  births: string[];
  deaths: string[];
  places?: string;
  period?: string;
  section?: string;
  references: string[];
  subjects?: string;
  contains?: string;
  remarks?: string;
}

/** `\[W9]\` is a line break of the archive's software (FAUST). */
const lines = (text: string) =>
  decodeEntities(text)
    .split(/\\\[W9\]\\/)
    .map((l) => l.replace(/\s+/g, " ").replace(/^\s*[-–]\s*/, "").replace(/[\s;]+$/, "").trim())
    .filter(Boolean);

export function parseFindbuch(xml: string): SaarlandFile[] {
  return [...xml.matchAll(/<Objekt>([\s\S]*?)<\/Objekt>/g)].flatMap(([, entry]) => {
    const all = (tag: string) => [...entry!.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, "g"))].map((m) => m[1]!);
    const text = (tag: string) => all(tag).flatMap(lines).join("; ") || undefined;
    const signature = text("Signatur_x058x_");
    const [title, ...notes] = lines(all("Titel")[0] ?? "");
    if (!signature || !title) return [];
    return [
      {
        signature,
        title: title.replace(/:$/, ""),
        notes: notes.join("; ") || undefined,
        persons: (text("Personen") ?? "").split(/\s*;\s*/).filter(Boolean),
        births: all("Letztes_x032x_Geburtsdatum"),
        deaths: all("Letztes_x032x_Todesdatum"),
        places: text("Orte"),
        period: text("Laufzeit_x032x_im_x032x_Findbuch") ?? text("Laufzeit"),
        section: text("Abteilung") ?? text("Klassifikation_x047x_Epuration"),
        references: all("Aktenzeichen").map((a) => decodeEntities(a).trim()),
        subjects: text("Sachbegriffe"),
        contains: [text("Enth_x132x_lt"), text("Darin") && `darin: ${text("Darin")}`].filter(Boolean).join("; ") || undefined,
        remarks: text("Bemerkungen"),
      },
    ];
  });
}

/** Writes the index. Refuses anything that is not the finding aid, so a saved error page never replaces it. */
export function importSaarland(dataDir: string, xml: string): number {
  const files = parseFindbuch(xml);
  if (!/^\uFEFF?\s*<\?xml/.test(xml) || !files.length) {
    throw new Error("Das ist nicht das Findbuch (kein XML mit <Objekt>-Einträgen). Hat der Browser statt der Datei eine Prüfseite gespeichert?");
  }
  mkdirSync(dataDir, { recursive: true });
  const target = join(dataDir, SAARLAND_FILE);
  writeFileSync(`${target}.tmp`, JSON.stringify(files));
  renameSync(`${target}.tmp`, target);
  return files.length;
}

export function loadSaarland(dataDir: string): SaarlandFile[] {
  const path = join(dataDir, SAARLAND_FILE);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as SaarlandFile[]) : [];
}

/** Longer words match their beginnings too ("Oppenheimer" in "Oppenheimers"), short ones only whole. */
const has = (words: string[], spellings: string[]) => spellings.some((s) => words.some((w) => w === s || (s.length >= 5 && w.startsWith(s))));

export interface SaarlandHit {
  file: SaarlandFile;
  /** All words stand in the name of one person; otherwise somewhere in the entry. */
  named: boolean;
}

/** All words must occur. "ue" is also read as "ü" (folded to "u", like the entries). */
export function searchSaarland(files: SaarlandFile[], query: string): SaarlandHit[] {
  const wanted = tokenize(query).map((w) => [...new Set([w, w.replace(/ae/g, "a").replace(/oe/g, "o").replace(/(?<!q)ue/g, "u")])]);
  if (!wanted.length) return [];
  const hits = files.flatMap((file): SaarlandHit[] => {
    if (file.persons.some((p) => wanted.every((s) => has(tokenize(p), s)))) return [{ file, named: true }];
    const words = tokenize([file.signature, file.title, file.notes, file.persons.join(" "), file.places, file.references.join(" "), file.subjects, file.contains, file.remarks].join(" "));
    return wanted.every((s) => has(words, s)) ? [{ file, named: false }] : [];
  });
  return hits.sort((a, b) => Number(b.named) - Number(a.named));
}
