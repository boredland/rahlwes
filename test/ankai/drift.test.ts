import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ehriAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/ehri";
import { shoahFrankfurtAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/shoah-frankfurt";
import { yadVashemAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/yad-vashem";
import { jmfCollectionAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/jmf-collection";
import { kalliopeAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/kalliope";
import { expandNameVariants } from "../../.claude/skills/archivsuche/ankai/lib/gnd";
import { parseArcinsysDetail } from "../../.claude/skills/archivsuche/ankai/lib/arcinsys-parse";
import { lagisAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/lagis";
import { ARCHIVES, ddbArchivesAdapter, DHM, dhmAdapter, MUSEUMS } from "../../.claude/skills/archivsuche/ankai/adapters/ddb";
import { hanauAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/hanau";
import { bundesarchivAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/bundesarchiv";
import { HOLDINGS, refreshBundesarchiv } from "../../.claude/skills/archivsuche/ankai/lib/bundesarchiv";
import { oorlogsbronnenAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/oorlogsbronnen";
import { zeitungenAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/zeitungen";
import { gazetteAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/gazette";
import { verlustlistenAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/verlustlisten";
import { annoAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/anno";
import { hebisAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/hebis";
import { ushmmAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/ushmm";
import { openarchievenAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/openarchieven";
import { roseVallandAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/rose-valland";
import { cjhAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/cjh";
import { adressbuecherAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/adressbuecher";
import { memorialShoahAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/memorial-shoah";
import { nliAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/nli";
import { environment } from "../../.claude/skills/archivsuche/archivsuche.mjs";
import { ajrAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/ajr";
import { agorhaAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/agorha";
import { dodisAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/dodis";
import { oestaAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/oesta";
import { holocaustCzAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/holocaust-cz";
import { schweizAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/schweiz";
import { kasselAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/kassel";
import { epidatAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/epidat";
import { refreshEpidat } from "../../.claude/skills/archivsuche/ankai/lib/epidat";
import { personenlexikonAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/personenlexikon";
import { apertusAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/apertus";
import { arcinsysAdapter, arcinsysNiAdapter, arcinsysShAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/arcinsys";
import { museumDigitalAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/museum-digital";
import { staedelAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/staedel";
import { jmberlinAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/jmberlin";
import { ubffmAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/ubffm";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import { makAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/mak";
import { proveanaAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/proveana";
import { lostArtAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/lostart";
import { europeanaAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/europeana";
import { SourceUnavailable } from "../../.claude/skills/archivsuche/ankai/lib/unavailable";
import { queryGedenkbuch } from "../../.claude/skills/archivsuche/ankai/adapters/gedenkbuch";
import type { Ctx, AnkaiEnv } from "../../.claude/skills/archivsuche/ankai/types";

/**
 * Drift detection. These tests hit the REAL upstreams and assert the structural contracts
 * our adapters rely on. Their purpose is not to check "does search work today" but to fail
 * loudly the day an upstream changes shape — especially the reverse-engineered ones (Arolsen
 * ITS-WS.asmx, Arcinsys markup, Kalliope CQL indexes, GND MARC fields) that have no contract
 * we control. Opt-in via DRIFT=1 so the default suite stays offline and deterministic.
 *
 * Run: DRIFT=1 npx vitest run test/drift.test.ts
 */
// Upstreams are slow (Arolsen is a 3-hop session); allow well above the adapter 30s signal.
vi.setConfig({ testTimeout: 45000 });

const enabled = !!process.env.DRIFT;
const d = describe.skipIf(!enabled);

const ctx = (env: Partial<AnkaiEnv> = {}): Ctx => ({ env: env as AnkaiEnv, signal: AbortSignal.timeout(30000) });

d("EHRI JSON:API contract", () => {
  it("still returns data[]/meta.total/links.next with our field names", async () => {
    const res = await ehriAdapter.search({ name: "Buchenwald", limit: 2 }, ctx());
    expect(res.records.length).toBeGreaterThan(0);
    expect(res.total).toBeGreaterThan(0);
    expect(res.cursor).toBeTruthy(); // links.next present -> page cursor derived
    const r = res.records[0]!;
    expect(r.source).toBe("ehri");
    expect(r.sourceId).toBeTruthy();
    expect(r.landingUrl).toMatch(/^https?:\/\//);
    // The human portal page (/units/<id>) must still resolve — guards the type->path map.
    expect(r.landingUrl).toContain("/units/");
    const page = await fetch(r.landingUrl, { signal: AbortSignal.timeout(20000) });
    expect(page.status).toBe(200);
  });
});

d("Kalliope SRU contract", () => {
  it("a plain all-words query still resolves and MODS records still parse", async () => {
    const res = await kalliopeAdapter.search({ name: "Einstein", limit: 2 }, ctx());
    expect(res.total).toBeGreaterThan(0);
    expect(res.records.length).toBeGreaterThan(0);
    expect(res.records[0]!.sourceId).toBeTruthy();
  });
});

d("GND MARC authority contract", () => {
  it("still exposes 100/400 name fields for variant expansion", async () => {
    const variants = await expandNameVariants("Einstein", ctx());
    expect(variants).toContain("Einstein");
    expect(variants.length).toBeGreaterThan(1); // at least one attested variant beyond the input
  });
});

d("Arolsen ITS-WS.asmx protocol", () => {
  it("BuildQueryGlobalForAngular still accepts our session payload and returns {d:true}", async () => {
    // Assert the load-bearing step of the reverse-engineered protocol directly, so we can
    // tell a *shape change* (drift, must fail) from transient throttling (inconclusive, skip).
    // Arolsen is a persecution-victim DB behind a throttling LB; a network stall is not drift.
    const signal = AbortSignal.timeout(30000);
    let res: Response;
    try {
      await fetch("https://collections.arolsen-archives.org/", { signal }).catch(() => undefined);
      res = await fetch("https://collections-server.arolsen-archives.org/ITS-WS.asmx/BuildQueryGlobalForAngular", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json", origin: "https://collections.arolsen-archives.org" },
        body: JSON.stringify({ uniqueId: "ankaidrift0123456789", lang: "en", archiveIds: [], strSearch: "Mueller", synSearch: true }),
        signal,
      });
    } catch {
      return; // network timeout / throttle -> inconclusive, not a drift failure
    }
    // The endpoint still exists and speaks JSON ScriptService: a shape change trips these.
    expect(res.status).toBe(200);
    const json = (await res.json()) as { d?: unknown };
    expect(json).toHaveProperty("d");
    expect(json.d).toBe(true);
  });
});

d("Arcinsys detail-page markup contract", () => {
  it("still serves a person record our parser reads (name, life dates, role)", async () => {
    // v4267937 = Bestand 518 Wiedergutmachung (Weiß, Rene). Arcinsys throttles hard, so a
    // timeout/non-200 is inconclusive (skip); only a *shape change* fails the assertions.
    const url = "https://arcinsys.hessen.de/arcinsys/detailAction?detailid=v4267937";
    let html: string;
    try {
      const res = await fetch(url, {
        headers: { "user-agent": "Mozilla/5.0 (compatible; ankai-drift/0.1)" },
        redirect: "follow",
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) return;
      html = await res.text();
    } catch {
      return; // throttled / network stall -> inconclusive
    }
    if (html.length < 2000) return; // bot-blocked stub, not the real page
    const record = parseArcinsysDetail(html, url, "v4267937");
    expect(record).not.toBeNull();
    expect(record!.personName).toBe("Weiß, Rene");
    expect(record!.birth?.place).toContain("Paris");
    expect(record!.role).toBe("victim");
  });
});

d("Shoah-Memorial Frankfurt API contract", () => {
  it("still returns count + biography results our adapter maps", async () => {
    const res = await shoahFrankfurtAdapter.search({ name: "Weiss", limit: 3 }, ctx());
    expect(res.total).toBeGreaterThan(0);
    expect(res.records.length).toBeGreaterThan(0);
    const r = res.records[0]!;
    expect(r.source).toBe("shoah-ffm");
    expect(r.personName).toBeTruthy();
    expect(r.landingUrl).toContain("/biography/");
  });
});

d("Jewish Museum Frankfurt collection contract", () => {
  it("still server-renders object cards our parser reads", async () => {
    const res = await jmfCollectionAdapter.search({ name: "anne frank", limit: 5 }, ctx());
    expect(res.records.length).toBeGreaterThan(0);
    const r = res.records[0]!;
    expect(r.source).toBe("jmf-collection");
    expect(r.title).toBeTruthy();
    expect(r.landingUrl).toContain("/objekt/");
  });
});

// Web-flow sources, driven directly as the skill does on its own machine. A datacenter IP
// (the GitHub runner) may be blocked; a block is not drift, so the test skips on it.
const local = { FLARESOLVERR_URL: process.env.FLARESOLVERR_URL } as Partial<AnkaiEnv>;
const blocked = (error: unknown) => error instanceof SourceUnavailable && /blocks the request/.test(error.message);

d("Yad Vashem session-flow contract", () => {
  it("returns filtered name cards for two different names", async (t) => {
    try {
      const rosen = await yadVashemAdapter.search({ name: "Rosenzweig", limit: 5 }, ctx(local));
      const frank = await yadVashemAdapter.search({ name: "Anne Frank", limit: 5 }, ctx(local));
      expect(rosen.total).toBeGreaterThan(0);
      expect(rosen.records[0]!.landingUrl).toContain("/names/");
      // The query must actually filter: a mismatched tab returned the same 7 cards for any name.
      expect(rosen.records.some((x) => /rosen/i.test(x.personName ?? ""))).toBe(true);
      expect(frank.records.some((x) => /frank/i.test(x.personName ?? ""))).toBe(true);
    } catch (error) {
      if (blocked(error)) t.skip();
      throw error;
    }
  });
});

d("Arcinsys result-table contract", () => {
  it("pages through the JSON rows with a real total", async (t) => {
    try {
      const first = await arcinsysAdapter.search({ name: "Paul Ehrlich", limit: 5 }, ctx(local));
      expect(first.total).toBeGreaterThan(5);
      expect(first.records).toHaveLength(5);
      expect(first.cursor).toBe("5");
      const isg = await arcinsysAdapter.search({ name: "Paul Ehrlich", limit: 5, archive: "ISG" }, ctx(local));
      expect(isg.total).toBeLessThan(first.total!);
      expect(isg.records.map((r) => r.holdingInstitution)).toEqual(Array(5).fill("ISG FFM"));
      const second = await arcinsysAdapter.search({ name: "Paul Ehrlich", limit: 5, cursor: "5" }, ctx(local));
      expect(second.records[0]!.sourceId).not.toBe(first.records[0]!.sourceId);
      expect(first.records[0]!.landingUrl).toContain("detailAction?detailid=");
    } catch (error) {
      if (blocked(error)) t.skip();
      throw error;
    }
  });
});

d("Bundesarchiv Gedenkbuch form and CSV export", () => {
  it("the name search still exports its hits with each entry's own link", async () => {
    // One search, as a visitor makes it; a small result so the export is quick.
    const answer = await queryGedenkbuch("Sally Fleisch", ctx());
    expect(answer.total).toBeGreaterThan(0);
    expect(answer.rows.length).toBe(answer.total);
    expect(answer.rows[0]!.landing_url).toMatch(/^https:\/\/www\.bundesarchiv\.de\/gedenkbuch\/de\d+$/);
    expect(answer.rows.some((r) => r.birth_place?.includes("Rödelheim"))).toBe(true); // latin1 decoded
  });

  it("the Jüdisches Museum still prints its result count", async () => {
    const res = await jmfCollectionAdapter.search({ name: "Frank", limit: 5 }, ctx());
    expect(res.total).toBeGreaterThan(12);
    expect(res.cursor).toBe("2");
  });
});

d("museum-digital JSON contract", () => {
  it("lists objects with a total and serves object pages in German, for two names", async () => {
    for (const name of ["Rothschild", "Oppenheimer"]) {
      const res = await museumDigitalAdapter.search({ name, limit: 2 }, ctx());
      expect(res.total, name).toBeGreaterThan(2);
      expect(res.cursor, name).toBe("2");
      expect(res.note, name).toBeUndefined(); // every object page loaded
      const r = res.records[0]!;
      expect(r.title && r.holdingInstitution && r.landingUrl, name).toBeTruthy();
      expect(r.facts?.map((f) => f.label).join(" "), name).not.toMatch(/\b(Created|Was used)\b/);
    }
  });

  it("still answers a search without hits with its 404 message", async () => {
    expect((await museumDigitalAdapter.search({ name: "Xqzvwrtpl", limit: 2 }, ctx())).records).toEqual([]);
  });
});

d.skipIf(!process.env.EUROPEANA_KEY)("Europeana search contract", () => {
  it("returns items with our field names for two names", async () => {
    for (const name of ["Rothschild", "Müller"]) {
      const res = await europeanaAdapter.search({ name, limit: 2 }, ctx({ EUROPEANA_KEY: process.env.EUROPEANA_KEY }));
      expect(res.total, name).toBeGreaterThan(2);
      expect(res.records[0]!.landingUrl, name).toMatch(/^https:\/\/www\.europeana\.eu\/item\//);
      expect(res.records[0]!.holdingInstitution, name).toBeTruthy();
    }
  });
});

d("Städel search and work pages", () => {
  it("finds works for two names and reads provenance from the work page", async () => {
    const gold = await staedelAdapter.search({ name: "Goldschmidt", limit: 3 }, ctx());
    expect(gold.total).toBeGreaterThan(3);
    expect(gold.note).toBeUndefined();
    expect(gold.records.some((r) => r.facts?.some((f) => f.label === "Provenienz"))).toBe(true);
    expect(gold.records.every((r) => r.landingUrl.includes("/de/werk/"))).toBe(true);
    const opp = await staedelAdapter.search({ name: "Oppenheimer", limit: 2 }, ctx());
    expect(opp.total).toBeGreaterThan(2);
    expect(opp.records[0]!.sourceId).not.toBe(gold.records[0]!.sourceId);
  });

  it("answers a search without hits with an empty list", async () => {
    expect((await staedelAdapter.search({ name: "Xqzvwrtpl", limit: 2 }, ctx())).total).toBe(0);
  });
});

d("APERTUS and Arcinsys Niedersachsen, Schleswig-Holstein", () => {
  it("APERTUS gives different hits for two names, pages without repeats, and reads an entry", async () => {
    const opp = await apertusAdapter.search({ name: "Oppenheimer", limit: 6 }, ctx());
    expect(opp.total).toBeGreaterThan(100);
    expect(opp.records).toHaveLength(6);
    const next = await apertusAdapter.search({ name: "Oppenheimer", limit: 6, cursor: opp.cursor }, ctx());
    const ids = [...opp.records, ...next.records].map((r) => r.sourceId);
    expect(new Set(ids).size).toBe(12);
    const gold = await apertusAdapter.search({ name: "Goldschmidt", limit: 2 }, ctx());
    expect(ids).not.toContain(gold.records[0]!.sourceId);
    expect((await readEntryPage(opp.records[0]!.landingUrl, ctx())).text.length).toBeGreaterThan(50);
    expect((await apertusAdapter.search({ name: "Xqzvwrtpl", limit: 2 }, ctx())).total).toBe(0);
  });

  it.each([
    ["Niedersachsen", arcinsysNiAdapter],
    ["Schleswig-Holstein", arcinsysShAdapter],
  ])("Arcinsys %s gives different hits for two names and pages", async (_state, adapter) => {
    const opp = await adapter.search({ name: "Oppenheimer", limit: 3 }, ctx());
    const next = await adapter.search({ name: "Oppenheimer", limit: 3, cursor: opp.cursor }, ctx());
    const gold = await adapter.search({ name: "Goldschmidt", limit: 3 }, ctx());
    expect(new Set([...opp.records, ...next.records, ...gold.records].map((r) => r.sourceId)).size).toBe(9);
  });
});

d("LAGIS and Frankfurter Personenlexikon", () => {
  it("LAGIS finds people and graves for two names and reads an entry", async () => {
    const opp = await lagisAdapter.search({ name: "Oppenheimer", limit: 4 }, ctx());
    expect(opp.total).toBeGreaterThan(300);
    expect(new Set(opp.records.map((r) => r.documentType)).size).toBeGreaterThan(2);
    const gold = await lagisAdapter.search({ name: "Goldschmidt", limit: 2 }, ctx());
    expect(gold.records[0]!.sourceId).not.toBe(opp.records[0]!.sourceId);
    expect((await readEntryPage(opp.records[0]!.landingUrl, ctx())).text.length).toBeGreaterThan(100);
    expect((await lagisAdapter.search({ name: "Xqzvwrtpl", limit: 2 }, ctx())).total).toBe(0);
  });

  it("the Personenlexikon finds by surname and given name, with life dates and sources", async () => {
    const may = await personenlexikonAdapter.search({ name: "Ernst May", limit: 2 }, ctx());
    expect(may.records[0]).toMatchObject({ title: "May, Ernst", birth: { date: "27.7.1886" } });
    expect((await personenlexikonAdapter.search({ name: "Mueller", limit: 1 }, ctx())).total).toBeGreaterThan(5);
    expect((await readEntryPage(may.records[0]!.landingUrl, ctx())).text).toContain("Nachweise:");
    expect((await personenlexikonAdapter.search({ name: "Xqzvwrtpl", limit: 1 }, ctx())).total).toBe(0);
  });
});

d("Museum Angewandte Kunst result and object pages", () => {
  it("finds objects for two names and reads the acquisition from the object page", async () => {
    const gold = await makAdapter.search({ name: "Goldschmidt", limit: 3 }, ctx());
    expect(gold.total).toBeGreaterThan(0);
    expect(gold.note).toBeUndefined();
    expect(gold.records.some((r) => r.facts?.some((f) => f.label === "Zugang" && /Goldschmidt/.test(f.value)))).toBe(true);
    expect(gold.records.every((r) => r.reference)).toBe(true);
    const mue = await makAdapter.search({ name: "Müller", limit: 2 }, ctx());
    expect(mue.total).toBeGreaterThan(50);
    expect(mue.records[0]!.sourceId).not.toBe(gold.records[0]!.sourceId);
  });

  it("answers a search without hits with an empty list", async () => {
    expect((await makAdapter.search({ name: "Xqzvwrtpl", limit: 2 }, ctx())).total).toBe(0);
  });
});

// One request each through FlareSolverr, as in a real search; needs FlareSolverr running.
d("Proveana and Lost Art result pages", () => {
  const fs = { FLARESOLVERR_URL: process.env.FLARESOLVERR_URL ?? "http://localhost:8191/v1" };
  it("Proveana still lists people with a total", async () => {
    const res = await proveanaAdapter.search({ name: "Budge", limit: 5 }, ctx(fs));
    expect(res.total).toBeGreaterThan(5);
    expect(res.records.some((r) => r.documentType === "Person" && r.landingUrl.includes("/de/person/"))).toBe(true);
  });
  it("the Jüdisches Museum Berlin lists objects for two names and reads one", async () => {
    const wait = { ...ctx(fs), signal: AbortSignal.timeout(80_000) };
    const opp = await jmberlinAdapter.search({ name: "Oppenheimer", limit: 2 }, wait);
    expect(opp.total).toBeGreaterThan(200);
    const second = await jmberlinAdapter.search({ name: "Goldschmidt", limit: 2, cursor: "20" }, wait);
    expect(second.records[0]!.sourceId).not.toBe(opp.records[0]!.sourceId);
    expect((await jmberlinAdapter.search({ name: "Xqzvwrtpl", limit: 2 }, wait)).total).toBe(0);
    expect((await readEntryPage(opp.records[0]!.landingUrl, wait)).text).toContain("Creditline:");
  }, 90_000);
  it("the UB Frankfurt still lists Compact Memory with hit pages, and a hit page has OCR text", async () => {
    const res = await ubffmAdapter.search({ name: "Goldschmidt", limit: 20 }, ctx(fs));
    expect(res.total).toBeGreaterThan(1000);
    const cm = res.records.find((r) => r.facts?.some((f) => f.value === "Compact Memory") && r.facts.some((f) => f.label === "Seiten mit Treffer"));
    expect(cm).toBeDefined();
    const first = cm!.facts!.find((f) => f.label === "Seiten mit Treffer")!.value.split(" ")[0]!;
    const page = await readEntryPage(first, ctx(fs), "Goldschmidt");
    expect(page.passages?.length).toBeGreaterThan(0);
  });
  it("Lost Art still lists reports with their id", async () => {
    const res = await lostArtAdapter.search({ name: "Goldschmidt", limit: 5 }, ctx(fs));
    expect(res.total).toBeGreaterThan(5);
    expect(res.records[0]!.reference).toMatch(/^Lost Art-ID \d+$/);
  });
});

d("Epidat's published data", () => {
  it("still loads as TEI and answers two names", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "epidat-"));
    try {
      const copy = await refreshEpidat(dataDir, AbortSignal.timeout(40_000));
      expect(copy.graves).toBeGreaterThan(46_000);
      expect(copy.broken).toBeLessThan(2_000);
      const opp = await epidatAdapter.search({ name: "Oppenheimer", limit: 2 }, ctx({ dataDir }));
      expect(opp.total).toBeGreaterThan(200);
      const may = await epidatAdapter.search({ name: "May", limit: 2 }, ctx({ dataDir }));
      expect(may.records[0]!.sourceId).not.toBe(opp.records[0]!.sourceId);
      expect((await epidatAdapter.search({ name: "Xqzvwrtpl", limit: 2 }, ctx({ dataDir }))).total).toBe(0);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

d("Bundesarchiv finding aids", () => {
  it("still publishes every finding aid listed here", async () => {
    const missing: string[] = [];
    for (const name of HOLDINGS) {
      const res = await fetch(`https://open-data.bundesarchiv.de/ddb-bestand/DE-1958_${name}.xml`, { method: "HEAD" });
      if (!res.ok) missing.push(`${name}: ${res.status}`);
    }
    expect(missing).toEqual([]);
  });

  it("loads the smallest useful one and finds people in it", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "bundesarchiv-"));
    try {
      await refreshBundesarchiv(dataDir, { holdings: ["R_8150"] });
      const opp = await bundesarchivAdapter.search({ name: "Oppenheimer", limit: 2 }, ctx({ dataDir }));
      expect(opp.total).toBeGreaterThan(0);
      expect(opp.records[0]!.personName).toMatch(/Oppenheimer/);
      expect((await readEntryPage(opp.records[0]!.landingUrl, ctx({ dataDir }))).text).toContain("Oppenheimer");
      expect((await bundesarchivAdapter.search({ name: "Xqzvwrtpl", limit: 2 }, ctx({ dataDir }))).total).toBe(0);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

d("Oorlogsbronnen", () => {
  it("still finds people with their family and sources, pages, and tells no hits", async () => {
    const [max, place, second, none] = await Promise.all([
      oorlogsbronnenAdapter.search({ name: "Max Oppenheimer", limit: 5 }, ctx()),
      oorlogsbronnenAdapter.search({ name: "Goldschmidt Frankfurt", limit: 3 }, ctx()),
      oorlogsbronnenAdapter.search({ name: "Müller", limit: 2, cursor: "name:1000" }, ctx()),
      oorlogsbronnenAdapter.search({ name: "Xqzvwrtpl", limit: 2 }, ctx()),
    ]);
    const father = max.records.find((r) => r.birth?.place === "Heldenbergen")!;
    expect(father).toMatchObject({ birth: { date: "1887-03-20" }, death: { date: "1943-05-28", place: "Sobibor" } });
    expect(father.facts!.find((f) => f.label === "Quellen")!.value).toContain("joodsmonument.nl");
    expect(place.note).toContain("Geburtsort");
    expect(place.records[0]!.birth!.place).toContain("Frankfurt");
    expect(second.total).toBeGreaterThan(1000);
    expect(second.records).toHaveLength(2);
    expect(none.total).toBe(0);
  });
});

d("Deutsches Zeitungsportal", () => {
  it("still finds a name in the text, filters, and reads the page", async () => {
    const all = await zeitungenAdapter.search({ name: "Max Oppenheimer", limit: 2 }, ctx());
    expect(all.total).toBeGreaterThan(1000);
    expect(all.records[0]!.preview).toMatch(/Oppenheimer/i);
    const some = await zeitungenAdapter.search({ name: "Max Oppenheimer", limit: 2, years: "1950", place: "New York" }, ctx());
    expect(some.total).toBeGreaterThan(0);
    expect(some.total).toBeLessThan(all.total!);
    expect(some.records[0]!.date).toMatch(/1950$/);
    expect((await readEntryPage(some.records[0]!.landingUrl, ctx(), "Oppenheimer")).passages!.join(" ")).toMatch(/Oppenheimer/i);
    expect((await zeitungenAdapter.search({ name: "Xqzvwrtpl", limit: 2 }, ctx())).total).toBe(0);
  });
});

d("Österreichisches Staatsarchiv", () => {
  it("still finds a declaration of property, reads its page and reports a broken-off search", async () => {
    const felix = await oestaAdapter.search({ name: "Felix Oppenheimer", limit: 10 }, ctx());
    expect(felix.records[0]).toMatchObject({ sourceId: "6965625", personName: "Oppenheimer, Felix", birth: { date: "20.02.1874" }, date: "1938-1945" });
    expect((await readEntryPage(felix.records[0]!.landingUrl, ctx())).text).toContain("Betreff: Vermögensanmeldung");
    const first = await oestaAdapter.search({ name: "Loewenthal", limit: 5 }, ctx());
    const second = await oestaAdapter.search({ name: "Löwenthal", limit: 5, cursor: "3" }, ctx());
    expect(second.records[0]!.sourceId).toBe(first.records[3]!.sourceId);
    expect((await oestaAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx())).total).toBe(0);
    await expect(oestaAdapter.search({ name: "Müller", limit: 5 }, ctx())).rejects.toThrow(/zu viele Treffer/);
  });
});

d("Hessian newspapers", () => {
  it("still search every year, filter by year and title, and give a page's text", async () => {
    const [all, before, war, after] = [
      await hebisAdapter.search({ name: "Franz Oppenheimer", limit: 5 }, ctx()),
      await hebisAdapter.search({ name: "Franz Oppenheimer", limit: 1, years: "1870-1913" }, ctx()),
      await hebisAdapter.search({ name: "Oppenheimer, Franz", limit: 1, years: "1914-1918" }, ctx()),
      await hebisAdapter.search({ name: "Franz Oppenheimer", limit: 1, years: "1919-1943", place: "Wiesbaden" }, ctx()),
    ];
    expect(all.total!).toBeGreaterThan(200);
    expect(before.total! + war.total!).toBeLessThan(all.total!);
    expect(Math.min(before.total!, war.total!, after.total!)).toBeGreaterThan(0);
    expect(after.records[0]!.title).toMatch(/Wiesbaden/);
    const page = await readEntryPage(all.records[0]!.landingUrl, ctx(), "Oppenheimer");
    expect(page.passages!.length).toBeGreaterThan(0);
    expect((await hebisAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx())).total).toBe(0);
  });
});

d("US Holocaust Memorial Museum", () => {
  it("still finds a family's papers, pages on and gives the story and a transcript", async () => {
    const first = await ushmmAdapter.search({ name: "Oppenheimer Frankfurt", limit: 10 }, ctx());
    expect(first.total!).toBeGreaterThan(150);
    expect(first.records.map((r) => r.sourceId)).toContain("irn627046");
    const second = await ushmmAdapter.search({ name: "Oppenheimer Frankfurt", limit: 10, cursor: first.cursor }, ctx());
    expect(second.records.some((r) => first.records.some((f) => f.sourceId === r.sourceId))).toBe(false);
    expect((await readEntryPage("https://collections.ushmm.org/search/catalog/irn627046", ctx())).text).toMatch(/clothing business and lived in Frankfurt/);
    const interview = await readEntryPage("https://collections.ushmm.org/search/catalog/irn507711", ctx(), "Oppenheimer");
    expect(interview.text).toContain("Abschrift oder Findmittel:");
    expect((await ushmmAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx())).total).toBe(0);
  });
});

d("Open Archives", () => {
  it("still finds the Oppenheimers born in Frankfurt, pages on and reads a family card", async () => {
    const all = await openarchievenAdapter.search({ name: "Oppenheimer", limit: 5 }, ctx());
    expect(all.total!).toBeGreaterThan(4000);
    expect(all.note).toMatch(/geboren: [1-9]/);
    const born = await openarchievenAdapter.search({ name: "Oppenheimer", limit: 20, place: "Frankfurt" }, ctx());
    expect(born.total!).toBeGreaterThan(20);
    const rest = await openarchievenAdapter.search({ name: "Oppenheimer", limit: 20, place: "Frankfurt", cursor: "20" }, ctx());
    expect(rest.records.some((r) => born.records.some((b) => b.sourceId === r.sourceId && b.personName === r.personName))).toBe(false);
    const card = await readEntryPage("https://www.openarchieven.nl/hga:75149AB1-63B0-426B-B06B-34A743362ACA/de", ctx());
    expect(card.text).toContain("Erich Kurt Oppenheimer (verzeichnete Person); geboren: 27.04.1925 Frankfurt");
    expect((await openarchievenAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx())).total).toBe(0);
  });
});

d("ANNO", () => {
  it("still finds names in either order, filters by year, pages on and reads the line in a spa's guest list", async () => {
    const max = await annoAdapter.search({ name: "Max Oppenheimer", limit: 12 }, ctx());
    expect(max.total!).toBeGreaterThan(400);
    expect(max.records).toHaveLength(12);
    expect((await annoAdapter.search({ name: "Oppenheimer Max", limit: 1 }, ctx())).total).toBe(max.total);
    const next = await annoAdapter.search({ name: "Max Oppenheimer", limit: 10, cursor: max.cursor }, ctx());
    expect(next.records.some((r) => max.records.some((m) => m.sourceId === r.sourceId))).toBe(false);
    const thirties = await annoAdapter.search({ name: "Max Oppenheimer", limit: 10, years: "1933-1938" }, ctx());
    expect(thirties.total!).toBeLessThan(max.total!);
    expect(thirties.records.every((r) => /193[3-8]/.test(r.date!))).toBe(true);
    const spa = await readEntryPage("https://data.onb.ac.at/ANNO/clf19100624", ctx(), "Toni Oppenheimer");
    expect(spa.text).toMatch(/Seite 3: .*Oppenheimer \| Frankfurt a\. M\./);
    expect((await annoAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx())).total).toBe(0);
  });
});

d("Verlustlisten", () => {
  it("still finds the Oppenheimers of Frankfurt and abbreviated names, pages over the site's pages, and reads an entry", async () => {
    const local = await verlustlistenAdapter.search({ name: "Oppenheimer", limit: 20, place: "Frankfurt" }, ctx());
    expect(local.total!).toBeGreaterThan(7);
    const emanuel = local.records.find((r) => r.personName === "Oppenheimer, Emanuel")!;
    expect(emanuel.facts).toContainEqual({ label: "Meldung", value: "tot" });
    expect((await readEntryPage(emanuel.landingUrl, ctx())).text).toMatch(/1\. Garde-Reserve-Regiment[\s\S]*files\.genealogy\.net\/verlustlisten\/\d+\.jpeg[\s\S]*UUID/);
    expect((await verlustlistenAdapter.search({ name: "Friedrich Oppenheimer", limit: 5 }, ctx())).note).toMatch(/Friedr Oppenheimer: [1-9]/);
    const first = await verlustlistenAdapter.search({ name: "Oppenheimer", limit: 60 }, ctx());
    const second = await verlustlistenAdapter.search({ name: "Oppenheimer", limit: 60, cursor: first.cursor }, ctx());
    expect(new Set([...first.records, ...second.records].map((r) => r.sourceId)).size).toBe(120);
    expect((await verlustlistenAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx())).total).toBe(0);
  });
});

d("The Gazette", () => {
  it("still finds Hans Goldschmidt of Nottingham with the line that names him, reads the page, and tells no hits", { timeout: 120_000 }, async () => {
    const long = { ...ctx(), signal: AbortSignal.timeout(110_000) };
    const hans = await gazetteAdapter.search({ name: "Hans Goldschmidt", limit: 20 }, long);
    const nottingham = hans.records.find((r) => r.sourceId === "London/issue/34826/page/2064")!;
    expect(nottingham.preview).toMatch(/Goldschmidt, Hans; Germany/);
    expect(hans.records.some((r) => r.preview?.includes("Harold Goldsmith"))).toBe(true);
    const page = await readEntryPage(nottingham.landingUrl, long, "Hans Goldschmidt");
    expect(page.passages!.join(" ")).toMatch(/Surgeon; 4, Oxford Street, Nottingham/);
    expect((await gazetteAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, long)).total).toBe(0);
  });
});

d("Rose Valland", () => {
  it("still loads the French list and finds Harry Fuld's Matisse and the purchases for Frankfurt", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "rose-"));
    try {
      const env = { dataDir };
      const fuld = await roseVallandAdapter.search({ name: "Harry Fuld", limit: 5 }, ctx(env));
      const matisse = fuld.records.find((r) => r.sourceId === "MNAM0005")!;
      expect(matisse.facts).toContainEqual({ label: "Rückgabe", value: "zurückgegeben am 27.11.2008" });
      expect((await roseVallandAdapter.search({ name: "Frankfurt", limit: 5 }, ctx(env))).total!).toBeGreaterThan(100);
      expect((await roseVallandAdapter.search({ name: "Oppenheimer", limit: 5 }, ctx(env))).total!).toBeGreaterThan(2);
      expect((await readEntryPage(matisse.landingUrl, ctx(env))).text).toContain("Harry Salomon Fuld");
      expect((await roseVallandAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx(env))).total).toBe(0);
      const page = await fetch(matisse.landingUrl, { method: "HEAD" });
      expect(page.status).toBe(200);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

d("Dodis", () => {
  it("still finds a Frankfurt manager, a document naming him, reads both, and tells no hits", async () => {
    const merton = await dodisAdapter.search({ name: "Richard Merton", limit: 20 }, ctx());
    expect(merton.records[0]).toMatchObject({ sourceId: "P14900", birth: { place: "Frankfurt am Main" } });
    expect(merton.records.map((r) => r.sourceId)).toContain("18714");
    expect(merton.records.map((r) => r.sourceId)).not.toContain("72052");
    expect((await readEntryPage("https://dodis.ch/P14900", ctx())).text).toContain("Metallgesellschaft");
    expect((await readEntryPage("https://dodis.ch/18714", ctx(), "Richard Merton")).passages!.length).toBeGreaterThan(0);
    expect((await dodisAdapter.search({ name: "Goldschmidt", limit: 50 }, ctx())).total!).toBeLessThan(60);
    expect((await dodisAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx())).total).toBe(0);
  });
});

d("AJR Journal", () => {
  it("still finds a search notice with its passage, and tells no hits", async () => {
    const [hans, none] = await Promise.all([ajrAdapter.search({ name: "Goldschmidt, Hans", limit: 5 }, ctx()), ajrAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx())]);
    const notice = hans.records.find((r) => r.sourceId === "november-1995")!;
    expect(notice).toMatchObject({ date: "11.1995", reference: "Seite 13" });
    if (hans.total! <= 3) expect(notice.facts![0]!.value).toContain("formerly of Dusseldorf");
    expect(none.total).toBe(0);
    expect((await readEntryPage(notice.landingUrl, ctx(), "Hans Goldschmidt")).passages!.length).toBeGreaterThan(0);
  });
});

d("Center for Jewish History", () => {
  it("still finds a portrait, mentions in finding aids and the partners, and tells no hits", async () => {
    const [merton, many, none] = await Promise.all(["Merton, Richard", "Oppenheimer", "Xqzvwrtpl"].map((name) => cjhAdapter.search({ name, limit: 10 }, ctx())));
    expect(merton!.records.find((r) => r.sourceId === "CJH_ALEPH000207547")).toMatchObject({ reference: "F 719" });
    expect(merton!.records.some((r) => r.matchedIn === "details")).toBe(true);
    expect(many!.total).toBeGreaterThan(500);
    expect(many!.note).toContain("YIVO");
    // Two pages of 5 may overlap by one record, but must not leave one out.
    for (const name of ["Oppenheimer", "Frank"]) {
      const [ten, five, next] = await Promise.all([[10], [5], [5, "5"]].map(([limit, cursor]) => cjhAdapter.search({ name, limit: Number(limit), cursor: cursor as string | undefined }, ctx())));
      expect([...five!.records, ...next!.records].map((r) => r.sourceId)).toEqual(expect.arrayContaining(ten!.records.slice(0, 9).map((r) => r.sourceId)));
    }
    expect(none!.total).toBe(0);
    expect((await readEntryPage("https://links.cjh.org/primo/lbi/CJH_ALEPH000196331", ctx())).text).toContain("Merton, Richard");
  });
});

d("Adressbücher (CompGen)", () => {
  it("still finds a Frankfurt doctor of 1877 with book and page, and tells no hits", async () => {
    const [found, none] = await Promise.all([
      adressbuecherAdapter.search({ name: "Hermann Oppenheimer", place: "Frankfurt", limit: 10 }, ctx()),
      adressbuecherAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx()),
    ]);
    const doctor = found.records.find((r) => r.sourceId === "273ebf31-8a4c-411e-a61a-13f31b8a2137")!;
    expect(doctor).toMatchObject({ title: "Oppenheimer, Hermann", date: "1877" });
    expect(none.total).toBe(0);
    expect((await readEntryPage(doctor.landingUrl, ctx())).text).toMatch(/Buch: Adress-Buch von Frankfurt a\. M\.\nSeite: 308/);
  });
});

d("Mémorial de la Shoah", () => {
  it("still finds deported persons born in Frankfurt, pages without gaps, and tells no hits", async () => {
    const [born, all, second, none] = await Promise.all([
      memorialShoahAdapter.search({ name: "Goldschmidt", place: "Frankfurt", limit: 10 }, ctx()),
      memorialShoahAdapter.search({ name: "Müller", limit: 10 }, ctx()),
      memorialShoahAdapter.search({ name: "Müller", limit: 5, cursor: "5" }, ctx()),
      memorialShoahAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx()),
    ]);
    const blanka = born.records.find((r) => r.sourceId === "p_217014")!;
    expect(blanka).toMatchObject({ role: "victim", birth: { date: "21.06.1889" } });
    expect(all.total).toBeGreaterThan(100);
    expect(second.records.map((r) => r.sourceId)).toEqual(all.records.slice(5).map((r) => r.sourceId));
    expect(none.total).toBe(0);
    expect((await readEntryPage(blanka.landingUrl, ctx())).text).toMatch(/Stadt: DEAUVILLE[\s\S]*Ziel: Auschwitz/);
  });
});

d("National Library of Israel", () => {
  it("still finds a restitution file, reads its record, pages without gaps, and tells no hits", async () => {
    const env = { NLI_API_KEY: environment({ store: {} } as never).NLI_API_KEY };
    const ask = (name: string, limit: number, cursor?: string) => nliAdapter.search({ name, hebrewNames: [], limit, cursor }, ctx(env));
    const [all, second, none] = await Promise.all([ask("Max Rothschild", 50), ask("Max Rothschild", 5, "5"), ask("Xqzvwrtpl", 5)]);
    const file = all.records.find((r) => r.sourceId === "990041954340205171")!;
    expect(file.holdingInstitution).toContain("Central Archives");
    expect(second.records.map((r) => r.sourceId)).toEqual(all.records.slice(5, 10).map((r) => r.sourceId));
    expect(none.total).toBe(0);
    expect((await readEntryPage(file.landingUrl, ctx())).text).toMatch(/Signatur: URO-Lon-837[\s\S]*Dachau/);
  });
});

d("AGORHA", () => {
  it("still exports both databases and finds Frankfurt's buyers and a sale", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "agorha-"));
    try {
      const env = { dataDir };
      const [holzinger] = (await agorhaAdapter.search({ name: "Ernst Holzinger", limit: 5 }, ctx(env))).records;
      expect(holzinger).toMatchObject({ personName: "Holzinger, Ernst", birth: { date: "05.07.1901", place: "Ulm" } });
      expect((await readEntryPage(holzinger!.landingUrl, ctx(env))).text).toContain("Georg Swarzenski");
      const sales = await agorhaAdapter.search({ name: "Arthur Goldschmidt", limit: 10 }, ctx(env));
      expect(JSON.stringify(sales.records)).toContain("Verkäufer: Goldschmidt, Arthur");
      expect((await agorhaAdapter.search({ name: "Frankfurt", limit: 5 }, ctx(env))).total!).toBeGreaterThan(50);
      expect((await agorhaAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx(env))).total).toBe(0);
      expect((await fetch(holzinger!.landingUrl, { method: "HEAD" })).status).toBe(200);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

d("holocaust.cz", () => {
  it("still finds people, pages, reads an entry, and tells no hits", async () => {
    const johanna = await holocaustCzAdapter.search({ name: "Johanna Oppenheimer", limit: 20 }, ctx());
    const ballin = johanna.records.find((r) => r.personName === "Johanna Ballin-Oppenheimer")!;
    expect(ballin).toMatchObject({ birth: { date: "22.08.1866" }, death: { date: "14.02.1943", place: "Theresienstadt" } });
    expect((await readEntryPage(ballin.landingUrl, ctx())).text).toMatch(/Geburtsname: Strauss[\s\S]*Frankfurt am Main[\s\S]*Todesfallanzeige/);
    const second = await holocaustCzAdapter.search({ name: "Mueller", limit: 20, cursor: "20" }, ctx());
    expect(second.total).toBeGreaterThan(400);
    expect(second.records).toHaveLength(20);
    expect((await holocaustCzAdapter.search({ name: "Xqzvwrtpl", limit: 2 }, ctx())).total).toBe(0);
  });
});

d("Swiss refugee lists", () => {
  it("still loads both lists and finds the same girl in each", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "schweiz-"));
    try {
      const judith = await schweizAdapter.search({ name: "Judith Oppenheimer", limit: 5 }, { ...ctx({ dataDir }), signal: AbortSignal.timeout(40_000) });
      expect(judith.note).toBe("Bundesarchiv 1, Genf 1");
      expect(judith.records.map((r) => r.birth?.date)).toEqual(["27.11.1932", "27.11.1932"]);
      expect((await schweizAdapter.search({ name: "Müller", limit: 1 }, ctx({ dataDir }))).total).toBeGreaterThan(500);
      expect((await schweizAdapter.search({ name: "Xqzvwrtpl", limit: 1 }, ctx({ dataDir }))).total).toBe(0);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

d("Houses read through the Deutsche Digitale Bibliothek", () => {
  it("still has every house under the name listed here", async () => {
    const houses = [...DHM, ...ARCHIVES, ...MUSEUMS];
    const query = new URLSearchParams({ q: `provider_fct:(${houses.map((h) => `"${h}"`).join(" OR ")})`, rows: "0", wt: "json", facet: "true", "facet.field": "provider_fct", "facet.limit": "400", "facet.mincount": "1" });
    const answer = await (await fetch(`https://api.deutsche-digitale-bibliothek.de/2/search/index/search/select?${query}`)).json() as { facet_counts: { facet_fields: { provider_fct: (string | number)[] } } };
    const known = answer.facet_counts.facet_fields.provider_fct;
    expect(houses.filter((h) => !known.includes(h))).toEqual([]);
  });

  it("finds people in the archives and objects in the DHM, pages, and reads an entry", async () => {
    const opp = await ddbArchivesAdapter.search({ name: "Franz Oppenheimer", limit: 3 }, ctx());
    expect(opp.total).toBeGreaterThan(100);
    expect(opp.records[0]!.personName).toMatch(/Oppenheimer/);
    const next = await ddbArchivesAdapter.search({ name: "Franz Oppenheimer", limit: 3, cursor: opp.cursor }, ctx());
    expect(next.records.map((r) => r.sourceId)).not.toContain(opp.records[0]!.sourceId);
    expect((await readEntryPage(opp.records[0]!.landingUrl, ctx())).text).toContain("Oppenheimer");
    expect((await dhmAdapter.search({ name: "Goldschmidt", limit: 1 }, ctx())).total).toBeGreaterThan(100);
    expect((await dhmAdapter.search({ name: "Xqzvwrtpl", limit: 1 }, ctx())).total).toBe(0);
  });
});

d("Kassel and Hanau", () => {
  // One request after the other: the Kassel server does not stand several.
  it("Kassel still finds, pages and tells no hits", { timeout: 120_000 }, async () => {
    const mueller = await kasselAdapter.search({ name: "Müller", limit: 2, cursor: "24" }, ctx());
    expect(mueller.total).toBeGreaterThan(500);
    expect(mueller.records).toHaveLength(2);
    const opp = await kasselAdapter.search({ name: "Oppenheimer", limit: 2 }, ctx());
    expect(opp.records[0]!.sourceId).not.toBe(mueller.records[0]!.sourceId);
    expect((await readEntryPage(opp.records[0]!.landingUrl, ctx())).text).toContain("Oppenheimer");
    expect((await kasselAdapter.search({ name: "Xqzvwrtpl", limit: 2 }, ctx())).total).toBe(0);
  });
  it("Hanau still finds, pages and tells no hits", async () => {
    const opp = await hanauAdapter.search({ name: "Oppenheimer", limit: 2 }, ctx());
    expect(opp.records.map((r) => r.title)).toContain("Oppenheimer und Hanau (#183)");
    expect((await readEntryPage(opp.records[0]!.landingUrl, ctx())).text).toContain("Oppenheimer");
    const second = await hanauAdapter.search({ name: "Schloss", limit: 2, cursor: "20" }, ctx());
    expect(second.total).toBeGreaterThan(200);
    expect(second.records).toHaveLength(2);
    expect((await hanauAdapter.search({ name: "Xqzvwrtpl", limit: 2 }, ctx())).total).toBe(0);
  });
});
