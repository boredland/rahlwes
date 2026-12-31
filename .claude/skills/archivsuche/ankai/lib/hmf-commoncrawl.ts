import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { decode, type HmfDetails, text } from "./hmf-details.ts";
import type { HmfObject } from "./hmf.ts";
import { HMF_PAGES_DIR, isCoin, isObjectPage, loadedIds, LOCK_FILE, LOG_FILE, pageFile, takeLock, write } from "./hmf-load.ts";

/**
 * The same object pages from Common Crawl, a public archive of its own that is published for
 * bulk use. It holds only part of them, but it is asked first: the Internet Archive blocked this
 * address as suspected bot traffic on 2026-12-30 after some 60 requests. Pages land in the same
 * folder, so the Internet Archive is asked only for what is missing here.
 *
 * Requests go one at a time with a pause. Which pages a crawl holds is read from its published
 * index files, not from the index server: that one splits a long answer into pages without saying
 * so, and for a while it hid half of the copies here (70,291 lines instead of 131,846).
 */
const INDEX_DIR = "hmf-commoncrawl";
/** The collection went online in 2020 at the earliest and was gone by the crawl 2025-51. */
const YEARS = /^CC-MAIN-(?:202[0-5])-/;
/** The museum's own result lists by artist and by department, one JSON line per list read. */
const LISTS_FILE = "listen.jsonl";
const AGENT = { "user-agent": "archivsuche/1.0" };

export interface CrawlCopy {
  url: string;
  status: string;
  timestamp: string;
  filename: string;
  offset: string;
  length: string;
}

/** Newest copy with status 200 per object; the English address only where there is no German one. */
export function crawlCopies(lines: Iterable<string>): Map<string, CrawlCopy> {
  const best = new Map<string, CrawlCopy>();
  const rank = (c: CrawlCopy) => (/\/en\/|language=en/.test(c.url) ? "0" : "1") + c.timestamp;
  for (const line of lines) {
    if (!line.startsWith("{")) continue;
    const copy = JSON.parse(line) as CrawlCopy;
    const id = /\.de\/(?:de\/|en\/)?node\/(\d+)\/?(?:\?language=\w+)?$/.exec(copy.url)?.[1];
    if (!id || copy.status !== "200") continue;
    const known = best.get(id);
    if (!known || rank(copy) > rank(known)) best.set(id, copy);
  }
  return best;
}

const LIST_FILTER = /[?&]field_term_os_(collection|object_artist)_tid=(\d+)/;

/**
 * Newest copy per result list that is narrowed to one artist or one department. Lists by keyword
 * (`…_social_tags=`) look the same but show all 16,419 objects, so that filter did nothing and
 * they are left out, as is the full-text search, which does not say where it found the word.
 */
export function listCopies(lines: Iterable<string>): Map<string, CrawlCopy> {
  const best = new Map<string, CrawlCopy>();
  for (const line of lines) {
    if (!line.includes("/onlinesammlung?")) continue;
    const copy = JSON.parse(line) as CrawlCopy;
    const filter = LIST_FILTER.exec(copy.url);
    if (!filter || copy.status !== "200" || copy.url.includes("combine=")) continue;
    const key = `${filter[1]}=${filter[2]}&page=${/[?&]page=(\d+)/.exec(copy.url)?.[1] ?? 0}`;
    const known = best.get(key);
    if (!known || copy.timestamp > known.timestamp) best.set(key, copy);
  }
  return best;
}

export interface ObjectList {
  field: "collection" | "artist";
  value: string;
  ids: string[];
}

/** What a result list was narrowed to, read off its own form, and the objects on it. */
export function parseList(html: string, url: string): ObjectList | undefined {
  const [, kind, tid] = LIST_FILTER.exec(url) ?? [];
  const select = new RegExp(`<select[^>]*name="field_term_os_${kind}_tid"[^>]*>([\\s\\S]*?)</select>`).exec(html)?.[1];
  const value = text(new RegExp(`value="${tid}" selected="selected">([^<]*)`).exec(select ?? "")?.[1] ?? "");
  const from = html.indexOf("iart_online_sammlung");
  const to = html.indexOf('class="result_count"', from);
  if (!kind || !value || from < 0 || to < 0) return undefined;
  const ids = [...html.slice(from, to).matchAll(/href="[^"]*\/node\/(\d+)[^"]*"/g)].map((m) => m[1]!);
  return { field: kind === "collection" ? "collection" : "artist", value, ids: [...new Set(ids)] };
}

/** The lists sort by family name ("Schütz, Christian Georg d.Ä."); the object pages do not. */
const firstNameFirst = (name: string) => name.replace(/^([^,]+), ([^,]+)$/, "$2 $1");

