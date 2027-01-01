import { afterEach, describe, expect, it } from "vitest";
import { parseUbffm, ubffmAdapter, ubffmTotal } from "../../.claude/skills/archivsuche/ankai/adapters/ubffm";
import { htmlToText, passagesAround, readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import { isBrowserCheck } from "../../.claude/skills/archivsuche/ankai/lib/fetch-page";
import { SourceUnavailable } from "../../.claude/skills/archivsuche/ankai/lib/unavailable";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal, type MockFetch } from "./helpers/mock-fetch";

let mock: MockFetch | undefined;
afterEach(() => mock?.restore());

const FS = { FLARESOLVERR_URL: "http://localhost:8191/v1" };
const ctx = (env: Partial<AnkaiEnv> = FS): Ctx => ({ env: env as AnkaiEnv, signal: noSignal });
const flaresolverr = (html: string) => ({ status: "ok", solution: { status: 200, response: html } });
const html = { "content-type": "text/html" };

// Invented hits in the markup of the Visual Library's result page (2027-01-01).
const UB_PAGE = `<html><h1 id="searchResHeader"><div class="headertext">Suche <span class="searchterm">Beispiel</span><span> : </span><span><span class="titlecount">1.234</span> Treffer</span></div></h1>
<ul id="searchResult">
<li class="tableContainer odd"><table><tr><td class="thumb"><a class="thumb" href="/cm/periodical/search/100?query=Beispiel"></a></td><td>
<div class="hitInfo"><div><span class="hsMsg"><span class="hits">7 Treffer</span></span></div></div>
<div class="title"><a class="title" href="/cm/periodical/search/100?query=Beispiel"><span class="riTitle">Erfundenes Gemeindeblatt</span><span class="volumeNumber hostNumber"> : </span><span class="soTitle">Erna Beispiel zum 70. Geburtstag</span></a></div>
<div class="author"><span class="role-aut">Muster, Max</span></div></td></tr></table>
<ul class="hitstructure"><li><a id="101" class="fthtext page" href="/cm/periodical/pageview/101?query=Beispiel"> </a></li>
<li><a id="102" class="fthtext" href="/cm/periodical/pageview/102"> </a></li>
${[103, 104, 105, 106].map((n) => `<li><a id="${n}" class="fthtext page" href="/cm/periodical/pageview/${n}?query=Beispiel"> </a></li>`).join("")}</ul></li>
<li class="tableContainer"><table><tr><td><div class="title"><a class="title" href="/manskopf/content/titleinfo/200">Beispiel, Brustbild</a></div>
<div class="author"><span class="role-aut">Beispiel, ...</span><span> ; </span><span class="role-aut">Muster, Max</span></div>
<div class="origin">Frankfurt am Main : Verlag Beispiel, 1912</div></td></tr></table></li>
</ul></html>`;
const UB_EMPTY = `<html><h1>Suche Xqz</h1><div>Ihre Suchanfrage lieferte keine Treffer.</div></html>`;
const UB_CHECK = `<html><head><title>Verifying your browser</title></head><body>This quick check helps us keep Visual Library responsive.</body></html>`;

describe("UB Frankfurt, Digitale Sammlungen", () => {
  it("reads title, collection, hit pages and imprint from the result page", () => {
    expect(ubffmTotal(UB_PAGE)).toBe(1234);
    expect(ubffmTotal(UB_EMPTY)).toBe(0);
    expect(ubffmTotal("<html>Wartung</html>")).toBeUndefined();
    const [cm, portrait] = parseUbffm(UB_PAGE);
    expect(cm).toMatchObject({
      source: "ubffm",
      sourceId: "100",
      title: "Erfundenes Gemeindeblatt: Erna Beispiel zum 70. Geburtstag",
      documentType: "Periodikum",
      landingUrl: "https://sammlungen.ub.uni-frankfurt.de/cm/periodical/search/100?query=Beispiel",
    });
    expect(cm!.personName).toBeUndefined();
    const pages = cm!.facts!.find((f) => f.label === "Seiten mit Treffer")!.value;
    expect(pages.split(" ").slice(0, 2)).toEqual([
      "https://sammlungen.ub.uni-frankfurt.de/cm/periodical/pageview/101",
      "https://sammlungen.ub.uni-frankfurt.de/cm/periodical/pageview/102",
    ]);
    expect(pages).toMatch(/und 1 weitere auf der Titelseite/);
    expect(cm!.facts).toContainEqual({ label: "Sammlung", value: "Compact Memory" });
    expect(cm!.facts).toContainEqual({ label: "Stellen im Volltext", value: "7" });
    expect(portrait).toMatchObject({ sourceId: "200", date: "1912" });
    expect(portrait!.facts).toEqual([
      { label: "Sammlung", value: "Porträtsammlung Manskopf" },
      { label: "Beteiligte", value: "Beispiel, ...; Muster, Max" },
      { label: "Erschienen", value: "Frankfurt am Main: Verlag Beispiel, 1912" },
    ]);
  });

  it("passes the bot check through FlareSolverr and pages with a 1-based offset", async () => {
    expect(isBrowserCheck(UB_CHECK)).toBe(true);
    mock = installMockFetch([
      { match: "sammlungen.ub.uni-frankfurt.de/search/quick", body: UB_CHECK, headers: html },
      { match: "localhost:8191", body: flaresolverr(UB_PAGE) },
    ]);
    const res = await ubffmAdapter.search({ name: "Erna Müller", limit: 1, cursor: "20" }, ctx());
    const asked = new URL(mock.calls[0]!.url);
    expect(asked.searchParams.get("query")).toBe("Erna Müller");
    expect(asked.searchParams.get("offset")).toBe("21");
    expect(res).toMatchObject({ total: 1234, cursor: "21", route: "FlareSolverr" });
    expect(res.records).toHaveLength(1);
  });

  it("answers no hits with an empty list and a page it cannot read with an error", async () => {
    mock = installMockFetch([{ match: "/search/quick", body: UB_EMPTY, headers: html }]);
    expect(await ubffmAdapter.search({ name: "Xqz", limit: 5 }, ctx())).toMatchObject({ records: [], total: 0 });
    mock.restore();
    mock = installMockFetch([{ match: "/search/quick", body: "<html>" + "x".repeat(30_000) + "</html>", headers: html }]);
    await expect(ubffmAdapter.search({ name: "Xqz", limit: 5 }, ctx())).rejects.toThrow(/Trefferzahl/);
  });

  it("takes a check FlareSolverr does not pass for a refusal, never for no hits", async () => {
    mock = installMockFetch([
      { match: "/search/quick", body: UB_CHECK, headers: html },
      { match: "localhost:8191", body: flaresolverr(UB_CHECK) },
    ]);
    const err = await ubffmAdapter.search({ name: "Beispiel", limit: 5 }, ctx()).catch((e) => e);
    expect(err).toBeInstanceOf(SourceUnavailable);
    expect(err.state).toBe("unreachable");
  });
});

