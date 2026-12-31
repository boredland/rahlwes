import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listDetails } from "./hmf-commoncrawl.ts";
import { loadedIds, readPage } from "./hmf-load.ts";
import { HMF_INDEX_FILE, type HmfIndex } from "./hmf.ts";
import { metahubDetails } from "./hmf-metahub.ts";
import { type ManuscriptEntry, manuscriptDetails } from "./hmf-reiffenstein.ts";

/**
 * What the archived object pages say beyond the short title. The pages print most values without
 * a label; the template only fixes their order. So place and date, and subject, material and
 * size, are told apart by position when all are there and by content when some are missing.
 * What neither settles goes into `unclear`, never into a guessed field.
 */
export const HMF_DETAILS_FILE = "hmf-details.json";

export interface HmfPerson {
  name: string;
  /**
   * The museum's word for the part played. "Autor/in" is dropped on reading: the database put it
   * on towns and princes whose coins it lists, so it says nothing about who made an object.
   */
  role?: string;
  gnd?: string;
}

export interface HmfDetails {
  title?: string;
  teaser?: string;
  text?: string;
  people?: HmfPerson[];
  place?: string;
  date?: string;
  type?: string;
  keywords?: string[];
  subject?: string;
  material?: string;
  size?: string;
  collection?: string;
  exhibition?: string[];
  inventory?: string;
  /** Only when the page names more than the museum: a lender, another owner. */
  owner?: string;
  /** The first picture's address on the museum's old site; the Internet Archive holds a copy. */
  image?: string;
  images?: number;
  /** The line under the picture, verbatim. It speaks of the picture, not of the texts. */
  rights?: string;
  unclear?: string[];
  /** Entries of Reiffenstein's manuscript that the museum put this drawing to. */
  manuscript?: ManuscriptEntry[];
  /** Where values come from that are not from the object's own page. */
  sources?: HmfSource[];
}

export interface HmfSource {
  name: string;
  url: string;
  license?: string;
  /** Matched by title, not by number; allowed for METAhub only (`hmf-metahub.ts`). */
  byTitle?: true;
}

export interface HmfDetailsIndex {
  builtAt: string;
  objects: Record<string, HmfDetails>;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export const decode = (s: string) =>
  s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, code: string) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? whole;
    const n = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
  });
