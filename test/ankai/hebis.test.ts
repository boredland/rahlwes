import { afterEach, describe, expect, it } from "vitest";
import { hebisAdapter, hebisQuery, parseHebis, wordings } from "../../.claude/skills/archivsuche/ankai/adapters/hebis";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

// Invented issues in the markup of the result page.
const issue = (href: string, title: string, origin: string, pages: string[] = []) =>
  `<li class="tableContainer "><table><tr><td><a class="thumb" href="${href}"></a></td><td><div class="title"><a class="title" href="${href}">${title}</a></div><div class="origin">${origin}</div>
  <ul class="hitstructure">${pages.map((p) => `<li><a id="${/\d+/.exec(p)![0]}" class="fthtext page" href="/hebis-ffm/periodical/pageview/${p}"> </a></li>`).join("")}</ul></td></tr></table></li>`;
const list = (total: string, ...items: string[]) => `<html><span class="titlecount">${total}</span> Treffer<ul>${items.join("")}</ul></html>`;
const PAPER = issue("/hebis-ffm/periodical/search/10?query=x", "Erfundene Presse (26.2.1916). 1916 = 31. Jahrgang 26.02.1916 = Nr. 48", "Frankfurt, M. : Muster ; Frankfurt, M. : Muster, 1914-1918", ["101?query=%22erna%20muster%22", "102?query=x", "103?query=x"]);
const OLD = issue("/hebis-hesszeit/periodical/titleinfo/20", "Beispiel-Blatt (8.1.1878)", "Darmstadt, 137. Jahrgang, No. 1", []);
const EMPTY = "<html>Ihre Suchanfrage lieferte keine Treffer.</html>";

const ctx = (): Ctx => ({ env: {} as AnkaiEnv, signal: noSignal });
let mock: ReturnType<typeof installMockFetch> | undefined;
afterEach(() => mock?.restore());

describe("Hessian newspapers (hebis)", () => {
  it("asks for the name in both orders and every spelling", () => {
    expect(wordings("Erna Muster")).toEqual(["erna muster", "muster erna"]);
    expect(wordings("Strauß")).toEqual(["strauß", "strauss"]);
    expect(wordings("Erna Müller")).toEqual(["erna müller", "erna mueller", "müller erna", "mueller erna"]);
    expect(wordings("Anna Maria Muster")).toEqual(["anna maria muster", "muster anna maria", "maria muster anna"]);
    expect(wordings(" , ")).toEqual([]);
  });

  it("names the years one by one and refuses a span that is too long", () => {
    expect(hebisQuery(["a b", "b a"], "1933-1935")).toBe('(vl.fulltext="a b" or vl.fulltext="b a") and (dc.date=1933 or dc.date=1934 or dc.date=1935)');
    expect(hebisQuery(["a"], "1914", "Bad Ems")).toBe('(vl.fulltext="a") and dc.title=Bad and dc.title=Ems and (dc.date=1914)');
    expect(hebisQuery(["a"])).toBe('(vl.fulltext="a")');
    expect(() => hebisQuery(["a"], "1800-1943")).toThrow(/höchstens 50 Jahre/);
    expect(() => hebisQuery(["a"], "früher")).toThrow(/1933-1945/);
  });

  it("reads issue, date, library and pages, and links into the issue where no page is named", () => {
    const { total, records } = parseHebis(list("1.234", PAPER, OLD), ["erna muster", "muster erna"], "Muster");
    expect(total).toBe(1234);
    expect(records[0]).toMatchObject({ title: "Erfundene Presse", date: "26.2.1916", holdingInstitution: "Universitätsbibliothek Frankfurt am Main", landingUrl: "https://hwk1.hebis.de/hebis-ffm/periodical/pageview/101?query=%22erna%20muster%22" });
    expect(records[0]!.facts).toEqual([
      { label: "Ausgabe", value: "1916 = 31. Jahrgang 26.02.1916 = Nr. 48" },
      { label: "Erschienen in", value: "Frankfurt, M." },
      { label: "Weitere Seiten mit Treffer", value: "https://hwk1.hebis.de/hebis-ffm/periodical/pageview/102 https://hwk1.hebis.de/hebis-ffm/periodical/pageview/103" },
    ]);
    expect(records[1]).toMatchObject({ date: "8.1.1878", landingUrl: "https://hwk1.hebis.de/hebis-hesszeit/periodical/search/20?query=%22muster%20erna%22", facts: [{ label: "Erschienen in", value: "Darmstadt" }] });
    expect(parseHebis(list("1", OLD), ["a", "b", "c"], "Muster").records[0]!.landingUrl).toMatch(/query=%22Muster%22$/);
  });

  it("pages on, says what it cannot filter, and never calls a changed page empty", async () => {
    mock = installMockFetch([{ match: "hwk1.hebis.de/search", body: list("9", PAPER, OLD) }]);
    const page = await hebisAdapter.search({ name: "Muster, Erna", limit: 1, cursor: "4", place: "Frankfurt" }, ctx());
    const asked = new URL(String(mock.calls[0]!.url)).searchParams;
    expect([asked.get("startRecord"), asked.get("maximumRecords")]).toEqual(["5", "10"]);
    expect(page).toMatchObject({ total: 9, cursor: "5", note: "gezählt sind Ausgaben; nur Zeitungen mit „Frankfurt“ im Titel" });
    expect(page.records).toHaveLength(1);
    mock.restore();
    mock = installMockFetch([{ match: "hebis", body: EMPTY }]);
    expect(await hebisAdapter.search({ name: "Xqz", limit: 5 }, ctx())).toMatchObject({ records: [], total: 0, note: undefined });
    mock.restore();
    mock = installMockFetch([{ match: "hebis", body: list("7") }]);
    await expect(hebisAdapter.search({ name: "Muster", limit: 5 }, ctx())).rejects.toThrow(/ohne Einträge/);
    expect(() => parseHebis("<html>Wartung</html>", ["a"], "a")).toThrow(/ohne Trefferzahl/);
  });

  it("reads the text of a page, also through a link into an issue", async () => {
    mock = installMockFetch([
      { match: "/download/fulltext/plain/201", body: "Gestern sprach Erna Muster im Saal." },
      { match: "/periodical/search/20", body: '<a href="/hebis-hesszeit/periodical/pageview/201?query=x">1</a><a href="/hebis-hesszeit/periodical/pageview/202?query=x">2</a>' },
    ]);
    const page = await readEntryPage("https://hwk1.hebis.de/hebis-hesszeit/periodical/search/20?query=%22Muster%22", ctx(), "Erna Muster");
    expect(page.text).toBe("Gestern sprach Erna Muster im Saal.");
    expect(page.title).toMatch(/pageview\/201, weitere: .*pageview\/202$/);
    expect(page.passages).toHaveLength(1);
    await expect(readEntryPage("https://hwk1.hebis.de/hebis-ffm/periodical/titleinfo/3755", ctx())).rejects.toThrow(/keine Seite/);
  });
});
