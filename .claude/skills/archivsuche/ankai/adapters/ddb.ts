import { fetchText } from "../lib/http.ts";
import { tokenize } from "../lib/relevance.ts";
import { excerpt } from "../lib/text.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

/**
 * The Deutsche Digitale Bibliothek's search interface (version 2), open without a key, metadata
 * CC0. Not the DDB as a whole, which the owner took out on 2026-12-19, but chosen houses that
 * cannot be searched themselves or are not searched here yet (owner, 2027-01-01). First of all the
 * Deutsches Historisches Museum: its own database bars every program in `robots.txt`, while the
 * museum delivers the same objects to the DDB.
 */
const API = "https://api.deutsche-digitale-bibliothek.de/2/search/index/search/select";
export const DDB_SITE = "https://www.deutsche-digitale-bibliothek.de";

export const DHM = ["Stiftung Deutsches Historisches Museum"];

/** Archives this search does not ask directly. Hessen, Niedersachsen, Schleswig-Holstein and Rheinland-Pfalz are. */
export const ARCHIVES = [
  "Bundesarchiv",
  "Geheimes Staatsarchiv Preußischer Kulturbesitz",
  "Landesarchiv Baden-Württemberg",
  "Archive in NRW",
  "Landesarchiv Berlin",
  "Brandenburgisches Landeshauptarchiv",
  "Sächsisches Staatsarchiv",
  "Landesarchiv Sachsen-Anhalt",
  "Landesarchiv Thüringen – Hauptstaatsarchiv Weimar",
  "Landesarchiv Thüringen – Staatsarchiv Meiningen",
  "Staatsarchiv der Freien und Hansestadt Hamburg",
  "Bayerisches Hauptstaatsarchiv",
  "Staatsarchiv Amberg",
  "Staatsarchiv Augsburg",
  "Staatsarchiv Bamberg",
  "Staatsarchiv Coburg",
  "Staatsarchiv Kitzingen",
  "Staatsarchiv Landshut",
  "Staatsarchiv München",
  "Staatsarchiv Nürnberg",
  "Stadt- und Stiftsarchiv Aschaffenburg",
  "Stadtarchiv Fürth",
  "Stadtarchiv Karlsruhe",
  "Stadtarchiv Mainz",
  "Stadtarchiv Nürnberg",
  "Stadtarchiv Worms",
  "MARCHIVUM Mannheim",
  "Akademie der Künste, Archiv",
  "Gedenkstätte Buchenwald",
];

export const MUSEUMS = [
  "Germanisches Nationalmuseum",
  "Museum Wiesbaden",
  "Staatliche Museen zu Berlin",
  "Stiftung Stadtmuseum Berlin",
  "Berlinische Galerie - Museum für Moderne Kunst",
  "FHXB Friedrichshain-Kreuzberg Museum",
  "Stiftung Deutsches Technikmuseum Berlin",
  "Werkbundarchiv - Museum der Dinge",
  "Staatliche Kunstsammlungen Dresden",
  "Museum für Kunst und Gewerbe Hamburg",
  "Bayerisches Nationalmuseum",
  "Münchner Stadtmuseum",
  "Badisches Landesmuseum Karlsruhe",
  "Landesmuseum Württemberg",
  "TECHNOSEUM Landesmuseum für Technik und Arbeit in Mannheim",
  "Reiss-Engelhorn-Museen",
  "LWL-Museum für Kunst und Kultur - Westfälisches Landesmuseum für Kunst und Kulturgeschichte",
  "Herzog Anton Ulrich-Museum",
  "Digitaler Portraitindex druckgraphischer Bildnisse der Frühen Neuzeit",
];

export interface DdbDoc {
  id: string;
  label?: string[];
  provider?: string[];
  dataprovider_fct?: string[];
  /** The entry's text, one value per line of the object page. */
  view?: string[];
  description?: string[];
  affiliate?: string[];
  keywords?: string[];
  place?: string[];
  license?: string[];
  preview_store?: string;
  apd_reference_number?: string[];
  apd_context?: string;
  apd_document_type?: string[];
  objecttype?: string[];
}

