import { fetchJson, USER_AGENT } from "../lib/http.ts";
import { excerpt } from "../lib/text.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const SITE = "https://global.museum-digital.org";
/** Object pages fetched at once: museum-digital is a small non-profit, one search should not burst. */
const DETAIL_CONCURRENCY = 4;

export interface MdHit {
  objekt_id: number;
  objekt_name?: string;
  objekt_inventarnr?: string;
  institution_name?: string;
  image?: string;
  total?: number;
}

interface MdEvent {
  event_type_name?: string;
  people?: { people_display_name?: string; displayname?: string };
  place?: { place_name?: string };
  time?: { time_name?: string };
}

export interface MdObject {
  object_id: number;
  object_name?: string;
  object_type?: string;
  object_inventory_number?: string;
  object_description?: string;
  object_material_technique?: string;
  object_dimensions?: string;
  object_institution?: { institution_name?: string };
  object_images?: { folder?: string; filename_loc?: string; preview?: string; rights?: string; owner?: string; is_main?: string }[];
  object_events?: MdEvent[];
  object_tags?: { tag_name?: string }[];
  md_subset?: string;
  licence?: { metadata_rights_status?: string };
}

const decode = (s: string | undefined) =>
  (s ?? "").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();

/**
 * museum-digital, the shared collection database of over 1,200 museums, most of them in
 * Germany. The global instance holds the objects of every regional one (Hessen included:
 * the Goethe-Museum, the Dommuseum, the Norbert Wollheim Memorial and the university's
 * collections in Frankfurt), so one source covers them all. The list search (`s`) also
 * looks in descriptions and linked people: "Rothschild" finds a napkin ring whose title
 * does not name him. Words are joined by AND and there is no OR, so the name is searched as
 * typed: "Müller" 7,959 objects, "Mueller" 177 (2026-12-31). The list gives only name, inventory number and museum, so each hit's
 * object page is read for its dating, people, description and picture, in German
 * (`accept-language`). People go into the facts, not `personName`: the printer heads a hit
 * with `personName`, and an object is known by its title, not by whoever used it.
 */
export const museumDigitalAdapter: ArchiveAdapter = {
  id: "museum-digital",
  label: "museum-digital (Museen in Hessen, Deutschland und darüber hinaus)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const term = (q.name ?? "").trim();
    if (!term) return { records: [] };
    const offset = Number(q.cursor) || 0;
    const url = new URL(`${SITE}/json/objects`);
    url.searchParams.set("s", term);
    url.searchParams.set("startwert", String(offset));
    url.searchParams.set("gbreitenat", String(q.limit));
    const res = await fetch(url, { signal: ctx.signal, headers: { "user-agent": USER_AGENT, accept: "application/json" } });
    const body = (await res.json().catch(() => null)) as MdHit[] | { msg?: string } | null;
    // A search without hits answers 404 with this message; any other 404 is a real failure.
    if (res.status === 404 && body && !Array.isArray(body) && /no results/i.test(body.msg ?? "")) return { records: [], total: 0 };
    if (!res.ok) throw new Error(`global.museum-digital.org/json/objects -> HTTP ${res.status}`);
    if (!Array.isArray(body)) throw new Error("museum-digital: answer is not a list");
    const hits = body;
    const total = hits[0]?.total ?? 0;

    const details = new Map<number, MdObject>();
    let failed = 0;
    for (let i = 0; i < hits.length; i += DETAIL_CONCURRENCY) {
      await Promise.all(
        hits.slice(i, i + DETAIL_CONCURRENCY).map(async (h) => {
          try {
            details.set(h.objekt_id, await fetchJson<MdObject>(`${SITE}/json/object/${h.objekt_id}`, { headers: { "accept-language": "de" } }, ctx.signal));
          } catch {
            failed++;
          }
        }),
      );
    }
    const records = hits.map((h) => mdRecord(h, details.get(h.objekt_id)));
    const next = offset + hits.length;
    return {
      records,
      total,
      cursor: next < total && hits.length ? String(next) : undefined,
      note: failed ? `${failed} Objektseite(n) nicht geladen; diese Treffer nur mit Titel und Museum.` : undefined,
    };
  },
};

export function mdRecord(hit: MdHit, obj?: MdObject): ArchiveRecord {
  const events = obj?.object_events ?? [];
  const date = events.map((e) => e.time?.time_name).find(Boolean);
  const facts: { label: string; value: string }[] = [];
  for (const e of events) {
    const parts = [decode(e.people?.people_display_name ?? e.people?.displayname), e.place?.place_name, e.time?.time_name].filter(Boolean);
    if (parts.length) facts.push({ label: e.event_type_name ?? "Ereignis", value: parts.join(", ") });
  }
  if (obj?.object_material_technique) facts.push({ label: "Material/Technik", value: decode(obj.object_material_technique) });
  if (obj?.object_dimensions) facts.push({ label: "Maße", value: decode(obj.object_dimensions) });
  const tags = (obj?.object_tags ?? []).map((t) => t.tag_name).filter(Boolean);
  if (tags.length) facts.push({ label: "Schlagworte", value: tags.join(", ") });

  const images = obj?.object_images ?? [];
  const img = images.find((i) => i.is_main === "j") ?? images[0];
  const subset = obj?.md_subset;
  const image =
    img && subset && img.folder && (img.preview ?? img.filename_loc)
      ? {
          url: `${SITE}/data/${subset}/${img.folder}/${img.preview ?? img.filename_loc}`,
          rights: [img.rights, img.owner].filter(Boolean).join(", ") || undefined,
        }
      : hit.image
        ? { url: `${SITE}/${hit.image}` }
        : undefined;

  return {
    source: "museum-digital",
    sourceId: String(hit.objekt_id),
    title: decode(obj?.object_name ?? hit.objekt_name) || `Objekt ${hit.objekt_id}`,
    role: "unknown",
    date,
    documentType: obj?.object_type ? decode(obj.object_type) : undefined,
    holdingInstitution: decode(obj?.object_institution?.institution_name ?? hit.institution_name) || undefined,
    reference: decode(obj?.object_inventory_number ?? hit.objekt_inventarnr) || undefined,
    landingUrl: `${SITE}/object/${hit.objekt_id}`,
    preview: obj?.object_description ? excerpt(decode(obj.object_description).replace(/<[^>]+>/g, " ")) : undefined,
    facts: facts.length ? facts : undefined,
    image,
  };
}
