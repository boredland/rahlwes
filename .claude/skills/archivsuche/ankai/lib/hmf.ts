import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HmfDetails } from "./hmf-details.ts";

/**
 * The Historisches Museum Frankfurt took its online collection down; what it publishes now is a
 * PDF listing every object that was online (14,708 on 2026-12-19): one line per object, its short
 * title and a Wayback Machine link to the old object page (`…/node/<id>`). Old object URLs on the
 * museum's site redirect to the Wayback Machine too, and sammlung.historisches-museum-frankfurt.de
 * does not resolve, so the Wayback link is the only link target there is.
 *
 * The PDF is downloaded once into the data folder and turned into a JSON index; `hmf-aktualisieren`
 * fetches it again. Text comes from `unpdf`, already a dependency of the site. What the archived
 * object pages add (`hmf-load.ts`, `hmf-details.ts`) is kept in files of its own, so fetching the
 * list again never touches it.
 */
export const HMF_PDF =
  "https://historisches-museum-frankfurt.de/files/PDF/Publizierte-Objekte-Online-Sammlung-Historisches-Museum-Frankfurt.pdf";
export const HMF_INDEX_FILE = "hmf-objekte.json";

export interface HmfObject {
  id: string;
  title: string;
  url: string;
}

export interface HmfIndex {
  fetchedAt: string;
  source: string;
  objects: HmfObject[];
}

/** One object per line: "<title> https://web.archive.org/web/https://…/node/<id>". */
export function parseHmfText(text: string): HmfObject[] {
  const objects: HmfObject[] = [];
  const seen = new Set<string>();
  const line = /^(.*?)\s*(https?:\/\/\S*?\/node\/(\d+))\s*$/;
  for (const raw of text.split(/\r?\n/)) {
    const m = line.exec(raw.trim());
    if (!m) continue;
    const title = m[1]!.replace(/\s+/g, " ").trim();
    if (!title || seen.has(m[3]!)) continue;
    seen.add(m[3]!);
    objects.push({ id: m[3]!, title, url: m[2]! });
  }
  return objects;
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes);
  const { text } = await extractText(pdf, { mergePages: false });
  return (text as string[]).join("\n");
}

/** Downloads the PDF and writes the index. Returns it; throws when the PDF yields no objects. */
export async function refreshHmfIndex(dataDir: string, signal?: AbortSignal): Promise<HmfIndex> {
  const res = await fetch(HMF_PDF, { signal, headers: { "user-agent": "rahlwes-archivsuche/1.0" } });
  if (!res.ok) throw new Error(`HMF PDF -> HTTP ${res.status}`);
  const objects = parseHmfText(await pdfText(new Uint8Array(await res.arrayBuffer())));
  if (objects.length < 100) throw new Error(`HMF PDF: only ${objects.length} objects read, the layout may have changed`);
  const index: HmfIndex = { fetchedAt: new Date().toISOString(), source: HMF_PDF, objects };
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, HMF_INDEX_FILE);
  writeFileSync(`${file}.tmp`, JSON.stringify(index));
  renameSync(`${file}.tmp`, file);
  return index;
}

let cached: { file: string; mtime: number; index: HmfIndex } | undefined;

/** The index from the data folder, downloaded first if there is none yet. */
export async function loadHmfIndex(dataDir: string, signal?: AbortSignal): Promise<HmfIndex> {
  const file = join(dataDir, HMF_INDEX_FILE);
  if (!existsSync(file)) return refreshHmfIndex(dataDir, signal);
  const mtime = statSync(file).mtimeMs;
  if (cached?.file === file && cached.mtime === mtime) return cached.index;
  const index = JSON.parse(readFileSync(file, "utf8")) as HmfIndex;
  cached = { file, mtime, index };
  return index;
}

/**
 * Folds German spelling variants onto one form, on both sides of the comparison: case,
 * ß/ss, umlaut and its ae/oe/ue spelling, th/t, ph/f, ck/k, dt/t, y/i, c/k, doubled letters,
 * and both apostrophes (Rothschild'sche / Rothschild’sche).
 */
export function foldGerman(text: string): string {
  return text
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/ä/g, "a")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ae/g, "a")
    .replace(/oe/g, "o")
    .replace(/ue/g, "u")
    .replace(/th/g, "t")
    .replace(/ph/g, "f")
    .replace(/ck/g, "k")
    .replace(/dt/g, "t")
    .replace(/y/g, "i")
    .replace(/c(?=[aoulr])/g, "k")
    .replace(/([a-z])\1+/g, "$1");
}

