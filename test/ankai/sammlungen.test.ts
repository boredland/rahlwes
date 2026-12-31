import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { digibaeckAdapter, parseDigibaeck } from "../../.claude/skills/archivsuche/ankai/adapters/digibaeck";
import { hmfAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/hmf";
import { imjAdapter, parseImjResults } from "../../.claude/skills/archivsuche/ankai/adapters/imj";
import {
  iaPhrases,
  internetArchiveAdapter,
  parseAdvancedSearch,
  parseFullText,
} from "../../.claude/skills/archivsuche/ankai/adapters/internet-archive";
import { jmfCollectionAdapter, resultCount } from "../../.claude/skills/archivsuche/ankai/adapters/jmf-collection";
import { nliAdapter, parseNli } from "../../.claude/skills/archivsuche/ankai/adapters/nli";
import { jsonFromPage, looksChallenged } from "../../.claude/skills/archivsuche/ankai/lib/fetch-page";
import { guessHebrew, transliterateWord } from "../../.claude/skills/archivsuche/ankai/lib/hebrew";
import { foldGerman, HMF_INDEX_FILE, parseHmfText, searchHmf } from "../../.claude/skills/archivsuche/ankai/lib/hmf";
import { primoQuery, type PnxResponse } from "../../.claude/skills/archivsuche/ankai/lib/primo";
import { SourceUnavailable } from "../../.claude/skills/archivsuche/ankai/lib/unavailable";
import { parseCdx } from "../../.claude/skills/archivsuche/ankai/lib/wayback";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal, type MockFetch } from "./helpers/mock-fetch";

let mock: MockFetch | undefined;
afterEach(() => mock?.restore());

const ctx = (env: Partial<AnkaiEnv> = {}): Ctx => ({ env: env as AnkaiEnv, signal: noSignal });

const HMF_TEXT = `Kurztitel URL
Blick nach Süden in die Judengasse https://web.archive.org/web/https://historisches-museum-frankfurt.de/node/91795
Das Rothschild'sche Stammhaus in der Judengasse https://web.archive.org/web/https://historisches-museum-frankfurt.de/node/91666
Das Rothschild’sche Stammhaus vor dem Umbau https://web.archive.org/web/https://historisches-museum-frankfurt.de/node/91225
Porträt von Katharina Elisabeth Goethe, geborene Textor https://web.archive.org/web/https://historisches-museum-frankfurt.de/node/91750
Blick auf Frankfurt vom Mühlberg aus https://web.archive.org/web/https://historisches-museum-frankfurt.de/node/91747
Franken, Königspfennig, 1200 - 1400 https://web.archive.org/web/https://historisches-museum-frankfurt.de/node/80001
Oppenheimerstraße Nr. 5-7 https://web.archive.org/web/https://historisches-museum-frankfurt.de/node/80002
Das Rothschild'sche Stammhaus in der Judengasse https://web.archive.org/web/https://historisches-museum-frankfurt.de/node/91666
`;

describe("Historisches Museum Frankfurt object list", () => {
  const objects = parseHmfText(HMF_TEXT);

  it("reads one object per line, skips the header and repeated ids", () => {
    expect(objects).toHaveLength(7);
    expect(objects[1]).toEqual({
      id: "91666",
      title: "Das Rothschild'sche Stammhaus in der Judengasse",
      url: "https://web.archive.org/web/https://historisches-museum-frankfurt.de/node/91666",
    });
  });

  it("folds umlauts, their ae/oe/ue spelling, th and doubled letters onto one form", () => {
    expect(foldGerman("Göthe")).toBe(foldGerman("Goethe"));
    expect(foldGerman("Rothschild")).toBe(foldGerman("Rotschild"));
    expect(foldGerman("Mühlberg")).toBe(foldGerman("Muehlberg"));
  });

  it("finds spelling variants and both apostrophes, best match first", () => {
    const ids = (q: string) => searchHmf(objects, q).map((h) => h.object.id);
    expect(ids("Rotschild")).toEqual(["91666", "91225"]);
    expect(ids("Göthe")).toEqual(["91750"]);
    expect(ids("muehlberg")).toEqual(["91747"]);
    expect(ids("Oppenheimer")).toEqual(["80002"]); // compound opening with a long name
  });

  it("does not let a short name match every longer word that starts with it", () => {
    // "Frank" must not find Frankfurt; a short ending (Franken) is still a form of the word.
    expect(searchHmf(objects, "Frank").map((h) => h.object.id)).toEqual(["80001"]);
  });

  it("needs every query word", () => {
    expect(searchHmf(objects, "Rothschild Umbau").map((h) => h.object.id)).toEqual(["91225"]);
    expect(searchHmf(objects, "Leo Baeck")).toEqual([]);
  });

  it("searches the local copy and links the Wayback copy of the old object page", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hmf-"));
    writeFileSync(join(dir, HMF_INDEX_FILE), JSON.stringify({ fetchedAt: "2026-12-19T10:00:00Z", source: "x", objects }));
    const res = await hmfAdapter.search({ name: "Rothschild", limit: 1 }, ctx({ dataDir: dir }));
    expect(res.total).toBe(2);
    expect(res.cursor).toBe("1");
    expect(res.records[0]).toMatchObject({
      source: "hmf",
      sourceId: "91666",
      reference: "Online-Sammlung Nr. 91666",
      landingUrl: "https://web.archive.org/web/https://historisches-museum-frankfurt.de/node/91666",
    });
  });

  it("is not-configured without a data folder, never 'no hits'", async () => {
    await expect(hmfAdapter.search({ name: "Rothschild", limit: 5 }, ctx())).rejects.toBeInstanceOf(SourceUnavailable);
  });
});

