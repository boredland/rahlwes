import { queryWords } from "../lib/fts.ts";
import { fetchJson } from "../lib/http.ts";
import { tokenize } from "../lib/relevance.ts";
import { decodeEntities } from "../lib/xml.ts";
import { yearRange } from "../lib/years.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const OPENARCH_SITE = "https://www.openarchieven.nl";
const API = "https://api.openarchieven.nl/1.1/records";
const MAX_PER_PAGE = 100;
/** The interface goes no deeper. */
const MAX_START = 10_000;
/** It allows four requests a second. */
const PAUSE_MS = 260;
/** With a name given, a longer list (a ship's passengers) is cut down to the people of that name. */
const MAX_PEOPLE = 12;

/** The interface compares the whole place, so the ways the registers write it are asked one by one. */
const PLACES: Record<string, string[]> = { frankfurt: ["Frankfurt am Main", "Frankfurt", "Frankfort"] };

/** Its own German ("Bürger Anmeldung Todesfälle") is made by machine; this is from the Dutch. */
const GERMAN: Record<string, string> = {
  Overlijden: "Tod",
  Huwelijk: "Heirat",
  Geboorte: "Geburt",
  Registratie: "Registrierung",
  Vertrek: "Abreise",
  Begraven: "Begräbnis",
  Doop: "Taufe",
  Ondertrouw: "Aufgebot",
  Echtscheiding: "Scheidung",
  "Lidmaatschap NSDAP": "Mitgliedschaft in der NSDAP",
  Handtekening: "Unterschrift",
  "Notariële inschrijving": "Notariatsurkunde",
  "registratie militieregister": "Musterung",
  Geregistreerde: "verzeichnete Person",
  Reiziger: "reist mit",
  Reizigers: "reist mit",
  Overledene: "verstorbene Person",
  Kind: "Kind",
  Vader: "Vater",
  Moeder: "Mutter",
  Bruidegom: "Bräutigam",
  Bruid: "Braut",
  "Vader van de bruidegom": "Vater des Bräutigams",
  "Moeder van de bruidegom": "Mutter des Bräutigams",
  "Vader van de bruid": "Vater der Braut",
  "Moeder van de bruid": "Mutter der Braut",
  Partner: "Partner/in",
  "Echtgeno(o)t(e)": "Ehepartner/in",
  "Laatstelijk gehuwd": "zuletzt verheiratet mit der verstorbenen Person",
  Weduwnaar: "Witwer",
  Weduwe: "Witwe",
  Getuige: "Zeuge/Zeugin",
  Vermelding: "erwähnt",
  Ondertekenaar: "unterschrieben",
  "BS Overlijden": "Sterberegister",
  "BS Huwelijk": "Heiratsregister",
  "BS Geboorte": "Geburtsregister",
  Bevolkingsregister: "Einwohnermeldekartei",
  Vreemdelingenregister: "Ausländerregister",
  Passagiersregisters: "Passagierliste",
  Persoonsdossiers: "Personenakte",
  Persoonsdossier: "Personenakte",
  Passagiersregister: "Passagierliste",
  Beheersdossier: "Verwaltungsakte",
  Gezinskaarten: "Familienkarte",
  "Notariële archieven": "Notariatsarchiv",
  Volkstelling: "Volkszählung",
  "Nederlandse Staatscourant": "Niederländischer Staatsanzeiger (Todes- und Vermisstenerklärungen)",
  "NSDAP-ledenkartotheek": "NSDAP-Mitgliederkartei",
};
/** Notes on a person, under the names the archives deliver them. */
const NOTES: Record<string, string> = { deat_date: "gestorben", deat_plac: "gestorben in", Van: "von", Naar: "nach", Opmerking: "Bemerkung" };
const german = (dutch: string) => GERMAN[dutch] ?? dutch;

