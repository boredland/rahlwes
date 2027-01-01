import { afterEach, describe, expect, it } from "vitest";
import { europeanaAdapter, europeanaQuery, parseEuropeana } from "../../.claude/skills/archivsuche/ankai/adapters/europeana";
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