describe("Hebrew spellings", () => {
  it("guesses the usual spelling of frequent German-Jewish names", () => {
    expect(guessHebrew("Rothschild")[0]).toBe("רוטשילד");
    expect(guessHebrew("Oppenheimer")[0]).toBe("אופנהיימר");
    expect(guessHebrew("Goldschmidt")[0]).toBe("גולדשמידט");
    expect(guessHebrew("Stern")[0]).toBe("שטרן");
    expect(guessHebrew("Rosenthal")[0]).toBe("רוזנטל");
    expect(guessHebrew("Weiss")).toEqual(["וייס", "ווייס"]);
  });

  it("writes final letters at the end of a word", () => {
    expect(transliterateWord("Neumann")).toBe("נוימן");
    expect(transliterateWord("Katz")).toBe("קץ");
  });

  it("offers a second spelling for ö/ü and st inside a compound", () => {
    expect(guessHebrew("Löwenstein")).toContain("לוונשטיין");
    expect(guessHebrew("Müller")).toEqual(["מילר", "מולר"]);
  });

  it("guesses nothing for a name already in Hebrew", () => {
    expect(guessHebrew("רוטשילד")).toEqual([]);
  });
});

const pnx = (display: Record<string, string[]>, recordid = "REC1"): PnxResponse["docs"] => [
  { pnx: { control: { recordid: [recordid] }, display } },
];