/** Artist and department per object, from the lists on disk. */
export function listDetails(dataDir: string): Map<string, HmfDetails> {
  const found = new Map<string, HmfDetails>();
  const file = join(dataDir, INDEX_DIR, LISTS_FILE);
  if (!existsSync(file)) return found;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    const { list, url } = JSON.parse(line) as { list?: ObjectList; url: string };
    if (!list || list.value === "Kein Eintrag") continue;
    for (const id of list.ids) {
      const d: HmfDetails = found.get(id) ?? {
        sources: [{ name: "Übersichtsliste der früheren Online-Sammlung (Common Crawl)", url }],
      };
      found.set(id, d);
      if (list.field === "collection") d.collection ??= list.value;
      else {
        const name = list.value.startsWith("Unbekannt") ? "Unbekannt" : firstNameFirst(list.value);
        if (!d.people?.some((p) => p.name === name)) (d.people ??= []).push({ name });
      }
    }
  }
  return found;
}

/** The site's key in the index, host name reversed; `www.` is left out there. */
const SITE_KEY = "de,historisches-museum-frankfurt)/";
const INDEX_FILES = "https://data.commoncrawl.org/cc-index/collections";

type Ranged = (url: string, from: number, to: number) => Promise<{ status: number; body: Uint8Array; total: number }>;

/**
 * Every line of one crawl's index about the site, as JSON. `cluster.idx` lists the first key of
 * each compressed block in order, so a binary search over byte ranges finds the blocks. Undefined
 * when any part did not arrive.
 */
export async function crawlIndex(crawl: string, get: Ranged, window = 60_000): Promise<string[] | undefined> {
  const base = `${INDEX_FILES}/${crawl}/indexes`;
  const utf8 = (bytes: Uint8Array) => Buffer.from(bytes).toString("utf8");
  const head = await get(`${base}/cluster.idx`, 0, 10);
  if (head.status !== 206 || !head.total) return undefined;
  let low = 0;
  let high = head.total;
  while (high - low > window) {
    const middle = Math.floor((low + high) / 2);
    const { status, body } = await get(`${base}/cluster.idx`, middle, middle + 1_500);
    const key = utf8(body).split("\n")[1];
    if (status !== 206 || !key) return undefined;
    if (key < SITE_KEY) low = middle;
    else high = middle;
  }
  // The block before the first match may hold the first lines, and the matches run on past `high`.
  const start = Math.max(0, low - 3_000);
  const { status, body } = await get(`${base}/cluster.idx`, start, Math.min(head.total, high + 400_000) - 1);
  if (status !== 206) return undefined;
  const blocks = utf8(body).split("\n").slice(start ? 1 : 0);
  const lines: string[] = [];
  for (const [i, block] of blocks.entries()) {
    if (!block || (block > SITE_KEY && !block.startsWith(SITE_KEY))) break;
    const next = blocks[i + 1];
    if (next && next < SITE_KEY) continue;
    const [, file, offset, length] = block.split("\t");
    const part = await get(`${base}/${file}`, Number(offset), Number(offset) + Number(length) - 1);
    if (part.status !== 206) return undefined;
    for (const line of gunzipSync(part.body).toString("utf8").split("\n")) {
      if (!line.startsWith(SITE_KEY)) continue;
      const [, timestamp] = line.split(" ", 2);
      lines.push(JSON.stringify({ timestamp, ...JSON.parse(line.slice(line.indexOf("{"))) }));
    }
  }
  return lines;
}

/** The HTML in one gzipped WARC record: WARC headers, HTTP headers, body. */
export function warcBody(record: Uint8Array): string {
  const raw = gunzipSync(record);
  const first = raw.indexOf("\r\n\r\n");
  const second = raw.indexOf("\r\n\r\n", first + 4);
  return first < 0 || second < 0 ? "" : raw.subarray(second + 4).toString("utf8");
}

export interface CrawlOptions {
  minutes?: number;
  ids?: string[];
  coins?: boolean;
  gapMs?: number;
  onProgress?: (line: string) => void;
}

export interface CrawlReport {
  loaded: number;
  /** Result lists read in this run. */
  lists: number;
  failed: number;
  /** Wanted objects no crawl holds. */
  missing: number;
  /** Crawls whose index did not answer. */
  unanswered: string[];
  stopped?: "zeit" | "gedrosselt";
}

