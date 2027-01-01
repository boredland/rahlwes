import { fold } from "./french-search.ts";

/** The word, or a longer one with a short ending ("Goldschmidts"). */
const says = (word: string, wanted: string) => word === wanted || (wanted.length >= 5 && word.startsWith(wanted) && word.length <= wanted.length + 2);

const GAP = 2;
const AROUND = 170;

/** The text around every place where the words (folded) stand together, in any order; a place shown already is not shown again. */
export function passagesOf(text: string, wanted: string[], max = 40): string[] {
  const flat = text.replace(/\s+/g, " ");
  const words = [...flat.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ text: fold(m[0]), at: m.index, end: m.index + m[0].length }));
  const found: string[] = [];
  let shownTo = -1;
  for (const [i, first] of words.entries()) {
    if (found.length >= max) break;
    if (!wanted.some((w) => says(first.text, w))) continue;
    const window = words.slice(i, i + wanted.length + GAP);
    if (!wanted.every((w) => window.some((t) => says(t.text, w)))) continue;
    const last = window.findLast((t) => wanted.some((w) => says(t.text, w)))!;
    if (last.end <= shownTo) continue;
    const start = first.at <= AROUND ? 0 : flat.indexOf(" ", first.at - AROUND) + 1;
    const end = last.end + AROUND >= flat.length ? flat.length : flat.lastIndexOf(" ", last.end + AROUND);
    shownTo = Math.max(end, last.end);
    found.push(`${start ? "…" : ""}${flat.slice(Math.min(start, first.at), shownTo).trim()}${shownTo < flat.length ? "…" : ""}`);
  }
  return found;
}
