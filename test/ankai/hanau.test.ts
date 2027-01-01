import { afterEach, describe, expect, it } from "vitest";
import { hanauAdapter, hanauArticle, hanauTitle, parseHanauList } from "../../.claude/skills/archivsuche/ankai/adapters/hanau";
import { MUSEUMS } from "../../.claude/skills/archivsuche/ankai/adapters/ddb";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal, type MockFetch } from "./helpers/mock-fetch";

let mock: MockFetch | undefined;
afterEach(() => mock?.restore());
const ctx = (): Ctx => ({ env: {} as AnkaiEnv, signal: noSignal });

// Invented objects in the shape the site answered with on 2027-01-01.
const item = (path: string, heading: string, text: string) => `<li class="result__item"><p class="result__title">
<a href="${path}?highlight=WyJ4Il0=" class="result__title-link"><span class="result__title-text">${heading}</span></a></p>
<p class="result__description"> ${text} </p></li>`;
const hanauList = `<ul id="search-result-list">${item("/sammlung/objekt-der-woche/900-beispiel-und-soehne", "#900", "Beispiel und Söhne Die Firma bestand bis 1938...")}${item("/sammlung/objekt-der-woche/901-haeuser-plan", "#901", "gehörte der Familie Beispiel...")}${item("/ausstellungen/archiv/schmuck", "Schmuck", "Stücke von Beispiel")}</ul>
Ergebnisse <strong>21</strong> – <strong>23</strong> von <strong>23</strong>`;

describe("Museen Hanau", () => {
  it("gives the numbered articles their title and the address without the search words", async () => {
    mock = installMockFetch([{ match: "/suche?", body: hanauList }]);
    const res = await hanauAdapter.search({ name: "Beispiel", limit: 5, cursor: "20" }, ctx());
    expect(new URL(mock.calls[0]!.url).searchParams.get("start")).toBe("20");
    expect(res).toMatchObject({ total: 23, cursor: undefined });
    expect(res.records.map((r) => [r.title, r.documentType, r.matchedIn])).toEqual([
      ["Beispiel und Söhne (#900)", "Objekt der Woche", undefined],
      ["Haeuser plan (#901)", "Objekt der Woche", "details"],
      ["Schmuck", "Ausstellung", "details"],
    ]);
    expect(res.records[0]!.landingUrl).toBe("https://www.museen-hanau.de/sammlung/objekt-der-woche/900-beispiel-und-soehne");
    expect(res.records[0]!.preview).toBe("Die Firma bestand bis 1938...");
    expect(hanauTitle({ path: "/x/902-a", heading: "#902", text: "" }).title).toBe("A (#902)");
  });

  it("tells no hits from a changed page, and an article from a menu page", () => {
    expect(parseHanauList('<div id="search-result-empty"><h2>Keine Ergebnisse gefunden</h2></div>').total).toBe(0);
    expect(() => parseHanauList("<html></html>")).toThrow(/geändert/);
    expect(hanauArticle('<div itemprop="articleBody"><h3>T</h3><p>x</p></div><nav class="pagenavigation">#899</nav></main>')).toBe("<h3>T</h3><p>x</p></div>");
    expect(() => hanauArticle("<main></main>")).toThrow(/kein Artikel/);
  });
});

it("reads the Museum Wiesbaden through the DDB", () => expect(MUSEUMS).toContain("Museum Wiesbaden"));
