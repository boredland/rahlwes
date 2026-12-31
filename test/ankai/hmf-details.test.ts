import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hmfAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/hmf";
import { HMF_DETAILS_FILE, buildHmfDetails, parseHmfPage, settle, vocabulary } from "../../.claude/skills/archivsuche/ankai/lib/hmf-details";
import { HMF_CDX_FILE, HMF_PAGES_DIR, HMF_SKIPPED_FILE, captures, isCoin, loadHmfPages } from "../../.claude/skills/archivsuche/ankai/lib/hmf-load";
import { crawlCopies, crawlIndex, listCopies, loadFromCommonCrawl, parseList } from "../../.claude/skills/archivsuche/ankai/lib/hmf-commoncrawl";
import { METAHUB_DIR, METAHUB_LIST } from "../../.claude/skills/archivsuche/ankai/lib/hmf-metahub";
import { REIFFENSTEIN_DIR, parseManuscript } from "../../.claude/skills/archivsuche/ankai/lib/hmf-reiffenstein";
import { HMF_INDEX_FILE, searchHmf } from "../../.claude/skills/archivsuche/ankai/lib/hmf";
import { rankAcrossSources } from "../../.claude/skills/archivsuche/ankai/lib/relevance";
import type { AnkaiEnv } from "../../.claude/skills/archivsuche/ankai/types";
import { noSignal } from "./helpers/mock-fetch";

/** An invented object in the page template of the former online collection. */
const element = (value: string, link = "combine=x") =>
  `<div class="os-meta-element"><a href="/onlinesammlung?${link}">${value}</a></div>`;
const group = (inner: string) => `<div\n class="os-meta-group">${inner}</div>`;
const artist = (name: string, role = "", gnd = "") =>
  `<div class="os-meta-element"><div class="os-artist"><p class="arrows"> ${name}</p></div>
   <div class="os-artist-details"><ul><!-- <li><a href="">nichts</a></li> --><li> </li><li>${role}</li>
   ${gnd ? `<li><a href="http://d-nb.info/gnd/\t${gnd}">http://d-nb.info/gnd/ ${gnd.slice(0, 3)}...</a></li>` : ""}
   <li><a href="/onlinesammlung?x=1">Suche nach Beteiligungen von: ${name}</a></li></ul></div>`;

interface Sample {
  title: string;
  people?: string;
  first?: string[];
  second?: string[];
  inventory?: string;
  rights?: string;
  text?: string;
}
const page = ({ title, people = artist("Erika Muster"), first = [], second = [], inventory = "X1", rights = "", text = "" }: Sample) => `
<div class="image-gallery os-gallery"><div class="single-image"><img class="i"
  src="https://historisches-museum-frankfurt.de/sites/default/files/os/images/a.jpg" alt="">
  <div class="image-title"> ${rights} </div></div></div>
