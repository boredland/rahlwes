import { queryWords, spellings } from "../lib/fts.ts";
import { tokenize } from "../lib/relevance.ts";
import { GENEVA_PDF, MAX_AGE_DAYS, readable, refreshSchweiz, SchweizStore, type SwissEntry, type SwissPerson } from "../lib/schweiz.ts";
import { SourceUnavailable } from "../lib/unavailable.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const MANY = 10;

/** The Geneva list writes countries in German capitals without umlauts. */
const COUNTRIES: Record<string, string> = {
  Oesterreich: "Österreich",
  Osterreich: "Österreich",
  Rumanien: "Rumänien",
  Turkei: "Türkei",
  Palastina: "Palästina",
  Danemark: "Dänemark",
  Agypten: "Ägypten",
  Aegypten: "Ägypten",
  Grossbritannien: "Großbritannien",
};
const countries = (text: string) => readable(text).replace(/\p{L}+/gu, (w) => COUNTRIES[w] ?? w);

/** Loads the copy when it is missing or old; an old copy is better than none. */
async function openCopy(ctx: Ctx): Promise<{ store: SchweizStore; note?: string }> {
  const dir = ctx.env.dataDir;
  if (!dir) throw new SourceUnavailable("not-configured", "no data folder for the Swiss lists");
  let age = Infinity;
  if (SchweizStore.exists(dir)) {
    const store = new SchweizStore(dir);
    age = (Date.now() - Date.parse(store.info().fetchedAt)) / 86_400_000;
    store.close();
  }
  let note: string | undefined;
  if (!(age <= MAX_AGE_DAYS)) {
    try {
      await refreshSchweiz(dir, ctx.signal);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      if (!SchweizStore.exists(dir)) throw new SourceUnavailable("unreachable", `Swiss lists not loaded (${why})`);
      note = `Kopie ist ${Math.floor(age)} Tage alt, Erneuern gescheitert: ${why}`;
    }
  }
  return { store: new SchweizStore(dir), note };
}

const shown = (p: SwissPerson) => (p.birth ? `${p.name} (* ${p.birth})` : p.name);

export function swissRecord(e: SwissEntry, name: string): ArchiveRecord {
  const wanted = queryWords(name).map((w) => spellings(w).flatMap(tokenize));
  const matches = (p: SwissPerson) => {
    const words = tokenize([p.name, ...(p.variants ?? [])].join(" "));
    return wanted.every((forms) => forms.some((f) => words.some((x) => x === f || (f.length >= 5 && x.startsWith(f)))));
  };
  const person = e.people.find(matches) ?? e.people[0];
  const others = e.people.filter((p) => p !== person);
  const facts: [string, string | undefined][] = [
    ["Mit im Dossier", others.length ? others.slice(0, MANY).map(shown).join("; ") + (others.length > MANY ? ` … (${others.length})` : "") : undefined],
    ["Auch geschrieben", person?.variants?.join(", ")],
    ["Staatsangehörigkeit", e.nationality && countries(e.nationality)],
    ["Reihe", e.series],
    ["Dossiernummer", e.fileNumber],
    ["Zugang", e.access],
    ["Seite im PDF", e.page === undefined ? undefined : String(e.page)],
  ];
  return {
    source: "schweiz",
    sourceId: e.key,
    title: person?.name ?? e.title,
    personName: person?.name,
    role: "unknown",
    birth: person?.birth ? { date: person.birth } : undefined,
    date: e.period,
    documentType: e.source === "bar" ? "Personendossier der Polizeiabteilung" : "An der Genfer Grenze registriert, 1939-1945",
    holdingInstitution: e.source === "bar" ? "Schweizerisches Bundesarchiv, Bern" : "Staatsarchiv Genf",
    reference: e.reference,
    landingUrl: e.source === "bar" ? `https://www.recherche.bar.admin.ch/recherche/#/de/archiv/einheit/${e.key}` : `${GENEVA_PDF}#page=${e.page}`,
    facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
  };
}

/** Refugees in Switzerland, searched in the local copy (`lib/schweiz.ts`). Allowed by the owner on 2027-01-01. */
export const schweizAdapter: ArchiveAdapter = {
  id: "schweiz",
  label: "Schweiz, Flüchtlinge (Bundesarchiv und Genfer Grenze)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const name = (q.name ?? "").trim();
    if (!queryWords(name).length) return { records: [] };
    const { store, note } = await openCopy(ctx);
    try {
      const offset = Number(q.cursor) || 0;
      const { entries, bar, geneva } = store.search(name, q.limit, offset);
      const total = bar + geneva;
      const next = offset + entries.length;
      return {
        records: entries.map((e) => swissRecord(e, name)),
        total,
        cursor: entries.length && next < total ? String(next) : undefined,
        note: [total ? `Bundesarchiv ${bar}, Genf ${geneva}` : "", note].filter(Boolean).join("; ") || undefined,
        basis: store.info().fetchedAt,
      };
    } finally {
      store.close();
    }
  },
};
