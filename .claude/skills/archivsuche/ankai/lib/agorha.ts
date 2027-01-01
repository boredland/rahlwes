import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { searchFrench, type Hit, type Notice, type Place } from "./french-search.ts";
import { fetchJson } from "./http.ts";
import { decodeEntities } from "./xml.ts";

/**
 * Two research databases of the Institut national d'histoire de l'art (AGORHA, CC BY 4.0), held as a local copy: who traded art in France
 * under the Occupation, and the collectors and dealers of Asian art in France up to 1939. The site's search page is a bot check, and its
 * documented API only completes names; the documented export (https://agorha.inha.fr/exposition-donnees) hands over the whole entries.
 */
export const AGORHA_SITE = "https://agorha.inha.fr";
export const AGORHA_EXPORT = `${AGORHA_SITE}/api/notice/exportjson`;
export const AGORHA_FILE = "agorha.json";
export const MAX_AGE_DAYS = 60;

/**
 * Every part with a little under its count of 2027-01-01 (816, 637, 1,513, 260). The token runs out within minutes, and an answer to an
 * old one is short without an error (384 entries instead of 513), so the count is the only check.
 */
export const PARTS: { database: number; type: string; min: number }[] = [
  { database: 76, type: "PERSON", min: 750 },
  { database: 76, type: "EVENT", min: 600 },
  { database: 81, type: "PERSON", min: 1_450 },
  { database: 81, type: "COLLECTION", min: 230 },
];

export interface AgorhaCopy {
  fetchedAt: string;
  entries: Notice[];
}

type Node = Record<string, unknown>;
export interface RawNotice {
  internal: { uuid: string; noticeType: string; updatedDate?: string; digest: { title?: string; databases?: string[] } };
  content: Node;
}

const BAR = " | ";

/** HTML out, entities decoded, one line; "|" is ours, so it goes. */
const plain = (html: string) =>
  decodeEntities(html.replace(/<\/?(?:i|em|b|strong|span|u|a|sup|sub)\b[^>]*>/gi, "").replace(/<[^>]+>/g, " "))
    .replace(/\|/g, "/")
    .replace(/\s+/g, " ")
    .trim();

const isNode = (v: unknown): v is Node => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Node[] => (Array.isArray(v) ? v : [v]).filter(isNode);
const at = (node: unknown, path: string): unknown => path.split(".").reduce<unknown>((n, key) => (isNode(n) ? n[key] : undefined), node);
const text = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? plain(String(v)) : "");
const joined = (parts: (string | undefined)[], by = ", ") => parts.filter(Boolean).join(by);

/** The words of a thesaurus entry ("marchand d'art, galeriste"); every level of AGORHA may hold several. */
const terms = (v: unknown) => joined(list(v).flatMap((n) => list(n.thesaurus).map((t) => text(list(t.prefLabels)[0]?.value))));
/** A linked person, institution or work: its name, or the one given instead of a link. */
const named = (v: unknown) => joined(list(v).map((n) => joined([text(n.value) || text(n.alternative), text(n.comment)], ": ")), "; ");