describe("Primo sources", () => {
  it("builds an OR query over the Latin name and its Hebrew spellings", () => {
    expect(primoQuery(["Leo Baeck", "ליאו בק"])).toBe("any,contains,Leo Baeck,OR;any,contains,ליאו בק,AND");
    expect(primoQuery(["a,b;c"])).toBe("any,contains,a b c,AND");
  });

  it("maps DigiBaeck records with collection, shelfmark and the CJH permalink", () => {
    const [r] = parseDigibaeck({
      info: { total: 1 },
      docs: pnx(
        {
          title: ["Rothschild-Lippmann family collection,&nbsp;1729-1980"],
          creator: ["Hans Rothschild 1890-1987.$$QRothschild, Hans"],
          creationdate: ["1729-1980"],
          type: ["archival materials"],
          lds03: ["AR 25026", "MF 1390"],
          availlibrary: ["$$ICJH$$LLBIAR$$1LBI Archives$$2(AR 25026)$$Savailable"],
          description: ["Postcard correspondence."],
        },
        "CJH_ALEPH000200267",
      ),
    });
    expect(r).toMatchObject({
      source: "digibaeck",
      sourceId: "CJH_ALEPH000200267",
      title: "Rothschild-Lippmann family collection, 1729-1980",
      personName: "Hans Rothschild 1890-1987.",
      date: "1729-1980",
      documentType: "archival materials",
      holdingInstitution: "Leo Baeck Institute, LBI Archives",
      reference: "AR 25026, MF 1390",
      landingUrl: "https://links.cjh.org/primo/lbi/CJH_ALEPH000200267",
    });
    expect(r!.original).toBeUndefined();
  });

  it("DigiBaeck asks for a guest token, then searches only the digitized LBI holdings", async () => {
    mock = installMockFetch([
      { match: "/guestJwt/CJH", body: '"token-123"' },
      { match: "/pnxs", body: { info: { total: 30 }, docs: pnx({ title: ["Stammbaum Frank"] }) } },
    ]);
    const res = await digibaeckAdapter.search({ name: "Frank", limit: 1 }, ctx());
    const search = mock.calls[1]!;
    expect(search.headers.authorization).toBe("Bearer token-123");
    expect(search.url).toContain("scope=LBI");
    expect(decodeURIComponent(search.url)).toContain("qInclude=facet_tlevel,exact,online_resources");
    expect(res).toMatchObject({ total: 30, cursor: "1" });
  });

  it("keeps a Hebrew title as the original and marks a hit found only through the guess", () => {
    const [r] = parseNli(
      {
        docs: pnx(
          {
            title: ["משפחת רוטשילד"],
            creationdate: ["1950"],
            type: ["book"],
            lds100: ["NNL_ALEPH990001"],
            availlibrary: ["$$INNL$$LNLI$$1Stacks$$2(S 12)$$Savailable"],
          },
          "dedupmrg1",
        ),
      },
      "Rothschild",
      ["רוטשילד"],
    );
    expect(r).toMatchObject({
      source: "nli",
      reference: "S 12",
      landingUrl: "https://www.nli.org.il/en/books/NNL_ALEPH990001/NLI",
      original: { lang: "he", title: "משפחת רוטשילד" },
      guessedFrom: "רוטשילד",
    });
  });

  it("does not mark a hit as guessed when the Latin name is in it", () => {
    const [r] = parseNli({ docs: pnx({ title: ["Rothschild / רוטשילד"] }) }, "Rothschild", ["רוטשילד"]);
    expect(r!.guessedFrom).toBeUndefined();
  });

  it("NLI goes through FlareSolverr when the direct request meets the browser check", async () => {
    const json = JSON.stringify({ info: { total: 1 }, docs: pnx({ title: ["Rothschild."] }) });
    mock = installMockFetch([
      { match: "merhav.nli.org.il", status: 403, body: "<title>Checking your browser...</title>", headers: { "content-type": "text/html" } },
      {
        match: "localhost:8191",
        body: { status: "ok", solution: { status: 200, response: `<html><body><pre>${json.replace(/&/g, "&amp;")}</pre></body></html>` } },
      },
    ]);
    const res = await nliAdapter.search(
      { name: "Rothschild", hebrewNames: ["רוטשילד"], limit: 5 },
      ctx({ FLARESOLVERR_URL: "http://localhost:8191/v1" }),
    );
    expect(res.route).toBe("FlareSolverr");
    expect(res.records[0]!.title).toBe("Rothschild.");
    const asked = JSON.parse(mock.calls[1]!.body!).url as string;
    expect(new URL(asked).searchParams.get("q")).toBe("any,contains,Rothschild,OR;any,contains,רוטשילד,AND");
  });

  it("NLI without FlareSolverr is unreachable, not 'no hits'", async () => {
    mock = installMockFetch([
      { match: "merhav.nli.org.il", status: 403, body: "<title>Checking your browser...</title>", headers: { "content-type": "text/html" } },
    ]);
    const err = await nliAdapter.search({ name: "Frank", limit: 5 }, ctx()).catch((e) => e);
    expect(err).toBeInstanceOf(SourceUnavailable);
    expect(err.state).toBe("unreachable");
  });
});

describe("browser-check pages", () => {
  it("recognises Radware's interstitial and the NLI check, not a normal page", () => {
    expect(looksChallenged(247, "<script>window.rbzns={}</script>", "text/html")).toBe(true);
    expect(looksChallenged(403, "<title>Checking your browser...</title>", "text/html")).toBe(true);
    expect(looksChallenged(200, "<html>" + "x".repeat(30_000), "text/html")).toBe(false);
  });

  it("reads JSON shown by a browser inside <pre>", () => {
    expect(jsonFromPage<{ a: string }>('<html><pre>{"a":"&lt;b&gt; &amp; c"}</pre></html>')).toEqual({ a: "<b> & c" });
    expect(jsonFromPage<number[]>("[1,2]")).toEqual([1, 2]);
  });
});

