import { existsSync, mkdirSync, openSync, closeSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { HmfObject } from "./hmf.ts";

/**
 * Fetches the Internet Archive's copies of the museum's old object pages, for the details the
 * object list lacks. The archive throttles this address (429 on 2026-12-30), so: one request at
 * a time, at least five seconds between them, `Retry-After` obeyed, long waits after a 429, and
 * the run stops at the third 429 in a row. No proxy and no other way round the limit.
 *
 * Every page is kept compressed, so better parsing never needs a second download. A run ends
 * after its time budget and the next one goes on where it stopped.
 */
export const HMF_PAGES_DIR = "hmf-seiten";
export const HMF_CDX_FILE = "hmf-kopien.cdx.gz";
export const HMF_SKIPPED_FILE = "hmf-uebersprungen.json";
const STATE_FILE = "hmf-laden.json";
export const LOG_FILE = "hmf-laden.log.jsonl";
export const LOCK_FILE = "hmf-laden.lock";
const GAP_MS = 5_000;
const MAX_TRIES = 3;

const CDX_URL =
  "https://web.archive.org/cdx/search/cdx?url=historisches-museum-frankfurt.de/node/&matchType=prefix" +
  "&fl=urlkey,timestamp,original,statuscode,mimetype,length,digest&limit=150000&showResumeKey=true";

/** Id ranges that hold the coin cabinet, read off the object list on 2026-12-30. */
const COIN_RANGES = [
  [27_000, 31_999],
  [70_000, 71_099],
  [73_250, 89_999],
] as const;

const COIN_WORDS =
  /(?<!\p{L})\p{L}*(?:rappen|testone?|zehner|talers?|thaler|pfennin?g(?:e|s)?|pfg|heller|kreuzer|gulden|dukat(?:en|e|s)?|groschen|\p{L}gröscher|groot|albus|denare?|denier|brakteate?n?|brankteat|obol[e]?|schillinge?|sch[iü]erken|schreckenberger|witten|stüber|stuiver|batzen|bätzner|dicken|dickklippe|mark|ort|turnosen?|tournois|sterling|dreiling|sechsling|kipper|kronen?|karolin|assis|hälbling|scherf|matt?ier|körtling|deut|solidus|medaille|münze|gelt|klippe|vierer|dreier|sechser|plappert|blaffert|friedrichsdor|kopfstück|köpfchen|angster|soldo|blanken|grosso|patagon|flindrich|flitter|goldabschlag|silberabschlag)(?![\p{L}\p{N}])/iu;

/**
 * True only when the id lies in a coin range and the title names a coin. Everything else is
 * kept: medals and banknotes shown among the other exhibits, and coins whose title names none.
 */
export function isCoin(o: Pick<HmfObject, "id" | "title">): boolean {
  const id = Number(o.id);
  return COIN_RANGES.some(([from, to]) => id >= from && id <= to) && COIN_WORDS.test(o.title);
}

/** Newest copies with status 200 per object, at most `MAX_TRIES`, plain address before `?…` ones. */
export function captures(cdx: string): Map<string, { timestamp: string; url: string }[]> {
  const found = new Map<string, { timestamp: string; url: string }[]>();
  for (const line of cdx.split("\n")) {
    const [, timestamp, url, status, mimetype] = line.split(" ");
    if (status !== "200" || mimetype !== "text/html" || !timestamp || !url) continue;
    const id = /^https?:\/\/[^/]+\/node\/(\d+)\/?$/.exec(url)?.[1];
    if (!id) continue;
    const list = found.get(id) ?? [];
    list.push({ timestamp, url });
    found.set(id, list);
  }
  for (const [id, list] of found) {
    found.set(id, list.sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, MAX_TRIES));
  }
  return found;
}

interface State {
  last: number;
  until: number;
  throttled: number;
  /** Failed attempts per object id, with the last reason. */
  failed: Record<string, { tries: number; why: string }>;
}

export interface LoadReport {
  loaded: number;
  failed: number;
  remaining: number;
  /** Objects given up after `MAX_TRIES`. */
  givenUp: number;
  stopped?: "zeit" | "gedrosselt" | "nicht erreichbar";
}

