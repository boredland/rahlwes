import type { Hit, Notice } from "../lib/french-search.ts";
import { loadRoseValland, MAX_AGE_DAYS, refreshRoseValland, searchNotices, type RoseVallandCopy } from "../lib/rose-valland.ts";
import { excerpt } from "../lib/text.ts";
import { SourceUnavailable } from "../lib/unavailable.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const POP_SITE = "https://pop.culture.gouv.fr";
const DATASET = "Ministère de la Culture, base Rose Valland (MNR)";

/** Loads the copy when it is missing or old; an old copy is better than none. */
async function openCopy(ctx: Ctx): Promise<{ copy: RoseVallandCopy; note?: string }> {
  const dir = ctx.env.dataDir;
  if (!dir) throw new SourceUnavailable("not-configured", "no data folder for the MNR list");
  const old = loadRoseValland(dir);
  const age = old ? (Date.now() - Date.parse(old.fetchedAt)) / 86_400_000 : Infinity;
  if (old && age <= MAX_AGE_DAYS) return { copy: old };
  try {
    return { copy: await refreshRoseValland(dir, ctx.signal) };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    if (!old) throw new SourceUnavailable("unreachable", `MNR list not loaded (${why})`);
    return { copy: old, note: `Kopie ist ${Math.floor(age)} Tage alt, Erneuern gescheitert: ${why}` };
  }
}

/** The ministry's own classes of what is known about a work's history from 1933 to 1945. */
const CLASSES: [RegExp, string][] = [
  [/assurément spoliée, propriétaire inconnu/, "sicher geraubt, Eigentümer unbekannt"],
  [/assurément spoliée/, "sicher geraubt"],
  [/probablement spoliée/, "wahrscheinlich geraubt"],
  [/assurément non spoliée/, "sicher nicht geraubt"],
  [/probablement non spoliée/, "wahrscheinlich nicht geraubt"],
  [/historique est incomplet/, "Geschichte 1933 bis 1945 lückenhaft, Raub weder belegt noch ausgeschlossen"],
];
/** An unknown class stays in French rather than being guessed. */
const classified = (text: string | undefined) => (text ? (CLASSES.find(([p]) => p.test(text))?.[1] ?? text) : undefined);

const MONTHS: Record<string, number> = { janvier: 1, février: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, août: 8, septembre: 9, octobre: 10, novembre: 11, décembre: 12 };

/** "Restitué le 27 novembre 2008" -> "zurückgegeben am 27.11.2008"; anything else unknown stays as it is. */
export function restitution(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const [, day, month, year] = /^Restitué (?:le )?(\d{1,2})(?:er)? (\p{L}+) ?(\d{4})$/u.exec(text) ?? [];
  if (day && MONTHS[month!]) return `zurückgegeben am ${day.padStart(2, "0")}.${String(MONTHS[month!]).padStart(2, "0")}.${year}`;
  const about = /^Restitué (en|avant) (?:\p{L}+ )?(\d{4})$/u.exec(text);
  if (about) return `zurückgegeben ${about[1] === "en" ? "" : "vor "}${about[2]}`;
  return text === "Restitué" ? "zurückgegeben" : text;
}

const STATUS: Record<string, string> = { volé: "gestohlen", détruit: "zerstört" };

