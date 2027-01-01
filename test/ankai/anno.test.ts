import { afterEach, describe, expect, it } from "vitest";
import { annoAdapter, annoQuery, annoRecord } from "../../.claude/skills/archivsuche/ankai/adapters/anno";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

const ctx = (): Ctx => ({ env: {} as AnkaiEnv, signal: noSignal });
const issue = (n: number) => ({ docId: `ANNO_abc1910010${n}`, uid: { annoDate: { date: `1910-01-0${n}` } }, openUrl: `http://data.onb.ac.at/ANNO/abc1910010${n}?query=x`, displayTitle: `Musterblatt ${n}. Jänner 1910`, totalHitsInDoc: n, places: ["Wien", "o.O."], type: "Zeitung" });
const asks = (q: string) => new URLSearchParams({ text: q }).toString() + "&";

let mock: ReturnType<typeof installMockFetch> | undefined;
afterEach(() => {
  mock?.restore();
  mock = undefined;
});

describe("ANNO", () => {
  it("sends words only, near enough to change places", () => {
    expect(annoQuery("Muster")).toBe('"Muster"');
    expect(annoQuery("Müster, Jan")).toBe('"Müster Jan"~2');
    expect(annoQuery('Jan "Otto" Muster')).toBe('"Jan Otto Muster"~4');
    expect(annoQuery("Muster Leeds", true)).toBe('"Muster Leeds"~8');
    expect(annoQuery(" * ")).toBe("");
  });

  it("gives an issue with its day, or a volume with its year", () => {
    expect(annoRecord(issue(2))).toMatchObject({ title: "Musterblatt", date: "02.01.1910", documentType: "Zeitungsausgabe", matchedIn: "details", landingUrl: "https://data.onb.ac.at/ANNO/abc19100102?query=x" });
    expect(annoRecord(issue(2)).facts).toEqual([{ label: "Erschienen in", value: "Wien" }, { label: "Stellen in dieser Ausgabe", value: "2" }]);
    expect(annoRecord({ ...issue(1), uid: { year: 1911 }, displayTitle: "Musterheft: Nr. 5 1911", type: "Zeitschrift" })).toMatchObject({ title: "Musterheft: Nr. 5 1911", date: "1911", documentType: "Zeitschriftenheft" });
  });

  it("collects pages of ten and passes years and place on", async () => {
    const ten = Array.from({ length: 10 }, (_, i) => ({ ...issue(1), docId: `A${i}` }));
    mock = installMockFetch([
      { match: "from=1&", body: { totalHits: 13, documents: ten } },
      { match: "from=11&", body: { totalHits: 13, documents: [issue(1), issue(2), issue(3)] } },
    ]);
    const res = await annoAdapter.search({ name: "Jan Muster", limit: 12, years: "1909-1911", place: "Wien" }, ctx());
    expect(res.records).toHaveLength(12);
    expect(res).toMatchObject({ total: 13, cursor: "12" });
    expect(mock.calls[0]!.url).toContain("dateFrom=1909&dateTo=1911&place=Wien");
  });

  it("looks in a wider circle when nothing stands together, and keeps to it on the next page", async () => {
    mock = installMockFetch([
      { match: asks('"Muster Leeds"~2'), body: { totalHits: 0 } },
      { match: asks('"Muster Leeds"~8'), body: { totalHits: 2, documents: [issue(1), issue(2)] } },
    ]);
    const res = await annoAdapter.search({ name: "Muster Leeds", limit: 1 }, ctx());
    expect(res).toMatchObject({ total: 2, cursor: "l1" });
    expect(res.note).toMatch(/nur nah beieinander/);
    await annoAdapter.search({ name: "Muster Leeds", limit: 1, cursor: "l1" }, ctx());
    expect(mock.calls.at(-1)!.url).toMatch(/%7E8&from=2$/);
  });

  it("tells no hits from a changed answer", async () => {
    mock = installMockFetch([{ match: "complex", body: { totalHits: 0 } }]);
    expect(await annoAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx())).toMatchObject({ total: 0, records: [], note: undefined });
    mock.restore();
    mock = installMockFetch([{ match: "complex", body: {} }]);
    await expect(annoAdapter.search({ name: "Muster", limit: 5 }, ctx())).rejects.toThrow(/ohne Trefferzahl/);
    mock.restore();
    mock = installMockFetch([{ match: "complex", body: { totalHits: 4 } }]);
    await expect(annoAdapter.search({ name: "Muster", limit: 5 }, ctx())).rejects.toThrow(/ohne Einträge/);
  });

  it("reads the lines of one issue from the preview, never the page itself", async () => {
    const line = '...Fr&auml;ulein <span class="snp_txt_hl">Ida</span> <span class="snp_txt_hl">Muster</span><br/>| Leeds...';
    mock = installMockFetch([{ match: "documentId=ANNO_abc19100102", body: { totalHits: 5, totalHitsInSnippets: 1, id: { annoDate: { date: "1910-01-02" } }, snippetPages: [{ page: 3, pageLabel: "3", openURL: "http://data.onb.ac.at/x&seite=3", snippets: [{ text: line }, { text: line }] }] } }]);
    const page = await readEntryPage("http://data.onb.ac.at/ANNO/abc19100102?query=%22Ida+Muster%22", ctx());
    expect(page).toMatchObject({ title: "ANNO, ANNO_abc19100102 (02.01.1910), 1 von 5 Stellen", passages: ["Seite 3: ...Fräulein Ida Muster | Leeds... (https://data.onb.ac.at/x&seite=3)"] });
    await readEntryPage("https://anno.onb.ac.at/cgi-content/anno?aid=abc&datum=19100102", ctx(), "Ida Muster");
    expect(mock.calls.every((c) => c.url.includes("/rest/search/snippet?"))).toBe(true);
    await expect(readEntryPage("https://data.onb.ac.at/ANNO/abc19100102", ctx())).rejects.toThrow(/ohne --name/);
    await expect(readEntryPage("https://anno.onb.ac.at/", ctx())).rejects.toThrow(/keine Ausgabe/);
    mock.restore();
    mock = installMockFetch([{ match: "snippet", body: { totalHits: 0 } }]);
    await expect(readEntryPage("https://data.onb.ac.at/ANNO/abc19100102", ctx(), "Udo Anders")).rejects.toThrow(/keine Textstelle/);
  });
});
