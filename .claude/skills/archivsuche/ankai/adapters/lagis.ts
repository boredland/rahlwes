import { USER_AGENT } from "../lib/http.ts";
import { takeTurns } from "../lib/take-turns.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const LAGIS_SITE = "https://lagis.hessen.de";
/** The new site's own data interface; unlike the pages it has no bot check in front. */
const API = "https://www.lagis-hessen.de/de/api";
const PAGE_SIZE = 25;
/** The server drops connections when more than two requests run at once (2027-01-01). */
const CONCURRENCY = 2;
const RETRY_MS = 1500;

interface LagisModule {
  /** Short name in the interface. */
  db: string;
  /** Path of the module on the site. */
  path: string;
  label: string;
}

/** The modules about people; field names and maps would bury them under any common surname. */
export const LAGIS_MODULES: LagisModule[] = [
  { db: "bio", path: "personen/hessische-biografie", label: "Hessische Biografie" },
  { db: "juf", path: "personen/juedische-grabstaetten", label: "Jüdische Grabstätten" },
  { db: "ha", path: "personen/hessische-auswanderer", label: "Hessische Auswanderer" },
  { db: "qjg", path: "quellen-und-materialien/quellen-zur-juedischen-geschichte", label: "Quellen zur jüdischen Geschichte" },
];

interface LagisHit {
  id: number | string;
  title?: string;
  subTitle?: string | number | null;
  location?: string | null;
  specs?: string | null;
  thumbnail?: { url?: string } | null;
}

interface LagisList {
  context?: { numHits?: number };
  results?: LagisHit[];
}