<div class="os-full"><h1 class="hyphenate"> ${title} </h1>
<div class="page-text"><p class="hmf-anlesetext" >${text}</p><p style=" color: #000000; ">Mehr &amp; mehr<br /></p></div>
<div class="comment_list"><p>Kommentar eines Besuchers</p></div></div>
<div class="os-meta">${group(people + first.map((v) => element(v)).join("") + "</div>")}${group(
  `<div class="os-meta-element"><div class="os-objectname"><p> Lampe</p></div><div class="os-objectname-details"><ul>
   <li><a href="#">Lampe</a></li><li><a href="#">Hausrat*</a></li><li><a href="http://x">[]...</a></li></ul></div></div>${second.map((v) => element(v)).join("")}`,
)}${group(`<div class="os-mata-element"><a href="/onlinesammlung?field_term_os_collection_tid=8">Hausrat</a></div>`)}${group(
  `<div class="os-mata-element">Inv. ${inventory} </div>`,
)}${group(rights ? `<div class="os-mata-element">${rights}</div>` : "")}</div>
<div class="share-button-container"></div>`;

const read = (sample: Sample, others: Sample[] = []) => {
  const pages = [sample, ...others].map((s) => parseHmfPage(page(s))!);
  return settle(pages[0]!, vocabulary(pages));
};

describe("HMF object pages", () => {
  it("reads the labelled and the unlabelled values", () => {
    const d = read({
      title: "Lampe &quot;Mond&quot;",
      people: artist("Erika Muster", "Fotograf/in", "123456789"),
      first: ["Musterstadt (Herstellungsort)", "um 1900"],
      second: ["Beleuchtung", "Messing, Glas", "Höhe: 20 cm"],
      inventory: "B.1999.001",
      rights: "CC-BY-SA: Museum",
      text: "Eine Lampe.",
    });
    expect(d).toMatchObject({
      title: 'Lampe "Mond"',
      people: [{ name: "Erika Muster", role: "Fotograf/in", gnd: "123456789" }],
      place: "Musterstadt (Herstellungsort)",
      date: "um 1900",
      type: "Lampe",
      keywords: ["Lampe", "Hausrat*"],
      subject: "Beleuchtung",
      material: "Messing, Glas",
      size: "Höhe: 20 cm",
      collection: "Hausrat",
      inventory: "B.1999.001",
      rights: "CC-BY-SA: Museum",
      teaser: "Eine Lampe.",
      text: "Mehr & mehr",
    });
    expect(d.image).toMatch(/os\/images\/a\.jpg$/);
    expect(JSON.stringify(d)).not.toContain("Kommentar");
  });

  it("drops the role Autor/in, which the museum also gave to towns and princes", () => {
    expect(read({ title: "x", people: artist("Musterstadt", "Autor/in") }).people).toEqual([{ name: "Musterstadt" }]);
  });

  it("keeps an owner other than the museum, and reads a retired entry as unknown", () => {
    const lent = page({ title: "x", people: artist("Unbekannt_nicht mehr verwenden", "Organisation") }).replace(
      '<div class="os-mata-element">Inv.',
      '<div class="os-mata-element"><a href="#">Musterstiftung</a></div><div class="os-mata-element">Inv.',
    );
    expect(parseHmfPage(lent)!.details).toMatchObject({ owner: "Musterstiftung", people: [{ name: "Unbekannt" }], inventory: "X1" });
    expect(parseHmfPage(lent.replace("Musterstiftung", "Historisches Museum Frankfurt"))!.details.owner).toBeUndefined();
  });

  it("does not take the years in a place name for the dating", () => {
    const d = read({ title: "x", first: ["Grafschaft Muster (1603 bis 1847) (Münzstand)"] });
    expect(d.place).toBe("Grafschaft Muster (1603 bis 1847) (Münzstand)");
    expect(d.date).toBeUndefined();
  });

  it("takes a year with a remark in brackets for the dating, not for a place", () => {
    expect(read({ title: "x", first: ["1829 (Dargestellter Zustand laut Beschriftung)"] })).toMatchObject({ date: "1829 (Dargestellter Zustand laut Beschriftung)" });
    expect(read({ title: "x", first: ["Musterstadt (Darstellung)", "1891 (Datierung)"] })).toMatchObject({ place: "Musterstadt (Darstellung)", date: "1891 (Datierung)" });
  });

  it("takes a century for the dating however it is abbreviated", () => {
    expect(read({ title: "x", first: ["Ende 19. Jhd."] })).toMatchObject({ date: "Ende 19. Jhd." });
    expect(read({ title: "x", first: ["19. Jh."] })).toMatchObject({ date: "19. Jh." });
  });

  it("does not take a map scale for a size or a material", () => {
    const d = read({ title: "x", second: ["Modelle", "Maßstab 1:35", "Objektmaß: 25 x 50 cm"] }, [{ title: "y", second: ["Modelle", "Holz"] }]);
    expect(d).toMatchObject({ subject: "Modelle", size: "Objektmaß: 25 x 50 cm", unclear: ["Maßstab 1:35"] });
    expect(d.material).toBeUndefined();
    expect(read({ title: "x", second: ["Papier, Maßstab 1:500", "Blattmaß: 5 x 5 cm"] })).toMatchObject({ material: "Papier, Maßstab 1:500", size: "Blattmaß: 5 x 5 cm" });
  });

  it("files a lone value by what other pages show, and otherwise as unclear", () => {
    const pair = { title: "y", second: ["Beleuchtung", "Knöterich"] };
    expect(read({ title: "x", second: ["Beleuchtung"] }, [pair]).subject).toBe("Beleuchtung");
    expect(read({ title: "x", second: ["Knöterich"] }, [pair]).material).toBe("Knöterich");
    expect(read({ title: "x", second: ["Rätselhaft"] }, [pair]).unclear).toEqual(["Rätselhaft"]);
  });

  it("is undefined for a page that is not an object page", () => {
    expect(parseHmfPage("<h1>Seite nicht gefunden</h1>")).toBeUndefined();
  });
});

describe("HMF search over titles and details", () => {
  const objects = ["1", "2", "3", "4"].map((id) => ({ id, title: { "1": "Lampe von Goethe", "2": "Stuhl", "3": "Tisch", "4": "Taler 1602" }[id]!, url: `u${id}` }));
  const details = {
    "2": { people: [{ name: "Göthe, Anna" }], date: "1864", material: "Eichenholz", inventory: "B.1999.001" },
    "3": { teaser: "Aus dem Haus Goethe.", keywords: ["Möbel"] },
  };
  const ids = (q: string) => searchHmf(objects, q, details).map((h) => h.object.id);

  it("puts title hits first, then fields, then the description", () => {
    expect(ids("Goethe")).toEqual(["1", "2", "3"]);
    expect(searchHmf(objects, "Goethe", details).map((h) => h.inTitle)).toEqual([true, false, false]);
  });

  it("finds by dating, keyword and inventory number, and joins title and details", () => {
    expect(ids("1864")).toEqual(["2"]);
    expect(ids("Möbel")).toEqual(["3"]);
    expect(ids("Stuhl Goethe")).toEqual(["2"]);
    for (const q of ["B.1999.001", "Inv. B.1999.001", "b1999001"]) expect(ids(q)).toEqual(["2"]);
  });

  it("still finds an object without details by its title", () => {
    expect(ids("Taler")).toEqual(["4"]);
  });

  it("leaves out a text that stands on many objects", () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ id: `${i}`, title: `Blatt ${i}`, url: "u" }));
    const same = Object.fromEntries(many.map((o) => [o.id, { text: "Aus einem Klebealbum." }]));
    expect(searchHmf(many, "Klebealbum", same)).toEqual([]);
  });

  it("keeps a title hit above a details hit when results are ranked across sources", () => {
    const base = { source: "hmf", landingUrl: "u" };
    const ranked = rankAcrossSources({ name: "Göthe", limit: 5 }, [
      [
        { ...base, sourceId: "1", title: "Lampe von Goethe" },
        { ...base, sourceId: "2", title: "Stuhl", preview: "Göthe", matchedIn: "details" },
      ],
    ]);
    expect(ranked.map((r) => r.sourceId)).toEqual(["1", "2"]);
  });
});

/** Invented entries in the template of the manuscript site. */
const picture = (id: string, file: string) => `<div class="carousel-cell"><a href="/sites/default/files/x/images/${file}">
  <img loading="lazy" height="1" data-hmf-link="https://historisches-museum-frankfurt.de/node/${id}" title="Bild" src="x"></a></div>`;
const segment = (group: string, heading: string, date: string, body: string, pictures = "") => `<div class="segment segment_mit_datum"
  data-gruppe="${group}" data-page="0" data-zeile="1" data-band="6.0" data-seite="5" id="z">
  ${pictures && `<div class="segment_bildheader">${pictures}</div>`}
  <div class="segment_meta_ort">${heading}</div><div class="segment_meta_strasse"></div><div class="segment_meta_litera"></div>
  <div class="segment_content_datum"> ${date} </div><div class="segment_content_text"><div class="">${body}</div></div>
  <div class="segment_content_nachtrag"> </div><div class="segment_content_miniaturbilder"></div></div>`;
const list = (kind: string, tid: string, value: string, ids: string[]) => `<select id="x" name="field_term_os_${kind}_tid">
  <option value="All">- Alle - </option><option value="${tid}" selected="selected">${value}</option></select>
  <div class="row iart_online_sammlung">${ids.map((id) => `<a href="/de/node/${id}"><div class="field-content">T</div></a>`).join("")}
  <div class="result_count">2 Objekte total</div></div><a href="/de/node/99999">Fuß</a>`;

describe("HMF objects without a page of their own", () => {
  it("takes the inventory number and the entry for the old object number from the manuscript site", () => {
    const found = parseManuscript(
      segment("1", "Zur Lampe", "1. Mai 1850", "Ein Haus.", picture("91001", "R0001_1.jpg") + picture("91002", "Bibl.1%2C02_1.jpg")) +
        segment("1", "Zur Lampe", "2. Mai 1851", "Abgebrochen.") +
        segment("2", "Zum Stuhl", "[kein Datum]", "Ein anderes Haus."),
    );
    expect([...found.keys()]).toEqual(["91001", "91002"]);
    expect(found.get("91001")).toMatchObject({
      inventory: "R0001",
      manuscript: [{ where: "Band 6, Seite 5", heading: "Zur Lampe", text: "1. Mai 1850: Ein Haus. 2. Mai 1851: Abgebrochen." }],
    });
    expect(found.get("91001")!.people).toBeUndefined();
    expect(found.get("91002")!.inventory).toBe("Bibl.1,02");
  });

  it("reads what a list was narrowed to, and only the objects inside the list", () => {
    const url = "https://historisches-museum-frankfurt.de/de/onlinesammlung?field_term_os_collection_tid=8";
    expect(parseList(list("collection", "8", "Hausrat", ["91001", "91002"]), url)).toEqual({
      field: "collection",
      value: "Hausrat",
      ids: ["91001", "91002"],
    });
    expect(parseList(list("collection", "All", "- Alle -", ["91001"]), url)).toBeUndefined();
  });

  it("leaves out keyword lists, whose filter did nothing, and full-text searches", () => {
    const row = (query: string, timestamp = "1") =>
      JSON.stringify({ url: `https://historisches-museum-frankfurt.de/de/onlinesammlung?${query}`, status: "200", timestamp });
    const copies = listCopies([
      row("field_term_os_object_artist_tid=3&page=1"),
      row("language=de&field_term_os_object_artist_tid=3&page=1", "2"),
      row("field_term_os_object_social_tags=3"),
      row("combine=x&field_term_os_collection_tid=3"),
    ]);
    expect([...copies].map(([key, c]) => [key, c.timestamp])).toEqual([["object_artist=3&page=1", "2"]]);
  });
});

