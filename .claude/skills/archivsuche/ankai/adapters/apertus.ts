import { USER_AGENT } from "../lib/http.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const APERTUS_SITE = "https://apertus.rlp.de";
const CONCURRENCY = 3;

/** VE: archival units, AW: the emigrants' database, BE: whole holdings. In display order. */
const KINDS = ["VE", "AW", "BE"] as const;
type Kind = (typeof KINDS)[number];

const ARCHIVES: Record<string, string> = {
  LHAKO: "Landeshauptarchiv Koblenz",
  LASP: "Landesarchiv Speyer",
  StaNR: "Stadtarchiv Neuwied",
  PStA: "Personenstandsarchiv Rheinland-Pfalz",
};

export interface Bucket {
  archive: string;
  kind: Kind;
  count: number;
}

const clean = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** APERTUS answers in ISO-8859-1; `Response.text()` would read it as UTF-8. */
export async function apertusPost(path: string, form: Record<string, string>, signal: AbortSignal): Promise<string> {
  const res = await fetch(`${APERTUS_SITE}/${path}`, {
    method: "POST",
    signal,
    headers: { "user-agent": USER_AGENT, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
  });
  if (!res.ok) throw new Error(`apertus.rlp.de/${path} -> HTTP ${res.status}`);
  return new TextDecoder("windows-1252").decode(await res.arrayBuffer());
}

/**
 * Several words are joined with OR there ("Ernst Oppenheimer" finds every Ernst), so they are
 * sent with AND; "Müller" and "Mueller" are different words to it, so both spellings are asked for.
 */
export function apertusQuery(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s.'-]/gu, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  return words
    .map((w) => {
      const plain = w
        .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue")
        .replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue")
        .replace(/ß/g, "ss");
      // Lower case, so that a word "and" or "or" in the name is not read as an operator.
      const word = /^(AND|OR|NOT)$/.test(w) ? w.toLowerCase() : w;
      return plain === w ? word : `(${w} OR ${plain})`;
    })
    .join(" AND ");
}

/** The overview lists, per archive, how many hits of each kind there are. */
export function parseBuckets(html: string): Bucket[] {
  const buckets: Bucket[] = [];
  for (const m of html.matchAll(/<span class='to'>[^<(]*\((\d+)\)\s*<\/span><\/button>\s*<div id=([A-Za-z]+?)(VE|AW|BE) data-panel=/g)) {
    buckets.push({ archive: m[2]!, kind: m[3] as Kind, count: Number(m[1]) });
  }
  if (!buckets.length && !/Keine Ergebnisse f/.test(html)) {
    throw new Error("APERTUS: Trefferübersicht ohne Zahlen (Aufbau geändert?)");
  }
  return buckets.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}

/**
 * The hits come per archive and kind, without a common ranking. Taking them in turn keeps
 * Speyer and the emigrants visible behind thousands of hits from Koblenz. Returns the bucket
 * index of each position in [offset, offset + limit) and its rank within that bucket.
 */
export function takeTurns(counts: number[], offset: number, limit: number): { bucket: number; index: number }[] {
  const out: { bucket: number; index: number }[] = [];
  let position = 0;
  for (let index = 0; out.length < limit && counts.some((c) => c > index); index++) {
    for (let bucket = 0; bucket < counts.length && out.length < limit; bucket++) {
      if (counts[bucket]! <= index) continue;
      if (position++ >= offset) out.push({ bucket, index });
    }
  }
  return out;
}

export function parseApertusHits(html: string, bucket: Bucket): ArchiveRecord[] {
  return html
    .split(/<div class='thead'>/)
    .slice(1)
    .flatMap((block) => {
      const id = /value="?([0-9a-f]{8}-[0-9a-f-]{27})/.exec(block)?.[1];
      if (!id) return [];
      const head = /<div class='tclickhead'[^>]*>\s*([\s\S]*?)<span[^>]*>([\s\S]*?)<\/span><\/br>([\s\S]*?)<\/div>/.exec(block);
      const lines = [...block.matchAll(/<div class=(?:'simplelist'|1)([^>]*)>([\s\S]*?)<\/div>/g)];
      // Bold lines are the title; some photographs have the owner of the original above it.
      const bold = lines.filter((m) => /bold/.test(m[1]!)).map((m) => clean(m[2]!));
      const title = bold.at(-1);
      const second = clean(lines.find((m) => !/bold/.test(m[1]!))?.[2] ?? "");
      const facts: { label: string; value: string }[] = [];
      if (bold.length > 1) facts.push({ label: "Vorlage", value: bold[0]! });
      if (/pdf_s\.png/.test(block)) facts.push({ label: "Digitalisat", value: "online" });
      const archive = head ? clean(head[1]!) : (ARCHIVES[bucket.archive] ?? bucket.archive);
      const emigrant = bucket.kind === "AW";
      return [
        {
          source: "apertus",
          sourceId: id,
          title: title || undefined,
          personName: emigrant ? title || undefined : undefined,
          role: "unknown",
          date: bucket.kind === "BE" ? undefined : second || undefined,
          documentType: emigrant ? "Auswandererdatenbank" : head ? clean(head[2]!) : undefined,
          holdingInstitution: archive,
          reference: head ? clean(head[3]!) : undefined,
          landingUrl: `${APERTUS_SITE}/index.php?PLINK=1&ID=${id}`,
          preview: bucket.kind === "BE" ? second || undefined : undefined,
          facts: facts.length ? facts : undefined,
        } satisfies ArchiveRecord,
      ];
    });
}

/**
 * APERTUS, the state archives of Rheinland-Pfalz (Koblenz, Speyer, the Personenstandsarchiv and
 * the Stadtarchiv Neuwied). No API; these are the two requests its own result page sends:
 * `queryfacet.php` for the numbers per archive and kind, `queryOneExt.php` for the rows
 * (an empty `bestand` returns all holdings of an archive at once). No bot check, no session.
 * Archival material still under a protection period is not in it at all, says its help page.
 */
export const apertusAdapter: ArchiveAdapter = {
  id: "apertus",
  label: "APERTUS (RP)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const query = apertusQuery(q.name ?? "");
    if (!query) return { records: [] };
    const offset = Number(q.cursor) || 0;
    const filters = { query, bestand: "", nummer: "", unum: "", zusatz: "", doc: "", thema: "" };
    const overview = await apertusPost("queryfacet.php", { ...filters, archiv: "", von: "", bis: "", start: "0", rows: "10" }, ctx.signal);
    const buckets = parseBuckets(overview);
    const total = buckets.reduce((sum, b) => sum + b.count, 0);

    const wanted = takeTurns(buckets.map((b) => b.count), offset, q.limit);
    const windows = buckets.flatMap((bucket, i) => {
      const ranks = wanted.filter((w) => w.bucket === i).map((w) => w.index);
      return ranks.length ? [{ i, bucket, start: ranks[0]!, rows: ranks.length }] : [];
    });
    const rows = new Map<string, ArchiveRecord>();
    for (let n = 0; n < windows.length; n += CONCURRENCY) {
      await Promise.all(
        windows.slice(n, n + CONCURRENCY).map(async ({ i, bucket, start, rows: count }) => {
          const html = await apertusPost(
            "queryOneExt.php",
            { ...filters, archiv: bucket.archive, panel: bucket.kind, panelID: "1", range: "", start: String(start), rows: String(count) },
            ctx.signal,
          );
          const hits = parseApertusHits(html, bucket);
          if (!hits.length) throw new Error("APERTUS: Trefferliste ohne lesbare Treffer (Aufbau geändert?)");
          hits.forEach((hit, k) => rows.set(`${i}/${start + k}`, hit));
        }),
      );
    }
    const records = wanted.flatMap((w) => rows.get(`${w.bucket}/${w.index}`) ?? []);
    const next = offset + wanted.length;
    return { records, total, cursor: wanted.length && next < total ? String(next) : undefined };
  },
};