const tidy = (text: string | undefined) => text?.replace(/\s*#\s*/g, "; ").replace(/\s+/g, " ").trim();
const entryUrl = (n: Notice) => `${POP_SITE}/notice/rose-valland/${encodeURIComponent(n.reference_notice!)}`;
const home = (n: Notice) => tidy([n.commune, n.lieu_conservation].filter(Boolean).join(", "))?.replace(/ ;/g, ";") || undefined;
const title = (n: Notice) => tidy(n.titre ?? n.ancien_titre ?? n.denomination_bien ?? n.reference_notice);

export function noticeRecord({ notice: n, place, passage }: Hit): ArchiveRecord {
  const inTitle = place === "Titel, Künstler";
  const facts: [string, string | undefined][] = [
    ["Künstler", tidy(n.auteur_executant_collecteur)],
    ["Gattung", n.domaine],
    ["Einstufung", classified(n.categorie_mnr)],
    ["Rückgabe", restitution(n.restitution)],
    ["Verbleib", n.statut_juridique && STATUS[n.statut_juridique]],
    [`Fundstelle (${place})`, inTitle ? undefined : passage],
    ["Fundstelle", place ? undefined : "die Wörter stehen verstreut im Eintrag, nicht beieinander"],
  ];
  return {
    source: "rose-valland",
    sourceId: n.reference_notice!,
    title: title(n),
    date: tidy(n.millenaire ?? n.siecle),
    documentType: "Kunstwerk, nach 1945 aus Deutschland nach Frankreich zurückgeführt (MNR)",
    holdingInstitution: home(n),
    reference: n.numero_inventaire,
    landingUrl: entryUrl(n),
    preview: inTitle || !place ? excerpt(tidy(n.resume ?? n.historique) ?? "", 400) || undefined : undefined,
    facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    matchedIn: inTitle ? undefined : "details",
  };
}

const LABELS: [string, string][] = [
  ["numero_inventaire", "Inventarnummer"],
  ["autres_numeros", "Weitere Nummern"],
  ["auteur_executant_collecteur", "Künstler"],
  ["precisions_auteur", "Zum Künstler"],
  ["ancienne_attribution", "Frühere Zuschreibung"],
  ["ancien_titre", "Früherer Titel"],
  ["domaine", "Gattung"],
  ["ecole", "Schule, Herkunft"],
  ["siecle", "Jahrhundert"],
  ["millenaire", "Datierung"],
  ["technique", "Technik"],
  ["dimensions", "Maße"],
  ["resume", "Zusammenfassung"],
  ["historique", "Provenienz"],
  ["historique_partie2", "Provenienz, Teil 2"],
  ["historique_partie3", "Provenienz, Teil 3"],
  ["notes", "Fußnoten"],
  ["marques", "Stempel und Etiketten"],
  ["inscriptions", "Aufschriften"],
  ["observations", "Bemerkungen"],
  ["commentaire", "Kommentar"],
  ["description", "Beschreibung"],
  ["bibliographie", "Literatur"],
  ["exposition", "Ausstellungen"],
  ["date_derniere_modification_notice", "Eintrag geändert"],
];

/** A whole entry out of the copy: the page itself is built in the browser. */
export async function noticeText(reference: string, ctx: Ctx): Promise<{ title?: string; text: string }> {
  const { copy } = await openCopy(ctx);
  const n = copy.entries.find((e) => e.reference_notice === reference);
  if (!n) throw new Error(`Rose Valland: ${reference} steht nicht in der Liste der MNR (die Kartei des Jeu de Paume ist nicht darin).`);
  const lines: [string, string | undefined][] = [
    ["Einstufung", classified(n.categorie_mnr)],
    ["Rückgabe", restitution(n.restitution)],
    ["Verbleib", n.statut_juridique && STATUS[n.statut_juridique]],
    ["Heute", home(n)],
    ...LABELS.map(([column, label]): [string, string | undefined] => [label, tidy(n[column])]),
    ["Quelle", `${DATASET}, Licence Ouverte 2.0, Stand ${copy.fetchedAt.slice(0, 10)}`],
  ];
  return { title: title(n), text: lines.flatMap(([label, value]) => (value ? [`${label}: ${value}`] : [])).join("\n") };
}

/** Works recovered after 1945 in the keeping of French museums, searched in the local copy (`lib/rose-valland.ts`). */
export const roseVallandAdapter: ArchiveAdapter = {
  id: "rose-valland",
  label: "Rose Valland, Frankreich (MNR: nach 1945 zurückgeführte Kunstwerke)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const name = (q.name ?? "").trim();
    if (!/[\p{L}\p{N}]/u.test(name)) return { records: [] };
    const { copy, note } = await openCopy(ctx);
    const hits = searchNotices(copy.entries, name);
    const offset = Number(q.cursor) || 0;
    const page = hits.slice(offset, offset + q.limit);
    const next = offset + page.length;
    const scattered = hits.filter((h) => !h.place).length;
    return {
      records: page.map(noticeRecord),
      total: hits.length,
      cursor: page.length && next < hits.length ? String(next) : undefined,
      // No `basis`: the copy is the whole collection, so what is new after a renewal is new there too.
      note: [scattered ? `in ${scattered} davon stehen die Wörter nur verstreut` : "", note].filter(Boolean).join("; ") || undefined,
    };
  },
};