const OCR = "Aus der Gemeinde. Frau Erna Beispiel feierte ihren Geburtstag. " + "Text ".repeat(200) + "Auch Herr Beispiel war da.";

describe("seite: one entry page on request", () => {
  it("finds the name in OCR text, else its longest word, and merges close passages", () => {
    const [first, second] = passagesAround(OCR, "Erna Beispiel");
    expect(first).toMatch(/^Aus der Gemeinde\. Frau Erna Beispiel/);
    expect(second).toBeUndefined(); // the full name occurs once
    const byWord = passagesAround(OCR, "Ernestine Beispiel");
    expect(byWord).toHaveLength(2);
    expect(byWord[1]).toMatch(/Herr Beispiel war da\.$/);
    expect(passagesAround(OCR, "Muster")).toEqual([]);
  });

  it("reads a UB page with a hit as its OCR download, directly", async () => {
    mock = installMockFetch([{ match: "/download/fulltext/plain/101", body: OCR, headers: { "content-type": "text/plain" } }]);
    const page = await readEntryPage("https://sammlungen.ub.uni-frankfurt.de/cm/periodical/pageview/101?query=Beispiel", ctx(), "Erna Beispiel");
    expect(mock.calls).toHaveLength(1);
    expect(page.route).toBe("direkt");
    expect(page.passages![0]).toMatch(/Erna Beispiel feierte/);
  });

  it("reads a Proveana entry from its heading, without search form and widgets", async () => {
    const entry = `<form><input name="term"></form><main><h1>Beispiel, Erna</h1><div class="field__label">Lebenszeit</div>
      <button>Quellen anzeigen</button><div>01.02.1890-03.04.1960</div><a>Weiterlesen</a></main><footer>Impressum</footer>`;
    mock = installMockFetch([{ match: "www.proveana.de", body: entry + "x".repeat(20_000), headers: html }]);
    const page = await readEntryPage("https://www.proveana.de/de/person/beispiel-erna", ctx());
    expect(page.title).toBe("Beispiel, Erna");
    expect(page.text).toBe("Beispiel, Erna\nLebenszeit\n01.02.1890-03.04.1960");
    expect(htmlToText("<p>a</p><p>b</p>").text).toBe("a\nb");
  });

  it("refuses other sites", async () => {
    await expect(readEntryPage("https://example.org/x", ctx())).rejects.toThrow(/Proveana, Lost Art, dem Jüdischen Museum Berlin, Hessen Kassel Heritage, den Museen Hanau, Arcinsys, APERTUS, LAGIS, Epidat, dem Bundesarchiv, der DDB \(auch DHM und Zeitungsseiten\), holocaust\.cz, dem Österreichischen Staatsarchiv, den hessischen Zeitungen \(hebis\), dem US Holocaust Memorial Museum, Open Archives, Rose Valland, AGORHA, The Gazette, Dodis, dem AJR Journal, dem Center for Jewish History, dem Mémorial de la Shoah, der National Library of Israel, den Verlustlisten, den Adressbüchern \(CompGen\), ANNO, dem Frankfurter Personenlexikon und der UB Frankfurt/);
  });
});
