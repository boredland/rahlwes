import { isHebrew } from "./hebrew.ts";
import { excerpt } from "./text.ts";
import { decodeEntities } from "./xml.ts";
import type { ArchiveRecord } from "../types.ts";

/**
 * Ex Libris Primo ("primo-explore") answers its search page from
 * `/primo_library/libweb/webservices/rest/primo-explore/v1/pnxs`. Both the Leo Baeck
 * Institute (DigiBaeck, on the Center for Jewish History's Primo) and the National Library
 * of Israel run it, with the same record shape ("PNX"). Fields are lists of strings; the
 * `lds…` fields are local and differ between the two.
 */
export interface PnxDoc {
  pnx: {
    control?: { recordid?: string[] };
    display?: Record<string, string[] | undefined>;
    links?: Record<string, string[] | undefined>;
  };
}

export interface PnxResponse {
  info?: { total?: number };
  docs?: PnxDoc[];
}

/** Primo marks subfields with `$$X`; the readable text is the part before the first one. */
export function clean(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const text = decodeEntities(value.split("$$Q")[0]!).replace(/\u00a0/g, " ").replace(/\$\$[A-Z]/g, " ").replace(/\s+/g, " ").trim();
  return text || undefined;
}

/** Location and shelfmark from `availlibrary` (`$$1<collection>$$2(<shelfmark>)`). */
export function availability(doc: PnxDoc): { collection?: string; shelfmark?: string } {
  const raw = doc.pnx.display?.availlibrary?.[0] ?? "";
  const collection = /\$\$1([^$]+)/.exec(raw)?.[1]?.trim();
  const shelfmark = /\$\$2\(?([^$)]+)\)?/.exec(raw)?.[1]?.trim();
  return { collection: collection || undefined, shelfmark: shelfmark || undefined };
}

const first = (doc: PnxDoc, field: string) => clean(doc.pnx.display?.[field]?.[0]);

export interface PnxMapping {
  source: string;
  holdingInstitution: string;
  landingUrl(doc: PnxDoc, recordId: string): string;
  /** Call number / shelfmark, from the source's own fields. */
  reference(doc: PnxDoc): string | undefined;
}

export function mapPnx(doc: PnxDoc, m: PnxMapping): ArchiveRecord | null {
  const recordId = doc.pnx.control?.recordid?.[0];
  const title = first(doc, "title");
  if (!recordId || !title) return null;
  const d = doc.pnx.display ?? {};
  const description = [...(d.description ?? []), ...(d.lds02 ?? [])].map(clean).filter(Boolean).join(" ");
  const creator = first(doc, "creator") ?? first(doc, "contributor");
  const partOf = first(doc, "ispartof");
  const preview = [creator, partOf && `Teil von: ${partOf}`, description].filter(Boolean).join(" · ");
  const record: ArchiveRecord = {
    source: m.source,
    sourceId: recordId,
    title,
    personName: creator,
    role: "unknown",
    date: first(doc, "creationdate"),
    documentType: first(doc, "type"),
    holdingInstitution: m.holdingInstitution,
    reference: m.reference(doc),
    landingUrl: m.landingUrl(doc, recordId),
    preview: preview ? excerpt(preview) : undefined,
  };
  if (isHebrew(title) || isHebrew(description)) {
    record.original = { lang: "he", title, text: description ? excerpt(description, 600) : undefined };
  }
  return record;
}

/** Primo's advanced query: clauses `field,precision,value,operator` joined by `;`. */
export function primoQuery(terms: string[]): string {
  const clean = terms.map((t) => t.replace(/[,;]/g, " ").trim()).filter(Boolean);
  return clean.map((t, i) => `any,contains,${t},${i < clean.length - 1 ? "OR" : "AND"}`).join(";");
}
