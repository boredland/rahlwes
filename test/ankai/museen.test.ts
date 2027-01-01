import { afterEach, describe, expect, it } from "vitest";
import { europeanaAdapter, europeanaQuery, parseEuropeana } from "../../.claude/skills/archivsuche/ankai/adapters/europeana";
import { PAGE_STEP, parseStaedelWork, staedelAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/staedel";
import { parseProvenance, provenanceQuery, provenanceWikidataAdapter, wordForms } from "../../.claude/skills/archivsuche/ankai/adapters/provenienz-wikidata";
import { linkOutProviders } from "../../.claude/skills/archivsuche/ankai/providers";
import { museumDigitalAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/museum-digital";
import { SourceUnavailable } from "../../.claude/skills/archivsuche/ankai/lib/unavailable";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal, type MockFetch } from "./helpers/mock-fetch";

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

describe("Proveana and Lost Art", () => {
  it("needs every word, each in either spelling, and strips what would break the query", () => {
    expect(wordForms('Anna "Müller"')).toEqual([["anna"], ["müller", "mueller"]]);
    const q = provenanceQuery("Anna Müller");
    expect(q).toContain('FILTER(CONTAINS(LCASE(STR(?l)), "anna"))');
    expect(q).toContain('FILTER(CONTAINS(LCASE(STR(?l)), "müller") || CONTAINS(LCASE(STR(?l)), "mueller"))');
    expect(q).toContain("wdt:P9434");
    expect(q).toContain("wdt:P1428");
  });

  it("folds the rows of one entity into one hit with links into both databases", () => {
    const row = (extra: Record<string, string>) =>
      Object.fromEntries(
        Object.entries({ s: "http://www.wikidata.org/entity/Q1", sLabel: "Erna Beispiel", sDescription: "Sammlerin", born: "1890-01-01T00:00:00Z", ...extra }).map(([k, v]) => [k, { value: v }]),
      );
    const [hit] = parseProvenance([row({ pv: "act1", typeLabel: "Mensch" }), row({ la: "42", typeLabel: "Mensch" })]);
    expect(hit).toMatchObject({
      sourceId: "Q1",
      title: "Erna Beispiel",
      documentType: "Mensch",
      holdingInstitution: "Proveana, Lost Art",
      landingUrl: "https://www.proveana.de/de/link/act1",
      preview: "Sammlerin",
    });
    expect(hit!.facts).toEqual([
      { label: "Lebensdaten", value: "1890–?" },
      { label: "Proveana", value: "https://www.proveana.de/de/link/act1" },
      { label: "Lost Art", value: "https://www.lostart.de/de/Verlust/42" },
      { label: "Wikidata", value: "http://www.wikidata.org/entity/Q1" },
    ]);
  });

  it("pages through all matches itself, with an exact count", async () => {
    const bindings = ["Q1", "Q2", "Q3"].map((id) => ({ s: { value: `http://www.wikidata.org/entity/${id}` }, sLabel: { value: id }, pv: { value: id } }));
    mock = installMockFetch([{ match: "query.wikidata.org", body: { results: { bindings } } }]);
    const res = await provenanceWikidataAdapter.search({ name: "Beispiel", limit: 2, cursor: "2" }, ctx());
    expect(res.records.map((r) => r.sourceId)).toEqual(["Q3"]);
    expect(res).toMatchObject({ total: 3, cursor: undefined });
  });

  it("links the full searches of both databases for the browser", () => {
    const links = linkOutProviders.flatMap((b) => b.build({ name: "Erna Beispiel", limit: 5 }));
    expect(links.find((l) => l.source === "lostart")!.url).toBe("https://www.lostart.de/de/suche?term=Erna+Beispiel");
    expect(links.find((l) => l.source === "proveana")!.url).toBe("https://www.proveana.de/de/suche?term=Erna+Beispiel");
  });
});
