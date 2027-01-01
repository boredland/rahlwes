/** The ways one word may be written: as typed, with ae/oe/ue read as umlauts, the other way round, and each with ss or ß. */
export function spellings(word: string): string[] {
  const lower = word.toLowerCase();
  const vowels = [lower, lower.replace(/ae/g, "ä").replace(/oe/g, "ö").replace(/(?<!q)ue/g, "ü"), lower.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue")];
  return [...new Set(vowels.flatMap((v) => [v, v.replace(/ß/g, "ss"), v.replace(/ss/g, "ß")]))];
}

/** An FTS5 phrase. Longer words also match their beginnings; short ones only whole, or "May" would find every "Mayer". */
export const phrase = (spelling: string) => `"${spelling}"${spelling.length >= 5 ? "*" : ""}`;

export const queryWords = (terms: string): string[] => terms.match(/[\p{L}\p{N}]+/gu) ?? [];

/** All words must occur, anywhere in the entry. */
export function allWords(terms: string): string | undefined {
  const words = queryWords(terms);
  return words.length ? words.map((w) => `(${spellings(w).map(phrase).join(" OR ")})`).join(" AND ") : undefined;
}

/** The words next to each other in any order, as in one person's name. FTS5 takes no OR inside NEAR, so each spelling is a group. */
export function closeTogether(terms: string, distance = 2): string | undefined {
  const words = queryWords(terms);
  if (!words.length) return undefined;
  let groups: string[][] = [[]];
  for (const w of words) groups = groups.flatMap((g) => spellings(w).map((s) => [...g, phrase(s)]));
  return groups.map((g) => (g.length === 1 ? g[0]! : `NEAR(${g.join(" ")}, ${distance})`)).join(" OR ");
}

/** The name in its spellings for a search that reads "Müller" and "Muller" as one, but "Mueller" as another name. */
export function wordings(name: string): string[] {
  const seen = new Map<string, string>();
  const all = queryWords(name).reduce<string[]>((done, w) => done.flatMap((d) => spellings(w).map((s) => `${d} ${s}`.trim())), [""]);
  for (const w of all) {
    const key = w.replace(/ß/g, "ss").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (!seen.has(key)) seen.set(key, w);
  }
  return [...seen.values()].slice(0, 4);
}
