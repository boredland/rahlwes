import { AGORHA_SITE, IN_NAME, loadAgorha, MAX_AGE_DAYS, refreshAgorha, searchAgorha, type AgorhaCopy } from "../lib/agorha.ts";
import type { Hit, Notice } from "../lib/french-search.ts";
import { excerpt } from "../lib/text.ts";
import { SourceUnavailable } from "../lib/unavailable.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

/** Loads the copy when it is missing or old; an old copy is better than none. */
async function openCopy(ctx: Ctx): Promise<{ copy: AgorhaCopy; note?: string }> {
  const dir = ctx.env.dataDir;
  if (!dir) throw new SourceUnavailable("not-configured", "no data folder for the AGORHA copy");
  const old = loadAgorha(dir);
  const age = old ? (Date.now() - Date.parse(old.fetchedAt)) / 86_400_000 : Infinity;
  if (old && age <= MAX_AGE_DAYS) return { copy: old };
  try {
    return { copy: await refreshAgorha(dir, ctx.signal) };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    if (!old) throw new SourceUnavailable("unreachable", `AGORHA not loaded (${why})`);
    return { copy: old, note: `Kopie ist ${Math.floor(age)} Tage alt, Erneuern gescheitert: ${why}` };
  }
}

const KINDS: Record<string, string> = {
  personne: "Person",
  collectivité: "Firma oder Einrichtung",
  famille: "Familie",
  "achat/vente d'objets d'art": "Kauf oder Verkauf von Kunst",
  vente: "Verkauf",
  "achat en vente publique": "Kauf auf einer Auktion",
  "collection d'une personne": "Sammlung einer Person",
  "collection d'une famille": "Sammlung einer Familie",
};

/** Who did what in a sale or a firm. An unknown role stays in French rather than being guessed. */
const ROLES: Record<string, string> = {
  expéditeur: "Absender",
  destinataire: "Empfänger",
  transitaire: "Spediteur",
  acheteur: "Käufer",
  vendeur: "Verkäufer",
  "personnage présent": "anwesend",
  "personne citée": "genannt",
  "ancien propriétaire": "früherer Eigentümer",
  propriétaire: "Eigentümer",
  collectionneur: "Sammler",
  collecteur: "Sammler vor Ort",
  marchand: "Händler",
  membre: "Mitglied",
  directeur: "Direktor",
  fondateur: "Gründer",
  gérant: "Geschäftsführer",
};
const items = (field: string | undefined) => field?.split(" | ") ?? [];
const inGerman = (field: string | undefined) =>
  items(field)
    .map((item) => item.replace(/^[^:]+(?=: )/, (role) => ROLES[role] ?? role))
    .join("; ");
const plainList = (field: string | undefined) => items(field).join("; ");

const TOPICS: [RegExp, string][] = [
  [/RAMA$/, "Kunstmarkt im besetzten Frankreich 1940-1945"],
  [/art asiatique/, "Sammler und Händler asiatischer Kunst in Frankreich 1700-1939"],
];
const topic = (n: Notice) => TOPICS.filter(([p]) => items(n.databases).some((d) => p.test(d))).map(([, t]) => t).join("; ");
const kind = (n: Notice) => KINDS[n.kind ?? ""] ?? n.kind ?? "Eintrag";
const entryUrl = (n: Notice) => `${AGORHA_SITE}/ark:/54721/${n.id}`;

/** "05.07.1901, Ulm" as date and place; without a date all of it is the place. */
function dated(field: string | undefined): { date?: string; place?: string } | undefined {
  const first = items(field)[0];
  if (!first) return undefined;
  const [, date, place] = /^((?:um |vor |nach )?\d[\d./]*)(?:, (.+))?$/.exec(first) ?? [];
  return date ? { date, place } : { place: first };
}

const INVOLVED = 400;

