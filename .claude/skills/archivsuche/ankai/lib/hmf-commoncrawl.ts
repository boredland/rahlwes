import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { HmfObject } from "./hmf.ts";
import { HMF_PAGES_DIR, isCoin, isObjectPage, loadedIds, LOCK_FILE, LOG_FILE, pageFile, takeLock, write } from "./hmf-load.ts";

/**
 * The same object pages from Common Crawl, a public archive of its own that is published for
 * bulk use. It holds only part of them, but it is asked first: the Internet Archive blocked this
 * address as suspected bot traffic on 2026-12-30 after some 60 requests. Pages land in the same
 * folder, so the Internet Archive is asked only for what is missing here.
 *
 * Requests go one at a time with a pause. The index server is slow and often answers 502 or
 * 504; a crawl it did not answer for is asked again on the next run.
 */
const INDEX_DIR = "hmf-commoncrawl";
/** The collection went online in 2020 at the earliest and was gone by the crawl 2025-51. */
const YEARS = /^CC-MAIN-(?:202[0-5])-/;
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
  const report: CrawlReport = { loaded: 0, failed: 0, missing: 0, unanswered: [] };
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
    return { status, body };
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
      for (let tries = 0; !existsSync(file) && tries < 3 && Date.now() < deadline && !report.stopped; tries++) {
        const { status, body } = await get(
          `https://index.commoncrawl.org/${crawl}-index?url=historisches-museum-frankfurt.de/*&output=json&fl=url,status,filename,offset,length,timestamp`,
        );
        // 404 is the index's way of saying that the crawl has no page of the site.
        if (status === 404 || (status === 200 && complete(body))) write(file, gzipSync(status === 404 ? "" : body));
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
      const from = Number(copy.offset);
      const { status, body } = await get(`https://data.commoncrawl.org/${copy.filename}`, {
        range: `bytes=${from}-${from + Number(copy.length) - 1}`,
      });
      let html = "";
      if (status === 206)
        try {
          html = warcBody(body);
        } catch {
          // A truncated record counts as failed below and is asked again on the next run.
        }
      if (isObjectPage(html)) {
        write(pageFile(dataDir, id), gzipSync(html));
        if (++report.loaded % 100 === 0) options.onProgress?.(`${report.loaded} geladen`);
      } else {
        report.failed++;
        options.onProgress?.(`${id}: ${status === 206 ? "keine Objektseite" : `HTTP ${status}`} (${copy.url})`);
      }
    }
  } finally {
    unlinkSync(lock);
  }
  return report;
}

/** The server sometimes breaks off in the middle of a line. */
function complete(body: Uint8Array): boolean {
  try {
    for (const line of Buffer.from(body).toString("utf8").split("\n")) if (line) JSON.parse(line);
    return true;
  } catch {
    return false;
  }
}
