import { afterEach, describe, expect, it, vi } from "vitest";
import { LAGIS_MODULES, lagisAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/lagis";
import { lexikonText, parseLexikonArticle, parseLexikonList, personenlexikonAdapter, surnameQueries } from "../../.claude/skills/archivsuche/ankai/adapters/personenlexikon";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal, type MockFetch } from "./helpers/mock-fetch";

const ctx: Ctx = { env: {} as AnkaiEnv, signal: noSignal };
let mock: MockFetch | undefined;
afterEach(() => {
  mock?.restore();
  mock = undefined;
  vi.unstubAllGlobals();
});
const html = { "content-type": "text/html" };

// Invented people in the markup and JSON shapes of 2027-01-01.
const FORM = `<form id="views-exposed-form-personensuche-page-1"></form>`;
const row = (id: number, name: string) => `<div class="views-row"><div class="views-field views-field-title"><span class="field-content"><a href="/node/${id}" hreflang="de">${name}</a></span></div></div>`;
const LIST = FORM + row(1, "Beispielmayer, Karl") + row(2, "Beispiel, Erna") + row(3, "Beispiel, Otto");
const article = (body = "Tochter eines <i>Kaufmanns</i>.") => `<h2 class="block__title">
  <span>Beispiel, Erna</span>
</h2><div class="block__content"><article><h3 class="unterzeile"></h3>
<div class="kopfangaben"> Beispiel, <i>Erna</i>, geb. Muster. Fotografin. <span class="green" title="x">* 3.3.1898 Ffm.</span>, † um 1942 Lodz. </div>
<div class="artikeltext">${body}</div>
<div class="reference-group quellen"><b>Quellen: </b><span>ISG, S2/99.999.<div class="custom-tooltip" style="display:none;">Erklärung</div></span></div>
<br>GND: 123456789 (<a href="http://d-nb.info/gnd/123456789">Eintrag</a>). © 2027 <br>Stand des Artikels: 1.2.2026 <br></article></div>`;

describe("Frankfurter Personenlexikon", () => {
  it("searches the surname, also with umlauts when it is written without", () => {
    expect(surnameQueries("Erna Mueller")).toEqual(["Mueller", "Müller"]);
    expect(surnameQueries("Beispiel, Erna")).toEqual(["Beispiel"]);
    expect(surnameQueries(" ")).toEqual([]);
  });

  it("reads list and article, and tells a changed page from no hits", () => {
    expect(parseLexikonList(FORM)).toEqual([]);
    expect(() => parseLexikonList("<h1>Wartung</h1>")).toThrow(/Personensuche/);
    expect(parseLexikonArticle(article())).toEqual({
      birth: { date: "3.3.1898", place: "Frankfurt am Main" },
      death: { date: "um 1942", place: "Lodz" },
      profession: "Beispiel, Erna, geb. Muster. Fotografin.",
      gnd: "123456789",
      text: "Tochter eines Kaufmanns.",
      updated: "1.2.2026",
      image: undefined,
    });
  });

  it("picks by given name, and says so when only the surname exists", async () => {
    mock = installMockFetch([
      { match: "/personensucheoeffentlich", body: LIST, headers: html },
      { match: "/node/", body: article(), headers: html },
    ]);
    const erna = await personenlexikonAdapter.search({ name: "Erna Beispiel", limit: 5 }, ctx);
    expect(erna).toMatchObject({ total: 1, note: undefined, records: [{ sourceId: "2", personName: "Beispiel, Erna" }] });
    const none = await personenlexikonAdapter.search({ name: "Ida Beispiel", limit: 2 }, ctx);
    expect(none.records.map((r) => r.sourceId)).toEqual(["2", "3"]); // whole surname before "Beispielmayer"
    expect(none).toMatchObject({ total: 3, cursor: "2" });
    expect(none.note).toMatch(/Kein Artikel zu „Ida Beispiel“/);
  });

  it("keeps the sources when a long article is cut", () => {
    const page = lexikonText(article("lang ".repeat(100)), 50);
    expect(page.title).toBe("Beispiel, Erna");
    expect(page.truncated).toBe(true);
    expect(page.text).toContain("Nachweise: Quellen: ISG, S2/99.999.");
    expect(page.text).not.toContain("Erklärung");
  });
});

