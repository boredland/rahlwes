import { fold } from "../lib/french-search.ts";
import { queryWords, wordings } from "../lib/fts.ts";
import { USER_AGENT } from "../lib/http.ts";
import { passagesOf } from "../lib/passages.ts";
import { availability, clean, mapPnx, type PnxDoc, type PnxResponse } from "../lib/primo.ts";
import { excerpt } from "../lib/text.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const CJH_HOSTS = ["search.cjh.org", "links.cjh.org"];
const BASE = "https://search.cjh.org/primo_library/libweb/webservices/rest";
const HEADERS = { "user-agent": USER_AGENT, accept: "application/json" };

/** The free, anonymous token the search page fetches for every visitor. */
export async function guestToken(view: string, signal: AbortSignal): Promise<string> {
  const res = await fetch(`${BASE}/v1/guestJwt/CJH?isGuest=true&lang=en_US&targetUrl=x&viewId=${view}`, { headers: HEADERS, signal });
  if (!res.ok) throw new Error(`Center for Jewish History: Gastzugang, HTTP ${res.status}`);
  return (await res.text()).replace(/"/g, "").trim();
}

const HOUSES: Record<string, string> = {
  LBI: "Leo Baeck Institute",
  YIVO: "YIVO Institute for Jewish Research",
  AJHS: "American Jewish Historical Society",
  YUM: "Yeshiva University Museum",
  ASF: "American Sephardi Federation",
};
const TYPES: Record<string, string> = { "archival materials": "Archivbestand", vm: "Bild oder Objekt", book: "Buch", serial: "Zeitschrift" };
/** The same three in the counts beside the result list. */
const KINDS: [string, string][] = [["mxs", "Archivbestände"], ["vms", "Bilder und Objekte"], ["bks", "Bücher"]];

interface CjhResponse extends PnxResponse {
  facets?: { name: string; values: { value: string; count: number }[] }[];
}

/**
 * The name as a phrase, given name first and surname first, in each spelling. Without the quotes it finds "Der reizende Adrian" for two
 * people named Hans and Müller. The catalogue reads "Müller, Hans" as "Müller Hans".
 */
export function cjhQuery(name: string): string {
  const [before, after] = name.split(",");
  const surname = queryWords(before ?? "");
  const given = queryWords(after ?? "");
  if (!given.length) given.push(...surname.splice(0, surname.length - 1));
  const orders = [[...given, ...surname], [...surname, ...given]].map((w) => w.join(" "));
  return [...new Set(orders.flatMap(wordings))].map((w, i, all) => `any,contains,"${w}",${i < all.length - 1 ? "OR" : "AND"}`).join(";");
}

const values = (doc: PnxDoc, field: string) => (doc.pnx.display?.[field] ?? []).map(clean).filter((v) => v !== undefined);
/** "Merton, Richard -- 1881-1960" */
const subjects = (doc: PnxDoc) => values(doc, "subject").map((s) => s.replace(/,? -- (?=\d)/, ", "));
const housesOf = (doc: PnxDoc) => [...new Set(values(doc, "lds01"))].map((h) => HOUSES[h] ?? h);

/** Links to the digitized item or the finding aid; searches inside the catalogue and the library systems stay out. */
function linksOf(doc: PnxDoc): { label: string; url: string }[] {
  const found = new Map<string, string>();
  for (const field of ["linktorsrc", "linktofa"]) {
    for (const raw of doc.pnx.links?.[field] ?? []) {
      const url = /\$\$Uz?[^$]*?(https?:\/\/[^\s$]+)/.exec(raw)?.[1] ?? /\$\$u(https?:\/\/[^\s$]+)/.exec(raw)?.[1];
      if (url) found.set(url, field === "linktofa" || /finding aid/i.test(raw) ? "Findbuch" : "Digitalisat");
    }
  }
  return [...found].map(([url, label]) => ({ label, url }));
}

const entryUrl = (id: string) => `https://search.cjh.org/primo-explore/fulldisplay?docid=${encodeURIComponent(id)}&context=L&vid=CJH&tab=default_tab`;

export function cjhRecord(doc: PnxDoc, wanted: string[]): ArchiveRecord | undefined {
  const house = housesOf(doc).join("; ") || "Center for Jewish History";
  const record = mapPnx(doc, {
    source: "cjh",
    holdingInstitution: availability(doc).collection ? `${house}, ${availability(doc).collection}` : house,
    reference: (d) => d.pnx.display?.lds03?.join(", ") || availability(d).shelfmark,
    landingUrl: (_d, id) => entryUrl(id),
  });
  if (!record) return undefined;
  const has = (text: string) => passagesOf(text, wanted, 1)[0];
  const text = [...values(doc, "description"), ...values(doc, "lds02")].join(" ");
  const named = [...new Set([...values(doc, "creator"), ...values(doc, "contributor"), ...subjects(doc)])].filter(has);
  const inTitle = has(`${record.title} ${values(doc, "title")[0]}`) !== undefined;
  const passage = inTitle ? undefined : has(text);
  const links = linksOf(doc);
  const facts: [string, string | undefined][] = [
    ["Genannt als", named.slice(0, 4).join("; ")],
    ["Fundstelle (Beschreibung)", passage],
    ["Teil von", values(doc, "ispartof").join("; ")],
    ["Umfang", values(doc, "format").join("; ")],
    ["Orte und Themen", excerpt(subjects(doc).filter((s) => !named.includes(s)).join("; "), 220)],
    ...(["Digitalisat", "Findbuch"] as const).map((label): [string, string | undefined] => [label, links.find((l) => l.label === label)?.url]),
  ];
  return {
    ...record,
    documentType: TYPES[record.documentType ?? ""] ?? record.documentType,
    preview: excerpt(text, 400) || undefined,
    facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    matchedIn: inTitle || named.length ? undefined : "details",
  };
}

/** One entry of the catalogue with all its notes. */
export async function cjhText(url: URL, signal: AbortSignal): Promise<{ title?: string; text: string }> {
  const id = url.searchParams.get("docid") ?? /^\/primo\/\w+\/(\w+)$/.exec(url.pathname)?.[1];
  if (!id || !/^\w+$/.test(id)) throw new Error("Center for Jewish History: die Adresse zeigt auf keinen Eintrag (…/fulldisplay?docid=CJH_ALEPH000194643).");
  const token = await guestToken("CJH", signal);
  const res = await fetch(`${BASE}/primo-explore/v1/pnxs/L/${id}?vid=CJH&lang=en_US&inst=CJH`, { headers: { ...HEADERS, authorization: `Bearer ${token}` }, signal });
  if (!res.ok) throw new Error(`Center for Jewish History: HTTP ${res.status}`);
  const doc = (await res.json()) as PnxDoc;
  if (!doc.pnx?.display?.title) throw new Error(`Center for Jewish History: zu ${id} gibt es keinen Eintrag.`);
  const type = values(doc, "type")[0];
  const lines: [string, string[]][] = [
    ["Haus", housesOf(doc)],
    ["Signatur", values(doc, "lds03")],
    ["Art", type ? [TYPES[type] ?? type] : []],
    ["Datierung", values(doc, "creationdate")],
    ["Urheber", [...values(doc, "creator"), ...values(doc, "contributor")]],
    ["Teil von", values(doc, "ispartof")],
    ["Erschienen", values(doc, "publisher")],
    ["Umfang", values(doc, "format")],
    ["Zur Person oder Familie", values(doc, "lds02")],
    ["Inhalt", values(doc, "description")],
    ["Anmerkungen", ["lds06", "lds07", "lds12", "lds31"].flatMap((f) => values(doc, f))],
    ["Personen, Orte, Themen", subjects(doc)],
    ["Zugang und Nutzung", values(doc, "lds10")],
    ...linksOf(doc).map((l): [string, string[]] => [l.label, [l.url]]),
  ];
  return { title: values(doc, "title")[0], text: lines.flatMap(([label, v]) => (v.length ? [`${label}: ${v.join("; ")}`] : [])).join("\n") };
}

/**
 * The common catalogue of the Center for Jewish History, New York: the whole Leo Baeck Institute, of which `digibaeck` shows only what
 * is digitized, and its four partners. `robots.txt` bars it; the owner allowed one result page per search on 2027-01-01. The finding
 * aids on archives.cjh.org stand behind a browser check and are only linked.
 */
export const cjhAdapter: ArchiveAdapter = {
  id: "cjh",
  label: "Center for Jewish History, New York (Leo Baeck Institute, YIVO u. a.)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const wanted = queryWords(q.name ?? "").map(fold);
    if (!wanted.length) return { records: [] };
    const token = await guestToken("CJH", ctx.signal);
    const offset = Number(q.cursor) || 0;
    const house = Object.keys(HOUSES).find((h) => h === q.archive?.trim().toUpperCase());
    const params = new URLSearchParams({
      inst: "CJH", vid: "CJH", scope: "CJH_SCOPE", tab: "default_tab", lang: "en_US",
      q: cjhQuery(q.name!),
      ...(house ? { qInclude: `facet_library,exact,${house}` } : {}),
      limit: String(q.limit), offset: String(offset),
      sort: "rank", skipDelivery: "Y", pcAvailability: "true", getMore: "0",
    });
    const res = await fetch(`${BASE}/primo-explore/v1/pnxs?${params}`, { headers: { ...HEADERS, authorization: `Bearer ${token}` }, signal: ctx.signal });
    if (!res.ok) throw new Error(`Center for Jewish History: HTTP ${res.status}`);
    const data = (await res.json()) as CjhResponse;
    const total = data.info?.total;
    if (typeof total !== "number") throw new Error("Center for Jewish History: Antwort ohne Trefferzahl (Aufbau geändert?)");
    // For some names a page repeats the last record of the one before ("Oppenheimer"), for others not ("Frank"). Skipping one would lose
    // a record in the second case.
    const next = offset + (data.docs?.length ?? 0);
    const counts = (name: string) => new Map(data.facets?.find((f) => f.name === name)?.values.map((v) => [v.value, v.count]));
    const [houses, kinds] = [counts("library"), counts("rtype")];
    return {
      records: (data.docs ?? []).flatMap((d) => cjhRecord(d, wanted) ?? []),
      total,
      cursor: data.docs?.length && next < total ? String(next) : undefined,
      note: [
        // The phrase misses "Merton, Richard Moritz", and nothing in the answer says so.
        total === 0 && wanted.length > 1 ? "gesucht als feste Wortfolge, vorwärts und rückwärts; bei weiteren Vornamen den Nachnamen allein suchen" : "",
        KINDS.flatMap(([k, label]) => (kinds.has(k) ? [`${label} ${kinds.get(k)}`] : [])).join(", "),
        house ? `nur ${HOUSES[house]}` : [...houses].sort((a, b) => b[1] - a[1]).map(([h, n]) => `${h} ${n}`).join(", "),
      ].filter(Boolean).join("; ") || undefined,
    };
  },
};
