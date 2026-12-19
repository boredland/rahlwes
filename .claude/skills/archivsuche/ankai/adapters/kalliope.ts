import { fetchText } from "../lib/http.ts";
import { firstText, rawBlocks, textValues } from "../lib/xml.ts";
import { excerpt } from "../lib/text.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const BASE = "https://kalliope-verbund.info/sru";

/**
 * Kalliope — union catalog of personal papers, estates and autographs (Nachlässe).
 * Often the only archival trace of an individual. SRU 1.2 / CQL, MODS records.
 * Paging via startRecord (1-based); cursor carries the next startRecord.
 */
export const kalliopeAdapter: ArchiveAdapter = {
  id: "kalliope",
  label: "Kalliope-Verbund",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    if (!q.name) return { records: [] };

    const start = q.cursor ? Number(q.cursor) : 1;
    const url = new URL(BASE);
    url.searchParams.set("version", "1.2");
    url.searchParams.set("operation", "searchRetrieve");
    // All words, in every field, as Kalliope's own search does. Creator and title alone
    // (until 2026-12-19) missed every letter to or about the person: "Paul Ehrlich" gave
    // 248 records instead of 334. Characters with a meaning in CQL are dropped.
    const words = q.name.match(/[^\s"()=<>\/\\]+/g) ?? [];
    if (!words.length) return { records: [] };
    url.searchParams.set("query", words.join(" "));
    url.searchParams.set("recordSchema", "mods");
    url.searchParams.set("maximumRecords", String(q.limit));
    url.searchParams.set("startRecord", String(start));

    const xml = await fetchText(url.toString(), ctx.signal, { accept: "application/xml" });
    const total = Number(firstText(xml, "numberOfRecords") ?? "0");
    const records = rawBlocks(xml, "recordData").map((r) => toRecord(r));

    const nextStart = start + records.length;
    const cursor = records.length > 0 && nextStart <= total ? String(nextStart) : undefined;
    return { records, total, cursor };
  },
};

function toRecord(mods: string): ArchiveRecord {
  const identifier = firstText(mods, "recordIdentifier") ?? crypto.randomUUID();
  const title = firstText(mods, "title");
  const nameParts = textValues(mods, "namePart");
  const roles = textValues(mods, "roleTerm").filter((r) => r.length > 1);
  const extent = firstText(mods, "extent");
  const url = firstText(mods, "url");
  // No abstract in Kalliope MODS; compose a preview from the people/roles and physical extent.
  const previewParts = [nameParts.length ? nameParts.join("; ") : null, roles.length ? roles.join(", ") : null, extent];
  const preview = previewParts.filter(Boolean).join(" · ");
  return {
    source: "kalliope",
    sourceId: identifier,
    title,
    personName: nameParts[0],
    documentType: "Nachlass/Autograph",
    role: "unknown",
    reference: identifier,
    landingUrl: url ?? `https://kalliope-verbund.info/${identifier}`,
    preview: preview ? excerpt(preview) : undefined,
  };
}
