import { EpidatStore, type EpidatGrave, MAX_AGE_DAYS, refreshEpidat } from "../lib/epidat.ts";
import { excerpt } from "../lib/text.ts";
import { SourceUnavailable } from "../lib/unavailable.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const EPIDAT_SITE = "https://www.steinheim-institut.de";
export const epidatUrl = (id: string) => `${EPIDAT_SITE}/cgi-bin/epidat?id=${encodeURIComponent(id)}`;

/** The note on families and houses says more about a person than the formulas of the inscription. */
const notes = (g: EpidatGrave, kind: string) => g.comments.filter((c) => c.kind === kind).map((c) => c.text).join(" ") || undefined;

/** Opens the copy, loading it the first time and when it has grown old. */
async function openCopy(ctx: Ctx): Promise<{ store: EpidatStore; note?: string }> {
  const dir = ctx.env.dataDir;
  if (!dir) throw new SourceUnavailable("not-configured", "no data folder for the Epidat copy");
  let note: string | undefined;
  let age = Infinity;
  if (EpidatStore.exists(dir)) {
    const store = new EpidatStore(dir);
    age = (Date.now() - Date.parse(store.info().fetchedAt)) / 86_400_000;
    store.close();
  }
  if (!(age <= MAX_AGE_DAYS)) {
    try {
      await refreshEpidat(dir, ctx.signal);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      if (!EpidatStore.exists(dir)) throw new SourceUnavailable("unreachable", `Epidat copy not loaded (${why})`);
      note = `Kopie ist ${Math.floor(age)} Tage alt, Erneuern gescheitert: ${why}`;
    }
  }
  return { store: new EpidatStore(dir), note };
}

function toRecord(g: EpidatGrave, named: boolean): ArchiveRecord {
  const facts: { label: string; value: string }[] = [];
  const family = notes(g, "Prosopographie");
  if (g.persons.length > 1) facts.push({ label: "Bestattet", value: g.persons.map((p) => (p.death ? `${p.name} (${p.death})` : p.name)).join("; ") });
  if (family) facts.push({ label: "Zur Person", value: excerpt(family, 400) });
  const death = g.persons.length > 1 ? undefined : (g.persons[0]?.death ?? g.date);
  return {
    source: "epidat",
    sourceId: g.id,
    title: `Grabstein ${g.persons.map((p) => p.name).join("; ") || "ohne lesbaren Namen"}`,
    // Ranking and heading follow the person's name; a stone that only mentions the name gets none.
    personName: named ? g.persons.map((p) => p.name).join("; ") : undefined,
    role: "unknown",
    death: death ? { date: death } : undefined,
    date: death ? undefined : g.date,
    documentType: "Grabinschrift",
    holdingInstitution: `Jüdischer Friedhof ${g.place}`,
    reference: g.id,
    landingUrl: epidatUrl(g.id),
    preview: g.translation ? excerpt(g.translation) : g.hebrew ? excerpt(g.hebrew) : undefined,
    accessNote: "Epidat, Salomon Ludwig Steinheim-Institut, CC BY 4.0",
    ...(named ? {} : { matchedIn: "details" as const }),
    facts: facts.length ? facts : undefined,
    image: g.image ? { url: g.image } : undefined,
  };
}

/** Epidat: Jewish gravestone inscriptions, searched in the local copy (`lib/epidat.ts`). */
export const epidatAdapter: ArchiveAdapter = {
  id: "epidat",
  label: "Epidat (jüdische Grabinschriften)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const { store, note } = await openCopy(ctx);
    try {
      const offset = Number(q.cursor) || 0;
      const { graves, total, byName } = store.search(term, q.limit, offset);
      const next = offset + graves.length;
      return {
        records: graves.map((g, i) => toRecord(g, offset + i < byName)),
        total,
        cursor: graves.length && next < total ? String(next) : undefined,
        note: [total > byName ? `davon ${byName} im Namen, die übrigen in Ort, Inschrift oder Kommentar` : "", note].filter(Boolean).join("; ") || undefined,
      };
    } finally {
      store.close();
    }
  },
};

/** The whole entry from the copy; the site itself needs a browser. */
export async function epidatText(id: string, ctx: Ctx): Promise<{ title: string; text: string }> {
  const { store } = await openCopy(ctx);
  try {
    const g = store.get(id);
    if (!g) throw new Error(`Epidat: ${id} steht nicht in der lokalen Kopie. Bei rund 1.000 Einträgen ist der Datenexport des Instituts defekt; dann die Seite im Browser öffnen.`);
    const line = (label: string, value: string | undefined) => (value ? `${label}: ${value}` : "");
    return {
      title: g.persons.map((p) => p.name).join("; ") || `Grabstein ${g.id}`,
      text: [
        line("Friedhof", [g.place, g.region].filter(Boolean).join(", ")),
        line("Bestattet", g.persons.map((p) => (p.death ? `${p.name}, gest. ${p.death}` : p.name)).join("; ")),
        line("Datum des Steins", g.date),
        line("Übersetzung", g.translation),
        line("Inschrift", g.hebrew),
        ...g.comments.map((c) => line(c.kind, c.text)),
        line("Zustand", g.condition),
        "Quelle: Epidat, Salomon Ludwig Steinheim-Institut, CC BY 4.0",
      ]
        .filter(Boolean)
        .join("\n"),
    };
  } finally {
    store.close();
  }
}
