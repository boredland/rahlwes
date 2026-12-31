import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { decode, type HmfDetails, text } from "./hmf-details.ts";
import { write } from "./hmf-load.ts";

/**
 * The museum's own transcription of Reiffenstein's manuscript, still online. Above each entry it
 * shows the drawings that belong to it, and each picture carries the address of the old object
 * page (`data-hmf-link=…/node/<id>`) and the inventory number as its file name. So an object is
 * found by its old number, never by its title. On the 886 objects whose own page is loaded, the
 * number in the file name was the page's inventory number every time.
 *
 * What it does not say is who drew a sheet: 30 of those 886 are by others (Usener, Morgenstern,
 * Schütz …), so no name is filled in. The text belongs to the entry, not to the drawing.
 */
export const REIFFENSTEIN_DIR = "hmf-reiffenstein";
const SITE = "https://reiffenstein-sammlung-frankfurt.de";
/** `page` counts up within a volume and the site then sends everything up to it at once. */
const VOLUMES: Record<string, number> = {
  "1.0": 99, "2.0": 99, "3.0": 99, "4.0": 99, "5.0": 99, "6.0": 99, "7.0": 99, "8.0": 99,
  "9.0": 99, "10.0": 99, "11.0": 99, "12.0": 99, "12.1": 99, "12.2": 299, "12.3": 399,
};

export interface ManuscriptEntry {
  /** "Band 6, Seite 5" */
  where: string;
  /** House, street and old house number as the entry is headed. */
  heading?: string;
  text?: string;
}

const field = (html: string, name: string) =>
  text(new RegExp(`class="segment_${name}">([\\s\\S]*?)</div>`).exec(html)?.[1] ?? "");

interface Segment {
  group: string;
  heading: string;
  where: string;
  body: string;
  pictures: { id: string; inventory: string }[];
}

function segments(html: string): Segment[] {
  return html
    .split(/(?=<div class="segment )/)
    .filter((part) => part.startsWith('<div class="segment '))
    .map((part) => {
      const page = /data-seite="([^"]*)"/.exec(part)?.[1] ?? "";
      const volume = /data-band="(\d+)/.exec(part)?.[1] ?? "?";
      const date = field(part, "content_datum");
      const written = text(
        /class="segment_content_text">([\s\S]*?)<div class="segment_content_miniaturbilder">/.exec(part)?.[1] ?? "",
      );
      return {
        group: /data-gruppe="(\d*)"/.exec(part)?.[1] ?? "",
        heading: ["meta_ort", "meta_strasse", "meta_litera"].map((n) => field(part, n)).filter(Boolean).join(", "),
        where: `Band ${volume}${page && !page.startsWith("[") ? `, Seite ${page}` : ""}`,
        body: written && [/^\[/.test(date) ? "" : date, written].filter(Boolean).join(": "),
        pictures: [
          ...part.matchAll(/<a\b[^>]*href="[^"]*\/([^"/]+)"[^>]*>\s*<img\b[^>]*?data-hmf-link="[^"]*\/node\/(\d+)"/g),
        ].map((m) => ({ id: m[2]!, inventory: decodeURIComponent(decode(m[1]!)).replace(/(?:_\d+)?\.\w+$/, "") })),
      };
    });
}

/** Per old object number: the inventory number and the manuscript entries the museum put it to. */
export function parseManuscript(html: string): Map<string, HmfDetails> {
  const found = new Map<string, HmfDetails>();
  const parts = segments(html);
  parts.forEach((segment, i) => {
    if (!segment.pictures.length) return;
    // An entry goes on under the same heading with a later date, until other pictures begin.
    const own = [segment.body];
    for (let j = i + 1; j < parts.length; j++) {
      const next = parts[j]!;
      if (next.group !== segment.group || next.pictures.length || (next.heading && next.heading !== segment.heading)) break;
      own.push(next.body);
    }
    const entry: ManuscriptEntry = { where: segment.where };
    if (segment.heading) entry.heading = segment.heading;
    const body = own.filter(Boolean).join(" ");
    if (body) entry.text = body;
    for (const { id, inventory } of segment.pictures) {
      const known = found.get(id);
      if (known) known.manuscript!.push(entry);
      else
        found.set(id, {
          inventory,
          manuscript: [entry],
          sources: [{ name: "Reiffenstein-Manuskript des Museums", url: `${SITE}/suche?search=${encodeURIComponent(inventory)}` }],
        });
    }
  });
  return found;
}

const volumeFile = (dataDir: string, volume: string) => join(dataDir, REIFFENSTEIN_DIR, `band-${volume}.html.gz`);

/** Loads the volumes that are not on disk yet, 15 requests in all. */
export async function loadManuscript(dataDir: string, gapMs = 3_000): Promise<{ loaded: number; failed: string[] }> {
  mkdirSync(join(dataDir, REIFFENSTEIN_DIR), { recursive: true });
  const failed: string[] = [];
  let loaded = 0;
  for (const [volume, page] of Object.entries(VOLUMES)) {
    if (existsSync(volumeFile(dataDir, volume))) continue;
    const res = await fetch(`${SITE}/?band=${volume}&page=${page}`, {
      headers: { "user-agent": "archivsuche/1.0" },
      signal: AbortSignal.timeout(60_000),
    }).catch(() => undefined);
    const html = res?.ok ? await res.text().catch(() => "") : "";
    // A pager in the answer means that the volume goes on: better no file than half of one.
    if (html.includes("data-gruppe=") && !html.includes("js-pager__items")) {
      write(volumeFile(dataDir, volume), gzipSync(html));
      loaded++;
    } else failed.push(volume);
    if (res?.status === 429 || res?.status === 403) break;
    await new Promise((resolve) => setTimeout(resolve, gapMs));
  }
  return { loaded, failed };
}

export function manuscriptDetails(dataDir: string): Map<string, HmfDetails> {
  const found = new Map<string, HmfDetails>();
  for (const volume of Object.keys(VOLUMES)) {
    const file = volumeFile(dataDir, volume);
    if (!existsSync(file)) continue;
    for (const [id, d] of parseManuscript(gunzipSync(readFileSync(file)).toString("utf8"))) {
      const known = found.get(id);
      if (known) known.manuscript!.push(...d.manuscript!);
      else found.set(id, d);
    }
  }
  return found;
}
