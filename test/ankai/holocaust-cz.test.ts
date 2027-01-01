import { describe, expect, it } from "vitest";
import { holocaustCzAdapter, nameForms } from "../../.claude/skills/archivsuche/ankai/adapters/holocaust-cz";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

const ctx: Ctx = { env: {} as AnkaiEnv, signal: noSignal };
const HTML = { "content-type": "text/html" };
const victim = (id: number, name: string, fate = "Ermordet.", img = "https://c.holocaust.cz/images/design/2014/no-image.png") => `<div class="victims-wrapper">
  <a href="https://www.holocaust.cz/de/opferdatenbank/opfer/${id}-x/"><img src="${img}" width="130"></a>
  <p><a href="https://www.holocaust.cz/de/opferdatenbank/opfer/${id}-x/">${name}</a><br/> Geboren 01. 02. 1900.<br/> Theresienstadt.
  Auschwitz. <br/> ${fate}<br/></p></div>`;
const list = (total: number, ...victims: string[]) => `<h1>Treffer</h1><p>Gefunden: ${total}</p>${victims.join("")}<div class="box"><a href="/de/opferdatenbank/opfer/9-chance/">Chance</a></div>`;
const many = (from: number, n: number) => Array.from({ length: n }, (_, i) => victim(from + i, `Erna Muster ${from + i}`));

describe("holocaust.cz", () => {
  it("splits the name and writes umlauts both ways", () => {
    expect(nameForms("Anna Maria Muster")).toEqual([{ surname: "Muster", firstname: "Anna Maria" }]);
    expect(nameForms("von Muster, Anna")).toEqual([{ surname: "von Muster", firstname: "Anna" }]);
    expect(nameForms("Mueller").map((f) => f.surname)).toEqual(["Müller", "Mueller"]);
    expect(nameForms("?")).toEqual([]);
  });

  it("maps an entry and marks a surname that is only part of another", async () => {
    const mock = installMockFetch([{ match: "opferdatenbank", headers: HTML, body: list(3, victim(1, "Ruth May", "Ermordet 14. 02. 1943 Theresienstadt.", "https://ca.jewishmuseum.cz/1.jpg"), victim(2, "Ruth Allmayer"), victim(3, "Ruth May", "Ermordet 1942 Kleine Festung Theresienstadt.")) }]);
    const res = await holocaustCzAdapter.search({ name: "Ruth May", limit: 5 }, ctx);
    mock.restore();
    expect(new URL(mock.calls[0]!.url).search).toBe("?searchSurname=May&searchFirstname=Ruth");
    expect(res).toMatchObject({ total: 3, cursor: undefined });
    expect(res.records[0]).toMatchObject({ sourceId: "1", personName: "Ruth May", role: "victim", birth: { date: "01.02.1900" }, death: { date: "14.02.1943", place: "Theresienstadt" }, image: { url: "https://ca.jewishmuseum.cz/1.jpg" } });
    expect(res.records[0]!.facts![0]).toEqual({ label: "Orte", value: "Theresienstadt. Auschwitz." });
    expect(res.records[0]!.matchedIn).toBeUndefined();
    expect(res.records[2]!.death).toEqual({ date: "1942", place: "Kleine Festung Theresienstadt" });
    expect(res.records[1]).toMatchObject({ death: undefined, image: undefined, matchedIn: "details" });
  });

  it("goes on with the second spelling where the first ends", async () => {
    const first = encodeURIComponent("Müster");
    const mock = installMockFetch([
      { match: `seite/2/?searchSurname=${first}`, headers: HTML, body: list(21, ...many(21, 1)) },
      { match: `?searchSurname=${first}`, headers: HTML, body: list(21, ...many(1, 20)) },
      { match: "?searchSurname=Muester", headers: HTML, body: list(2, ...many(50, 2)) },
    ]);
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const res = await holocaustCzAdapter.search({ name: "Müster", limit: 15, cursor }, ctx);
      expect(res.total).toBe(23);
      ids.push(...res.records.map((r) => r.sourceId));
      cursor = res.cursor;
    } while (cursor && ids.length < 50);
    mock.restore();
    expect(ids).toEqual([...Array.from({ length: 21 }, (_, i) => String(i + 1)), "50", "51"]);
  });

  it("tells no hits from a page that did not search", async () => {
    let mock = installMockFetch([{ match: "opferdatenbank", headers: HTML, body: list(0) }]);
    expect(await holocaustCzAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx)).toMatchObject({ total: 0, records: [] });
    mock.restore();
    mock = installMockFetch([{ match: "opferdatenbank", headers: HTML, body: victim(1, "Chance Victim") }]);
    await expect(holocaustCzAdapter.search({ name: "Muster", limit: 5 }, ctx)).rejects.toThrow(/ohne Trefferzahl/);
    mock.restore();
    mock = installMockFetch([{ match: "opferdatenbank", headers: HTML, body: list(4) }]);
    await expect(holocaustCzAdapter.search({ name: "Muster", limit: 5 }, ctx)).rejects.toThrow(/ohne Einträge/);
    mock.restore();
  });

  it("reads one entry with transport and documents", async () => {
    const body = `<h1> Erna Muster </h1><div class="wrapper"><p><b>Geboren 01. 02. 1900</b><br/>Geburtsname: Beispiel<br/>Transport X/1, nr. 6&nbsp;(16. 09. 1942, Musterstadt -> Theresienstadt)<br/></p></div>
      <a href="https://www.holocaust.cz/de/d/1/"> <div class="victim-documents-picture"><img src="x"></div> <span>Todesfallanzeige</span></a><!-- /content --><p>footer</p>`;
    const mock = installMockFetch([{ match: "opfer/1-x", headers: HTML, body }]);
    const page = await readEntryPage("https://www.holocaust.cz/de/opferdatenbank/opfer/1-x/", ctx);
    mock.restore();
    expect(page).toMatchObject({ title: "Erna Muster", text: "Geboren 01.02.1900\nGeburtsname: Beispiel\nTransport X/1, nr. 6 (16.09.1942, Musterstadt -> Theresienstadt)\nDokumente:\n- Todesfallanzeige: https://www.holocaust.cz/de/d/1/" });
  });
});