/** Answers like `gsearch`: 30 graves, one biography, nothing in the other modules. */
function stubLagis(fail = 0) {
  const calls: URL[] = [];
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const url = new URL(String(input));
    calls.push(url);
    if (fail-- > 0) throw new TypeError("fetch failed");
    const db = url.pathname.split("/").at(-1);
    const page = Number(url.searchParams.get("seite"));
    const total = db === "juf" ? 30 : db === "bio" ? 1 : 0;
    const from = (page - 1) * 25;
    const results = Array.from({ length: Math.max(0, Math.min(25, total - from)) }, (_, i) =>
      db === "bio"
        ? { id: 7, title: "Beispiel, Erna", subTitle: "3.3.1898-1942", location: "[ohne Zuordnung]" }
        : { id: from + i, title: `Beispiel, N. ${from + i} – Musterstadt`, specs: i ? "[ohne Angabe]" : "Sandstein", thumbnail: { url: "/img/juf/x.jpg" } },
    );
    return Response.json({ context: { numHits: total }, results });
  });
  return calls;
}

describe("LAGIS", () => {
  it("takes the modules in turn and maps people and graves", async () => {
    const calls = stubLagis();
    const res = await lagisAdapter.search({ name: "Beispiel, Erna", limit: 3 }, ctx);
    expect(calls).toHaveLength(LAGIS_MODULES.length);
    expect(calls[0]!.searchParams.get("suchbegriff")).toBe("Beispiel Erna");
    expect(res).toMatchObject({ total: 31, cursor: "3", note: "Hessische Biografie 1, Jüdische Grabstätten 30" });
    expect(res.records.map((r) => r.sourceId)).toEqual(["bio_7", "juf_0", "juf_1"]);
    expect(res.records[0]).toMatchObject({
      personName: "Beispiel, Erna",
      date: "3.3.1898-1942",
      landingUrl: "https://lagis.hessen.de/de/personen/hessische-biografie/alle-eintraege/7",
    });
    expect(res.records[1]).toMatchObject({ facts: [{ label: "Grabstein", value: "Sandstein" }], image: { url: "https://www.lagis-hessen.de/img/juf/x.jpg" } });
    expect(res.records[2]!.facts).toBeUndefined(); // "[ohne Angabe]" says nothing
  });

  it("loads a module's second page when the offset reaches it", async () => {
    const calls = stubLagis();
    const res = await lagisAdapter.search({ name: "Beispiel", limit: 4, cursor: "25" }, ctx);
    expect(res.records.map((r) => r.sourceId)).toEqual(["juf_24", "juf_25", "juf_26", "juf_27"]);
    expect(calls.at(-1)!.searchParams.get("seite")).toBe("2");
  });

  it("tries a dropped connection once more, and never takes a changed answer for no hits", async () => {
    stubLagis(1);
    expect((await lagisAdapter.search({ name: "Beispiel", limit: 1 }, ctx)).total).toBe(31);
    vi.stubGlobal("fetch", async () => Response.json({ error: "x" }));
    await expect(lagisAdapter.search({ name: "Beispiel", limit: 1 }, ctx)).rejects.toThrow(/ohne Trefferliste/);
  });

  it("reads one entry without empty fields, index and links", async () => {
    mock = installMockFetch([{
      match: "/de/api/idrecng/sn/juedische-grabstaetten/id/5",
      body: {
        title: "Beispiel, Erna (1898)",
        headFields: [{ label: "Friedhof", specs: [{ value: "Musterstadt" }] }, { label: "Topografische Karten", specs: [{ value: "TK25" }] }],
        recordData: {
          Inschrift: { metadata: { hasData: true }, cols: { Text: "", Rückseite: "<i>Erna</i><br>Beispiel", Material: "[ohne Angabe]" } },
          Verstorbene: { metadata: { hasData: true }, object: [{ title: "Beispiel, Erna", specs: [{ title: "Sterbetag", value: "5.10.1898" }] }] },
          Indizes: { metadata: { hasData: true }, object: { Personen: [] } },
        },
      },
    }]);
    const page = await readEntryPage("https://lagis.hessen.de/de/personen/juedische-grabstaetten/alle-eintraege/5_beispiel-erna", ctx);
    expect(page.title).toBe("Beispiel, Erna (1898)");
    expect(page.text).toBe("Friedhof: Musterstadt\n\nInschrift\nRückseite: Erna\nBeispiel\n\nVerstorbene\nBeispiel, Erna\nSterbetag: 5.10.1898");
  });
});
