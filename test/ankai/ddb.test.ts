import { afterEach, describe, expect, it } from "vitest";
import { ddbArchivesAdapter, ddbQuery, ddbRecord, dhmAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/ddb";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal, type MockFetch } from "./helpers/mock-fetch";

const ctx: Ctx = { env: {} as AnkaiEnv, signal: noSignal };
let mock: MockFetch | undefined;
afterEach(() => mock?.restore());

// Invented entries in the shape the interface answered with on 2027-01-01.
const ID = "A".repeat(32);
const FILE = {
  id: ID,
  label: ["Muster, Erna"],
  provider: ["Archive in NRW", "Musterarchiv"],
  dataprovider_fct: ["Musterarchiv"],
  view: ["Es gelten die Nutzungsbedingungen des Musterarchivs.", "Abt. 1, 480 Nr. 7", "Musterarchiv, Abt. 1, 480 Nr. 7", "Einzelfälle >> M", "1959-1965", "Personenbezogene Akte", "Geburtsdatum: 31.08.1892", "Sterbedatum: 08.05.1945", "Antragsteller: Muster, Karl", "https://archiv.example/7"],
  apd_context: "Einzelfälle >> M",
  apd_document_type: ["Personenbezogene Akte"],
  apd_reference_number: ["Abt. 1, 480 Nr. 7"],
};
const OBJECT = {
  id: "B".repeat(32),
  label: ["Plakat f&uuml;r Erna Muster"],
  dataprovider_fct: ["Stiftung Deutsches Historisches Museum"],
  view: ["Papier; gedruckt", "Herstellung", "um 1911", "P 62/59"],
  affiliate: ["Muster, Erna"],
  keywords: ["Plakat"],
  license: ["http://creativecommons.org/licenses/by-nc-nd/4.0/"],
  preview_store: '<preview><thumbnail href="48de2238-1abb-450e-adbe-73cdf0385d92"/></preview>',
};
const answer = (docs: unknown[], numFound = docs.length, facets?: unknown[]) => ({ response: { numFound, docs }, ...(facets ? { facet_counts: { facet_fields: { dataprovider_fct: facets } } } : {}) });

describe("houses read through the DDB", () => {
  it("asks for every word and lets no search syntax through", () => {
    expect(ddbQuery("Muster, Erna")).toBe('"Muster" AND "Erna"');
    expect(ddbQuery('x" OR *:* (Müller)')).toBe('"OR" AND "Müller"');
    expect(ddbQuery(" - ")).toBeUndefined();
  });

  it("reads a file about a person: life dates, period, call number, holding", () => {
    expect(ddbRecord("ddb-archive", FILE, "Erna Muster")).toMatchObject({
      personName: "Muster, Erna",
      birth: { date: "31.08.1892" },
      death: { date: "08.05.1945" },
      date: "1959-1965",
      reference: "Abt. 1, 480 Nr. 7",
      holdingInstitution: "Musterarchiv",
      preview: "Antragsteller: Muster, Karl",
      facts: [
        { label: "Bestand", value: "Einzelfälle >> M" },
        { label: "Beim Archiv", value: "https://archiv.example/7" },
      ],
      landingUrl: `https://www.deutsche-digitale-bibliothek.de/item/${ID}`,
    });
    // Somebody else's file that only mentions the name is not headed as a person's.
    expect(ddbRecord("ddb-archive", FILE, "Karl Muster").personName).toBeUndefined();
  });

  it("reads a museum object with inventory number and picture, and takes no label for a number", () => {
    const record = ddbRecord("dhm", OBJECT, "Muster");
    expect(record).toMatchObject({
      title: "Plakat für Erna Muster",
      date: "um 1911",
      reference: "P 62/59",
      image: { url: expect.stringContaining("/48de2238-1abb-450e-adbe-73cdf0385d92/full/"), rights: "http://creativecommons.org/licenses/by-nc-nd/4.0/" },
    });
    expect(record.personName).toBeUndefined();
    expect(ddbRecord("dhm", { ...OBJECT, view: ["Unterabteilung: 18. Jh."] }, "Muster").reference).toBeUndefined();
  });

  it("limits the search to its houses, pages, and names those with most hits", async () => {
    mock = installMockFetch([{ match: "api.deutsche-digitale-bibliothek.de", body: answer([FILE], 30, ["Musterarchiv", 20, "Anderes Archiv", 10]) }]);
    const res = await ddbArchivesAdapter.search({ name: "Muster", limit: 1, cursor: "4" }, ctx);
    expect(res).toMatchObject({ total: 30, cursor: "5", note: "die meisten: Musterarchiv 20, Anderes Archiv 10" });
    const params = new URL(mock.calls[0]!.url).searchParams;
    expect(params.get("start")).toBe("4");
    expect(params.get("fq")).toContain('"Landesarchiv Berlin" OR');
    await dhmAdapter.search({ name: "Muster", limit: 1 }, ctx);
    expect(new URL(mock.calls[1]!.url).searchParams.get("fq")).toBe('provider_fct:("Stiftung Deutsches Historisches Museum")');
  });

  it("tells no hits from an answer it cannot read", async () => {
    mock = installMockFetch([{ match: "api.deutsche-digitale-bibliothek.de", body: answer([]) }]);
    expect(await dhmAdapter.search({ name: "Muster", limit: 1 }, ctx)).toMatchObject({ total: 0, records: [] });
    mock.restore();
    mock = installMockFetch([{ match: "api.deutsche-digitale-bibliothek.de", body: { error: "x" } }]);
    await expect(dhmAdapter.search({ name: "Muster", limit: 1 }, ctx)).rejects.toThrow(/ohne Trefferliste/);
  });

  it("reads one entry", async () => {
    mock = installMockFetch([{ match: "api.deutsche-digitale-bibliothek.de", body: answer([FILE]) }]);
    const page = await readEntryPage(`https://www.deutsche-digitale-bibliothek.de/item/${ID}`, ctx);
    expect(page.title).toBe("Muster, Erna");
    expect(page.text).toContain("Sterbedatum: 08.05.1945");
    await expect(readEntryPage("https://www.deutsche-digitale-bibliothek.de/searchresults", ctx)).rejects.toThrow(/keinen Eintrag/);
  });
});
