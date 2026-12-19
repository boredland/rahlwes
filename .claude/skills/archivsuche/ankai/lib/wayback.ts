import { fetchJson } from "./http.ts";

/**
 * Snapshots of one web address in the Wayback Machine, from its CDX API. This is a lookup by
 * address, not by name, so it is a command of its own (`search.mjs wayback <url>`), not a source
 * in the fan-out. Useful for pages that are gone, such as the old object pages of the
 * Historisches Museum Frankfurt.
 */
export interface Snapshot {
  timestamp: string;
  date: string;
  original: string;
  status: string;
  mimetype: string;
  url: string;
}

export async function waybackSnapshots(address: string, limit: number, signal: AbortSignal): Promise<Snapshot[]> {
  const url = new URL("https://web.archive.org/cdx/search/cdx");
  url.searchParams.set("url", address);
  url.searchParams.set("output", "json");
  url.searchParams.set("fl", "timestamp,original,statuscode,mimetype");
  // Identical captures are listed once.
  url.searchParams.set("collapse", "digest");
  url.searchParams.set("limit", String(limit));
  const rows = await fetchJson<string[][]>(url.toString(), {}, signal);
  return parseCdx(rows);
}

/** The first row is the header. */
export function parseCdx(rows: string[][]): Snapshot[] {
  return rows.slice(1).map(([timestamp = "", original = "", status = "", mimetype = ""]) => ({
    timestamp,
    date: `${timestamp.slice(0, 4)}-${timestamp.slice(4, 6)}-${timestamp.slice(6, 8)}`,
    original,
    status,
    mimetype,
    url: `https://web.archive.org/web/${timestamp}/${original}`,
  }));
}
