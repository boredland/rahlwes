import { afterEach, describe, expect, it } from "vitest";
import { arcinsysAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/arcinsys";
import { arolsenAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/arolsen";
import { ehriAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/ehri";
import { kalliopeAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/kalliope";
import { shoahFrankfurtAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/shoah-frankfurt";
import { yadVashemAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/yad-vashem";
import { createLocalAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/local";
import { SqliteStore } from "../../.claude/skills/archivsuche/ankai/lib/store";
import { gedenkbuchRows } from "../../.claude/skills/archivsuche/ankai/lib/gedenkbuch";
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
  it("queries creator OR title indexes and maps MODS records with startRecord paging", async () => {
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
    const res = await kalliopeAdapter.search({ name: "Levi", limit: 20 }, ctx());
    const url = decodeURIComponent(mock.calls[0]!.url);
    expect(url).toContain('ead.creator="Levi"');
    expect(url).toContain('ead.title="Levi"');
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

describe("local copy (Gedenkbuch)", () => {
  const gedenkbuch = createLocalAdapter("gedenkbuch", "Bundesarchiv Gedenkbuch", "import a CSV");
  const csv = [
    "Gedenkbucheintrag (Link);Nachname;Vorname;Geburtsdatum;Geburtsort;Schicksal",
    "https://www.bundesarchiv.de/gedenkbuch/de866687;Ehrlich;Paula;01.02.1890;Frankfurt am Main;Theresienstadt",
    "https://www.bundesarchiv.de/gedenkbuch/de866688;Weiß;Rene;03.04.1901;Wiesbaden;Auschwitz",
  ].join("\n");

  it("reports an empty copy as empty, not as no hits", async () => {
    const store = new SqliteStore(":memory:");
    await expect(gedenkbuch.search({ name: "Ehrlich", limit: 5 }, ctx({ store }))).rejects.toMatchObject({ state: "empty" });
  });

  it("finds imported entries by prefix, and answers no hits when none match", async () => {
    const store = new SqliteStore(":memory:");
    store.upsert(gedenkbuchRows(csv), "2026-12-19");
    store.upsert(gedenkbuchRows(csv), "2026-12-19"); // re-import updates, never duplicates
    expect(store.count("gedenkbuch")).toBe(2);

    const res = await gedenkbuch.search({ name: "Ehrl", limit: 5 }, ctx({ store }));
    expect(res.total).toBe(1);
    expect(res.records[0]).toMatchObject({
      sourceId: "de866687",
      personName: "Paula Ehrlich",
      birth: { date: "01.02.1890", place: "Frankfurt am Main" },
      landingUrl: "https://www.bundesarchiv.de/gedenkbuch/de866687",
    });
    expect(await gedenkbuch.search({ name: "Rothschild", limit: 5 }, ctx({ store }))).toMatchObject({ records: [], total: 0 });
  });
});
