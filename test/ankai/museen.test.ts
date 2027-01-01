import { afterEach, describe, expect, it, vi } from "vitest";
import { europeanaAdapter, europeanaQuery, parseEuropeana } from "../../.claude/skills/archivsuche/ankai/adapters/europeana";
import { PAGE_STEP, parseStaedelWork, staedelAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/staedel";
import { makAdapter, PAGE_SIZE as MAK_PAGE, parseMakDetail, parseMakList } from "../../.claude/skills/archivsuche/ankai/adapters/mak";
import { lostArtAdapter, parseLostArt } from "../../.claude/skills/archivsuche/ankai/adapters/lostart";
import { parseProveana, proveanaAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/proveana";
import { isAnubis } from "../../.claude/skills/archivsuche/ankai/lib/fetch-page";
import { linkOutProviders } from "../../.claude/skills/archivsuche/ankai/providers";
import { museumDigitalAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/museum-digital";
import { SourceUnavailable } from "../../.claude/skills/archivsuche/ankai/lib/unavailable";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal, type MockFetch } from "./helpers/mock-fetch";

// The pauses in front of an Anubis page would outlast the test.
vi.mock("node:timers/promises", () => ({ setTimeout: async () => undefined }));

let mock: MockFetch | undefined;
afterEach(() => mock?.restore());

const ctx = (env: Partial<AnkaiEnv> = {}): Ctx => ({ env: env as AnkaiEnv, signal: noSignal });

// Invented objects in the shapes the two APIs answered with on 2026-12-31.
const MD_LIST = [
  { objekt_id: 11, objekt_name: "Teekanne mit &quot;Stempel&quot;", objekt_inventarnr: "X 1", institution_name: "Museum A", image: "data/hessen/images/1/200w_a.jpg", total: 30 },
  { objekt_id: 12, objekt_name: "Brief", objekt_inventarnr: "X 2", institution_name: "Museum B", total: 30 },
];
const MD_OBJECT = {
  object_id: 11,
  object_name: "Teekanne mit &quot;Stempel&quot;",
  object_type: "Teekanne",
  object_inventory_number: "X 1",
  object_description: "Aus dem Besitz der Familie <b>Beispiel</b>.",
  object_material_technique: "Porzellan",
  object_institution: { institution_name: "Museum A" },
  md_subset: "hessen",
  object_images: [{ folder: "images/1", filename_loc: "a.jpg", preview: "200w_a.jpg", rights: "CC BY", owner: "Fotografin X", is_main: "j" }],
  object_events: [
    { event_type_name: "Wurde genutzt", people: { people_display_name: "Erna Beispiel (1890-1960)" }, place: { place_name: "Frankfurt am Main" }, time: { time_name: "1920-1930" } },
  ],
  object_tags: [{ tag_name: "Haushalt" }],
};

describe("museum-digital", () => {
  it("reads each hit's object page in German and heads the hit with the object, not the person", async () => {
    mock = installMockFetch([
      { match: "/json/objects?", body: MD_LIST },
      { match: "/json/object/11", body: MD_OBJECT },
      { match: "/json/object/12", status: 500, body: "x" },
    ]);
    const res = await museumDigitalAdapter.search({ name: "Beispiel", limit: 2 }, ctx());
    const list = new URL(mock.calls[0]!.url);
    expect(list.searchParams.get("s")).toBe("Beispiel");
    expect(list.searchParams.get("gbreitenat")).toBe("2");
    expect(mock.calls.find((c) => c.url.includes("/json/object/11"))!.headers["accept-language"]).toBe("de");

    const [pot, letter] = res.records;
    expect(pot).toMatchObject({
      source: "museum-digital",
      title: 'Teekanne mit "Stempel"',
      date: "1920-1930",
      documentType: "Teekanne",
      holdingInstitution: "Museum A",
      reference: "X 1",
      landingUrl: "https://global.museum-digital.org/object/11",
      preview: "Aus dem Besitz der Familie Beispiel .",
      image: { url: "https://global.museum-digital.org/data/hessen/images/1/200w_a.jpg", rights: "CC BY, Fotografin X" },
    });
    expect(pot!.personName).toBeUndefined();
    expect(pot!.facts).toContainEqual({ label: "Wurde genutzt", value: "Erna Beispiel (1890-1960), Frankfurt am Main, 1920-1930" });
    // A failed object page keeps the hit with what the list gave, and says so.
    expect(letter).toMatchObject({ title: "Brief", holdingInstitution: "Museum B", reference: "X 2" });
    expect(res.note).toMatch(/1 Objektseite/);
    expect(res).toMatchObject({ total: 30, cursor: "2" });
  });

  it("pages with the offset it was handed", async () => {
    mock = installMockFetch([
      { match: "/json/objects?", body: [{ ...MD_LIST[1], total: 3 }] },
      { match: "/json/object/", body: MD_OBJECT },
    ]);
    const res = await museumDigitalAdapter.search({ name: "Beispiel", limit: 2, cursor: "2" }, ctx());
    expect(new URL(mock.calls[0]!.url).searchParams.get("startwert")).toBe("2");
    expect(res.cursor).toBeUndefined();
  });

  it("takes its 404 'no results' for no hits, and any other 404 for a failure", async () => {
    mock = installMockFetch([{ match: "/json/objects?", status: 404, body: { status: "Error", msg: "There are no results for this query." } }]);
    expect(await museumDigitalAdapter.search({ name: "Xqz", limit: 5 }, ctx())).toEqual({ records: [], total: 0 });
    mock.restore();
    mock = installMockFetch([{ match: "/json/objects?", status: 404, body: { status: "error", code: 404, msg: "Not Found" } }]);
    await expect(museumDigitalAdapter.search({ name: "Xqz", limit: 5 }, ctx())).rejects.toThrow(/HTTP 404/);
  });
});

const EU_ITEM = {
  id: "/123/abc",
  title: ["Haus Beispiel in Frankfurt"],
  type: "IMAGE",
  year: ["1905"],
  dataProvider: ["Museum C"],
  country: ["Germany"],
  dcCreator: ["Fotograf Y"],
  dcDescription: ["Straßenansicht."],
  edmIsShownAt: ["https://museum-c.example/obj/1"],
  edmPreview: ["https://api.europeana.eu/thumbnail/v2/url.json?uri=x"],
  rights: ["http://creativecommons.org/licenses/by/4.0/"],
};

describe("Europeana", () => {
  it("searches the name as a phrase in both spellings", () => {
    expect(europeanaQuery("Müller")).toBe('("Müller" OR "Mueller")');
    expect(europeanaQuery("Anna Fleisch")).toBe('"Anna Fleisch"');
  });

  it("is not configured without a key, and never reports that as no hits", async () => {
    mock = installMockFetch([]);
    await expect(europeanaAdapter.search({ name: "Beispiel", limit: 5 }, ctx())).rejects.toBeInstanceOf(SourceUnavailable);
    expect(mock.calls).toHaveLength(0);
  });

  it("takes a refused key for not configured, without the key in the message", async () => {
    mock = installMockFetch([{ match: "api.europeana.eu", status: 401, body: { success: false, error: "Invalid API key" } }]);
    const err = await europeanaAdapter.search({ name: "Beispiel", limit: 5 }, ctx({ EUROPEANA_KEY: "geheim-123" })).catch((e) => e);
    expect(err).toBeInstanceOf(SourceUnavailable);
    expect(err.state).toBe("not-configured");
    expect(String(err.message)).not.toContain("geheim-123");
  });

  it("maps an item and pages from its 1-based start", async () => {
    mock = installMockFetch([{ match: "api.europeana.eu", body: { success: true, totalResults: 7, items: [EU_ITEM] } }]);
    const res = await europeanaAdapter.search({ name: "Beispiel", limit: 1, cursor: "3" }, ctx({ EUROPEANA_KEY: "k" }));
    expect(new URL(mock.calls[0]!.url).searchParams.get("start")).toBe("4");
    expect(res).toMatchObject({ total: 7, cursor: "4" });
    expect(res.records[0]).toMatchObject({
      source: "europeana",
      title: "Haus Beispiel in Frankfurt",
      date: "1905",
      documentType: "Bild",
      holdingInstitution: "Museum C",
      landingUrl: "https://www.europeana.eu/item/123/abc",
      preview: "Straßenansicht.",
    });
    expect(res.records[0]!.personName).toBeUndefined();
    expect(res.records[0]!.facts).toContainEqual({ label: "Urheber", value: "Fotograf Y" });
    expect(res.records[0]!.facts).toContainEqual({ label: "Beim Museum/Archiv", value: "https://museum-c.example/obj/1" });
  });

  it("stops paging at Europeana's limit of 1,000", async () => {
    mock = installMockFetch([{ match: "api.europeana.eu", body: { success: true, totalResults: 5000, items: parseEuropeana([EU_ITEM, EU_ITEM]).map(() => EU_ITEM) } }]);
    const res = await europeanaAdapter.search({ name: "Beispiel", limit: 2, cursor: "998" }, ctx({ EUROPEANA_KEY: "k" }));
    expect(res.cursor).toBeUndefined();
  });
});

// An invented work page with the markup of the Städel's work pages (2026-12-31).
const STAEDEL_WORK = `<html><body>
<dl class="dsProperty horizontal"><dt class="dsProperty__caption">Titel</dt><dd class="dsProperty__text">Bildnis der Erna Beispiel (1890&ndash;1960)</dd></dl>
<dl class="dsProperty horizontal"><dt class="dsProperty__caption">Objektart</dt><dd class="dsProperty__value"><ul class="dsTermList inline"><li class="dsTermList__item"><a class="dsTerm" href="x">Gemälde</a></li></ul></dd></dl>
<dl class="dsProperty"><dt class="dsProperty__caption">Erwerbung</dt><dd class="dsProperty__text">Erworben 1941 von der Kunsthandlung &bdquo;Beispiel&ldquo;</dd></dl>
<div class="dsUiExpandable"><div class="dsUiExpandable__viewport"><div class="dsUiExpandable__content"><h3>Über das Werk</h3>
<p>Ein <em>erfundenes</em> Bildnis.</p></div></div></div>
<dl class="dsProperty horizontal"><dt class="dsProperty__caption">Objektgeschichte</dt><dd class="dsProperty__text">
<div class="dsObjectHistory"><div class="dsObjectHistory__line">
  <div class="dsObjectHistory__item">... </div>
  <div class="dsObjectHistory__item"> Erna Beispiel, Frankfurt am Main</div>
  <div class="dsObjectHistory__item">... </div>
  <div class="dsObjectHistory__item"> Kunsthandlung Beispiel, 1941</div>
</div>
  <div class="dsObjectHistory__item"> verkauft an die Stadt Frankfurt am Main, 1941.</div>
</div>
</dd></dl></body></html>`;

const staedelDoc = (id: number) => ({
  id,
  title: "Bildnis der Erna Beispiel…",
  creator: "Maler Z",
  production: "1925",
  number: `SG ${id}`,
  dimensions: "50 x 40 cm",
  location: "depot",
  copyright: "",
  url: `https://sammlung.staedelmuseum.de/de/werk/werk-${id}`,
  image: { srcset: `https://cdn.staedelmuseum.de/images/a/b/${id}/thumb-sm.jpg 79w,https://cdn.staedelmuseum.de/images/a/b/${id}/thumb-md.jpg 158w` },
});

describe("Städel", () => {
  it("reads acquisition, the whole title and the provenance chain, keeping a gap inside it", () => {
    expect(parseStaedelWork(STAEDEL_WORK)).toEqual({
      title: "Bildnis der Erna Beispiel (1890–1960)",
      acquisition: "Erworben 1941 von der Kunsthandlung „Beispiel“",
      provenance: ["Erna Beispiel, Frankfurt am Main", "…", "Kunsthandlung Beispiel, 1941", "verkauft an die Stadt Frankfurt am Main, 1941."],
      objectType: "Gemälde",
      text: "Ein erfundenes Bildnis.",
    });
  });

  it("maps a hit with its work page and pages within the Städel's pages of 120", async () => {
    const docs = Array.from({ length: PAGE_STEP + 10 }, (_, i) => staedelDoc(i + 1));
    mock = installMockFetch([
      { match: "/api/search?", body: { numDocuments: 300, documents: docs } },
      { match: "/de/werk/", body: STAEDEL_WORK, headers: { "content-type": "text/html" } },
    ]);
    const res = await staedelAdapter.search({ name: "Beispiel", limit: 5, cursor: "118" }, ctx());
    const search = new URL(mock.calls[0]!.url);
    expect(search.searchParams.get("lang")).toBe("de");
    expect(search.searchParams.get("p")).toBeNull(); // offset 118 is still on page 1
    // The ten extra documents belong to the next page, so only 119 and 120 come back.
    expect(res.records.map((r) => r.sourceId)).toEqual(["119", "120"]);
    expect(res.cursor).toBe("120");
    expect(res.records[0]).toMatchObject({
      source: "staedel",
      title: "Bildnis der Erna Beispiel (1890–1960)",
      date: "1925",
      documentType: "Gemälde",
      reference: "SG 119",
      image: { url: "https://cdn.staedelmuseum.de/images/a/b/119/thumb-md.jpg" },
    });
    expect(res.records[0]!.facts).toContainEqual({ label: "Standort", value: "im Depot" });
    expect(res.records[0]!.facts).toContainEqual({
      label: "Provenienz",
      value: "Erna Beispiel, Frankfurt am Main → … → Kunsthandlung Beispiel, 1941 → verkauft an die Stadt Frankfurt am Main, 1941.",
    });
  });

  it("asks for page 2 from offset 120 and keeps a hit whose work page failed", async () => {
    mock = installMockFetch([
      { match: "/api/search?", body: { numDocuments: 121, documents: [staedelDoc(121)] } },
      { match: "/de/werk/", status: 500, body: "x" },
    ]);
    const res = await staedelAdapter.search({ name: "Beispiel", limit: 5, cursor: "120" }, ctx());
    expect(new URL(mock.calls[0]!.url).searchParams.get("p")).toBe("2");
    expect(res.records[0]).toMatchObject({ title: "Bildnis der Erna Beispiel…", reference: "SG 121" });
    expect(res.note).toMatch(/1 Werkseite/);
    expect(res.cursor).toBeUndefined();
  });
});

// Invented objects in the markup of the MAK's result and object pages (2027-01-01).
const makId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const makCard = (n: number) => `
<div class="col-md-6 col-lg-3 card-view-item"><div class="teaser"><a href="/detail/collection/${makId(n)}"><h3>Karte ${n}</h3></a></div></div>
<div class="col-md-12 list-view-item"><div class="teaser"><a href="/detail/collection/${makId(n)}">
<img src="/collection/${makId(n)}_MEDIUM.jpg" class="list-view-img" alt="x"><div class="text"><h3>
<span class="list-main-title">Teekanne ${n}</span>
<span class="list-subjects">  Manufaktur Beispiel   ;   Erna Beispiel </span></h3>
<p class="list-date">um 1900</p></div></a></div></div>`;
const makList = (total: number, from: number, count: number) =>
  `<main class="main tpl-result"><h1>${total.toLocaleString("de-DE")} Ergebnisse</h1>${Array.from({ length: count }, (_, i) => makCard(from + i)).join("")}</main>`;
const MAK_EMPTY = `<h1>Keine Ergebnisse</h1><p>Der aktuelle Suchbegriff ergab leider keine Ergebnisse.</p><p>0 Ergebnisse</p>`;
const MAK_DETAIL = `<img src="/collection/x_MEDIUM.jpg" class="iiif-image" data-id="y" alt="Objektabbildung zoomen Bauchige Teekanne mit &quot;Stempel&quot;." data-credit="Foto: Beispiel © Museum">
<div class="collapse in" id="collapseDetails"><div class="meta">
<h5 class="label">Titel</h5><p class="meta">Teekanne mit Deckel<br></p>
<h5 class="label">Beteiligte</h5><p class="meta"><a href="x">Erna Beispiel</a> (Entwurf) <sup><a class="gnd" href="g">GND</a></sup>
<br><a href="x"> Manufaktur Beispiel</a> (Herstellung) <sup><a class="gnd" href="g">GND</a></sup></p>
<h5 class="label">Datierung</h5><p class="meta">1905 (Herstellung)<br />1900 (Entwurf)<br /></p>
<h5 class="label">Material / Technik</h5><p class="meta materialtech">Porzellan, glasiert</p>
<h5 class="label">Objektbezeichnung</h5><p class="meta">Teekanne</p>
<h5 class="label">Inventarnummer</h5><p class="meta">4711</p>
<h5 class="label">Zugang</h5><p class="meta">Ankauf; 01.02.1939; Kunsthandlung Beispiel, Frankfurt am Main</p>
<h5 class="label">Titel</h5><p class="meta">Teekanne mit Deckel (Druckfassung)</p>
</div></div>`;

describe("Museum Angewandte Kunst", () => {
  it("reads the hits and the total of a result page, and 0 from the empty one", () => {
    const list = parseMakList(makList(1234, 1, 2));
    expect(list.total).toBe(1234);
    expect(list.hits).toHaveLength(2); // the card view repeats each hit and is skipped
    expect(list.hits[0]).toEqual({
      id: makId(1),
      title: "Teekanne 1",
      people: "Manufaktur Beispiel; Erna Beispiel",
      date: "um 1900",
      image: `https://sammlung-digital.museumangewandtekunst.de/collection/${makId(1)}_MEDIUM.jpg`,
    });
    expect(parseMakList(MAK_EMPTY)).toEqual({ total: 0, hits: [] });
    expect(() => parseMakList("<html>Wartung</html>")).toThrow(/Trefferzahl/);
  });

  it("reads the first copy of the object data, with roles and without the GND links", () => {
    expect(parseMakDetail(MAK_DETAIL)).toEqual({
      fields: {
        Titel: "Teekanne mit Deckel",
        Beteiligte: "Erna Beispiel (Entwurf); Manufaktur Beispiel (Herstellung)",
        Datierung: "1905 (Herstellung); 1900 (Entwurf)",
        "Material / Technik": "Porzellan, glasiert",
        Objektbezeichnung: "Teekanne",
        Inventarnummer: "4711",
        Zugang: "Ankauf; 01.02.1939; Kunsthandlung Beispiel, Frankfurt am Main",
      },
      description: 'Bauchige Teekanne mit "Stempel".',
      credit: "Foto: Beispiel © Museum",
    });
  });

  it("pages within pages of 50 and maps a hit with its object page", async () => {
    mock = installMockFetch([
      { match: "/suche/collection/ergebnisse?", body: makList(120, 51, MAK_PAGE), headers: { "content-type": "text/html" } },
      { match: "/detail/collection/", body: MAK_DETAIL, headers: { "content-type": "text/html" } },
    ]);
    const res = await makAdapter.search({ name: "Beispiel", limit: 5, cursor: "98" }, ctx());
    const search = new URL(mock.calls[0]!.url);
    expect(search.searchParams.get("query")).toBe("Beispiel");
    expect(search.searchParams.get("page")).toBe("1");
    expect(search.searchParams.get("pageSize")).toBe(String(MAK_PAGE));
    expect(res.records.map((r) => r.sourceId)).toEqual([makId(99), makId(100)]);
    expect(res.cursor).toBe("100");
    expect(res.total).toBe(120);
    expect(res.records[0]).toMatchObject({
      source: "mak",
      title: "Teekanne mit Deckel",
      date: "1905 (Herstellung); 1900 (Entwurf)",
      documentType: "Teekanne",
      reference: "4711",
      landingUrl: `https://sammlung-digital.museumangewandtekunst.de/detail/collection/${makId(99)}`,
      image: { rights: "Foto: Beispiel © Museum" },
    });
    expect(res.records[0]!.personName).toBeUndefined();
    expect(res.records[0]!.facts).toContainEqual({ label: "Zugang", value: "Ankauf; 01.02.1939; Kunsthandlung Beispiel, Frankfurt am Main" });
  });

  it("keeps a hit whose object page failed, and says so", async () => {
    mock = installMockFetch([
      { match: "/suche/collection/ergebnisse?", body: makList(1, 1, 1), headers: { "content-type": "text/html" } },
      { match: "/detail/collection/", status: 500, body: "x" },
    ]);
    const res = await makAdapter.search({ name: "Beispiel", limit: 5 }, ctx());
    expect(res.records[0]).toMatchObject({ title: "Teekanne 1", date: "um 1900", reference: undefined });
    expect(res.note).toMatch(/1 Objektseite/);
    expect(res.cursor).toBeUndefined();
  });
});

// Invented hits in the markup of the two result pages (2026-12-31); the real pages' texts stay out of git.
const PROVEANA_PAGE_HTML = `<html><body><div>2978 Ergebnisse</div><ul>
<li><article data-history-node-id="1" class="search-result search-result--bookmark">
  <div class="color-label-bar__label visually-hidden">Forschungskontext</div>
      <div class="color-label-bar__items"><span class="color-label"><span class="visually-hidden"><div class="field field--label-hidden">NS-verfolgungsbedingt entzogenes Kulturgut</div></span></span></div></div>
  <div class="search-result__content"><h3 class="search-result__title">
    <a class="search-result__link" href="/de/person/beispiel-erna?term=Beispiel&amp;position=0"><span><em class="text-highlight">Beispiel</em>, Erna</span></a></h3>
  <div class="inline"><div class="field field--label-hidden">Person</div></div>
  <div class="field field--label-hidden">01.02.1890 - 03.04.1960</div>
  <div class="field field--label-inline"><div class="field__label">Schlagworte</div>
    <ul class="field__items list"><li class="field__item list__item"><a href="x">Sammler/Sammlerin</a></li><li class="field__item list__item"><a href="x">NS-Verfolgter/NS-Verfolgte</a></li></ul></div>
  <div class="field field--label-inline"><div class="field__label">Biografische Angaben, Tätigkeit</div>
    <div class="field__items"><div class="field__item"><div class="search-highlighting__fragment">Sammelte Porzellan in Frankfurt.</div></div></div></div>
  </div></article></li>
<li><article data-history-node-id="2" class="search-result">
  <div class="search-result__content"><h3><a class="search-result__link" href="/de/ereignis/versteigerung-beispiel">Versteigerung der Sammlung Beispiel</a></h3>
  <div class="inline"><div class="field field--label-hidden">Ereignis</div></div>
  <div class="field field--label-hidden">1938</div></div></article></li>
</ul></body></html>`;

const LOSTART_PAGE_HTML = `<html><body><div>1.358 Ergebnisse</div><ul class="search-result-list__items">
<li class="search-result-list__item">
<div id="result-node-1" class="search-result-item" data-result-url="/de/verlust/objekt/teekanne/4711?term=Beispiel&amp;position=0">
<article class="teaser"><div class="teaser__image"><a href="/de/verlust/objekt/teekanne/4711"><img loading="lazy" src="/sites/default/files/teekanne.jpg?itok=x"></a></div>
<div class="teaser__title"><div class="font-label"><div class="field field--name-field-report-type field--label-hidden">Suchmeldung</div></div>
<h3 class="heading font-h3">  <a href="/de/verlust/objekt/teekanne/4711" class="teaser-link"><span>Teekanne mit Deckel</span></a></h3></div>
<div class="teaser__text">
<div class="field field--label-inline"><div class="field__label">Hersteller/Künstler:in</div><div class="field__item"><a href="x">Manufaktur Y</a></div></div>
<div class="field field--label-inline"><div class="field__label">Objektart</div><div class="field__item"><a href="x">Porzellan</a></div></div>
<div class="field field--label-inline"><div class="field__label">Lost Art-ID</div><div class="field__item">4711</div></div>
</div></article></div></li></ul></body></html>`;

const flaresolverr = (html: string) => ({ status: "ok", solution: { status: 200, response: html } });
const ANUBIS = "<html><head><title>Making sure you&#39;re not a bot!</title></head><body>Anubis</body></html>";

describe("Proveana", () => {
  it("reads people, events and their fields from the result page", () => {
    const [erna, auction] = parseProveana(PROVEANA_PAGE_HTML);
    expect(erna).toMatchObject({
      source: "proveana",
      sourceId: "beispiel-erna",
      title: "Beispiel, Erna",
      documentType: "Person",
      landingUrl: "https://www.proveana.de/de/person/beispiel-erna",
      preview: "Sammelte Porzellan in Frankfurt.",
    });
    expect(erna!.date).toBeUndefined();
    expect(erna!.facts).toEqual([
      { label: "Forschungskontext", value: "NS-verfolgungsbedingt entzogenes Kulturgut" },
      { label: "Lebensdaten", value: "01.02.1890 - 03.04.1960" },
      { label: "Schlagworte", value: "Sammler/Sammlerin; NS-Verfolgter/NS-Verfolgte" },
    ]);
    expect(auction).toMatchObject({ title: "Versteigerung der Sammlung Beispiel", documentType: "Ereignis", date: "1938" });
  });

  it("goes through FlareSolverr when Anubis answers, and pages with start", async () => {
    expect(isAnubis(ANUBIS)).toBe(true);
    mock = installMockFetch([
      { match: "www.proveana.de", body: ANUBIS, headers: { "content-type": "text/html" } },
      { match: "localhost:8191", body: flaresolverr(PROVEANA_PAGE_HTML) },
    ]);
    const res = await proveanaAdapter.search({ name: "Beispiel", limit: 5, cursor: "40" }, ctx({ FLARESOLVERR_URL: "http://localhost:8191/v1" }));
    expect(new URL(mock.calls[0]!.url).searchParams.get("start")).toBe("40");
    expect(res).toMatchObject({ total: 2978, cursor: "42", route: "FlareSolverr" });
  });

  it("takes a wall FlareSolverr does not pass for a refusal, never for no hits", async () => {
    mock = installMockFetch([
      { match: "www.proveana.de", body: ANUBIS, headers: { "content-type": "text/html" } },
      { match: "localhost:8191", body: flaresolverr(ANUBIS) },
    ]);
    const err = await proveanaAdapter.search({ name: "Beispiel", limit: 5 }, ctx({ FLARESOLVERR_URL: "http://localhost:8191/v1" })).catch((e) => e);
    expect(err).toBeInstanceOf(SourceUnavailable);
    expect(err.state).toBe("unreachable");
  });
});

describe("Lost Art", () => {
  it("reads a report with its kind, maker, object type and id", async () => {
    mock = installMockFetch([
      { match: "www.lostart.de", body: ANUBIS, headers: { "content-type": "text/html" } },
      { match: "localhost:8191", body: flaresolverr(LOSTART_PAGE_HTML) },
    ]);
    const res = await lostArtAdapter.search({ name: "Beispiel", limit: 5 }, ctx({ FLARESOLVERR_URL: "http://localhost:8191/v1" }));
    expect(res.total).toBe(1358);
    expect(res.records[0]).toEqual(parseLostArt(LOSTART_PAGE_HTML)[0]);
    expect(res.records[0]).toMatchObject({
      source: "lostart",
      sourceId: "4711",
      title: "Teekanne mit Deckel",
      documentType: "Suchmeldung, Porzellan",
      reference: "Lost Art-ID 4711",
      landingUrl: "https://www.lostart.de/de/verlust/objekt/teekanne/4711",
      facts: [{ label: "Hersteller/Künstler:in", value: "Manufaktur Y" }],
      image: { url: "https://www.lostart.de/sites/default/files/teekanne.jpg?itok=x" },
    });
  });

  it("keeps the full searches as links for the browser", () => {
    const links = linkOutProviders.flatMap((b) => b.build({ name: "Erna Beispiel", limit: 5 }));
    expect(links.find((l) => l.source === "lostart-suche")!.url).toBe("https://www.lostart.de/de/suche?term=Erna+Beispiel");
    expect(links.find((l) => l.source === "proveana-suche")!.url).toBe("https://www.proveana.de/de/suche?term=Erna+Beispiel");
  });

  it("links Compact Memory and the UB Frankfurt's collections, umlauts encoded", () => {
    const links = linkOutProviders.flatMap((b) => b.build({ name: "Erna Müller", limit: 5 })).filter((l) => l.source === "ubffm-suche");
    expect(links.map((l) => l.url)).toEqual([
      "https://sammlungen.ub.uni-frankfurt.de/cm/search/quick?query=Erna%20M%C3%BCller",
      "https://sammlungen.ub.uni-frankfurt.de/search/quick?query=Erna%20M%C3%BCller",
    ]);
  });
});