const clean = (text: string) => decodeEntities(text).replace(/&shy;|\u00ad/g, "").replace(/'s-Gravenhage/g, "Den Haag").replace(/\s+/g, " ").trim();

interface Hit {
  identifier: string;
  archive_code: string;
  archive?: string;
  personname: string;
  relationtype?: string;
  eventtype?: string;
  eventdate?: { day?: number; month?: number; year?: number } | null;
  eventplace?: string[] | null;
  sourcetype?: string;
}

async function ask(params: Record<string, string>, signal: AbortSignal): Promise<{ total: number; docs: Hit[] }> {
  const { response } = await fetchJson<{ response?: { number_found?: number; docs?: Hit[] } }>(`${API}/search.json?${new URLSearchParams({ ...params, lang: "nl" })}`, {}, signal);
  // With nothing found `docs` is missing altogether.
  if (typeof response?.number_found !== "number") throw new Error("Open Archives: Antwort ohne Trefferzahl (Schnittstelle geändert?)");
  return { total: response.number_found, docs: response.docs ?? [] };
}

/** "Müller" also finds "Muller", but "Mueller" is another name there. ß and ss are the same. */
export function nameForms(name: string): string[] {
  // Only letters and digits: "-Rothschild" would mean "without Rothschild", and & * ~ > are commands as well.
  const typed = queryWords(name).join(" ");
  const umlauts = typed.replace(/ae/gi, "ä").replace(/oe/gi, "ö").replace(/(?<!q)ue/gi, "ü");
  const letters = typed.replace(/ä/gi, "ae").replace(/ö/gi, "oe").replace(/ü/gi, "ue");
  return [...new Set([typed, umlauts, letters])].filter(Boolean);
}

const day = (d: Hit["eventdate"]) => (d?.year ? [d.day, d.month, d.year].filter(Boolean).join(".") : undefined);

export function hitRecord(hit: Hit): ArchiveRecord {
  const name = clean(hit.personname).replace(/^[^\p{L}]+/u, "") || "ohne Namen";
  const date = day(hit.eventdate);
  const place = hit.eventplace?.map(clean).join("; ") || undefined;
  const moment = date || place ? { ...(date ? { date } : {}), ...(place ? { place } : {}) } : undefined;
  const event = hit.eventtype ?? "";
  // A residents' card carries the year its whole index began, which can be before the person was born.
  const begun = event === "Registratie" && !hit.eventdate?.month && date;
  const role = hit.relationtype ?? "";
  const facts: [string, string | undefined][] = [
    ["Ereignis", event ? [german(event), place].filter(Boolean).join(" in ") : undefined],
    ["Kartei oder Akte ab", begun || undefined],
    ["Rolle", role ? german(role) : undefined],
  ];
  return {
    source: "openarchieven",
    sourceId: `${hit.archive_code}:${hit.identifier}`,
    title: name,
    personName: name,
    role: "unknown",
    birth: event === "Geboorte" && role === "Kind" ? moment : undefined,
    death: event === "Overlijden" && role === "Overledene" ? moment : undefined,
    date: begun ? undefined : date,
    documentType: hit.sourcetype ? german(clean(hit.sourcetype)) : undefined,
    holdingInstitution: hit.archive ? clean(hit.archive) : undefined,
    landingUrl: `${OPENARCH_SITE}/${hit.archive_code}:${hit.identifier}/de`,
    facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
  };
}

const list = <T,>(v: T | T[] | undefined): T[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
interface When {
  Year?: string;
  Month?: string;
  Day?: string;
  LiteralDate?: string;
}
interface Where {
  Place?: string;
  Country?: string;
  Street?: string;
  HouseNumber?: string;
}
interface Person {
  "@pid": string;
  PersonName?: Record<string, string>;
  BirthDate?: When;
  BirthPlace?: Where;
  Age?: { PersonAgeLiteral?: string; PersonAgeYears?: string };
  Residence?: Where;
  Origin?: Where;
  Profession?: string | string[];
  Religion?: string;
  PersonRemark?: { "@Key"?: string; Value?: string } | { "@Key"?: string; Value?: string }[];
}
interface Deed {
  Person?: Person | Person[];
  Event?: { EventType?: string; EventDate?: When; EventPlace?: Where };
  RelationEP?: { PersonKeyRef?: string; RelationType?: string } | { PersonKeyRef?: string; RelationType?: string }[];
  Source?: {
    SourceType?: string;
    SourceReference?: Record<string, string>;
    SourceAvailableScans?: { Scan?: { Uri?: string; UriViewer?: string } | { Uri?: string; UriViewer?: string }[] };
    SourceDigitalOriginal?: string;
  };
}

const when = (d: When | undefined) => d?.LiteralDate?.replace(/^(\d{1,2})-(\d{1,2})-(\d{4})$/, "$1.$2.$3") || [d?.Day, d?.Month, d?.Year].filter(Boolean).join(".") || undefined;
const where = (p: Where | undefined) => [[p?.Street, p?.HouseNumber].filter(Boolean).join(" "), p?.Place, p?.Country].filter(Boolean).join(", ") || undefined;
const plain = (type: string | undefined) => german((type ?? "").replace(/^other:/, ""));

/** One deed or card with everybody on it: dates and places of birth, home, trade, the shelfmark and the scan. */
export async function deedText(archive: string, identifier: string, name: string | undefined, signal: AbortSignal): Promise<{ title: string; text: string }> {
  const deed = await fetchJson<Deed>(`${API}/show.json?${new URLSearchParams({ archive, identifier })}`, {}, signal);
  const people = list(deed.Person);
  if (!people.length) throw new Error("Open Archives: unter dieser Adresse steht kein lesbarer Eintrag.");
  const roles = new Map(list(deed.RelationEP).map((r) => [r.PersonKeyRef, plain(r.RelationType)]));
  const described = people.map((p) => {
    const n = p.PersonName ?? {};
    const called = n.PersonNameLiteral ?? [n.PersonNameTitle, n.PersonNameFirstName, n.PersonNamePatronym, n.PersonNamePrefixLastName, n.PersonNameLastName].filter(Boolean).join(" ");
    const parts: [string, string | undefined][] = [
      ["geboren", [when(p.BirthDate), where(p.BirthPlace)].filter(Boolean).join(" ") || undefined],
      ["Alter", p.Age?.PersonAgeLiteral ?? p.Age?.PersonAgeYears],
      ["Wohnort", where(p.Residence)],
      ["Herkunft", where(p.Origin)],
      ["Beruf", list(p.Profession).join(", ") || undefined],
      ["Religion", p.Religion],
      ...list(p.PersonRemark).map((r): [string, string | undefined] => [NOTES[r["@Key"] ?? ""] ?? r["@Key"] ?? "Bemerkung", r.Value?.replace(/^(\d{4})-(\d\d)-(\d\d)$/, "$3.$2.$1")]),
    ];
    return { called: called || "ohne Namen", line: `- ${[`${called || "ohne Namen"} (${roles.get(p["@pid"]) ?? "ohne Rolle"})`, ...parts.flatMap(([k, v]) => (v ? [`${k}: ${v}`] : []))].join("; ")}` };
  });
  const wanted = tokenize(name);
  const fitting = wanted.length && people.length > MAX_PEOPLE ? described.filter((d) => wanted.some((w) => tokenize(d.called).includes(w))) : [];
  const shown = fitting.length ? fitting : described;
  const source = deed.Source ?? {};
  const scans = list(source.SourceAvailableScans?.Scan).map((s) => s.UriViewer ?? s.Uri).filter(Boolean);
  const event = [plain(deed.Event?.EventType), when(deed.Event?.EventDate), where(deed.Event?.EventPlace)].filter(Boolean).join(", ");
  const lines: [string, string | undefined][] = [
    ["Quelle", plain(source.SourceType) || undefined],
    ["Signatur", Object.values(source.SourceReference ?? {}).join(", ") || undefined],
    ["Scan", scans.slice(0, 3).join(" ") || undefined],
    ["Beim Archiv", source.SourceDigitalOriginal],
  ];
  return {
    title: clean([plain(source.SourceType), event].filter(Boolean).join(": ")),
    text: clean2([`Ereignis: ${event}`, "Personen:", ...shown.map((d) => d.line), ...(shown.length < people.length ? [`(${people.length - shown.length} weitere Personen in diesem Eintrag)`] : []), ...lines.flatMap(([k, v]) => (v ? [`${k}: ${v}`] : []))]),
  };
}
const clean2 = (lines: string[]) => lines.map(clean).join("\n");

/**
 * Open Archives (Coret Genealogie): Dutch civil registers, residents' and aliens' cards, passenger lists and more, from over a
 * hundred archives. Official interface, open without a key. It lists people by first name, so with a surname alone the count of those born in
 * Frankfurt is asked as well.
 */
export const openarchievenAdapter: ArchiveAdapter = {
  id: "openarchieven",
  label: "Open Archives (Niederlande, Personenstand)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const forms = nameForms(q.name ?? "");
    if (!forms.length) return { records: [] };
    const years = q.years ? ` ${yearRange(q.years, "Open Archives").join("-")}` : "";
    const place = q.place?.trim();
    const places = place ? (PLACES[place.toLowerCase()] ?? [place]) : [undefined];
    const questions = forms.flatMap((form) => places.map((p): Record<string, string> => ({ name: form + years, ...(p ? { birthplace: p } : {}) })));
    const offset = Number(q.cursor) || 0;
    const perPage = Math.min(q.limit, MAX_PER_PAGE);
    let total = 0;
    let shown: Hit[] = [];
    for (const [i, question] of questions.entries()) {
      if (i) await new Promise((done) => setTimeout(done, PAUSE_MS));
      // One question after the other; the next one begins where the one before ends.
      const within = Math.max(0, offset - total);
      const { total: found, docs } = await ask({ ...question, number_show: String(perPage), start: String(Math.min(within, MAX_START)) }, ctx.signal);
      if (found > within && within < MAX_START && !docs.length) throw new Error("Open Archives: Trefferzahl ohne Einträge (Schnittstelle geändert?)");
      if (!shown.length && found > within && within < MAX_START) shown = docs;
      total += found;
    }
    // "Goldschmidt Frankfurt", as the other sources take it: nobody has that name, so the town is the place of birth.
    const words = queryWords(q.name ?? "");
    const town = words.at(-1)!;
    if (!total && !place && words.length > 1 && PLACES[town.toLowerCase()]) {
      await new Promise((done) => setTimeout(done, PAUSE_MS));
      return openarchievenAdapter.search({ ...q, name: words.slice(0, -1).join(" "), place: town }, ctx);
    }
    let note = place ? `geboren in ${places.join(", ")}` : undefined;
    if (!place && !offset && total > perPage) {
      await new Promise((done) => setTimeout(done, PAUSE_MS));
      const born = await ask({ name: forms[0]! + years, birthplace: "Frankfurt am Main", number_show: "1" }, ctx.signal);
      note = `davon in Frankfurt am Main geboren: ${born.total}${born.total ? ", mit --ort Frankfurt" : ""}`;
    }
    const next = offset + shown.length;
    return {
      records: shown.map(hitRecord),
      total,
      cursor: shown.length && next < total && next < MAX_START ? String(next) : undefined,
      note,
    };
  },
};