interface DdbAnswer {
  response?: { numFound: number; docs: DdbDoc[] };
  facet_counts?: { facet_fields?: Record<string, (string | number)[]> };
}

const FIELDS =
  "id,label,provider,dataprovider_fct,view,description,affiliate,keywords,place,license,preview_store,apd_reference_number,apd_context,apd_document_type,objecttype";

const clean = (text: string) => decodeEntities(text.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const list = (values: string[] | undefined) => [...new Set((values ?? []).map(clean))].filter(Boolean).join("; ") || undefined;

/** Every word must occur. Only letters and digits get through, so nothing of the query is read as Solr syntax. */
export function ddbQuery(name: string): string | undefined {
  const words = name.match(/[\p{L}\p{N}]+/gu)?.filter((w) => w.length > 1) ?? [];
  return words.length ? words.map((w) => `"${w}"`).join(" AND ") : undefined;
}

async function ask(params: Record<string, string>, signal: AbortSignal): Promise<Required<Pick<DdbAnswer, "response">> & DdbAnswer> {
  const url = `${API}?${new URLSearchParams({ ...params, wt: "json" })}`;
  const answer = JSON.parse(await fetchText(url, signal)) as DdbAnswer;
  if (typeof answer.response?.numFound !== "number" || !Array.isArray(answer.response.docs)) {
    throw new Error("Deutsche Digitale Bibliothek: Antwort ohne Trefferliste (Aufbau geändert?)");
  }
  return answer as Required<Pick<DdbAnswer, "response">> & DdbAnswer;
}

/** "Oppenheimer, Edgar": files about one person are titled like this in the archives. */
const PERSON = /^\p{Lu}[\p{L}'’-]+(?: \p{Lu}[\p{L}'’-]+)?, (?:Dr\. )?\p{Lu}[\p{L}.'’ -]+(?:,? geb\. \p{Lu}[\p{L}'’-]+)?$/u;
/** A line that is nothing but a date or a period: "1959-1965", "04.1926", "um 1900". */
const DATE = /^(?:\(?(?:um|ca\.|vor|nach|o\. ?D\.)\s*)?\(?(?:\d{1,2}\.\s?){0,2}\d{4}\)?(?:\s*[-–/]\s*\(?(?:\d{1,2}\.\s?){0,2}\d{4}\)?)*$/;

export function ddbRecord(source: string, doc: DdbDoc, name: string): ArchiveRecord {
  const view = (doc.view ?? []).map(clean).filter(Boolean);
  const title = clean(doc.label?.[0] ?? "") || "ohne Titel";
  const wanted = tokenize(name);
  const inTitle = tokenize(title);
  const isPerson = PERSON.test(title) && wanted.every((w) => inTitle.includes(w));
  const labelled = (label: RegExp) => view.map((v) => label.exec(v)?.[1]?.trim()).find(Boolean);
  const birth = labelled(/^Geburtsdatum:\s*(.+)$/);
  const death = labelled(/^Sterbedatum:\s*(.+)$/);
  const birthPlace = labelled(/^Geburtsort:\s*(.+)$/);

  // Museums have no field for the inventory number; it is the last line, where there is one.
  const last = view.at(-1);
  const inventory = last && last.length < 60 && /\d/.test(last) && !/^\p{L}+: |^https?:/u.test(last) ? last : undefined;
  const reference = list(doc.apd_reference_number) ?? (doc.apd_context ? undefined : inventory);
  const numbers = doc.apd_reference_number?.map(clean).filter(Boolean) ?? (reference ? [reference] : []);
  // The view repeats title, call number, period and holding; what is left is the entry's own text.
  const known = new Set([title, reference, doc.apd_context && clean(doc.apd_context), ...(doc.apd_document_type ?? []), ...(doc.keywords ?? []), ...(doc.place ?? [])]);
  const own = view.filter((v) => !known.has(v) && !DATE.test(v) && !/^(?:https?:|Es gelten die Nutzungsbedingungen|Herstellung$|(?:Geburts|Sterbe)(?:datum|ort):)/.test(v) && !numbers.some((n) => v.includes(n)));
  const text = list(doc.description) ?? (own.join(" · ") || undefined);
  const facts: [string, string | undefined][] = [
    ["Bestand", doc.apd_context && clean(doc.apd_context)],
    ["Beteiligt", list(doc.affiliate)],
    ["Schlagworte", doc.apd_context ? undefined : list(doc.keywords)],
    ["Ort", list(doc.place)],
    ["Beim Archiv", view.find((v) => /^https?:\/\/\S+$/.test(v))],
  ];
  const thumbnail = /<thumbnail href="([\w-]{36})"/.exec(doc.preview_store ?? "")?.[1];
  return {
    source,
    sourceId: doc.id,
    title,
    personName: isPerson ? title : undefined,
    role: "unknown",
    birth: birth || birthPlace ? { date: birth, place: birthPlace } : undefined,
    death: death ? { date: death } : undefined,
    date: view.find((v) => DATE.test(v)),
    documentType: list(doc.apd_document_type ?? doc.objecttype),
    holdingInstitution: list(doc.dataprovider_fct) ?? doc.provider?.at(-1),
    reference,
    landingUrl: `${DDB_SITE}/item/${doc.id}`,
    preview: text ? excerpt(text, 400) : undefined,
    facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    image: thumbnail
      ? { url: `https://iiif.deutsche-digitale-bibliothek.de/image/2/${thumbnail}/full/!800,600/0/default.jpg`, rights: doc.license?.[0] }
      : undefined,
  };
}

/** The whole entry for reading. */
export async function ddbText(id: string, signal: AbortSignal): Promise<{ title?: string; text: string }> {
  const { response } = await ask({ q: `id:"${id}"`, rows: "1", fl: FIELDS }, signal);
  const doc = response.docs[0];
  if (!doc) throw new Error("Deutsche Digitale Bibliothek: zu dieser Adresse gibt es keinen Eintrag in der Schnittstelle.");
  const lines = [list(doc.dataprovider_fct), ...(doc.view ?? []), ...(doc.description ?? [])].map((l) => clean(l ?? "")).filter(Boolean);
  return { title: clean(doc.label?.[0] ?? "") || undefined, text: [...new Set(lines)].join("\n") };
}

function createDdbAdapter(id: string, label: string, houses: string[]): ArchiveAdapter {
  const filter = `provider_fct:(${houses.map((h) => `"${h}"`).join(" OR ")})`;
  return {
    id,
    label,
    role: "records",
    async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
      const name = (q.name ?? "").trim();
      const query = ddbQuery(name);
      if (!query) return { records: [] };
      const offset = Number(q.cursor) || 0;
      const { response, facet_counts } = await ask(
        {
          q: query,
          fq: filter,
          fl: FIELDS,
          start: String(offset),
          rows: String(q.limit),
          ...(houses.length > 1 ? { facet: "true", "facet.field": "dataprovider_fct", "facet.limit": "6", "facet.mincount": "1" } : {}),
        },
        ctx.signal,
      );
      const next = offset + response.docs.length;
      const counts = facet_counts?.facet_fields?.dataprovider_fct ?? [];
      const perHouse = counts.flatMap((house, i) => (i % 2 ? [] : [`${house} ${counts[i + 1]}`]));
      return {
        records: response.docs.map((doc) => ddbRecord(id, doc, name)),
        total: response.numFound,
        cursor: response.docs.length && next < response.numFound ? String(next) : undefined,
        note: perHouse.length ? `die meisten: ${perHouse.join(", ")}` : undefined,
      };
    },
  };
}

export const dhmAdapter = createDdbAdapter("dhm", "Deutsches Historisches Museum, Berlin", DHM);
export const ddbArchivesAdapter = createDdbAdapter("ddb-archive", "Bundesarchiv, Landes- und Stadtarchive (über die DDB)", ARCHIVES);
export const ddbMuseumsAdapter = createDdbAdapter("ddb-museen", "Museen in Nürnberg, Wiesbaden, Berlin, Dresden u. a. (über die DDB)", MUSEUMS);
