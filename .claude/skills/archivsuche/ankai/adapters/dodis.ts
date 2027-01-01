import { setTimeout as sleep } from "node:timers/promises";
import { fold } from "../lib/french-search.ts";
import { queryWords, spellings } from "../lib/fts.ts";
import { USER_AGENT } from "../lib/http.ts";
import { excerpt } from "../lib/text.ts";
import { yearRange } from "../lib/years.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const DODIS_SITE = "https://dodis.ch";
const API = "https://api.dodis.ch/v1";

interface Ref {
  id: string;
  name?: string;
}
interface Found {
  data: { id: string; title?: string; date?: string; documentType?: string }[];
  page: { total: number; totalPages: number };
}
interface Step {
  role?: string;
  organization?: Ref;
  period?: string;
  comment?: string;
}
interface Entity {
  id: string;
  name: string;
  firstName?: string;
  lastName?: string;
  birthDate?: string;
  deathDate?: string;
  birthPlace?: Ref;
  deathPlace?: Ref;
  nationalities?: (string | Ref)[];
  roles?: string[];
  types?: string[];
  headquarters?: Ref[];
  comment?: string;
  career?: Step[];
  relations?: { source: Ref; relation?: string; target: Ref; comment?: string }[];
  memberCount?: number;
  referencedCount?: number;
}
interface Doc {
  id: string;
  title?: string;
  summary?: string;
  date?: string;
  documentType?: string;
  comment?: string;
  textProvenance?: string;
  persons?: Record<string, Ref[]>;
  organizations?: Record<string, Ref[]>;
  places?: Record<string, Ref[]>;
  tags?: Ref[];
  archives?: { dossier?: Ref; institution?: string; signature?: string; fonds?: string; box?: string }[];
}
interface Text {
  text: string;
  provenance: string;
  nextOffset?: number;
}

