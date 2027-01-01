import { BundesarchivStore, INVENIO, type BaHit, type BaPerson } from "../lib/bundesarchiv.ts";
import { queryWords, spellings } from "../lib/fts.ts";
import { tokenize } from "../lib/relevance.ts";
import { excerpt } from "../lib/text.ts";
import { SourceUnavailable } from "../lib/unavailable.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export { INVENIO };
const CONTEXT = 140;
const MANY = 6;

/** Each word of the query in the spellings `tokenize` makes of it. */
const wantedWords = (name: string) => queryWords(name).map((w) => [...new Set(spellings(w).flatMap(tokenize))]);
const fits = (words: string[], wanted: string[][]) => wanted.every((s) => s.some((w) => words.some((x) => x === w || (w.length >= 5 && x.startsWith(w)))));

/** The text around the searched words; a file's "Enthält" can list a hundred names. */
function around(text: string, wanted: string[][]): string {
  const parts = text.split(/\n|(?<=;) /);
  // In "Goldschmidt Frankfurt" or "Franz Oppenheimer" the longest word is usually the telling one.
  const byLength = [...wanted].sort((a, b) => b[0]!.length - a[0]!.length);
  const key = byLength.find((w) => fits(tokenize(text), [w]));
  const line = parts.find((p) => fits(tokenize(p), wanted)) ?? (key && parts.find((p) => fits(tokenize(p), [key])));
  if (!line) return excerpt(text);
  const at = [...line.matchAll(/[\p{L}\p{N}]+/gu)].find((m) => key && fits(tokenize(m[0]), [key]))?.index ?? 0;
  const from = Math.max(0, at - CONTEXT);
  const start = from ? line.indexOf(" ", from) + 1 : 0;
  return `${start ? "…" : ""}${excerpt(line.slice(start), 2 * CONTEXT + 40)}`;
}

const shown = (p: BaPerson) => [p.name, ...p.details].join(", ");

export function bundesarchivRecord(f: BaHit, name: string): ArchiveRecord {
  const wanted = wantedWords(name);
  const matching = f.persons.filter((p) => fits(tokenize(p.name), wanted));
  // "Regensburger, Fritz, Dr. und Regensburger, Ida, geb. Seeliger (Ehefrau)": here the title is the person.
  const titleIsPerson = !!f.title && /^\p{Lu}[\p{L}'’ -]+, \p{Lu}/u.test(f.title) && fits(tokenize(f.title), wanted);
  const inTitle = !!f.title && fits(tokenize(f.title), wanted);
  // "Goldschmidt Frankfurt": the place stands in the title, the name in the list of people.
  // Surnames only: a file with "Klemm, Ruth" says nothing about Ruth May.
  const partly = matching.length ? [] : f.persons.filter((p) => wanted.some((w) => fits(tokenize(p.name.split(",")[0]), [w])));
  const listed = matching.length ? matching : partly;
  const others = f.persons.length - listed.length;
  const facts: [string, string | undefined][] = [
    [matching.length === 1 ? "Zur Person" : "Genannt", listed.length ? listed.slice(0, MANY).map(shown).join(" | ") + (listed.length > MANY ? ` … (${listed.length} dieses Namens)` : "") : undefined],
    ["Weitere Personen in der Akte", others && listed.length ? String(others) : undefined],
    ["Gliederung", f.section.slice(-3).join(" > ") || undefined],
    ["Aktenzeichen", f.fileNumber],
  ];
  const born = (f.persons.length < 2 && titleIsPerson ? f.title! : matching.length === 1 ? shown(matching[0]!) : "").match(/geb\. ?(?:am )?(\d{1,2}\.\d{1,2}\.\d{4})/)?.[1];
  return {
    source: "bundesarchiv",
    sourceId: f.id,
    title: f.title ?? (f.persons.length ? f.persons.slice(0, 2).map((p) => p.name).join("; ") + (f.persons.length > 2 ? " u. a." : "") : f.section.at(-1) ?? f.signature),
    personName: matching[0]?.name ?? (titleIsPerson ? f.title : undefined),
    role: "unknown",
    birth: born ? { date: born } : undefined,
    date: f.date,
    documentType: "Akte",
    holdingInstitution: `Bundesarchiv, ${f.holding} ${f.holdingTitle}`,
    reference: f.signature,
    landingUrl: `${INVENIO}/${f.id}/`,
    preview: f.text && !listed.length ? around(f.text, wanted) : undefined,
    facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    ...(matching.length || inTitle ? {} : { matchedIn: "details" as const }),
  };
}

function open(ctx: Ctx): BundesarchivStore {
  if (!ctx.env.dataDir) throw new SourceUnavailable("not-configured", "no data folder for the Bundesarchiv's finding aids");
  if (!BundesarchivStore.exists(ctx.env.dataDir)) throw new SourceUnavailable("empty", "the Bundesarchiv's finding aids are not loaded: run `search.mjs bundesarchiv-aktualisieren` (800 MB, about a minute)");
  return new BundesarchivStore(ctx.env.dataDir);
}

/** The whole entry, from the local copy: invenio shows it only after signing in. */
export function bundesarchivText(uuid: string, ctx: Ctx): { title?: string; text: string } {
  const store = open(ctx);
  try {
    const f = store.get(uuid);
    if (!f) throw new Error("Bundesarchiv: dieser Eintrag ist nicht in der lokalen Kopie (anderer Bestand?); in invenio nach Anmeldung nachsehen.");
    const lines = [
      `Signatur: ${f.signature}`,
      `Bestand: ${f.holding} ${f.holdingTitle}`,
      f.section.length ? `Gliederung: ${f.section.join(" > ")}` : "",
      f.date ? `Laufzeit: ${f.date}` : "",
      f.fileNumber ? `Aktenzeichen: ${f.fileNumber}` : "",
      f.formerSignature ? `Altsignatur: ${f.formerSignature}` : "",
      f.text ?? "",
      f.persons.length ? `Personen (${f.persons.length}):` : "",
      ...f.persons.map((p) => `- ${shown(p)}`),
      f.asOf ? `Stand des Findbuchs: ${f.asOf}` : "",
    ];
    return { title: f.title ?? f.persons[0]?.name, text: lines.filter(Boolean).join("\n") };
  } finally {
    store.close();
  }
}

export const bundesarchivAdapter: ArchiveAdapter = {
  id: "bundesarchiv",
  label: "Bundesarchiv, Findbücher zur NS-Zeit",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const store = open(ctx);
    try {
      const offset = Number(q.cursor) || 0;
      const { hits, total, named, perHolding } = store.search(term, q.limit, offset);
      const next = offset + hits.length;
      const top = perHolding.slice(0, 5).map((h) => `${h.holding} ${excerpt(h.title.split(":")[0]!, 50)}: ${h.n}`).join(", ");
      return {
        records: hits.map((f) => bundesarchivRecord(f, term)),
        total,
        cursor: hits.length && next < total ? String(next) : undefined,
        note: total ? `davon ${named} mit dem Namen als Person oder im Titel; nach Bestand: ${top}${perHolding.length > 5 ? ` und ${perHolding.length - 5} weitere` : ""}` : undefined,
        basis: store.info().fetchedAt,
      };
    } finally {
      store.close();
    }
  },
};