export const text = (html: string) =>
  decode(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
const all = (html: string, re: RegExp) => [...html.matchAll(re)].map((m) => m[1] ?? "");

// `\b` knows only ASCII letters: it sees a word end inside "Maßstab" and none before "Öl".
const word = (inner: string) => `(?<!\\p{L})(?:${inner})(?!\\p{L})`;
const SIZE = new RegExp(
  `ma(?:ß|ss)e?(?!\\p{L})[^:]{0,40}:|^(?:\\p{L}*(?:durchmesser|höhe|länge|breite|tiefe|gewicht)|[hbltd]\\.|dm\\.?)[^\\d]{0,60}\\d|\\d\\s*(?:cm|mm|kg|g|m)(?!\\p{L})`,
  "iu",
);
const DATE = /\d{3,4}|(?<!\p{L})Jhd?(?!\p{L})|jahrhundert|undatiert|^o\. ?j\./iu;
/** "Hanau (Münzstand)", "Frankfurt (Darstellung)"; a year may stand there too: "1829 (Dargestellter Zustand)". */
const PLACE = /\((?:Münzstand|Münzstätte|Darstellung|Topografie|\p{Lu}\p{L}*ort)\)$/u;
/** What the loaded pages show as material or technique, for pages that show it without a subject. */
export const MATERIAL = new RegExp(
  [
    "papier|leinwand|silber|vergoldet|bronz|kupfer|messing|eisen|stahl|blech|metall|zinn|aluminium|galvanoplastik",
    "holz|hölzer|kirschbaum|hainbuche|rinde|glas|porzellan|fayence|keramik|steinzeug|steingut|marmor|sandstein|gestein|alabaster|gips",
    "seide|baumwoll|leinen|wollstoff|faservlies|kunstfaser|leder|knochen|elfenbein|kalkskelett|kunststoff|hartmasse|pressmasse|pappmaché|karton|pappe|pergament|wachs|lackspray",
    "bleistift|filzstift|kreide|tusche|aquarell|gouache|malerei|abzug|gelatine|albumin|emaille?",
    "lithogra|radierung|kupferstich|stahlstich|holzschnitt|holzstich|lichtdruck|offset|umdruck",
    word("gold|ton|wolle|blei|kohle|öl|samt|fell|haut|lack|eibe|stein|feder in|druck"),
  ].join("|"),
  "iu",
);
/** "Maßstab 1:25 000" stands among the materials of maps and models and is none. */
const SCALE = /^maßstab/i;

/** Values of one group of the side column that carry no label. */
interface Loose {
  /** After the people: place, date. */
  first: string[];
  /** After the object type: subject, material, size. */
  second: string[];
}

export interface ParsedPage {
  details: HmfDetails;
  loose: Loose;
}

/** Undefined when the page is not an object page of the old collection. */
export function parseHmfPage(html: string): ParsedPage | undefined {
  const page = html.replace(/<!--[\s\S]*?-->/g, "");
  const from = page.indexOf('class="os-meta"');
  const start = page.indexOf('class="os-full"');
  if (from < 0 || start < 0) return undefined;
  const d: HmfDetails = {};
  const body = page.slice(start, from);
  const gallery = page.slice(page.indexOf("os-gallery"), start);
  const share = page.indexOf("share-button-container", from);
  const meta = page.slice(from, share < 0 ? undefined : page.lastIndexOf("<", share));

  d.title = text(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(body)?.[1] ?? "") || undefined;
  const textStart = body.indexOf('class="page-text"');
  if (textStart >= 0) {
    const paragraphs = body.slice(textStart, body.indexOf('class="comment_list"', textStart) >>> 0);
    d.teaser = text(/<p class="hmf-anlesetext"[^>]*>([\s\S]*?)<\/p>/.exec(paragraphs)?.[1] ?? "") || undefined;
    d.text =
      all(paragraphs.replace(/<p class="hmf-anlesetext"[\s\S]*?<\/p>/, ""), /<p\b[^>]*>([\s\S]*?)<\/p>/g)
        .map(text)
        .filter(Boolean)
        .join(" ") || undefined;
  }
  const images = [...new Set(all(gallery, /<img\b[^>]*?\bsrc="([^"]+)"/g).filter((src) => src.includes("/os/images/")))];
  if (images.length) {
    d.image = decode(images[0]!);
    d.images = images.length;
  }
  const caption = text(/class="image-title"[^>]*>([\s\S]*?)<\/div>/.exec(gallery)?.[1] ?? "");

  const loose: Loose = { first: [], second: [] };
  meta.split(/<div\s+class="os-meta-group"\s*>/).slice(1).forEach((group, index) => {
    const element = group.split(/<div\s+class="os-m[ea]ta-element"\s*>/);
    // A person's details and the object type have their own nested blocks.
    for (const part of element) {
      const names = all(part, /class="os-artist"\s*>([\s\S]*?)<\/div>/g);
      if (names.length) {
        const blocks = part.split(/class="os-artist"/).slice(1);
        for (const block of blocks) {
          const name = text(/^\s*>([\s\S]*?)<\/div>/.exec(block)?.[1] ?? "");
          if (!name) continue;
          // "Unbekannt_nicht mehr verwenden": an entry the museum had retired.
          if (/^Unbekannt/.test(name)) {
            (d.people ??= []).push({ name: "Unbekannt" });
            continue;
          }
          const person: HmfPerson = { name };
          const items = all(block, /<li\b[^>]*>([\s\S]*?)<\/li>/g).map(text);
          const role = items
            .filter((i) => !/^(?:Suche nach|https?:)/.test(i))
            .flatMap((i) => i.split(", "))
            .filter((i) => i && !/^Autor(?:\/in)?$/.test(i))
            .join(", ");
          if (role) person.role = role;
          const gnd = /https?:\/\/d-nb\.info\/gnd\/\s*([\dX-]+)/.exec(decode(block))?.[1];
          if (gnd) person.gnd = gnd;
          (d.people ??= []).push(person);
        }
        continue;
      }
      if (part.includes('class="os-objectname"')) {
        d.type = text(/class="os-objectname"\s*>([\s\S]*?)<\/div>/.exec(part)?.[1] ?? "") || undefined;
        const words = all(part, /<li\b[^>]*>([\s\S]*?)<\/li>/g).map(text).filter((w) => w && !/^(?:https?:|\[\])/.test(w));
        if (words.length) d.keywords = [...new Set(words)];
        continue;
      }
      if (part === element[0]) continue;
      const value = text(part).replace(/ Mehr Info$/, "");
      if (!value) continue;
      if (/^Inv\./.test(value)) d.inventory = value.slice(4).trim() || undefined;
      else if (part.includes("field_term_os_collection_tid")) d.collection = value;
      else if (index === 0) loose.first.push(value);
      else if (index === 1) loose.second.push(value);
      else if (index === 2) (d.exhibition ??= []).push(value);
      else if (index === 3) d.owner = /^Historisches Museum Frankfurt(?: am Main)?$/.test(value) ? undefined : value;
      else if (index === 4) d.rights = value;
    }
  });
  d.rights ??= caption || undefined;
  if (caption && d.rights !== caption) d.rights = `${caption} / ${d.rights}`;
  return { details: d, loose };
}

/** How often a value stood in the subject's and in the material's place on pages that show both. */
export interface Vocabulary {
  subjects: Map<string, number>;
  materials: Map<string, number>;
}

/** Subjects that the loaded pages may show only on their own. */
const SUBJECTS = ["Zahlungsmittel"];
const withoutSizes = (values: string[]) => values.filter((v) => !SIZE.test(v));

export function vocabulary(pages: Iterable<ParsedPage>): Vocabulary {
  const v: Vocabulary = { subjects: new Map(SUBJECTS.map((s) => [s, 1])), materials: new Map() };
  const count = (map: Map<string, number>, value: string) => map.set(value, (map.get(value) ?? 0) + 1);
  for (const { loose } of pages) {
    const pair = withoutSizes(loose.second);
    if (pair.length !== 2) continue;
    count(v.subjects, pair[0]!);
    count(v.materials, pair[1]!);
  }
  return v;
}

/** A value seen in both places is settled only by a clear majority: "Fotografie" is not. */
function placeOf(value: string, words: Vocabulary): "subject" | "material" | undefined {
  const subject = words.subjects.get(value) ?? 0;
  const material = words.materials.get(value) ?? 0;
  if (subject + material === 0) return MATERIAL.test(value) ? "material" : undefined;
  if (subject >= material * 10) return "subject";
  if (material >= subject * 10 || (material > subject && MATERIAL.test(value))) return "material";
  return undefined;
}

/** Files the unlabelled values under their field, or under `unclear`. */
export function settle({ details, loose }: ParsedPage, words: Vocabulary): HmfDetails {
  const d: HmfDetails = { ...details };
  const unclear: string[] = [];
  const put = (key: "place" | "date" | "subject" | "material", value: string) => {
    if (d[key]) unclear.push(value);
    else d[key] = value;
  };

  if (loose.first.length === 2 && DATE.test(loose.first[1]!) && !PLACE.test(loose.first[1]!)) {
    put("place", loose.first[0]!);
    put("date", loose.first[1]!);
  } else
    for (const value of loose.first) {
      if (PLACE.test(value)) put("place", value);
      else if (DATE.test(value)) put("date", value);
      else unclear.push(value);
    }

  const sizes = loose.second.filter((v) => SIZE.test(v));
  if (sizes.length) d.size = sizes.join("; ");
  const rest = withoutSizes(loose.second);
  if (rest.length === 2 && !SCALE.test(rest[1]!)) {
    put("subject", rest[0]!);
    put("material", rest[1]!);
  } else
    for (const value of rest) {
      const key = SCALE.test(value) ? undefined : placeOf(value, words);
      if (key) put(key, value);
      else unclear.push(value);
    }
  if (unclear.length) d.unclear = unclear;
  return d;
}

/** Fields of a second source fill gaps only; both are named. */
function merged(a: HmfDetails, b: HmfDetails): HmfDetails {
  return { ...b, ...a, sources: [...(a.sources ?? []), ...(b.sources ?? [])] };
}

/**
 * Reads every page on disk and writes the index the search uses. No network. An object whose
 * page is missing gets what other sources say about its old number (`hmf-reiffenstein.ts`, the
 * lists in `hmf-commoncrawl.ts`) or, from METAhub alone, about its title. A loaded page is never
 * mixed with them, except that it keeps the manuscript entries: no object page has those.
 */
export function buildHmfDetails(dataDir: string): { index: HmfDetailsIndex; unreadable: string[] } {
  const pages = new Map<string, ParsedPage>();
  const unreadable: string[] = [];
  for (const id of loadedIds(dataDir)) {
    const page = parseHmfPage(readPage(dataDir, id));
    if (page) pages.set(id, page);
    else unreadable.push(id);
  }
  const words = vocabulary(pages.values());
  const objects = new Map([...pages].map(([id, page]) => [id, settle(page, words)]));
  const others = manuscriptDetails(dataDir);
  for (const [id, { manuscript, sources }] of others) {
    const own = objects.get(id);
    if (own)
      objects.set(id, { ...own, manuscript, sources: sources?.map((s) => ({ ...s, name: `${s.name} (nur der Manuskripteintrag)` })) });
  }
  const listFile = join(dataDir, HMF_INDEX_FILE);
  const listed = existsSync(listFile) ? (JSON.parse(readFileSync(listFile, "utf8")) as HmfIndex).objects : [];
  for (const [id, d] of metahubDetails(dataDir, listed)) if (!others.has(id)) others.set(id, d);
  for (const [id, d] of listDetails(dataDir)) {
    const known = others.get(id);
    others.set(id, known ? merged(known, d) : d);
  }
  for (const [id, d] of others) if (!objects.has(id)) objects.set(id, d);
  const index: HmfDetailsIndex = { builtAt: new Date().toISOString(), objects: Object.fromEntries(objects) };
  const file = join(dataDir, HMF_DETAILS_FILE);
  writeFileSync(`${file}.tmp`, JSON.stringify(index));
  renameSync(`${file}.tmp`, file);
  return { index, unreadable };
}

let cached: { file: string; mtime: number; index: HmfDetailsIndex } | undefined;

/** The index from the data folder; empty when no pages have been loaded yet. */
export function loadHmfDetails(dataDir: string): HmfDetailsIndex {
  const file = join(dataDir, HMF_DETAILS_FILE);
  if (!existsSync(file)) return { builtAt: "", objects: {} };
  const mtime = statSync(file).mtimeMs;
  if (cached?.file === file && cached.mtime === mtime) return cached.index;
  const index = JSON.parse(readFileSync(file, "utf8")) as HmfDetailsIndex;
  cached = { file, mtime, index };
  return index;
}