/** undefined on 404; waits once when told that it was too fast. */
async function ask<T>(path: string, params: Record<string, string>, signal: AbortSignal): Promise<T | undefined> {
  const url = `${API}/${path}?${new URLSearchParams({ ...params, lang: "de" })}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { signal, headers: { "user-agent": USER_AGENT, accept: "application/json" } });
    if (res.ok) return (await res.json()) as T;
    if (res.status === 404) return undefined;
    if (res.status !== 429 || attempt === 2) throw new Error(`Dodis: HTTP ${res.status}`);
    await sleep(Math.min(Number(res.headers.get("retry-after")) || 2, 20) * 1000, undefined, { signal });
  }
}
async function must<T>(path: string, params: Record<string, string>, signal: AbortSignal): Promise<T> {
  const answer = await ask<T>(path, params, signal);
  if (!answer) throw new Error(`Dodis: ${path} nicht gefunden (Aufbau geändert?)`);
  return answer;
}
async function findAll(params: Record<string, string>, signal: AbortSignal): Promise<Found> {
  const found = await must<Found>("search", params, signal);
  if (!Array.isArray(found.data) || typeof found.page?.total !== "number") throw new Error("Dodis: Antwort ohne Trefferzahl (Aufbau geändert?)");
  return found;
}

/** "Mueller" and "Müller" are two searches there, "Müller" and "Muller" one. */
function wordings(name: string): string[] {
  const seen = new Map<string, string>();
  const all = queryWords(name).reduce<string[]>((done, w) => done.flatMap((d) => spellings(w).map((s) => `${d} ${s}`.trim())), [""]);
  for (const w of all) {
    const key = w.replace(/ß/g, "ss").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (!seen.has(key)) seen.set(key, w);
  }
  return [...seen.values()].slice(0, 4);
}

/** 2 when every word of the name stands in the title, 1 when a longer one is only the beginning of a word there, else 0. */
function titleMatch(title: string, wanted: string[]): number {
  const words = queryWords(title).map(fold);
  if (wanted.every((w) => words.includes(w))) return 2;
  return wanted.every((w) => words.includes(w) || (w.length >= 5 && words.some((t) => t.startsWith(w)))) ? 1 : 0;
}

const PER_PAGE = 100;
const MAX_PAGES = 5;
const STRAGGLERS = 10;

/**
 * Persons and organisations with the name in their title. The search joins words with OR and splits compounds ("Bernheim" finds 19,000
 * entries with "heim"), but puts the titles with the name first, so reading stops at the first page with only
 * stragglers.
 */
async function entities(name: string, wanted: string[], signal: AbortSignal): Promise<{ ids: string[]; cut: boolean }> {
  const ranks = new Map<string, number>();
  let cut = false;
  for (const q of wordings(name)) {
    for (let page = 1; ; page++) {
      const found = await findAll({ q, type: "person,organization", size: String(PER_PAGE), page: String(page) }, signal);
      const good = found.data.flatMap((h) => {
        const rank = titleMatch(h.title ?? "", wanted);
        return rank ? [[h.id, rank] as const] : [];
      });
      for (const [id, rank] of good) ranks.set(id, rank);
      if (good.length < STRAGGLERS || page >= found.page.totalPages) break;
      if (page === MAX_PAGES) {
        cut = true;
        break;
      }
    }
  }
  return { ids: [...ranks].sort((a, b) => b[1] - a[1]).map(([id]) => id), cut };
}

/** The word, or a longer one with a short ending ("Goldschmidts"). */
const says = (word: string, wanted: string) => word === wanted || (wanted.length >= 5 && word.startsWith(wanted) && word.length <= wanted.length + 2);

const GAP = 2;
const AROUND = 170;

/** The text around the first place where the words stand together, in any order. */
export function passageOf(text: string, wanted: string[]): string | undefined {
  const flat = text.replace(/\s+/g, " ");
  const words = [...flat.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ text: fold(m[0]), at: m.index, end: m.index + m[0].length }));
  for (const [i, first] of words.entries()) {
    if (!wanted.some((w) => says(first.text, w))) continue;
    const window = words.slice(i, i + wanted.length + GAP);
    if (!wanted.every((w) => window.some((t) => says(t.text, w)))) continue;
    const last = window.findLast((t) => wanted.some((w) => says(t.text, w)))!;
    const start = first.at <= AROUND ? 0 : flat.indexOf(" ", first.at - AROUND) + 1;
    const end = last.end + AROUND >= flat.length ? flat.length : flat.lastIndexOf(" ", last.end + AROUND);
    return `${start ? "…" : ""}${flat.slice(Math.min(start, first.at), Math.max(end, last.end)).trim()}${end < flat.length ? "…" : ""}`;
  }
  return undefined;
}

/** Link placeholders and the standing head of the notes taken over from the Bergier commission. */
const tidy = (text: string | undefined) =>
  (text ?? "")
    .replace(/Info UEK\/CIE\/ICE \((?:URL\(\d+\)\p{L}*\s*)+\):/gu, "")
    .replace(/URL\(\d+\)/g, "")
    .replace(/_{5,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Documents whose text is opened per search to check the hit. */
const MAX_DOCS = 24;
const AT_ONCE = 4;
const MACHINE = "machineGenerated";

interface DocHit {
  doc: Doc;
  passage?: string;
  /** Where the name was seen; absent when the text was too long or not to be had. */
  where?: string;
}

/**
 * Documents naming the person. A phrase is matched loosely there ("Richard Goldstone" for "Richard Merton"), so each hit is checked:
 * in its title and summary, its list of names, then its text.
 */
async function documents(name: string, wanted: string[], years: string | undefined, signal: AbortSignal): Promise<{ hits: DocHit[]; total: number; read: number }> {
  const range = years ? yearRange(years, "Dodis") : undefined;
  const ids = new Set<string>();
  let total = 0;
  for (const q of wordings(name)) {
    const found = await findAll({ q: `"${q}"`, type: "document", size: String(MAX_DOCS), ...(range ? { from: String(range[0]), to: String(range[1]) } : {}) }, signal);
    total += found.page.total;
    for (const h of found.data) ids.add(h.id);
  }
  const chosen = [...ids].slice(0, MAX_DOCS);
  if (!chosen.length) return { hits: [], total: 0, read: 0 };
  const { data } = await must<{ data: Doc[] }>("documents", { ids: chosen.join(",") }, signal);
  const order = new Map(chosen.map((id, i) => [id, i]));
  const docs = data.sort((a, b) => order.get(a.id)! - order.get(b.id)!);

  const check = async (doc: Doc): Promise<DocHit | undefined> => {
    const inTitle = passageOf(doc.title ?? "", wanted);
    if (inTitle) return { doc, where: "Titel" };
    const inSummary = passageOf(tidy(`${doc.summary ?? ""} ${doc.comment ?? ""}`), wanted);
    if (inSummary) return { doc, where: "Zusammenfassung", passage: inSummary };
    const listed = [doc.persons, doc.organizations].some((group) => Object.values(group ?? {}).flat().some((r) => titleMatch(r.name ?? "", wanted) === 2));
    let text: Text | undefined;
    let failed = false;
    if (doc.textProvenance) {
      try {
        text = (await ask<{ data: Text }>(`documents/${doc.id}/text`, {}, signal))?.data;
      } catch (error) {
        if (signal.aborted) throw error;
        failed = true;
      }
    }
    const passage = text && passageOf(text.text, wanted);
    if (passage) return { doc, where: text!.provenance === MACHINE ? "Text, maschinell gelesen" : "Text", passage };
    if (listed) return { doc, where: "Namensliste" };
    return failed || text?.nextOffset ? { doc } : undefined;
  };
  const hits: (DocHit | undefined)[] = [];
  for (let i = 0; i < docs.length; i += AT_ONCE) hits.push(...(await Promise.all(docs.slice(i, i + AT_ONCE).map(check))));
  return { hits: hits.filter((h) => h !== undefined), total, read: docs.length };
}

const names = (refs: Ref[] | undefined) => (refs ?? []).map((r) => r.name).filter(Boolean).join("; ");
const steps = (career: Step[] | undefined) =>
  (career ?? []).map((c) => `${[c.role, c.organization?.name].filter(Boolean).join(", ")}${c.period ? ` (${c.period})` : ""}${c.comment ? `: ${tidy(c.comment)}` : ""}`).join("; ");
const relations = (e: Entity) => (e.relations ?? []).map((r) => [r.source.name, r.relation, r.target.name].filter(Boolean).join(" ")).join("; ");
const isPerson = (e: Entity) => e.id.startsWith("P");
const nameOf = (e: Entity) => (isPerson(e) && e.lastName && e.firstName ? `${e.lastName}, ${e.firstName}` : e.name);
const given = (facts: [string, string | undefined | false][]) => facts.flatMap(([label, value]) => (value ? [{ label, value }] : []));
const nations = (e: Entity) => (e.nationalities ?? []).map((n) => (typeof n === "string" ? n : n.name)).filter(Boolean).join("; ");

function entityRecord(e: Entity): ArchiveRecord {
  const person = isPerson(e);
  return {
    source: "dodis",
    sourceId: e.id,
    title: nameOf(e),
    personName: person ? nameOf(e) : undefined,
    birth: e.birthDate || e.birthPlace ? { date: e.birthDate, place: e.birthPlace?.name } : undefined,
    death: e.deathDate || e.deathPlace ? { date: e.deathDate, place: e.deathPlace?.name } : undefined,
    documentType: person ? "Person" : ["Organisation", ...(e.types ?? [])].join(", "),
    landingUrl: `${DODIS_SITE}/${e.id}`,
    preview: excerpt(tidy(e.comment), 400) || undefined,
    facts: given([
      ["Staatsangehörigkeit", nations(e)],
      ["Beruf", (e.roles ?? []).join(", ")],
      ["Ämter und Stellen", excerpt(steps(e.career), 300)],
      ["Sitz", names(e.headquarters)],
      ["Beziehungen", excerpt(relations(e), 300)],
      ["Erwähnt in", !!e.referencedCount && `${e.referencedCount} ${e.referencedCount === 1 ? "Dokument" : "Dokumenten"}`],
    ]),
  };
}

const mark = (a: NonNullable<Doc["archives"]>[number]) => a.signature ?? [a.fonds, a.box && `Schachtel ${a.box}`].filter(Boolean).join(", ");
/** "BIB" stands for a printed book. */
const shelfmark = (d: Doc) => [...new Set((d.archives ?? []).map(mark))].filter((m) => m && m !== "BIB").join("; ");

function docRecord({ doc: d, passage, where }: DocHit): ArchiveRecord {
  return {
    source: "dodis",
    sourceId: d.id,
    title: d.title ?? `Dokument ohne Titel (dodis.ch/${d.id})`,
    date: d.date,
    documentType: d.documentType ?? "Dokument",
    holdingInstitution: [...new Set((d.archives ?? []).map((a) => a.institution))].filter(Boolean).join("; ") || undefined,
    reference: shelfmark(d) || undefined,
    landingUrl: `${DODIS_SITE}/${d.id}`,
    preview: where === "Zusammenfassung" ? undefined : excerpt(tidy(d.summary), 400) || undefined,
    facts: given([
      [`Fundstelle (${where})`, passage],
      ["Fundstelle", !passage && where === "Namensliste" && "in der Namensliste, die Dodis zum Dokument führt"],
      ["Fundstelle", !where && "ungeprüft: der Text ist zu lang oder kam nicht; `seite` mit --name sucht darin"],
    ]),
    matchedIn: where === "Titel" ? undefined : "details",
  };
}

/** Parts of 100,000 characters read of one document; the longest known has 24. */
const MAX_PARTS = 30;
const LISTED = 100;

/** One person, organisation or document; with a name, the whole text of a document is searched for it. */
export async function dodisText(id: string, name: string | undefined, signal: AbortSignal): Promise<{ title?: string; text: string; passages?: string[] }> {
  const source = `Quelle: Diplomatische Dokumente der Schweiz (Dodis), dodis.ch/${id}, CC BY 4.0`;
  const print = (facts: [string, string | undefined | false][]) => given(facts).map((f) => `${f.label}: ${f.value}`);
  if (/^[PR]/.test(id)) {
    const kind = id.startsWith("P") ? "persons" : "organizations";
    const e = (await ask<{ data: Entity }>(`${kind}/${id}`, {}, signal))?.data;
    if (!e) throw new Error(`Dodis: ${id} gibt es nicht.`);
    const docs = await must<Found>(`${kind}/${id}/documents`, { size: String(LISTED), sort: "date_asc" }, signal);
    const lines = docs.data.map((d) => `- ${[d.date, d.title, d.documentType].filter(Boolean).join(", ")} (${DODIS_SITE}/${d.id})`);
    return {
      title: nameOf(e),
      text: [
        ...print([
          ["Geboren", [e.birthDate, e.birthPlace?.name].filter(Boolean).join(", ")],
          ["Gestorben", [e.deathDate, e.deathPlace?.name].filter(Boolean).join(", ")],
          ["Staatsangehörigkeit", nations(e)],
          ["Beruf", (e.roles ?? []).join(", ")],
          ["Art", (e.types ?? []).join(", ")],
          ["Sitz", names(e.headquarters)],
          ["Ämter und Stellen", steps(e.career)],
          ["Beziehungen", relations(e)],
          ["Bemerkung", tidy(e.comment)],
        ]),
        source,
        `Dokumente (${docs.page.total}${docs.page.total > lines.length ? `, die ältesten ${lines.length}` : ""}):`,
        ...lines,
      ].join("\n"),
    };
  }
  const d = (await ask<{ data: Doc }>(`documents/${id}`, {}, signal))?.data;
  if (!d) throw new Error(`Dodis: ${id} gibt es nicht.`);
  const parts: string[] = [];
  let more: number | undefined = d.textProvenance ? 0 : undefined;
  for (let n = 0; more !== undefined && n < (name ? MAX_PARTS : 1); n++) {
    const part: Text | undefined = (await ask<{ data: Text }>(`documents/${id}/text`, { offset: String(more) }, signal))?.data;
    if (part) parts.push(part.text);
    more = part?.nextOffset;
  }
  const body = parts.join("\n");
  const wanted = name ? queryWords(name).map(fold) : [];
  const passages: string[] = [];
  if (wanted.length) {
    for (const paragraph of body.split(/\n\s*\n/)) {
      const passage = passageOf(paragraph, wanted);
      if (passage) passages.push(passage);
    }
  }
  return {
    title: d.title,
    text: [
      ...print([
        ["Datum", d.date],
        ["Art", d.documentType],
        ["Archiv", (d.archives ?? []).map((a) => [a.institution, mark(a), a.dossier?.name].filter(Boolean).join(", ")).join("; ")],
        ["Zusammenfassung", tidy(d.summary)],
        ["Bemerkung", tidy(d.comment)],
        ["Personen", names([...new Map(Object.values(d.persons ?? {}).flat().map((r) => [r.id, r])).values()])],
        ["Organisationen", names([...new Map(Object.values(d.organizations ?? {}).flat().map((r) => [r.id, r])).values()])],
        ["Orte", names([...new Map(Object.values(d.places ?? {}).flat().map((r) => [r.id, r])).values()])],
        ["Themen", names(d.tags)],
      ]),
      source,
      body ? `Text${d.textProvenance === MACHINE ? " (maschinell gelesen, kann Fehler haben)" : ""}:\n${body.trim()}` : "Zu diesem Eintrag gibt es keinen Text.",
    ].join("\n"),
    passages: name ? passages : undefined,
  };
}

/**
 * Diplomatic documents of Switzerland with their index of persons and firms, and the research notes of the Bergier commission on
 * Switzerland in the Second World War. Open interface without a key (https://opendata.dodis.ch), CC BY 4.0.
 */
export const dodisAdapter: ArchiveAdapter = {
  id: "dodis",
  label: "Dodis (Diplomatische Dokumente der Schweiz)",
  role: "records",
  minTimeoutMs: 45_000,

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const name = queryWords(q.name ?? "").join(" ");
    const wanted = queryWords(name).map(fold);
    if (!wanted.length) return { records: [] };
    // A single word cannot be checked: the document search finds gold for "Goldschmidt" and hides the name among 400 hits.
    const [found, docs] = await Promise.all([entities(name, wanted, ctx.signal), wanted.length > 1 ? documents(name, wanted, q.years, ctx.signal) : undefined]);
    const all: (string | DocHit)[] = [...found.ids, ...(docs?.hits ?? [])];
    const offset = Number(q.cursor) || 0;
    const page = all.slice(offset, offset + q.limit);
    const details = new Map<string, Entity>();
    for (const [path, letter] of [["persons", "P"], ["organizations", "R"]] as const) {
      const ids = page.filter((h): h is string => typeof h === "string" && h.startsWith(letter));
      for (let i = 0; i < ids.length; i += 50) {
        const { data } = await must<{ data: Entity[] }>(path, { ids: ids.slice(i, i + 50).join(",") }, ctx.signal);
        for (const e of data) details.set(e.id, e);
      }
    }
    const next = offset + page.length;
    const notes = [
      found.cut && `mehr als ${found.ids.length} Personen und Organisationen, mit Vornamen suchen`,
      docs && docs.total > docs.read && `von ${docs.total} Dokumenten sind die ersten ${docs.read} geprüft, mit --jahre eingrenzen`,
      !docs && "nur Personen und Organisationen; Dokumente durchsucht erst Vor- und Nachname",
    ];
    return {
      records: page.flatMap((h) => {
        if (typeof h !== "string") return [docRecord(h)];
        const e = details.get(h);
        return e ? [entityRecord(e)] : [];
      }),
      total: all.length,
      cursor: page.length && next < all.length ? String(next) : undefined,
      note: notes.filter(Boolean).join("; ") || undefined,
    };
  },
};
