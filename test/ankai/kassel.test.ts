import { afterEach, describe, expect, it } from "vitest";
import { kasselAdapter, kasselText, PAGE_SIZE, parseKasselList } from "../../.claude/skills/archivsuche/ankai/adapters/kassel";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal, type MockFetch } from "./helpers/mock-fetch";

let mock: MockFetch | undefined;
afterEach(() => mock?.restore());
const ctx = (): Ctx => ({ env: {} as AnkaiEnv, signal: noSignal });

// Invented objects in the shape the site answered with on 2027-01-01.
const row = (id: number, title: string, fields: [string, string][]) => `<tr style = ' vertical-align: top;'><td rowspan = '2' style = 'text-align: center;'>
<a href = '/${id}/0/0/0/s1/0/100/objekt.html' class = 'small'>
 <img src = '/standardbilderobjekte/${id}-th.jpg' alt = '${title}' /></a>
</td><td style = 'padding-left: 10px;  text-align: left;'>
<a href = '/${id}/0/0/0/s1/0/100/objekt.html' class = 'small' style = 'font-weight: bold; font-size: 1.0em; text-align: left;'>${title}</a><br/>
<table style = 'border: 0px; padding: 0px;'>${fields.map(([l, v]) => `<tr style = ' vertical-align: top;'><td style = 'text-align: right;'><span class = 'listendatenbezeichner'>${l}:</span></td><td>${v}</td></tr>`).join("")}</table></p></td></tr>
<tr><td style = 'text-align: left;'><a href = '/${id}/0/0/0/s1/0/100/objekt.html' class = 'small' style = 'font-weight: bold;'>Objektansicht</a></td></tr>`;
const two = `<div>insgesamt 2 Einträge</div><table>${row(11, "Bildnis der Frau Beispiel", [
  ["Sammlung", "Graphische Sammlung"],
  ["Künstler / Hersteller", "<a href = '/11/5/0/0/0/0/0/objektliste.html'>Muster, Max</a> (1885 - 1954), <span style = 'font-style: italic'>Stecher</span><br/><a href = '/x'>Probe, Paul</a> (1900)<br/>"],
  ["Inv. Nr.", "AZ 1, lfd. Nr. 2"],
])}${row(12, "Landschaft", [["Sammlung", "Neue Galerie"], ["Inv. Nr.", "N 3"]])}</table>insgesamt 2 Einträge`;
const page = (n: number, from: number) => `<div>Seite ${n} von 2 &nbsp; insges. 30 Einträge</div>${Array.from({ length: n === 1 ? PAGE_SIZE : 6 }, (_, i) => row(from + i, `Beispiel ${from + i}`, [["Inv. Nr.", "x"]])).join("")}`;

describe("Hessen Kassel Heritage", () => {
  it("reads the list and says when the name stands only on the object page", async () => {
    mock = installMockFetch([{ match: "suchergebnis.html?", body: two }]);
    const res = await kasselAdapter.search({ name: "Beispiel", limit: 5 }, ctx());
    expect(new URL(mock.calls[0]!.url).searchParams.get("ssw")).toBe("Beispiel");
    expect(res).toMatchObject({ total: 2, cursor: undefined });
    expect(res.records[0]).toMatchObject({
      title: "Bildnis der Frau Beispiel",
      reference: "AZ 1, lfd. Nr. 2",
      holdingInstitution: "Hessen Kassel Heritage, Graphische Sammlung",
      landingUrl: "https://datenbank.museum-kassel.de/11/",
      facts: [{ label: "Künstler / Hersteller", value: "Muster, Max (1885 - 1954), Stecher; Probe, Paul (1900)" }],
      image: { url: "https://datenbank.museum-kassel.de/standardbilderobjekte/11-th.jpg" },
    });
    expect(res.records[0]!.matchedIn).toBeUndefined();
    expect(res.records[0]!.personName).toBeUndefined();
    expect(res.records[1]!.matchedIn).toBe("details");
    expect(res.records[1]!.facts!.at(-1)!.label).toBe("Fundstelle");
  });

  it("pages within the search's session", async () => {
    mock = installMockFetch([
      { match: "/0/0/0/0/0/0/100/", body: page(1, 100), headers: { "set-cookie": "PHPSESSID=abc; path=/" } },
      { match: "/0/0/0/0/0/2/100/", body: page(2, 200) },
    ]);
    const first = await kasselAdapter.search({ name: "Beispiel", limit: 24 }, ctx());
    expect(first.cursor).toBe("24");
    const second = await kasselAdapter.search({ name: "Beispiel", limit: 4, cursor: "26" }, ctx());
    expect(mock.calls.at(-1)!.headers["cookie"]).toBe("PHPSESSID=abc");
    expect(second.records.map((r) => r.sourceId)).toEqual(["202", "203", "204", "205"]);
    expect(second.cursor).toBeUndefined();
  });

  it("does not take a lost session for the end of the list", async () => {
    const empty = "<p>Ihre Suche blieb ohne Ergebnis.</p>";
    mock = installMockFetch([
      { match: "/0/0/0/0/0/0/100/", body: page(1, 100), headers: { "set-cookie": "PHPSESSID=abc" } },
      { match: "/0/0/0/0/0/2/100/", body: empty },
    ]);
    await expect(kasselAdapter.search({ name: "Beispiel", limit: 4, cursor: "24" }, ctx())).rejects.toThrow(/Seite 2/);
    expect(parseKasselList(empty).total).toBe(0);
    expect(() => parseKasselList("<html>Wartung</html>")).toThrow(/geändert/);
  });

  const object = `<div><h2>Landschaft</h2></div><table class = "datentabelle" align = "center"><tr><td colspan = "2"><h2>Landschaft</h2></td></tr>
<tr>
<td class = "datenbezeichner">Inventar Nr.:
</td>
<td>
N 3</td></tr><tr><td>Geogr. Bezug:
</td><td></td></tr><tr><td>Provenienz:</td><td>1936 erworben bei Kunsthandlung
Beispiel</td></tr></table><script>objekt[1] = 1;</script><p>Literatur:<br/>Muster: Katalog</p>Direkter Link: http://x`;
  it("reads an object page, also from a special catalogue, and rejects an unknown number", async () => {
    expect(kasselText(object)).toEqual({ title: "Landschaft", text: "Inventar Nr.: N 3\nProvenienz: 1936 erworben bei Kunsthandlung Beispiel\nMuster: Katalog" });
    mock = installMockFetch([{ match: "datenbank.museum-kassel.de/12/", body: object }, { match: "/99/", body: "<html></html>" }]);
    expect((await readEntryPage("https://portraits.museum-kassel.de/12/0/0/0/0/0/0/objekt.html", ctx())).title).toBe("Landschaft");
    await expect(readEntryPage("https://datenbank.museum-kassel.de/99/", ctx())).rejects.toThrow(/kein Objekt/);
    await expect(readEntryPage("https://datenbank.museum-kassel.de/0/0/0/0/0/0/0/katalog.html", ctx())).rejects.toThrow(/auf kein Objekt/);
  });
});
