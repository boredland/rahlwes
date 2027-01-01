import { afterEach, describe, expect, it, vi } from "vitest";
import { aroundMark, newspaperQuery, zeitungenAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/zeitungen";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import { runSearch } from "../../.claude/skills/archivsuche/ankai/lib/search";
import { recordProviders } from "../../.claude/skills/archivsuche/ankai/providers";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

const ctx: Ctx = { env: {} as AnkaiEnv, signal: noSignal };
const ISSUE = "A".repeat(32);
const page = { id: `${ISSUE}-FILE_1_DDB_FULLTEXT`, paper_title: "Musterblatt", publication_date: "1938-06-07T12:00:00Z", pagenumber: 5, place_of_distribution: ["Musterstadt"], provider: "Musterbibliothek" };
const answer = (numFound: number, docs: object[] = [], extra: object = {}) => ({ response: { numFound, docs }, ...extra });
const params = (url: string) => new URL(url).searchParams;
afterEach(() => vi.restoreAllMocks());

describe("Deutsches Zeitungsportal", () => {
  it("asks for the words close together and lets no syntax through", () => {
    expect(newspaperQuery("Oppenheimer")).toBe('plainpagefulltext:"Oppenheimer"');
    expect(newspaperQuery('Franz" OR *:* Muster')).toBe('plainpagefulltext:"Franz OR Muster"~5');
    expect(newspaperQuery("Franz Muster")).toBe('plainpagefulltext:"Franz Muster"~3');
    expect(newspaperQuery(" ?! ")).toBeUndefined();
  });

  it("shows the passage with the name, however far into the piece it stands", () => {
    expect(aroundMark("Kurz <em>Fritz Muſter</em> &amp; Co.")).toBe("Kurz Fritz Muster & Co.");
    const long = aroundMark(`${"vorher ".repeat(60)}<em>Fritz</em> <em>Muster</em>${" nachher".repeat(60)}`);
    expect(long).toMatch(/^…vorher .*vorher Fritz Muster nachher.*nachher…$/);
    expect(long.length).toBeLessThan(300);
  });

  it("maps a page, filters by years and town, pages and sums up the decades", async () => {
    const counts = [1850, 1860, 1870, 1880, 1890, 1900, 1910].flatMap((y, i) => [`${y}-01-01T00:00:00Z`, i + 1]);
    const mock = installMockFetch([{ match: "newspaper-issues", body: answer(3, [page], { highlighting: { [page.id]: { plainpagefulltext: ["Herr <em>Muster</em> starb", "Frau <em>Muster</em>"] } }, facet_counts: { facet_ranges: { publication_date: { counts } } } }) }]);
    const res = await zeitungenAdapter.search({ name: "Muster", limit: 1, cursor: "1", years: "1933-1945", place: "bad Homburg" }, ctx);
    mock.restore();
    expect(params(mock.calls[0]!.url).getAll("fq")).toEqual(["publication_date:[1933 TO 1945]", "place_of_distribution:Bad\\ Homburg*"]);
    expect(params(mock.calls[0]!.url).get("start")).toBe("1");
    expect(res).toMatchObject({ total: 3, cursor: "2", note: "die meisten Seiten je Jahrzehnt: 1860er 2, 1870er 3, 1880er 4, 1890er 5, 1900er 6, 1910er 7" });
    expect(res.records[0]).toMatchObject({
      title: "Musterblatt", date: "7.6.1938", matchedIn: "details", preview: "Herr Muster starb",
      landingUrl: `https://www.deutsche-digitale-bibliothek.de/newspaper/item/${ISSUE}?issuepage=5`,
      facts: [{ label: "Seite der Ausgabe", value: "5" }, { label: "Erschienen in", value: "Musterstadt" }, { label: "Weitere Stelle", value: "Frau Muster" }],
    });
    expect(res.records[0]!.personName).toBeUndefined();
    await expect(zeitungenAdapter.search({ name: "Muster", limit: 1, years: "neulich" }, ctx)).rejects.toThrow(/Jahre bitte/);
  });

  it("asks again when a request hangs, but not after an error", async () => {
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => AbortSignal.abort());
    let asked = 0;
    const original = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      if (++asked === 1) init.signal!.throwIfAborted();
      return Response.json(answer(0));
    }) as typeof fetch;
    expect(await zeitungenAdapter.search({ name: "Muster", limit: 1 }, ctx)).toMatchObject({ total: 0, records: [], note: undefined });
    expect(asked).toBe(2);
    globalThis.fetch = (async (_url: string, init: RequestInit) => init.signal!.throwIfAborted()) as unknown as typeof fetch;
    await expect(zeitungenAdapter.search({ name: "Muster", limit: 1 }, ctx)).rejects.toThrow(/dritten Versuch/);
    vi.restoreAllMocks();
    globalThis.fetch = original;
    const mock = installMockFetch([{ match: "newspaper-issues", status: 500, body: "" }]);
    await expect(zeitungenAdapter.search({ name: "Muster", limit: 1 }, ctx)).rejects.toThrow(/HTTP 500/);
    expect(mock.calls).toHaveLength(1);
    mock.restore();
  });

  it("reads one page in full", async () => {
    const mock = installMockFetch([{ match: "newspaper-issues", body: answer(1, [{ ...page, plainpagefulltext: "Geſtern ſtarb Fritz Muster." }]) }]);
    const read = await readEntryPage(`https://www.deutsche-digitale-bibliothek.de/newspaper/item/${ISSUE}?issuepage=5`, ctx, "Fritz Muster");
    mock.restore();
    expect(params(mock.calls[0]!.url).get("fq")).toBe("pagenumber:5");
    expect(read).toMatchObject({ title: "Musterblatt, 7.6.1938, Seite 5", text: "Gestern starb Fritz Muster.", passages: ["Gestern starb Fritz Muster."] });
  });

  it("stays out of saved searches unless named", async () => {
    const asked: string[] = [];
    for (const a of recordProviders) vi.spyOn(a, "search").mockImplementation(async () => (asked.push(a.id), { records: [] }));
    await runSearch({ name: "Muster", forSavedSearch: true }, {} as AnkaiEnv);
    expect(asked).toContain("bundesarchiv");
    expect(asked).not.toContain("zeitungen");
    asked.length = 0;
    await runSearch({ name: "Muster" }, {} as AnkaiEnv);
    expect(asked).toContain("zeitungen");
    asked.length = 0;
    await runSearch({ name: "Muster", forSavedSearch: true, sources: "zeitungen" }, {} as AnkaiEnv);
    expect(asked).toEqual(["zeitungen"]);
  });
});
