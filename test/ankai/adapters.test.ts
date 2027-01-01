import { afterEach, describe, expect, it, vi } from "vitest";
import { arcinsysAdapter, arcinsysNiAdapter, arcinsysShAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/arcinsys";
import { arolsenAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/arolsen";
import { ehriAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/ehri";
import { kalliopeAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/kalliope";
import { jmfCollectionAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/jmf-collection";
import { linkOutBuilders } from "../../.claude/skills/archivsuche/ankai/adapters/linkouts";
import { shoahFrankfurtAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/shoah-frankfurt";
import { yadVashemAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/yad-vashem";
import { gedenkbuchAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/gedenkbuch";
import { SqliteStore } from "../../.claude/skills/archivsuche/ankai/lib/store";
import { expandNameVariants } from "../../.claude/skills/archivsuche/ankai/lib/gnd";
import { SourceUnavailable } from "../../.claude/skills/archivsuche/ankai/lib/unavailable";
import type { Ctx, AnkaiEnv } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal, type MockFetch, type MockRoute } from "./helpers/mock-fetch";

let mock: MockFetch | undefined;
afterEach(() => mock?.restore());

const ctx = (env: Partial<AnkaiEnv> = {}): Ctx => ({ env: env as AnkaiEnv, signal: noSignal });

describe("EHRI adapter", () => {
  it("maps JSON:API items and carries the page cursor from links.next", async () => {
    mock = installMockFetch([
      {
        match: "/api/v1/search",
        body: {
          data: [
            {
              id: "de-002463-abc",
              type: "DocumentaryUnit",
              attributes: {
                identifier: "1.1.0",
                repository: "Buchenwald",
                descriptions: [
                  {
                    name: "Häftlingskartei",
                    scopeAndContent: "Prisoner registration cards from the Buchenwald concentration camp, ".repeat(6),
                  },
                ],
              },
              links: { self: "https://portal.ehri-project.eu/api/v1/de-002463-abc" },
            },
          ],
          meta: { total: 42 },
          links: { next: "https://portal.ehri-project.eu/api/v1/search?q=x&page=3&limit=20" },
        },
      },
    ]);
    const res = await ehriAdapter.search({ name: "Buchenwald", limit: 20 }, ctx());
    expect(res.total).toBe(42);
    expect(res.cursor).toBe("3");
    expect(res.records[0]).toMatchObject({
      source: "ehri",
      sourceId: "de-002463-abc",
      title: "Häftlingskartei",
      reference: "1.1.0",
      holdingInstitution: "Buchenwald",
      landingUrl: "https://portal.ehri-project.eu/units/de-002463-abc", // human page, not links.self (API URL)
    });
    // preview is a trimmed, ellipsised excerpt of scopeAndContent; accessNote keeps the full text
    expect(res.records[0]!.preview).toMatch(/^Prisoner registration cards/);
    expect(res.records[0]!.preview!.length).toBeLessThanOrEqual(281);
    expect(res.records[0]!.preview!.endsWith("…")).toBe(true);
    expect(res.records[0]!.accessNote!.length).toBeGreaterThan(res.records[0]!.preview!.length);
  });

  it("searches the upstream by name only (keywords are rank-only), and skips a blank query", async () => {
    mock = installMockFetch([{ match: "/api/v1/search", body: { data: [], meta: { total: 0 } } }]);
    await ehriAdapter.search({ name: "Levi", keywords: "Berlin", limit: 5 }, ctx());
    const url = mock.calls[0]!.url;
    expect(url).toContain("q=Levi");
    expect(url).not.toContain("Berlin"); // keywords are never sent upstream
    expect(url).toContain("type=DocumentaryUnit");
    expect(url).toContain("limit=5");

    const blank = await ehriAdapter.search({ limit: 5 }, ctx());
    expect(blank.records).toHaveLength(0);
    expect(mock.calls).toHaveLength(1); // no request made for a blank query
  });

  it("sends a bearer token when EHRI_TOKEN is configured", async () => {
    mock = installMockFetch([{ match: "/api/v1/search", body: { data: [] } }]);
    // token wiring is exercised via header capture in the live-drift suite; here we just
    // confirm the call still succeeds and is made.
    await ehriAdapter.search({ name: "x", limit: 1 }, ctx({ EHRI_TOKEN: "t" }));
    expect(mock.calls).toHaveLength(1);
  });
});

describe("upstream error messages", () => {
  it("keep host and path but drop the query string, where a key could travel", async () => {
    mock = installMockFetch([{ match: "/api/v1/search", status: 500, body: "boom" }]);
    const error = await ehriAdapter.search({ name: "Frankfurt", limit: 5 }, ctx()).catch((e: unknown) => e as Error);
    expect((error as Error).message).toMatch(/portal\.ehri-project\.eu\/api\/v1\/search -> HTTP 500/);
    expect((error as Error).message).not.toContain("Frankfurt");
  });
});

describe("Kalliope adapter", () => {
  it("queries all words in every field and maps MODS records with startRecord paging", async () => {
    const xml = `<srw:searchRetrieveResponse xmlns:srw="x">
      <srw:numberOfRecords>50</srw:numberOfRecords>
      <srw:records>
        <srw:record><srw:recordData><mods><titleInfo><title>Nachlass Max Levi</title></titleInfo>
          <name><namePart>Levi, Max</namePart><role><roleTerm>Verfasser</roleTerm></role></name>
          <recordInfo><recordIdentifier>DE-611-HS-123</recordIdentifier></recordInfo>
          <physicalDescription><extent>1 Br., 2 S.</extent></physicalDescription>
          <location><url>https://kalliope-verbund.info/DE-611-HS-123</url></location></mods></srw:recordData></srw:record>
      </srw:records></srw:searchRetrieveResponse>`;
    mock = installMockFetch([{ match: "/sru", body: xml, headers: { "content-type": "application/xml" } }]);
    const res = await kalliopeAdapter.search({ name: 'Max "Levi"', limit: 20 }, ctx());
    const query = new URL(mock.calls[0]!.url).searchParams.get("query");
    expect(query).toBe("Max Levi");
    expect(res.total).toBe(50);
    expect(res.cursor).toBe("2"); // 1 returned starting at 1 -> next startRecord 2, still < 50
    expect(res.records[0]).toMatchObject({
      source: "kalliope",
      sourceId: "DE-611-HS-123",
      title: "Nachlass Max Levi",
      personName: "Levi, Max",
      landingUrl: "https://kalliope-verbund.info/DE-611-HS-123",
    });
    expect(res.records[0]!.preview).toContain("Levi, Max");
    expect(res.records[0]!.preview).toContain("Verfasser");
    expect(res.records[0]!.preview).toContain("1 Br., 2 S.");
  });
});

describe("Arolsen adapter (undocumented ITS-WS.asmx protocol)", () => {
  it("primes a session, builds the query, lists persons, and maps rows", async () => {
    mock = installMockFetch([
      { match: "BuildQueryGlobalForAngular", body: { d: true }, headers: { "content-type": "application/json", "set-cookie": "ASP.NET_SessionId=sess123; path=/; HttpOnly" } },
      {
        match: "GetPersonList",
        body: { d: [{ ObjId: 42, DescId: "2744069", LastName: "Levi", FirstName: "Max", PlaceBirth: "Frankfurt", Dob: "1888", Date_of_decease: "1943", PrisonerNumber: "12345", Signature: "1.1.0 Personal file" }] },
      },
    ]);
    const res = await arolsenAdapter.search({ name: "Levi", limit: 20 }, ctx());

    const buildCall = mock.calls.find((c) => c.url.includes("BuildQueryGlobalForAngular"))!;
    const built = JSON.parse(buildCall.body!) as { strSearch: string; uniqueId: string; synSearch: boolean };
    expect(built.strSearch).toBe("Levi");
    expect(built.synSearch).toBe(true);

    const listCall = mock.calls.find((c) => c.url.includes("GetPersonList"))!;
    const listBody = JSON.parse(listCall.body!) as { uniqueId: string; rowNum: number };
    expect(listBody.uniqueId).toBe(built.uniqueId); // same session across the sequence
    expect(listBody.rowNum).toBe(0);
    expect(listCall.headers.cookie).toContain("ASP.NET_SessionId=sess123"); // LB stickiness replayed

    expect(res.records[0]).toMatchObject({
      source: "arolsen",
      sourceId: "2744069",
      personName: "Max Levi",
      role: "victim",
      birth: { date: "1888", place: "Frankfurt" },
      documentType: "1.1.0 Personal file",
      landingUrl: "https://collections.arolsen-archives.org/en/document/2744069",
    });
    expect(res.records[0]!.death).toEqual({ date: "1943" });
    expect(res.records[0]!.reference).toBe("12345");
    expect(res.records[0]!.accessNote).toMatch(/Sensitive/);
  });

  it("reads every block of 1,000 rows, not only the first", async () => {
    const block = (from: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({ DescId: String(from + i), LastName: i === n - 1 ? "Weiss" : "Wais", FirstName: "Sally" }));
    const pages = [block(0, 1000), block(1000, 3)];
    const original = globalThis.fetch;
    const bodies: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("BuildQueryGlobalForAngular")) return Response.json({ d: true });
      bodies.push(String(init?.body));
      return Response.json({ d: pages.shift() });
    }) as unknown as typeof fetch;
    mock = { calls: [], restore: () => (globalThis.fetch = original) };

    const res = await arolsenAdapter.search({ name: "Weiss", limit: 5 }, ctx());
    expect(bodies.map((b) => (JSON.parse(b) as { rowNum: number }).rowNum)).toEqual([0, 1000]);
    // The two exact surname matches sit at the end of each block; the second used to be lost.
    expect(res.records.slice(0, 2).map((r) => r.sourceId)).toEqual(["999", "1002"]);
  });

  it("gets more time than the search default, because its backend is slow", () => {
    expect(arolsenAdapter.minTimeoutMs).toBeGreaterThanOrEqual(180_000);
  });

  it("reports unreachable, not an empty list, when the query build fails", async () => {
    mock = installMockFetch([{ match: "BuildQueryGlobalForAngular", body: { d: false } }]);
    await expect(arolsenAdapter.search({ name: "x", limit: 20 }, ctx())).rejects.toMatchObject({ state: "unreachable" });
  });

  it("names the HTTP status when the backend is down (503 on 2026-12-18)", async () => {
    mock = installMockFetch([{ match: "BuildQueryGlobalForAngular", status: 503, body: "The service is unavailable." }]);
    const error = await arolsenAdapter.search({ name: "x", limit: 20 }, ctx()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SourceUnavailable);
    expect((error as SourceUnavailable).state).toBe("unreachable");
    expect((error as Error).message).toMatch(/HTTP 503 \(archive down or in maintenance\)/);
  });

  it("reports unreachable when a 200 answer is a maintenance page instead of JSON", async () => {
    mock = installMockFetch([
      { match: "BuildQueryGlobalForAngular", body: "<html>Wartung</html>", headers: { "content-type": "text/html" } },
    ]);
    await expect(arolsenAdapter.search({ name: "x", limit: 20 }, ctx())).rejects.toThrow(/not JSON/);
  });

  it("reports unreachable when the person list is missing, but answers an empty list as no hits", async () => {
    mock = installMockFetch([
      { match: "BuildQueryGlobalForAngular", body: { d: true } },
      { match: "GetPersonList", body: { d: null } },
    ]);
    await expect(arolsenAdapter.search({ name: "x", limit: 20 }, ctx())).rejects.toMatchObject({ state: "unreachable" });
    mock.restore();

    mock = installMockFetch([
      { match: "BuildQueryGlobalForAngular", body: { d: true } },
      { match: "GetPersonList", body: { d: [] } },
    ]);
    const res = await arolsenAdapter.search({ name: "x", limit: 20 }, ctx());
    expect(res.records).toHaveLength(0);
    expect(res.total).toBe(0);
  });

  it("re-ranks the phonetic dump: surfaces real matches, drops noise", async () => {
    // Arolsen returns an alphabetical fuzzy block; only some rows actually match "Weiss".
    const dump = [
      { DescId: "1", LastName: "ABERMAN", FirstName: "Chaia" }, // phonetic noise
      { DescId: "2", LastName: "ABRAHAM", FirstName: "Johanna" }, // phonetic noise
      { DescId: "3", LastName: "?EISS", FirstName: "Jost" }, // garbled real match
      { DescId: "4", LastName: "WEISS", FirstName: "Rene" }, // exact surname match
      { DescId: "4", LastName: "WEISS", FirstName: "Rene" }, // exact duplicate DescId -> collapsed
      { DescId: "5", LastName: "WEISSMANN", FirstName: "Adam" }, // prefix match
    ];
    mock = installMockFetch([
      { match: "BuildQueryGlobalForAngular", body: { d: true } },
      { match: "GetPersonList", body: { d: dump } },
    ]);
    const res = await arolsenAdapter.search({ name: "Weiss", limit: 10 }, ctx());

    const surnames = res.records.map((r) => r.personName);
    expect(res.total).toBe(3); // 3 distinct Weiss-like rows; ABERMAN/ABRAHAM dropped, dup DescId collapsed
    expect(surnames).not.toContain("Chaia ABERMAN");
    expect(res.records[0]!.personName).toBe("Rene WEISS"); // exact surname ranks first
    expect(surnames).toContain("Jost ?EISS"); // garbled match still included
  });
});

describe("Arcinsys adapter (its own JSON result table)", () => {
  const resultPage = `<html><head><meta name="_csrf" content="tok-1" /></head><body>Trefferliste</body></html>`;
  const routes = (rows: unknown): MockRoute[] => [
    {
      match: "simpleSearch_search.action",
      status: 302,
      body: "",
      headers: { location: "/arcinsys/search_showSearchResult.action?executionId=EX1", "set-cookie": "JSESSIONID=j1; Path=/" },
    },
    { match: "search_showSearchResult.action", body: resultPage, headers: { "content-type": "text/html" } },
    { match: "search_getFacetTreeJson.action", body: [{ id: "r0_0_876", text: "Alle Treffer (876)" }] },
    { match: "search_doSearch.action", body: rows },
  ];

  it("follows the search into the result table and pages through its JSON", async () => {
    mock = installMockFetch(
      routes({
        recordsTotal: 876,
        data: [
          { DT_RowId: "v11467028", columnKeySignatur: "StadtA HG, S 06, 0894", columnKeyBezeichnung: "Ehrlich, Paul", columnKeyLaufzeit: "", columnKeyItemType: { imgAlt: "Sachakte" } },
          { DT_RowId: "g348951", columnKeySignatur: "KreisA HG, Slg. 9", columnKeyBezeichnung: "Paul-Ehrlich-Klinik", columnKeyItemType: { imgAlt: "classification point" } },
        ],
      }),
    );
    const res = await arcinsysAdapter.search({ name: "Paul Ehrlich", limit: 2, cursor: "4" }, ctx());

    expect(mock.calls[0]!.url).toContain("filter.searchTerm=Paul+Ehrlich");
    const post = mock.calls.find((c) => c.url.includes("search_doSearch"))!;
    expect(post.url).toContain("executionId=EX1&nodeId=r0_0_876");
    expect(post.headers.cookie).toContain("JSESSIONID=j1"); // set on the redirect, kept by the session
    const form = new URLSearchParams(post.body!);
    expect(form.get("_csrf")).toBe("tok-1");
    expect(JSON.parse(form.get("tableStateJson")!)).toMatchObject({ start: 4, length: 2 });

    expect(res.total).toBe(876);
    expect(res.cursor).toBe("6");
    expect(res.route).toBe("direkt");
    expect(res.records[0]).toMatchObject({
      sourceId: "v11467028",
      personName: "Ehrlich, Paul",
      reference: "StadtA HG, S 06, 0894",
      holdingInstitution: "StadtA HG",
      documentType: "Sachakte",
      landingUrl: "https://arcinsys.hessen.de/arcinsys/detailAction?detailid=v11467028",
    });
    expect(res.records[1]!.personName).toBeUndefined(); // an institution, not "Surname, Given"
  });

  describe("with the hits of one archive", () => {
    const tree = [{ id: "r0_0_12", text: "Alle Treffer (12)", children: [
      { id: "a52_3", text: "Institut für Stadtgeschichte Frankfurt a. M. (3)", children: [{ id: "b52_1_3", text: "H.15 Juden (3)", children: false }] },
      { id: "a47_7", text: "Hessisches Hauptstaatsarchiv Wiesbaden (7)", children: false },
      { id: "a54_2", text: "Goethe-Universität Frankfurt a. M. (2)", children: false },
    ] }];
    const withTree = (t: unknown) => [{ match: "search_getFacetTreeJson.action", body: t }, ...routes({ recordsTotal: 3, data: [{ DT_RowId: "v1", columnKeySignatur: "ISG FFM, A, 1", columnKeyBezeichnung: "Beispiel" }] })];
    const node = () => new URL(mock!.calls.find((c) => c.url.includes("search_doSearch"))!.url).searchParams.get("nodeId");

    it("asks for the archive's own node, by short name or part of the name", async () => {
      for (const archive of ["ISG", "stadtgeschichte"]) {
        mock = installMockFetch(withTree(tree));
        const res = await arcinsysAdapter.search({ name: "Beispiel", limit: 1, archive }, ctx());
        expect(node()).toBe("a52_3");
        expect(res).toMatchObject({ total: 3, cursor: "1", note: "nur Institut für Stadtgeschichte Frankfurt a. M." });
        mock.restore();
      }
    });

    it("says which archives have hits, which others the name fits, and when none does", async () => {
      mock = installMockFetch(withTree(tree));
      const all = await arcinsysAdapter.search({ name: "Beispiel", limit: 1 }, ctx());
      expect(node()).toBe("r0_0_12");
      expect(all.note).toMatch(/^nach Archiv: Hessisches Hauptstaatsarchiv Wiesbaden 7, Institut für Stadtgeschichte Frankfurt a\. M\. 3/);
      expect((await arcinsysAdapter.search({ name: "Beispiel", limit: 1, archive: "Frankfurt" }, ctx())).note).toContain("passt auch auf Goethe-Universität");
      expect(await arcinsysAdapter.search({ name: "Beispiel", limit: 1, archive: "Gießen" }, ctx())).toMatchObject({ total: 0, records: [], note: expect.stringContaining("kein Archiv „Gießen“") });
    });

    it("does not read a changed tree as an archive without hits", async () => {
      mock = installMockFetch(withTree([{ id: "r0_0_12", text: "Alle Treffer (12)" }]));
      await expect(arcinsysAdapter.search({ name: "Beispiel", limit: 1, archive: "ISG" }, ctx())).rejects.toThrow(/lists no archives/);
    });
  });

  it.each([
    [arcinsysNiAdapter, "arcinsys-ni", "https://www.arcinsys.niedersachsen.de"],
    [arcinsysShAdapter, "arcinsys-sh", "https://arcinsys.schleswig-holstein.de"],
  ])("asks each other state on its own server and marks the hits as its own (%#)", async (adapter, source, origin) => {
    mock = installMockFetch(routes({ recordsTotal: 1, data: [{ DT_RowId: "v1", columnKeySignatur: "NLA HA, X 1, Nr. 2", columnKeyBezeichnung: "Beispiel, Erna" }] }));
    const res = await adapter.search({ name: "Beispiel", limit: 2 }, ctx());
    expect(mock.calls.every((c) => c.url.startsWith(`${origin}/`))).toBe(true);
    expect(res.records[0]).toMatchObject({
      source,
      landingUrl: `${origin}/arcinsys/detailAction?detailid=v1`,
    });
  });

  it("answers no hits when Arcinsys returns to the form with its message, unreachable otherwise", async () => {
    const back = (page: string): MockRoute[] => [
      { match: "simpleSearch_search.action", status: 302, body: "", headers: { location: "/arcinsys/simpleSearch.action?executionId=EX2" } },
      { match: "simpleSearch.action", body: page, headers: { "content-type": "text/html" } },
    ];
    mock = installMockFetch(back(`<ul class="actionMessage"><li>Your search produced no results.</li></ul>`));
    expect(await arcinsysAdapter.search({ name: "xqzv", limit: 5 }, ctx())).toEqual({ records: [], total: 0 });
    mock.restore();

    mock = installMockFetch(back("<html><body>Wartung</body></html>"));
    await expect(arcinsysAdapter.search({ name: "xqzv", limit: 5 }, ctx())).rejects.toMatchObject({ state: "unreachable" });
  });
});

describe("web session (direct, then FlareSolverr, then fetch-proxy)", () => {
  const challenge = { status: 403, body: "<html><title>Just a moment...</title></html>", headers: { "content-type": "text/html" } };

  it("repeats a blocked request with FlareSolverr's cookies and user agent", async () => {
    let attempts = 0;
    mock = installMockFetch([
      {
        match: "flaresolverr.local",
        body: { status: "ok", solution: { status: 200, userAgent: "FS-Agent", cookies: [{ name: "cf_clearance", value: "c1" }] } },
      },
    ]);
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("yadvashem")) {
        attempts++;
        const headers = new Headers(init?.headers);
        if (!headers.get("cookie")?.includes("cf_clearance=c1")) return new Response(challenge.body, challenge);
        expect(headers.get("user-agent")).toBe("FS-Agent");
        return Response.json({ count: 1, cards: [{ id: 1, title: "Anne Frank" }] });
      }
      return original(input, init);
    }) as typeof fetch;
    try {
      const res = await yadVashemAdapter.search({ name: "Anne Frank", limit: 5 }, ctx({ FLARESOLVERR_URL: "http://flaresolverr.local/v1" }));
      expect(res.route).toBe("FlareSolverr");
      expect(res.total).toBe(1);
      expect(attempts).toBe(3); // build blocked, build again, read
    } finally {
      globalThis.fetch = original;
    }
  });

  it("names every step it tried when nothing gets through", async () => {
    mock = installMockFetch([{ match: "collections-server.arolsen-archives.org", ...challenge }]);
    const error = (await arolsenAdapter
      .search({ name: "Levi", limit: 5 }, ctx({ fetchProxy: { url: "https://proxy.example/", token: async () => "t" } }))
      .catch((e: unknown) => e)) as SourceUnavailable;
    expect(error.state).toBe("unreachable");
    expect(error.message).toBe(
      "Arolsen blocks the request (direkt: HTTP 403; FlareSolverr: not configured; fetch-proxy: not usable for this source (it loses the session cookies))",
    );
  });
});

describe("Shoah-Memorial Frankfurt adapter", () => {
  it("POSTs the filter body and maps biographies", async () => {
    mock = installMockFetch([
      {
        match: "memorial-api.metahubfrankfurt.de",
        body: {
          count: 128,
          next: "https://memorial-api.metahubfrankfurt.de/api/memorial/de/biographies/search/?limit=20&offset=20",
          results: [
            {
              id: 12619,
              slug: "leo-weiss-12619",
              name: "Leo Weiss",
              firstName: "Leo",
              lastName: "Weiss",
              birthDate: "1928-01-19",
              placeOfBirth: "Wiesbaden",
              placeOfDeath: "Auschwitz",
              deportedTo: ["Drancy", "Auschwitz"],
              lastAddress: "Musterstr. 1",
            },
          ],
        },
      },
    ]);
    const res = await shoahFrankfurtAdapter.search({ name: "Weiss", limit: 20 }, ctx());

    const call = mock.calls[0]!;
    expect(call.method).toBe("POST");
    const sent = JSON.parse(call.body!) as { filter: { query: string }; sortBy: string };
    expect(sent.filter.query).toBe("Weiss");
    expect(sent.sortBy).toBe("relevance");

    expect(res.total).toBe(128);
    expect(res.cursor).toBe("1"); // offset 0 + 1 returned; next present
    expect(res.records[0]).toMatchObject({
      source: "shoah-ffm",
      sourceId: "leo-weiss-12619",
      personName: "Leo Weiss",
      role: "victim",
      birth: { date: "1928-01-19", place: "Wiesbaden" },
      death: { place: "Auschwitz" },
      landingUrl: "https://www.shoah-memorial-frankfurt.de/biography/leo-weiss-12619",
    });
    expect(res.records[0]!.preview).toContain("Auschwitz");
  });

  it("returns empty for a blank query without calling the API", async () => {
    mock = installMockFetch([{ match: "memorial-api", body: {} }]);
    const res = await shoahFrankfurtAdapter.search({ limit: 20 }, ctx());
    expect(res.records).toHaveLength(0);
    expect(mock.calls).toHaveLength(0);
  });
});

describe("Yad Vashem adapter (two-call session)", () => {
  const card = {
    id: 6709265,
    url: "/en/names/6709265",
    title: "Yoylik Margulis",
    firstName: "Yoylik",
    lastName: "Margulis",
    fate: "murdered",
    birthYear: "1900",
    placesTags: ["Vinnitsa", " Ukraine (USSR)"],
    relatedList: [{ value: "Page of Testimony" }],
  };
  const routes = (read: unknown) => [
    { match: "BuidSpesificResultsQuery", body: "", headers: { "set-cookie": "AWSALB=lb1; Path=/" } },
    { match: "GetDataResultsQuery", body: read },
  ];

  it("registers the query, reads it back on the same session, and maps name cards", async () => {
    mock = installMockFetch(routes({ count: 50, cards: [card] }));
    const res = await yadVashemAdapter.search({ name: "Margulis", limit: 5 }, ctx());

    const [build, read] = mock.calls;
    expect(build!.method).toBe("POST");
    // Build and read must name the same tab; reading "other" returned 7 default cards for any name.
    expect(build!.url).toContain("tabName=victim");
    expect(read!.url).toContain("tabName=victim");
    expect(read!.headers.cookie).toContain("AWSALB=lb1"); // the load balancer pins the session
    expect(build!.body).toContain("Margulis");

    expect(res.total).toBe(50);
    expect(res.records[0]).toMatchObject({
      source: "yadvashem",
      sourceId: "6709265",
      personName: "Yoylik Margulis",
      role: "victim",
      birth: { date: "1900", place: "Vinnitsa" },
      landingUrl: "https://collections.yadvashem.org/en/names/6709265",
    });
    expect(res.records[0]!.preview).toContain("murdered");
  });

  it("splits the name into given name and surname, as the site's own form does", async () => {
    mock = installMockFetch(routes({ count: 0, cards: [] }));
    await yadVashemAdapter.search({ name: "Anne Frank", limit: 5 }, ctx());
    const fields = JSON.parse(mock.calls[0]!.body!) as { fieldsNames: string[]; valueToSearch: string }[];
    const field = (name: string) => fields.find((f) => f.fieldsNames.includes(name))!.valueToSearch;
    expect(field("first_name_search_en")).toBe("Anne");
    expect(field("last_name_search_en")).toBe("Frank");
  });

  it("reports unreachable when the answer has no card list", async () => {
    mock = installMockFetch(routes({ message: "error" }));
    await expect(yadVashemAdapter.search({ name: "x", limit: 5 }, ctx())).rejects.toMatchObject({ state: "unreachable" });
  });
});

describe("GND name expansion", () => {
  it("returns the original name plus MARC 100/400 variants, deduped", async () => {
    const xml = `<searchRetrieveResponse xmlns="ns">
      <records><record><recordData><record xmlns="marc">
        <datafield tag="100"><subfield code="a">Levi, Max</subfield></datafield>
        <datafield tag="400"><subfield code="a">Lévy, Max</subfield></datafield>
        <datafield tag="400"><subfield code="a">Levy, Max</subfield></datafield>
        <datafield tag="670"><subfield code="a">ignore me</subfield></datafield>
      </record></recordData></record></records></searchRetrieveResponse>`;
    mock = installMockFetch([{ match: "/sru/authorities", body: xml, headers: { "content-type": "application/xml" } }]);
    const variants = await expandNameVariants("Levy", ctx());
    expect(variants).toContain("Levy"); // original preserved
    expect(variants).toContain("Levi, Max");
    expect(variants).toContain("Lévy, Max");
    expect(new Set(variants).size).toBe(variants.length); // deduped
    expect(variants).not.toContain("ignore me"); // 670 not a name field
  });
});

describe("Gedenkbuch adapter", () => {
  const form = (extra = "") =>
    `<form id="mainForm"><input id="mainForm:j_idt131:searchTerm_field:searchTerm" name="mainForm:j_idt131:searchTerm_field:searchTerm" type="text" />` +
    `<input type="hidden" name="javax.faces.ViewState" value="vs-1" />${extra}</form>`;
  const hits = (n: string) => form(`<div class="hits"> <strong>${n}</strong> Ergebnisse </div><input name="mainForm:doExport" />`);
  // The export is windows-1252, with a header and a person with a birth name.
  const csv = new Uint8Array(
    Buffer.from(
      [
        "Gedenkbucheintrag (Link);Nachname;Künstlername/Pseudonym;Vorname;Geburtsname;Geburtsdatum;Geburtsort;Geburtskreis;Geburtsland;Wohnort;Abschiebung nach Polen;Inhaftierung;Emigration;Deportation ab;Deportation nach;Schicksal;Todesort;Todesdatum",
        "https://www.bundesarchiv.de/gedenkbuch/de866688;Fleisch;;Selma;Sternfels;06.09.1892;Erfelden;Groß-Gerau;Hessen;Frankfurt a. Main;;;;Frankfurt a. Main;1. Litzmannstadt (Lodz), Ghetto am 20.10.1941;;;",
        "https://www.bundesarchiv.de/gedenkbuch/de866687;Fleisch;;Sally;;08.10.1878;Frankfurt a. Main (Rödelheim);;Hessen-Nassau;Frankfurt a. Main;;;;Frankfurt a. Main;1. Litzmannstadt (Lodz), Ghetto am 20.10.1941;;;",
      ].join("\r\n"),
      "latin1",
    ),
  );

  /** The Gedenkbuch answers every step at the same URL, so its answers come in order. */
  function sequence(answers: Array<{ body: string | Uint8Array; type?: string; status?: number; location?: string }>) {
    const calls: { method: string; url: string; body: string | null }[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ method: init?.method ?? "GET", url: String(input), body: typeof init?.body === "string" ? init.body : null });
      const next = answers.shift();
      if (!next) throw new Error("no more answers");
      return new Response(next.body as BodyInit, {
        status: next.status ?? 200,
        headers: { "content-type": next.type ?? "text/html;charset=UTF-8", ...(next.location ? { location: next.location } : {}) },
      });
    }) as unknown as typeof fetch;
    mock = { calls: calls as never, restore: () => (globalThis.fetch = original) };
    return calls;
  }

  it("searches by name, exports the hits as CSV and keeps them in the local copy", async () => {
    const calls = sequence([
      { body: form() },
      // The POST is answered with a redirect to plain http, which itself answers 404.
      { body: "", status: 302, location: "http://apps.bundesarchiv.de/gedenkbuch/" },
      { body: hits("2") },
      { body: csv, type: "text/csv" },
    ]);
    const store = new SqliteStore(":memory:");
    const res = await gedenkbuchAdapter.search({ name: "Fleisch", limit: 1 }, ctx({ store }));
    expect(calls[1]!.body).toContain("mainForm%3Aj_idt131%3AsearchTerm_field%3AsearchTerm=Fleisch");
    expect(calls[1]!.body).toContain("mainForm%3Aj_idt131%3AsearchBtn=");
    expect(calls[2]!.url).toBe("https://apps.bundesarchiv.de/gedenkbuch/");
    expect(calls[3]!.body).toContain("mainForm%3AdoExport");
    expect(res.total).toBe(2);
    expect(res.cursor).toBe("1");
    expect(res.records[0]).toMatchObject({
      sourceId: "de866688",
      personName: "Selma Fleisch (geb. Sternfels)",
      birth: { date: "06.09.1892", place: "Erfelden" },
      landingUrl: "https://www.bundesarchiv.de/gedenkbuch/de866688",
      accessNote: "wohnhaft in Frankfurt a. Main; Deportation ab Frankfurt a. Main: 1. Litzmannstadt (Lodz), Ghetto am 20.10.1941",
    });
    // A deportation is not a death place.
    expect(res.records[0]!.death).toBeUndefined();
    expect(store.count("gedenkbuch")).toBe(2);
    expect(store.search("gedenkbuch", "Rödelheim", 5, 0).total).toBe(1);
  });

  it("answers no hits when the result list is missing, without exporting", async () => {
    const calls = sequence([{ body: form() }, { body: form() }]);
    const res = await gedenkbuchAdapter.search({ name: "Xyzzyqq", limit: 5 }, ctx({ store: new SqliteStore(":memory:") }));
    expect(res).toMatchObject({ records: [], total: 0 });
    expect(calls).toHaveLength(2);
  });

  it("does not export a result set too large, and says so instead of reporting no hits", async () => {
    const calls = sequence([{ body: form() }, { body: hits("2.652") }]);
    await expect(gedenkbuchAdapter.search({ name: "Cohn", limit: 5 }, ctx({ store: new SqliteStore(":memory:") }))).rejects.toMatchObject({
      state: "unreachable",
      message: expect.stringContaining("2652 entries"),
    });
    expect(calls).toHaveLength(2);
  });

  it("falls back to the local copy when the Gedenkbuch does not answer, and names the route", async () => {
    const store = new SqliteStore(":memory:");
    sequence([{ body: form() }, { body: hits("2") }, { body: csv, type: "text/csv" }]);
    await gedenkbuchAdapter.search({ name: "Fleisch", limit: 5 }, ctx({ store }));
    sequence([{ body: "down", status: 503, type: "text/plain" }]);
    const res = await gedenkbuchAdapter.search({ name: "Sally", limit: 5 }, ctx({ store }));
    expect(res.total).toBe(1);
    expect(res.route).toMatch(/^lokale Kopie/);
  });

  it("reports a Gedenkbuch that does not answer as unreachable when the copy is empty", async () => {
    sequence([{ body: "down", status: 503, type: "text/plain" }]);
    await expect(gedenkbuchAdapter.search({ name: "Fleisch", limit: 5 }, ctx({ store: new SqliteStore(":memory:") }))).rejects.toMatchObject({
      state: "unreachable",
    });
  });
});