export interface LoadOptions {
  minutes?: number;
  /** Only these objects, coins included. */
  ids?: string[];
  /** Load the skipped coins too. */
  coins?: boolean;
  onProgress?: (line: string) => void;
  /** For tests. */
  gapMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export const write = (file: string, data: string | Uint8Array) => {
  writeFileSync(`${file}.tmp`, data);
  renameSync(`${file}.tmp`, file);
};

export const pageFile = (dataDir: string, id: string) => join(dataDir, HMF_PAGES_DIR, `${id}.html.gz`);
export const readPage = (dataDir: string, id: string) => gunzipSync(readFileSync(pageFile(dataDir, id))).toString("utf8");

export function loadedIds(dataDir: string): string[] {
  const dir = join(dataDir, HMF_PAGES_DIR);
  return existsSync(dir) ? readdirSync(dir).flatMap((f) => /^(\d+)\.html\.gz$/.exec(f)?.[1] ?? []) : [];
}

/** Spreads the order over all ids, so an unfinished run is a fair sample of the collection. */
const spread = (id: string) => (Number(id) * 2_654_435_761) % 4_294_967_296;

export const isObjectPage = (html: string) => html.includes('class="os-full"') && html.includes('class="os-meta"');

export async function loadHmfPages(dataDir: string, objects: HmfObject[], options: LoadOptions = {}): Promise<LoadReport> {
  mkdirSync(join(dataDir, HMF_PAGES_DIR), { recursive: true });
  const lock = join(dataDir, LOCK_FILE);
  takeLock(lock);
  try {
    return await run(dataDir, objects, options);
  } finally {
    unlinkSync(lock);
  }
}

/** Two runs at once would halve the pause between requests. */
export function takeLock(lock: string) {
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, "utf8"));
    let alive = false;
    try {
      process.kill(pid, 0);
      alive = true;
    } catch {
      unlinkSync(lock);
    }
    if (alive) throw new Error(`Es läuft schon ein Ladelauf (Prozess ${pid}).`);
  }
  const fd = openSync(lock, "wx");
  writeFileSync(fd, String(process.pid));
  closeSync(fd);
}

