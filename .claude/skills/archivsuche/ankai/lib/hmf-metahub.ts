import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { type HmfDetails, text } from "./hmf-details.ts";
import type { HmfObject } from "./hmf.ts";

/**
 * METAhub Frankfurt shows some 200 objects of the museum with their inventory numbers but without
 * the old object number. It is the one source matched by title, by the owner's decision of
 * 2026-12-31, and only where the title is the same to the letter and stands once in either list.
 * On the 141 objects where this could be checked against the object's own page, the inventory
 * number was right every time. No other source may be matched like this.
 */
export const METAHUB_DIR = "hmf-metahub";
/** All of METAhub's objects of the museum, one JSON line each; says which titles stand there once. */
export const METAHUB_LIST = "hmf-metahub.jsonl";

/** Read by hand and left out, because the entry contradicts itself. */
const CONTRADICTORY: Record<string, string> = {
  "72038": "the text calls it a drawing by hand, the material is print on cardboard",
  "72247": "a picture postcard dated about 1860 that shows the demolition of 1874",
};

const same = (title: string) => title.normalize("NFC").trim();

/** The labelled values of one page; "Unbekannt" is METAhub's word for an empty field. */
export function parseMetahubPage(html: string): { title: string; details: HmfDetails } | undefined {
  const values = new Map<string, string>();
  const item = /item-title">([\s\S]*?)<\/span>\s*<span class="object-metadata__item-subtitle">([\s\S]*?)<\/span>/g;
  for (const m of html.matchAll(item)) values.set(text(m[1]!).normalize("NFC"), text(m[2]!).normalize("NFC"));
  const title = values.get("Titel");
  if (!title || values.get("Institution") !== "Historisches Museum Frankfurt") return undefined;
  const known = (label: string) => (/^unbekannt$/i.test(values.get(label) ?? "") ? undefined : values.get(label) || undefined);
  const details: HmfDetails = {
    text: text(/class="richtext [^"]*">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? "") || undefined,
    people: values.has("Künstler(in) / Hersteller(in)") ? [{ name: values.get("Künstler(in) / Hersteller(in)")! }] : undefined,
    date: known("Datierung"),
    place: known("Ort"),
    type: known("Objektbezeichnung"),
    material: known("Material / Technik"),
    size: known("Maße"),
    inventory: known("Inventarnummer"),
  };
  return { title, details };
}

/** Details per old object number, from the pages on disk (named by that number). */
export function metahubDetails(dataDir: string, objects: HmfObject[]): Map<string, HmfDetails> {
  const found = new Map<string, HmfDetails>();
  const dir = join(dataDir, METAHUB_DIR);
  const list = join(dataDir, METAHUB_LIST);
  if (!existsSync(dir) || !existsSync(list)) return found;
  const entries = readFileSync(list, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { url: string; fields: { Titel?: string } });
  for (const file of readdirSync(dir)) {
    const id = /^(\d+)\.html\.gz$/.exec(file)?.[1];
    const page = id && !CONTRADICTORY[id] ? parseMetahubPage(gunzipSync(readFileSync(join(dir, file))).toString("utf8")) : undefined;
    if (!id || !page) continue;
    const ours = objects.filter((o) => same(o.title) === same(page.title));
    const theirs = entries.filter((e) => same(e.fields.Titel ?? "") === same(page.title));
    if (ours.length !== 1 || ours[0]!.id !== id || theirs.length !== 1) continue;
    found.set(id, {
      ...page.details,
      sources: [{ name: "METAhub Frankfurt", url: theirs[0]!.url, license: "Texte CC-BY-SA 3.0", byTitle: true }],
    });
  }
  return found;
}