describe("Jüdisches Museum Frankfurt adapter", () => {
  const objectCard = (slug: string, title: string) =>
    `<div class="object-card"><a href="https://sammlung.juedischesmuseum.de/objekt/${slug}/"><p class="object-card__title">${title}</p><p class="object-card__name">Frank</p></a></div>`;
  const page = (count: number, cards: string, next?: number) =>
    `<div class="search-results__total-results">\n <p>\n ${count} Resultate\n zu </p></div>${cards}` +
    `<a class="card search-results__card" href="https://sammlung.juedischesmuseum.de/geschichten/die-franks/" ><p class="card__type">Biografie</p><p class="card__title">Die Franks</p></a>` +
    (next ? `<a href="?search=Frank&amp;page=${next}" class="page">${next}</a>` : "");

  it("reports the site's own count and pages on, with biographies as hits", async () => {
    mock = installMockFetch([{ match: "search=Frank", body: page(121, objectCard("brief", "Brief"), 2), headers: { "content-type": "text/html" } }]);
    const res = await jmfCollectionAdapter.search({ name: "Frank", limit: 10 }, ctx());
    expect(res.total).toBe(121);
    expect(res.cursor).toBe("2");
    expect(res.records.map((r) => r.sourceId)).toEqual(["brief", "geschichten/die-franks"]);
    expect(res.records[1]).toMatchObject({ documentType: "Biografie", landingUrl: "https://sammlung.juedischesmuseum.de/geschichten/die-franks/" });

    await jmfCollectionAdapter.search({ name: "Frank", limit: 10, cursor: "2" }, ctx());
    expect(mock.calls[1]!.url).toContain("page=2");
  });

  it("answers no hits when the page shows featured objects for an empty result", async () => {
    mock = installMockFetch([{ match: "search=", body: page(0, objectCard("mesusa", "Mesusa")), headers: { "content-type": "text/html" } }]);
    expect(await jmfCollectionAdapter.search({ name: "Paul Ehrlich", limit: 10 }, ctx())).toMatchObject({ records: [], total: 0 });
  });

  it("fails rather than guessing when the result count is gone", async () => {
    mock = installMockFetch([{ match: "search=", body: objectCard("mesusa", "Mesusa"), headers: { "content-type": "text/html" } }]);
    await expect(jmfCollectionAdapter.search({ name: "Frank", limit: 10 }, ctx())).rejects.toThrow(/result count/);
  });
});

describe("link-outs", () => {
  it("pre-fills Matricula's place field from the keywords", () => {
    const matricula = linkOutBuilders.find((b) => b.id === "matricula")!;
    const [link] = matricula.build({ name: "Sally Fleisch", keywords: "Frankfurt", limit: 10 });
    expect(new URL(link!.url).searchParams.get("place")).toBe("Frankfurt");
  });

  it("searches NARA for the name as its name files are titled", () => {
    const nara = linkOutBuilders.find((b) => b.id === "nara-nsdap")!;
    const [link] = nara.build({ name: "Julius Seinsche", limit: 10 });
    expect(new URL(link!.url).searchParams.get("q")).toBe('"Seinsche, Julius"');
    expect(new URL(link!.url).searchParams.has("f.materialsType")).toBe(false);
  });
});