const tokens = (text: string) => foldGerman(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/** At most one insertion, deletion or substitution apart. */
function nearlyEqual(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/**
 * How well one query word matches one title word: exact, with an ending, inside a compound, one
 * typo. A short name matches a longer word only with a short ending (Franks, Rothschilds):
 * otherwise "Frank" found 432 objects, nearly all of them for "Frankfurt". A long name may
 * also open or close a compound (Rothschildhaus, Palais-Rothschild).
 */
function wordScore(q: string, w: string): number {
  if (w === q) return 100;
  if (w.startsWith(q) && (w.length - q.length <= 2 || q.length >= 7)) return 70;
  if (q.length >= 7 && w.includes(q)) return 50;
  if (q.length >= 6 && (nearlyEqual(q, w) || (w.length - q.length <= 2 && nearlyEqual(q, w.slice(0, q.length))))) return 30;
  return 0;
}

export interface HmfHit {
  object: HmfObject;
  /** False when only the details matched, at least for one of the words. */
  inTitle: boolean;
}

/** Search words of one object's details, prepared once per index. */
interface DetailWords {
  /** People, dating, place, inventory number, type, keywords, subject, material. */
  fields: string[];
  text: string[];
  inventory: string;
}

/** A text on more objects than this is about a series, not about any one of them. */
const SERIES_TEXT = 20;

const prepared = new WeakMap<Record<string, HmfDetails>, Map<string, DetailWords>>();

/**
 * The same paragraph about Reiffenstein's collection stands on some 1,900 pages. Searched, it
 * would answer "Klebealben" with all of them, so texts shared by many objects are left out.
 */
function detailWords(details: Record<string, HmfDetails>): Map<string, DetailWords> {
  const known = prepared.get(details);
  if (known) return known;
  const uses = new Map<string, number>();
  for (const d of Object.values(details))
    for (const t of [d.teaser, d.text]) if (t) uses.set(t, (uses.get(t) ?? 0) + 1);
  const words = new Map<string, DetailWords>();
  for (const [id, d] of Object.entries(details)) {
    const own = [
      ...[d.teaser, d.text].filter((t) => t && uses.get(t)! <= SERIES_TEXT),
      ...(d.manuscript ?? []).flatMap((m) => [m.heading, m.text]),
    ];
    const fields = [
      ...(d.people ?? []).flatMap((p) => [p.name, p.role]),
      ...[d.date, d.place, d.inventory, d.type, d.subject, d.material, d.collection],
      ...(d.keywords ?? []),
      ...(d.unclear ?? []),
    ];
    words.set(id, {
      fields: [...new Set(tokens(fields.filter(Boolean).join(" ")))],
      text: [...new Set(tokens(own.join(" ")))],
      inventory: compact(d.inventory ?? ""),
    });
  }
  prepared.set(details, words);
  return words;
}

const compact = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

const bestScore = (q: string, words: string[]) => {
  let best = 0;
  for (const w of words) best = Math.max(best, wordScore(q, w));
  return best;
};

/**
 * Objects that contain every query word, best first: all words in the short title, then with
 * the help of the details' fields, then only with the help of the description. An object without
 * details is found by its title, as before. An exact inventory number comes first of all.
 */
export function searchHmf(objects: HmfObject[], query: string, details: Record<string, HmfDetails> = {}): HmfHit[] {
  const want = tokens(query).filter((t) => t.length > 1);
  const number = compact(query.replace(/^\s*inv(?:entarnummer|\.|\b)[\s.:]*(?:nr\.?)?/i, ""));
  if (!want.length && !number) return [];
  const words = detailWords(details);
  const scored: { hit: HmfHit; tier: number; score: number; i: number }[] = [];
  objects.forEach((object, i) => {
    const extra = words.get(object.id);
    if (/\d/.test(number) && extra?.inventory === number) {
      scored.push({ hit: { object, inTitle: false }, tier: 0, score: 0, i });
      return;
    }
    if (!want.length) return;
    const title = tokens(object.title);
    let score = 0;
    let tier = 1;
    for (const q of want) {
      let best = bestScore(q, title);
      if (!best && extra && (best = bestScore(q, extra.fields))) tier = Math.max(tier, 2);
      if (!best && extra && (best = bestScore(q, extra.text))) tier = 3;
      if (!best) return;
      score += best;
    }
    scored.push({ hit: { object, inTitle: tier === 1 }, tier, score, i });
  });
  return scored.sort((a, b) => a.tier - b.tier || b.score - a.score || a.i - b.i).map((s) => s.hit);
}
