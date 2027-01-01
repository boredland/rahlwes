/** Name search in local copies of French collections: names stand in running text, towns have French names. */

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

export const frenchTown = (town: string): string | undefined => FRENCH_TOWNS[town.toLowerCase()];

/** Where a name may stand, best place first. */
export interface Place {
  label: string;
  columns: string[];
}
const ELSEWHERE = "weitere Angaben";

/** An entry as flat text, one string per field; "|" keeps the items of a list apart. */
export type Notice = Record<string, string>;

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
const wordsOf = (text: string): Word[] => [...text.matchAll(/[\p{L}\p{N}]+|\|/gu)].map((m) => ({ text: fold(m[0]), at: m.index, end: m.index + m[0].length }));

/** 2 for the whole word, 1 for its beginning (longer words only), else 0. */
const match = (word: string, forms: string[]) => (forms.includes(word) ? 2 : forms.some((f) => f.length >= 5 && word.startsWith(f)) ? 1 : 0);

const GAP = 2;
const AROUND = 170;

/** The best run of neighbouring words holding every wanted one, in any order. */
function together(words: Word[], wanted: string[][]): { whole: boolean; from: number; to: number } | undefined {
  let best: { whole: boolean; from: number; to: number } | undefined;
  for (const [i, first] of words.entries()) {
    if (!wanted.some((forms) => match(first.text, forms))) continue;
    let window = words.slice(i, i + wanted.length + GAP);
    const bar = window.findIndex((w) => w.text === "|");
    if (bar > 0) window = window.slice(0, bar);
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
  return `${start ? "…" : ""}${text.slice(Math.min(start, from), Math.max(end, to)).replace(/\s*#\s*/g, " ").replace(/\s*\|\s*/g, "; ").replace(/\s+/g, " ").trim()}${end < text.length ? "…" : ""}`;
}

/** Every entry holding all words, by the place where they stand together, down to words merely scattered over the entry. */
export function searchFrench(entries: Notice[], query: string, places: Place[]): Hit[] {
  const placed = new Set(places.flatMap((p) => p.columns));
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
    const others = { label: ELSEWHERE, columns: Object.keys(notice).filter((c) => !placed.has(c)) };
    for (const [i, { label, columns }] of [...places, others].entries()) {
      for (const column of columns) {
        const text = notice[column];
        const run = text && together(wordsOf(text), wanted);
        if (!run) continue;
        const rank = i + (run.whole ? 0 : places.length + 1);
        if (!best || rank < best.rank) best = { rank, hit: { notice, place: label, passage: passage(text, run.from, run.to) } };
      }
    }
    return [best ?? { hit: { notice }, rank: 2 * (places.length + 1) }];
  });
  return ranked.sort((a, b) => a.rank - b.rank).map((r) => r.hit);
}