describe("Israel Museum", () => {
  const html = `
    <div class="views-row views-row-1"><img src="/sites/default/files/collections/B52_11_1751.jpg">
      <div class="views-field"><span class="field-content"><h3>
      <a href="/en/collections/253053-0" class="x">The Rothschild Brothers</a>
      </h3><a href="/en/collections/253053-0"></a></span></div></div>
    <div class="views-row views-row-2"><h3>
      <a href="/en/collections/287713-0">Portrait of a Man with Mustache (Rothschild?)</a></h3></div>
    <div class="views-row views-row-3"><h3><a href="/en/collections/1-0">כתובה</a></h3></div>`;

  it("parses one object per result row", () => {
    const records = parseImjResults(html);
    expect(records.map((r) => r.sourceId)).toEqual(["253053-0", "287713-0", "1-0"]);
    expect(records[0]).toMatchObject({
      title: "The Rothschild Brothers",
      landingUrl: "https://www.imj.org.il/en/collections/253053-0",
      holdingInstitution: "Israel Museum, Jerusalem",
    });
    expect(records[2]!.original).toEqual({ lang: "he", title: "כתובה" });
  });

  it("asks the site search narrowed to the collection", async () => {
    mock = installMockFetch([{ match: "imj.org.il/en/searchnew", body: `<html>${"x".repeat(25_000)}${html}</html>`, headers: { "content-type": "text/html" } }]);
    const res = await imjAdapter.search({ name: "Rothschild", limit: 2 }, ctx());
    expect(mock.calls[0]!.url).toContain("key=Rothschild&type=1");
    expect(res.records).toHaveLength(2);
    expect(res.route).toBe("direkt");
  });
});

describe("Internet Archive", () => {
  it("searches the umlaut and its spelled-out form as phrases", () => {
    expect(iaPhrases("Löwenstein")).toEqual(['"Löwenstein"', '"Loewenstein"']);
    expect(iaPhrases("Frank")).toEqual(['"Frank"']);
  });

  it("filters by media type and leaves out collections", async () => {
    mock = installMockFetch([
      { match: "advancedsearch.php", body: { response: { numFound: 3, docs: [{ identifier: "a", title: "A", mediatype: "texts" }] } } },
    ]);
    const res = await internetArchiveAdapter.search({ name: "Frank", limit: 1, mediaType: "texts" }, ctx());
    const q = new URL(mock.calls[0]!.url).searchParams.get("q")!;
    expect(q).toContain('title:("Frank")');
    expect(q).toContain("-mediatype:collection");
    expect(q).toContain("mediatype:(texts)");
    expect(res).toMatchObject({ total: 3, cursor: "2" });
  });

  it("maps catalogue items with year, collection and identifier", () => {
    const [r] = parseAdvancedSearch([
      { identifier: "dashaus", title: "Das Haus Rothschild", year: "1928", mediatype: "texts", collection: ["americana"], creator: "Corti" },
    ]);
    expect(r).toMatchObject({
      sourceId: "dashaus",
      date: "1928",
      documentType: "texts",
      holdingInstitution: "Internet Archive, Sammlung americana",
      landingUrl: "https://archive.org/details/dashaus",
      personName: "Corti",
    });
  });

  it("maps full-text hits with the OCR excerpt, without the highlight marks", () => {
    const [r] = parseFullText([
      {
        fields: { identifier: "x", title: "T", year: 1928, mediatype: "texts", __href__: "/details/x?q=Rothschild" },
        highlight: { text: ["Der Bankier {{{Rothschild}}} in Frankfurt"] },
      },
    ]);
    expect(r).toMatchObject({
      source: "ia-volltext",
      date: "1928",
      preview: "Der Bankier Rothschild in Frankfurt",
      landingUrl: "https://archive.org/details/x?q=Rothschild",
    });
  });

  it("lists Wayback snapshots from the CDX rows", () => {
    expect(
      parseCdx([
        ["timestamp", "original", "statuscode", "mimetype"],
        ["20190102030405", "https://example.org/", "200", "text/html"],
      ]),
    ).toEqual([
      {
        timestamp: "20190102030405",
        date: "2019-01-02",
        original: "https://example.org/",
        status: "200",
        mimetype: "text/html",
        url: "https://web.archive.org/web/20190102030405/https://example.org/",
      },
    ]);
  });
});

describe("Jüdisches Museum Frankfurt, nothing found", () => {
  const empty = `<div class="search-results__total-results"><p>
          0 Resultate</p></div><p>Leider haben wir nichts gefunden. Sehen Sie sich stattdessen unsere Highlights der Sammlung an.</p>
    <a href="https://sammlung.juedischesmuseum.de/objekt/mesusa/"><span class="object-card__title">Mesusa</span></a>`;

  it("reads the page's own count", () => {
    expect(resultCount(empty)).toBe(0);
    expect(resultCount('<div class="search-results__total-results"><p>19 Resultate</p>')).toBe(19);
    expect(resultCount("<p>nothing</p>")).toBeUndefined();
  });

  it("returns no hits instead of the highlights shown below '0 Resultate'", async () => {
    mock = installMockFetch([{ match: "sammlung.juedischesmuseum.de", body: empty, headers: { "content-type": "text/html" } }]);
    const res = await jmfCollectionAdapter.search({ name: "Xyzqwv", limit: 20 }, ctx());
    expect(res).toEqual({ records: [], total: 0 });
  });
});