export function agorhaRecord({ notice: n, place, passage }: Hit): ArchiveRecord {
  const person = n.kind === "personne";
  const names = items(n.names);
  const involved = inGerman(n.persons ?? n.members);
  const shown = place === IN_NAME || (place === "Beteiligte" && involved.length <= INVOLVED);
  // A firm's dates are its years, not the dating of a record.
  const firm = n.type === "PERSON";
  const facts: [string, string | undefined][] = [
    // The first name is the title in another order.
    ["Weitere Namen", names.slice(1).join("; ")],
    ["Herkunft", plainList(n.nationality)],
    ["Bestehen", firm ? plainList(n.dates) : undefined],
    ["Tätigkeit", excerpt(plainList(n.activity), 300)],
    ["Ort", plainList(n.place)],
    ["Beteiligte", excerpt(involved, INVOLVED)],
    ["Gegenstände", excerpt(plainList(n.works), 300)],
    ["Bemerkung", excerpt(plainList(n.remarks), 300)],
    ["Anschriften", excerpt(plainList(n.addresses), 300)],
    [`Fundstelle (${place})`, place && !shown ? passage : undefined],
    ["Fundstelle", place ? undefined : "die Wörter stehen verstreut im Eintrag, nicht beieinander"],
  ];
  return {
    source: "agorha",
    sourceId: n.id!,
    title: n.title,
    personName: person && place === IN_NAME ? n.title : undefined,
    birth: person ? dated(n.birth) : undefined,
    death: person ? dated(n.death) : undefined,
    date: (!firm && plainList(n.dates)) || undefined,
    documentType: [kind(n), topic(n)].filter(Boolean).join(", "),
    landingUrl: entryUrl(n),
    preview: excerpt(plainList(n.biography ?? n.history), 400) || undefined,
    facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    matchedIn: place === IN_NAME ? undefined : "details",
  };
}

const LABELS: [string, string][] = [
  ["names", "Namen"],
  ["nationality", "Herkunft"],
  ["birth", "Geboren"],
  ["death", "Gestorben"],
  ["lifeNote", "Zu den Lebensdaten"],
  ["dates", "Datum"],
  ["place", "Ort"],
  ["persons", "Beteiligte"],
  ["members", "Zugehörige Personen"],
  ["works", "Gegenstände"],
  ["remarks", "Bemerkung"],
  ["biography", "Biografie"],
  ["history", "Geschichte"],
  ["activity", "Tätigkeit"],
  ["events", "Ereignisse, Ausbildung, Ehrungen"],
  ["interests", "Gesammelt oder gehandelt"],
  ["addresses", "Anschriften"],
  ["links", "Beziehungen"],
  ["references", "Archivalien und Literatur"],
  ["online", "Links"],
  ["pictures", "Abbildungen"],
  ["updated", "Eintrag geändert"],
];

/** A whole entry out of the copy. */
export async function agorhaText(id: string, ctx: Ctx): Promise<{ title?: string; text: string }> {
  const { copy } = await openCopy(ctx);
  const n = copy.entries.find((e) => e.id === id.toLowerCase());
  if (!n) throw new Error("AGORHA: dieser Eintrag gehört nicht zu den zwei geladenen Datenbanken (Kunstmarkt 1940-1945, asiatische Kunst). Die Seite im Browser öffnen.");
  const lines = LABELS.flatMap(([field, label]) => {
    const value = field === "persons" || field === "members" ? inGerman(n[field]).split("; ") : items(n[field]);
    return value.length && value[0] ? [value.length > 1 ? `${label}:\n${value.map((v) => `- ${v}`).join("\n")}` : `${label}: ${value[0]}`] : [];
  });
  return {
    title: n.title,
    text: [`Art: ${[kind(n), topic(n)].filter(Boolean).join(", ")}`, ...lines, `Quelle: INHA, AGORHA, ${plainList(n.databases)}, CC BY 4.0, Stand ${copy.fetchedAt.slice(0, 10)}`].join("\n"),
  };
}

/** Art trade in occupied France and collectors of Asian art, searched in the local copy (`lib/agorha.ts`). */
export const agorhaAdapter: ArchiveAdapter = {
  id: "agorha",
  label: "AGORHA, Frankreich (INHA: Kunstmarkt 1940-1945, Sammler asiatischer Kunst)",
  role: "records",
  // The first search loads about 75 MB.
  minTimeoutMs: 90_000,

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const name = (q.name ?? "").trim();
    if (!/[\p{L}\p{N}]/u.test(name)) return { records: [] };
    const { copy, note } = await openCopy(ctx);
    const hits = searchAgorha(copy.entries, name);
    const offset = Number(q.cursor) || 0;
    const page = hits.slice(offset, offset + q.limit);
    const next = offset + page.length;
    const scattered = hits.filter((h) => !h.place).length;
    return {
      records: page.map(agorhaRecord),
      total: hits.length,
      cursor: page.length && next < hits.length ? String(next) : undefined,
      // No `basis`: the copy is the whole of both databases, so what is new after a renewal is new there too.
      note: [scattered ? `in ${scattered} davon stehen die Wörter nur verstreut` : "", note].filter(Boolean).join("; ") || undefined,
    };
  },
};