describe("HMF data folder", () => {
  let dir: string;
  const objects = [
    { id: "91000", title: "Lampe", url: "u" },
    { id: "91001", title: "Stuhl", url: "u" },
    { id: "28000", title: "Dukat 1602", url: "u" },
  ];
  const cdx = objects
    .map((o) => `k 20250901000000 https://historisches-museum-frankfurt.de/node/${o.id} 200 text/html 1 D`)
    .join("\n");
  const asked: string[] = [];
  const slept: number[] = [];
  const answer = (...queue: (() => Response)[]) =>
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      return (queue.length > 1 ? queue.shift()! : queue[0]!)();
    });
  const good = () => new Response(page({ title: "Lampe", rights: "Public Domain" }));
  const load = (options = {}) => loadHmfPages(dir, objects, { gapMs: 0, sleep: async (ms) => void slept.push(ms), ...options });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hmf-"));
    writeFileSync(join(dir, HMF_CDX_FILE), gzipSync(cdx));
    writeFileSync(join(dir, HMF_INDEX_FILE), JSON.stringify({ fetchedAt: "2026-12-19T10:00:00Z", source: "x", objects }));
    asked.length = 0;
    slept.length = 0;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  });

  it("knows coins by range and title together, and keeps the rest", () => {
    expect(isCoin({ id: "28000", title: "½ Dukat 1602" })).toBe(true);
    expect(isCoin({ id: "81277", title: "Ludwig I., 1Kupferpfennig, 1819" })).toBe(true);
    expect(isCoin({ id: "85411", title: "Bayern, Herzog Albert I., 1353 - 1404" })).toBe(false);
    expect(isCoin({ id: "33891", title: "Medaille zu 12 Dukaten auf die Wahl Ferdinands II." })).toBe(false);
    expect(isCoin({ id: "72200", title: "Medaille auf die große Feuersbrunst" })).toBe(false);
  });

  it("takes the newest copy with status 200", () => {
    const copies = captures(`k 2024 https://m.de/node/7 200 text/html 1 D\nk 2025 https://m.de/node/7 200 text/html 1 D\nk 2026 https://m.de/node/7 301 text/html 1 D`);
    expect(copies.get("7")!.map((c) => c.timestamp)).toEqual(["2025"]);
  });

  it("loads each page once, skips coins and lists them, follows a move to another capture", async () => {
    answer(() => new Response(null, { status: 302, headers: { location: "https://web.archive.org/web/20250101000000/https://m.de/node/1" } }), good);
    expect(await load()).toMatchObject({ loaded: 2, failed: 0, remaining: 0 });
    expect(asked).toHaveLength(3);
    expect(asked[1]).toContain("/web/20250101000000id_/");
    expect(JSON.parse(readFileSync(join(dir, HMF_SKIPPED_FILE), "utf8")).nummern).toEqual(["28000"]);
    await load();
    expect(asked).toHaveLength(3);
    await load({ coins: true });
    expect(asked).toHaveLength(4);
  });

  it("ends at the first refusal, keeps its wording, and starts again only when that is settled", async () => {
    answer(() => new Response("<p>suspected abusive bot traffic</p>", { status: 429 }), good);
    const refused = "HTTP 429 <p>suspected abusive bot traffic</p>";
    expect(await load()).toMatchObject({ loaded: 0, failed: 0, remaining: 2, stopped: "abgelehnt", refused });
    expect(await load()).toMatchObject({ stopped: "abgelehnt", refused });
    expect(asked).toHaveLength(1);
    expect(await load({ cleared: true })).toMatchObject({ loaded: 2 });
  });

  it("takes a refused connection and a notice sent with status 200 for refusals too", async () => {
    answer(() => {
      throw new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED 1.2.3.4:443") });
    });
    expect(await load()).toMatchObject({ stopped: "abgelehnt" });
    answer(() => new Response("Too many requests from your network"));
    expect(await load({ cleared: true })).toMatchObject({ stopped: "abgelehnt", loaded: 0 });
    expect(asked).toHaveLength(2);
  });

  it("waits 30 seconds between requests, redirects included, and not past its time budget", async () => {
    answer(() => new Response(null, { status: 302, headers: { location: "https://web.archive.org/web/20250101000000/https://m.de/node/1" } }), good);
    await load({ gapMs: undefined });
    expect(slept).toHaveLength(2);
    expect(Math.min(...slept)).toBeGreaterThan(29_000);
    rmSync(join(dir, HMF_PAGES_DIR), { recursive: true });
    expect(await load({ gapMs: undefined, minutes: 0.1 })).toMatchObject({ remaining: 2, stopped: "zeit" });
    expect(asked).toHaveLength(3);
  });

  it("asks for each page once and never stores a wrong one", async () => {
    answer(() => new Response("<h1>Fehler</h1>"));
    expect(await load()).toMatchObject({ loaded: 0, failed: 2, remaining: 0, givenUp: 2 });
    await load();
    expect(asked).toHaveLength(2);
    expect(existsSync(join(dir, HMF_PAGES_DIR, "91000.html.gz"))).toBe(false);
  });

  it("takes the newest German copy from Common Crawl, by byte range, once", async () => {
    const line = (path: string, timestamp: string, status = "200") =>
      JSON.stringify({ url: `https://historisches-museum-frankfurt.de/${path}`, status, timestamp, filename: "f.warc.gz", offset: "10", length: "5" });
    const listing = [line("de/node/91000", "2024"), line("de/node/91000", "2025"), line("de/node/91000?language=en", "2026"), line("de/node/91001", "2025", "404")];
    expect(crawlCopies(listing).get("91000")!.timestamp).toBe("2025");

    mkdirSync(join(dir, "hmf-commoncrawl"));
    writeFileSync(join(dir, "hmf-commoncrawl", "collinfo.json"), JSON.stringify([{ id: "CC-MAIN-2025-10" }, { id: "CC-MAIN-2026-10" }]));
    const ranges: string[] = [];
    writeFileSync(join(dir, "hmf-commoncrawl", "CC-MAIN-2025-10.jsonl.gz"), gzipSync(listing.join("\n")));
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      asked.push(url);
      ranges.push((init.headers as Record<string, string>).range!);
      return new Response(gzipSync(`WARC/1.0\r\n\r\nHTTP/1.1 200 OK\r\n\r\n${page({ title: "Lampe" })}`), { status: 206 });
    });
    const run = () => loadFromCommonCrawl(dir, objects, { gapMs: 0 });
    expect(await run()).toMatchObject({ loaded: 1, failed: 0, missing: 1, unanswered: [] });
    expect(ranges).toEqual(["bytes=10-14"]);
    await run();
    expect(asked).toHaveLength(1);
  });

  it("finds every index block about the site by byte ranges, also the lines in the block before", async () => {
    const key = (n: number) => `de,historisches-museum-frankfurt)/de/node/${n}`;
    const row = (k: string) => `${k} 20250101000000 ${JSON.stringify({ url: k, status: "200" })}`;
    const blocks = [
      ...Array.from({ length: 60 }, (_, i) => [`de,a${100 + i})/`]),
      ["de,historisches-museum-berlin)/", key(91000)],
      [key(91001), key(91002)],
      [key(91003), "de,historisches-museum-frankfurt,blog)/"],
      ...Array.from({ length: 60 }, (_, i) => [`de,z${100 + i})/`]),
    ];
    const packed = blocks.map((keys) => gzipSync(keys.map(row).join("\n")));
    let offset = 0;
    const cluster = blocks
      .map((keys, i) => {
        const line = `${keys[0]} 20250101000000\tcdx-1.gz\t${offset}\t${packed[i]!.length}\t${i}`;
        offset += packed[i]!.length;
        return line;
      })
      .join("\n");
    const files: Record<string, Buffer> = { "cluster.idx": Buffer.from(cluster), "cdx-1.gz": Buffer.concat(packed) };
    const get = async (url: string, from: number, to: number) => {
      const file = files[url.split("/").pop()!]!;
      return { status: 206, body: new Uint8Array(file.subarray(from, to + 1)), total: file.length };
    };
    const lines = (await crawlIndex("CC-MAIN-2025-10", get, 300))!.map((l) => JSON.parse(l));
    expect(lines.map((l) => l.url)).toEqual([91000, 91001, 91002, 91003].map(key));
    expect(lines[0].timestamp).toBe("20250101000000");
  });

  it("names a crawl whose index broke off instead of taking it for empty", async () => {
    mkdirSync(join(dir, "hmf-commoncrawl"));
    writeFileSync(join(dir, "hmf-commoncrawl", "collinfo.json"), JSON.stringify([{ id: "CC-MAIN-2025-10" }]));
    vi.stubGlobal("fetch", async () => new Response('{"url": "https://hist'));
    expect((await loadFromCommonCrawl(dir, objects, { gapMs: 0 })).unanswered).toEqual(["CC-MAIN-2025-10"]);
  });

  it("fills objects without a page from the other sources and adds only the manuscript entry to a loaded page", async () => {
    for (const sub of [HMF_PAGES_DIR, REIFFENSTEIN_DIR, "hmf-commoncrawl"]) mkdirSync(join(dir, sub));
    writeFileSync(join(dir, HMF_PAGES_DIR, "91000.html.gz"), gzipSync(page({ title: "Lampe" })));
    writeFileSync(
      join(dir, REIFFENSTEIN_DIR, "band-6.0.html.gz"),
      gzipSync(segment("1", "Zum Stuhl", "1850", "Hier wohnte Balduin Probst.", picture("91000", "R9_1.jpg") + picture("91001", "R8_1.jpg"))),
    );
    const listed = { field: "artist", value: "Muster, Erika", ids: ["91001"] };
    writeFileSync(join(dir, "hmf-commoncrawl", "listen.jsonl"), `${JSON.stringify({ key: "k", url: "https://x.test/l", list: listed })}\n`);
    const { objects: built } = buildHmfDetails(dir).index;
    expect(built["91000"]).toMatchObject({ inventory: "X1" });
    expect(built["91000"]).toMatchObject({ manuscript: [{ heading: "Zum Stuhl" }], sources: [{ name: expect.stringContaining("nur der Manuskripteintrag") }] });
    expect(built["91001"]).toMatchObject({ inventory: "R8", people: [{ name: "Erika Muster" }], sources: [{}, { url: "https://x.test/l" }] });

    const res = await hmfAdapter.search({ name: "Balduin Probst", limit: 5 }, { env: { dataDir: dir } as AnkaiEnv, signal: noSignal });
    expect(res.records.map((r) => r.sourceId).sort()).toEqual(["91000", "91001"]);
    res.records.sort((a, b) => b.sourceId.localeCompare(a.sourceId));
    expect(res.records[0]).toMatchObject({ sourceId: "91001", matchedIn: "details" });
    expect(res.records[0]!.date).toBeUndefined();
    expect(res.records[0]!.preview).toMatch(/^Reiffensteins Manuskript zum Ort: /);
    expect(res.records[0]!.facts!.map((f) => f.label)).toContain("Angaben aus");
  });

  it("matches METAhub by title only where it is the same and stands once in either list", async () => {
    const titles = ["Vase", "Krug", "Krug", "Teller", "Kanne"];
    const listed = titles.map((title, i) => ({ id: String(91000 + i), title, url: "u" }));
    writeFileSync(join(dir, HMF_INDEX_FILE), JSON.stringify({ fetchedAt: "2026-12-19T10:00:00Z", source: "x", objects: listed }));
    const metahub = ["Vase", "Krug", "Teller", "Teller", "Kanne, blau"];
    writeFileSync(
      join(dir, METAHUB_LIST),
      metahub.map((Titel, i) => JSON.stringify({ url: `https://meta.test/${i}`, fields: { Titel } })).join("\n"),
    );
    mkdirSync(join(dir, METAHUB_DIR));
    const item = (label: string, value: string) =>
      `<span class="object-metadata__item-title">${label}</span> <span class="object-metadata__item-subtitle">${value}</span>`;
    const store = (id: string, title: string) =>
      writeFileSync(
        join(dir, METAHUB_DIR, `${id}.html.gz`),
        gzipSync(
          `<div class="richtext richtext--regular"><p>Ein Gefäß.</p></div>${item("Titel", title)}${item("Inventarnummer", "X5")}` +
            `${item("Ku\u0308nstler(in) / Hersteller(in)", "Erika Muster")}${item("Datierung", "um 1900")}` +
            `${item("Objektbezeichnung", "Unbekannt")}${item("Institution", "Historisches Museum Frankfurt")}`,
        ),
      );
    store("91000", "Vase");
    store("91001", "Krug");
    store("91003", "Teller");
    store("91004", "Kanne, blau");
    const { objects: built } = buildHmfDetails(dir).index;
    expect(Object.keys(built)).toEqual(["91000"]);
    expect(built["91000"]).toMatchObject({ inventory: "X5", date: "um 1900", people: [{ name: "Erika Muster" }], text: "Ein Gefäß." });
    expect(built["91000"]!.type).toBeUndefined();

    const res = await hmfAdapter.search({ name: "Erika Muster", limit: 5 }, { env: { dataDir: dir } as AnkaiEnv, signal: noSignal });
    expect(res.records[0]!.facts).toContainEqual({
      label: "Angaben aus",
      value: "METAhub Frankfurt (Zuordnung über den gleichen Titel; Texte CC-BY-SA 3.0), https://meta.test/0",
    });
  });

  it("shows dating, people, picture and rights in the search result", async () => {
    mkdirSync(join(dir, HMF_PAGES_DIR));
    writeFileSync(join(dir, HMF_PAGES_DIR, "91000.html.gz"), gzipSync(page({ title: "Lampe", first: ["um 1900"], rights: "Public Domain" })));
    buildHmfDetails(dir);
    expect(existsSync(join(dir, HMF_DETAILS_FILE))).toBe(true);
    const res = await hmfAdapter.search({ name: "Erika Muster", limit: 5 }, { env: { dataDir: dir } as AnkaiEnv, signal: noSignal });
    expect(res.basis).toBe("details:1");
    expect(res.records).toHaveLength(1);
    expect(res.records[0]).toMatchObject({
      sourceId: "91000",
      date: "um 1900",
      reference: "Inv. X1, Online-Sammlung Nr. 91000",
      matchedIn: "details",
      image: { rights: "Public Domain" },
    });
    expect(res.records[0]!.facts).toContainEqual({ label: "Beteiligt", value: "Erika Muster" });
  });
});
