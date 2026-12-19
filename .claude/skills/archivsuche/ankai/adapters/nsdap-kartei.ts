import { SourceUnavailable } from "../lib/unavailable.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

/**
 * The NSDAP membership file at NARA (Ortsgruppenkartei and Zentralkartei), searched with the
 * `nsdap-kartei` skill's own module, not a second copy of it. It runs only when a search names
 * it (`--sources nsdap-kartei`): a search reads 20 to 80 pages of NARA's OCR text and takes up
 * to a minute, and a membership card attached to a family is a sensitive statement.
 *
 * Hits are NARA's OCR readings of historical cards, matched by name. They are no proof that a
 * card belongs to a particular person; the skill's `bild` command shows the card itself.
 */

// Plain JavaScript modules of the other skill; a string path keeps them out of type checking
// and loads them only when the source actually runs.
const SUCHE: string = "../../../nsdap-kartei/suche.mjs";
const LIB: string = "../../../nsdap-kartei/lib.mjs";

interface Roll {
  naId: string;
  serie: string;
  nummer: string;
}

export interface KarteiMatch {
  gelesen: string;
  score: number;
  vorname?: number;
  nachname?: number;
  roll: Roll;
  seite: number;
  karte?: number;
  karten?: number;
  objectId?: string;
  text: string;
}

export interface KarteiSeriesResult {
  serie: string;
  matches?: KarteiMatch[];
  complete?: boolean;
  error?: string;
}

export interface KarteiHelpers {
  SERIES: Record<string, string>;
  catalogLink(naId: string, page: number): string;
  readFields(text: string): Record<string, unknown>;
  show(field: unknown): string;
  confidence(m: KarteiMatch): string;
}

export const nsdapKarteiAdapter: ArchiveAdapter = {
  id: "nsdap-kartei",
  label: "NSDAP-Mitgliederkartei (NARA, nur auf Wunsch)",
  role: "records",
  onRequestOnly: true,
  minTimeoutMs: 180_000,

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const { createKartei } = (await import(SUCHE)) as {
      createKartei(o: { signal: AbortSignal }): {
        search(input: string, o: { maxPages: number }): Promise<{ results: KarteiSeriesResult[] }>;
      };
    };
    const helpers = (await import(LIB)) as KarteiHelpers;
    const { results } = await createKartei({ signal: ctx.signal }).search(term, { maxPages: 600 });
    return karteiResult(results, q.limit, helpers);
  },
};

const where = (m: KarteiMatch) =>
  `A3340-${m.roll.serie}-${m.roll.nummer}, Seite ${m.seite}${(m.karten ?? 1) > 1 ? `, Karte ${m.karte} von ${m.karten}` : ""}`;

/** Cards whose first name fits; the others are only counted, as the skill's CLI does. */
export function karteiResult(results: KarteiSeriesResult[], limit: number, h: KarteiHelpers): AdapterResult {
  const failed = results.filter((r) => r.error);
  if (failed.length === results.length) {
    throw new SourceUnavailable("unreachable", failed.map((r) => `${h.SERIES[r.serie] ?? r.serie}: ${r.error}`).join("; "));
  }
  const notes: string[] = failed.map((r) => `${h.SERIES[r.serie] ?? r.serie} NICHT gelesen (${r.error})`);
  const records: ArchiveRecord[] = [];
  let other = 0;
  for (const r of results) {
    if (r.error) continue;
    if (!r.complete) notes.push(`${h.SERIES[r.serie] ?? r.serie} nur teilweise gelesen, der Name läuft weiter`);
    const sorted = [...(r.matches ?? [])].sort((a, b) => b.score - a.score || a.seite - b.seite);
    const good = sorted.filter((m) => m.vorname === undefined || m.vorname >= 0.7);
    other += sorted.length - good.length;
    for (const m of good) {
      const f = h.readFields(m.text);
      const fields = [
        `Wohnung ${h.show(f.wohnung)}`,
        `Ortsgruppe ${h.show(f.ortsgruppe)}`,
        `Mitgliedsnummer ${h.show(f.mitgliedsnummer)}`,
        `geboren ${h.show(f.geburtsdatum)} ${h.show(f.geburtsort)}`,
        `Sicherheit ${h.confidence(m)}`,
      ].join("; ");
      records.push({
        source: "nsdap-kartei",
        sourceId: `${m.roll.naId}:${m.seite}:${m.karte ?? 1}`,
        personName: m.gelesen,
        title: `Mitgliedskarte, ${h.SERIES[r.serie] ?? r.serie}`,
        role: "unknown",
        documentType: "NSDAP-Mitgliedskarte, OCR-Lesung der NARA (am Bild prüfen)",
        holdingInstitution: "NARA, Berlin Document Center (Serie 12044361)",
        reference: where(m),
        landingUrl: h.catalogLink(m.roll.naId, m.seite),
        preview: `${fields}. Felder aus ungeordnetem OCR-Text geraten, [?] = unsicher.`,
      });
    }
  }
  if (other) notes.push(`${other} Karten mit ähnlichem Nachnamen, Vorname anders gelesen: \`kartei.mjs suche\` zeigt sie`);
  return { records: records.slice(0, limit), total: records.length, note: notes.join("; ") || undefined };
}