async function lagisJson<T>(path: string, params: Record<string, string>, signal: AbortSignal): Promise<T> {
  const url = new URL(`${API}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const get = () => fetch(url, { signal, headers: { "user-agent": USER_AGENT, accept: "application/json" } });
  const res = await get().catch(async (error) => {
    if (signal.aborted) throw error;
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    return get();
  });
  if (!res.ok) throw new Error(`lagis-hessen.de/de/api/${path} -> HTTP ${res.status}`);
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`LAGIS: ${path} antwortete nicht mit JSON`);
  }
}

const known = (value: string | number | null | undefined) => {
  const text = value === null || value === undefined ? "" : decodeEntities(String(value)).trim();
  return /^\[.*\]$/.test(text) ? "" : text; // "[ohne Angabe]", "[ohne Zuordnung]"
};

async function inPairs<T>(jobs: (() => Promise<T>)[]): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < jobs.length; i += CONCURRENCY) out.push(...(await Promise.all(jobs.slice(i, i + CONCURRENCY).map((job) => job()))));
  return out;
}

/**
 * LAGIS, the historical information system of Hessen: biographies, Jewish graves with their
 * inscriptions, emigrants and sources on Jewish history. Read through the JSON interface the
 * site's own pages call (`gsearch/sn/<module>?suchbegriff=…`); its robots.txt allows everything
 * there. The search folds umlauts and wants every word. The modules have no common ranking, so
 * their hits are taken in turn.
 */
export const lagisAdapter: ArchiveAdapter = {
  id: "lagis",
  label: "LAGIS Hessen (Biografie, jüdische Grabstätten, Auswanderer, Quellen)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").replace(/,/g, " ").replace(/\s+/g, " ").trim();
    if (!term) return { records: [] };
    const offset = Number(q.cursor) || 0;
    const load = async (module: LagisModule, page: number) => {
      const list = await lagisJson<LagisList>(
        `gsearch/sn/${module.db}`,
        { suchbegriff: term, seite: String(page), datensaetze: String(PAGE_SIZE) },
        ctx.signal,
      );
      if (!Array.isArray(list.results) || typeof list.context?.numHits !== "number") {
        throw new Error(`LAGIS: ${module.label} ohne Trefferliste (Schnittstelle geändert?)`);
      }
      return { results: list.results, total: list.context.numHits };
    };

    const pages = new Map<string, LagisHit[]>();
    const first = await inPairs(LAGIS_MODULES.map((module) => () => load(module, 1)));
    first.forEach((list, m) => pages.set(`${m}/1`, list.results));

    const counts = first.map((list) => list.total);
    const wanted = takeTurns(counts, offset, q.limit).map((w) => ({ ...w, page: Math.floor(w.index / PAGE_SIZE) + 1 }));
    const missing = [...new Set(wanted.map((w) => `${w.bucket}/${w.page}`))].filter((key) => !pages.has(key));
    await inPairs(
      missing.map((key) => async () => {
        const [m, page] = key.split("/").map(Number) as [number, number];
        pages.set(key, (await load(LAGIS_MODULES[m]!, page)).results);
      }),
    );

    const total = counts.reduce((sum, n) => sum + n, 0);
    const next = offset + wanted.length;
    const found = LAGIS_MODULES.flatMap((module, m) => (counts[m] ? [`${module.label} ${counts[m]}`] : []));
    return {
      records: wanted.flatMap((w) => {
        const hit = pages.get(`${w.bucket}/${w.page}`)?.[w.index % PAGE_SIZE];
        return hit ? [lagisRecord(hit, LAGIS_MODULES[w.bucket]!)] : [];
      }),
      total,
      cursor: wanted.length && next < total ? String(next) : undefined,
      note: found.length > 1 ? found.join(", ") : undefined,
    };
  },
};

function lagisRecord(hit: LagisHit, module: LagisModule): ArchiveRecord {
  const title = known(hit.title) || `Eintrag ${hit.id}`;
  const sub = known(hit.subTitle);
  const isPerson = module.db === "bio";
  const specs = known(hit.specs);
  return {
    source: "lagis",
    sourceId: `${module.db}_${hit.id}`,
    title,
    personName: isPerson ? title : undefined,
    role: "unknown",
    date: isPerson ? sub || undefined : undefined,
    documentType: module.label,
    holdingInstitution: "Hessisches Institut für Landesgeschichte",
    reference: module.db === "qjg" ? sub || undefined : undefined,
    landingUrl: `${LAGIS_SITE}/de/${module.path}/alle-eintraege/${hit.id}`,
    facts: specs ? [{ label: "Grabstein", value: specs }] : undefined,
    image: hit.thumbnail?.url ? { url: new URL(hit.thumbnail.url, "https://www.lagis-hessen.de").toString() } : undefined,
  };
}

interface LagisSection {
  metadata?: { hasData?: boolean };
  cols?: Record<string, unknown>;
  object?: unknown;
}

interface LagisEntry {
  title?: string;
  headFields?: { label?: string; specs?: { value?: string }[] }[];
  recordData?: Record<string, LagisSection>;
}

const plain = (html: string) =>
  decodeEntities(html.replace(/<(?:br|\/li|\/p)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " "))
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

/** One entry as text. Index entries and links to other modules repeat or lead away; left out. */
export async function lagisEntry(slug: string, id: string, signal: AbortSignal): Promise<{ title?: string; text: string }> {
  const entry = await lagisJson<LagisEntry>(`idrecng/sn/${slug}/id/${id}`, {}, signal);
  const lines: string[] = [];
  const add = (label: string, value: unknown) => {
    const text = typeof value === "string" || typeof value === "number" ? plain(String(value)) : "";
    if (text && !/^\[.*\]$/.test(text)) lines.push(`${label}: ${text}`);
  };
  for (const field of entry.headFields ?? []) {
    if (field.label && !/Karten|Lageplan/.test(field.label)) add(field.label, (field.specs ?? []).map((s) => s.value ?? "").join("; "));
  }
  for (const [name, section] of Object.entries(entry.recordData ?? {})) {
    if (!section?.metadata?.hasData || name === "Siehe auch" || name === "Indizes") continue;
    const before = lines.length;
    for (const [label, value] of Object.entries(section.cols ?? {})) add(label, value);
    if (Array.isArray(section.object)) {
      for (const item of section.object as { title?: string; specs?: { title?: string; value?: string }[] }[]) {
        if (item?.title) lines.push(plain(item.title));
        for (const spec of item?.specs ?? []) add(spec.title ?? "", spec.value);
      }
    }
    if (lines.length > before) lines.splice(before, 0, `\n${name}`);
  }
  if (!lines.length) throw new Error("LAGIS: Eintrag ohne lesbare Angaben.");
  return { title: entry.title ? plain(entry.title) : undefined, text: lines.join("\n").trim() };
}