export async function loadFromCommonCrawl(dataDir: string, objects: HmfObject[], options: CrawlOptions = {}): Promise<CrawlReport> {
  const gap = options.gapMs ?? 1_000;
  const deadline = Date.now() + (options.minutes ?? 100) * 60_000;
  const pause = () => new Promise<void>((resolve) => setTimeout(resolve, gap));
  const report: CrawlReport = { loaded: 0, lists: 0, failed: 0, missing: 0, unanswered: [] };
  const get = async (url: string, headers: Record<string, string> = {}) => {
    const started = Date.now();
    const res = await fetch(url, { headers: { ...AGENT, ...headers }, signal: AbortSignal.timeout(100_000) }).catch(() => undefined);
    const body = res ? new Uint8Array(await res.arrayBuffer().catch(() => new ArrayBuffer(0))) : new Uint8Array();
    const status = res?.status ?? 0;
    appendFileSync(
      join(dataDir, LOG_FILE),
      `${JSON.stringify({ at: new Date(started).toISOString(), url, status, ms: Date.now() - started, bytes: body.length })}\n`,
    );
    if (status === 429 || status === 403) report.stopped = "gedrosselt";
    await pause();
    return { status, body, total: Number(res?.headers.get("content-range")?.split("/")[1]) || 0 };
  };
  const ranged: Ranged = (url, from, to) => get(url, { range: `bytes=${from}-${to}` });

  const record = async (copy: CrawlCopy) => {
    const from = Number(copy.offset);
    const { status, body } = await ranged(`https://data.commoncrawl.org/${copy.filename}`, from, from + Number(copy.length) - 1);
    if (status !== 206) return { status, html: "" };
    try {
      return { status, html: warcBody(body) };
    } catch {
      // A truncated record counts as failed and is asked again on the next run.
      return { status, html: "" };
    }
  };

  mkdirSync(join(dataDir, HMF_PAGES_DIR), { recursive: true });
  mkdirSync(join(dataDir, INDEX_DIR), { recursive: true });
  const lock = join(dataDir, LOCK_FILE);
  takeLock(lock);
  try {
    const listFile = join(dataDir, INDEX_DIR, "collinfo.json");
    if (!existsSync(listFile)) {
      const { status, body } = await get("https://index.commoncrawl.org/collinfo.json");
      if (status !== 200) throw new Error(`Common Crawl: Liste der Durchgänge nicht geladen (HTTP ${status})`);
      write(listFile, body);
    }
    const crawls = (JSON.parse(readFileSync(listFile, "utf8")) as { id: string }[]).map((c) => c.id).filter((id) => YEARS.test(id));
    const lines: string[] = [];
    for (const crawl of crawls) {
      const file = join(dataDir, INDEX_DIR, `${crawl}.jsonl.gz`);
      if (!existsSync(file) && !report.stopped && Date.now() < deadline) {
        const found = await crawlIndex(crawl, ranged).catch(() => undefined);
        if (found) write(file, gzipSync(found.join("\n")));
      }
      if (existsSync(file)) for (const line of gunzipSync(readFileSync(file)).toString("utf8").split("\n")) lines.push(line);
      else report.unanswered.push(crawl);
    }

    const copies = crawlCopies(lines);
    const have = new Set(loadedIds(dataDir));
    const only = options.ids && new Set(options.ids);
    for (const { id } of objects.filter((o) => (only ? only.has(o.id) : options.coins || !isCoin(o)) && !have.has(o.id))) {
      const copy = copies.get(id);
      if (!copy) {
        report.missing++;
        continue;
      }
      if (report.stopped) break;
      if (Date.now() > deadline) {
        report.stopped = "zeit";
        break;
      }
      const { status, html } = await record(copy);
      if (isObjectPage(html)) {
        write(pageFile(dataDir, id), gzipSync(html));
        if (++report.loaded % 100 === 0) options.onProgress?.(`${report.loaded} geladen`);
      } else {
        report.failed++;
        options.onProgress?.(`${id}: ${status === 206 ? "keine Objektseite" : `HTTP ${status}`} (${copy.url})`);
      }
    }

    const listsFile = join(dataDir, INDEX_DIR, LISTS_FILE);
    const read = existsSync(listsFile) ? readFileSync(listsFile, "utf8").split("\n").filter(Boolean) : [];
    const known = new Set(read.map((line) => (JSON.parse(line) as { key: string }).key));
    for (const [key, copy] of options.ids ? [] : listCopies(lines)) {
      if (known.has(key)) continue;
      if (report.stopped) break;
      if (Date.now() > deadline) {
        report.stopped = "zeit";
        break;
      }
      const { html } = await record(copy);
      if (!html) {
        report.failed++;
        continue;
      }
      appendFileSync(listsFile, `${JSON.stringify({ key, url: copy.url, timestamp: copy.timestamp, list: parseList(html, copy.url) })}\n`);
      report.lists++;
    }
  } finally {
    unlinkSync(lock);
  }
  return report;
}