const PREFIX: Record<string, string> = { Vers: "um ", Avant: "vor ", Après: "nach " };
function day(side: unknown): string {
  const date = text(at(side, "earliest.date")).replace(/\//g, ".");
  if (!date) return terms(at(side, "siecle"));
  const word = terms(at(side, "prefix"));
  const latest = text(at(side, "latest.date")).replace(/\//g, ".");
  return `${PREFIX[word] ?? (word ? `${word} ` : "")}${date}${latest ? `/${latest}` : ""}`;
}
/** "1939 bis 1944", "bis 1944"; a start alone stays alone, the source does not say whether it went on. */
function span(date: unknown): string {
  const [from, to] = [day(at(date, "start")), day(at(date, "end"))];
  const range = from && to ? (from === to ? from : `${from} bis ${to}`) : from ? from : to ? `bis ${to}` : "";
  return joined([range, text(at(date, "comment"))], ", ");
}
const spot = (v: unknown) => joined(list(v).map((p) => joined([terms(p), text(p.comment)])), "; ");

const withNote = (main: string, ...notes: unknown[]) => joined([main, ...notes.map(text)], ": ");
const many = (v: unknown, write: (n: Node) => string) => [...new Set(list(v).map(write).filter(Boolean))].join(BAR);

function life(content: Node, side: "birth" | "death"): string {
  return many(at(content, "identificationInformation.life"), (l) => {
    const s = l[side];
    return joined([day(at(s, "date.start")) || text(at(s, "date.comment")), spot(at(s, "place")), text(at(s, "comment"))]);
  });
}

const bracket = (s: string) => (s ? ` (${s})` : "");
const ADDRESS: Record<string, string> = { "adresse privée": "privat", "adresse professionnelle": "geschäftlich", "adresse familiale": "Familie" };

const step = (n: Node) =>
  withNote(
    joined([
      span(n.date),
      terms(n.type) || terms(n.event),
      named(n.institution),
      named(n.link),
      named(n.event),
      terms(n.period),
      named(n.subject),
      named(n.diplomaSubject),
      named(n.optionSpeciality),
      span(at(n.judgment, "date")),
      spot(n.place),
    ]),
    at(list(n.type)[0], "comment"),
    n.comment,
  );

const related = (n: Node) =>
  withNote(
    joined([joined([terms(n.role), terms(n.horizontalType), terms(n.verticalType)]), named(n.person)], ": "),
    span(n.date),
    at(list(n.role)[0], "comment"),
    at(list(n.horizontalType)[0], "comment"),
    at(list(n.verticalType)[0], "comment"),
    n.comment,
  );

/** One entry as flat text. Thesaurus numbers, editors, picture files and telephone numbers stay behind. */
export function flatten({ internal, content: c }: RawNotice): Notice {
  const id = (path: string) => at(c, `identificationInformation.${path}`);
  const did = (path: string) => at(c, `activityInformation.${path}`);
  const fields: Notice = {
    id: internal.uuid,
    type: internal.noticeType,
    kind: terms(id("personType")) || terms(id("eventType")) || many(id("identification"), (n) => terms(n.type)),
    title: text(internal.digest.title),
    names: many(id("name"), (n) => withNote(joined([text(at(n, "title.value")), text(at(n, "firstname.value")), text(at(n, "label.value"))], " ") + bracket(terms(n.type)), n.comment)),
    nationality: many(id("name"), (n) => terms(n.nationality)),
    birth: life(c, "birth"),
    death: life(c, "death"),
    lifeNote: many(id("life"), (l) => text(l.comment)),
    dates: [many(id("event"), (e) => span(e.date)), many(id("datePlace"), (d) => withNote(joined([span(d.date), spot(d.place)]), d.comment)), many(id("institution"), (i) => span(i.date))].filter(Boolean).join(BAR),
    place: many(id("event"), (e) => joined([named(e.institution), spot(e.place)])),
    persons: many(id("concernedPerson"), related),
    members: [many(id("relatedPerson"), related), many(at(c, "personLinkInformation.institutionRelatedPerson"), related)].filter(Boolean).join(BAR),
    works: many(id("concernedArtwork"), (w) => withNote(terms(w.category), w.comment)),
    remarks: many(id("event"), (e) => text(e.comment)),
    biography: many(did("biography"), (b) => text(b.note)),
    history: [many(id("institution"), (i) => joined([text(at(i, "historical.value")), text(i.comment)], " ")), many(id("description"), (d) => joined([text(at(d, "historicalNote.value")), text(at(d, "descriptiveNote.value")), terms(d.objectType), text(d.comment)], "; "))].filter(Boolean).join(BAR),
    activity: many(did("activity"), step),
    events: ["event", "school", "studio", "contest", "awardRecognition"].map((k) => many(did(k), step)).concat(many(id("relatedEvent"), (r) => withNote(named(r.event), r.comment))).filter(Boolean).join(BAR),
    interests: many(did("studyTheme"), (t) => withNote(joined([terms(t.fundamentalArea), terms(t.technical), terms(t.geographicalArea), terms(t.period), ...["fundamentalArea", "technical", "geographicalArea", "period"].map((k) => text(at(list(t[k])[0], "comment"))), many(at(t.person, "table"), (p) => text(p.value)), text(at(t.person, "comment"))]), t.comment)),
    addresses: many(at(c, "addressInformation.address"), (a) => withNote(joined([text(at(a, "prefix.value")), text(at(a, "label.value")), joined([text(a.postalCode), terms(a.place)], " "), text(at(list(a.place)[0], "comment"))]) + bracket(joined([ADDRESS[terms(a.type)], span(a.date)])), a.comment)),
    links: many(at(c, "personLinkInformation.personLink"), related),
    pictures: many(at(c, "mediaInformation.associatedMedia"), (m) => text(m.digest)),
    references: many(at(c, "referenceInformation.reference"), (r) => withNote(named(r.label), r.comment)),
    online: [
      many(at(c, "referenceInformation.onlineSource"), (o) => withNote(joined([named(o.institution), text(o.identifier), text(o.documentUrl)]), o.comment)),
      many(id("institution"), (i) => list(i.website).length ? many(i.website, (w) => text(w.value)) : text(i.website)),
    ].filter(Boolean).join(BAR),
    databases: (internal.digest.databases ?? []).map(plain).join(BAR),
    updated: (internal.updatedDate ?? "").slice(0, 10),
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value));
}

/** One database and kind of entry, 1,000 at a time; the answer's token asks for the rest. */
async function loadPart({ database, type, min }: (typeof PARTS)[number], signal: AbortSignal): Promise<Notice[]> {
  const entries: Notice[] = [];
  let token: string | undefined;
  do {
    const params = new URLSearchParams({ noticeType: type, database: String(database), ...(token ? { token } : {}) });
    const page = await fetchJson<{ notices?: RawNotice[]; token?: string }>(`${AGORHA_EXPORT}?${params}`, {}, signal);
    if (!page.notices?.length) break;
    entries.push(...page.notices.map(flatten));
    token = page.token;
  } while (token);
  if (entries.length < min) throw new Error(`AGORHA: nur ${entries.length} Einträge (${type}, Datenbank ${database}) statt über ${min}`);
  return entries;
}

/** Loads all parts again, one after the other. A part cut short never replaces an older copy. */
export async function refreshAgorha(dataDir: string, signal: AbortSignal = AbortSignal.timeout(180_000), parts = PARTS): Promise<AgorhaCopy> {
  // A person may stand in both databases.
  const byId = new Map<string, Notice>();
  for (const part of parts) for (const entry of await loadPart(part, signal)) byId.set(entry.id!, entry);
  const copy = { fetchedAt: new Date().toISOString(), entries: [...byId.values()] };
  mkdirSync(dataDir, { recursive: true });
  const target = join(dataDir, AGORHA_FILE);
  writeFileSync(`${target}.tmp`, JSON.stringify(copy));
  renameSync(`${target}.tmp`, target);
  return copy;
}

export function loadAgorha(dataDir: string): AgorhaCopy | undefined {
  const path = join(dataDir, AGORHA_FILE);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as AgorhaCopy) : undefined;
}

export const IN_NAME = "Name";
const PLACES: Place[] = [
  { label: IN_NAME, columns: ["title", "names"] },
  { label: "Beteiligte", columns: ["persons", "members"] },
  { label: "Lebensweg, Geschichte", columns: ["biography", "history", "activity", "events", "birth", "death", "lifeNote"] },
  { label: "Geschäfts- und andere Beziehungen", columns: ["links"] },
  { label: "Anschriften", columns: ["addresses"] },
  { label: "Angaben zum Vorgang", columns: ["works", "remarks", "place", "dates", "interests"] },
  { label: "Archivalien, Literatur, Links", columns: ["references", "online", "pictures"] },
];
/** Not searched: they would match every entry or none. */
const UNSEARCHED: Record<string, true> = { id: true, type: true, kind: true, databases: true, updated: true };

export function searchAgorha(entries: Notice[], query: string): Hit[] {
  const searched = new Map(entries.map((e) => [Object.fromEntries(Object.entries(e).filter(([k]) => !UNSEARCHED[k])) as Notice, e]));
  return searchFrench([...searched.keys()], query, PLACES).map((hit) => ({ ...hit, notice: searched.get(hit.notice)! }));
}