async function run(dataDir: string, objects: HmfObject[], options: LoadOptions): Promise<LoadReport> {
  const gap = options.gapMs ?? GAP_MS;
  const sleep = options.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const deadline = Date.now() + (options.minutes ?? 100) * 60_000;
  const stateFile = join(dataDir, STATE_FILE);
  const state: State = existsSync(stateFile)
    ? (JSON.parse(readFileSync(stateFile, "utf8")) as State)
    : { last: 0, until: 0, throttled: 0, failed: {} };
  // Restarting must not forget earlier 429s; only a run stopped by three of them starts over.
  if (state.throttled >= 3) state.throttled = 0;
  let unreachable = 0;
  const report: LoadReport = { loaded: 0, failed: 0, remaining: 0, givenUp: 0 };

  /** One request, after the pause. Undefined when the archive cannot be asked any more. */
  async function get(url: string): Promise<{ status: number; body: string; location?: string; error?: string } | undefined> {
    for (;;) {
      const wait = Math.max(state.last + gap, state.until) - Date.now();
      if (Date.now() + Math.max(wait, 0) > deadline) {
        report.stopped = "zeit";
        return undefined;
      }
      if (wait > 0) await sleep(wait);
      const started = Date.now();
      let answer: { status: number; body: string; location?: string; error?: string };
      let retryAfter = 0;
      try {
        const res = await fetch(url, {
          redirect: "manual",
          headers: { "user-agent": "archivsuche/1.0" },
          signal: AbortSignal.timeout(url === CDX_URL ? 300_000 : 60_000),
        });
        answer = { status: res.status, body: await res.text(), location: res.headers.get("location") ?? undefined };
        const after = res.headers.get("retry-after") ?? "";
        retryAfter = /^\d+$/.test(after) ? Number(after) * 1000 : Math.max(0, Date.parse(after) - Date.now()) || 0;
      } catch (error) {
        const cause = error instanceof Error && error.cause instanceof Error ? `: ${error.cause.message}` : "";
        answer = { status: 0, body: "", error: `${error instanceof Error ? error.message : String(error)}${cause}` };
      }
      state.last = Date.now();
      appendFileSync(
        join(dataDir, LOG_FILE),
        `${JSON.stringify({ at: new Date(started).toISOString(), url, status: answer.status, ms: state.last - started, bytes: answer.body.length, error: answer.error ?? (answer.status === 429 ? answer.body.replace(/<[^>]+>|\s+/g, " ").slice(0, 400) : undefined) })}\n`,
      );
      if (answer.status === 429) {
        state.throttled++;
        state.until = Date.now() + Math.max(retryAfter, state.throttled * 15 * 60_000);
        write(stateFile, JSON.stringify(state));
        options.onProgress?.(`429, Pause bis ${new Date(state.until).toISOString()}`);
        if (state.throttled >= 3) {
          report.stopped = "gedrosselt";
          return undefined;
        }
        continue;
      }
      state.throttled = 0;
      // A refused or dropped connection and a 5xx may also be the archive shedding load.
      if (answer.status === 0 || answer.status >= 500) {
        state.until = Date.now() + Math.max(retryAfter, ++unreachable * 60_000);
        if (unreachable >= 5) {
          report.stopped = "nicht erreichbar";
          return undefined;
        }
      } else unreachable = 0;
      write(stateFile, JSON.stringify(state));
      return answer;
    }
  }

  const cdxFile = join(dataDir, HMF_CDX_FILE);
  if (!existsSync(cdxFile)) {
    const answer = await get(CDX_URL);
    if (answer?.status !== 200) throw new Error(`Verzeichnis der Kopien nicht geladen (${answer?.error ?? answer?.status ?? report.stopped})`);
    write(cdxFile, gzipSync(answer.body));
  }
  const copies = captures(gunzipSync(readFileSync(cdxFile)).toString("utf8"));

  const skipped = objects.filter(isCoin);
  write(
    join(dataDir, HMF_SKIPPED_FILE),
    JSON.stringify({ grund: "Münzen und Medaillen (Nummernbereich und Titel)", anzahl: skipped.length, nummern: skipped.map((o) => o.id) }),
  );

  const only = options.ids && new Set(options.ids);
  const have = new Set(loadedIds(dataDir));
  const todo = objects
    .filter((o) => (only ? only.has(o.id) : options.coins || !isCoin(o)) && !have.has(o.id))
    .sort((a, b) => spread(a.id) - spread(b.id));
  const open = () => todo.filter((o) => !have.has(o.id) && (state.failed[o.id]?.tries ?? 0) < MAX_TRIES).length;

  for (const { id } of todo) {
    const tries = state.failed[id]?.tries ?? 0;
    if (tries >= MAX_TRIES) continue;
    const list = copies.get(id) ?? [];
    const copy = list[tries % Math.max(list.length, 1)];
    let why = "keine Kopie im Verzeichnis";
    if (copy) {
      let url = `https://web.archive.org/web/${copy.timestamp}id_/${copy.url}`;
      for (let hop = 0; hop < 5; hop++) {
        const answer = await get(url);
        if (!answer) break;
        if (answer.location && answer.status >= 300 && answer.status < 400) {
          const target = new URL(answer.location, url);
          if (target.hostname !== "web.archive.org") {
            why = `Weiterleitung nach ${target.hostname}`;
            break;
          }
          url = target.href.replace(/\/web\/(\d+)(?:id_)?\//, "/web/$1id_/");
          why = "zu viele Weiterleitungen";
          continue;
        }
        if (answer.status === 200 && isObjectPage(answer.body)) {
          write(pageFile(dataDir, id), gzipSync(answer.body));
          have.add(id);
        } else why = answer.error ?? (answer.status === 200 ? "keine Objektseite" : `HTTP ${answer.status}`);
        break;
      }
    }
    if (report.stopped && !have.has(id)) break;
    if (have.has(id)) {
      delete state.failed[id];
      report.loaded++;
    } else {
      state.failed[id] = { tries: tries + 1, why };
      report.failed++;
      options.onProgress?.(`${id}: ${why}`);
    }
    write(stateFile, JSON.stringify(state));
    if (report.loaded && report.loaded % 50 === 0 && have.has(id)) options.onProgress?.(`${report.loaded} geladen, ${open()} offen`);
  }
  write(stateFile, JSON.stringify(state));
  report.remaining = open();
  report.givenUp = todo.filter((o) => (state.failed[o.id]?.tries ?? 0) >= MAX_TRIES).length;
  return report;
}
